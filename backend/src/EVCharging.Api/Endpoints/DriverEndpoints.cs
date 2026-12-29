using System.Security.Claims;
using EVCharging.Api.Security;
using EVCharging.Application.Charging;

namespace EVCharging.Api.Endpoints;

public static class DriverEndpoints
{
    public static void MapDriverEndpoints(this WebApplication app)
    {
        var driver = app.MapGroup("/api/v1/driver").RequireAuthorization("Driver");
        driver.MapPost(
            "/stations/{stationId:guid}/connectors/{connector:int}/start",
            async (
                Guid stationId,
                int connector,
                ClaimsPrincipal user,
                IDriverRemoteStart start,
                CancellationToken ct,
                string? expectedDeviceIdentity
            ) =>
            {
                await start.RequestAsync(
                    user.UserId(),
                    stationId,
                    connector,
                    expectedDeviceIdentity,
                    ct
                );
                return Results.Accepted(value: new { status = "Pending" });
            }
        );
        driver.MapGet(
            "/charge-points/{identity}/connectors/{connector:int}",
            async (string identity, int connector, IDriverQueries queries, CancellationToken ct) =>
                Results.Ok(
                    new
                    {
                        stationId = await queries.ResolvePhysicalConnectorStationAsync(
                            identity,
                            connector,
                            ct
                        ),
                    }
                )
        );
        driver.MapPost(
            "/charge-points/{identity}/connectors/{connector:int}/start",
            async (
                string identity,
                int connector,
                ClaimsPrincipal user,
                IDriverRemoteStart start,
                CancellationToken ct
            ) =>
            {
                var stationId = await start.RequestByDeviceIdentityAsync(
                    user.UserId(),
                    identity,
                    connector,
                    ct
                );
                return Results.Accepted(value: new { status = "Pending", stationId });
            }
        );
        driver.MapGet(
            "/stations/{stationId:guid}/charging",
            async (
                Guid stationId,
                ClaimsPrincipal user,
                IDriverCharging charging,
                CancellationToken ct,
                int? connector
            ) => Results.Ok(await charging.GetAsync(user.UserId(), stationId, ct, connector))
        );
        driver.MapPost(
            "/stations/{stationId:guid}/connect",
            async (
                Guid stationId,
                ClaimsPrincipal user,
                IDriverCharging charging,
                CancellationToken ct
            ) => Results.Ok(await charging.ConnectAsync(user.UserId(), stationId, ct))
        );
        driver.MapPost(
            "/stations/{stationId:guid}/cancel",
            async (
                Guid stationId,
                ClaimsPrincipal user,
                IDriverCharging charging,
                CancellationToken ct
            ) => Results.Ok(await charging.CancelAsync(user.UserId(), stationId, ct))
        );
        driver.MapGet(
            "/charging-sessions",
            async (ClaimsPrincipal user, IDriverQueries queries, CancellationToken ct) =>
                Results.Ok(await queries.GetChargingStateAsync(user.UserId(), ct))
        );
        driver.MapPost(
            "/charging-sessions/{sessionId:guid}/stop",
            async (
                Guid sessionId,
                ClaimsPrincipal user,
                IDriverRemoteStop stop,
                CancellationToken ct
            ) =>
            {
                await stop.RequestAsync(user.UserId(), sessionId, ct);
                return Results.Accepted(value: new { status = "Pending" });
            }
        );

        driver.MapGet(
            "/stations",
            async (IDriverQueries queries, CancellationToken ct) =>
                Results.Ok(await queries.GetStationsAsync(ct))
        );

        driver.MapGet(
            "/history/search",
            async (
                ClaimsPrincipal user,
                IDriverHistoryQueries queries,
                [AsParameters] DriverHistoryFilter filter,
                CancellationToken ct
            ) => Results.Ok(await queries.SearchAsync(user.UserId(), filter, ct))
        );
        driver.MapGet(
            "/history",
            async (ClaimsPrincipal user, IDriverQueries queries, CancellationToken ct) =>
                Results.Ok(await queries.GetHistoryAsync(user.UserId(), ct))
        );
    }
}
