using EVCharging.Application.Charging;
using EVCharging.Domain.Charging;
using EVCharging.Domain.Identity;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace EVCharging.Tests;

public sealed class OperationsSummaryTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SummaryPreservesEmptyTotalsScopeDemoVisibilityAndPerSessionRounding(
        bool testMode
    )
    {
        using var factory = new ApiFactory(testMode: testMode);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
        var service = scope.ServiceProvider.GetRequiredService<IOperationsManagement>();
        var admin = new Account
        {
            Role = UserRole.Admin,
            Email = "summary@example.com",
            NormalizedEmail = "SUMMARY@EXAMPLE.COM",
        };
        db.Accounts.Add(admin);
        await db.SaveChangesAsync();
        var empty = await service.SummaryAsync(admin.Id, default);
        Assert.Equal(0, empty.ActiveSessions);
        Assert.Equal(0, empty.CompletedSessions);
        Assert.Equal(0m, empty.EnergyKWh);
        Assert.Equal(0m, empty.CalculatedCost);

        var visible = new ChargingStation { Code = "VISIBLE" };
        var archived = new ChargingStation { Code = "ARCHIVED", IsArchived = true };
        var demo = new ChargingStation { Code = "DEMO", IsDemo = true };
        var hidden = new ChargingStation { Code = "UNASSIGNED" };
        db.Stations.AddRange(visible, archived, demo, hidden);
        foreach (var station in new[] { visible, archived, demo })
            db.AdministratorGrants.Add(
                new AdministratorGrant { AdministratorId = admin.Id, StationId = station.Id }
            );
        var now = DateTimeOffset.Parse("2026-10-22T10:00:00Z");
        ChargingSession Session(
            ChargingStation station,
            decimal? energy,
            decimal price,
            bool completed = false,
            bool isDemo = false
        ) =>
            new(station.Id, price, "EUR", now)
            {
                EnergyKWh = energy,
                EndedAt = completed ? now.AddHours(1) : null,
                IsDemo = isDemo,
            };
        db.ChargingSessions.AddRange(
            Session(visible, .5m, .01m),
            Session(archived, .5m, .01m, completed: true),
            Session(visible, null, .35m),
            Session(visible, 1m, .35m, completed: true),
            Session(visible, 10m, .35m, completed: true, isDemo: true),
            Session(demo, 100m, .35m, completed: true),
            Session(hidden, 1000m, .35m)
        );
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var summary = await service.SummaryAsync(admin.Id, default);
        Assert.Equal(testMode ? 2 : 1, summary.Stations);
        Assert.Equal(2, summary.ActiveSessions);
        Assert.Equal(testMode ? 4 : 2, summary.CompletedSessions);
        Assert.Equal(testMode ? 112m : 2m, summary.EnergyKWh);
        Assert.Equal(testMode ? 38.87m : .37m, summary.CalculatedCost);
        Assert.Empty(db.ChangeTracker.Entries<ChargingSession>());
    }
}
