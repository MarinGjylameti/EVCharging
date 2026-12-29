using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EVCharging.Application.Identity;
using EVCharging.Domain.Charging;
using EVCharging.Domain.Identity;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace EVCharging.Tests;

public sealed class AccountApiTests : IDisposable
{
    private readonly ApiFactory factory = new();

    private HttpClient Client() => factory.CreateClient();

    private static object Registration(
        string email = "driver@example.com",
        string language = "sq"
    ) =>
        new
        {
            email,
            password = "a-long-driver-passphrase",
            phone = "+355691234567",
            firstName = "Arta",
            lastName = "Deda",
            language,
        };

    private async Task<(HttpClient Client, AuthResult Auth)> Register(
        string email = "driver@example.com"
    )
    {
        var client = Client();
        var response = await client.PostAsJsonAsync("/api/v1/auth/register", Registration(email));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var auth = (await response.Content.ReadFromJsonAsync<AuthResult>())!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            auth.AccessToken
        );
        return (client, auth);
    }

    [Fact]
    public async Task AccountDeletionChecksPasswordAndKeepsChargingTotalsWithoutTheDriver()
    {
        var (client, auth) = await Register();
        var (other, otherAuth) = await Register("second@example.com");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
        var station = new ChargingStation { Name = "Test point" };
        var now = DateTimeOffset.UtcNow;
        db.Stations.Add(station);
        db.ChargingHistory.AddRange(
            new ChargingHistory
            {
                DriverId = auth.User.Id,
                StationId = station.Id,
                StartedAt = now,
                EndedAt = now.AddMinutes(30),
                EnergyKWh = 8,
                UnitPriceSnapshot = .25m,
                TotalCost = 2,
            },
            new ChargingHistory
            {
                DriverId = otherAuth.User.Id,
                StationId = station.Id,
                StartedAt = now,
                EndedAt = now.AddMinutes(30),
                EnergyKWh = 4,
                UnitPriceSnapshot = .25m,
                TotalCost = 1,
            }
        );
        var removedHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("test-card")));
        var otherHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("keep-card")));
        db.OcppChargePoints.Add(
            new OcppChargePoint
            {
                AssignedDriverId = auth.User.Id,
                DriverCardIdTag = "test-card",
                AuthorizedTagHashesJson = JsonSerializer.Serialize(
                    new[] { removedHash, otherHash }
                ),
            }
        );
        await db.SaveChangesAsync();

        var wrong = await client.PostAsJsonAsync(
            "/api/v1/auth/delete-account",
            new { currentPassword = "incorrect" }
        );
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/me")).StatusCode);

        var deleted = await client.PostAsJsonAsync(
            "/api/v1/auth/delete-account",
            new { currentPassword = "a-long-driver-passphrase" }
        );
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await other.GetAsync("/api/v1/me")).StatusCode);
        Assert.False(await db.Accounts.AnyAsync(x => x.Id == auth.User.Id));
        Assert.False(await db.Sessions.AnyAsync(x => x.UserId == auth.User.Id));
        var history = await db.ChargingHistory.AsNoTracking().SingleAsync(x => x.DriverId == null);
        Assert.Equal(station.Id, history.StationId);
        Assert.Equal(8, history.EnergyKWh);
        Assert.Equal(.25m, history.UnitPriceSnapshot);
        Assert.Equal(2, history.TotalCost);
        Assert.True(await db.ChargingHistory.AnyAsync(x => x.DriverId == otherAuth.User.Id));
        var device = await db.OcppChargePoints.AsNoTracking().SingleAsync();
        Assert.Null(device.AssignedDriverId);
        Assert.Null(device.DriverCardIdTag);
        Assert.Equal(
            new[] { otherHash },
            JsonSerializer.Deserialize<string[]>(device.AuthorizedTagHashesJson)
        );
    }

    [Fact]
    public async Task AccountDeletionCannotInterruptActiveCharging()
    {
        var (client, auth) = await Register();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
        var session = new ChargingSession
        {
            PointId = Guid.NewGuid(),
            ConnectorId = Guid.NewGuid(),
        };
        db.ChargingSessions.Add(session);
        db.ChargingConnectionRequests.Add(
            new ChargingConnectionRequest
            {
                DriverId = auth.User.Id,
                StationId = session.PointId,
                SessionId = session.Id,
                State = "Linked",
                LinkedAt = DateTimeOffset.UtcNow,
            }
        );
        await db.SaveChangesAsync();

        var failed = await client.PostAsJsonAsync(
            "/api/v1/auth/delete-account",
            new { currentPassword = "a-long-driver-passphrase" }
        );
        Assert.Equal(HttpStatusCode.Conflict, failed.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/me")).StatusCode);
        Assert.True(
            await db.ChargingSessions.AnyAsync(x => x.Id == session.Id && x.EndedAt == null)
        );
    }

    [Theory]
    [InlineData("47ab986", true)]
    [InlineData("", false)]
    [InlineData("other", false)]
    public async Task RegistrationAuditsOnlyRecognizedPrivacyAcceptance(
        string version,
        bool accepted
    )
    {
        var payload = JsonSerializer
            .SerializeToElement(Registration())
            .Deserialize<Dictionary<string, string>>()!;
        payload["privacyPolicyVersion"] = version;
        var response = await Client().PostAsJsonAsync("/api/v1/auth/register", payload);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
        if (!accepted)
        {
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.False(await db.Accounts.AnyAsync());
            Assert.False(await db.Audit.AnyAsync());
            return;
        }
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var audit = await db.Audit.SingleAsync();
        Assert.Equal((await db.Accounts.SingleAsync()).Id, audit.ActorId);
        using var changes = JsonDocument.Parse(audit.ChangesJson!);
        Assert.Equal(
            version,
            changes.RootElement.GetProperty("acceptedPrivacyPolicyVersion").GetString()
        );
    }

    [Fact]
    public async Task RegistrationStoresHashedCredentialsAndAlwaysCreatesDriver()
    {
        var (client, auth) = await Register();
        Assert.Equal("DRIVER", auth.User.Role);
        Assert.Equal("sq", auth.User.Language);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
        var user = await db.Accounts.SingleAsync();
        Assert.NotEqual("a-long-driver-passphrase", user.PasswordHash);
        Assert.NotEqual(auth.AccessToken, (await db.Sessions.SingleAsync()).TokenHash);
        var registration = await db.Audit.SingleAsync();
        Assert.Equal("DriverRegistered", registration.Action);
        Assert.Null(registration.ChangesJson);
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await client.GetAsync("/api/v1/admin/access")).StatusCode
        );
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await client.GetAsync("/api/v1/administrators")).StatusCode
        );
    }

    [Fact]
    public async Task CraftedRoleAndOwnerFieldsAreRejected()
    {
        var client = Client();
        var response = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new
            {
                email = "attacker@example.com",
                password = "a-long-driver-passphrase",
                phone = "+355691234567",
                firstName = "A",
                lastName = "B",
                language = "en",
                role = "SUPERADMIN",
            }
        );
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using var scope = factory.Services.CreateScope();
        Assert.Empty(
            await scope
                .ServiceProvider.GetRequiredService<ChargingDbContext>()
                .Accounts.ToListAsync()
        );
    }

    [Fact]
    public async Task DuplicateEmailAndInvalidPasswordAreRejected()
    {
        var (client, _) = await Register();
        Assert.Equal(
            HttpStatusCode.Conflict,
            (
                await client.PostAsJsonAsync(
                    "/api/v1/auth/register",
                    Registration("DRIVER@EXAMPLE.COM")
                )
            ).StatusCode
        );
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (
                await client.PostAsJsonAsync(
                    "/api/v1/auth/login",
                    new { email = "driver@example.com", password = "wrong" }
                )
            ).StatusCode
        );
    }

    [Fact]
    public async Task LanguagePersistsAndStaleVersionCannotOverwriteSettings()
    {
        var (client, auth) = await Register();
        var response = await client.PatchAsJsonAsync(
            "/api/v1/me/settings",
            new
            {
                language = "en",
                pushEnabled = true,
                version = auth.User.Version,
            }
        );
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var user = (await response.Content.ReadFromJsonAsync<UserDto>())!;
        Assert.Equal("en", user.Language);
        Assert.True(user.PushEnabled);
        Assert.Equal(
            HttpStatusCode.PreconditionFailed,
            (
                await client.PatchAsJsonAsync(
                    "/api/v1/me/settings",
                    new
                    {
                        language = "sq",
                        pushEnabled = false,
                        version = auth.User.Version,
                    }
                )
            ).StatusCode
        );
        Assert.Equal("en", (await client.GetFromJsonAsync<UserDto>("/api/v1/me"))!.Language);
    }

    [Fact]
    public async Task LogoutRevokesBearerToken()
    {
        var (client, _) = await Register();
        Assert.Equal(
            HttpStatusCode.NoContent,
            (await client.PostAsync("/api/v1/auth/logout", null)).StatusCode
        );
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/me")).StatusCode);
    }

    [Fact]
    public async Task PasswordChangeRevokesOtherSessionsAndDisablesDevices()
    {
        var (client, _) = await Register();
        await client.PostAsJsonAsync(
            "/api/v1/me/devices",
            new { token = "ExpoPushToken[device123]", platform = "android" }
        );
        var other = await client.PostAsJsonAsync(
            "/api/v1/auth/login",
            new { email = "driver@example.com", password = "a-long-driver-passphrase" }
        );
        var otherAuth = (await other.Content.ReadFromJsonAsync<AuthResult>())!;
        Assert.Equal(
            HttpStatusCode.NoContent,
            (
                await client.PostAsJsonAsync(
                    "/api/v1/auth/password",
                    new
                    {
                        currentPassword = "a-long-driver-passphrase",
                        newPassword = "a-new-long-driver-passphrase",
                    }
                )
            ).StatusCode
        );
        client.DefaultRequestHeaders.Authorization = new("Bearer", otherAuth.AccessToken);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/me")).StatusCode);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
        Assert.All(await db.Sessions.ToListAsync(), x => Assert.NotNull(x.RevokedAt));
        Assert.False((await db.Devices.SingleAsync()).IsActive);
    }

    [Fact]
    public async Task DeactivatedAccountLosesExistingAccess()
    {
        var (client, auth) = await Register();
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
            (await db.Accounts.SingleAsync(x => x.Id == auth.User.Id)).IsActive = false;
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/me")).StatusCode);
    }

    [Fact]
    public async Task SuperadminAccessIsEnforcedOnServer()
    {
        var (client, auth) = await Register();
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
            (await db.Accounts.SingleAsync(x => x.Id == auth.User.Id)).Role = UserRole.Superadmin;
            await db.SaveChangesAsync();
        }
        Assert.Equal(
            HttpStatusCode.OK,
            (await client.GetAsync("/api/v1/administrators")).StatusCode
        );
    }

    [Fact]
    public async Task InvalidLanguageAndDeviceCannotBeRegistered()
    {
        var (client, auth) = await Register();
        Assert.Equal(
            HttpStatusCode.BadRequest,
            (
                await client.PatchAsJsonAsync(
                    "/api/v1/me/settings",
                    new
                    {
                        language = "de",
                        pushEnabled = false,
                        version = auth.User.Version,
                    }
                )
            ).StatusCode
        );
        Assert.Equal(
            HttpStatusCode.BadRequest,
            (
                await client.PostAsJsonAsync(
                    "/api/v1/me/devices",
                    new { token = "not-a-token", platform = "android" }
                )
            ).StatusCode
        );
    }

    public void Dispose() => factory.Dispose();

    [Theory]
    [InlineData(" +355 (69) 123-4567 ", "+355691234567")]
    [InlineData("00355 69 1234567", "+355691234567")]
    [InlineData("+4915112345678", "+4915112345678")]
    public async Task RegistrationPersistsContactDetailsAndCreatesAnIndependentDriver(
        string phone,
        string expected
    )
    {
        var client = Client();
        var response = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterRequest(
                " new@example.com ",
                "a-long-driver-passphrase",
                " Arta ",
                " Deda ",
                "en",
                phone
            )
        );
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var auth = (await response.Content.ReadFromJsonAsync<AuthResult>())!;
        Assert.Equal("Arta", auth.User.FirstName);
        Assert.Equal("Deda", auth.User.LastName);
        Assert.Equal("new@example.com", auth.User.Email);
        Assert.Equal(expected, auth.User.Phone);
        Assert.Equal("DRIVER", auth.User.Role);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            auth.AccessToken
        );
        Assert.Equal(expected, (await client.GetFromJsonAsync<UserDto>("/api/v1/me"))!.Phone);
        Assert.Equal("[]", await client.GetStringAsync("/api/v1/driver/history"));
        var login = await client.PostAsJsonAsync(
            "/api/v1/auth/login",
            new LoginRequest("NEW@EXAMPLE.COM", "a-long-driver-passphrase")
        );
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        Assert.Equal(auth.User.Id, (await login.Content.ReadFromJsonAsync<AuthResult>())!.User.Id);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("0691234567")]
    [InlineData("+0355691234567")]
    [InlineData("+35569abc4567")]
    [InlineData("+123")]
    [InlineData("+1234567890123456")]
    public async Task InvalidPhoneCannotCreateAnAccountOrSession(string? phone)
    {
        var response = await Client()
            .PostAsJsonAsync(
                "/api/v1/auth/register",
                new RegisterRequest(
                    "new@example.com",
                    "a-long-driver-passphrase",
                    "Arta",
                    "Deda",
                    "sq",
                    phone
                )
            );
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("invalid_phone", await response.Content.ReadAsStringAsync());
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
        Assert.False(await db.Accounts.AnyAsync());
        Assert.False(await db.Sessions.AnyAsync());
        Assert.False(await db.Audit.AnyAsync());
    }

    [Theory]
    [InlineData("invalid", "a-long-driver-passphrase", "Arta", "Deda", "sq", "invalid_email")]
    [InlineData("new@example.com", "short", "Arta", "Deda", "sq", "invalid_password")]
    [InlineData("new@example.com", "a-long-driver-passphrase", " ", "Deda", "sq", "invalid_name")]
    [InlineData("new@example.com", "a-long-driver-passphrase", "Arta", " ", "sq", "invalid_name")]
    [InlineData(
        "new@example.com",
        "a-long-driver-passphrase",
        "Arta",
        "Deda",
        "de",
        "invalid_language"
    )]
    public async Task InvalidRegistrationFieldsAreRejected(
        string email,
        string password,
        string first,
        string last,
        string language,
        string code
    )
    {
        var response = await Client()
            .PostAsJsonAsync(
                "/api/v1/auth/register",
                new RegisterRequest(email, password, first, last, language, "+355691234567")
            );
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains(code, await response.Content.ReadAsStringAsync());
        using var scope = factory.Services.CreateScope();
        Assert.False(
            await scope.ServiceProvider.GetRequiredService<ChargingDbContext>().Accounts.AnyAsync()
        );
    }

    [Fact]
    public async Task UsableBatteryCapacityPersistsAndCanBeClearedWithoutInventingADefault()
    {
        var (client, auth) = await Register();
        Assert.Null(auth.User.BatteryCapacityKWh);
        var request = new ProfileRequest(
            "Arta",
            "Deda",
            null,
            "VW",
            "ID.4",
            "Lithium-ion",
            auth.User.Version,
            77.25m
        );
        var response = await client.PatchAsJsonAsync("/api/v1/me/profile", request);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var saved = (await response.Content.ReadFromJsonAsync<UserDto>())!;
        Assert.Equal(77.25m, saved.BatteryCapacityKWh);
        Assert.Equal(
            77.25m,
            (await client.GetFromJsonAsync<UserDto>("/api/v1/me"))!.BatteryCapacityKWh
        );
        Assert.Equal(
            HttpStatusCode.PreconditionFailed,
            (
                await client.PatchAsJsonAsync(
                    "/api/v1/me/profile",
                    request with
                    {
                        BatteryCapacityKWh = 60,
                    }
                )
            ).StatusCode
        );
        var cleared = await client.PatchAsJsonAsync(
            "/api/v1/me/profile",
            request with
            {
                Version = saved.Version,
                BatteryCapacityKWh = null,
            }
        );
        Assert.Equal(HttpStatusCode.OK, cleared.StatusCode);
        Assert.Null((await cleared.Content.ReadFromJsonAsync<UserDto>())!.BatteryCapacityKWh);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
        Assert.Null((await db.Accounts.SingleAsync()).BatteryCapacityKWh);
        Assert.Equal(2, await db.Audit.CountAsync(x => x.Action == "ProfileChanged"));
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(0)]
    [InlineData(1000.01)]
    [InlineData(60.001)]
    public async Task InvalidBatteryCapacityCannotChangeTheProfile(double value)
    {
        var (client, auth) = await Register();
        var response = await client.PatchAsJsonAsync(
            "/api/v1/me/profile",
            new ProfileRequest(
                "Changed",
                "Name",
                null,
                null,
                null,
                null,
                auth.User.Version,
                (decimal)value
            )
        );
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("invalid_battery_capacity", await response.Content.ReadAsStringAsync());
        var current = (await client.GetFromJsonAsync<UserDto>("/api/v1/me"))!;
        Assert.Equal("Arta", current.FirstName);
        Assert.Equal(auth.User.Version, current.Version);
        Assert.Null(current.BatteryCapacityKWh);
    }
}
