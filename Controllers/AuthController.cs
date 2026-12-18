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
public class AuthController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly JwtService _jwt;
    private readonly NotificationService _notifications;

    public AuthController(AppDbContext db, JwtService jwt, NotificationService notifications)
    {
        _db = db;
        _jwt = jwt;
        _notifications = notifications;
    }

    private static UserDto ToUserDto(User u) => new(
        u.Id, u.Username, u.FullName, u.Email, u.Department, u.Role, u.IsActive, u.CreatedAt
    );

    [HttpPost("login")]
    public async Task<ActionResult<AuthResponse>> Login([FromBody] LoginRequest request)
    {
        var identifier = request.Username.Trim().ToLowerInvariant();
        var user = await _db.Users.FirstOrDefaultAsync(u =>
            u.Username.ToLower() == identifier || u.Email.ToLower() == identifier);

        if (user is null || !BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
        {
            return Unauthorized(new { message = "Tên đăng nhập hoặc mật khẩu không chính xác." });
        }

        if (!user.IsActive)
        {
            return StatusCode(403, new { message = "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên." });
        }

        var (token, expiresAt) = _jwt.GenerateToken(user);
        return Ok(new AuthResponse(token, expiresAt, ToUserDto(user)));
    }

    [HttpPost("register")]
    public async Task<ActionResult<AuthResponse>> Register([FromBody] RegisterRequest request)
    {
        var settings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
        if (settings is not null && !settings.AllowSelfRegistration)
        {
            return StatusCode(403, new { message = "Quản trị viên hiện đã tạm tắt tính năng tự đăng ký. Vui lòng liên hệ Admin để được cấp tài khoản." });
        }

        var username = request.Username.Trim();
        var email = request.Email.Trim().ToLowerInvariant();

        if (await _db.Users.AnyAsync(u => u.Username.ToLower() == username.ToLower()))
        {
            return Conflict(new { message = "Tên đăng nhập đã tồn tại." });
        }

        if (await _db.Users.AnyAsync(u => u.Email.ToLower() == email))
        {
            return Conflict(new { message = "Email đã được sử dụng." });
        }

        var user = new User
        {
            Username = username,
            FullName = request.FullName.Trim(),
            Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            Department = string.IsNullOrWhiteSpace(request.Department) ? "Khách hàng" : request.Department.Trim(),
            Role = "Customer",
            IsActive = true,
            CreatedAt = DateTime.Now
        };

        _db.Users.Add(user);
        await _db.SaveChangesAsync();

        await _notifications.SendToUserAsync(
            user.Id,
            "Đăng ký tài khoản Khách hàng thành công",
            $"Chào mừng {user.FullName} đến với hệ thống đặt phòng họp. Bạn có thể tìm phòng trống, chọn dịch vụ và đặt phòng ngay bây giờ.",
            "System",
            tryEmail: false
        );

        await _notifications.BroadcastScheduleChangeAsync("CustomerRegistered", 0, 0);

        var (token, expiresAt) = _jwt.GenerateToken(user);
        return Ok(new AuthResponse(token, expiresAt, ToUserDto(user)));
    }

    [Authorize]
    [HttpGet("me")]
    public async Task<ActionResult<UserDto>> Me()
    {
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId);
        if (user is null) return NotFound();
        return Ok(ToUserDto(user));
    }

    [Authorize]
    [HttpPost("change-password")]
    public async Task<IActionResult> ChangePassword([FromBody] ChangePasswordRequest request)
    {
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId);
        if (user is null) return NotFound();

        if (!BCrypt.Net.BCrypt.Verify(request.CurrentPassword, user.PasswordHash))
        {
            return BadRequest(new { message = "Mật khẩu hiện tại không đúng." });
        }

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.NewPassword);
        await _db.SaveChangesAsync();

        return Ok(new { message = "Đổi mật khẩu thành công." });
    }
}

