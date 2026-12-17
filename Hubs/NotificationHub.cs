using System.Security.Claims;
using MeetingRoomBooking.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace MeetingRoomBooking.Hubs;

[Authorize]
public class NotificationHub : Hub
{
    private readonly ConnectedClientTracker _tracker;

    public NotificationHub(ConnectedClientTracker tracker)
    {
        _tracker = tracker;
    }

    private int GetPort()
    {
        var port = Context.GetHttpContext()?.Connection.LocalPort ?? 0;
        return port > 0 ? port : 5080;
    }

    public override async Task OnConnectedAsync()
    {
        var userIdStr = Context.User?.FindFirstValue(ClaimTypes.NameIdentifier);
        var username = Context.User?.FindFirstValue(ClaimTypes.Name) ?? "user";
        var fullName = Context.User?.FindFirstValue("FullName") ?? username;
        var role = Context.User?.FindFirstValue(ClaimTypes.Role) ?? "Employee";
        _ = int.TryParse(userIdStr, out var userId);

        if (!string.IsNullOrEmpty(userIdStr))
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"user-{userIdStr}");
        }

        if (!string.IsNullOrEmpty(role))
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"role-{role}");
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, "schedule-updates");

        var httpCtx = Context.GetHttpContext();
        var ip = ConnectedClientTracker.NormalizeIp(httpCtx?.Connection.RemoteIpAddress);
        var ua = httpCtx?.Request.Headers.UserAgent.ToString();

        _tracker.AddOrUpdate(new ConnectedClientInfo(
            Context.ConnectionId,
            userId,
            username,
            fullName,
            role,
            ip,
            ConnectedClientTracker.SummarizeUserAgent(ua),
            DateTime.Now
        ));

        await base.OnConnectedAsync();
        await Clients.Group("schedule-updates").SendAsync("ClientsUpdated", _tracker.GetSnapshot(GetPort()));
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var userIdStr = Context.User?.FindFirstValue(ClaimTypes.NameIdentifier);
        var role = Context.User?.FindFirstValue(ClaimTypes.Role);

        if (!string.IsNullOrEmpty(userIdStr))
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"user-{userIdStr}");
        }

        if (!string.IsNullOrEmpty(role))
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"role-{role}");
        }

        await Groups.RemoveFromGroupAsync(Context.ConnectionId, "schedule-updates");

        _tracker.Remove(Context.ConnectionId);
        await Clients.Group("schedule-updates").SendAsync("ClientsUpdated", _tracker.GetSnapshot(GetPort()));

        await base.OnDisconnectedAsync(exception);
    }
}
