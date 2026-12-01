# Hệ thống Đặt Phòng Họp Công Ty (Meeting Room Booking System)

Ứng dụng Web kiến trúc **Client-Server** sử dụng **ASP.NET Core 10 (REST API + SignalR)** và **SQL Server (Database: `LMT`)**, hỗ trợ quản lý phòng họp, tìm phòng trống, đặt/sửa/hủy lịch, kiểm tra xung đột thời gian, phân quyền người dùng và gửi thông báo kết quả theo thời gian thực.

## 1. Kiến trúc & Công nghệ

- **Server**: ASP.NET Core 10 Web API, Entity Framework Core (SQL Server), JWT Bearer Authentication, BCrypt password hashing, SignalR Real-time Notification Hub (`/hubs/notifications`), hỗ trợ SMTP Email tùy chọn.
- **Database**: Microsoft SQL Server (`DESKTOP-G3NOHTN\SQLEXPRESS01`, database `LMT`) được đồng bộ tự động bằng **EF Core Code-First** gồm 4 bảng: `Users`, `MeetingRooms`, `Bookings`, `Notifications`.
- **Client**: Web SPA Responsive (`wwwroot/index.html`, `wwwroot/css/app.css`, `wwwroot/js/app.js`) giao tiếp với Server qua REST API + SignalR.

## 2. Tính năng chính

1. **Quản lý phòng họp**: Xem danh sách phòng (mã phòng, vị trí, sức chứa, thiết bị, trạng thái). Admin có quyền thêm/sửa/xóa/chuyển bảo trì (tự động gửi cảnh báo nếu phòng bảo trì ảnh hưởng lịch họp sắp tới).
2. **Tìm phòng trống**: Lọc theo ngày, khung giờ bắt đầu–kết thúc, sức chứa tối thiểu, thiết bị yêu cầu; hiển thị rõ phòng trống (đặt ngay 1 click) và phòng bận kèm lịch đang chiếm dụng.
3. **Đặt, Sửa, Hủy & Phê duyệt lịch họp**:
   - Xem dạng **Timeline trực quan theo ngày** (07:00–20:00) hoặc **Danh sách lịch họp** có tìm kiếm/bộ lọc.
   - Chỉ tài khoản **Admin** đặt phòng mới tự động xác nhận (`Confirmed`); tài khoản **Manager** và **Employee** đặt hoặc sửa lịch sẽ ở trạng thái `Pending` (Chờ duyệt) và gửi thông báo để cấp có thẩm quyền phê duyệt.
4. **Kiểm tra xung đột thời gian (Conflict Detection)**:
   - Kiểm tra trực tiếp trên form đặt/sửa (`GET /api/bookings/check-conflict`) và gợi ý các **phòng trống thay thế** cùng khung giờ.
   - Chặn đặt trùng tuyệt đối trên Server trong transaction `Serializable` (trả về HTTP `409 Conflict`).
5. **Phân quyền người dùng (RBAC)**:
   - `Admin`: Toàn quyền quản lý phòng họp, quản lý tài khoản & phân quyền, quản lý/duyệt/sửa/hủy mọi lịch họp.
   - `Manager`: Xem, đặt, phê duyệt, sửa, hủy lịch họp toàn công ty.
   - `Employee`: Tìm phòng trống, đặt phòng, sửa/hủy lịch họp của chính mình, nhận thông báo.
6. **Gửi thông báo kết quả**:
   - Lưu lịch sử vào bảng `Notifications` trong DB `LMT`, đẩy thông báo real-time qua SignalR (badge chuông + Toast popup) và hỗ trợ gửi Email qua SMTP (bật tại `appsettings.json`).

## 3. Hướng dẫn chạy

```powershell
cd c:\DoAnLMT
dotnet run --urls http://localhost:5080
```

Mở trình duyệt tại: **http://localhost:5080**

## 4. Tài khoản quản trị trong DB `LMT`

| Vai trò | Họ và tên | Tên đăng nhập | Mật khẩu |
|---|---|---|---|
| Admin (Quản trị viên) | Nguyễn Vĩnh Cường | `admin` | `Admin@123` |

