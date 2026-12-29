using EVCharging.Application.Charging;
using EVCharging.Application.Common;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace EVCharging.Infrastructure.Charging.Ocpp;

internal sealed class DriverRemoteStop(
    ChargingDbContext db,
    OcppConnectionRegistry registry,
    TimeProvider clock,
    IOptions<OcppOptions> options
) : IDriverRemoteStop
{
    public async Task RequestAsync(Guid driverId, Guid sessionId, CancellationToken ct)
    {
        var target =
            await (
                from claim in db.ChargingConnectionRequests.AsNoTracking()
                join session in db.ChargingSessions.AsNoTracking()
                    on claim.SessionId equals session.Id
                join transaction in db.OcppChargingTransactions.AsNoTracking()
                    on session.Id equals transaction.SessionId
                join device in db.OcppChargePoints.AsNoTracking()
                    on transaction.ChargePointId equals device.Id
                where
                    claim.DriverId == driverId
                    && claim.State == "Linked"
                    && session.Id == sessionId
                    && !session.IsDemo
                    && session.EndedAt == null
                    && transaction.StoppedAt == null
                    && transaction.PhysicalClosedAt == null
                    && transaction.StationId == claim.StationId
                    && transaction.ConnectorNumber == claim.ConnectorNumber
                    && device.ProvisionedSerialNumber != null
                select new
                {
                    device.Id,
                    device.CredentialVersion,
                    device.LastSeenAt,
                    transaction.Ocpp16TransactionId,
                }
            ).SingleOrDefaultAsync(ct)
            ?? throw new RequestFailure(
                404,
                "stop_session_not_found",
                "No active physical session belongs to this driver."
            );

        var connectionId = await db
            .OcppConnections.AsNoTracking()
            .Where(connection =>
                connection.ChargePointId == target.Id
                && connection.CredentialVersion == target.CredentialVersion
                && connection.DisconnectedAt == null
            )
            .Select(connection => (Guid?)connection.Id)
            .SingleOrDefaultAsync(ct);

        if (
            connectionId is null
            || target.LastSeenAt is null
            || target.LastSeenAt < clock.GetUtcNow().AddSeconds(-options.Value.OfflineSeconds)
        )
            throw new RequestFailure(409, "charger_offline", "The charger is offline.");

        ct.ThrowIfCancellationRequested();
        var socket = registry.Current(target.Id, connectionId.Value);
        // The transaction identifier targets this physical charge even if another one starts concurrently.
        if (!await socket.RemoteStopAsync(target.Ocpp16TransactionId))
            throw new RequestFailure(409, "stop_rejected", "The charger rejected the stop.");
    }
}
