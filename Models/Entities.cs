using System.ComponentModel.DataAnnotations;

namespace MeetingRoomBooking.Models;

public class User
{
    public int Id { get; set; }

    [Required, MaxLength(50)]
    public string Username { get; set; } = string.Empty;

    [Required, MaxLength(100)]
    public string FullName { get; set; } = string.Empty;

    [Required, MaxLength(150)]
    public string Email { get; set; } = string.Empty;

    [Required, MaxLength(255)]
    public string PasswordHash { get; set; } = string.Empty;

    [MaxLength(100)]
    public string? Department { get; set; }

    [Required, MaxLength(20)]
    public string Role { get; set; } = "Employee"; // Admin, Manager, Employee

    public bool IsActive { get; set; } = true;

    public DateTime CreatedAt { get; set; } = DateTime.Now;

    public ICollection<Booking> Bookings { get; set; } = new List<Booking>();
    public ICollection<Notification> Notifications { get; set; } = new List<Notification>();
}

public class MeetingRoom
{
    public int Id { get; set; }

    [Required, MaxLength(20)]
    public string Code { get; set; } = string.Empty;

    [Required, MaxLength(100)]
    public string Name { get; set; } = string.Empty;

    [Required, MaxLength(100)]
    public string Location { get; set; } = string.Empty;

    [Range(1, 500)]
    public int Capacity { get; set; }

    public decimal HourlyRate { get; set; } = 300000;

    [MaxLength(500)]
    public string? Equipment { get; set; }

    [MaxLength(500)]
    public string? Description { get; set; }

    [Required, MaxLength(20)]
    public string Status { get; set; } = "Available"; // Available, Maintenance

    [MaxLength(15)]
    public string ColorHex { get; set; } = "#2563eb";

    public DateTime CreatedAt { get; set; } = DateTime.Now;

    public ICollection<Booking> Bookings { get; set; } = new List<Booking>();
}

public class Booking
{
    public int Id { get; set; }

    public int RoomId { get; set; }
    public MeetingRoom? Room { get; set; }

    public int UserId { get; set; }
    public User? User { get; set; }

    [Required, MaxLength(200)]
    public string Title { get; set; } = string.Empty;

    [MaxLength(1000)]
    public string? Description { get; set; }

    [Range(1, 500)]
    public int AttendeesCount { get; set; } = 1;

    [MaxLength(500)]
    public string? Participants { get; set; }

    [MaxLength(500)]
    public string? RequestedServices { get; set; }

    public decimal RoomFee { get; set; } = 0;
    public decimal ServiceFee { get; set; } = 0;
    public decimal TotalAmount { get; set; } = 0;

    public DateTime StartTime { get; set; }
    public DateTime EndTime { get; set; }

    [Required, MaxLength(20)]
    public string Status { get; set; } = "Confirmed"; // Confirmed, Pending, Cancelled

    [MaxLength(300)]
    public string? CancelReason { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.Now;
    public DateTime? UpdatedAt { get; set; }
}

public class Notification
{
    public int Id { get; set; }

    public int UserId { get; set; }
    public User? User { get; set; }

    public int? BookingId { get; set; }
    public Booking? Booking { get; set; }

    [Required, MaxLength(200)]
    public string Title { get; set; } = string.Empty;

    [Required, MaxLength(1000)]
    public string Message { get; set; } = string.Empty;

    [Required, MaxLength(30)]
    public string Type { get; set; } = "Info"; // BookingCreated, BookingUpdated, BookingCancelled, BookingApproved, System

    [Required, MaxLength(50)]
    public string Channel { get; set; } = "InApp+Realtime";

    public bool IsRead { get; set; } = false;

    public DateTime CreatedAt { get; set; } = DateTime.Now;
}

public class MeetingService
{
    public int Id { get; set; }

    [Required, MaxLength(100)]
    public string Name { get; set; } = string.Empty;

    [Required, MaxLength(50)]
    public string Category { get; set; } = "Thiết bị"; // Thiết bị, Ăn uống, Hỗ trợ, Khác

    [MaxLength(100)]
    public string? PriceInfo { get; set; } = "Miễn phí";

    public decimal Price { get; set; } = 0;

    [MaxLength(500)]
    public string? Description { get; set; }

    public bool IsActive { get; set; } = true;

    public DateTime CreatedAt { get; set; } = DateTime.Now;
}

public class SystemSetting
{
    public int Id { get; set; }

    [Required, MaxLength(120)]
    public string CompanyName { get; set; } = "LMT Meeting";

    [MaxLength(200)]
    public string SystemSubtitle { get; set; } = "Hệ thống Đặt Phòng Họp Công Ty";

    [MaxLength(250)]
    public string LoginHeadline { get; set; } = "Quản lý phòng họp & lịch họp thông minh cho doanh nghiệp";

    [MaxLength(500)]
    public string LoginDescription { get; set; } = "Hệ thống Client-Server đồng bộ dữ liệu SQL Server (DB: LMT), tự động kiểm tra xung đột thời gian, phân quyền chặt chẽ và gửi thông báo kết quả tức thời.";

    [MaxLength(20)]
    public string PrimaryColor { get; set; } = "#2563eb";

    [MaxLength(500)]
    public string? AnnouncementBanner { get; set; }

    public int OpenHour { get; set; } = 7;
    public int CloseHour { get; set; } = 20;
    public int MinBookingMinutes { get; set; } = 15;
    public int MaxBookingHours { get; set; } = 12;

    [Required, MaxLength(30)]
    public string ApprovalMode { get; set; } = "AdminOnly"; // AdminOnly, AdminAndManager, AutoAll

    public bool AllowSelfRegistration { get; set; } = true;

    // Optional SMTP settings manageable directly from Web UI
    public bool SmtpEnabled { get; set; } = false;

    [MaxLength(150)]
    public string? SmtpHost { get; set; } = "smtp.gmail.com";

    public int SmtpPort { get; set; } = 587;

    [MaxLength(150)]
    public string? SmtpUsername { get; set; }

    [MaxLength(200)]
    public string? SmtpPassword { get; set; }

    [MaxLength(150)]
    public string? SmtpFromEmail { get; set; } = "no-reply@company.local";

    public DateTime UpdatedAt { get; set; } = DateTime.Now;
}

public class ChatMessage
{
    public int Id { get; set; }

    public int CustomerId { get; set; }
    public User? Customer { get; set; }

    public int SenderId { get; set; }
    public User? Sender { get; set; }

    [Required, MaxLength(1500)]
    public string Content { get; set; } = string.Empty;

    public bool IsReadByStaff { get; set; } = false;
    public bool IsReadByCustomer { get; set; } = false;

    public DateTime CreatedAt { get; set; } = DateTime.Now;
}

