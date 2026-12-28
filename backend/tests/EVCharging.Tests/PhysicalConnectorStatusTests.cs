using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text.Json;
using EVCharging.Application.Charging;
using EVCharging.Domain.Identity;
using EVCharging.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace EVCharging.Tests;

public sealed partial class OperationsManagementTests
{
    [Fact]
    public async Task ControllerFaultIsVisibleUntilTheControllerReportsRecovery()
    {
        UseProductionFeatures();
        var (admin, _) = await UserAsync("admin@test.com", UserRole.Superadmin);
        var station = await StationAsync(admin, "CONTROLLER-FAULT");
        var device = (await DeviceAsync(admin, station.Id)).Device;
        using var socket = await SocketAsync(device.Identity);

        async Task ReportAsync(int connectorId, string status, string errorCode)
        {
            var reply = await CallAsync(
                socket,
                "StatusNotification",
                new
                {
                    connectorId,
                    status,
                    errorCode,
                }
            );
            Assert.Equal(3, reply[0].GetInt32());
        }

        async Task<DeviceDto> ReadDeviceAsync() =>
            (
                await admin.GetFromJsonAsync<DeviceDto>(
                    $"/api/v1/admin/stations/{station.Id}/device",
                    timeout.Token
                )
            )!;

        async Task<string> ReadConnectorStatusAsync() =>
            Assert
                .Single(
                    Assert
                        .Single(
                            (
                                await admin.GetFromJsonAsync<StationDto[]>(
                                    "/api/v1/admin/stations",
                                    timeout.Token
                                )
                            )!
                        )
                        .Connectors!,
                    connector => connector.Number == 1
                )
                .Status;

        await ReportAsync(0, "Faulted", "OtherError");
        await ReportAsync(1, "Available", "NoError");
        var faulted = await ReadDeviceAsync();
        Assert.True(faulted.IsOnline);
        Assert.Equal("Faulted", faulted.ControllerStatus);
        Assert.Equal("OtherError", faulted.ControllerErrorCode);
        Assert.Equal("OutOfService", await ReadConnectorStatusAsync());

        await ReportAsync(0, "Available", "NoError");
        var recovered = await ReadDeviceAsync();
        Assert.Equal("Available", recovered.ControllerStatus);
        Assert.Null(recovered.ControllerErrorCode);
        Assert.Equal("Available", await ReadConnectorStatusAsync());
    }

    [Fact]
    public async Task SecondConnectorReportsLiveChargingAndResumesTheSameSessionWhileFirstStaysFree()
    {
        UseProductionFeatures();
        var (admin, _) = await UserAsync("admin@test.com", UserRole.Superadmin);
        var (driver, driverId) = await UserAsync("owner@test.com", UserRole.Driver);
        var (observer, _) = await UserAsync("observer@test.com", UserRole.Driver);
        var station = await StationAsync(admin, "DUAL-POINT");
        var device = (await DeviceAsync(admin, station.Id)).Device;
        await LinkCardAsync(admin, driverId, "DUAL-CARD");

        async Task ReportAsync(WebSocket socket, int connectorId, string status)
        {
            var reply = await CallAsync(
                socket,
                "StatusNotification",
                new
                {
                    connectorId,
                    status,
                    errorCode = "NoError",
                }
            );
            Assert.Equal(3, reply[0].GetInt32());
        }

        async Task<DriverStationDto> MapAsync() =>
            Assert.Single(
                (
                    await observer.GetFromJsonAsync<DriverStationDto[]>(
                        "/api/v1/driver/stations",
                        timeout.Token
                    )
                )!
            );

        static void CheckConnectors(IReadOnlyList<StationConnectorDto>? connectors, string second)
        {
            Assert.NotNull(connectors);
            Assert.Equal(
                new[] { (1, "Available"), (2, second) },
                connectors.Select(c => (c.Number, c.Status))
            );
        }

        using var socket = await SocketAsync(device.Identity);
        await ReportAsync(socket, 1, "Available");
        await ReportAsync(socket, 2, "Available");
        await ReportAsync(socket, 0, "Available");
        var idle = await MapAsync();
        CheckConnectors(idle.Connectors, "Available");
        var transactionId = await StartPhysicalAsync(socket, 2, "DUAL-CARD", DateTimeOffset.UtcNow);
        await ReportAsync(socket, 2, "Charging");
        await ReportAsync(socket, 0, "Available");
        const string activeUrl = "/api/v1/admin/sessions?status=Active";
        var pending = await admin.GetFromJsonAsync<SessionPage>(activeUrl, timeout.Token);
        Assert.Null(Assert.Single(pending!.Items).EnergyObservedAt);
        var meter = await CallAsync(
            socket,
            "MeterValues",
            new
            {
                connectorId = 2,
                transactionId,
                meterValue = new[]
                {
                    new
                    {
                        timestamp = DateTimeOffset.UtcNow,
                        sampledValue = new[]
                        {
                            new
                            {
                                value = "22090",
                                measurand = "Energy.Active.Import.Register",
                                unit = "Wh",
                            },
                            new
                            {
                                value = "35100",
                                measurand = "Power.Active.Import",
                                unit = "W",
                            },
                            new
                            {
                                value = "37",
                                measurand = "SoC",
                                unit = "Percent",
                            },
                        },
                    },
                },
            }
        );
        Assert.Equal(3, meter[0].GetInt32());
        var charging = await MapAsync();
        Assert.Equal("Available", idle.Status);
        Assert.Equal(idle.Status, charging.Status);
        Assert.True(charging.Version > idle.Version);
        CheckConnectors(charging.Connectors, "Charging");
        var managed = Assert.Single(
            (await admin.GetFromJsonAsync<StationDto[]>("/api/v1/admin/stations", timeout.Token))!
        );
        CheckConnectors(managed.Connectors, "Charging");
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ChargingDbContext>();
            var update = await db.RealtimeOutbox.SingleAsync(
                x =>
                    x.EntityId == station.Id
                    && x.EventType == "StationChanged"
                    && x.EntityVersion == charging.Version
                    && x.Audience == "PublicStation",
                timeout.Token
            );
            var change = JsonSerializer.Deserialize<StationChanged>(update.PayloadJson)!;
            CheckConnectors(change.Station!.Connectors, "Charging");
            Assert.Null(change.Session);
            Assert.Null(change.RecipientAccountId);
        }

        var owner = await ViewAsync(driver, station.Id, 2);
        CheckConnectors(owner.Station.Connectors, "Charging");
        var live = owner.Session!;
        Assert.Equal(2, live.ConnectorId);
        Assert.Equal(21.09m, live.EnergyKWh);
        Assert.Equal(35.1m, live.PowerKW);
        Assert.Equal(37m, live.StateOfCharge);
        Assert.Null((await ViewAsync(driver, station.Id, 1)).Session);
        var other = await ViewAsync(observer, station.Id, 2);
        Assert.True(other.InUse);
        Assert.Null(other.Session);
        Assert.Null(other.Diagnostics);
        var page = await admin.GetFromJsonAsync<SessionPage>(activeUrl, timeout.Token);
        var active = Assert.Single(page!.Items);
        Assert.Equal(live.Id, active.Id);
        Assert.Equal(driverId, active.DriverId);
        Assert.Equal(2, active.ConnectorNumber);
        Assert.Equal(21.09m, active.EnergyKWh);
        Assert.NotNull(active.EnergyObservedAt);
        Assert.Equal(live.LastMeasurementAt, active.EnergyObservedAt);

        await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "reconnect", timeout.Token);
        using var replacement = await SocketAsync(device.Identity);
        await ReportAsync(replacement, 1, "Available");
        await ReportAsync(replacement, 2, "Available");
        CheckConnectors((await MapAsync()).Connectors, "Occupied");
        await ReportAsync(replacement, 2, "Charging");
        // Without a transaction ID, only the active connector's register belongs to this session.
        foreach (var connectorId in new[] { 1, 2 })
        {
            var reading = await CallAsync(
                replacement,
                "MeterValues",
                new
                {
                    connectorId,
                    meterValue = new[]
                    {
                        new
                        {
                            timestamp = DateTimeOffset.UtcNow,
                            sampledValue = new[]
                            {
                                new { value = connectorId == 1 ? "90" : "24", unit = "kWh" },
                            },
                        },
                    },
                }
            );
            Assert.Equal(3, reading[0].GetInt32());
        }
        var resumed = (await ViewAsync(driver, station.Id, 2)).Session!;
        Assert.Equal(live.Id, resumed.Id);
        Assert.Equal(23m, resumed.EnergyKWh);
        Assert.Equal(37m, resumed.StateOfCharge);
        var stop = await CallAsync(
            replacement,
            "StopTransaction",
            new
            {
                transactionId,
                meterStop = 30000,
                timestamp = DateTimeOffset.UtcNow,
                reason = "Local",
            }
        );
        Assert.Equal(3, stop[0].GetInt32());
        CheckConnectors((await MapAsync()).Connectors, "Occupied");
        await ReportAsync(replacement, 2, "Available");
        CheckConnectors((await MapAsync()).Connectors, "Available");
        var history = await driver.GetFromJsonAsync<DriverHistoryDto[]>(
            "/api/v1/driver/history",
            timeout.Token
        );
        Assert.Equal(29m, Assert.Single(history!).EnergyKWh);
        Assert.Empty(
            (
                await observer.GetFromJsonAsync<DriverHistoryDto[]>(
                    "/api/v1/driver/history",
                    timeout.Token
                )
            )!
        );
        await ReportAsync(replacement, 2, "Charging");
        Assert.Null((await ViewAsync(driver, station.Id, 2)).Session);
        Assert.Empty((await admin.GetFromJsonAsync<SessionPage>(activeUrl, timeout.Token))!.Items);
        await replacement.CloseAsync(WebSocketCloseStatus.NormalClosure, "done", timeout.Token);
    }
}
