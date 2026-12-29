using System.Text.RegularExpressions;
using EVCharging.Application.Charging;
using EVCharging.Application.Common;
using EVCharging.Domain.Charging;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace EVCharging.Infrastructure.Charging;

public sealed class DriverQueries(
    ChargingDbContext db,
    TimeProvider clock,
    IChargingClaimVerification verification,
    IOptions<RuntimeFeatures> features
) : IDriverQueries
{
    public async Task<DriverChargingState> GetChargingStateAsync(
        Guid driverId,
        CancellationToken ct,
        Guid? stationId = null
    )
    {
        // All active assignments, or one latest owned session per connector on detail.
        var query = db
            .ChargingConnectionRequests.AsNoTracking()
            .Where(x =>
                x.DriverId == driverId
                && x.SessionId != null
                && (
                    features.Value.TestMode
                    || db.Stations.Any(s => s.Id == x.StationId && !s.IsDemo)
                )
                && (
                    stationId == null
                        ? x.State == "Linked"
                        : x.StationId == stationId
                            && (x.State == "Linked" || x.State == "Completed")
                )
            );
        if (stationId is not null)
            query = query
                .GroupBy(x => x.ConnectorNumber)
                .Select(g =>
                    g.OrderByDescending(x => x.State == "Linked")
                        .ThenByDescending(x => x.LinkedAt)
                        .ThenByDescending(x => x.CreatedAt)
                        .First()
                );
        var claims = (await query.ToListAsync(ct))
            .OrderByDescending(x => x.State == "Linked")
            .ThenByDescending(x => x.LinkedAt)
            .ToList();
        if (claims.Count == 0)
            return new(verification.DemoBypassEnabled, []);
        var ids = claims.Select(x => x.SessionId).ToArray();
        var sessions = await db
            .ChargingSessions.AsNoTracking()
            .Where(x => ids.Contains(x.Id) && (features.Value.TestMode || !x.IsDemo))
            .ToDictionaryAsync(x => x.Id, ct);
        var connectorIds = sessions.Values.Select(x => x.ConnectorId).ToArray();
        var connectors = await db
            .ChargingConnectors.AsNoTracking()
            .Where(x => connectorIds.Contains(x.Id))
            .ToDictionaryAsync(x => x.Id, ct);
        var stationIds = sessions.Values.Select(x => x.PointId).ToArray();
        var stations = await db
            .Stations.AsNoTracking()
            .Where(x => stationIds.Contains(x.Id))
            .ToDictionaryAsync(x => x.Id, ct);
        return new(
            verification.DemoBypassEnabled,
            claims
                .Where(c => sessions.ContainsKey(c.SessionId!.Value))
                .Select(c => sessions[c.SessionId!.Value])
                .Select(s =>
                    ChargingRealtime.SessionDto(
                        s,
                        connectors[s.ConnectorId],
                        stations[s.PointId],
                        clock.GetUtcNow()
                    )
                )
                .Select(s => features.Value.TestMode ? s : s with { Readings = null })
                .ToArray()
        );
    }

    public async Task<IReadOnlyList<DriverStationDto>> GetStationsAsync(CancellationToken ct)
    {
        var stations = await db
            .Stations.AsNoTracking()
            .Where(x => !x.IsArchived && (features.Value.TestMode || !x.IsDemo))
            .OrderBy(x => x.City)
            .ThenBy(x => x.Name)
            .ToListAsync(ct);
        var connectors = await StationProjection.ReadConnectorsAsync(db, stations, ct);
        var now = clock.GetUtcNow();
        return stations
            .Select(x => ChargingRealtime.StationDto(x, now, connectors.GetValueOrDefault(x.Id)))
            .ToArray();
    }

    public async Task<Guid> ResolvePhysicalConnectorStationAsync(
        string identity,
        int connectorNumber,
        CancellationToken ct
    )
    {
        if (!Regex.IsMatch(identity, "^[A-Za-z0-9_-]{2,40}\\z") || connectorNumber <= 0)
            throw new RequestFailure(404, "invalid_connector", "Unknown physical connector.");

        return await (
                from port in db.OcppConnectors.AsNoTracking()
                join point in db.OcppChargePoints.AsNoTracking()
                    on port.ChargePointId equals point.Id
                join station in db.Stations.AsNoTracking() on port.StationId equals station.Id
                join connector in db.ChargingConnectors.AsNoTracking()
                    on port.BusinessConnectorId equals connector.Id
                where
                    point.Identity == identity
                    && !station.IsArchived
                    && !station.IsDemo
                    && connector.StationId == station.Id
                    && connector.Number == connectorNumber
                    && port.ConnectorNumber == connectorNumber
                    && connectorNumber <= station.ConnectorCount
                select port.StationId
            ).SingleOrDefaultAsync(ct)
            ?? throw new RequestFailure(404, "invalid_connector", "Unknown physical connector.");
    }

    public async Task<IReadOnlyList<DriverHistoryDto>> GetHistoryAsync(
        Guid driverId,
        CancellationToken ct
    ) =>
        await db
            .ChargingHistory.AsNoTracking()
            .Where(x =>
                x.DriverId == driverId
                && (features.Value.TestMode || !x.IsDemo && !x.Station.IsDemo)
            )
            .OrderByDescending(x => x.StartedAt)
            .ThenByDescending(x => x.Id)
            .Take(100)
            .Select(x => new DriverHistoryDto(
                x.Id,
                x.StartedAt,
                x.EndedAt,
                x.EnergyKWh,
                x.UnitPriceSnapshot,
                x.TotalCost,
                x.Currency,
                x.IsDemo,
                x.StationId,
                x.Station.Code,
                x.Station.Name,
                x.Station.City
            ))
            .ToListAsync(ct);
}
