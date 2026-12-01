using MeetingRoomBooking.Data;
using MeetingRoomBooking.Models;
using MeetingRoomBooking.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MeetingRoomBooking.Controllers;

[ApiController]
[Route("api/[controller]")]
public class SettingsController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly NotificationService _notifications;

    private static readonly HashSet<string> AllowedApprovalModes = new() { "AdminOnly", "AdminAndManager", "AutoAll" };

    public SettingsController(AppDbContext db, NotificationService notifications)
    {
        _db = db;
        _notifications = notifications;
    }

    private async Task<SystemSetting> GetOrCreateSettingsAsync()
    {
        var settings = await _db.SystemSettings.FirstOrDefaultAsync();
        if (settings is null)
        {
            settings = new SystemSetting();
            _db.SystemSettings.Add(settings);
            await _db.SaveChangesAsync();
        }
        return settings;
    }

    [HttpGet("public")]
    [AllowAnonymous]
    public async Task<ActionResult<PublicSettingsDto>> GetPublic()
    {
        var s = await GetOrCreateSettingsAsync();
        return Ok(new PublicSettingsDto(
            s.CompanyName,
            s.SystemSubtitle,
            s.LoginHeadline,
            s.LoginDescription,
            s.PrimaryColor,
            s.AnnouncementBanner,
            s.OpenHour,
            s.CloseHour,
            s.MinBookingMinutes,
            s.MaxBookingHours,
            s.ApprovalMode,
            s.AllowSelfRegistration
        ));
    }

    [HttpGet]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<AdminSettingsDto>> GetAdminSettings()
    {
        var s = await GetOrCreateSettingsAsync();
        return Ok(new AdminSettingsDto(
            s.CompanyName,
            s.SystemSubtitle,
            s.LoginHeadline,
            s.LoginDescription,
            s.PrimaryColor,
            s.AnnouncementBanner,
            s.OpenHour,
            s.CloseHour,
            s.MinBookingMinutes,
            s.MaxBookingHours,
            s.ApprovalMode,
            s.AllowSelfRegistration,
            s.SmtpEnabled,
            s.SmtpHost,
            s.SmtpPort,
            s.SmtpUsername,
            !string.IsNullOrEmpty(s.SmtpPassword),
            s.SmtpFromEmail,
            s.UpdatedAt
        ));
    }

    [HttpPut]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<AdminSettingsDto>> Update([FromBody] UpdateSettingsRequest request)
    {
        if (request.CloseHour <= request.OpenHour)
        {
            return BadRequest(new { message = "Giờ đóng cửa phải lớn hơn giờ mở cửa." });
        }

        if (!AllowedApprovalModes.Contains(request.ApprovalMode))
        {
            return BadRequest(new { message = "Chế độ phê duyệt không hợp lệ." });
        }

        var s = await GetOrCreateSettingsAsync();

        s.CompanyName = request.CompanyName.Trim();
        s.SystemSubtitle = request.SystemSubtitle?.Trim() ?? "Hệ thống Đặt Phòng Họp Công Ty";
        s.LoginHeadline = request.LoginHeadline?.Trim() ?? s.LoginHeadline;
        s.LoginDescription = request.LoginDescription?.Trim() ?? s.LoginDescription;
        s.PrimaryColor = string.IsNullOrWhiteSpace(request.PrimaryColor) ? "#2563eb" : request.PrimaryColor.Trim();
        s.AnnouncementBanner = string.IsNullOrWhiteSpace(request.AnnouncementBanner) ? null : request.AnnouncementBanner.Trim();
        s.OpenHour = request.OpenHour;
        s.CloseHour = request.CloseHour;
        s.MinBookingMinutes = request.MinBookingMinutes;
        s.MaxBookingHours = request.MaxBookingHours;
        s.ApprovalMode = request.ApprovalMode;
        s.AllowSelfRegistration = request.AllowSelfRegistration;

        s.SmtpEnabled = request.SmtpEnabled;
        s.SmtpHost = request.SmtpHost?.Trim();
        s.SmtpPort = request.SmtpPort;
        s.SmtpUsername = request.SmtpUsername?.Trim();
        if (!string.IsNullOrEmpty(request.SmtpPassword))
        {
            s.SmtpPassword = request.SmtpPassword;
        }
        s.SmtpFromEmail = request.SmtpFromEmail?.Trim();
        s.UpdatedAt = DateTime.Now;

        await _db.SaveChangesAsync();
        await _notifications.BroadcastScheduleChangeAsync("SettingsChanged", 0, 0);

        return Ok(new AdminSettingsDto(
            s.CompanyName,
            s.SystemSubtitle,
            s.LoginHeadline,
            s.LoginDescription,
            s.PrimaryColor,
            s.AnnouncementBanner,
            s.OpenHour,
            s.CloseHour,
            s.MinBookingMinutes,
            s.MaxBookingHours,
            s.ApprovalMode,
            s.AllowSelfRegistration,
            s.SmtpEnabled,
            s.SmtpHost,
            s.SmtpPort,
            s.SmtpUsername,
            !string.IsNullOrEmpty(s.SmtpPassword),
            s.SmtpFromEmail,
            s.UpdatedAt
        ));
    }
}

