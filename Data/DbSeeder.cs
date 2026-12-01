using MeetingRoomBooking.Models;
using Microsoft.EntityFrameworkCore;

namespace MeetingRoomBooking.Data;

public static class DbSeeder
{
    public static async Task SeedAsync(AppDbContext db)
    {
        // Ensure incremental schema objects exist on existing LMT database
        await db.Database.ExecuteSqlRawAsync(@"
            IF COL_LENGTH('dbo.Bookings', 'RequestedServices') IS NULL
            BEGIN
                ALTER TABLE dbo.Bookings ADD RequestedServices NVARCHAR(500) NULL;
            END

            IF OBJECT_ID('dbo.MeetingServices', 'U') IS NULL
            BEGIN
                CREATE TABLE dbo.MeetingServices (
                    Id INT IDENTITY(1,1) PRIMARY KEY,
                    Name NVARCHAR(100) NOT NULL,
                    Category NVARCHAR(50) NOT NULL DEFAULT N'Thiết bị',
                    PriceInfo NVARCHAR(100) NULL,
                    Description NVARCHAR(500) NULL,
                    IsActive BIT NOT NULL DEFAULT 1,
                    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
                );
            END

            IF OBJECT_ID('dbo.SystemSettings', 'U') IS NULL
            BEGIN
                CREATE TABLE dbo.SystemSettings (
                    Id INT IDENTITY(1,1) PRIMARY KEY,
                    CompanyName NVARCHAR(120) NOT NULL DEFAULT N'LMT Meeting',
                    SystemSubtitle NVARCHAR(200) NOT NULL DEFAULT N'Hệ thống Đặt Phòng Họp Công Ty',
                    LoginHeadline NVARCHAR(250) NOT NULL DEFAULT N'Quản lý phòng họp & lịch họp thông minh cho doanh nghiệp',
                    LoginDescription NVARCHAR(500) NOT NULL DEFAULT N'Hệ thống Client-Server đồng bộ dữ liệu SQL Server (DB: LMT), tự động kiểm tra xung đột thời gian, phân quyền chặt chẽ và gửi thông báo kết quả tức thời.',
                    PrimaryColor NVARCHAR(20) NOT NULL DEFAULT N'#2563eb',
                    AnnouncementBanner NVARCHAR(500) NULL,
                    OpenHour INT NOT NULL DEFAULT 7,
                    CloseHour INT NOT NULL DEFAULT 20,
                    MinBookingMinutes INT NOT NULL DEFAULT 15,
                    MaxBookingHours INT NOT NULL DEFAULT 12,
                    ApprovalMode NVARCHAR(30) NOT NULL DEFAULT N'AdminOnly',
                    AllowSelfRegistration BIT NOT NULL DEFAULT 1,
                    SmtpEnabled BIT NOT NULL DEFAULT 0,
                    SmtpHost NVARCHAR(150) NULL,
                    SmtpPort INT NOT NULL DEFAULT 587,
                    SmtpUsername NVARCHAR(150) NULL,
                    SmtpPassword NVARCHAR(200) NULL,
                    SmtpFromEmail NVARCHAR(150) NULL,
                    UpdatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
                );
            END
        ");

        if (!await db.SystemSettings.AnyAsync())
        {
            db.SystemSettings.Add(new SystemSetting
            {
                CompanyName = "LMT Meeting",
                SystemSubtitle = "Hệ thống Đặt Phòng Họp Công Ty",
                LoginHeadline = "Quản lý phòng họp & lịch họp thông minh cho doanh nghiệp",
                LoginDescription = "Hệ thống Client-Server đồng bộ dữ liệu SQL Server (DB: LMT), tự động kiểm tra xung đột thời gian, phân quyền chặt chẽ và gửi thông báo kết quả tức thời.",
                PrimaryColor = "#2563eb",
                AnnouncementBanner = "",
                OpenHour = 7,
                CloseHour = 20,
                MinBookingMinutes = 15,
                MaxBookingHours = 12,
                ApprovalMode = "AdminOnly",
                AllowSelfRegistration = true,
                SmtpEnabled = false,
                SmtpHost = "smtp.gmail.com",
                SmtpPort = 587,
                SmtpFromEmail = "no-reply@company.local",
                UpdatedAt = DateTime.Now
            });
            await db.SaveChangesAsync();
        }

        if (!await db.MeetingServices.AnyAsync())
        {
            db.MeetingServices.AddRange(new List<MeetingService>
            {
                new() { Name = "Trà, Cà phê & Nước suối", Category = "Ăn uống", PriceInfo = "Miễn phí nội bộ", Description = "Chuẩn bị sẵn trà, cà phê và nước đóng chai theo số lượng người tham dự.", IsActive = true },
                new() { Name = "Teabreak (Bánh ngọt & Trái cây)", Category = "Ăn uống", PriceInfo = "50.000đ / người", Description = "Dành cho các buổi họp đối tác, hội thảo hoặc họp kéo dài trên 2 giờ.", IsActive = true },
                new() { Name = "Hỗ trợ kỹ thuật IT trực tiếp", Category = "Hỗ trợ", PriceInfo = "Miễn phí", Description = "Nhân viên IT hỗ trợ kết nối máy chiếu, âm thanh và họp trực tuyến trước giờ họp 15 phút.", IsActive = true },
                new() { Name = "Thiết bị Hội nghị truyền hình (Zoom/Teams)", Category = "Thiết bị", PriceInfo = "Miễn phí", Description = "Camera góc rộng 4K, micro đa hướng và tài khoản phòng họp trực tuyến.", IsActive = true },
                new() { Name = "Ghi hình & Thu âm cuộc họp", Category = "Hỗ trợ", PriceInfo = "Theo yêu cầu", Description = "Lưu lại video và biên bản âm thanh cuộc họp quan trọng.", IsActive = true },
                new() { Name = "Bảng lật (Flipchart) & Bộ bút màu", Category = "Thiết bị", PriceInfo = "Miễn phí", Description = "Phục vụ các buổi brainstorm, đào tạo nhóm và lập kế hoạch.", IsActive = true }
            });
            await db.SaveChangesAsync();
        }

        if (!await db.Users.AnyAsync())
        {
            var adminUser = new User
            {
                Username = "admin",
                FullName = "Nguyễn Vĩnh Cường",
                Email = "admin@company.vn",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("Admin@123"),
                Department = "Ban Quản Trị Hệ Thống",
                Role = "Admin",
                IsActive = true
            };

            db.Users.Add(adminUser);
            await db.SaveChangesAsync();
        }

        if (!await db.MeetingRooms.AnyAsync())
        {
            var rooms = new List<MeetingRoom>
            {
                new()
                {
                    Code = "PH-101",
                    Name = "Phòng Họp Sao Mai",
                    Location = "Tầng 1 - Khu A",
                    Capacity = 8,
                    Equipment = "TV 65 inch, Bảng trắng, Wifi tốc độ cao, Micro hội thảo",
                    Description = "Phòng họp nhóm nhỏ, thích hợp họp Daily/Sprint và trao đổi nhanh.",
                    Status = "Available",
                    ColorHex = "#2563eb"
                },
                new()
                {
                    Code = "PH-201",
                    Name = "Phòng Họp Bình Minh",
                    Location = "Tầng 2 - Khu A",
                    Capacity = 16,
                    Equipment = "Máy chiếu 4K, Hội nghị truyền hình, Bảng kính, Âm thanh nổi",
                    Description = "Phòng họp tiêu chuẩn cho các buổi họp phòng ban và họp trực tuyến với khách hàng.",
                    Status = "Available",
                    ColorHex = "#0d9488"
                },
                new()
                {
                    Code = "PH-202",
                    Name = "Phòng Sáng Tạo (Creative)",
                    Location = "Tầng 2 - Khu B",
                    Capacity = 10,
                    Equipment = "Smart TV 75 inch, Bảng trắng lớn, Bút vẽ sơ đồ, Máy pha cà phê",
                    Description = "Không gian mở hỗ trợ brainstorming, thiết kế sản phẩm và workshop.",
                    Status = "Available",
                    ColorHex = "#7c3aed"
                },
                new()
                {
                    Code = "PH-301",
                    Name = "Hội Trường Đại Dương",
                    Location = "Tầng 3 - Trung tâm",
                    Capacity = 45,
                    Equipment = "Máy chiếu Laser, Hệ thống âm thanh hội trường, 2 Micro không dây, Camera Zoom Room",
                    Description = "Phòng hội nghị lớn phục vụ họp toàn công ty, đào tạo và tiếp đối tác cấp cao.",
                    Status = "Available",
                    ColorHex = "#d97706"
                },
                new()
                {
                    Code = "PH-302",
                    Name = "Phòng VIP Lãnh Đạo",
                    Location = "Tầng 3 - Khu C",
                    Capacity = 12,
                    Equipment = "Màn hình LED, Hội nghị truyền hình Polycom, Cách âm cao cấp",
                    Description = "Phòng họp cấp lãnh đạo và ký kết hợp đồng với đối tác.",
                    Status = "Available",
                    ColorHex = "#dc2626"
                },
                new()
                {
                    Code = "PH-102",
                    Name = "Phòng Họp Hoa Sen",
                    Location = "Tầng 1 - Khu B",
                    Capacity = 6,
                    Equipment = "Màn hình 55 inch, Bảng trắng",
                    Description = "Đang bảo trì hệ thống điều hòa và nâng cấp thiết bị trình chiếu.",
                    Status = "Maintenance",
                    ColorHex = "#64748b"
                }
            };

            db.MeetingRooms.AddRange(rooms);
            await db.SaveChangesAsync();
        }

        if (!await db.Bookings.AnyAsync())
        {
            var admin = await db.Users.FirstAsync(u => u.Username == "admin");
            var rooms = await db.MeetingRooms.OrderBy(r => r.Id).ToListAsync();
            var tomorrow = DateTime.Today.AddDays(1);

            var bookings = new List<Booking>
            {
                new()
                {
                    RoomId = rooms[3].Id,
                    UserId = admin.Id,
                    Title = "Họp tổng kết công ty & Định hướng quý mới",
                    Description = "Báo cáo doanh thu, KPI và khen thưởng nhân viên xuất sắc.",
                    AttendeesCount = 35,
                    Participants = "Toàn thể nhân viên công ty",
                    StartTime = tomorrow.AddHours(9),
                    EndTime = tomorrow.AddHours(11).AddMinutes(30),
                    Status = "Confirmed"
                }
            };

            db.Bookings.AddRange(bookings);
            await db.SaveChangesAsync();

            if (!await db.Notifications.AnyAsync())
            {
                db.Notifications.Add(new Notification
                {
                    UserId = admin.Id,
                    Title = "Chào mừng đến với Hệ thống Đặt Phòng Họp LMT",
                    Message = "Cơ sở dữ liệu LMT đã được khởi tạo thành công.",
                    Type = "System",
                    Channel = "InApp+Realtime",
                    IsRead = false
                });
                await db.SaveChangesAsync();
            }
        }
    }
}

