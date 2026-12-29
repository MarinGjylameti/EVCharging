using EVCharging.Application.Charging;
using EVCharging.Application.Common;
using EVCharging.Domain.Charging;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;

namespace EVCharging.Infrastructure.Charging;

public sealed class DriverChargingService(
    ChargingDbContext db,
    IDriverQueries queries,
    TimeProvider clock,
    StationEventSignal events,
    IChargingClaimVerification verification,
    IChargingDiagnostics diagnostics,
    IOptions<RuntimeFeatures> features
) : IDriverCharging
{
    public async Task<DriverStationCharging> GetAsync(
        Guid driverId,
        Guid stationId,
        CancellationToken ct,
        int? connectorNumber = null
    )
    {
        var station =
            await db
                .Stations.AsNoTracking()
                .SingleOrDefaultAsync(
                    x =>
                        x.Id == stationId
                        && !x.IsArchived
                        && (features.Value.TestMode || !x.IsDemo),
                    ct
                )
            ?? throw new RequestFailure(404, "station_not_found", "Station not found.");
        if (connectorNumber is < 1 || connectorNumber > station.ConnectorCount)
            throw new RequestFailure(
                400,
                "invalid_connector",
                "Choose a connector on this station."
            );
        var own = (
            await queries.GetChargingStateAsync(driverId, ct, stationId)
        ).Sessions.FirstOrDefault(s => connectorNumber is null || s.ConnectorId == connectorNumber);
        var selectedNumber = connectorNumber ?? own?.ConnectorId ?? 1;
        var assigned = await DeviceDriverAssignment.ForDriverAsync(db, driverId, stationId, ct);
        if (!features.Value.TestMode && assigned?.DriverCardIdTag is null)
            assigned = null;
        var demoAccess = assigned is { DriverCardIdTag: null };
        var connector = await db
            .ChargingConnectors.AsNoTracking()
            .SingleOrDefaultAsync(x => x.StationId == stationId && x.Number == selectedNumber, ct);
        var now = clock.GetUtcNow();
        var cardAccess =
            !station.IsDemo
            && await db.Accounts.AnyAsync(a => a.Id == driverId && a.ChargingCardId != null, ct);
        var pending =
            !station.IsDemo
            && connector is not null
            && await db.OcppConnectors.AnyAsync(
                c =>
                    c.BusinessConnectorId == connector.Id
                    && c.RemoteStartDriverId == driverId
                    && c.RemoteStartUntil > now,
                ct
            );
        var claim = await db
            .ChargingConnectionRequests.AsNoTracking()
            .SingleOrDefaultAsync(
                x =>
                    x.StationId == stationId
                    && x.ConnectorNumber == selectedNumber
                    && (x.State == "Linked" || x.State == "Waiting" && x.ExpiresAt > now),
                ct
            );
        var activeSessionId = connector is null
            ? null
            : await db
                .ChargingSessions.AsNoTracking()
                .Where(x => x.ConnectorId == connector.Id && x.EndedAt == null)
                .Select(x => (Guid?)x.Id)
                .SingleOrDefaultAsync(ct);
        var inUse =
            claim is not null && claim.DriverId != driverId
            || activeSessionId is not null && own?.Id != activeSessionId;
        // A previous personal charge must not look like the other vehicle's
        // current charge. Its summary remains available in personal history.
        if (
            inUse
            || pending && activeSessionId is null
            || !station.IsDemo
                && own?.StoppedAt != null
                && connector?.StatusObservedAt > own.StoppedAt
                && connector
                    is {
                        IsOnline: true,
                        Status: ChargingState.Charging
                            or ChargingState.PausedByVehicle
                            or ChargingState.PausedByCharger
                    }
        )
            own = null;
        // Mirror the manual demo-connect guard, including unstarted waiting requests.
        // This is an owner-only navigation hint, never permission to end a transaction.
        var canConnect =
            verification.DemoBypassEnabled
            && station.IsDemo
            && connector is not null
            && selectedNumber == 1;
        var blockingConnection = !canConnect
            ? null
            : await (
                from request in db.ChargingConnectionRequests.AsNoTracking()
                join point in db.Stations.AsNoTracking() on request.StationId equals point.Id
                where
                    request.DriverId == driverId
                    && !request.IsAutomatic
                    && (
                        request.State == "Linked"
                        || request.State == "Waiting" && request.ExpiresAt > now
                    )
                    && (request.StationId != stationId || request.ConnectorNumber != selectedNumber)
                select new BlockingChargingConnection(
                    point.Id,
                    point.Name,
                    request.ConnectorNumber,
                    request.State,
                    request.ExpiresAt
                )
            ).SingleOrDefaultAsync(ct);
        var connectors = await StationProjection.ReadConnectorsAsync(db, [station], ct);
        var remoteStopAvailable =
            !station.IsDemo
            && own is not null
            && own.StoppedAt is null
            && claim?.DriverId == driverId
            && claim.State == "Linked"
            && await db.OcppChargingTransactions.AnyAsync(
                transaction =>
                    transaction.SessionId == own.Id
                    && transaction.StoppedAt == null
                    && transaction.PhysicalClosedAt == null,
                ct
            );
        return new(
            ChargingRealtime.StationDto(station, now, connectors.GetValueOrDefault(stationId)),
            canConnect,
            connector?.IsOnline == true,
            inUse,
            claim?.DriverId == driverId && claim.State == "Waiting"
                ? new(claim.Id, claim.State, claim.ExpiresAt)
                : null,
            own,
            connector is null ? null : ChargingRealtime.ConnectorDto(connector),
            features.Value.TestMode
            && !inUse
            && connector is not null
            && (
                demoAccess
                || own is not null
                || verification.DemoBypassEnabled && station.IsDemo && claim?.DriverId == driverId
            )
                ? await diagnostics.GetAsync(
                    connector.Id,
                    claim?.State == "Waiting" ? null : own?.Id,
                    ct,
                    claim?.State == "Waiting"
                        ? claim.CreatedAt
                        : own?.StartReceivedAt
                            ?? assigned?.DriverAssignmentSince
                            ?? claim?.CreatedAt
                )
                : null,
            cardAccess ? "Card"
                : assigned is null ? null
                : demoAccess ? "Demo"
                : "Card",
            blockingConnection,
            pending && !inUse && activeSessionId is null,
            remoteStopAvailable
        );
    }

    public async Task<DriverStationCharging> ConnectAsync(
        Guid driverId,
        Guid stationId,
        CancellationToken ct
    )
    {
        var connector = await verification.VerifyAsync(stationId, ct);
        try
        {
            await using var transaction = await ConnectorMutationLock.BeginAsync(
                db,
                connector.Id,
                driverId,
                ct
            );
            // Verification happened before waiting for the device lock. An
            // archive may have committed meanwhile; check its evidence again.
            connector = await verification.VerifyAsync(stationId, ct);
            var now = clock.GetUtcNow();
            var expired = await db
                .ChargingConnectionRequests.Where(x =>
                    x.State == "Waiting"
                    && x.ExpiresAt <= now
                    && (
                        x.DriverId == driverId
                        || x.StationId == stationId && x.ConnectorNumber == connector.Number
                    )
                )
                .ToListAsync(ct);
            foreach (var claim in expired)
                claim.State = "Expired";
            if (expired.Count > 0)
                await db.SaveChangesAsync(ct);
            var own = await db.ChargingConnectionRequests.SingleOrDefaultAsync(
                x =>
                    x.DriverId == driverId
                    && !x.IsAutomatic
                    && (x.State == "Waiting" || x.State == "Linked"),
                ct
            );
            if (
                own is not null
                && (own.StationId != stationId || own.ConnectorNumber != connector.Number)
            )
                throw new RequestFailure(
                    409,
                    "driver_already_connected",
                    "This Driver already has an active charger association."
                );
            var occupied = await db.ChargingConnectionRequests.SingleOrDefaultAsync(
                x =>
                    x.StationId == stationId
                    && x.ConnectorNumber == connector.Number
                    && (x.State == "Waiting" || x.State == "Linked"),
                ct
            );
            if (occupied is not null && occupied.DriverId != driverId)
                throw new RequestFailure(
                    409,
                    "charger_in_use",
                    "Another Driver owns this connector."
                );
            var active = await db.ChargingSessions.SingleOrDefaultAsync(
                x => x.ConnectorId == connector.Id && x.EndedAt == null,
                ct
            );
            // Demo access to a charger is not proof that an already started
            // transaction belongs to the visitor. Only its existing owner can reopen it.
            if (active is not null && (own?.State != "Linked" || own.SessionId != active.Id))
                throw new RequestFailure(
                    409,
                    "charger_in_use",
                    "This connector already has an active charging session."
                );
            var current =
                own
                ?? new ChargingConnectionRequest
                {
                    DriverId = driverId,
                    StationId = stationId,
                    ConnectorNumber = connector.Number,
                    CreatedAt = now,
                    ExpiresAt = now.AddMinutes(30),
                };
            if (own is null)
                db.ChargingConnectionRequests.Add(current);
            if (own is null || active is not null)
            {
                ChargingRealtime.Stage(
                    db,
                    stationId,
                    "OwnershipChanged",
                    "ChargingClaim",
                    current.Id,
                    0,
                    now,
                    driverId
                );
                ChargingRealtime.Stage(
                    db,
                    stationId,
                    "ConnectorChanged",
                    "ChargingConnector",
                    connector.Id,
                    connector.Version,
                    now
                );
            }
            await db.SaveChangesAsync(ct);
            if (transaction is not null)
                await transaction.CommitAsync(ct);
            events.Notify();
        }
        catch (DbUpdateException error)
            when (error.InnerException
                    is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation } pg
                && pg.ConstraintName is "ux_claim_active_driver" or "ux_claim_active_connector"
            )
        {
            var code =
                ((PostgresException)error.InnerException!).ConstraintName
                == "ux_claim_active_driver"
                    ? "driver_already_connected"
                    : "charger_in_use";
            throw new RequestFailure(409, code, "The charging association is already in use.");
        }
        return await GetAsync(driverId, stationId, ct);
    }

    public async Task<DriverStationCharging> CancelAsync(
        Guid driverId,
        Guid stationId,
        CancellationToken ct
    )
    {
        var connector = await verification.VerifyAsync(stationId, ct);
        await using var transaction = await ConnectorMutationLock.BeginAsync(
            db,
            connector.Id,
            driverId,
            ct
        );
        var waiting = await db.ChargingConnectionRequests.SingleOrDefaultAsync(
            x => x.StationId == stationId && x.DriverId == driverId && x.State == "Waiting",
            ct
        );
        if (waiting is not null)
        {
            waiting.State = "Cancelled";
            ChargingRealtime.Stage(
                db,
                stationId,
                "OwnershipChanged",
                "ChargingClaim",
                waiting.Id,
                0,
                clock.GetUtcNow(),
                driverId
            );
            ChargingRealtime.Stage(
                db,
                stationId,
                "ConnectorChanged",
                "ChargingConnector",
                connector.Id,
                connector.Version,
                clock.GetUtcNow()
            );
            await db.SaveChangesAsync(ct);
        }
        if (transaction is not null)
            await transaction.CommitAsync(ct);
        events.Notify();
        return await GetAsync(driverId, stationId, ct);
    }
}
