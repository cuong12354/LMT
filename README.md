# Hệ thống Đặt Phòng Họp Công Ty (LMT Meeting)

Ứng dụng Web kiến trúc **Client–Server** sử dụng **ASP.NET Core 10 (REST API + SignalR)** và **SQL Server (Database: `LMT`)** (hỗ trợ **SQLite** cho môi trường Development), hỗ trợ kết nối đồng thời từ **≥ 2 máy vật lý qua mạng LAN**, quản lý phòng họp, tìm phòng trống, đặt/sửa/hủy/duyệt lịch, chống đặt trùng đồng thời, phân quyền 4 vai trò, Live Chat tư vấn trực tuyến và thông báo kết quả real-time.

---

## 1. Kiến trúc & Công nghệ

- **Server**: ASP.NET Core 10 Web API, Entity Framework Core 10, JWT Bearer Authentication (kiểm tra `IsActive` và `Role` tức thì trên mỗi request), BCrypt password hashing, SignalR Real-time Hub (`/hubs/notifications`, đóng gói sẵn bản offline `/lib/signalr.min.js`), tùy chọn gửi Email SMTP.
- **Database (7 bảng)**:
  - Mặc định Production: Microsoft SQL Server (`DESKTOP-G3NOHTN\SQLEXPRESS01`, database `LMT`).
  - Development (`appsettings.Development.json`): SQLite cục bộ (`LMT.db`) chạy ngay không cần cài SQL Server.
  - Gồm 7 bảng: `Users`, `MeetingRooms`, `Bookings`, `Notifications`, `MeetingServices`, `SystemSettings`, `ChatMessages`.
- **Client**: Web SPA Responsive (`wwwroot/index.html`, `wwwroot/css/app.css`, `wwwroot/js/app.js`) với 3 không gian riêng biệt (**Internal App** cho Admin/Manager, **Employee Workspace** cho Nhân viên, **Customer Portal** cho Khách hàng), hỗ trợ Light/Dark mode.

---

## 2. Tính năng chính

1. **Giám sát đa máy LAN trực tuyến**: Tự phát hiện địa chỉ IPv4 LAN của Server (`0.0.0.0:5080`), theo dõi IP, thiết bị/trình duyệt và tài khoản của từng máy vật lý đang kết nối qua SignalR (`ConnectedClientTracker`).
2. **Quản lý phòng họp & Dịch vụ đi kèm**:
   - CRUD phòng họp (mã, vị trí, sức chứa, giá thuê/giờ, thiết bị, trạng thái `Available`/`Maintenance`). Chuyển bảo trì tự động cảnh báo các lịch sắp tới bị ảnh hưởng.
   - CRUD dịch vụ đi kèm (`MeetingServices`: Teabreak, thiết bị, hỗ trợ IT...) và tự động tính tổng chi phí `RoomFee + ServiceFee`.
3. **Tìm phòng trống & Timeline trực quan**:
   - Lọc theo ngày, khung giờ, sức chứa tối thiểu, thiết bị yêu cầu; hiển thị phòng trống (đặt 1 click) và phòng bận (ẩn danh lịch nội bộ đối với Khách hàng).
   - Xem **Timeline theo ngày** hoặc **Danh sách lịch họp** có tìm kiếm & bộ lọc.
4. **Chống đặt trùng & Đồng thời (Conflict & Deadlock Guard)**:
   - Kiểm tra trực tiếp trên form (`GET /api/bookings/check-conflict`) và gợi ý các **phòng trống thay thế** cùng khung giờ.
   - Kết hợp `RoomBookingLockService` (khóa tuần tự theo `RoomId`) và Transaction `IsolationLevel.Serializable` trên DB để chặn đặt trùng tuyệt đối (trả HTTP `409 Conflict`, không bị SQL deadlock).
5. **Phân quyền người dùng (RBAC 4 vai trò)**:
   - `Admin`: Toàn quyền phòng họp, dịch vụ, tài khoản, xóa lịch, xem **Biểu đồ doanh thu 6 tháng & theo phòng**, và **Cài đặt trang web No-Code**.
   - `Manager`: Quản lý/duyệt/sửa/hủy lịch họp toàn công ty; tạo/sửa/khóa/xóa tài khoản `Employee` & `Customer`.
   - `Employee`: Có *Không gian nhân viên* riêng, tìm phòng trống, đặt/sửa/hủy lịch cá nhân, tư vấn trực tuyến cho Khách hàng.
   - `Customer`: Tự đăng ký tài khoản, dùng *Customer Portal* riêng để tìm/đặt phòng, nhắn tin tư vấn trực tiếp với nhân viên, và được ẩn thông tin lịch nội bộ của người khác.
6. **Live Chat Tư vấn trực tiếp (Customer ↔ Staff)**:
   - Khách hàng mở *Tư vấn trực tiếp* (navbar hoặc nút nổi góc phải) để nhắn tin real-time với Nhân viên/Quản lý/Admin; hỗ trợ câu hỏi nhanh, mẫu trả lời nhanh và đếm tin chưa đọc.
7. **Thông báo kết quả đa kênh**: Lưu bảng `Notifications`, đẩy real-time qua SignalR (Toast + Badge chuông) và tùy chọn gửi Email qua SMTP.

---

## 3. Hướng dẫn cài đặt & Cách chạy chi tiết

### Yêu cầu môi trường
- **.NET 10 SDK** (kiểm tra bằng lệnh `dotnet --list-sdks`; nếu chưa có, tải tại <https://dotnet.microsoft.com/download/dotnet/10.0>).
- **Git** và trình duyệt Web hiện đại (Chrome, Edge, Safari...).
- *(Tùy chọn)* **Microsoft SQL Server** nếu chạy chế độ Production/SQL Server; ở chế độ mặc định **Development**, hệ thống tự dùng **SQLite (`LMT.db`)** nên có thể chạy ngay mà không cần cài SQL Server.

### Bước 1 — Tải mã nguồn về máy
```powershell
git clone https://github.com/cuong12354/LMT.git
cd LMT
```

### Bước 2 — Chạy nhanh trên 1 máy (Development với SQLite)
Mở PowerShell tại thư mục dự án và chạy:
```powershell
dotnet run
```
Hệ thống sẽ tự động tạo file `LMT.db`, khởi tạo đủ 7 bảng và seed dữ liệu mẫu (tài khoản `admin`, 6 phòng họp, 6 dịch vụ, lịch mẫu). Sau đó mở trình duyệt tại:
- **http://localhost:5080**

### Bước 3 — Chạy kết nối ≥ 2 máy vật lý qua mạng LAN (Demo bảo vệ)
1. **Kết nối cùng mạng**: Đưa **Máy 1 (Server)** và **Máy 2 / Điện thoại (Client)** vào cùng một mạng Wi-Fi (khuyến nghị phát **Wi-Fi Hotspot** từ điện thoại để tránh Wi-Fi công cộng/trường học chặn các máy nhìn thấy nhau).
2. **Mở Windows Firewall cổng `5080`** trên Máy 1 (mở **PowerShell bằng quyền Administrator**, chạy 1 lần):
   ```powershell
   New-NetFirewallRule -DisplayName "LMT Meeting LAN 5080" -Direction Inbound -Protocol TCP -LocalPort 5080 -Action Allow
   ```
3. **Khởi chạy Server lắng nghe toàn mạng LAN (`0.0.0.0:5080`)**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\run-lan.ps1
   ```
   *(Hoặc chạy trực tiếp: `dotnet run --urls http://0.0.0.0:5080`)*
4. **Truy cập trên các máy**:
   - **Máy 1 (Server / Admin)**: http://localhost:5080
   - **Máy 2 / Điện thoại**: `http://<IP-LAN-May-1>:5080` *(địa chỉ IPv4 LAN sẽ được in sẵn trong cửa sổ PowerShell và hiển thị ngay trong mục **Giám sát kết nối đa máy trực tuyến** ở trang Tổng quan)*
   - Xem kịch bản demo chi tiết từng bước tại [HUONG_DAN_DEMO_2_MAY.md](HUONG_DAN_DEMO_2_MAY.md).

### Bước 4 — Chạy với Microsoft SQL Server (Database `LMT`)
1. Cập nhật chuỗi kết nối `ConnectionStrings:DefaultConnection` trong [appsettings.json](appsettings.json) trỏ tới SQL Server của bạn.
2. Chạy ở môi trường Production (hoặc đổi `"DatabaseProvider"` trong [appsettings.Development.json](appsettings.Development.json) từ `"Sqlite"` thành `"SqlServer"`):
   ```powershell
   $env:ASPNETCORE_ENVIRONMENT="Production"
   dotnet run --urls http://0.0.0.0:5080
   ```

### Khắc phục nhanh lỗi thường gặp
- **Báo thiếu `.NET 10 SDK` dù đã cài Runtime**: Cài bản **SDK** (không phải chỉ Runtime) từ trang chủ .NET, hoặc nếu cài SDK vào `%USERPROFILE%\.dotnet`, script `.\run-lan.ps1` sẽ tự động ưu tiên tìm thấy SDK ở đó.
- **PowerShell chặn chạy `.\run-lan.ps1` (`running scripts is disabled`)**: Chạy bằng `powershell -ExecutionPolicy Bypass -File .\run-lan.ps1` hoặc chạy thẳng `dotnet run --urls http://0.0.0.0:5080`.
- **Máy 2 không vào được `http://<IP-LAN>:5080`**: Kiểm tra đã mở Firewall cổng `5080` ở Bước 3 chưa, tắt VPN trên cả 2 máy, và chuyển sang dùng Wi-Fi Hotspot nếu mạng Wi-Fi đang bật *AP Isolation*.

---

## 4. Tài liệu & Slide thuyết trình Đồ án cơ sở

- PowerPoint (.pptx): [docs/ThuyetTrinh_DoAnCoSo_LMT.pptx](docs/ThuyetTrinh_DoAnCoSo_LMT.pptx)
- Slide HTML tương tác (có chế độ Đầy đủ 14 slides & Thuyết trình nhanh 8 slides): [docs/ThuyetTrinh_DoAnCoSo_LMT.html](docs/ThuyetTrinh_DoAnCoSo_LMT.html)

---

## 5. Tài khoản quản trị mặc định

| Vai trò | Họ và tên | Tên đăng nhập | Mật khẩu |
|---|---|---|---|
| Admin (Quản trị viên) | Nguyễn Vĩnh Cường | `admin` | `Admin@123` |
