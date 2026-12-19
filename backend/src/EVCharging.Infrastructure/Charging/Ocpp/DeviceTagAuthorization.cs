using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EVCharging.Domain.Identity;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EVCharging.Infrastructure.Charging.Ocpp;

internal static class DeviceTagAuthorization
{
    public static string Hash(string tag) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(tag)));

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
