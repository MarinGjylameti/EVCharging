using EVCharging.Domain.Auditing;
using EVCharging.Domain.Charging;
using EVCharging.Infrastructure.Identity;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace EVCharging.Tests;

public sealed partial class PostgreSqlChargingTests
{
    [PostgreSqlFact]
    public async Task AccountDeletionErasesProfileAuditDataAndRetainsUnlinkedHistory()
    {
        await using var test = await DatabaseTest.CreateAsync();
        using var scope = test.Scope();
        var accounts = scope.ServiceProvider.GetRequiredService<AccountService>();
        var driver = await accounts.RegisterAsync(
            new(
                "driver-delete@example.com",
                "a-long-driver-passphrase",
                "Arta",
                "Deda",
                "sq",
                Phone: "+355691234567"
            ),
            default
        );
        await using var seed = test.Context();
        var station = new ChargingStation { Code = "DELETION", Name = "Deletion test" };
        seed.Stations.Add(station);
        var now = DateTimeOffset.UtcNow;
        seed.ChargingHistory.Add(
            new ChargingHistory
            {
                DriverId = driver.User.Id,
                StationId = station.Id,
                StartedAt = now,
                EndedAt = now.AddMinutes(30),
                EnergyKWh = 12,
                UnitPriceSnapshot = .25m,
                TotalCost = 3,
            }
        );
        var audit = new AuditEntry
        {
            ActorId = driver.User.Id,
            ActorRole = "Driver",
            EntityId = driver.User.Id,
            Action = "ProfileChanged",
            ChangesJson = "{\"phone\":\"+355691234567\"}",
        };
        seed.Audit.Add(audit);
        await seed.SaveChangesAsync();

        // Use a fresh scope, as the HTTP endpoint does.
        using var request = test.Scope();
        await request
            .ServiceProvider.GetRequiredService<AccountService>()
            .DeleteDriverAsync(driver.User.Id, new("a-long-driver-passphrase"), default);

        await using var verify = test.Context();
        Assert.False(await verify.Accounts.AnyAsync(x => x.Id == driver.User.Id));
        Assert.False(await verify.Sessions.AnyAsync(x => x.UserId == driver.User.Id));
        var history = Assert.Single(await verify.ChargingHistory.ToListAsync());
        Assert.Null(history.DriverId);
        Assert.Equal(12, history.EnergyKWh);
        Assert.Equal(3, history.TotalCost);
        var storedAudit = await verify.Audit.SingleAsync(x => x.Id == audit.Id);
        Assert.Equal("ProfileChanged", storedAudit.Action);
        Assert.Equal(Guid.Empty, storedAudit.ActorId);
        Assert.Equal(Guid.Empty, storedAudit.EntityId);
        Assert.Null(storedAudit.ChangesJson);
    }
}
