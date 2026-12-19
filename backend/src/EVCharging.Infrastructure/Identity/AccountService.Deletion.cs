using System.Data;
using System.Text.Json;
using EVCharging.Application.Common;
using EVCharging.Application.Identity;
using EVCharging.Domain.Identity;
using EVCharging.Infrastructure.Charging.Ocpp;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace EVCharging.Infrastructure.Identity;

public sealed partial class AccountService
{
    public async Task DeleteDriverAsync(
        Guid userId,
        DeleteAccountRequest request,
        CancellationToken ct
    )
    {
        await using var transaction = db.Database.IsRelational()
            ? await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct)
            : null;
        var user = await GetAsync(userId, ct);
        if (user.Role != UserRole.Driver)
            throw new RequestFailure(
                403,
                "driver_deletion_only",
                "This action is available for driver accounts."
            );
        if (
            string.IsNullOrEmpty(request.CurrentPassword)
            || request.CurrentPassword.Length > 128
            || hasher.VerifyHashedPassword(user, user.PasswordHash, request.CurrentPassword)
                == PasswordVerificationResult.Failed
        )
            throw new RequestFailure(400, "incorrect_password", "Current password is incorrect.");

        var claims = db.ChargingConnectionRequests.Where(x => x.DriverId == userId);
        var devices = db.OcppChargePoints.Where(x => x.AssignedDriverId == userId);
        var now = clock.GetUtcNow();
        if (
            await db.OcppConnectors.AnyAsync(
                c => c.RemoteStartDriverId == userId && c.RemoteStartUntil > now,
                ct
            )
            || await db.ChargingSessions.AnyAsync(
                s =>
                    s.EndedAt == null
                    && (
                        claims.Any(c => c.SessionId == s.Id)
                        || db.OcppConnectors.Any(c =>
                            c.BusinessConnectorId == s.ConnectorId
                            && devices.Any(d => d.Id == c.ChargePointId)
                        )
                    ),
                ct
            )
        )
            throw new RequestFailure(
                409,
                "active_charge",
                "Finish charging before deleting your account."
            );

        var linkedSessions = await claims
            .Where(x => x.SessionId != null)
            .Select(x => x.SessionId!.Value)
            .ToArrayAsync(ct);
        foreach (
            var session in await db
                .ChargingSessions.Where(x => linkedSessions.Contains(x.Id))
                .ToListAsync(ct)
        )
        {
            session.BatteryCapacityKWh = null;
            session.StateOfCharge = null;
            session.SocObservedAt = null;
            session.SocReceivedAt = null;
            session.LatestReadingsJson = null;
            session.Version++;
        }
        foreach (
            var history in await db.ChargingHistory.Where(x => x.DriverId == userId).ToListAsync(ct)
        )
            history.DriverId = null;
        foreach (var device in await devices.ToListAsync(ct))
        {
            if (device.DriverCardIdTag is { } tag)
            {
                var obsoleteHash = DeviceTagAuthorization.Hash(tag);
                device.AuthorizedTagHashesJson = JsonSerializer.Serialize(
                    DeviceTagAuthorization.Hashes(device).Where(value => value != obsoleteHash)
                );
            }
            device.AssignedDriverId = null;
            device.DriverCardIdTag = null;
            device.DriverAssignmentSince = null;
            device.ManagementVersion++;
        }

        db.ChargingConnectionRequests.RemoveRange(await claims.ToListAsync(ct));
        db.RealtimeOutbox.RemoveRange(
            await db.RealtimeOutbox.Where(x => x.RecipientAccountId == userId).ToListAsync(ct)
        );
        var registrations = db.Devices.Where(x => x.UserId == userId);
        var notifications = db.Notifications.Where(x => x.UserId == userId);
        db.PushDeliveries.RemoveRange(
            await db
                .PushDeliveries.Where(x =>
                    registrations.Any(d => d.Id == x.DeviceId)
                    || notifications.Any(n => n.Id == x.NotificationId)
                )
                .ToListAsync(ct)
        );
        db.Devices.RemoveRange(await registrations.ToListAsync(ct));
        db.Notifications.RemoveRange(await notifications.ToListAsync(ct));
        db.Sessions.RemoveRange(await db.Sessions.Where(x => x.UserId == userId).ToListAsync(ct));

        if (transaction is not null)
        {
            // Keep audit actions and timestamps, but remove account references and profile snapshots.
            await db
                .Audit.Where(x => x.ActorId == userId || x.EntityId == userId)
                .ExecuteUpdateAsync(
                    updates =>
                        updates
                            .SetProperty(x => x.ChangesJson, (string?)null)
                            .SetProperty(
                                x => x.ActorId,
                                x => x.ActorId == userId ? Guid.Empty : x.ActorId
                            )
                            .SetProperty(
                                x => x.EntityId,
                                x => x.EntityId == userId ? Guid.Empty : x.EntityId
                            ),
                    ct
                );

            if (linkedSessions.Length > 0)
            {
                // Completed protocol messages retain transaction measurements, without their card identifiers.
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"""
                    UPDATE ocpp_inbound_messages AS message
                    SET frame_json = jsonb_set(message.frame_json, ARRAY['3'], (message.frame_json -> 3) - 'idTag')
                    WHERE (message.frame_json -> 3) ? 'idTag'
                      AND EXISTS (
                          SELECT 1 FROM ocpp_charging_transactions AS charge
                          WHERE charge.session_id = ANY ({linkedSessions})
                            AND (charge.start_message_id = message.id OR charge.stop_message_id = message.id)
                      )
                    """,
                    ct
                );
            }
        }
        db.Accounts.Remove(user);
        await db.SaveChangesAsync(ct);
        if (transaction is not null)
            await transaction.CommitAsync(ct);
    }
}
