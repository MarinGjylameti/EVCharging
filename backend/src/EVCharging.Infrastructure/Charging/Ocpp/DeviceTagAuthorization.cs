using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EVCharging.Domain.Identity;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EVCharging.Infrastructure.Charging.Ocpp;

internal static class DeviceTagAuthorization
{
    private const string AppStartTagPrefix = "APP-";

    public static string Hash(string tag) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(tag)));

    // The expiry and connector identify this reservation across the HTTP and OCPP requests.
    public static string AppStartTag(Guid connectorId, Guid driverId, DateTimeOffset until)
    {
        var reservation = string.Create(
            CultureInfo.InvariantCulture,
            $"{connectorId:N}:{driverId:N}:{until.ToUnixTimeMilliseconds()}"
        );
        return AppStartTagPrefix + Hash(reservation)[..16];
    }

    public static async Task<bool> AuthorizeAppStartAsync(
        ChargingDbContext db,
        Guid deviceId,
        string tag,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        if (!tag.StartsWith(AppStartTagPrefix, StringComparison.Ordinal))
            return false;
        var pending = await db
            .OcppConnectors.AsNoTracking()
            .Where(x =>
                x.ChargePointId == deviceId
                && x.BusinessConnectorId != null
                && x.RemoteStartUntil > now
            )
            .ToListAsync(ct);
        foreach (var connector in pending)
            if (await ResolveAppStartAsync(db, connector, tag, now, ct) is not null)
                return true;
        return false;
    }

    public static async Task<Guid?> ResolveAppStartAsync(
        ChargingDbContext db,
        OcppConnector connector,
        string tag,
        DateTimeOffset now,
        CancellationToken ct
    )
    {
        if (
            !tag.StartsWith(AppStartTagPrefix, StringComparison.Ordinal)
            || connector.RemoteStartDriverId is not { } driverId
            || connector.RemoteStartUntil is not { } until
            || until <= now
            || tag != AppStartTag(connector.Id, driverId, until)
        )
            return null;

        if (db.Database.IsRelational())
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT 1 FROM accounts WHERE id = {driverId} FOR UPDATE",
                ct
            );
        var eligible = await db.Accounts.AnyAsync(
            a =>
                a.Id == driverId
                && a.Role == UserRole.Driver
                && a.IsActive
                && a.ArchivedAt == null
                && string.IsNullOrWhiteSpace(a.ChargingCardId),
            ct
        );
        return eligible ? driverId : null;
    }

    public static string[] Hashes(OcppChargePoint device) =>
        string.IsNullOrEmpty(device.AuthorizedTagHashesJson)
            ? []
            : JsonSerializer.Deserialize<string[]>(device.AuthorizedTagHashesJson) ?? [];

    public static async Task<(bool Accepted, Guid? DriverId)> ResolveAsync(
        ChargingDbContext db,
        OcppChargePoint device,
        string tag,
        OcppOptions options,
        CancellationToken ct
    )
    {
        if (device.ProvisionedSerialNumber is null)
            return (
                options.SimulatorEnabled
                    && options.SimulatorIdentities.Contains(device.Identity, StringComparer.Ordinal)
                    && tag == options.SimulatorTagId,
                null
            );

        // Keep the owner stable through the transaction that links the session.
        if (db.Database.IsRelational())
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT 1 FROM accounts WHERE charging_card_id = {tag} FOR UPDATE",
                ct
            );
        var account = await db
            .Accounts.AsNoTracking()
            .Where(a => a.ChargingCardId == tag)
            .Select(a => new
            {
                a.Id,
                a.Role,
                a.IsActive,
                a.ArchivedAt,
            })
            .SingleOrDefaultAsync(ct);
        if (account is not null)
            return account is { Role: UserRole.Driver, IsActive: true, ArchivedAt: null }
                ? (true, account.Id)
                : (false, null);

        if (
            device.AssignedDriverId is not null
            && (device.DriverCardIdTag == tag || options.TestMode && device.DriverCardIdTag is null)
        )
            return (true, device.AssignedDriverId);
        return (Hashes(device).Contains(Hash(tag), StringComparer.Ordinal), null);
    }
}
