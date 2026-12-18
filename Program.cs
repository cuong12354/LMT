using System.Security.Claims;
using System.Text;
using MeetingRoomBooking.Data;
using MeetingRoomBooking.Hubs;
using MeetingRoomBooking.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

// Database (SQL Server by default; SQLite when DatabaseProvider=Sqlite in Development)
var dbProvider = builder.Configuration["DatabaseProvider"] ?? "SqlServer";
builder.Services.AddDbContext<AppDbContext>(options =>
{
    if (dbProvider.Equals("Sqlite", StringComparison.OrdinalIgnoreCase))
    {
        options.UseSqlite(builder.Configuration.GetConnectionString("SqliteConnection") ?? "Data Source=LMT.db");
    }
    else
    {
        options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection"));
    }
});

// Application services
builder.Services.AddSingleton<ConnectedClientTracker>();
builder.Services.AddSingleton<RoomBookingLockService>();
builder.Services.AddScoped<JwtService>();
builder.Services.AddScoped<BookingConflictService>();
builder.Services.AddScoped<NotificationService>();

// Controllers & SignalR
builder.Services.AddControllers();
builder.Services.AddSignalR();

// JWT Authentication (supports both Authorization Bearer header and SignalR query string token)
var jwtKey = builder.Configuration["Jwt:Key"] ?? throw new InvalidOperationException("JWT Key missing");
var jwtIssuer = builder.Configuration["Jwt:Issuer"] ?? "MeetingRoomBookingServer";
var jwtAudience = builder.Configuration["Jwt:Audience"] ?? "MeetingRoomBookingClient";

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwtIssuer,
            ValidAudience = jwtAudience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
            ClockSkew = TimeSpan.FromMinutes(1)
        };

        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                var accessToken = context.Request.Query["access_token"];
                var path = context.HttpContext.Request.Path;
                if (!string.IsNullOrEmpty(accessToken) && path.StartsWithSegments("/hubs"))
                {
                    context.Token = accessToken;
                }
                return Task.CompletedTask;
            },
            OnTokenValidated = async context =>
            {
                var idStr = context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
                var tokenRole = context.Principal?.FindFirstValue(ClaimTypes.Role);
                if (!int.TryParse(idStr, out var userId))
                {
                    context.Fail("Token không hợp lệ.");
                    return;
                }

                var db = context.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
                var user = await db.Users
                    .AsNoTracking()
                    .Where(u => u.Id == userId)
                    .Select(u => new { u.IsActive, u.Role })
                    .FirstOrDefaultAsync();

                if (user is null || !user.IsActive)
                {
                    context.Fail("Tài khoản đã bị khóa hoặc không còn tồn tại.");
                    return;
                }

                if (!string.Equals(user.Role, tokenRole, StringComparison.Ordinal))
                {
                    context.Fail("Phân quyền tài khoản đã thay đổi, vui lòng đăng nhập lại.");
                }
            }
        };
    });

builder.Services.AddAuthorization();

var app = builder.Build();

// Ensure tables exist and seed initial sample data into DB LMT
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var logger = scope.ServiceProvider.GetRequiredService<ILogger<Program>>();
    try
    {
        await db.Database.EnsureCreatedAsync();
        await DbSeeder.SeedAsync(db);
        logger.LogInformation("Đã kết nối và đồng bộ thành công cơ sở dữ liệu LMT.");
    }
    catch (Exception ex)
    {
        logger.LogError(ex, "Lỗi khởi tạo cơ sở dữ liệu LMT.");
        throw;
    }
}

app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        ctx.Context.Response.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0";
        ctx.Context.Response.Headers["Pragma"] = "no-cache";
        ctx.Context.Response.Headers["Expires"] = "0";
    }
});

app.UseRouting();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHub<NotificationHub>("/hubs/notifications");
app.MapFallbackToFile("index.html");

app.Lifetime.ApplicationStarted.Register(() =>
{
    var logger = app.Services.GetRequiredService<ILogger<Program>>();
    var lanUrls = ConnectedClientTracker.GetServerLanUrls(5080);
    logger.LogInformation("LMT Meeting Server dang chay (Local): http://localhost:5080");
    if (lanUrls.Count > 0)
    {
        logger.LogInformation("Truy cap tu may vat ly khac trong mang LAN: {Urls}", string.Join(" | ", lanUrls));
    }
    else
    {
        logger.LogWarning("Chua phat hien IP LAN. Kiem tra ket noi Wi-Fi/Ethernet de truy cap tu may khac.");
    }
});

app.Run();

