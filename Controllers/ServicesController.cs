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
public class ServicesController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly NotificationService _notifications;

    public ServicesController(AppDbContext db, NotificationService notifications)
    {
        _db = db;
        _notifications = notifications;
    }

    private static MeetingServiceDto ToDto(MeetingService s) => new(
        s.Id, s.Name, s.Category, s.PriceInfo, s.Price, s.Description, s.IsActive, s.CreatedAt
    );

    [HttpGet]
    public async Task<ActionResult<List<MeetingServiceDto>>> GetAll([FromQuery] bool activeOnly = false, [FromQuery] string? category = null)
    {
        var query = _db.MeetingServices.AsNoTracking().AsQueryable();

        if (activeOnly)
        {
            query = query.Where(s => s.IsActive);
        }

        if (!string.IsNullOrWhiteSpace(category) && category != "All")
        {
            query = query.Where(s => s.Category == category);
        }

        var list = await query.OrderByDescending(s => s.IsActive).ThenBy(s => s.Category).ThenBy(s => s.Name).ToListAsync();
        return Ok(list.Select(ToDto).ToList());
    }

    [HttpPost]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<MeetingServiceDto>> Create([FromBody] MeetingServiceRequest request)
    {
        var entity = new MeetingService
        {
            Name = request.Name.Trim(),
            Category = request.Category.Trim(),
            PriceInfo = string.IsNullOrWhiteSpace(request.PriceInfo)
                ? (request.Price > 0 ? $"{request.Price:N0}đ" : "Miễn phí")
                : request.PriceInfo.Trim(),
            Price = request.Price,
            Description = request.Description?.Trim(),
            IsActive = request.IsActive,
            CreatedAt = DateTime.Now
        };

        _db.MeetingServices.Add(entity);
        await _db.SaveChangesAsync();
        await _notifications.BroadcastScheduleChangeAsync("ServiceChanged", 0, 0);

        return Ok(ToDto(entity));
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<MeetingServiceDto>> Update(int id, [FromBody] MeetingServiceRequest request)
    {
        var entity = await _db.MeetingServices.FirstOrDefaultAsync(s => s.Id == id);
        if (entity is null) return NotFound(new { message = "Không tìm thấy dịch vụ." });

        entity.Name = request.Name.Trim();
        entity.Category = request.Category.Trim();
        entity.PriceInfo = string.IsNullOrWhiteSpace(request.PriceInfo)
            ? (request.Price > 0 ? $"{request.Price:N0}đ" : "Miễn phí")
            : request.PriceInfo.Trim();
        entity.Price = request.Price;
        entity.Description = request.Description?.Trim();
        entity.IsActive = request.IsActive;

        await _db.SaveChangesAsync();
        await _notifications.BroadcastScheduleChangeAsync("ServiceChanged", 0, 0);

        return Ok(ToDto(entity));
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Delete(int id)
    {
        var entity = await _db.MeetingServices.FirstOrDefaultAsync(s => s.Id == id);
        if (entity is null) return NotFound(new { message = "Không tìm thấy dịch vụ." });

        _db.MeetingServices.Remove(entity);
        await _db.SaveChangesAsync();
        await _notifications.BroadcastScheduleChangeAsync("ServiceChanged", 0, 0);

        return Ok(new { message = $"Đã xóa dịch vụ \"{entity.Name}\"." });
    }
}

