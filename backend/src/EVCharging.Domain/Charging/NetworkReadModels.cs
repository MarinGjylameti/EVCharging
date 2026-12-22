namespace EVCharging.Domain.Charging;

// Read models for the driver map and history. Demo fixtures are explicitly enabled.
public sealed class ChargingStation
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Code { get; set; } = "";
    public Guid? LocationId { get; set; }
    public string Name { get; set; } = "";
    public string City { get; set; } = "";
    public string Address { get; set; } = "";
    public double Latitude { get; set; }
    public double Longitude { get; set; }
    public string ConnectorType { get; set; } = "";
    public int ConnectorCount { get; set; }
    public decimal PowerKW { get; set; }
    public decimal PricePerKWh { get; set; }
    public string Currency { get; set; } = "EUR";
    public PointState Status { get; set; } = PointState.Available;

    // A manual outage or maintenance decision overrides fresh device telemetry.
    public ManualRestriction? ManualRestriction { get; set; }

    // Null for legacy/demo records. Live projections record their source and
    // both device and server times so readers can reject stale availability.
    public string? StatusSource { get; set; }
    public string? WarningCode { get; set; }
    public DateTimeOffset? StatusObservedAt { get; set; }
    public DateTimeOffset? StatusReceivedAt { get; set; }

    // Device estimates or calculations from capacity, fresh battery level and total power.
    public int? ForecastConnectorId { get; set; }
    public DateTimeOffset? ForecastAvailableAt { get; set; }
    public DateTimeOffset? ForecastObservedAt { get; set; }
    public string? ForecastSource { get; set; }
    public DateTimeOffset? ForecastValidUntil { get; set; }
    public bool IsArchived { get; set; }

    // Soft delete of an archived station: hidden from management, history stays.
    public DateTimeOffset? DeletedAt { get; set; }
    public bool IsDemo { get; set; }
    public long Version { get; set; }
}

public sealed class ChargingHistory
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid? DriverId { get; set; }
    public Guid StationId { get; set; }
    public ChargingStation Station { get; set; } = null!;
    public DateTimeOffset StartedAt { get; set; }
    public DateTimeOffset EndedAt { get; set; }
    public decimal EnergyKWh { get; set; }
    public decimal UnitPriceSnapshot { get; set; }
    public decimal TotalCost { get; set; }
    public string Currency { get; set; } = "EUR";
    public bool IsDemo { get; set; }
}
