using System.Security.Claims;
using MeetingRoomBooking.Data;
using MeetingRoomBooking.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MeetingRoomBooking.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class DashboardController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly ConnectedClientTracker _tracker;

    public DashboardController(AppDbContext db, ConnectedClientTracker tracker)
    {
        _db = db;
        _tracker = tracker;
    }

    private int CurrentUserId => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet("network-status")]
    public ActionResult GetNetworkStatus()
    {
        var port = HttpContext.Connection.LocalPort > 0 ? HttpContext.Connection.LocalPort : 5080;
        var snapshot = _tracker.GetSnapshot(port);

        if (User.IsInRole("Customer"))
        {
            return Ok(new
            {
                serverHostName = snapshot.ServerHostName,
                serverLanUrls = snapshot.ServerLanUrls,
                totalConnections = snapshot.TotalConnections,
                distinctIpCount = snapshot.DistinctIpCount,
                clients = Array.Empty<object>()
            });
        }

        return Ok(snapshot);
    }

    [HttpGet("summary")]
    [Authorize(Roles = "Admin,Manager,Employee")]
    public async Task<ActionResult> GetSummary()
    {
        var now = DateTime.Now;
        var todayStart = DateTime.Today;
        var todayEnd = todayStart.AddDays(1);

        var totalRooms = await _db.MeetingRooms.CountAsync();
        var availableRooms = await _db.MeetingRooms.CountAsync(r => r.Status == "Available");
        var maintenanceRooms = totalRooms - availableRooms;

        var activeNowRoomIds = await _db.Bookings
            .Where(b => b.Status != "Cancelled" && b.StartTime <= now && b.EndTime > now)
            .Select(b => b.RoomId)
            .Distinct()
            .ToListAsync();

        var todayBookingsCount = await _db.Bookings
            .CountAsync(b => b.Status != "Cancelled" && b.StartTime < todayEnd && b.EndTime > todayStart);

        var myUpcomingCount = await _db.Bookings
            .CountAsync(b => b.UserId == CurrentUserId && b.Status != "Cancelled" && b.EndTime >= now);

        var pendingApprovalsCount = await _db.Bookings
            .CountAsync(b => b.Status == "Pending");

        var totalUsers = await _db.Users.CountAsync(u => u.IsActive);

        var upcomingBookings = await _db.Bookings
            .AsNoTracking()
            .Include(b => b.Room)
            .Include(b => b.User)
            .Where(b => b.Status != "Cancelled" && b.EndTime >= now)
            .OrderBy(b => b.StartTime)
            .Take(8)
            .ToListAsync();

        var pendingBookings = await _db.Bookings
            .AsNoTracking()
            .Include(b => b.Room)
            .Include(b => b.User)
            .Where(b => b.Status == "Pending")
            .OrderBy(b => b.StartTime)
            .Take(10)
            .ToListAsync();

        var rooms = await _db.MeetingRooms
            .AsNoTracking()
            .OrderBy(r => r.Code)
            .ToListAsync();

        var todayBookings = await _db.Bookings
            .AsNoTracking()
            .Where(b => b.Status != "Cancelled" && b.StartTime < todayEnd && b.EndTime > todayStart)
            .ToListAsync();

        var roomStatuses = rooms.Select(r =>
        {
            var currentBooking = todayBookings.FirstOrDefault(b => b.RoomId == r.Id && b.StartTime <= now && b.EndTime > now);
            var nextBooking = todayBookings
                .Where(b => b.RoomId == r.Id && b.StartTime > now)
                .OrderBy(b => b.StartTime)
                .FirstOrDefault();

            return new
            {
                room = BookingConflictService.ToRoomDto(r),
                isInUseNow = currentBooking is not null,
                todayCount = todayBookings.Count(b => b.RoomId == r.Id),
                currentTitle = currentBooking?.Title,
                currentUntil = currentBooking?.EndTime,
                nextStart = nextBooking?.StartTime,
                nextTitle = nextBooking?.Title
            };
        }).ToList();

        object? revenue = null;
        if (User.IsInRole("Admin"))
        {
            var allNonCancelled = await _db.Bookings
                .AsNoTracking()
                .Include(b => b.Room)
                .Include(b => b.User)
                .Where(b => b.Status != "Cancelled")
                .ToListAsync();

            var confirmed = allNonCancelled.Where(b => b.Status == "Confirmed").ToList();
            var pending = allNonCancelled.Where(b => b.Status == "Pending").ToList();

            var monthStart = new DateTime(now.Year, now.Month, 1);
            var nextMonthStart = monthStart.AddMonths(1);

            var todayRevenue = confirmed
                .Where(b => b.StartTime >= todayStart && b.StartTime < todayEnd)
                .Sum(b => b.TotalAmount);

            var monthRevenue = confirmed
                .Where(b => b.StartTime >= monthStart && b.StartTime < nextMonthStart)
                .Sum(b => b.TotalAmount);

            var totalRevenue = confirmed.Sum(b => b.TotalAmount);
            var roomRevenueTotal = confirmed.Sum(b => b.RoomFee);
            var serviceRevenueTotal = confirmed.Sum(b => b.ServiceFee);
            var pendingRevenue = pending.Sum(b => b.TotalAmount);
            var confirmedCount = confirmed.Count;
            var avgBookingValue = confirmedCount > 0 ? Math.Round(totalRevenue / confirmedCount, 0) : 0;

            var monthlyTrend = Enumerable.Range(0, 6)
                .Select(i =>
                {
                    var mStart = monthStart.AddMonths(-(5 - i));
                    var mEnd = mStart.AddMonths(1);
                    var items = confirmed.Where(b => b.StartTime >= mStart && b.StartTime < mEnd).ToList();
                    return new
                    {
                        label = $"T{mStart.Month}/{mStart.Year % 100:D2}",
                        amount = items.Sum(b => b.TotalAmount),
                        bookingsCount = items.Count
                    };
                })
                .ToList();

            var topRooms = rooms
                .Select(r =>
                {
                    var rBookings = confirmed.Where(b => b.RoomId == r.Id).ToList();
                    var totalHours = Math.Round(rBookings.Sum(b => (b.EndTime - b.StartTime).TotalHours), 1);
                    return new
                    {
                        roomId = r.Id,
                        roomCode = r.Code,
                        roomName = r.Name,
                        roomColor = r.ColorHex,
                        hourlyRate = r.HourlyRate,
                        bookingsCount = rBookings.Count,
                        totalHours,
                        revenue = rBookings.Sum(b => b.TotalAmount)
                    };
                })
                .OrderByDescending(x => x.revenue)
                .ThenByDescending(x => x.bookingsCount)
                .ToList();

            var recentRevenueBookings = confirmed
                .OrderByDescending(b => b.StartTime)
                .Take(6)
                .Select(BookingConflictService.ToDto)
                .ToList();

            revenue = new
            {
                todayRevenue,
                monthRevenue,
                totalRevenue,
                pendingRevenue,
                roomRevenueTotal,
                serviceRevenueTotal,
                confirmedCount,
                avgBookingValue,
                monthlyTrend,
                topRooms,
                recentRevenueBookings
            };
        }

        return Ok(new
        {
            totalRooms,
            availableRooms,
            maintenanceRooms,
            roomsInUseNow = activeNowRoomIds.Count,
            todayBookingsCount,
            myUpcomingCount,
            pendingApprovalsCount,
            totalUsers,
            upcomingBookings = upcomingBookings.Select(BookingConflictService.ToDto).ToList(),
            pendingBookings = pendingBookings.Select(BookingConflictService.ToDto).ToList(),
            roomStatuses,
            revenue
        });
    }
}

