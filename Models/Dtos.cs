using System.ComponentModel.DataAnnotations;

namespace MeetingRoomBooking.Models;

// Auth DTOs
public record LoginRequest(
    [Required] string Username,
    [Required] string Password
);

public record RegisterRequest(
    [Required, MinLength(3), MaxLength(50)] string Username,
    [Required, MaxLength(100)] string FullName,
    [Required, EmailAddress, MaxLength(150)] string Email,
    [Required, MinLength(6), MaxLength(100)] string Password,
    [MaxLength(100)] string? Department
);

public record ChangePasswordRequest(
    [Required] string CurrentPassword,
    [Required, MinLength(6)] string NewPassword
);

public record UserDto(
    int Id,
    string Username,
    string FullName,
    string Email,
    string? Department,
    string Role,
    bool IsActive,
    DateTime CreatedAt
);

public record AuthResponse(
    string Token,
    DateTime ExpiresAt,
    UserDto User
);

// Room DTOs
public record RoomRequest(
    [Required, MaxLength(20)] string Code,
    [Required, MaxLength(100)] string Name,
    [Required, MaxLength(100)] string Location,
    [Range(1, 500)] int Capacity,
    [Range(0, 100000000)] decimal HourlyRate,
    [MaxLength(500)] string? Equipment,
    [MaxLength(500)] string? Description,
    [Required] string Status,
    [MaxLength(15)] string? ColorHex
);

public record RoomDto(
    int Id,
    string Code,
    string Name,
    string Location,
    int Capacity,
    decimal HourlyRate,
    string? Equipment,
    string? Description,
    string Status,
    string ColorHex,
    DateTime CreatedAt
);

// Booking DTOs
public record BookingRequest(
    int RoomId,
    [Required, MaxLength(200)] string Title,
    [MaxLength(1000)] string? Description,
    [Range(1, 500)] int AttendeesCount,
    [MaxLength(500)] string? Participants,
    [MaxLength(500)] string? RequestedServices,
    DateTime StartTime,
    DateTime EndTime
);

public record CancelBookingRequest(
    [MaxLength(300)] string? Reason
);

public record BookingDto(
    int Id,
    int RoomId,
    string RoomCode,
    string RoomName,
    string RoomLocation,
    int RoomCapacity,
    string RoomColor,
    int UserId,
    string UserFullName,
    string UserDepartment,
    string UserRole,
    string Title,
    string? Description,
    int AttendeesCount,
    string? Participants,
    string? RequestedServices,
    decimal RoomFee,
    decimal ServiceFee,
    decimal TotalAmount,
    DateTime StartTime,
    DateTime EndTime,
    string Status,
    string? CancelReason,
    DateTime CreatedAt,
    DateTime? UpdatedAt
);

public record ConflictCheckResponse(
    bool HasConflict,
    string Message,
    List<BookingDto> ConflictingBookings,
    List<RoomDto> AlternativeRooms
);

// Admin User Management DTOs
public record AdminCreateUserRequest(
    [Required, MinLength(3), MaxLength(50)] string Username,
    [Required, MaxLength(100)] string FullName,
    [Required, EmailAddress, MaxLength(150)] string Email,
    [Required, MinLength(6)] string Password,
    [MaxLength(100)] string? Department,
    [Required] string Role
);

public record AdminUpdateUserRequest(
    [Required, MaxLength(100)] string FullName,
    [Required, EmailAddress, MaxLength(150)] string Email,
    [MaxLength(100)] string? Department,
    [Required] string Role,
    bool IsActive,
    string? NewPassword
);

// Notification DTO
public record NotificationDto(
    int Id,
    int UserId,
    int? BookingId,
    string Title,
    string Message,
    string Type,
    string Channel,
    bool IsRead,
    DateTime CreatedAt
);

// Meeting Service DTOs
public record MeetingServiceRequest(
    [Required, MaxLength(100)] string Name,
    [Required, MaxLength(50)] string Category,
    [MaxLength(100)] string? PriceInfo,
    [Range(0, 100000000)] decimal Price,
    [MaxLength(500)] string? Description,
    bool IsActive
);

public record MeetingServiceDto(
    int Id,
    string Name,
    string Category,
    string? PriceInfo,
    decimal Price,
    string? Description,
    bool IsActive,
    DateTime CreatedAt
);

// System Settings DTOs
public record PublicSettingsDto(
    string CompanyName,
    string SystemSubtitle,
    string LoginHeadline,
    string LoginDescription,
    string PrimaryColor,
    string? AnnouncementBanner,
    int OpenHour,
    int CloseHour,
    int MinBookingMinutes,
    int MaxBookingHours,
    string ApprovalMode,
    bool AllowSelfRegistration
);

public record AdminSettingsDto(
    string CompanyName,
    string SystemSubtitle,
    string LoginHeadline,
    string LoginDescription,
    string PrimaryColor,
    string? AnnouncementBanner,
    int OpenHour,
    int CloseHour,
    int MinBookingMinutes,
    int MaxBookingHours,
    string ApprovalMode,
    bool AllowSelfRegistration,
    bool SmtpEnabled,
    string? SmtpHost,
    int SmtpPort,
    string? SmtpUsername,
    bool HasSmtpPassword,
    string? SmtpFromEmail,
    DateTime UpdatedAt
);

public record UpdateSettingsRequest(
    [Required, MaxLength(120)] string CompanyName,
    [MaxLength(200)] string SystemSubtitle,
    [MaxLength(250)] string LoginHeadline,
    [MaxLength(500)] string LoginDescription,
    [MaxLength(20)] string PrimaryColor,
    [MaxLength(500)] string? AnnouncementBanner,
    [Range(0, 23)] int OpenHour,
    [Range(1, 24)] int CloseHour,
    [Range(5, 240)] int MinBookingMinutes,
    [Range(1, 24)] int MaxBookingHours,
    [Required] string ApprovalMode,
    bool AllowSelfRegistration,
    bool SmtpEnabled,
    [MaxLength(150)] string? SmtpHost,
    [Range(1, 65535)] int SmtpPort,
    [MaxLength(150)] string? SmtpUsername,
    [MaxLength(200)] string? SmtpPassword,
    [MaxLength(150)] string? SmtpFromEmail
);

// Chat DTOs
public record SendChatMessageRequest(
    int? CustomerId,
    [Required, MaxLength(1500)] string Content
);

public record ChatMessageDto(
    int Id,
    int CustomerId,
    string CustomerFullName,
    int SenderId,
    string SenderFullName,
    string SenderRole,
    string Content,
    bool IsReadByStaff,
    bool IsReadByCustomer,
    DateTime CreatedAt
);

public record ChatThreadSummaryDto(
    int CustomerId,
    string CustomerUsername,
    string CustomerFullName,
    string CustomerEmail,
    string? CustomerDepartment,
    string LastMessage,
    string LastSenderRole,
    DateTime? LastMessageAt,
    int UnreadCount
);

