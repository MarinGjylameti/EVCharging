using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text.Json;
using EVCharging.Application.Common;

namespace EVCharging.Infrastructure.Charging.Ocpp;

// The demo runs in one API instance. PostgreSQL serializes durable updates per device.
public sealed class OcppConnectionRegistry
{
    private readonly ConcurrentDictionary<Guid, Registration> connections = new();

    public Registration? TryOpen(Guid deviceId)
    {
        var registration = new Registration(connections, deviceId);
        return connections.TryAdd(deviceId, registration) ? registration : null;
    }

    public Registration Current(Guid deviceId, Guid connectionId) =>
        connections.TryGetValue(deviceId, out var registration)
        && registration.IsCurrent(connectionId)
            ? registration
            : throw Offline();

    private static RequestFailure Offline() =>
        new(409, "charger_offline", "The charger is not connected.");

    public sealed class Registration(
        ConcurrentDictionary<Guid, Registration> connections,
        Guid deviceId
    ) : IDisposable
    {
        private int released;
        private readonly SemaphoreSlim writes = new(1, 1);
        private readonly ConcurrentDictionary<string, TaskCompletionSource<bool>> calls = new();
        private readonly Dictionary<int, long> pendingStops = new();
        private Guid connectionId;
        private volatile WebSocket? socket;

        public void Attach(Guid id, WebSocket connection)
        {
            connectionId = id;
            socket = connection;
        }

        internal bool IsCurrent(Guid id) =>
            socket?.State == WebSocketState.Open && connectionId == id;

        public async Task SendAsync(byte[] frame, CancellationToken ct)
        {
            await writes.WaitAsync(ct);
            try
            {
                var current = socket ?? throw Offline();
                await current.SendAsync(
                    new ArraySegment<byte>(frame),
                    WebSocketMessageType.Text,
                    true,
                    ct
                );
            }
            finally
            {
                writes.Release();
            }
        }

        public bool HandleResponse(JsonElement frame)
        {
            if (
                frame.ValueKind != JsonValueKind.Array
                || frame.GetArrayLength() < 2
                || frame[0].ValueKind != JsonValueKind.Number
                || !frame[0].TryGetInt32(out var type)
                || type is not (3 or 4)
            )
                return false;
            // A late result from an expired call is not a new charger request.
            if (
                frame[1].ValueKind == JsonValueKind.String
                && calls.TryGetValue(frame[1].GetString()!, out var pending)
            )
            {
                if (type == 4 && frame.GetArrayLength() == 5)
                    pending.TrySetResult(false);
                else if (
                    type == 3
                    && frame.GetArrayLength() == 3
                    && frame[2].ValueKind == JsonValueKind.Object
                    && frame[2].TryGetProperty("status", out var status)
                    && status.ValueKind == JsonValueKind.String
                    && status.GetString() is "Accepted" or "Rejected"
                )
                    pending.TrySetResult(status.GetString() == "Accepted");
                else
                    pending.TrySetCanceled();
            }
            return true;
        }

        internal Task<bool> RemoteStartAsync(int connectorId, string idTag) =>
            RequestStatusAsync(
                "RemoteStartTransaction",
                new { connectorId, idTag },
                "start_unconfirmed"
            );

        internal async Task<bool> RemoteStopAsync(int transactionId)
        {
            lock (pendingStops)
            {
                var now = Environment.TickCount64;
                foreach (var expired in pendingStops.Where(entry => entry.Value <= now).ToArray())
                    pendingStops.Remove(expired.Key);
                if (!pendingStops.TryAdd(transactionId, now + 30_000))
                    throw new RequestFailure(
                        409,
                        "stop_pending",
                        "A stop is already pending for this transaction."
                    );
            }

            try
            {
                var accepted = await RequestStatusAsync(
                    "RemoteStopTransaction",
                    new { transactionId },
                    "stop_unconfirmed"
                );
                if (!accepted)
                    lock (pendingStops)
                        pendingStops.Remove(transactionId);
                return accepted;
            }
            catch (RequestFailure failure) when (failure.Code == "charger_offline")
            {
                lock (pendingStops)
                    pendingStops.Remove(transactionId);
                throw;
            }
        }

        private async Task<bool> RequestStatusAsync(
            string action,
            object payload,
            string unconfirmedCode
        )
        {
            var callId = Guid.NewGuid().ToString();
            var response = new TaskCompletionSource<bool>(
                TaskCreationOptions.RunContinuationsAsynchronously
            );
            calls[callId] = response;
            try
            {
                // Losing the HTTP client after dispatch must not abort the charger's socket.
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
                await SendAsync(
                    JsonSerializer.SerializeToUtf8Bytes(
                        new object[] { 2, callId, action, payload }
                    ),
                    timeout.Token
                );
                return await response.Task.WaitAsync(timeout.Token);
            }
            catch (Exception ex)
                when (ex
                        is OperationCanceledException
                            or WebSocketException
                            or ObjectDisposedException
                )
            {
                throw new RequestFailure(
                    504,
                    unconfirmedCode,
                    "Check the charger before retrying."
                );
            }
            finally
            {
                calls.TryRemove(callId, out _);
            }
        }

        public async Task DetachAsync()
        {
            socket = null;
            foreach (var call in calls.Values)
                call.TrySetCanceled();
            // CloseOutputAsync is also a write. Let any active remote command finish first.
            await writes.WaitAsync();
            writes.Release();
        }

        public void Dispose()
        {
            if (Interlocked.Exchange(ref released, 1) == 0)
                // Remove only this owner, even if cleanup is repeated after a reconnect.
                ((ICollection<KeyValuePair<Guid, Registration>>)connections).Remove(
                    new(deviceId, this)
                );
        }
    }
}
