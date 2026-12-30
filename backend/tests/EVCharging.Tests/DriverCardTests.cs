using System.Net;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text.Json;
using EVCharging.Application.Charging;
using EVCharging.Domain.Charging;
using EVCharging.Domain.Identity;
using EVCharging.Infrastructure.Persistence;
using Microsoft.Extensions.DependencyInjection;

namespace EVCharging.Tests;

public sealed partial class OperationsManagementTests
{
    private async Task<DriverDirectoryEntry> LinkCardAsync(
        HttpClient admin,
        Guid driverId,
        string card
    )
    {
        var response = await admin.PutAsJsonAsync(
            $"/api/v1/admin/drivers/{driverId}/card",
            new DriverCardInput(1, card),
            timeout.Token
        );
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<DriverDirectoryEntry>(timeout.Token))!;
    }

    private async Task<JsonElement> RemoteCommandAsync(
        WebSocket socket,
        string action = "RemoteStartTransaction"
    )
    {
        var buffer = new byte[2048];
        var result = await socket.ReceiveAsync(buffer, timeout.Token);
        Assert.True(result.EndOfMessage);
        var command = JsonSerializer.Deserialize<JsonElement>(buffer.AsSpan(0, result.Count));
        Assert.Equal(2, command[0].GetInt32());
        Assert.Equal(action, command[2].GetString());
        return command;
    }

    private Task ReplyAsync(WebSocket socket, string callId, string status) =>
        socket.SendAsync(
            new ArraySegment<byte>(
                JsonSerializer.SerializeToUtf8Bytes(new object[] { 3, callId, new { status } })
            ),
            WebSocketMessageType.Text,
            true,
            timeout.Token
        );

    [Fact]
    public async Task DirectoryCardIsPrivilegedUniqueAndNotIncludedInDriverResponsesOrAudit()
    {
        var (admin, _) = await UserAsync("admin@test.com", UserRole.Superadmin);
        var (driver, id) = await UserAsync("one@test.com", UserRole.Driver);
        var (_, other) = await UserAsync("two@test.com", UserRole.Driver);
        var url = $"/api/v1/admin/drivers/{id}/card";
        var input = new DriverCardInput(1, "00123XYZ");
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await driver.PutAsJsonAsync(url, input)).StatusCode
        );
        var saved = await LinkCardAsync(admin, id, " 00123XYZ ");
        Assert.Equal(input.CardId!, saved.CardId);
        Assert.Equal(
            HttpStatusCode.PreconditionFailed,
            (await admin.PutAsJsonAsync(url, input)).StatusCode
        );
        Assert.Equal(
            HttpStatusCode.Conflict,
            (await admin.PutAsJsonAsync($"/api/v1/admin/drivers/{other}/card", input)).StatusCode
        );
        Assert.DoesNotContain(input.CardId!, await driver.GetStringAsync("/api/v1/me"));
        Assert.DoesNotContain(input.CardId!, await admin.GetStringAsync("/api/v1/admin/audit"));
        Assert.Contains(input.CardId!, await admin.GetStringAsync("/api/v1/admin/drivers"));
        (
            await admin.PutAsJsonAsync(url, new DriverCardInput(saved.Version, null))
        ).EnsureSuccessStatusCode();
        await LinkCardAsync(admin, other, input.CardId!);
    }

    [Fact]
    public async Task PhysicalConnectorLookupReturnsOnlyPublicStationIdAndUniformMisses()
    {
        var (driver, _) = await UserAsync("driver@qr.test", UserRole.Driver);
        var activeStationId = Guid.Empty;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
            foreach (var identity in new[] { "QR-ACTIVE", "QR-ARCHIVED", "QR-DEMO" })
            {
                var station = new ChargingStation
                {
                    Code = identity,
                    ConnectorCount = 2,
                    IsArchived = identity == "QR-ARCHIVED",
                    IsDemo = identity == "QR-DEMO",
                };
                var point = new OcppChargePoint { Identity = identity, IsEnabled = true };
                var connector = new ChargingConnector { StationId = station.Id, Number = 2 };
                db.AddRange(
                    station,
                    point,
                    connector,
                    new OcppConnector
                    {
                        ChargePointId = point.Id,
                        ConnectorNumber = 2,
                        StationId = station.Id,
                        BusinessConnectorId = connector.Id,
                    }
                );
                if (identity == "QR-ACTIVE")
                    activeStationId = station.Id;
            }
            await db.SaveChangesAsync(timeout.Token);
        }

        const string path = "/api/v1/driver/charge-points";
        var result = await driver.GetFromJsonAsync<JsonElement>(
            $"{path}/QR-ACTIVE/connectors/2",
            timeout.Token
        );
        var field = Assert.Single(result.EnumerateObject());
        Assert.Equal("stationId", field.Name);
        Assert.Equal(activeStationId, field.Value.GetGuid());

        foreach (
            var connector in new[]
            {
                "QR-UNKNOWN/connectors/2",
                "QR-ARCHIVED/connectors/2",
                "QR-DEMO/connectors/2",
                "QR-ACTIVE/connectors/1",
                "QR-ACTIVE/connectors/0",
                "invalid!/connectors/2",
            }
        )
        {
            using var response = await driver.GetAsync($"{path}/{connector}", timeout.Token);
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
            var error = await response.Content.ReadFromJsonAsync<JsonElement>(timeout.Token);
            Assert.Equal("invalid_connector", error.GetProperty("code").GetString());
            Assert.Equal("Unknown physical connector.", error.GetProperty("title").GetString());
        }
    }

    [Fact]
    public async Task RemoteStartTargetsOnlyScannedConnectorAndWaitsForRealCardAndStop()
    {
        UseProductionFeatures();
        var (admin, _) = await UserAsync("admin@test.com", UserRole.Superadmin);
        var (one, id) = await UserAsync("one@test.com", UserRole.Driver);
        var (two, second) = await UserAsync("two@test.com", UserRole.Driver);
        var station = await StationAsync(admin, "QR-POINT");
        var device = (await DeviceAsync(admin, station.Id)).Device;
        var lookup = $"/api/v1/driver/charge-points/{device.Identity}/connectors/2";
        var path = $"{lookup}/start";
        var deviceUrl = $"/api/v1/admin/stations/{station.Id}/device";
        Assert.Equal(HttpStatusCode.Forbidden, (await admin.GetAsync(lookup)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await one.GetAsync($"{lookup}0")).StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await one.GetAsync(lookup.Replace(device.Identity, "UNKNOWN-CHARGER"))).StatusCode
        );
        var resolved = await one.GetFromJsonAsync<JsonElement>(lookup, timeout.Token);
        Assert.Equal(station.Id, resolved.GetProperty("stationId").GetGuid());
        await LinkCardAsync(admin, id, "00123XYZ");
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await one.PostAsync(path.Replace(device.Identity, "UNKNOWN-CHARGER"), null)).StatusCode
        );
        Assert.Equal(HttpStatusCode.Forbidden, (await admin.PostAsync(path, null)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await one.PostAsync(path, null)).StatusCode);
        using var socket = await SocketAsync(device.Identity);
        await CallAsync(
            socket,
            "StatusNotification",
            new
            {
                connectorId = 2,
                status = "Available",
                errorCode = "NoError",
            }
        );
        Assert.True((await admin.GetFromJsonAsync<DeviceDto>(deviceUrl))!.IsOnline);
        (await one.GetAsync(lookup)).EnsureSuccessStatusCode();
        Assert.False((await ViewAsync(one, station.Id, 2)).RemoteStartPending);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (
                await one.PostAsync(
                    $"/api/v1/driver/stations/{station.Id}/connectors/2/start?expectedDeviceIdentity=OTHER-CHARGER",
                    null
                )
            ).StatusCode
        );
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await one.PostAsync(path.Replace("/2/", "/0/"), null)).StatusCode
        );
        await LinkCardAsync(admin, second, "SECOND");
        var request = one.PostAsJsonAsync(
            path,
            new { driverId = second, idTag = "SECOND" },
            timeout.Token
        );
        var command = await RemoteCommandAsync(socket);
        Assert.Equal(2, command[3].GetProperty("connectorId").GetInt32());
        Assert.Equal("00123XYZ", command[3].GetProperty("idTag").GetString());
        await ReplyAsync(socket, "wrong", "Accepted");
        await CallAsync(socket, "Heartbeat", new { });
        Assert.False(request.IsCompleted);
        Assert.Equal(HttpStatusCode.Conflict, (await two.PostAsync(path, null)).StatusCode);
        await ReplyAsync(socket, command[1].GetString()!, "Accepted");
        var response = await request;
        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        var result = await response.Content.ReadFromJsonAsync<JsonElement>(timeout.Token);
        Assert.Equal(station.Id, result.GetProperty("stationId").GetGuid());
        var pending = await ViewAsync(one, station.Id, 2);
        Assert.True(pending.RemoteStartPending);
        var disable = await admin.PatchAsJsonAsync(
            deviceUrl,
            new DeviceControlInput(device.Version, false)
        );
        Assert.Equal(HttpStatusCode.Conflict, disable.StatusCode);
        Assert.Null(pending.Session);
        Assert.False((await ViewAsync(two, station.Id, 2)).RemoteStartPending);
        Assert.Equal(HttpStatusCode.Conflict, (await one.PostAsync(path, null)).StatusCode);
        Assert.Equal(
            HttpStatusCode.Conflict,
            (
                await admin.PutAsJsonAsync(
                    $"/api/v1/admin/drivers/{id}/card",
                    new DriverCardInput(2, null)
                )
            ).StatusCode
        );
        var auth = await CallAsync(socket, "Authorize", new { idTag = "00123XYZ" });
        Assert.Equal(
            "Accepted",
            auth[2].GetProperty("idTagInfo").GetProperty("status").GetString()
        );
        var tx = await StartPhysicalAsync(socket, 2, "00123XYZ", DateTimeOffset.UtcNow);
        var active = await ViewAsync(one, station.Id, 2);
        Assert.False(active.RemoteStartPending);
        Assert.Equal(2, active.Session!.ConnectorId);
        Assert.Null((await ViewAsync(two, station.Id, 2)).Session);
        await CallAsync(
            socket,
            "StopTransaction",
            new
            {
                transactionId = tx,
                meterStop = 2500,
                timestamp = DateTimeOffset.UtcNow,
                reason = "Local",
            }
        );
        Assert.Equal(
            1.5m,
            Assert
                .Single((await one.GetFromJsonAsync<DriverHistoryDto[]>("/api/v1/driver/history"))!)
                .EnergyKWh
        );
        Assert.Empty((await two.GetFromJsonAsync<DriverHistoryDto[]>("/api/v1/driver/history"))!);
        await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "done", timeout.Token);
        Assert.False((await admin.GetFromJsonAsync<DeviceDto>(deviceUrl))!.IsOnline);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DriverWithoutCardCanStartFromQrOrMapAndOwnsOnlyTheConfirmedConnector(
        bool byQr
    )
    {
        UseProductionFeatures();
        var (admin, _) = await UserAsync("admin@test.com", UserRole.Superadmin);
        var (driver, _) = await UserAsync("driver-no-card@test.com", UserRole.Driver);
        var (other, _) = await UserAsync("observer@test.com", UserRole.Driver);
        var station = await StationAsync(admin, "APP-POINT");
        var device = (await DeviceAsync(admin, station.Id)).Device;
        using var socket = await SocketAsync(device.Identity);
        await CallAsync(
            socket,
            "StatusNotification",
            new
            {
                connectorId = 2,
                status = "Available",
                errorCode = "NoError",
            }
        );
        var path = $"/api/v1/driver/stations/{station.Id}/connectors/2/start";
        if (byQr)
        {
            var target = await driver.GetFromJsonAsync<JsonElement>(
                $"/api/v1/driver/charge-points/{device.Identity}/connectors/2",
                timeout.Token
            );
            Assert.Equal(station.Id, target.GetProperty("stationId").GetGuid());
            Assert.False((await ViewAsync(driver, station.Id, 2)).RemoteStartPending);
            path += $"?expectedDeviceIdentity={device.Identity}";
        }

        var request = driver.PostAsync(path, null, timeout.Token);
        var command = await RemoteCommandAsync(socket);
        Assert.Equal(2, command[3].GetProperty("connectorId").GetInt32());
        var tag = command[3].GetProperty("idTag").GetString()!;
        Assert.Equal(20, tag.Length);
        await ReplyAsync(socket, command[1].GetString()!, "Accepted");
        Assert.Equal(HttpStatusCode.Accepted, (await request).StatusCode);
        var pending = await ViewAsync(driver, station.Id, 2);
        Assert.True(pending.RemoteStartPending);
        Assert.Null(pending.Session);
        Assert.False((await ViewAsync(other, station.Id, 2)).RemoteStartPending);

        async Task<string?> AuthorizeAsync() =>
            (await CallAsync(socket, "Authorize", new { idTag = tag }))[2]
                .GetProperty("idTagInfo")
                .GetProperty("status")
                .GetString();

        Assert.Equal("Accepted", await AuthorizeAsync());
        var wrongConnector = await CallAsync(
            socket,
            "StartTransaction",
            new
            {
                connectorId = 1,
                idTag = tag,
                meterStart = 1000,
                timestamp = DateTimeOffset.UtcNow,
            }
        );
        Assert.Equal(4, wrongConnector[0].GetInt32());
        Assert.Equal("SecurityError", wrongConnector[2].GetString());

        var startedAt = DateTimeOffset.UtcNow;
        var transactionId = await StartPhysicalAsync(socket, 2, tag, startedAt);
        var active = await ViewAsync(driver, station.Id, 2);
        Assert.False(active.RemoteStartPending);
        Assert.Equal(2, active.Session!.ConnectorId);
        Assert.Null((await ViewAsync(other, station.Id, 2)).Session);
        Assert.Equal("Invalid", await AuthorizeAsync());
        Assert.True(active.RemoteStopAvailable);
        Assert.False((await ViewAsync(other, station.Id, 2)).RemoteStopAvailable);

        var stopPath = $"/api/v1/driver/charging-sessions/{active.Session.Id}/stop";
        Assert.Equal(HttpStatusCode.NotFound, (await other.PostAsync(stopPath, null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await admin.PostAsync(stopPath, null)).StatusCode);

        if (byQr)
        {
            var rejected = driver.PostAsync(stopPath, null, timeout.Token);
            var rejectedCommand = await RemoteCommandAsync(socket, "RemoteStopTransaction");
            await ReplyAsync(socket, rejectedCommand[1].GetString()!, "Rejected");
            Assert.Equal(HttpStatusCode.Conflict, (await rejected).StatusCode);
        }

        var stop = driver.PostAsync(stopPath, null, timeout.Token);
        var stopCommand = await RemoteCommandAsync(socket, "RemoteStopTransaction");
        Assert.Equal(transactionId, stopCommand[3].GetProperty("transactionId").GetInt32());
        Assert.Equal(HttpStatusCode.Conflict, (await driver.PostAsync(stopPath, null)).StatusCode);
        await ReplyAsync(socket, stopCommand[1].GetString()!, "Accepted");
        Assert.Equal(HttpStatusCode.Accepted, (await stop).StatusCode);
        Assert.Null((await ViewAsync(driver, station.Id, 2)).Session!.StoppedAt);
        Assert.Equal(HttpStatusCode.Conflict, (await driver.PostAsync(stopPath, null)).StatusCode);

        await CallAsync(
            socket,
            "StopTransaction",
            new
            {
                transactionId,
                meterStop = 1200,
                timestamp = startedAt.AddSeconds(1),
                reason = "Remote",
            }
        );
        var ended = await ViewAsync(driver, station.Id, 2);
        Assert.NotNull(ended.Session!.StoppedAt);
        Assert.False(ended.RemoteStopAvailable);
        Assert.Equal(HttpStatusCode.NotFound, (await driver.PostAsync(stopPath, null)).StatusCode);
    }

    [Fact]
    public async Task LostStartReplyDoesNotSendAnotherCommandOrInventASessionOnReconnect()
    {
        UseProductionFeatures();
        var (admin, _) = await UserAsync("admin@test.com", UserRole.Superadmin);
        var (driver, id) = await UserAsync("one@test.com", UserRole.Driver);
        var station = await StationAsync(admin, "QR-RECONNECT");
        var device = (await DeviceAsync(admin, station.Id)).Device;
        await LinkCardAsync(admin, id, "FIRST");
        using var socket = await SocketAsync(device.Identity);
        var path = $"/api/v1/driver/stations/{station.Id}/connectors/1/start";
        var status = new
        {
            connectorId = 1,
            status = "Available",
            errorCode = "NoError",
        };
        await CallAsync(socket, "StatusNotification", status);
        var request = driver.PostAsync(path, null, timeout.Token);
        await RemoteCommandAsync(socket);
        await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "done", timeout.Token);
        Assert.Equal(HttpStatusCode.GatewayTimeout, (await request).StatusCode);
        using var replacement = await SocketAsync(device.Identity);
        await CallAsync(replacement, "StatusNotification", status);
        Assert.Equal(
            HttpStatusCode.Conflict,
            (await driver.PostAsync(path, null, timeout.Token)).StatusCode
        );
        Assert.Null((await ViewAsync(driver, station.Id)).Session);
        await StartPhysicalAsync(replacement, 1, "FIRST", DateTimeOffset.UtcNow);
        Assert.NotNull((await ViewAsync(driver, station.Id)).Session);
        await replacement.CloseAsync(WebSocketCloseStatus.NormalClosure, "done", timeout.Token);
    }

    [Fact]
    public async Task RejectedStartReleasesConnectorAndScanningNeverClaimsAnotherCard()
    {
        var (admin, _) = await UserAsync("admin@test.com", UserRole.Superadmin);
        var (one, id) = await UserAsync("one@test.com", UserRole.Driver);
        var (two, second) = await UserAsync("two@test.com", UserRole.Driver);
        var station = await StationAsync(admin, "QR-REJECT");
        var device = (await DeviceAsync(admin, station.Id)).Device;
        await LinkCardAsync(admin, id, "FIRST");
        await LinkCardAsync(admin, second, "SECOND");
        using var socket = await SocketAsync(device.Identity);
        var path = $"/api/v1/driver/stations/{station.Id}/connectors/1/start";
        await CallAsync(
            socket,
            "StatusNotification",
            new
            {
                connectorId = 1,
                status = "Faulted",
                errorCode = "OtherError",
            }
        );
        Assert.Equal(HttpStatusCode.Conflict, (await one.PostAsync(path, null)).StatusCode);
        await CallAsync(
            socket,
            "StatusNotification",
            new
            {
                connectorId = 1,
                status = "Preparing",
                errorCode = "NoError",
            }
        );
        var request = one.PostAsync(path, null, timeout.Token);
        var command = await RemoteCommandAsync(socket);
        await ReplyAsync(socket, command[1].GetString()!, "Rejected");
        Assert.Equal(HttpStatusCode.Conflict, (await request).StatusCode);
        Assert.False((await ViewAsync(one, station.Id)).RemoteStartPending);
        request = one.PostAsync(path, null, timeout.Token);
        command = await RemoteCommandAsync(socket);
        await ReplyAsync(socket, command[1].GetString()!, "Accepted");
        Assert.Equal(HttpStatusCode.Accepted, (await request).StatusCode);
        await StartPhysicalAsync(socket, 1, "SECOND", DateTimeOffset.UtcNow);
        Assert.Null((await ViewAsync(one, station.Id)).Session);
        Assert.NotNull((await ViewAsync(two, station.Id)).Session);
        await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "done", timeout.Token);
    }
}
