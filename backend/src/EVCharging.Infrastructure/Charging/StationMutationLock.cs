using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EVCharging.Infrastructure.Charging;

internal static class StationMutationLock
{
    public static Task<IDbContextTransaction?> BeginAsync(
        ChargingDbContext db,
        Guid stationId,
        CancellationToken ct
    ) => BeginAsync(db, stationId, [], ct);

    public static Task<IDbContextTransaction?> BeginAsync(
        ChargingDbContext db,
        Guid stationId,
        Guid incomingDeviceId,
        CancellationToken ct
    ) => BeginAsync(db, stationId, [incomingDeviceId], ct);

    private static async Task<IDbContextTransaction?> BeginAsync(
        ChargingDbContext db,
        Guid stationId,
        Guid[] incomingDeviceIds,
        CancellationToken ct
    )
    {
        if (!db.Database.IsRelational())
            return null;
        var mappedDevices = db
            .OcppConnectors.Where(x => x.StationId == stationId)
            .Select(x => x.ChargePointId)
            .Distinct();
        while (true)
        {
            var transaction = await db.Database.BeginTransactionAsync(ct);
            try
            {
                // Device processing takes the device lock first. Sort both the
                // current and incoming devices before locking the station.
                var devices = (await mappedDevices.ToListAsync(ct))
                    .Union(incomingDeviceIds)
                    .Order()
                    .ToArray();
                foreach (var device in devices)
                    await db.Database.ExecuteSqlInterpolatedAsync(
                        $"SELECT 1 FROM ocpp_charge_points WHERE id = {device} FOR UPDATE",
                        ct
                    );
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"SELECT 1 FROM charging_stations WHERE id = {stationId} FOR UPDATE",
                    ct
                );
                // A replacement may have committed while this request was
                // waiting on the old device. Retry in device-first order.
                if ((await mappedDevices.ToListAsync(ct)).All(devices.Contains))
                    return transaction;
            }
            catch
            {
                await transaction.DisposeAsync();
                throw;
            }
            await transaction.DisposeAsync();
        }
    }
}
