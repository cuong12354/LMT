using MeetingRoomBooking.Data;
using MeetingRoomBooking.Models;
using Microsoft.EntityFrameworkCore;

namespace MeetingRoomBooking.Services;

public class BookingConflictService
{
    private readonly AppDbContext _db;

    public BookingConflictService(AppDbContext db)
    {
        _db = db;
    }

    public static BookingDto ToDto(Booking b) => new(
        b.Id,
        b.RoomId,
        b.Room?.Code ?? "",
        b.Room?.Name ?? "",
        b.Room?.Location ?? "",
        b.Room?.Capacity ?? 0,
        b.Room?.ColorHex ?? "#2563eb",
        b.UserId,
        b.User?.FullName ?? "",
        b.User?.Department ?? "",
        b.User?.Role ?? "Employee",
        b.Title,
        b.Description,
        b.AttendeesCount,
        b.Participants,
        b.RequestedServices,
        b.RoomFee,
        b.ServiceFee,
        b.TotalAmount,
        b.StartTime,
        b.EndTime,
        b.Status,
        b.CancelReason,
        b.CreatedAt,
        b.UpdatedAt
    );

    public static RoomDto ToRoomDto(MeetingRoom r) => new(
        r.Id,
        r.Code,
        r.Name,
        r.Location,
        r.Capacity,
        r.HourlyRate,
        r.Equipment,
        r.Description,
        r.Status,
        r.ColorHex,
        r.CreatedAt
    );

    public async Task<ConflictCheckResponse> CheckConflictAsync(
        int roomId,
        DateTime startTime,
        DateTime endTime,
        int? excludeBookingId = null,
        int minCapacity = 1)
    {
        var conflicts = await _db.Bookings
            .AsNoTracking()
            .Include(b => b.Room)
            .Include(b => b.User)
            .Where(b =>
                b.RoomId == roomId &&
                b.Status != "Cancelled" &&
                (excludeBookingId == null || b.Id != excludeBookingId.Value) &&
                b.StartTime < endTime &&
                b.EndTime > startTime)
            .OrderBy(b => b.StartTime)
            .ToListAsync();

        if (conflicts.Count == 0)
        {
            return new ConflictCheckResponse(
                false,
                "Khung giờ hợp lệ, phòng đang trống và sẵn sàng đặt.",
                new List<BookingDto>(),
                new List<RoomDto>()
            );
        }

        // Find alternative available rooms in the exact same time window
        var busyRoomIds = await _db.Bookings
            .AsNoTracking()
            .Where(b =>
                b.Status != "Cancelled" &&
                (excludeBookingId == null || b.Id != excludeBookingId.Value) &&
                b.StartTime < endTime &&
                b.EndTime > startTime)
            .Select(b => b.RoomId)
            .Distinct()
            .ToListAsync();

        var alternatives = await _db.MeetingRooms
            .AsNoTracking()
            .Where(r =>
                r.Status == "Available" &&
                r.Id != roomId &&
                r.Capacity >= minCapacity &&
                !busyRoomIds.Contains(r.Id))
            .OrderBy(r => r.Capacity)
            .ToListAsync();

        var first = conflicts[0];
        var msg = $"Xung đột thời gian! Phòng đã được đặt bởi {first.User?.FullName} " +
                  $"(\"{first.Title}\", {first.StartTime:HH:mm} - {first.EndTime:HH:mm dd/MM/yyyy}).";

        return new ConflictCheckResponse(
            true,
            msg,
            conflicts.Select(ToDto).ToList(),
            alternatives.Select(ToRoomDto).ToList()
        );
    }
}

