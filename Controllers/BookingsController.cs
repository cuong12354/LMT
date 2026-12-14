using System.Data;
using System.Security.Claims;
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
public class BookingsController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly BookingConflictService _conflictService;
    private readonly NotificationService _notifications;

    public BookingsController(
        AppDbContext db,
        BookingConflictService conflictService,
        NotificationService notifications)
    {
        _db = db;
        _conflictService = conflictService;
        _notifications = notifications;
    }

    private int CurrentUserId => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private string CurrentUserRole => User.FindFirstValue(ClaimTypes.Role) ?? "Employee";
    private string CurrentUserFullName => User.FindFirstValue("FullName") ?? User.Identity?.Name ?? "Người dùng";

    [HttpGet]
    public async Task<ActionResult<List<BookingDto>>> GetBookings(
        [FromQuery] DateTime? from,
        [FromQuery] DateTime? to,
        [FromQuery] int? roomId,
        [FromQuery] string? status,
        [FromQuery] bool mineOnly = false,
        [FromQuery] string? search = null)
    {
        var query = _db.Bookings
            .AsNoTracking()
            .Include(b => b.Room)
            .Include(b => b.User)
            .AsQueryable();

        if (from.HasValue)
        {
            query = query.Where(b => b.EndTime >= from.Value);
        }

        if (to.HasValue)
        {
            query = query.Where(b => b.StartTime <= to.Value);
        }

        if (roomId.HasValue && roomId.Value > 0)
        {
            query = query.Where(b => b.RoomId == roomId.Value);
        }

        if (!string.IsNullOrWhiteSpace(status) && status != "All")
        {
            query = query.Where(b => b.Status == status);
        }

        if (mineOnly || CurrentUserRole == "Customer")
        {
            query = query.Where(b => b.UserId == CurrentUserId);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(b =>
                b.Title.ToLower().Contains(term) ||
                (b.Description != null && b.Description.ToLower().Contains(term)) ||
                (b.Participants != null && b.Participants.ToLower().Contains(term)) ||
                (b.User != null && b.User.FullName.ToLower().Contains(term)) ||
                (b.Room != null && b.Room.Name.ToLower().Contains(term)));
        }

        var list = await query.OrderBy(b => b.StartTime).ToListAsync();
        return Ok(list.Select(BookingConflictService.ToDto).ToList());
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<BookingDto>> GetById(int id)
    {
        var booking = await _db.Bookings
            .AsNoTracking()
            .Include(b => b.Room)
            .Include(b => b.User)
            .FirstOrDefaultAsync(b => b.Id == id);

        if (booking is null) return NotFound(new { message = "Không tìm thấy lịch họp." });
        if (CurrentUserRole == "Customer" && booking.UserId != CurrentUserId)
        {
            return StatusCode(403, new { message = "Bạn chỉ có thể xem chi tiết lịch đặt phòng của chính mình." });
        }
        return Ok(BookingConflictService.ToDto(booking));
    }

    [HttpGet("check-conflict")]
    public async Task<ActionResult<ConflictCheckResponse>> CheckConflict(
        [FromQuery] int roomId,
        [FromQuery] DateTime startTime,
        [FromQuery] DateTime endTime,
        [FromQuery] int? excludeBookingId,
        [FromQuery] int minCapacity = 1)
    {
        if (endTime <= startTime)
        {
            return BadRequest(new { message = "Thời gian kết thúc phải lớn hơn thời gian bắt đầu." });
        }

        var result = await _conflictService.CheckConflictAsync(roomId, startTime, endTime, excludeBookingId, minCapacity);
        if (CurrentUserRole == "Customer" && result.HasConflict)
        {
            var masked = result.ConflictingBookings.Select(c => c with
            {
                Title = "Khung giờ đã có lịch đặt",
                Description = null,
                Participants = null,
                RequestedServices = null,
                UserFullName = "Khách khác",
                UserDepartment = ""
            }).ToList();

            return Ok(result with
            {
                Message = $"Phòng đã có lịch đặt trong khung giờ {masked[0].StartTime:HH:mm} - {masked[0].EndTime:HH:mm dd/MM/yyyy}. Vui lòng chọn giờ khác hoặc phòng gợi ý bên dưới.",
                ConflictingBookings = masked
            });
        }
        return Ok(result);
    }

    [HttpPost]
    public async Task<ActionResult<BookingDto>> Create([FromBody] BookingRequest request)
    {
        var settings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync() ?? new SystemSetting();
        var validationError = ValidateTimeRange(request.StartTime, request.EndTime, allowPast: false, settings);
        if (validationError is not null)
        {
            return BadRequest(new { message = validationError });
        }

        var room = await _db.MeetingRooms.FirstOrDefaultAsync(r => r.Id == request.RoomId);
        if (room is null) return NotFound(new { message = "Phòng họp không tồn tại." });
        if (room.Status != "Available")
        {
            return BadRequest(new { message = $"Phòng {room.Name} hiện đang ở trạng thái bảo trì, không thể đặt." });
        }

        if (request.AttendeesCount > room.Capacity)
        {
            return BadRequest(new
            {
                message = $"Số lượng người tham dự ({request.AttendeesCount}) vượt quá sức chứa của phòng {room.Name} ({room.Capacity} người)."
            });
        }

        // Serializable transaction prevents race-condition double bookings across concurrent clients
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

        var conflict = await _conflictService.CheckConflictAsync(
            request.RoomId, request.StartTime, request.EndTime, null, request.AttendeesCount);

        if (conflict.HasConflict)
        {
            await tx.RollbackAsync();
            return Conflict(new
            {
                message = conflict.Message,
                conflict
            });
        }

        var initialStatus = ResolveInitialStatus(settings.ApprovalMode);
        var (roomFee, serviceFee, totalAmount) = await CalculateFeesAsync(
            room, request.StartTime, request.EndTime, request.AttendeesCount, request.RequestedServices);

        var booking = new Booking
        {
            RoomId = request.RoomId,
            UserId = CurrentUserId,
            Title = request.Title.Trim(),
            Description = request.Description?.Trim(),
            AttendeesCount = request.AttendeesCount,
            Participants = request.Participants?.Trim(),
            RequestedServices = string.IsNullOrWhiteSpace(request.RequestedServices) ? null : request.RequestedServices.Trim(),
            RoomFee = roomFee,
            ServiceFee = serviceFee,
            TotalAmount = totalAmount,
            StartTime = request.StartTime,
            EndTime = request.EndTime,
            Status = initialStatus,
            CreatedAt = DateTime.Now
        };

        _db.Bookings.Add(booking);
        await _db.SaveChangesAsync();
        await tx.CommitAsync();

        var created = await _db.Bookings
            .AsNoTracking()
            .Include(b => b.Room)
            .Include(b => b.User)
            .FirstAsync(b => b.Id == booking.Id);

        var statusText = initialStatus == "Confirmed"
            ? "đã được xác nhận tự động"
            : "đã được ghi nhận và đang chờ phê duyệt";

        var servicesSuffix = string.IsNullOrWhiteSpace(created.RequestedServices)
            ? ""
            : $" Dịch vụ đi kèm: {created.RequestedServices}.";

        await _notifications.SendToUserAsync(
            CurrentUserId,
            initialStatus == "Confirmed" ? "Đặt phòng họp thành công" : "Đã gửi yêu cầu đặt phòng (Chờ duyệt)",
            $"Lịch họp \"{created.Title}\" tại {room.Name} ({room.Code}) từ {created.StartTime:HH:mm} đến {created.EndTime:HH:mm} ngày {created.StartTime:dd/MM/yyyy} {statusText}.{servicesSuffix}",
            "BookingCreated",
            created.Id
        );

        if (initialStatus == "Pending")
        {
            var approversQuery = _db.Users
                .Where(u => u.IsActive && u.Id != CurrentUserId);

            approversQuery = CurrentUserRole == "Manager"
                ? approversQuery.Where(u => u.Role == "Admin")
                : approversQuery.Where(u => u.Role == "Admin" || u.Role == "Manager" || u.Role == "Employee");

            var approvers = await approversQuery.Select(u => u.Id).ToListAsync();

            foreach (var approverId in approvers)
            {
                await _notifications.SendToUserAsync(
                    approverId,
                    "Yêu cầu duyệt đặt phòng họp mới",
                    $"{CurrentUserFullName} vừa yêu cầu đặt {room.Name} ({room.Code}) cho \"{created.Title}\" ({created.StartTime:HH:mm} - {created.EndTime:HH:mm dd/MM/yyyy}).",
                    "BookingCreated",
                    created.Id
                );
            }
        }

        await _notifications.BroadcastScheduleChangeAsync("BookingCreated", created.Id, created.RoomId);

        return CreatedAtAction(nameof(GetById), new { id = created.Id }, BookingConflictService.ToDto(created));
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<BookingDto>> Update(int id, [FromBody] BookingRequest request)
    {
        var booking = await _db.Bookings
            .Include(b => b.Room)
            .Include(b => b.User)
            .FirstOrDefaultAsync(b => b.Id == id);

        if (booking is null) return NotFound(new { message = "Không tìm thấy lịch họp." });

        if (!CanModify(booking))
        {
            return StatusCode(403, new { message = "Bạn không có quyền chỉnh sửa lịch họp của người khác." });
        }

        if (booking.Status == "Cancelled")
        {
            return BadRequest(new { message = "Không thể chỉnh sửa lịch họp đã bị hủy." });
        }

        var settings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync() ?? new SystemSetting();
        var validationError = ValidateTimeRange(request.StartTime, request.EndTime, allowPast: CurrentUserRole == "Admin", settings);
        if (validationError is not null)
        {
            return BadRequest(new { message = validationError });
        }

        var room = await _db.MeetingRooms.FirstOrDefaultAsync(r => r.Id == request.RoomId);
        if (room is null) return NotFound(new { message = "Phòng họp không tồn tại." });
        if (room.Status != "Available")
        {
            return BadRequest(new { message = $"Phòng {room.Name} đang bảo trì, không thể chuyển sang phòng này." });
        }

        if (request.AttendeesCount > room.Capacity)
        {
            return BadRequest(new
            {
                message = $"Số lượng người tham dự ({request.AttendeesCount}) vượt quá sức chứa phòng {room.Name} ({room.Capacity} người)."
            });
        }

        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

        var conflict = await _conflictService.CheckConflictAsync(
            request.RoomId, request.StartTime, request.EndTime, excludeBookingId: id, minCapacity: request.AttendeesCount);

        if (conflict.HasConflict)
        {
            await tx.RollbackAsync();
            return Conflict(new
            {
                message = conflict.Message,
                conflict
            });
        }

        var (roomFee, serviceFee, totalAmount) = await CalculateFeesAsync(
            room, request.StartTime, request.EndTime, request.AttendeesCount, request.RequestedServices);

        booking.RoomId = request.RoomId;
        booking.Title = request.Title.Trim();
        booking.Description = request.Description?.Trim();
        booking.AttendeesCount = request.AttendeesCount;
        booking.Participants = request.Participants?.Trim();
        booking.RequestedServices = string.IsNullOrWhiteSpace(request.RequestedServices) ? null : request.RequestedServices.Trim();
        booking.RoomFee = roomFee;
        booking.ServiceFee = serviceFee;
        booking.TotalAmount = totalAmount;
        booking.StartTime = request.StartTime;
        booking.EndTime = request.EndTime;
        booking.UpdatedAt = DateTime.Now;

        if (ResolveInitialStatus(settings.ApprovalMode) == "Pending")
        {
            booking.Status = "Pending";
        }

        await _db.SaveChangesAsync();
        await tx.CommitAsync();

        var updated = await _db.Bookings
            .AsNoTracking()
            .Include(b => b.Room)
            .Include(b => b.User)
            .FirstAsync(b => b.Id == id);

        await _notifications.SendToUserAsync(
            booking.UserId,
            "Lịch họp đã được cập nhật",
            $"Lịch họp \"{updated.Title}\" đã được cập nhật sang phòng {room.Name} ({room.Code}), thời gian {updated.StartTime:HH:mm} - {updated.EndTime:HH:mm dd/MM/yyyy}" +
            (booking.UserId != CurrentUserId ? $" (bởi {CurrentUserFullName})." : "."),
            "BookingUpdated",
            updated.Id
        );

        await _notifications.BroadcastScheduleChangeAsync("BookingUpdated", updated.Id, updated.RoomId);

        return Ok(BookingConflictService.ToDto(updated));
    }

    [HttpPost("{id:int}/cancel")]
    public async Task<ActionResult<BookingDto>> Cancel(int id, [FromBody] CancelBookingRequest? request)
    {
        var booking = await _db.Bookings
            .Include(b => b.Room)
            .Include(b => b.User)
            .FirstOrDefaultAsync(b => b.Id == id);

        if (booking is null) return NotFound(new { message = "Không tìm thấy lịch họp." });

        var canApproveOrReject = (CurrentUserRole == "Admin" || CurrentUserRole == "Manager" || CurrentUserRole == "Employee")
                                 && booking.Status == "Pending"
                                 && booking.UserId != CurrentUserId;

        if (!CanModify(booking) && !canApproveOrReject)
        {
            return StatusCode(403, new { message = "Bạn không có quyền hủy lịch họp của người khác." });
        }

        if (booking.Status == "Cancelled")
        {
            return BadRequest(new { message = "Lịch họp này đã được hủy trước đó." });
        }

        booking.Status = "Cancelled";
        booking.CancelReason = string.IsNullOrWhiteSpace(request?.Reason)
            ? $"Hủy bởi {CurrentUserFullName}"
            : request.Reason.Trim();
        booking.UpdatedAt = DateTime.Now;

        await _db.SaveChangesAsync();

        var cancelMsg = $"Lịch họp \"{booking.Title}\" tại {booking.Room?.Name} ({booking.StartTime:HH:mm} - {booking.EndTime:HH:mm dd/MM/yyyy}) đã bị hủy. Lý do: {booking.CancelReason}.";

        await _notifications.SendToUserAsync(
            booking.UserId,
            "Lịch họp đã bị hủy",
            cancelMsg,
            "BookingCancelled",
            booking.Id
        );

        if (booking.UserId != CurrentUserId)
        {
            await _notifications.SendToUserAsync(
                CurrentUserId,
                "Bạn đã hủy lịch họp thành công",
                cancelMsg,
                "BookingCancelled",
                booking.Id,
                tryEmail: false
            );
        }

        await _notifications.BroadcastScheduleChangeAsync("BookingCancelled", booking.Id, booking.RoomId);

        return Ok(BookingConflictService.ToDto(booking));
    }

    [HttpPost("{id:int}/approve")]
    [Authorize(Roles = "Admin,Manager,Employee")]
    public async Task<ActionResult<BookingDto>> Approve(int id)
    {
        var booking = await _db.Bookings
            .Include(b => b.Room)
            .Include(b => b.User)
            .FirstOrDefaultAsync(b => b.Id == id);

        if (booking is null) return NotFound(new { message = "Không tìm thấy lịch họp." });

        if (booking.Status != "Pending")
        {
            return BadRequest(new { message = "Chỉ có thể phê duyệt các lịch họp đang ở trạng thái Chờ duyệt." });
        }

        if ((CurrentUserRole == "Manager" || CurrentUserRole == "Employee") && booking.UserId == CurrentUserId)
        {
            return StatusCode(403, new { message = "Bạn không thể tự phê duyệt lịch họp của chính mình. Vui lòng chờ Admin phê duyệt." });
        }

        var conflict = await _conflictService.CheckConflictAsync(
            booking.RoomId, booking.StartTime, booking.EndTime, excludeBookingId: id);
        if (conflict.HasConflict)
        {
            return Conflict(new { message = conflict.Message, conflict });
        }

        booking.Status = "Confirmed";
        booking.UpdatedAt = DateTime.Now;
        await _db.SaveChangesAsync();

        await _notifications.SendToUserAsync(
            booking.UserId,
            "Lịch họp đã được phê duyệt",
            $"Lịch họp \"{booking.Title}\" tại {booking.Room?.Name} ({booking.StartTime:HH:mm} - {booking.EndTime:HH:mm dd/MM/yyyy}) đã được {CurrentUserFullName} phê duyệt.",
            "BookingApproved",
            booking.Id
        );

        await _notifications.BroadcastScheduleChangeAsync("BookingApproved", booking.Id, booking.RoomId);

        return Ok(BookingConflictService.ToDto(booking));
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Delete(int id)
    {
        var booking = await _db.Bookings.FirstOrDefaultAsync(b => b.Id == id);
        if (booking is null) return NotFound(new { message = "Không tìm thấy lịch họp." });

        var relatedNotifs = await _db.Notifications.Where(n => n.BookingId == id).ToListAsync();
        _db.Notifications.RemoveRange(relatedNotifs);
        _db.Bookings.Remove(booking);
        await _db.SaveChangesAsync();

        await _notifications.BroadcastScheduleChangeAsync("BookingDeleted", id, booking.RoomId);
        return Ok(new { message = $"Đã xóa vĩnh viễn lịch họp \"{booking.Title}\"." });
    }

    private async Task<(decimal RoomFee, decimal ServiceFee, decimal TotalAmount)> CalculateFeesAsync(
        MeetingRoom room,
        DateTime start,
        DateTime end,
        int attendeesCount,
        string? requestedServicesCsv)
    {
        var hours = Math.Max(0.25m, (decimal)(end - start).TotalHours);
        var roomFee = Math.Round(hours * room.HourlyRate, 0);
        decimal serviceFee = 0;

        if (!string.IsNullOrWhiteSpace(requestedServicesCsv))
        {
            var names = requestedServicesCsv
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .ToList();

            if (names.Count > 0)
            {
                var matchedServices = await _db.MeetingServices
                    .AsNoTracking()
                    .Where(s => names.Contains(s.Name))
                    .ToListAsync();

                foreach (var svc in matchedServices)
                {
                    if (svc.Price <= 0) continue;
                    var perPerson = !string.IsNullOrWhiteSpace(svc.PriceInfo) &&
                                    svc.PriceInfo.Contains("người", StringComparison.OrdinalIgnoreCase);
                    serviceFee += perPerson ? svc.Price * Math.Max(1, attendeesCount) : svc.Price;
                }
            }
        }

        return (roomFee, serviceFee, roomFee + serviceFee);
    }

    private string ResolveInitialStatus(string approvalMode) => approvalMode switch
    {
        "AutoAll" => "Confirmed",
        "AdminAndManager" => (CurrentUserRole == "Admin" || CurrentUserRole == "Manager") ? "Confirmed" : "Pending",
        _ => CurrentUserRole == "Admin" ? "Confirmed" : "Pending"
    };

    private bool CanModify(Booking booking)
    {
        return CurrentUserRole == "Admin" ||
               CurrentUserRole == "Manager" ||
               booking.UserId == CurrentUserId;
    }

    private static string? ValidateTimeRange(DateTime start, DateTime end, bool allowPast, SystemSetting settings)
    {
        if (end <= start)
        {
            return "Thời gian kết thúc phải sau thời gian bắt đầu.";
        }

        var duration = end - start;
        var minMinutes = Math.Clamp(settings.MinBookingMinutes, 5, 240);
        var maxHours = Math.Clamp(settings.MaxBookingHours, 1, 24);

        if (duration.TotalMinutes < minMinutes)
        {
            return $"Thời lượng cuộc họp tối thiểu là {minMinutes} phút.";
        }

        if (duration.TotalHours > maxHours)
        {
            return $"Thời lượng một lịch họp không được vượt quá {maxHours} giờ liên tục.";
        }

        if (start.Hour < settings.OpenHour || (end.Hour > settings.CloseHour || (end.Hour == settings.CloseHour && end.Minute > 0)))
        {
            return $"Khung giờ đặt phòng phải nằm trong giờ hoạt động ({settings.OpenHour:D2}:00 - {settings.CloseHour:D2}:00).";
        }

        if (!allowPast && start < DateTime.Now.AddMinutes(-5))
        {
            return "Không thể đặt lịch họp trong quá khứ.";
        }

        return null;
    }
}

