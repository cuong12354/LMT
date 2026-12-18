# Hướng dẫn chạy & Demo giao tiếp giữa 2+ máy vật lý (LAN Client–Server)

Tài liệu này hướng dẫn cấu hình mạng, khởi chạy máy chủ `LMT Meeting` và thực hiện kịch bản demo trực tiếp trên **ít nhất 2 máy vật lý khác nhau** (ví dụ: Laptop 1 làm Server + Admin, Laptop 2 hoặc Điện thoại làm Client + Nhân viên/Khách hàng).

---

## 1. Chuẩn bị hạ tầng mạng (Quan trọng khi demo trên lớp)

1. **Đưa cả 2 máy vào cùng một mạng LAN**:
   - Cách ổn định nhất khi thuyết trình tại trường: Bật **Điểm phát sóng di động (Wi-Fi Hotspot)** từ điện thoại (hoặc Laptop 1), cho cả Laptop 1 và Laptop 2 cùng kết nối vào Wi-Fi Hotspot đó.
   - *Lưu ý*: Wi-Fi công cộng/Wi-Fi trường đôi khi bật chế độ **AP Isolation** (chặn các máy nhìn thấy nhau trực tiếp), nên dùng Hotspot điện thoại hoặc router riêng sẽ tránh rủi ro mất kết nối khi demo.
2. **Đảm bảo Máy 1 (Server) có đủ công cụ**:
   - Cài **.NET 10 SDK** (để biên dịch & chạy `dotnet run`).
   - Đã cài **SQL Server** (`DESKTOP-G3NOHTN\SQLEXPRESS01` hoặc chỉnh lại `ConnectionStrings:DefaultConnection` trong `appsettings.json`).
   - Đã tải sẵn thư viện SignalR offline tại `wwwroot/lib/signalr.min.js` nên **không cần Internet** khi demo trong mạng LAN.

---

## 2. Khởi chạy Server trên Máy 1 (Lắng nghe trên `0.0.0.0:5080`)

### Bước 1: Mở tường lửa (Windows Firewall) cho cổng `5080`
Mở **PowerShell với quyền Administrator** trên Máy 1 và chạy 1 lần duy nhất:
```powershell
New-NetFirewallRule -DisplayName "LMT Meeting LAN 5080" -Direction Inbound -Protocol TCP -LocalPort 5080 -Action Allow
```
*(Nếu chạy file `run-lan.ps1` dưới quyền Administrator, script sẽ tự kiểm tra và tạo rule này.)*

### Bước 2: Chạy Server
Mở PowerShell tại thư mục dự án và chạy:
```powershell
.\run-lan.ps1
```
Hoặc chạy trực tiếp lệnh:
```powershell
dotnet run --urls http://0.0.0.0:5080
```
Console và trang Tổng quan sẽ hiển thị địa chỉ IPv4 LAN của Máy 1, ví dụ: `http://192.168.137.1:5080` hoặc `http://172.16.16.15:5080`.

### Bước 3: Kiểm tra kết nối từ Máy 2 (và Máy 3 nếu có)
- Trên Máy 2 (Laptop khác hoặc Điện thoại), mở trình duyệt (Chrome/Edge/Safari) và truy cập đúng địa chỉ LAN của Máy 1:
  `http://<IP-CUA-MAY-1>:5080`
- Trên Máy 1 (đang đăng nhập tài khoản `admin` / `Admin@123`), nhìn vào thẻ **"Giám sát kết nối đa máy trực tuyến (LAN Real-time)"** ở trang **Tổng quan**:
  - Sẽ thấy badge chuyển sang màu xanh: **`✓ Đã kết nối từ 2 máy vật lý (... phiên)`** kèm 2 địa chỉ IP khác nhau (ví dụ `127.0.0.1` của Máy 1 và `192.168.x.y` của Máy 2).

---

## 3. Kịch bản Demo trực tiếp trước hội đồng (4–5 phút)

### Bước 1 — Chứng minh kiến trúc Client–Server đa máy (30 giây)
- **Máy 1**: Đăng nhập tài khoản **Admin** (`admin` / `Admin@123`). Chỉ cho hội đồng thấy panel **Giám sát kết nối đa máy trực tuyến** đang hiển thị URL LAN và danh sách IP kết nối.
- **Máy 2**: Mở trình duyệt truy cập `http://<IP-LAN-May-1>:5080`, nhấn tab **Đăng ký Khách hàng** (hoặc đăng nhập tài khoản Nhân viên do Admin tạo sẵn).
- **Kết quả quan sát ngay**: Trên Máy 1, thẻ giám sát tự động cập nhật **không cần F5** sang trạng thái **`✓ Đã kết nối từ 2 máy vật lý`**, hiển thị IP thật và thiết bị của Máy 2.

### Bước 2 — Đặt phòng & Kiểm tra xung đột trên Máy 2 (60 giây)
- **Máy 2** (vai trò Khách hàng hoặc Nhân viên):
  - Tìm phòng trống theo khung giờ ngày mai, ví dụ `09:00 – 11:00`.
  - Chọn phòng **PH-201 (Phòng Họp Bình Minh)**, tick thêm dịch vụ đi kèm **Teabreak** → hệ thống tự động ước tính tiền thuê phòng + dịch vụ.
  - Bấm **Xác nhận đặt phòng** → Lịch chuyển vào trạng thái **`Chờ duyệt (Pending)`**.
- **Kết quả quan sát ngay trên Máy 1 (Admin)**:
  - Chuông thông báo & Toast popup bật lên real-time ở góc màn hình Máy 1 báo có yêu cầu đặt phòng mới.
  - Mục **Yêu cầu đặt phòng đang chờ duyệt** trên Dashboard Máy 1 tự xuất hiện lịch của Máy 2.

### Bước 3 — Chứng minh chặn đặt trùng (Conflict Detection) (60 giây)
- Trước khi Admin duyệt (khi lịch của Máy 2 đang chiếm khung `09:00 – 11:00` tại PH-201), thử mở form đặt phòng trùng giờ trên Máy 1 (hoặc Máy 3) cho **PH-201**.
- **Kết quả**: Form cảnh báo đỏ xung đột ngay lập tức và gợi ý các **phòng trống thay thế** cùng khung giờ (1 click chuyển phòng). Nếu cố gửi API song song, transaction `Serializable` trên SQL Server sẽ chặn và trả về HTTP `409 Conflict`.

### Bước 4 — Phê duyệt từ Máy 1 → Cập nhật tức thì sang Máy 2 (60 giây)
- Trên **Máy 1 (Admin)**, bấm nút **Phê duyệt** ngay trên Dashboard.
- **Kết quả quan sát ngay trên Máy 2**:
  - Máy 2 lập tức nhận thông báo Toast real-time **"Lịch họp đã được phê duyệt"** qua SignalR.
  - Trạng thái vé đặt phòng bên Máy 2 tự động đổi từ **`Chờ duyệt`** sang **`Đã xác nhận`** mà không cần tải lại trang.

### Bước 5 — Tư vấn trực tiếp (Live Chat) & Cài đặt No-Code (60 giây)
- **Trên Máy 2 (Khách hàng)**: Bấm nút nổi **`💬 Tư vấn trực tiếp`** ở góc dưới phải (hoặc trên menu), chọn câu gợi ý hỏi về phòng họp/Teabreak và gửi.
- **Trên Máy 1 (Admin / Nhân viên)**: Mở mục **`Tư vấn khách hàng`** ở Sidebar (thấy badge đỏ tin nhắn mới), bấm chọn khách hàng vừa nhắn và trả lời bằng 1 click mẫu câu → **Máy 2 nhận phản hồi ngay lập tức theo thời gian thực**.
- **Trên Máy 1 (Admin)**:
  - Chỉ **Biểu đồ doanh thu 6 tháng** & **Doanh thu theo phòng** vừa cộng thêm tiền của lịch mới duyệt.
  - Mở **Cài đặt trang web (No-Code)**: thêm một dòng thông báo toàn công ty vào *Banner thông báo* và lưu → ngay lập tức banner xuất hiện đồng bộ trên cả Máy 1 và Máy 2 qua SignalR (`SettingsChanged`).
