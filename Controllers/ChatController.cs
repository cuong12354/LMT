using System.Security.Claims;
using MeetingRoomBooking.Data;
using MeetingRoomBooking.Hubs;
using MeetingRoomBooking.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace MeetingRoomBooking.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class ChatController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly IHubContext<NotificationHub> _hub;

    public ChatController(AppDbContext db, IHubContext<NotificationHub> hub)
    {
        _db = db;
        _hub = hub;
    }

    private int CurrentUserId => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private string CurrentUserRole => User.FindFirstValue(ClaimTypes.Role) ?? "Employee";
    private bool IsCustomer => CurrentUserRole == "Customer";

    private static ChatMessageDto ToDto(ChatMessage m) => new(
        m.Id,
        m.CustomerId,
        m.Customer?.FullName ?? "",
        m.SenderId,
        m.Sender?.FullName ?? "",
        m.Sender?.Role ?? "",
        m.Content,
        m.IsReadByStaff,
        m.IsReadByCustomer,
        m.CreatedAt
    );

    [HttpGet("threads")]
    [Authorize(Roles = "Admin,Manager,Employee")]
    public async Task<ActionResult<List<ChatThreadSummaryDto>>> GetThreads([FromQuery] string? search = null)
    {
        var customersQuery = _db.Users
            .AsNoTracking()
            .Where(u => u.Role == "Customer" && u.IsActive);

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            customersQuery = customersQuery.Where(u =>
                u.FullName.ToLower().Contains(term) ||
                u.Username.ToLower().Contains(term) ||
                u.Email.ToLower().Contains(term) ||
                (u.Department != null && u.Department.ToLower().Contains(term)));
        }

        var customers = await customersQuery
            .OrderBy(u => u.FullName)
            .ToListAsync();

        var customerIds = customers.Select(c => c.Id).ToList();
        var allMessages = await _db.ChatMessages
            .AsNoTracking()
            .Include(m => m.Sender)
            .Where(m => customerIds.Contains(m.CustomerId))
            .OrderByDescending(m => m.CreatedAt)
            .ThenByDescending(m => m.Id)
            .ToListAsync();

        var msgByCustomer = allMessages
            .GroupBy(m => m.CustomerId)
            .ToDictionary(g => g.Key, g => g.ToList());

        var result = customers.Select(c =>
        {
            msgByCustomer.TryGetValue(c.Id, out var list);
            var latest = list?.FirstOrDefault();
            var unread = list?.Count(m => !m.IsReadByStaff) ?? 0;

            return new ChatThreadSummaryDto(
                c.Id,
                c.Username,
                c.FullName,
                c.Email,
                c.Department,
                latest?.Content ?? "Chưa có tin nhắn — bấm để bắt đầu tư vấn",
                latest?.Sender?.Role ?? "",
                latest?.CreatedAt,
                unread
            );
        })
        .OrderByDescending(t => t.UnreadCount > 0)
        .ThenByDescending(t => t.LastMessageAt ?? DateTime.MinValue)
        .ThenBy(t => t.CustomerFullName)
        .ToList();

        return Ok(result);
    }

    [HttpGet("messages")]
    public async Task<ActionResult<List<ChatMessageDto>>> GetMessages([FromQuery] int? customerId)
    {
        var targetCustomerId = IsCustomer ? CurrentUserId : (customerId ?? 0);
        if (targetCustomerId <= 0)
        {
            return BadRequest(new { message = "Vui lòng chọn khách hàng cần xem hội thoại." });
        }

        if (!IsCustomer)
        {
            var exists = await _db.Users.AsNoTracking().AnyAsync(u => u.Id == targetCustomerId && u.Role == "Customer");
            if (!exists)
            {
                return NotFound(new { message = "Không tìm thấy khách hàng." });
            }
        }

        var items = await _db.ChatMessages
            .AsNoTracking()
            .Include(m => m.Customer)
            .Include(m => m.Sender)
            .Where(m => m.CustomerId == targetCustomerId)
            .OrderByDescending(m => m.CreatedAt)
            .ThenByDescending(m => m.Id)
            .Take(200)
            .ToListAsync();

        items.Reverse();
        return Ok(items.Select(ToDto).ToList());
    }

    [HttpPost("messages")]
    public async Task<ActionResult<ChatMessageDto>> SendMessage([FromBody] SendChatMessageRequest request)
    {
        var content = (request.Content ?? string.Empty).Trim();
        if (string.IsNullOrEmpty(content))
        {
            return BadRequest(new { message = "Nội dung tin nhắn không được để trống." });
        }
        if (content.Length > 1500)
        {
            return BadRequest(new { message = "Nội dung tin nhắn tối đa 1500 ký tự." });
        }

        var targetCustomerId = IsCustomer ? CurrentUserId : (request.CustomerId ?? 0);
        if (targetCustomerId <= 0)
        {
            return BadRequest(new { message = "Vui lòng chọn khách hàng để gửi tin nhắn tư vấn." });
        }

        var customer = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == targetCustomerId);
        if (customer is null || customer.Role != "Customer")
        {
            return NotFound(new { message = "Không tìm thấy tài khoản khách hàng hợp lệ." });
        }

        if (!customer.IsActive)
        {
            return BadRequest(new { message = "Tài khoản khách hàng này hiện đang bị khóa." });
        }

        var msg = new ChatMessage
        {
            CustomerId = targetCustomerId,
            SenderId = CurrentUserId,
            Content = content,
            IsReadByStaff = !IsCustomer,
            IsReadByCustomer = IsCustomer,
            CreatedAt = DateTime.Now
        };

        _db.ChatMessages.Add(msg);
        await _db.SaveChangesAsync();

        var created = await _db.ChatMessages
            .AsNoTracking()
            .Include(m => m.Customer)
            .Include(m => m.Sender)
            .FirstAsync(m => m.Id == msg.Id);

        var dto = ToDto(created);

        await _hub.Clients
            .Groups(new[] { $"user-{targetCustomerId}", "role-Employee", "role-Manager", "role-Admin" })
            .SendAsync("ReceiveChatMessage", dto);

        return Ok(dto);
    }

    [HttpPost("read")]
    public async Task<IActionResult> MarkRead([FromQuery] int? customerId)
    {
        var targetCustomerId = IsCustomer ? CurrentUserId : (customerId ?? 0);
        if (targetCustomerId <= 0)
        {
            return BadRequest(new { message = "Thiếu mã khách hàng." });
        }

        var unread = IsCustomer
            ? await _db.ChatMessages.Where(m => m.CustomerId == targetCustomerId && !m.IsReadByCustomer).ToListAsync()
            : await _db.ChatMessages.Where(m => m.CustomerId == targetCustomerId && !m.IsReadByStaff).ToListAsync();

        if (unread.Count > 0)
        {
            foreach (var m in unread)
            {
                if (IsCustomer) m.IsReadByCustomer = true;
                else m.IsReadByStaff = true;
            }
            await _db.SaveChangesAsync();
        }

        await _hub.Clients
            .Groups(new[] { $"user-{targetCustomerId}", "role-Employee", "role-Manager", "role-Admin" })
            .SendAsync("ChatReadUpdated", new { customerId = targetCustomerId, readerRole = CurrentUserRole });

        return Ok(new { updated = unread.Count });
    }

    [HttpGet("unread-count")]
    public async Task<IActionResult> GetUnreadCount()
    {
        var count = IsCustomer
            ? await _db.ChatMessages.CountAsync(m => m.CustomerId == CurrentUserId && !m.IsReadByCustomer)
            : await _db.ChatMessages.CountAsync(m => !m.IsReadByStaff);

        return Ok(new { unreadCount = count });
    }
}
