using System.Collections.Concurrent;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace MeetingRoomBooking.Services;

public record ConnectedClientInfo(
    string ConnectionId,
    int UserId,
    string Username,
    string FullName,
    string Role,
    string IpAddress,
    string DeviceSummary,
    DateTime ConnectedAt
);

public record NetworkStatusSnapshot(
    string ServerHostName,
    List<string> ServerLanUrls,
    int TotalConnections,
    int DistinctIpCount,
    List<ConnectedClientInfo> Clients
);

public class ConnectedClientTracker
{
    private readonly ConcurrentDictionary<string, ConnectedClientInfo> _clients = new();

    public void AddOrUpdate(ConnectedClientInfo info)
    {
        _clients[info.ConnectionId] = info;
    }

    public void Remove(string connectionId)
    {
        _clients.TryRemove(connectionId, out _);
    }

    public NetworkStatusSnapshot GetSnapshot(int port = 5080)
    {
        var clients = _clients.Values
            .OrderByDescending(c => c.ConnectedAt)
            .ToList();

        var distinctIps = clients
            .Select(c => c.IpAddress)
            .Where(ip => !string.IsNullOrWhiteSpace(ip) && ip != "unknown")
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Count();

        return new NetworkStatusSnapshot(
            Environment.MachineName,
            GetServerLanUrls(port),
            clients.Count,
            distinctIps,
            clients
        );
    }

    public static string NormalizeIp(IPAddress? ip)
    {
        if (ip is null) return "unknown";
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (IPAddress.IsLoopback(ip)) return "127.0.0.1";
        return ip.ToString();
    }

    public static string SummarizeUserAgent(string? ua)
    {
        if (string.IsNullOrWhiteSpace(ua)) return "Trình duyệt";

        var os = ua switch
        {
            _ when ua.Contains("Android", StringComparison.OrdinalIgnoreCase) => "Android",
            _ when ua.Contains("iPhone", StringComparison.OrdinalIgnoreCase) || ua.Contains("iPad", StringComparison.OrdinalIgnoreCase) => "iOS",
            _ when ua.Contains("Windows", StringComparison.OrdinalIgnoreCase) => "Windows",
            _ when ua.Contains("Mac OS X", StringComparison.OrdinalIgnoreCase) || ua.Contains("Macintosh", StringComparison.OrdinalIgnoreCase) => "macOS",
            _ when ua.Contains("Linux", StringComparison.OrdinalIgnoreCase) => "Linux",
            _ => "Thiết bị khác"
        };

        var browser = ua switch
        {
            _ when ua.Contains("Edg/", StringComparison.OrdinalIgnoreCase) => "Edge",
            _ when ua.Contains("OPR/", StringComparison.OrdinalIgnoreCase) || ua.Contains("Opera", StringComparison.OrdinalIgnoreCase) => "Opera",
            _ when ua.Contains("Chrome/", StringComparison.OrdinalIgnoreCase) || ua.Contains("CriOS/", StringComparison.OrdinalIgnoreCase) => "Chrome",
            _ when ua.Contains("Firefox/", StringComparison.OrdinalIgnoreCase) || ua.Contains("FxiOS/", StringComparison.OrdinalIgnoreCase) => "Firefox",
            _ when ua.Contains("Safari/", StringComparison.OrdinalIgnoreCase) => "Safari",
            _ => "Browser"
        };

        return $"{os} • {browser}";
    }

    public static List<string> GetServerLanUrls(int port = 5080)
    {
        var effectivePort = port > 0 ? port : 5080;
        var results = new List<(int Priority, string Url)>();

        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback ||
                    ni.NetworkInterfaceType == NetworkInterfaceType.Tunnel)
                {
                    continue;
                }

                var name = ni.Name ?? string.Empty;
                var desc = ni.Description ?? string.Empty;
                var isVirtual =
                    name.Contains("vEthernet", StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("WSL", StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Virtual", StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("VMware", StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Docker", StringComparison.OrdinalIgnoreCase) ||
                    desc.Contains("Virtual", StringComparison.OrdinalIgnoreCase) ||
                    desc.Contains("Hyper-V", StringComparison.OrdinalIgnoreCase);

                var props = ni.GetIPProperties();
                foreach (var addr in props.UnicastAddresses)
                {
                    if (addr.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    var ip = addr.Address;
                    if (IPAddress.IsLoopback(ip)) continue;

                    var bytes = ip.GetAddressBytes();
                    // Skip APIPA / link-local 169.254.x.x
                    if (bytes[0] == 169 && bytes[1] == 254) continue;

                    var priority = isVirtual ? 2 : (ni.NetworkInterfaceType == NetworkInterfaceType.Wireless80211 ? 0 : 1);
                    results.Add((priority, $"http://{ip}:{effectivePort}"));
                }
            }
        }
        catch
        {
            // Ignore network enumeration issues
        }

        return results
            .OrderBy(x => x.Priority)
            .ThenBy(x => x.Url, StringComparer.OrdinalIgnoreCase)
            .Select(x => x.Url)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }
}
