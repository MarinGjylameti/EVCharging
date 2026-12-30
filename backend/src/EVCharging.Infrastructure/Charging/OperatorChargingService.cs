using EVCharging.Application.Charging;
using EVCharging.Application.Common;
using EVCharging.Domain.Charging;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EVCharging.Infrastructure.Charging;

public sealed class OperatorChargingService(
    ChargingDbContext db,
    OperationsAccess access,
    TimeProvider clock,
    IChargingDiagnostics diagnostics
) : IOperatorCharging
{
    public async Task<IReadOnlyList<DriverStationDto>> GetMapStationsAsync(
        Guid actorId,
        CancellationToken ct
    )
    {
        var actor = await access.ActorAsync(actorId, ct);
        return await StationProjection.ReadMapAsync(db, access.Stations(actor), clock, ct);
    }

    public async Task<OperatorStationCharging> GetAsync(
        Guid actorId,
        Guid stationId,
        int? connectorNumber,
        CancellationToken ct
    )
    {
        var actor = await access.ActorAsync(actorId, ct);
        var station =
            await access
                .Stations(actor)
                .AsNoTracking()
                .SingleOrDefaultAsync(x => x.Id == stationId && !x.IsArchived, ct)
            ?? throw new RequestFailure(404, "station_not_found", "Station not found.");
        if (connectorNumber is < 1 || connectorNumber > station.ConnectorCount)
            throw new RequestFailure(
                400,
                "invalid_connector",
                "Choose a connector on this station."
            );
        var connectors = await db
            .ChargingConnectors.AsNoTracking()
            .Where(x => x.StationId == stationId)
            .ToListAsync(ct);
        // Without a selection, open the connector that is currently charging.
        var activeNumber = connectorNumber is null
            ? await db
                .ChargingSessions.AsNoTracking()
                .Where(x => x.PointId == stationId && x.EndedAt == null)
                .OrderBy(x => x.ConnectorNumber)
                .Select(x => (int?)x.ConnectorNumber)
                .FirstOrDefaultAsync(ct)
            : null;
        var selectedNumber = connectorNumber ?? activeNumber ?? 1;
        var connector = connectors.SingleOrDefault(x => x.Number == selectedNumber);
        var now = clock.GetUtcNow();
        var latest = connector is null
            ? null
            : await db
                .ChargingSessions.AsNoTracking()
                .Where(x => x.ConnectorId == connector.Id)
                .OrderByDescending(x => x.EndedAt == null)
                .ThenByDescending(x => x.StartReceivedAt)
                .FirstOrDefaultAsync(ct);
        // A completed charge must not look like a newer charge the device reports.
        if (
            latest?.EndedAt is not null
            && connector!.StatusObservedAt > latest.EndedAt
            && connector
                is {
                    IsOnline: true,
                    Status: ChargingState.Charging
                        or ChargingState.PausedByVehicle
                        or ChargingState.PausedByCharger
                }
        )
            latest = null;
        var owner = latest is null
            ? null
            : await (
                from request in db.ChargingConnectionRequests.AsNoTracking()
                join account in db.Accounts.AsNoTracking() on request.DriverId equals account.Id
                where request.SessionId == latest.Id
                orderby request.LinkedAt descending
                select new
                {
                    account.FirstName,
                    account.LastName,
                    account.Email,
                }
            ).FirstOrDefaultAsync(ct);
        var projected = await StationProjection.ReadConnectorsAsync(db, [station], ct);
        return new(
            ChargingRealtime.StationDto(station, now, projected.GetValueOrDefault(stationId)),
            connector?.IsOnline == true,
            latest is null ? null : ChargingRealtime.SessionDto(latest, connector!, station, now),
            connector is null ? null : ChargingRealtime.ConnectorDto(connector),
            connector is null
                ? null
                : await diagnostics.GetAsync(connector.Id, latest?.Id, ct, latest?.StartReceivedAt),
            owner is null ? null : $"{owner.FirstName} {owner.LastName}".Trim(),
            owner?.Email
        );
    }
}
