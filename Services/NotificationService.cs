using System.Net;
using System.Net.Mail;
using MeetingRoomBooking.Data;
using MeetingRoomBooking.Hubs;
using MeetingRoomBooking.Models;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace MeetingRoomBooking.Services;

public class NotificationService
{
    private readonly AppDbContext _db;
    private readonly IHubContext<NotificationHub> _hub;
    private readonly IConfiguration _config;
    private readonly ILogger<NotificationService> _logger;

    public NotificationService(
        AppDbContext db,
        IHubContext<NotificationHub> hub,
        IConfiguration config,
        ILogger<NotificationService> logger)
    {
        _db = db;
        _hub = hub;
        _config = config;
        _logger = logger;
    }

    public async Task<NotificationDto> SendToUserAsync(
        int userId,
        string title,
        string message,
        string type = "Info",
        int? bookingId = null,
        bool tryEmail = true)
    {
        var channel = "InApp+Realtime";

        if (tryEmail)
        {
            var settings = await _db.SystemSettings.AsNoTracking().FirstOrDefaultAsync();
            var smtpEnabled = settings?.SmtpEnabled ?? _config.GetValue<bool>("Smtp:Enabled");
            if (smtpEnabled)
            {
                var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId);
                if (user is not null && !string.IsNullOrWhiteSpace(user.Email))
                {
                    var sent = await TrySendEmailAsync(user.Email, title, message, settings);
                    if (sent) channel = "InApp+Realtime+Email";
                }
            }
        }

        var entity = new Notification
        {
            UserId = userId,
            BookingId = bookingId,
            Title = title,
            Message = message,
            Type = type,
            Channel = channel,
            IsRead = false,
            CreatedAt = DateTime.Now
        };

        _db.Notifications.Add(entity);
        await _db.SaveChangesAsync();

        var dto = new NotificationDto(
            entity.Id,
            entity.UserId,
            entity.BookingId,
            entity.Title,
            entity.Message,
            entity.Type,
            entity.Channel,
            entity.IsRead,
            entity.CreatedAt
        );

        await _hub.Clients.Group($"user-{userId}").SendAsync("ReceiveNotification", dto);
        return dto;
    }

    public async Task BroadcastScheduleChangeAsync(string action, int bookingId, int roomId)
    {
        await _hub.Clients.Group("schedule-updates").SendAsync("ScheduleChanged", new
        {
            action,
            bookingId,
            roomId,
            timestamp = DateTime.Now
        });
    }

    private async Task<bool> TrySendEmailAsync(string toEmail, string subject, string body, SystemSetting? settings)
    {
        try
        {
            var host = !string.IsNullOrWhiteSpace(settings?.SmtpHost) ? settings.SmtpHost : _config["Smtp:Host"];
            var port = settings is not null && settings.SmtpPort > 0 ? settings.SmtpPort : _config.GetValue<int>("Smtp:Port", 587);
            var username = !string.IsNullOrWhiteSpace(settings?.SmtpUsername) ? settings.SmtpUsername : _config["Smtp:Username"];
            var password = !string.IsNullOrWhiteSpace(settings?.SmtpPassword) ? settings.SmtpPassword : _config["Smtp:Password"];
            var fromEmail = !string.IsNullOrWhiteSpace(settings?.SmtpFromEmail) ? settings.SmtpFromEmail : (_config["Smtp:FromEmail"] ?? "no-reply@company.local");
            var fromName = !string.IsNullOrWhiteSpace(settings?.CompanyName) ? settings.CompanyName : (_config["Smtp:FromName"] ?? "Meeting Room Booking System");

            if (string.IsNullOrWhiteSpace(host)) return false;

            using var client = new SmtpClient(host, port)
            {
                EnableSsl = true,
                Credentials = new NetworkCredential(username, password)
            };

            using var mail = new MailMessage
            {
                From = new MailAddress(fromEmail, fromName),
                Subject = $"[{fromName}] {subject}",
                Body = body,
                IsBodyHtml = false
            };
            mail.To.Add(toEmail);

            await client.SendMailAsync(mail);
            return true;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Không thể gửi email thông báo tới {Email}", toEmail);
            return false;
        }
    }
}

