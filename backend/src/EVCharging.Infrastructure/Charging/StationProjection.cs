using EVCharging.Application.Charging;
using EVCharging.Domain.Charging;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EVCharging.Infrastructure.Charging;

public sealed class StationProjection(ChargingDbContext db, TimeProvider clock)
{
    internal static async Task<IReadOnlyList<DriverStationDto>> ReadMapAsync(
        ChargingDbContext context,
        IQueryable<ChargingStation> visibleStations,
        TimeProvider clock,
        CancellationToken ct
    )
    {
        var stations = await visibleStations
            .AsNoTracking()
            .Where(x => !x.IsArchived)
            .OrderBy(x => x.City)
            .ThenBy(x => x.Name)
            .ToListAsync(ct);
        var connectors = await ReadConnectorsAsync(context, stations, ct);
        var now = clock.GetUtcNow();
        return stations
            .Select(x => ChargingRealtime.StationDto(x, now, connectors.GetValueOrDefault(x.Id)))
            .ToArray();
    }

    internal static async Task<Dictionary<Guid, StationConnectorDto[]>> ReadConnectorsAsync(
        ChargingDbContext context,
        IReadOnlyCollection<ChargingStation> stations,
        CancellationToken ct
    )
    {
        var physical = stations.Where(x => !x.IsDemo && !x.IsArchived).ToDictionary(x => x.Id);
        if (physical.Count == 0)
            return [];
        var ids = physical.Keys.ToArray();
        var ports = await context
            .ChargingConnectors.AsNoTracking()
            .Where(c => ids.Contains(c.StationId))
            .Select(c => new
            {
                Connector = c,
                Active = context.ChargingSessions.Any(s =>
                    s.ConnectorId == c.Id && s.EndedAt == null
                ),
            })
            .ToListAsync(ct);
        return ports
            .GroupBy(x => x.Connector.StationId)
            .ToDictionary(
                g => g.Key,
                g =>
                    g.OrderBy(x => x.Connector.Number)
                        .Select(x => new StationConnectorDto(
                            x.Connector.Number,
                            PublicState(physical[g.Key], x.Connector, x.Active).ToString()
                        ))
                        .ToArray()
            );
    }

    private static PointState PublicState(
        ChargingStation station,
        ChargingConnector port,
        bool active
    )
    {
        if (station.ManualRestriction == ManualRestriction.Maintenance)
            return PointState.Maintenance;
        if (station.ManualRestriction == ManualRestriction.OutOfService)
            return PointState.OutOfService;
        if (!port.IsOnline)
            return PointState.Unknown;
        if (port.Status == ChargingState.Available && active)
            return PointState.Occupied;
        if (
            port.Status == ChargingState.Available
            && port.DeviceStatus is "Unavailable" or "Faulted"
        )
            return PointState.OutOfService;
        return Map(port.Status);
    }

    public async Task RefreshAsync(
        Guid stationId,
        CancellationToken ct,
        AvailabilityForecast? reportedEstimate = null,
        bool connectorChanged = false
    )
    {
        var station = await db.Stations.SingleOrDefaultAsync(
            x => x.Id == stationId && !x.IsArchived,
            ct
        );
        if (station is null)
            return;
        var connectors = await db
            .ChargingConnectors.Where(x => x.StationId == stationId)
            .ToListAsync(ct);
        connectors = connectors
            .Concat(db.ChargingConnectors.Local.Where(x => x.StationId == stationId))
            .DistinctBy(x => x.Id)
            .ToList();
        var sessions = await db
            .ChargingSessions.Where(x => x.PointId == stationId && x.EndedAt == null)
            .ToListAsync(ct);
        // Include a start or stop staged in this transaction before SaveChanges.
        sessions = sessions
            .Concat(db.ChargingSessions.Local.Where(x => x.PointId == stationId))
            .DistinctBy(x => x.Id)
            .Where(x => x.EndedAt == null)
            .ToList();
        var active = sessions.Select(x => x.ConnectorId).ToHashSet();
        var states = connectors
            .OrderBy(x => x.Number)
            .Select(x => (x.Number, Status: PublicState(station, x, active.Contains(x.Id))))
            .ToArray();
        var normal =
            new[]
            {
                PointState.Available,
                PointState.Charging,
                PointState.Occupied,
                PointState.Unknown,
            }
                .Cast<PointState?>()
                .FirstOrDefault(x => states.Any(port => port.Status == x))
            ?? (states.Length == 0 ? PointState.Unknown : PointState.OutOfService);
        var status = station.ManualRestriction switch
        {
            ManualRestriction.Maintenance => PointState.Maintenance,
            ManualRestriction.OutOfService => PointState.OutOfService,
            _ => normal,
        };
        var warning = connectors
            .OrderBy(x => x.Number)
            .Select(x => x.DeviceFaultCode ?? x.FaultCode)
            .FirstOrDefault(x => x is not null);
        var now = clock.GetUtcNow();
        var statusChanged =
            station.Status != status
            || station.StatusSource != "Device"
            || station.WarningCode != warning
            || !station.IsDemo && connectorChanged;
        station.Status = status;
        var saved = AvailabilityForecastRules.ForDriver(station, now);
        var forecasts = connectors
            .Where(x =>
                x.IsOnline
                && x.Status == ChargingState.Charging
                && x.FaultCode is (null or "NoError")
                && x.DeviceFaultCode is (null or "NoError")
            )
            .Select(connector =>
            {
                var session = sessions.SingleOrDefault(x => x.ConnectorId == connector.Id);
                if (session is null || session.Status != ChargingState.Charging)
                    return null;
                var supplied =
                    reportedEstimate?.ConnectorId == connector.Number ? reportedEstimate
                    : saved?.ConnectorId == connector.Number
                    && saved.Source is ("Device" or "Simulator")
                        ? saved
                    : null;
                if (supplied is not null)
                {
                    if (
                        supplied.Source == "Simulator"
                        && (
                            session.PowerKW is not > 0
                            || session.PowerScope != "Total"
                            || session.PowerReceivedAt?.AddSeconds(120) <= now
                            || session.PowerReceivedAt is null
                        )
                    )
                        return null;
                    return supplied.EstimatedAvailableAt > now && supplied.ValidUntil > now
                        ? supplied
                        : null;
                }
                return AvailabilityForecastRules.Calculate(session, connector, now);
            });
        var forecast =
            status == PointState.Charging
                ? forecasts
                    .Where(x => x is not null)
                    .OrderBy(x => x!.EstimatedAvailableAt)
                    .FirstOrDefault()
                : null;
        if (
            !statusChanged
            && station.ForecastConnectorId == forecast?.ConnectorId
            && station.ForecastAvailableAt == forecast?.EstimatedAvailableAt
            && station.ForecastObservedAt == forecast?.ObservedAt
            && station.ForecastSource == forecast?.Source
            && station.ForecastValidUntil == forecast?.ValidUntil
        )
            return;
        station.StatusSource = "Device";
        station.WarningCode = warning;
        if (statusChanged)
        {
            station.StatusObservedAt = connectors
                .Select(x => x.StatusObservedAt)
                .DefaultIfEmpty()
                .Max();
            station.StatusReceivedAt = now;
        }
        station.Version++;
        station.ForecastConnectorId = forecast?.ConnectorId;
        station.ForecastAvailableAt = forecast?.EstimatedAvailableAt;
        station.ForecastObservedAt = forecast?.ObservedAt;
        station.ForecastSource = forecast?.Source;
        station.ForecastValidUntil = forecast?.ValidUntil;
        ChargingRealtime.Stage(
            db,
            station.Id,
            "StationChanged",
            "ChargingStation",
            station.Id,
            station.Version,
            now,
            station: ChargingRealtime.StationDto(
                station,
                now,
                station.IsDemo
                    ? null
                    : states
                        .Select(x => new StationConnectorDto(x.Number, x.Status.ToString()))
                        .ToArray()
            ),
            telemetryOnly: !statusChanged
        );
    }

    private static PointState Map(ChargingState status) =>
        status switch
        {
            ChargingState.Available => PointState.Available,
            ChargingState.Charging => PointState.Charging,
            ChargingState.Connecting
            or ChargingState.Finishing
            or ChargingState.Reserved
            or ChargingState.PausedByVehicle
            or ChargingState.PausedByCharger => PointState.Occupied,
            ChargingState.Faulted or ChargingState.Unavailable => PointState.OutOfService,
            _ => PointState.Unknown,
        };
}
