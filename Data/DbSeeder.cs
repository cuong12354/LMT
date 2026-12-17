using MeetingRoomBooking.Models;
using Microsoft.EntityFrameworkCore;

namespace MeetingRoomBooking.Data;

public static class DbSeeder
{
    public static async Task SeedAsync(AppDbContext db)
    {
        if (db.Database.IsSqlServer())
        {
            // Ensure incremental schema objects exist on existing LMT SQL Server database
            await db.Database.ExecuteSqlRawAsync(@"
            IF OBJECT_ID('dbo.CK_Users_Role', 'C') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.Users DROP CONSTRAINT CK_Users_Role;
            END
            IF OBJECT_ID('dbo.Users', 'U') IS NOT NULL
            BEGIN
                ALTER TABLE dbo.Users WITH CHECK ADD CONSTRAINT CK_Users_Role
                    CHECK (Role IN (N'Admin', N'Manager', N'Employee', N'Customer'));
            END

            IF COL_LENGTH('dbo.Bookings', 'RequestedServices') IS NULL
            BEGIN
                ALTER TABLE dbo.Bookings ADD RequestedServices NVARCHAR(500) NULL;
            END

            IF COL_LENGTH('dbo.MeetingRooms', 'HourlyRate') IS NULL
            BEGIN
                ALTER TABLE dbo.MeetingRooms ADD HourlyRate DECIMAL(18,0) NOT NULL CONSTRAINT DF_MeetingRooms_HourlyRate DEFAULT 300000;
            END

            IF COL_LENGTH('dbo.Bookings', 'RoomFee') IS NULL
            BEGIN
                ALTER TABLE dbo.Bookings ADD RoomFee DECIMAL(18,0) NOT NULL CONSTRAINT DF_Bookings_RoomFee DEFAULT 0;
            END

            IF COL_LENGTH('dbo.Bookings', 'ServiceFee') IS NULL
            BEGIN
                ALTER TABLE dbo.Bookings ADD ServiceFee DECIMAL(18,0) NOT NULL CONSTRAINT DF_Bookings_ServiceFee DEFAULT 0;
            END

            IF COL_LENGTH('dbo.Bookings', 'TotalAmount') IS NULL
            BEGIN
                ALTER TABLE dbo.Bookings ADD TotalAmount DECIMAL(18,0) NOT NULL CONSTRAINT DF_Bookings_TotalAmount DEFAULT 0;
            END

            IF OBJECT_ID('dbo.MeetingServices', 'U') IS NULL
            BEGIN
                CREATE TABLE dbo.MeetingServices (
                    Id INT IDENTITY(1,1) PRIMARY KEY,
                    Name NVARCHAR(100) NOT NULL,
                    Category NVARCHAR(50) NOT NULL DEFAULT N'Thiết bị',
                    PriceInfo NVARCHAR(100) NULL,
                    Price DECIMAL(18,0) NOT NULL CONSTRAINT DF_MeetingServices_Price DEFAULT 0,
                    Description NVARCHAR(500) NULL,
                    IsActive BIT NOT NULL DEFAULT 1,
                    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
                );
            END

            IF COL_LENGTH('dbo.MeetingServices', 'Price') IS NULL
            BEGIN
                ALTER TABLE dbo.MeetingServices ADD Price DECIMAL(18,0) NOT NULL CONSTRAINT DF_MeetingServices_Price DEFAULT 0;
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

            IF OBJECT_ID('dbo.ChatMessages', 'U') IS NULL
            BEGIN
                CREATE TABLE dbo.ChatMessages (
                    Id INT IDENTITY(1,1) PRIMARY KEY,
                    CustomerId INT NOT NULL,
                    SenderId INT NOT NULL,
                    Content NVARCHAR(1500) NOT NULL,
                    IsReadByStaff BIT NOT NULL DEFAULT 0,
                    IsReadByCustomer BIT NOT NULL DEFAULT 0,
                    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
                    CONSTRAINT FK_ChatMessages_Customer FOREIGN KEY (CustomerId) REFERENCES dbo.Users(Id),
                    CONSTRAINT FK_ChatMessages_Sender FOREIGN KEY (SenderId) REFERENCES dbo.Users(Id)
                );
                CREATE INDEX IX_ChatMessages_CustomerId_CreatedAt ON dbo.ChatMessages (CustomerId, CreatedAt);
            END
        ");
        }
        else if (db.Database.IsSqlite())
        {
            await db.Database.ExecuteSqlRawAsync(@"
                CREATE TABLE IF NOT EXISTS ""ChatMessages"" (
                    ""Id"" INTEGER NOT NULL CONSTRAINT ""PK_ChatMessages"" PRIMARY KEY AUTOINCREMENT,
                    ""CustomerId"" INTEGER NOT NULL,
                    ""SenderId"" INTEGER NOT NULL,
                    ""Content"" TEXT NOT NULL,
                    ""IsReadByStaff"" INTEGER NOT NULL DEFAULT 0,
                    ""IsReadByCustomer"" INTEGER NOT NULL DEFAULT 0,
                    ""CreatedAt"" TEXT NOT NULL,
                    CONSTRAINT ""FK_ChatMessages_Users_CustomerId"" FOREIGN KEY (""CustomerId"") REFERENCES ""Users"" (""Id"") ON DELETE RESTRICT,
                    CONSTRAINT ""FK_ChatMessages_Users_SenderId"" FOREIGN KEY (""SenderId"") REFERENCES ""Users"" (""Id"") ON DELETE RESTRICT
                );
                CREATE INDEX IF NOT EXISTS ""IX_ChatMessages_CustomerId_CreatedAt"" ON ""ChatMessages"" (""CustomerId"", ""CreatedAt"");
            ");
        }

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

        // Populate realistic hourly rates on existing rooms if still at default uniform value
        var roomsToPrice = await db.MeetingRooms.ToListAsync();
        var priceUpdated = false;
        foreach (var r in roomsToPrice)
        {
            if (r.HourlyRate <= 0 || r.HourlyRate == 300000)
            {
                var rate = r.Code switch
                {
                    "PH-101" => 250000m,
                    "PH-102" => 200000m,
                    "PH-201" => 450000m,
                    "PH-202" => 350000m,
                    "PH-301" => 1200000m,
                    "PH-302" => 650000m,
                    _ => r.Capacity >= 30 ? 1000000m : (r.Capacity >= 15 ? 450000m : 250000m)
                };
                if (r.HourlyRate != rate)
                {
                    r.HourlyRate = rate;
                    priceUpdated = true;
                }
            }
        }
        if (priceUpdated) await db.SaveChangesAsync();

        // Populate default service prices on existing services
        var svcs = await db.MeetingServices.ToListAsync();
        var svcUpdated = false;
        foreach (var s in svcs)
        {
            if (s.Price == 0 && s.Name.Contains("Teabreak", StringComparison.OrdinalIgnoreCase))
            {
                s.Price = 50000m;
                svcUpdated = true;
            }
            else if (s.Price == 0 && s.Name.Contains("Ghi hình", StringComparison.OrdinalIgnoreCase))
            {
                s.Price = 200000m;
                svcUpdated = true;
            }
        }
        if (svcUpdated) await db.SaveChangesAsync();

        // Backfill RoomFee / TotalAmount for existing bookings that were created before pricing fields existed
        var bookingsToBackfill = await db.Bookings
            .Include(b => b.Room)
            .Where(b => b.TotalAmount == 0 && b.Room != null)
            .ToListAsync();
        if (bookingsToBackfill.Count > 0)
        {
            foreach (var b in bookingsToBackfill)
            {
                var hours = Math.Max(0.25m, (decimal)(b.EndTime - b.StartTime).TotalHours);
                b.RoomFee = Math.Round(hours * b.Room!.HourlyRate, 0);
                b.TotalAmount = b.RoomFee + b.ServiceFee;
            }
            await db.SaveChangesAsync();
        }
    }
}

