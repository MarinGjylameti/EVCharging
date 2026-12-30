namespace EVCharging.Application.Charging;

// Read-only charger view for operators. Field names match the driver view so the
// same client can render it; it shows the connector's session whoever owns it.
public sealed record OperatorStationCharging(
    DriverStationDto Station,
    bool DeviceConnected,
    DriverChargingSession? Session,
    DriverConnectorState? Connector,
    ChargingDiagnostics? Diagnostics,
    string? DriverName,
    string? DriverEmail
)
{
    public bool CanConnect => false;
    public bool InUse => false;
    public ChargingConnectionDto? ConnectionRequest => null;
}

public interface IOperatorCharging
{
    Task<IReadOnlyList<DriverStationDto>> GetMapStationsAsync(Guid actorId, CancellationToken ct);

    Task<OperatorStationCharging> GetAsync(
        Guid actorId,
        Guid stationId,
        int? connectorNumber,
        CancellationToken ct
    );
}
