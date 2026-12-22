using System.Text.RegularExpressions;
using EVCharging.Application.Charging;
using EVCharging.Application.Common;
using EVCharging.Domain.Charging;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EVCharging.Infrastructure.Charging;

public sealed partial class OperationsManagementService
{
    public async Task<DeviceDto> UpdateDeviceIdentityAsync(
        Guid actorId,
        Guid stationId,
        DeviceIdentityInput input,
        CancellationToken ct
    )
    {
        var actor = await access.ActorAsync(actorId, ct);
        var targetId = await FindDeviceIdAsync(input.Identity, ct);
        await using var transaction = targetId is { } deviceId
            ? await StationMutationLock.BeginAsync(db, stationId, deviceId, ct)
            : await StationMutationLock.BeginAsync(db, stationId, ct);
        var station = await access.StationAsync(actor, stationId, ct);
        var device =
            await MappedDeviceAsync(stationId, ct)
            ?? throw new RequestFailure(404, "device_not_found", "Device not found.");
        if (station.IsArchived || station.IsDemo || device.ProvisionedSerialNumber is null)
            throw new RequestFailure(
                409,
                "device_unavailable",
                "Choose an active physical station."
            );
        Version(device.ManagementVersion, input.Version);
        if (input.Identity is null || !Regex.IsMatch(input.Identity, "^[A-Za-z0-9_-]{2,40}\\z"))
            throw new RequestFailure(
                400,
                "invalid_device_identity",
                "Enter the charger's exact Charge Point ID (2–40 letters, digits, underscores or hyphens)."
            );
        if (input.Identity.StartsWith("SIM-", StringComparison.Ordinal))
            throw new RequestFailure(
                400,
                "reserved_device_identity",
                "SIM- is reserved for demo chargers."
            );
        if (input.Identity == device.Identity)
            return await DeviceDetailsAsync(device, ct);
        if (
            await db.ChargingSessions.AnyAsync(s => s.PointId == stationId && s.EndedAt == null, ct)
        )
            throw new RequestFailure(
                409,
                "station_busy",
                "Finish the active charge before changing the device identity."
            );
        var target = await db.OcppChargePoints.SingleOrDefaultAsync(
            d => d.Identity == input.Identity,
            ct
        );
        EnsureDeviceIdentityStable(target, targetId);
        var before = new { device.Id, device.Identity };
        if (target is null)
        {
            // Future handshakes use the new ID while existing sockets retain their device key.
            device.Identity = input.Identity;
            device.ManagementVersion++;
        }
        else
        {
            await AssignDiscoveredDeviceAsync(station, device, target, ct);
            device = target;
        }
        access.Audit(
            actor,
            stationId,
            "DeviceIdentityChanged",
            before,
            new { device.Id, device.Identity }
        );
        ChargingRealtime.StageOperations(
            db,
            stationId,
            "DeviceChanged",
            "Device",
            device.Id,
            device.ManagementVersion,
            clock.GetUtcNow()
        );
        await db.SaveChangesAsync(ct);
        if (transaction is not null)
            await transaction.CommitAsync(ct);
        signal.Notify();
        return await DeviceDetailsAsync(device, ct);
    }

    private async Task AssignDiscoveredDeviceAsync(
        ChargingStation station,
        OcppChargePoint current,
        OcppChargePoint target,
        CancellationToken ct
    )
    {
        if (
            target.ProvisionedSerialNumber is null
            || target.ProtocolVersion != "1.6J"
            || await db.OcppConnectors.AnyAsync(
                c =>
                    c.ChargePointId == target.Id
                    && (c.StationId != null || c.BusinessConnectorId != null),
                ct
            )
        )
            throw new RequestFailure(
                409,
                "device_already_provisioned",
                "This Charge Point ID is already assigned or cannot be assigned as a physical charger."
            );
        var now = clock.GetUtcNow();
        if (
            await db.OcppChargingTransactions.AnyAsync(
                t =>
                    (t.ChargePointId == current.Id || t.ChargePointId == target.Id)
                    && t.StoppedAt == null,
                ct
            )
            || await db.OcppConnectors.AnyAsync(
                c => c.StationId == station.Id && c.RemoteStartUntil > now,
                ct
            )
        )
            throw new RequestFailure(
                409,
                "station_busy",
                "Finish the active charge or pending start before assigning another charger."
            );

        await hardwareProjection.InvalidateDeviceAsync(current.Id, ct);
        var previousMappings = await db
            .OcppConnectors.Where(c => c.ChargePointId == current.Id && c.StationId == station.Id)
            .ToListAsync(ct);
        foreach (var mapping in previousMappings)
        {
            mapping.StationId = null;
            mapping.BusinessConnectorId = null;
            mapping.RemoteStartDriverId = null;
            mapping.RemoteStartUntil = null;
        }
        target.AssignedDriverId = current.AssignedDriverId;
        target.DriverCardIdTag = current.DriverCardIdTag;
        target.DriverAssignmentSince = current.DriverAssignmentSince is null ? null : now;
        target.AuthorizedTagHashesJson = current.AuthorizedTagHashesJson;
        target.ManagementVersion =
            Math.Max(current.ManagementVersion, target.ManagementVersion) + 1;
        current.AssignedDriverId = null;
        current.DriverCardIdTag = null;
        current.DriverAssignmentSince = null;
        current.AuthorizedTagHashesJson = "[]";
        current.ManagementVersion++;

        // Release the unique business connector bindings before assigning them.
        // Sessions, protocol records and sockets retain their original device IDs.
        await db.SaveChangesAsync(ct);
        await MapStationConnectorsAsync(station, target, ct);
        await db.SaveChangesAsync(ct);
        await hardwareProjection.ApplyMappedReportsAsync(station.Id, 1, ct);
    }
}
