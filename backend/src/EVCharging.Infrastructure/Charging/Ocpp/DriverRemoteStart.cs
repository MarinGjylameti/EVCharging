using System.Text.RegularExpressions;
using EVCharging.Application.Charging;
using EVCharging.Application.Common;
using EVCharging.Domain.Charging;
using EVCharging.Domain.Identity;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace EVCharging.Infrastructure.Charging.Ocpp;

internal sealed class DriverRemoteStart(
    ChargingDbContext db,
    OcppConnectionRegistry registry,
    TimeProvider clock,
    IOptions<OcppOptions> options,
    ILoggerFactory logs
) : IDriverRemoteStart
{
    public async Task RequestAsync(
        Guid driverId,
        Guid stationId,
        int connectorNumber,
        CancellationToken ct
    ) => await RequestCoreAsync(driverId, stationId, connectorNumber, null, ct);

    public async Task<Guid> RequestByDeviceIdentityAsync(
        Guid driverId,
        string identity,
        int connectorNumber,
        CancellationToken ct
    )
    {
        if (!Regex.IsMatch(identity, "^[A-Za-z0-9_-]{2,40}\\z") || connectorNumber <= 0)
            throw new RequestFailure(404, "invalid_connector", "Unknown physical connector.");

        var stationId =
            await (
                from port in db.OcppConnectors.AsNoTracking()
                join point in db.OcppChargePoints.AsNoTracking()
                    on port.ChargePointId equals point.Id
                where point.Identity == identity && port.ConnectorNumber == connectorNumber
                select port.StationId
            ).SingleOrDefaultAsync(ct)
            ?? throw new RequestFailure(404, "invalid_connector", "Unknown physical connector.");

        // Recheck the identity under the station mutation lock so a reassignment cannot start a different charger.
        await RequestCoreAsync(driverId, stationId, connectorNumber, identity, ct);
        return stationId;
    }

    private async Task RequestCoreAsync(
        Guid driverId,
        Guid stationId,
        int connectorNumber,
        string? identity,
        CancellationToken ct
    )
    {
        await using var transaction = await StationMutationLock.BeginAsync(db, stationId, ct);
        if (transaction is not null)
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT 1 FROM accounts WHERE id = {driverId} FOR UPDATE",
                ct
            );
        var driver =
            await db
                .Accounts.AsNoTracking()
                .Where(a =>
                    a.Id == driverId
                    && a.Role == UserRole.Driver
                    && a.IsActive
                    && a.ArchivedAt == null
                )
                .Select(a => new { a.ChargingCardId })
                .SingleOrDefaultAsync(ct)
            ?? throw new RequestFailure(
                403,
                "access_denied",
                "An active driver account is required."
            );

        var target =
            await (
                from port in db.OcppConnectors
                join point in db.OcppChargePoints on port.ChargePointId equals point.Id
                join station in db.Stations on port.StationId equals station.Id
                join connector in db.ChargingConnectors
                    on port.BusinessConnectorId equals connector.Id
                where
                    station.Id == stationId
                    && !station.IsArchived
                    && !station.IsDemo
                    && connector.StationId == stationId
                    && connector.Number == connectorNumber
                    && port.ConnectorNumber == connectorNumber
                    && connectorNumber > 0
                    && connectorNumber <= station.ConnectorCount
                    && point.ProvisionedSerialNumber != null
                    && point.IsEnabled
                    && (identity == null || point.Identity == identity)
                select new
                {
                    Plug = port,
                    Device = point,
                    station.ManualRestriction,
                    connector.IsOnline,
                }
            ).SingleOrDefaultAsync(ct)
            ?? throw new RequestFailure(404, "invalid_connector", "Unknown physical connector.");

        var now = clock.GetUtcNow();
        var device = target.Device;
        var plug = target.Plug;
        var connection = await db
            .OcppConnections.AsNoTracking()
            .SingleOrDefaultAsync(
                c =>
                    c.ChargePointId == device.Id
                    && c.CredentialVersion == device.CredentialVersion
                    && c.DisconnectedAt == null,
                ct
            );
        if (
            !target.IsOnline
            || connection is null
            || device.LastSeenAt is null
            || device.LastSeenAt < now.AddSeconds(-options.Value.OfflineSeconds)
        )
            throw new RequestFailure(409, "charger_offline", "The charger is offline.");
        var socket = registry.Current(device.Id, connection.Id);
        if (
            target.ManualRestriction
                is ManualRestriction.Maintenance
                    or ManualRestriction.OutOfService
            || device.ReportedStatus is "Faulted" or "Unavailable"
            || plug.ReportedStatus is not ("Available" or "Preparing")
        )
            throw new RequestFailure(409, "connector_unavailable", "The connector is not ready.");
        if (
            plug.RemoteStartUntil > now
            || await db.OcppConnectors.AnyAsync(
                c => c.RemoteStartDriverId == driverId && c.RemoteStartUntil > now,
                ct
            )
        )
            throw new RequestFailure(409, "start_pending", "A start is already pending.");
        if (
            await db.ChargingSessions.AnyAsync(
                s => s.ConnectorId == plug.BusinessConnectorId && s.EndedAt == null,
                ct
            )
            || await db.ChargingConnectionRequests.AnyAsync(
                c => c.DriverId == driverId && c.State == "Linked",
                ct
            )
        )
            throw new RequestFailure(409, "charger_in_use", "There is already an active charge.");

        // Reserve only against duplicate commands. Ownership comes from StartTransaction.
        var until = now.AddMinutes(1);
        var tag = string.IsNullOrWhiteSpace(driver.ChargingCardId)
            ? DeviceTagAuthorization.AppStartTag(plug.Id, driverId, until)
            : driver.ChargingCardId;
        plug.RemoteStartDriverId = driverId;
        plug.RemoteStartUntil = until;
        plug.Version++;
        await db.SaveChangesAsync(ct);
        if (transaction is not null)
            await transaction.CommitAsync(ct);

        // Never wait for a charger response while holding the gateway's device lock.
        var logger = logs.CreateLogger("OcppWebSocket");
        logger.LogInformation(
            "OCPP RemoteStartTransaction requested for {Identity}: connector={Connector}, connection={ConnectionId}.",
            device.Identity,
            connectorNumber,
            connection.Id
        );
        bool accepted;
        try
        {
            accepted = await socket.RemoteStartAsync(connectorNumber, tag);
        }
        catch (RequestFailure failure)
        {
            logger.LogWarning(
                "OCPP RemoteStartTransaction unconfirmed for {Identity}: connector={Connector}, connection={ConnectionId}, reason={FailureCode}.",
                device.Identity,
                connectorNumber,
                connection.Id,
                failure.Code
            );
            throw;
        }
        logger.LogInformation(
            "OCPP RemoteStartTransaction response for {Identity}: connector={Connector}, accepted={Accepted}, connection={ConnectionId}.",
            device.Identity,
            connectorNumber,
            accepted,
            connection.Id
        );
        if (accepted)
            return;

        await using var cleanup = await OcppDeviceUpdate.BeginAsync(db, device.Id, ct);
        await db.Entry(plug).ReloadAsync(ct);
        if (plug.RemoteStartDriverId == driverId && plug.RemoteStartUntil <= until)
        {
            plug.RemoteStartDriverId = null;
            plug.RemoteStartUntil = null;
            plug.Version++;
            await db.SaveChangesAsync(ct);
            if (cleanup is not null)
                await cleanup.CommitAsync(ct);
        }
        throw new RequestFailure(409, "start_rejected", "The charger rejected the start.");
    }
}
