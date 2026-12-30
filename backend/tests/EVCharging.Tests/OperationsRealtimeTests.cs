using System.Net.Http.Json;
using System.Text.Json;
using EVCharging.Application.Charging;
using EVCharging.Domain.Charging;
using EVCharging.Domain.Identity;
using EVCharging.Infrastructure.Charging;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace EVCharging.Tests;

public sealed class OperationsRealtimeTests
{
    [Fact]
    public async Task ForecastOnlyUpdatesRemainPublicDeltasWithoutInvalidatingOperationsAnalytics()
    {
        await using var factory = new ApiFactory();
        using var client = factory.CreateClient();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
        var projection = scope.ServiceProvider.GetRequiredService<StationProjection>();
        var now = DateTimeOffset.UtcNow;
        var station = new EVCharging.Domain.Charging.ChargingStation
        {
            Code = "FORECAST",
            Name = "Forecast",
            City = "Tirane",
            Address = "Street",
            ConnectorCount = 1,
        };
        var connector = new EVCharging.Domain.Charging.ChargingConnector
        {
            StationId = station.Id,
            Number = 1,
            IsOnline = true,
            Status = EVCharging.Domain.Charging.ChargingState.Charging,
        };
        var session = new EVCharging.Domain.Charging.ChargingSession
        {
            PointId = station.Id,
            ConnectorId = connector.Id,
            ConnectorNumber = 1,
            StartedAt = now,
            StartReceivedAt = now,
            Status = EVCharging.Domain.Charging.ChargingState.Charging,
            BatteryCapacityKWh = 60,
            PowerKW = 22,
            PowerScope = "Total",
            StateOfCharge = 50,
            PowerReceivedAt = now,
            SocReceivedAt = now,
        };
        db.AddRange(station, connector, session);
        await db.SaveChangesAsync();
        async Task<StationChanged> ProjectAsync()
        {
            await projection.RefreshAsync(station.Id, CancellationToken.None);
            await db.SaveChangesAsync();
            var entry = await db.RealtimeOutbox.SingleAsync(x =>
                x.EntityId == station.Id && x.EntityVersion == station.Version
            );
            return JsonSerializer.Deserialize<StationChanged>(entry.PayloadJson)!;
        }
        Assert.False((await ProjectAsync()).TelemetryOnly);
        session.StateOfCharge = 55;
        session.SocReceivedAt = now.AddSeconds(1);
        var forecast = await ProjectAsync();
        Assert.True(forecast.TelemetryOnly);
        Assert.NotNull(forecast.Station);
        Assert.Equal("StationChanged", forecast.EventType);
        connector.Status = EVCharging.Domain.Charging.ChargingState.PausedByVehicle;
        Assert.False((await ProjectAsync()).TelemetryOnly);
    }

    [Fact]
    public async Task OperationsBusDeliversChangeNoticesWithoutSendingPrivateSessionDataToOtherDrivers()
    {
        var bus = new StationEventBus();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        await using var driver = bus.Subscribe(Guid.NewGuid(), timeout.Token)
            .GetAsyncEnumerator(timeout.Token);
        await using var operations = bus.SubscribeOperations(Guid.NewGuid(), timeout.Token)
            .GetAsyncEnumerator(timeout.Token);
        var driverNext = driver.MoveNextAsync().AsTask();
        var operatorNext = operations.MoveNextAsync().AsTask();
        var station = Guid.NewGuid();
        var privateId = Guid.NewGuid();
        bus.Publish(
            new(
                station,
                3,
                "Changed",
                Guid.NewGuid(),
                privateId,
                "SessionMeasured",
                "ChargingSession",
                Guid.NewGuid(),
                TelemetryOnly: true
            )
        );
        Assert.True(await operatorNext);
        Assert.Equal(privateId, operations.Current.EventId);
        Assert.Null(operations.Current.RecipientAccountId);
        Assert.Null(operations.Current.Session);
        Assert.Null(operations.Current.Command);
        Assert.True(operations.Current.TelemetryOnly);
        bus.Publish(
            new(station, 4, "Changed", EventId: Guid.NewGuid(), EventType: "SessionMeasured"),
            operationsOnly: true
        );
        var publicId = Guid.NewGuid();
        bus.Publish(new(station, 5, "Changed", EventId: publicId));
        Assert.True(await driverNext);
        Assert.Equal(publicId, driver.Current.EventId);
    }

    [Fact]
    public async Task OperatorSseFiltersEachResourceAndEndsAfterAccountRevocation()
    {
        await using var factory = new ApiFactory();
        using var http = factory.CreateClient();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        var response = await http.PostAsJsonAsync(
            "/api/v1/auth/register",
            new
            {
                email = "admin@sse.test",
                password = "admin-test-passphrase",
                firstName = "Test",
                lastName = "Admin",
                language = "sq",
                phone = "+355691234567",
            },
            timeout.Token
        );
        var auth = (
            await response.Content.ReadFromJsonAsync<EVCharging.Application.Identity.AuthResult>(
                timeout.Token
            )
        )!;
        var allowed = Guid.NewGuid();
        var denied = Guid.NewGuid();
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
            (await db.Accounts.SingleAsync(a => a.Id == auth.User.Id)).Role = UserRole.Admin;
            db.Stations.AddRange(
                new EVCharging.Domain.Charging.ChargingStation
                {
                    Id = allowed,
                    Code = "ALLOW",
                    Name = "Allowed",
                    City = "City",
                    Address = "Street",
                    ConnectorCount = 1,
                    PowerKW = 22,
                },
                new EVCharging.Domain.Charging.ChargingStation
                {
                    Id = denied,
                    Code = "DENY",
                    Name = "Denied",
                    City = "City",
                    Address = "Street",
                    ConnectorCount = 1,
                    PowerKW = 22,
                }
            );
            db.AdministratorGrants.Add(
                new() { AdministratorId = auth.User.Id, StationId = allowed }
            );
            await db.SaveChangesAsync();
        }
        http.DefaultRequestHeaders.Authorization = new("Bearer", auth.AccessToken);
        using var stream = await http.GetAsync(
            "/api/v1/admin/events",
            HttpCompletionOption.ResponseHeadersRead,
            timeout.Token
        );
        stream.EnsureSuccessStatusCode();
        using var reader = new StreamReader(await stream.Content.ReadAsStreamAsync(timeout.Token));
        while (await reader.ReadLineAsync(timeout.Token) is { } line)
            if (line == "")
                break;
        var bus = factory.Services.GetRequiredService<StationEventBus>();
        bus.Publish(
            new(
                denied,
                1,
                "Changed",
                Guid.NewGuid(),
                EventId: Guid.NewGuid(),
                EventType: "DeniedPrivate"
            )
        );
        bus.Publish(
            new(
                allowed,
                2,
                "Changed",
                Guid.NewGuid(),
                EventId: Guid.NewGuid(),
                EventType: "SessionMeasured",
                TelemetryOnly: true
            )
        );
        string? data = null;
        while (await reader.ReadLineAsync(timeout.Token) is { } line)
            if (line.StartsWith("data: "))
            {
                data = line[6..];
                break;
            }
        Assert.NotNull(data);
        var notice = JsonDocument.Parse(data!).RootElement;
        Assert.Equal(allowed, notice.GetProperty("stationId").GetGuid());
        Assert.Equal("SessionMeasured", notice.GetProperty("eventType").GetString());
        Assert.True(notice.GetProperty("telemetryOnly").GetBoolean());
        Assert.False(notice.TryGetProperty("session", out _));
        Assert.False(notice.TryGetProperty("recipientAccountId", out _));
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
            db.AdministratorGrants.RemoveRange(await db.AdministratorGrants.ToListAsync());
            (await db.Accounts.SingleAsync(a => a.Id == auth.User.Id)).IsActive = false;
            await db.SaveChangesAsync();
        }
        bus.Publish(
            new(allowed, 3, "Changed", EventId: Guid.NewGuid(), EventType: "RevokedPrivate")
        );
        Assert.DoesNotContain("RevokedPrivate", await reader.ReadToEndAsync(timeout.Token));
    }

    [Fact]
    public async Task OperatorMapScopesStationsAndLiveDeltasToCurrentGrants()
    {
        await using var factory = new ApiFactory();
        using var admin = factory.CreateClient();
        using var unassignedAdmin = factory.CreateClient();
        using var superadmin = factory.CreateClient();
        using var driver = factory.CreateClient();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        async Task<EVCharging.Application.Identity.AuthResult> RegisterAsync(string email)
        {
            var response = await admin.PostAsJsonAsync(
                "/api/v1/auth/register",
                new
                {
                    email,
                    password = "map-test-passphrase",
                    firstName = "Map",
                    lastName = "User",
                    language = "sq",
                    phone = "+355691234567",
                },
                timeout.Token
            );
            return (
                await response.Content.ReadFromJsonAsync<EVCharging.Application.Identity.AuthResult>(
                    timeout.Token
                )
            )!;
        }
        var adminAuth = await RegisterAsync("admin@map.test");
        var unassignedAuth = await RegisterAsync("unassigned@map.test");
        var superadminAuth = await RegisterAsync("superadmin@map.test");
        var driverAuth = await RegisterAsync("driver@map.test");
        var station = Guid.NewGuid();
        var otherStation = Guid.NewGuid();
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
            (await db.Accounts.SingleAsync(a => a.Id == adminAuth.User.Id)).Role = UserRole.Admin;
            (await db.Accounts.SingleAsync(a => a.Id == unassignedAuth.User.Id)).Role =
                UserRole.Admin;
            (await db.Accounts.SingleAsync(a => a.Id == superadminAuth.User.Id)).Role =
                UserRole.Superadmin;
            var location = new ChargingLocation { Name = "Assigned location", City = "Tirane" };
            db.Locations.Add(location);
            db.AdministratorGrants.Add(
                new AdministratorGrant
                {
                    AdministratorId = adminAuth.User.Id,
                    LocationId = location.Id,
                }
            );
            db.Stations.AddRange(
                new ChargingStation
                {
                    Id = station,
                    LocationId = location.Id,
                    Code = "MAP",
                    Name = "Assigned point",
                    ConnectorCount = 1,
                },
                new ChargingStation
                {
                    Id = otherStation,
                    Code = "OTHER",
                    ConnectorCount = 1,
                },
                new ChargingStation
                {
                    LocationId = location.Id,
                    Code = "ARCHIVED",
                    IsArchived = true,
                    ConnectorCount = 1,
                },
                new ChargingStation
                {
                    LocationId = location.Id,
                    Code = "DEMO",
                    IsDemo = true,
                    ConnectorCount = 1,
                }
            );
            await db.SaveChangesAsync();
        }
        admin.DefaultRequestHeaders.Authorization = new("Bearer", adminAuth.AccessToken);
        unassignedAdmin.DefaultRequestHeaders.Authorization = new(
            "Bearer",
            unassignedAuth.AccessToken
        );
        superadmin.DefaultRequestHeaders.Authorization = new("Bearer", superadminAuth.AccessToken);
        driver.DefaultRequestHeaders.Authorization = new("Bearer", driverAuth.AccessToken);
        const string mapPath = "/api/v1/admin/map/stations";
        async Task<Guid[]> MapIdsAsync(HttpClient client, string path = mapPath) =>
            (await client.GetFromJsonAsync<DriverStationDto[]>(path, timeout.Token))!
                .Select(x => x.Id)
                .Order()
                .ToArray();

        Assert.Equal(new[] { station }, await MapIdsAsync(admin));
        Assert.Empty(await MapIdsAsync(unassignedAdmin));
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
            db.AdministratorGrants.Add(
                new AdministratorGrant
                {
                    AdministratorId = unassignedAuth.User.Id,
                    StationId = otherStation,
                }
            );
            await db.SaveChangesAsync(timeout.Token);
        }
        Assert.Equal(new[] { otherStation }, await MapIdsAsync(unassignedAdmin));
        var fullMap = new[] { station, otherStation }.Order().ToArray();
        Assert.Equal(fullMap, await MapIdsAsync(superadmin));
        Assert.Equal(fullMap, await MapIdsAsync(driver, "/api/v1/driver/stations"));
        Assert.Equal(
            System.Net.HttpStatusCode.Forbidden,
            (await driver.GetAsync(mapPath, timeout.Token)).StatusCode
        );
        Assert.Equal(
            System.Net.HttpStatusCode.Forbidden,
            (await driver.GetAsync("/api/v1/admin/map/events", timeout.Token)).StatusCode
        );
        Assert.Equal(
            System.Net.HttpStatusCode.Forbidden,
            (await admin.GetAsync("/api/v1/driver/stations", timeout.Token)).StatusCode
        );
        using var stream = await admin.GetAsync(
            "/api/v1/admin/map/events",
            HttpCompletionOption.ResponseHeadersRead,
            timeout.Token
        );
        stream.EnsureSuccessStatusCode();
        using var reader = new StreamReader(await stream.Content.ReadAsStreamAsync(timeout.Token));
        while (await reader.ReadLineAsync(timeout.Token) is { } line)
            if (line == "")
                break;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
            var grant = await db.AdministratorGrants.SingleAsync(
                x => x.AdministratorId == adminAuth.User.Id,
                timeout.Token
            );
            grant.LocationId = null;
            grant.StationId = otherStation;
            await db.SaveChangesAsync(timeout.Token);
        }
        var bus = factory.Services.GetRequiredService<StationEventBus>();
        bus.Publish(new(station, 1, "Changed", EventType: "StationChanged"));
        bus.Publish(
            new(
                otherStation,
                1,
                "Changed",
                driverAuth.User.Id,
                Guid.NewGuid(),
                "OtherDriverPrivate"
            )
        );
        var command = new ChargingCommandResult(
            "RemoteStartTransaction",
            true,
            null,
            null,
            DateTimeOffset.UtcNow
        );
        bus.Publish(
            new(
                otherStation,
                2,
                "Changed",
                EventId: Guid.NewGuid(),
                EventType: "StationChanged",
                Command: command
            )
        );
        string? data = null;
        while (await reader.ReadLineAsync(timeout.Token) is { } line)
            if (line.StartsWith("data: ") && line != "data: {}")
            {
                data = line[6..];
                break;
            }
        Assert.NotNull(data);
        var notice = JsonDocument.Parse(data!).RootElement;
        Assert.Equal(otherStation, notice.GetProperty("stationId").GetGuid());
        Assert.Equal("StationChanged", notice.GetProperty("eventType").GetString());
        Assert.Equal(JsonValueKind.Null, notice.GetProperty("session").ValueKind);
        Assert.Equal(JsonValueKind.Null, notice.GetProperty("connector").ValueKind);
        Assert.Equal(JsonValueKind.Null, notice.GetProperty("command").ValueKind);
    }

    [Fact]
    public async Task OperatorSeesAnotherDriversActiveChargeWithItsOwnerAndDiagnostics()
    {
        await using var factory = new ApiFactory();
        using var admin = factory.CreateClient();
        using var other = factory.CreateClient();
        async Task<EVCharging.Application.Identity.AuthResult> RegisterAsync(string email)
        {
            var response = await admin.PostAsJsonAsync(
                "/api/v1/auth/register",
                new
                {
                    email,
                    password = "charger-test-passphrase",
                    firstName = "Ana",
                    lastName = "Driver",
                    language = "sq",
                    phone = "+355691234567",
                }
            );
            return (
                await response.Content.ReadFromJsonAsync<EVCharging.Application.Identity.AuthResult>()
            )!;
        }
        var adminAuth = await RegisterAsync("admin@charger.test");
        var driverAuth = await RegisterAsync("owner@charger.test");
        var otherAuth = await RegisterAsync("other@charger.test");
        var scopedAuth = await RegisterAsync("scoped@charger.test");
        var now = DateTimeOffset.UtcNow;
        var station = new EVCharging.Domain.Charging.ChargingStation
        {
            Code = "VIEW",
            Name = "Viewed",
            City = "Tirane",
            Address = "Street",
            ConnectorCount = 2,
            PowerKW = 22,
        };
        var connector = new EVCharging.Domain.Charging.ChargingConnector
        {
            StationId = station.Id,
            Number = 2,
            IsOnline = true,
            Status = EVCharging.Domain.Charging.ChargingState.Charging,
        };
        var session = new EVCharging.Domain.Charging.ChargingSession
        {
            PointId = station.Id,
            ConnectorId = connector.Id,
            ConnectorNumber = 2,
            StartedAt = now,
            StartReceivedAt = now,
            Status = EVCharging.Domain.Charging.ChargingState.Charging,
            EnergyKWh = 3.5m,
        };
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
            (await db.Accounts.SingleAsync(a => a.Id == adminAuth.User.Id)).Role =
                UserRole.Superadmin;
            (await db.Accounts.SingleAsync(a => a.Id == scopedAuth.User.Id)).Role = UserRole.Admin;
            db.AddRange(station, connector, session);
            db.ChargingConnectionRequests.Add(
                new()
                {
                    DriverId = driverAuth.User.Id,
                    StationId = station.Id,
                    ConnectorNumber = 2,
                    State = "Linked",
                    CreatedAt = now,
                    ExpiresAt = now.AddMinutes(30),
                    LinkedAt = now,
                    SessionId = session.Id,
                }
            );
            await db.SaveChangesAsync();
        }
        admin.DefaultRequestHeaders.Authorization = new("Bearer", adminAuth.AccessToken);
        other.DefaultRequestHeaders.Authorization = new("Bearer", otherAuth.AccessToken);
        var view = await admin.GetFromJsonAsync<JsonElement>(
            $"/api/v1/admin/stations/{station.Id}/charging"
        );
        Assert.Equal(2, view.GetProperty("connector").GetProperty("number").GetInt32());
        Assert.Equal(session.Id, view.GetProperty("session").GetProperty("id").GetGuid());
        Assert.Equal(3.5m, view.GetProperty("session").GetProperty("energyKWh").GetDecimal());
        Assert.Equal("Ana Driver", view.GetProperty("driverName").GetString());
        Assert.Equal("owner@charger.test", view.GetProperty("driverEmail").GetString());
        Assert.False(view.GetProperty("inUse").GetBoolean());
        Assert.False(view.GetProperty("canConnect").GetBoolean());
        var idle = await admin.GetFromJsonAsync<JsonElement>(
            $"/api/v1/admin/stations/{station.Id}/charging?connector=1"
        );
        Assert.Equal(JsonValueKind.Null, idle.GetProperty("session").ValueKind);
        Assert.Equal(
            System.Net.HttpStatusCode.BadRequest,
            (
                await admin.GetAsync($"/api/v1/admin/stations/{station.Id}/charging?connector=3")
            ).StatusCode
        );
        Assert.Equal(
            System.Net.HttpStatusCode.Forbidden,
            (await other.GetAsync($"/api/v1/admin/stations/{station.Id}/charging")).StatusCode
        );
        using var scoped = factory.CreateClient();
        scoped.DefaultRequestHeaders.Authorization = new("Bearer", scopedAuth.AccessToken);
        Assert.Equal(
            System.Net.HttpStatusCode.NotFound,
            (await scoped.GetAsync($"/api/v1/admin/stations/{station.Id}/charging")).StatusCode
        );
        var driverView = await other.GetFromJsonAsync<JsonElement>(
            $"/api/v1/driver/stations/{station.Id}/charging?connector=2"
        );
        Assert.True(driverView.GetProperty("inUse").GetBoolean());
        Assert.Equal(JsonValueKind.Null, driverView.GetProperty("session").ValueKind);
    }
}
