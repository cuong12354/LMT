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
[Authorize(Roles = "Admin,Manager")]
public class UsersController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly NotificationService _notifications;

    public UsersController(AppDbContext db, NotificationService notifications)
    {
        _db = db;
        _notifications = notifications;
    }

    private int CurrentUserId => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private string CurrentUserRole => User.FindFirstValue(ClaimTypes.Role) ?? "Employee";
    private bool IsAdmin => CurrentUserRole == "Admin";

    private static readonly HashSet<string> AllRoles = new() { "Admin", "Manager", "Employee", "Customer" };
    private static readonly HashSet<string> ManagerManageableRoles = new() { "Employee", "Customer" };

    private static UserDto ToDto(User u) => new(
        u.Id, u.Username, u.FullName, u.Email, u.Department, u.Role, u.IsActive, u.CreatedAt
    );

    [HttpGet]
    public async Task<ActionResult<List<UserDto>>> GetAll([FromQuery] string? search, [FromQuery] string? role)
    {
        var query = _db.Users.AsNoTracking().AsQueryable();

        // Manager manages Employees & Customers
        if (!IsAdmin)
        {
            query = query.Where(u => u.Role == "Employee" || u.Role == "Customer");
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(u =>
                u.Username.ToLower().Contains(term) ||
                u.FullName.ToLower().Contains(term) ||
                u.Email.ToLower().Contains(term) ||
                (u.Department != null && u.Department.ToLower().Contains(term)));
        }

        if (!string.IsNullOrWhiteSpace(role) && role != "All")
        {
            query = query.Where(u => u.Role == role);
        }

        var users = await query.OrderBy(u => u.Role).ThenBy(u => u.FullName).ToListAsync();
        return Ok(users.Select(ToDto).ToList());
    }

    [HttpPost]
    public async Task<ActionResult<UserDto>> Create([FromBody] AdminCreateUserRequest request)
    {
        if (!AllRoles.Contains(request.Role))
        {
            return BadRequest(new { message = "Vai trò không hợp lệ. Chỉ chấp nhận: Admin, Manager, Employee, Customer." });
        }

        if (!IsAdmin && !ManagerManageableRoles.Contains(request.Role))
        {
            return StatusCode(403, new { message = "Quản lý chỉ được tạo tài khoản Nhân viên (Employee) hoặc Khách hàng (Customer)." });
        }

        var username = request.Username.Trim();
        var email = request.Email.Trim().ToLowerInvariant();

        if (await _db.Users.AnyAsync(u => u.Username.ToLower() == username.ToLower()))
        {
            return Conflict(new { message = "Tên đăng nhập đã tồn tại." });
        }

        if (await _db.Users.AnyAsync(u => u.Email.ToLower() == email))
        {
            return Conflict(new { message = "Email đã tồn tại." });
        }

        var user = new User
        {
            Username = username,
            FullName = request.FullName.Trim(),
            Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            Department = request.Department?.Trim(),
            Role = request.Role,
            IsActive = true,
            CreatedAt = DateTime.Now
        };

        _db.Users.Add(user);
        await _db.SaveChangesAsync();

        return Ok(ToDto(user));
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<UserDto>> Update(int id, [FromBody] AdminUpdateUserRequest request)
    {
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (user is null) return NotFound(new { message = "Không tìm thấy người dùng." });

        if (!AllRoles.Contains(request.Role))
        {
            return BadRequest(new { message = "Vai trò không hợp lệ." });
        }

        if (!IsAdmin && (!ManagerManageableRoles.Contains(user.Role) || !ManagerManageableRoles.Contains(request.Role)))
        {
            return StatusCode(403, new { message = "Quản lý chỉ có quyền chỉnh sửa tài khoản Nhân viên (Employee) hoặc Khách hàng (Customer)." });
        }

        if (id == CurrentUserId && (!request.IsActive || request.Role != "Admin"))
        {
            return BadRequest(new { message = "Không thể tự khóa hoặc hạ quyền tài khoản Admin đang đăng nhập." });
        }

        var email = request.Email.Trim().ToLowerInvariant();
        if (await _db.Users.AnyAsync(u => u.Id != id && u.Email.ToLower() == email))
        {
            return Conflict(new { message = "Email đã được dùng bởi tài khoản khác." });
        }

        var roleChanged = user.Role != request.Role;

        user.FullName = request.FullName.Trim();
        user.Email = email;
        user.Department = request.Department?.Trim();
        user.Role = request.Role;
        user.IsActive = request.IsActive;

        if (!string.IsNullOrWhiteSpace(request.NewPassword))
        {
            if (request.NewPassword.Length < 6)
            {
                return BadRequest(new { message = "Mật khẩu mới phải có ít nhất 6 ký tự." });
            }
            user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.NewPassword);
        }

        await _db.SaveChangesAsync();

        if (roleChanged)
        {
            await _notifications.SendToUserAsync(
                user.Id,
                "Cập nhật phân quyền tài khoản",
                $"Vai trò tài khoản của bạn vừa được cập nhật thành \"{user.Role}\". Vui lòng đăng nhập lại để cập nhật giao diện mới.",
                "System",
                tryEmail: false
            );
        }

        return Ok(ToDto(user));
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, [FromQuery] bool force = false)
    {
        if (id == CurrentUserId)
        {
            return BadRequest(new { message = "Không thể xóa chính tài khoản đang đăng nhập." });
        }

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (user is null) return NotFound(new { message = "Không tìm thấy người dùng." });

        if (!IsAdmin && !ManagerManageableRoles.Contains(user.Role))
        {
            return StatusCode(403, new { message = "Quản lý chỉ có quyền xóa tài khoản Nhân viên (Employee) hoặc Khách hàng (Customer)." });
        }

        var userBookings = await _db.Bookings.Where(b => b.UserId == id).ToListAsync();
        if (userBookings.Count > 0 && !force)
        {
            return BadRequest(new
            {
                code = "HAS_BOOKINGS",
                bookingsCount = userBookings.Count,
                message = $"Người dùng này đang có {userBookings.Count} lịch họp. Bạn có thể khóa tài khoản hoặc xác nhận xóa kèm toàn bộ lịch họp của họ."
            });
        }

        if (userBookings.Count > 0)
        {
            var bookingIds = userBookings.Select(b => b.Id).ToList();
            var relatedNotifs = await _db.Notifications
                .Where(n => n.BookingId != null && bookingIds.Contains(n.BookingId.Value))
                .ToListAsync();
            _db.Notifications.RemoveRange(relatedNotifs);
            _db.Bookings.RemoveRange(userBookings);
        }

        var userNotifs = await _db.Notifications.Where(n => n.UserId == id).ToListAsync();
        if (userNotifs.Count > 0)
        {
            _db.Notifications.RemoveRange(userNotifs);
        }

        var userChats = await _db.ChatMessages
            .Where(c => c.CustomerId == id || c.SenderId == id)
            .ToListAsync();
        if (userChats.Count > 0)
        {
            _db.ChatMessages.RemoveRange(userChats);
        }

        _db.Users.Remove(user);
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Đã xóa tài khoản {user.Username}." });
    }
}
