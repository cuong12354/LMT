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

    public DashboardController(AppDbContext db)
    {
        _db = db;
    }

    private int CurrentUserId => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet("summary")]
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
            roomStatuses
        });
    }
}

