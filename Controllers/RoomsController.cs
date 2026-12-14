using MeetingRoomBooking.Data;
using MeetingRoomBooking.Models;
using MeetingRoomBooking.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MeetingRoomBooking.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class RoomsController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly NotificationService _notifications;

    public RoomsController(AppDbContext db, NotificationService notifications)
    {
        _db = db;
        _notifications = notifications;
    }

    [HttpGet]
    public async Task<ActionResult<List<RoomDto>>> GetAll(
        [FromQuery] string? search,
        [FromQuery] int? minCapacity,
        [FromQuery] string? status)
    {
        var query = _db.MeetingRooms.AsNoTracking().AsQueryable();

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(r =>
                r.Name.ToLower().Contains(term) ||
                r.Code.ToLower().Contains(term) ||
                r.Location.ToLower().Contains(term) ||
                (r.Equipment != null && r.Equipment.ToLower().Contains(term)));
        }

        if (minCapacity.HasValue && minCapacity.Value > 0)
        {
            query = query.Where(r => r.Capacity >= minCapacity.Value);
        }

        if (!string.IsNullOrWhiteSpace(status) && status != "All")
        {
            query = query.Where(r => r.Status == status);
        }

        var rooms = await query.OrderBy(r => r.Code).ToListAsync();
        return Ok(rooms.Select(BookingConflictService.ToRoomDto).ToList());
    }

    [HttpGet("available")]
    public async Task<ActionResult> SearchAvailable(
        [FromQuery] DateTime startTime,
        [FromQuery] DateTime endTime,
        [FromQuery] int? minCapacity,
        [FromQuery] string? equipment,
        [FromQuery] int? excludeBookingId)
    {
        if (endTime <= startTime)
        {
            return BadRequest(new { message = "Thời gian kết thúc phải sau thời gian bắt đầu." });
        }

        var roomsQuery = _db.MeetingRooms.AsNoTracking().AsQueryable();
        if (minCapacity.HasValue && minCapacity.Value > 0)
        {
            roomsQuery = roomsQuery.Where(r => r.Capacity >= minCapacity.Value);
        }

        if (!string.IsNullOrWhiteSpace(equipment))
        {
            var keywords = equipment.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            foreach (var kw in keywords)
            {
                var lower = kw.ToLower();
                roomsQuery = roomsQuery.Where(r => r.Equipment != null && r.Equipment.ToLower().Contains(lower));
            }
        }

        var rooms = await roomsQuery.OrderBy(r => r.Capacity).ThenBy(r => r.Code).ToListAsync();

        var overlappingBookings = await _db.Bookings
            .AsNoTracking()
            .Include(b => b.User)
            .Include(b => b.Room)
            .Where(b =>
                b.Status != "Cancelled" &&
                (excludeBookingId == null || b.Id != excludeBookingId.Value) &&
                b.StartTime < endTime &&
                b.EndTime > startTime)
            .OrderBy(b => b.StartTime)
            .ToListAsync();

        var isCustomer = User.IsInRole("Customer");

        var bookingsByRoom = overlappingBookings
            .GroupBy(b => b.RoomId)
            .ToDictionary(g => g.Key, g => g.Select(b =>
            {
                var dto = BookingConflictService.ToDto(b);
                if (!isCustomer) return dto;
                return dto with
                {
                    Title = "Khung giờ đã được đặt",
                    Description = null,
                    Participants = null,
                    RequestedServices = null,
                    UserFullName = "Đã có lịch đặt",
                    UserDepartment = ""
                };
            }).ToList());

        var result = rooms.Select(r =>
        {
            bookingsByRoom.TryGetValue(r.Id, out var conflicts);
            conflicts ??= new List<BookingDto>();
            var isAvailable = r.Status == "Available" && conflicts.Count == 0;
            return new
            {
                room = BookingConflictService.ToRoomDto(r),
                isAvailable,
                reason = r.Status != "Available"
                    ? "Phòng đang bảo trì"
                    : (conflicts.Count > 0 ? $"Đã có {conflicts.Count} lịch họp trùng giờ" : "Đang trống"),
                conflictingBookings = conflicts
            };
        }).OrderByDescending(x => x.isAvailable).ThenBy(x => x.room.Capacity).ToList();

        return Ok(new
        {
            startTime,
            endTime,
            totalRooms = result.Count,
            availableCount = result.Count(x => x.isAvailable),
            items = result
        });
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<RoomDto>> GetById(int id)
    {
        var room = await _db.MeetingRooms.AsNoTracking().FirstOrDefaultAsync(r => r.Id == id);
        if (room is null) return NotFound(new { message = "Không tìm thấy phòng họp." });
        return Ok(BookingConflictService.ToRoomDto(room));
    }

    [HttpPost]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<RoomDto>> Create([FromBody] RoomRequest request)
    {
        var code = request.Code.Trim().ToUpperInvariant();
        if (await _db.MeetingRooms.AnyAsync(r => r.Code.ToUpper() == code))
        {
            return Conflict(new { message = $"Mã phòng \"{code}\" đã tồn tại." });
        }

        if (request.Status != "Available" && request.Status != "Maintenance")
        {
            return BadRequest(new { message = "Trạng thái phòng chỉ có thể là Available hoặc Maintenance." });
        }

        var room = new MeetingRoom
        {
            Code = code,
            Name = request.Name.Trim(),
            Location = request.Location.Trim(),
            Capacity = request.Capacity,
            HourlyRate = request.HourlyRate,
            Equipment = request.Equipment?.Trim(),
            Description = request.Description?.Trim(),
            Status = request.Status,
            ColorHex = string.IsNullOrWhiteSpace(request.ColorHex) ? "#2563eb" : request.ColorHex.Trim(),
            CreatedAt = DateTime.Now
        };

        _db.MeetingRooms.Add(room);
        await _db.SaveChangesAsync();
        await _notifications.BroadcastScheduleChangeAsync("RoomCreated", 0, room.Id);

        return CreatedAtAction(nameof(GetById), new { id = room.Id }, BookingConflictService.ToRoomDto(room));
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<RoomDto>> Update(int id, [FromBody] RoomRequest request)
    {
        var room = await _db.MeetingRooms.FirstOrDefaultAsync(r => r.Id == id);
        if (room is null) return NotFound(new { message = "Không tìm thấy phòng họp." });

        var code = request.Code.Trim().ToUpperInvariant();
        if (await _db.MeetingRooms.AnyAsync(r => r.Id != id && r.Code.ToUpper() == code))
        {
            return Conflict(new { message = $"Mã phòng \"{code}\" đã được sử dụng bởi phòng khác." });
        }

        if (request.Status != "Available" && request.Status != "Maintenance")
        {
            return BadRequest(new { message = "Trạng thái phòng không hợp lệ." });
        }

        var movedToMaintenance = room.Status != "Maintenance" && request.Status == "Maintenance";

        room.Code = code;
        room.Name = request.Name.Trim();
        room.Location = request.Location.Trim();
        room.Capacity = request.Capacity;
        room.HourlyRate = request.HourlyRate;
        room.Equipment = request.Equipment?.Trim();
        room.Description = request.Description?.Trim();
        room.Status = request.Status;
        room.ColorHex = string.IsNullOrWhiteSpace(request.ColorHex) ? room.ColorHex : request.ColorHex.Trim();

        await _db.SaveChangesAsync();

        if (movedToMaintenance)
        {
            var affectedBookings = await _db.Bookings
                .Where(b => b.RoomId == id && b.Status != "Cancelled" && b.StartTime >= DateTime.Now)
                .ToListAsync();

            foreach (var b in affectedBookings)
            {
                await _notifications.SendToUserAsync(
                    b.UserId,
                    $"Cảnh báo bảo trì phòng {room.Name}",
                    $"Phòng {room.Name} ({room.Code}) vừa chuyển sang trạng thái Bảo trì. Lịch họp \"{b.Title}\" ({b.StartTime:HH:mm dd/MM/yyyy}) có thể bị ảnh hưởng — vui lòng đổi phòng khác.",
                    "System",
                    b.Id
                );
            }
        }

        await _notifications.BroadcastScheduleChangeAsync("RoomUpdated", 0, room.Id);
        return Ok(BookingConflictService.ToRoomDto(room));
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Delete(int id, [FromQuery] bool force = false)
    {
        var room = await _db.MeetingRooms.FirstOrDefaultAsync(r => r.Id == id);
        if (room is null) return NotFound(new { message = "Không tìm thấy phòng họp." });

        var roomBookings = await _db.Bookings.Where(b => b.RoomId == id).ToListAsync();
        if (roomBookings.Count > 0 && !force)
        {
            return BadRequest(new
            {
                code = "HAS_BOOKINGS",
                bookingsCount = roomBookings.Count,
                message = $"Phòng đang có {roomBookings.Count} lịch họp liên quan. Bạn có thể chọn 'Bảo trì' hoặc xác nhận xóa kèm toàn bộ lịch của phòng này."
            });
        }

        if (roomBookings.Count > 0)
        {
            var bookingIds = roomBookings.Select(b => b.Id).ToList();
            var relatedNotifs = await _db.Notifications
                .Where(n => n.BookingId != null && bookingIds.Contains(n.BookingId.Value))
                .ToListAsync();
            _db.Notifications.RemoveRange(relatedNotifs);
            _db.Bookings.RemoveRange(roomBookings);
        }

        _db.MeetingRooms.Remove(room);
        await _db.SaveChangesAsync();
        await _notifications.BroadcastScheduleChangeAsync("RoomDeleted", 0, id);

        return Ok(new { message = $"Đã xóa phòng họp {room.Name}." });
    }
}

