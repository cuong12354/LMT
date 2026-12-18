(() => {
  'use strict';

  const state = {
    token: localStorage.getItem('lmt_token') || null,
    user: null,
    currentView: 'dashboard',
    scheduleMode: 'timeline',
    rooms: [],
    services: [],
    settings: { openHour: 7, closeHour: 20, companyName: 'LMT Meeting', primaryColor: '#2563eb', allowSelfRegistration: true },
    bookings: [],
    notifications: [],
    unreadCount: 0,
    users: [],
    chatThreads: [],
    activeChatCustomerId: null,
    chatMessages: [],
    chatUnreadCount: 0,
    hubConnection: null,
    pollTimer: null,
    conflictTimer: null,
  };

  const VIEW_META = {
    dashboard: ['Tổng quan hệ thống', 'Theo dõi tình trạng phòng họp và lịch làm việc theo thời gian thực'],
    'find-room': ['Tìm phòng trống', 'Lọc phòng trống theo ngày, khung giờ, sức chứa và thiết bị yêu cầu'],
    schedule: ['Lịch họp & Đặt phòng', 'Xem timeline trực quan theo ngày hoặc danh sách lịch họp chi tiết'],
    rooms: ['Danh sách phòng họp', 'Thông tin chi tiết phòng họp, thiết bị và trạng thái vận hành'],
    services: ['Dịch vụ & Tiện ích phòng họp', 'Quản lý các dịch vụ đi kèm (Teabreak, Thiết bị, Hỗ trợ kỹ thuật...)'],
    notifications: ['Thông báo kết quả', 'Lịch sử thông báo đặt, sửa, hủy, phê duyệt phòng họp'],
    chat: ['Tư vấn khách hàng', 'Nhắn tin trực tiếp với khách hàng theo thời gian thực'],
    users: ['Phân quyền người dùng', 'Quản lý tài khoản và vai trò Admin / Manager / Employee'],
    settings: ['Cài đặt trang web (No-Code)', 'Chủ hệ thống tự chỉnh sửa thương hiệu, màu sắc, giờ hoạt động, quy tắc duyệt & Email'],
    employee: ['Không gian nhân viên', 'Lịch họp, phòng trống và công việc đặt phòng của bạn'],
  };

  const $ = (id) => {
    const el = document.getElementById(id);
    if (el) return el;
    return new Proxy({
      value: '', checked: false, hidden: false, innerHTML: '', textContent: '', dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      addEventListener() {}, reset() {}, appendChild() {}, remove() {}, focus() {}, click() {},
      closest() { return null; }, className: ''
    }, {
      get(target, prop) { return prop in target ? target[prop] : ''; },
      set(target, prop, value) { target[prop] = value; return true; }
    });
  };

  // ---------- Helpers ----------
  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toDateInputValue(d) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function toTimeInputValue(d) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatTime(iso) {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatDate(iso) {
    const d = new Date(iso);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }

  function formatDateTime(iso) {
    return `${formatTime(iso)} ${formatDate(iso)}`;
  }

  function buildIsoLocal(dateStr, timeStr) {
    return `${dateStr}T${timeStr}:00`;
  }

  function formatVnd(amount) {
    const num = Number(amount) || 0;
    return `${Math.round(num).toLocaleString('vi-VN')} ₫`;
  }

  function formatVndShort(amount) {
    const num = Number(amount) || 0;
    if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(1).replace('.0', '')} tỷ`;
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace('.0', '')} tr`;
    if (num >= 1_000) return `${Math.round(num / 1_000)}k`;
    return `${num}đ`;
  }

  function statusBadge(status) {
    switch (status) {
      case 'Confirmed': return '<span class="badge badge-success">Đã xác nhận</span>';
      case 'Pending': return '<span class="badge badge-warning">Chờ duyệt</span>';
      case 'Cancelled': return '<span class="badge badge-danger">Đã hủy</span>';
      case 'Available': return '<span class="badge badge-success">Sẵn sàng</span>';
      case 'Maintenance': return '<span class="badge badge-danger">Bảo trì</span>';
      default: return `<span class="badge badge-muted">${esc(status)}</span>`;
    }
  }

  function roleBadge(role) {
    switch (role) {
      case 'Admin': return '<span class="badge badge-danger">Admin</span>';
      case 'Manager': return '<span class="badge badge-primary">Manager</span>';
      case 'Customer': return '<span class="badge badge-success">Khách hàng</span>';
      default: return '<span class="badge badge-muted">Nhân viên</span>';
    }
  }

  function roleLabel(role) {
    if (role === 'Admin') return 'Quản trị viên (Admin)';
    if (role === 'Manager') return 'Quản lý (Manager)';
    if (role === 'Customer') return 'Khách hàng (Customer)';
    return 'Nhân viên (Employee)';
  }

  function canModifyBooking(booking) {
    if (!state.user || booking.status === 'Cancelled') return false;
    if (state.user.role === 'Admin') return true;
    if (new Date(booking.endTime) < new Date()) return false;
    return state.user.role === 'Manager' || booking.userId === state.user.id;
  }

  function getDefaultBookingSlot() {
    const openHour = Math.max(0, Math.min(22, Number(state.settings?.openHour ?? 7)));
    const closeHour = Math.max(openHour + 1, Math.min(24, Number(state.settings?.closeHour ?? 20)));
    const now = new Date();
    const nextHour = new Date(now.getTime() + 60 * 60 * 1000);
    nextHour.setMinutes(0, 0, 0);

    let startHour = nextHour.getHours();
    let targetDate = nextHour;

    if (nextHour.getDate() !== now.getDate() || startHour >= closeHour) {
      targetDate = new Date(now);
      targetDate.setDate(targetDate.getDate() + 1);
      startHour = Math.min(closeHour - 1, Math.max(openHour, 9));
    } else if (startHour < openHour) {
      startHour = openHour;
    }

    const endHour = Math.min(closeHour, startHour + 1);
    const pad = (n) => String(n).padStart(2, '0');
    return {
      date: toDateInputValue(targetDate),
      start: `${pad(startHour)}:00`,
      end: `${pad(endHour)}:00`,
    };
  }

  function canApproveBooking(booking) {
    if (!state.user || booking.status !== 'Pending') return false;
    if (state.user.role === 'Admin') return true;
    if (state.user.role === 'Manager') return booking.userId !== state.user.id;
    return false;
  }

  function showToast(title, body = '', type = 'info') {
    const container = $('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<div class="toast-title">${esc(title)}</div>${body ? `<div class="toast-body">${esc(body)}</div>` : ''}`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(20px)';
      el.style.transition = '0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 5200);
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  // ---------- API Client ----------
  async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (state.token) {
      headers['Authorization'] = `Bearer ${state.token}`;
    }

    const res = await fetch(path, { ...options, headers });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }

    if (res.status === 401 && state.token && !path.startsWith('/api/auth/login')) {
      logout(false);
      throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    }

    if (!res.ok) {
      const err = new Error(data?.message || `Lỗi máy chủ (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  // ---------- Auth ----------
  function showAuthScreen() {
    $('auth-screen').classList.remove('hidden');
    $('app-shell').classList.add('hidden');
    if ($('customer-shell')) $('customer-shell').classList.add('hidden');
  }

  function showAppShell() {
    $('auth-screen').classList.add('hidden');

    const initials = (state.user.fullName || state.user.username)
      .split(' ')
      .filter(Boolean)
      .slice(-2)
      .map((s) => s[0].toUpperCase())
      .join('');

    const isCustomer = state.user.role === 'Customer';

    if (isCustomer) {
      $('app-shell').classList.add('hidden');
      $('customer-shell').classList.remove('hidden');
      $('cust-avatar').textContent = initials || 'KH';
      $('cust-user-name').textContent = state.user.fullName;
      const hour = new Date().getHours();
      const greet = hour < 12 ? 'Chào buổi sáng' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
      $('cust-hero-greeting').textContent = `${greet}, ${state.user.fullName}! Chọn không gian họp lý tưởng cho bạn`;
      applyPublicSettings(state.settings);
      return;
    }

    $('customer-shell').classList.add('hidden');
    $('app-shell').classList.remove('hidden');

    $('user-avatar').textContent = initials || 'U';
    $('sidebar-user-name').textContent = state.user.fullName;
    $('sidebar-user-role').textContent = roleLabel(state.user.role);

    const isAdmin = state.user.role === 'Admin';
    const isManager = state.user.role === 'Manager';
    const isEmployee = state.user.role === 'Employee';
    const isManagerOrAdmin = isAdmin || isManager;

    document.querySelectorAll('.admin-only').forEach((el) => {
      el.classList.toggle('hidden', !isAdmin);
    });
    document.querySelectorAll('.employee-only').forEach((el) => {
      el.classList.toggle('hidden', !isEmployee);
    });
    document.querySelectorAll('.manager-or-admin').forEach((el) => {
      el.classList.toggle('hidden', !isManagerOrAdmin);
    });

    if ($('nav-users-label')) {
      $('nav-users-label').textContent = isAdmin ? 'Phân quyền người dùng' : 'Quản lý nhân viên';
    }

    // Restrict Manager role dropdowns to Employee & Customer only
    document.querySelectorAll('.admin-role-opt').forEach((opt) => {
      opt.hidden = !isAdmin;
      opt.disabled = !isAdmin;
    });
  }

  function logout(notify = true) {
    state.token = null;
    state.user = null;
    localStorage.removeItem('lmt_token');
    disconnectRealtime();
    showAuthScreen();
    if (notify) showToast('Đã đăng xuất', 'Hẹn gặp lại bạn!', 'info');
  }

  async function loadPublicSettings() {
    try {
      const s = await api('/api/settings/public');
      state.settings = s;
      applyPublicSettings(s);
    } catch { /* fallback defaults */ }
  }

  function applyPublicSettings(s) {
    if (!s) return;
    document.title = `${s.companyName} — ${s.systemSubtitle || 'Hệ thống Đặt Phòng Họp'}`;
    if ($('auth-brand-title')) $('auth-brand-title').textContent = s.companyName;
    if ($('auth-brand-sub')) $('auth-brand-sub').textContent = s.systemSubtitle || '';
    if ($('auth-headline')) $('auth-headline').textContent = s.LoginHeadline || s.loginHeadline || '';
    if ($('auth-desc')) $('auth-desc').textContent = s.loginDescription || '';
    if ($('sidebar-brand-title')) $('sidebar-brand-title').textContent = s.companyName;
    if ($('sidebar-brand-sub')) $('sidebar-brand-sub').textContent = s.systemSubtitle || 'DB: SQL Server LMT';
    if ($('cust-brand-title')) $('cust-brand-title').textContent = s.companyName;
    if ($('cust-footer-text')) $('cust-footer-text').textContent = `${s.companyName} — ${s.systemSubtitle || 'Hệ thống đặt phòng họp trực tuyến'}`;

    if (s.primaryColor) {
      document.documentElement.style.setProperty('--primary', s.primaryColor);
      document.documentElement.style.setProperty('--primary-hover', s.primaryColor);
    }

    ['global-announcement', 'cust-announcement'].forEach((bannerId) => {
      const banner = $(bannerId);
      if (banner) {
        if (s.announcementBanner && s.announcementBanner.trim()) {
          banner.textContent = `📢 ${s.announcementBanner.trim()}`;
          banner.classList.remove('hidden');
        } else {
          banner.classList.add('hidden');
        }
      }
    });

    const regTab = document.querySelector('[data-auth-tab="register"]');
    if (regTab) {
      regTab.classList.toggle('hidden', s.allowSelfRegistration === false);
      if (s.allowSelfRegistration === false) {
        document.querySelector('[data-auth-tab="login"]')?.click();
      }
    }
  }

  async function initSession() {
    await loadPublicSettings();
    if (!state.token) {
      showAuthScreen();
      return;
    }
    try {
      state.user = await api('/api/auth/me');
      showAppShell();
      await loadInitialData();
      connectRealtime();
    } catch {
      logout(false);
    }
  }

  async function loadInitialData() {
    const slot = getDefaultBookingSlot();
    if ($('find-date')) $('find-date').value = slot.date;
    if ($('find-start')) $('find-start').value = slot.start;
    if ($('find-end')) $('find-end').value = slot.end;
    if ($('schedule-date')) $('schedule-date').value = toDateInputValue(new Date());
    if ($('cust-find-date')) $('cust-find-date').value = slot.date;
    if ($('cust-find-start')) $('cust-find-start').value = slot.start;
    if ($('cust-find-end')) $('cust-find-end').value = slot.end;

    await Promise.all([loadRooms(), loadServices(), loadNotifications(), loadChatUnreadCount()]);

    if (state.user?.role === 'Customer') {
      await loadCustomerBookings();
      switchCustomerView('cust-home');
    } else {
      switchView(state.user?.role === 'Employee' ? 'employee' : 'dashboard');
    }
  }

  // ---------- Real-time SignalR + Fallback ----------
  function setRealtimeStatus(online, text) {
    const el = $('realtime-status');
    el.classList.toggle('online', online);
    $('realtime-status-text').textContent = text;
  }

  async function connectRealtime() {
    disconnectRealtime();
    if (typeof window.signalR === 'undefined') {
      setRealtimeStatus(true, 'Kết nối Server (Đồng bộ tự động)');
      state.pollTimer = setInterval(() => {
        if (state.token) {
          loadNotifications(true);
          loadChatUnreadCount();
        }
      }, 8000);
      return;
    }

    try {
      const conn = new window.signalR.HubConnectionBuilder()
        .withUrl('/hubs/notifications', { accessTokenFactory: () => state.token })
        .withAutomaticReconnect()
        .build();

      conn.on('ReceiveNotification', (notif) => {
        state.notifications.unshift(notif);
        state.unreadCount += 1;
        renderNotificationBadges();
        renderNotificationsDropdown();
        if (state.user?.role === 'Customer') {
          renderCustomerNotifications();
        } else if (state.currentView === 'notifications') {
          renderNotificationsFull();
        }

        const toastType = notif.type === 'BookingCancelled' ? 'warning' : 'success';
        showToast(notif.title, notif.message, toastType);
      });

      conn.on('ClientsUpdated', (snapshot) => {
        renderNetworkMonitor(snapshot);
      });

      conn.on('ReceiveChatMessage', (msg) => {
        handleIncomingChatMessage(msg);
      });

      conn.on('ChatReadUpdated', (evt) => {
        if (state.user?.role !== 'Customer' && state.currentView === 'chat') {
          loadStaffChatThreads();
        }
        loadChatUnreadCount();
      });

      conn.on('ScheduleChanged', (evt) => {
        if (evt?.action === 'SettingsChanged') loadPublicSettings();
        if (evt?.action === 'ServiceChanged') loadServices();
        if (evt?.action === 'CustomerRegistered' && state.user?.role !== 'Customer' && state.currentView === 'chat') {
          loadStaffChatThreads();
        }
        if (state.user?.role === 'Customer') {
          loadRooms().then(() => {
            renderCustomerRoomsGallery();
            if (state.customerView === 'cust-home') runCustomerSearch();
          });
          loadCustomerBookings();
          return;
        }
        if (state.currentView === 'dashboard') loadDashboard();
        if (state.currentView === 'employee') loadEmployeePage();
        if (state.currentView === 'find-room') runFindAvailableRooms();
        if (state.currentView === 'schedule') loadBookings();
        if (state.currentView === 'rooms') loadRooms();
        if (state.currentView === 'services') loadServices();
      });

      conn.onreconnecting(() => setRealtimeStatus(false, 'Đang kết nối lại SignalR...'));
      conn.onreconnected(() => setRealtimeStatus(true, 'SignalR trực tuyến'));
      conn.onclose(() => setRealtimeStatus(false, 'Mất kết nối SignalR'));

      await conn.start();
      state.hubConnection = conn;
      setRealtimeStatus(true, 'SignalR trực tuyến');
    } catch {
      setRealtimeStatus(true, 'Kết nối Server (Polling)');
      state.pollTimer = setInterval(() => {
        if (state.token) loadNotifications(true);
      }, 10000);
    }
  }

  function disconnectRealtime() {
    if (state.hubConnection) {
      state.hubConnection.stop().catch(() => {});
      state.hubConnection = null;
    }
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  // ---------- Navigation ----------
  function switchView(view) {
    if (view === 'settings' && state.user?.role !== 'Admin') view = 'dashboard';
    if (view === 'users' && !['Admin', 'Manager'].includes(state.user?.role)) view = 'dashboard';
    state.currentView = view;

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === view);
    });
    document.querySelectorAll('.view').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${view}`);
    });

    let [title, sub] = VIEW_META[view] || [state.settings.companyName || 'LMT Meeting', ''];
    if (view === 'users' && state.user?.role === 'Manager') {
      title = 'Quản lý nhân viên & khách hàng';
      sub = 'Thêm, chỉnh sửa, khóa/mở khóa và quản lý tài khoản Nhân viên & Khách hàng';
    }
    $('page-title').textContent = title;
    $('page-subtitle').textContent = sub;
    $('sidebar').classList.remove('open');

    if (view === 'dashboard') loadDashboard();
    else if (view === 'employee') loadEmployeePage();
    else if (view === 'find-room') runFindAvailableRooms();
    else if (view === 'schedule') loadBookings();
    else if (view === 'rooms') loadRooms();
    else if (view === 'services') loadServices();
    else if (view === 'notifications') loadNotifications().then(renderNotificationsFull);
    else if (view === 'chat') loadStaffChatView();
    else if (view === 'users') loadUsers();
    else if (view === 'settings') loadAdminSettings();
  }

  // ---------- Employee Page ----------
  async function loadEmployeePage() {
    try {
      const now = new Date();
      const hour = now.getHours();
      const greeting = hour < 12 ? 'Chào buổi sáng' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
      $('employee-greeting').textContent = `${greeting}, ${state.user.fullName}!`;

      const [summary, myBookings] = await Promise.all([
        api('/api/dashboard/summary'),
        api('/api/bookings?mineOnly=true'),
      ]);

      const activeBookings = myBookings.filter((b) => b.status !== 'Cancelled' && new Date(b.endTime) >= now);
      const pendingBookings = activeBookings.filter((b) => b.status === 'Pending');
      const confirmedBookings = activeBookings.filter((b) => b.status === 'Confirmed');

      $('employee-kpis').innerHTML = `
        <div class="kpi-card"><div class="kpi-label">Lịch sắp tới</div><div class="kpi-value" style="color:var(--primary)">${activeBookings.length}</div><div class="kpi-sub">Toàn bộ lịch cá nhân chưa kết thúc</div></div>
        <div class="kpi-card"><div class="kpi-label">Đã xác nhận</div><div class="kpi-value" style="color:var(--success)">${confirmedBookings.length}</div><div class="kpi-sub">Lịch họp đã được duyệt</div></div>
        <div class="kpi-card"><div class="kpi-label">Chờ duyệt</div><div class="kpi-value" style="color:var(--warning)">${pendingBookings.length}</div><div class="kpi-sub">Đang chờ quản trị viên xem xét</div></div>
        <div class="kpi-card"><div class="kpi-label">Phòng đang trống</div><div class="kpi-value">${summary.availableRooms}</div><div class="kpi-sub">Trên tổng số ${summary.totalRooms} phòng họp</div></div>
      `;

      const upcoming = activeBookings.sort((a, b) => new Date(a.startTime) - new Date(b.startTime)).slice(0, 6);
      $('employee-my-bookings').innerHTML = upcoming.length ? upcoming.map((b) => `
        <div class="upcoming-item" onclick="window.__openBookingDetail(${b.id})">
          <div class="upcoming-time" style="border-left:3px solid ${esc(b.roomColor)}">${formatTime(b.startTime)} - ${formatTime(b.endTime)}<small>${formatDate(b.startTime)}</small></div>
          <div class="upcoming-main"><div class="upcoming-title">${esc(b.title)}</div><div class="upcoming-meta">${esc(b.roomName)} (${esc(b.roomCode)})</div></div>
          ${statusBadge(b.status)}
        </div>
      `).join('') : '<div class="empty-state">Bạn chưa có lịch họp nào sắp diễn ra.</div>';

      const availableRooms = state.rooms.filter((room) => room.status === 'Available').slice(0, 6);
      $('employee-available-rooms').innerHTML = availableRooms.length ? availableRooms.map((room) => `
        <div class="employee-room-card" style="border-top-color:${esc(room.colorHex)}">
          <div class="room-status-top"><div><div class="room-code">${esc(room.code)} • ${room.capacity} chỗ</div><div class="room-name">${esc(room.name)}</div></div><span class="badge badge-success">Sẵn sàng</span></div>
          <div class="muted">${esc(room.location)}</div>
          <div class="employee-room-equipment">${esc(room.equipment)}</div>
          <button class="btn btn-outline btn-sm" onclick="window.__quickBookRoom(${room.id})">Đặt phòng</button>
        </div>
      `).join('') : '<div class="empty-state">Hiện chưa có phòng trống.</div>';
    } catch (err) {
      showToast('Không thể tải trang nhân viên', err.message, 'error');
    }
  }

  // ---------- Dashboard ----------
  async function loadDashboard() {
    try {
      const data = await api('/api/dashboard/summary');
      const revPanel = $('admin-revenue-panel');

      if (state.user?.role === 'Admin' && data.revenue) {
        const rev = data.revenue;
        $('dashboard-kpis').innerHTML = `
          <div class="kpi-card">
            <div class="kpi-label">Doanh thu tháng này</div>
            <div class="kpi-value" style="color:var(--primary)">${formatVnd(rev.monthRevenue)}</div>
            <div class="kpi-sub">${rev.confirmedCount} lịch đã xác nhận • ${data.todayBookingsCount} lịch hôm nay</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Doanh thu hôm nay</div>
            <div class="kpi-value" style="color:var(--success)">${formatVnd(rev.todayRevenue)}</div>
            <div class="kpi-sub">Phòng đang họp: ${data.roomsInUseNow} / ${data.availableRooms} sẵn sàng</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Tổng doanh thu tích lũy</div>
            <div class="kpi-value" style="color:#0284c7">${formatVnd(rev.totalRevenue)}</div>
            <div class="kpi-sub">Phòng: ${formatVndShort(rev.roomRevenueTotal)} • Dịch vụ: ${formatVndShort(rev.serviceRevenueTotal)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Doanh thu chờ duyệt</div>
            <div class="kpi-value" style="color:var(--warning)">${formatVnd(rev.pendingRevenue)}</div>
            <div class="kpi-sub">${data.pendingApprovalsCount} lịch chờ duyệt • TB ${formatVndShort(rev.avgBookingValue)}/lịch</div>
          </div>
        `;

        revPanel.classList.remove('hidden');
        renderAdminRevenuePanel(rev);
      } else {
        revPanel.classList.add('hidden');
        $('dashboard-kpis').innerHTML = `
          <div class="kpi-card">
            <div class="kpi-label">Phòng họp sẵn sàng</div>
            <div class="kpi-value" style="color:var(--primary)">${data.availableRooms} / ${data.totalRooms}</div>
            <div class="kpi-sub">${data.maintenanceRooms} phòng đang bảo trì</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Đang họp hiện tại</div>
            <div class="kpi-value" style="color:var(--success)">${data.roomsInUseNow}</div>
            <div class="kpi-sub">Phòng đang có cuộc họp diễn ra</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Lịch họp hôm nay</div>
            <div class="kpi-value">${data.todayBookingsCount}</div>
            <div class="kpi-sub">${data.pendingApprovalsCount} lịch đang chờ phê duyệt</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Lịch sắp tới của bạn</div>
            <div class="kpi-value" style="color:#7c3aed">${data.myUpcomingCount}</div>
            <div class="kpi-sub">Tổng ${data.totalUsers} tài khoản đang hoạt động</div>
          </div>
        `;
      }

      const statusHtml = data.roomStatuses.map((item) => {
        const r = item.room;
        let badge = '<span class="badge badge-success">Đang trống</span>';
        let info = item.nextStart
          ? `Lịch kế tiếp: <strong>${formatTime(item.nextStart)}</strong> (${esc(item.nextTitle)})`
          : 'Không có lịch nào thêm hôm nay';

        if (r.status === 'Maintenance') {
          badge = '<span class="badge badge-danger">Bảo trì</span>';
          info = 'Phòng tạm ngưng phục vụ';
        } else if (item.isInUseNow) {
          badge = '<span class="badge badge-warning">Đang họp</span>';
          info = `Đang diễn ra: <strong>${esc(item.currentTitle)}</strong> đến ${formatTime(item.currentUntil)}`;
        }

        return `
          <div class="room-status-card" style="border-left-color:${esc(r.colorHex)}">
            <div class="room-status-top">
              <div>
                <div class="room-code">${esc(r.code)} • ${r.capacity} chỗ</div>
                <div class="room-name">${esc(r.name)}</div>
              </div>
              ${badge}
            </div>
            <div class="muted">${esc(r.location)}</div>
            <div style="font-size:12px">${info}</div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
              <span class="muted">${item.todayCount} lịch hôm nay</span>
              ${r.status === 'Available'
                ? `<button class="btn btn-outline btn-sm" onclick="window.__quickBookRoom(${r.id})">Đặt nhanh</button>`
                : ''}
            </div>
          </div>
        `;
      }).join('');
      $('dashboard-room-statuses').innerHTML = statusHtml || '<div class="empty-state">Chưa có phòng họp nào.</div>';

      const upcomingHtml = data.upcomingBookings.map((b) => `
        <div class="upcoming-item" onclick="window.__openBookingDetail(${b.id})">
          <div class="upcoming-time" style="border-left:3px solid ${esc(b.roomColor)}">
            ${formatTime(b.startTime)} - ${formatTime(b.endTime)}
            <small>${formatDate(b.startTime)}</small>
          </div>
          <div class="upcoming-main">
            <div class="upcoming-title">${esc(b.title)}</div>
            <div class="upcoming-meta">${esc(b.roomName)} (${esc(b.roomCode)}) • ${esc(b.userFullName)}</div>
          </div>
          ${statusBadge(b.status)}
        </div>
      `).join('');
      $('dashboard-upcoming').innerHTML = upcomingHtml || '<div class="empty-state">Chưa có lịch họp nào sắp diễn ra.</div>';

      // Quick approval queue for Admin / Manager
      const pendingCard = $('dashboard-pending-card');
      const approvablePending = (data.pendingBookings || []).filter((b) => canApproveBooking(b));
      if (approvablePending.length > 0) {
        pendingCard.classList.remove('hidden');
        $('dashboard-pending-list').innerHTML = approvablePending.map((b) => `
          <div class="upcoming-item" onclick="window.__openBookingDetail(${b.id})">
            <div class="upcoming-time" style="border-left:3px solid var(--warning)">
              ${formatTime(b.startTime)} - ${formatTime(b.endTime)}
              <small>${formatDate(b.startTime)}</small>
            </div>
            <div class="upcoming-main">
              <div class="upcoming-title">${esc(b.title)}</div>
              <div class="upcoming-meta">${esc(b.roomName)} (${esc(b.roomCode)}) • Người đặt: <strong>${esc(b.userFullName)}</strong>${b.requestedServices ? ` • Dịch vụ: ${esc(b.requestedServices)}` : ''}</div>
            </div>
            <div style="display:flex;gap:6px;" onclick="event.stopPropagation()">
              <button class="btn btn-success btn-sm" onclick="window.__approveBooking(${b.id})">Phê duyệt</button>
              <button class="btn btn-outline btn-sm" style="color:var(--danger)" data-cancel-booking="${b.id}" data-title="${esc(b.title)}">Từ chối</button>
            </div>
          </div>
        `).join('');
      } else {
        pendingCard.classList.add('hidden');
      }

      // Dedicated Staff Management panel right on Manager's Dashboard
      const mgrPanel = $('manager-staff-panel');
      if (state.user?.role === 'Manager') {
        mgrPanel.classList.remove('hidden');
        await loadManagerDashboardStaff();
      } else {
        mgrPanel.classList.add('hidden');
      }

      await loadNetworkStatus();
    } catch (err) {
      showToast('Không tải được tổng quan', err.message, 'error');
    }
  }

  async function loadNetworkStatus() {
    try {
      const data = await api('/api/dashboard/network-status');
      renderNetworkMonitor(data);
    } catch { /* ignore */ }
  }

  function renderNetworkMonitor(data) {
    if (!data) return;
    const urlsContainer = $('lan-urls-container');
    const clientsList = $('connected-clients-list');
    const badge = $('multi-machine-badge');
    if (!urlsContainer || !clientsList || !badge) return;

    const urls = data.serverLanUrls || [];
    urlsContainer.innerHTML = urls.length
      ? urls.map((u) => `<button type="button" class="lan-url-chip" title="Nhấn để sao chép" onclick="window.__copyLanUrl('${esc(u)}')"><span>${esc(u)}</span><small>Copy</small></button>`).join('')
      : `<span class="muted">Chưa phát hiện IP LAN (chỉ thấy localhost)</span>`;

    const total = data.totalConnections || 0;
    const distinctIps = data.distinctIpCount || 0;
    if (distinctIps >= 2) {
      badge.className = 'badge badge-success';
      badge.textContent = `✓ Đã kết nối từ ${distinctIps} máy vật lý (${total} phiên)`;
    } else if (total >= 1) {
      badge.className = 'badge badge-warning';
      badge.textContent = `${distinctIps} máy (${total} phiên) — Mở URL LAN trên Máy 2 để đạt ≥ 2 máy`;
    } else {
      badge.className = 'badge badge-muted';
      badge.textContent = 'Chưa có phiên SignalR';
    }

    const clients = data.clients || [];
    clientsList.innerHTML = clients.length ? clients.map((c) => `
      <div class="client-chip">
        <span class="client-chip-dot"></span>
        <div class="client-chip-main">
          <div class="client-chip-top">
            <span class="client-chip-name">${esc(c.fullName)} (@${esc(c.username)})</span>
            ${roleBadge(c.role)}
          </div>
          <div class="client-chip-meta">
            IP: <span class="client-chip-ip">${esc(c.ipAddress)}</span> • ${esc(c.deviceSummary)} • ${formatTime(c.connectedAt)}
          </div>
        </div>
      </div>
    `).join('') : '<div class="empty-state" style="padding:14px">Đang chờ các thiết bị kết nối vào SignalR Hub...</div>';
  }

  function renderAdminRevenuePanel(rev) {
    const splitBadge = $('rev-split-badge');
    if (splitBadge) {
      splitBadge.textContent = `Phòng ${formatVndShort(rev.roomRevenueTotal)} • Dịch vụ ${formatVndShort(rev.serviceRevenueTotal)}`;
    }

    const trend = rev.monthlyTrend || [];
    const maxVal = Math.max(1, ...trend.map((m) => Number(m.amount) || 0));
    $('rev-monthly-chart').innerHTML = trend.map((m) => {
      const amt = Number(m.amount) || 0;
      const pct = amt > 0 ? Math.max(8, Math.round((amt / maxVal) * 100)) : 3;
      return `
        <div class="rev-bar-col" title="${esc(m.label)}: ${formatVnd(amt)} (${m.bookingsCount} lịch)">
          <div class="rev-bar-val">${amt > 0 ? formatVndShort(amt) : '0đ'}</div>
          <div class="rev-bar-track">
            <div class="rev-bar-fill" style="height:${pct}%"></div>
          </div>
          <div class="rev-bar-label">${esc(m.label)}</div>
          <div class="rev-bar-count">${m.bookingsCount} lịch</div>
        </div>
      `;
    }).join('');

    const topRooms = rev.topRooms || [];
    const maxRoomRev = Math.max(1, ...topRooms.map((r) => Number(r.revenue) || 0));
    $('rev-top-rooms').innerHTML = topRooms.length ? topRooms.map((r) => {
      const amount = Number(r.revenue) || 0;
      const pct = amount > 0 ? Math.max(5, Math.round((amount / maxRoomRev) * 100)) : 0;
      return `
        <div class="rev-room-row">
          <div class="rev-room-top">
            <div>
              <strong>${esc(r.roomName)}</strong>
              <span class="muted"> (${esc(r.roomCode)} • ${formatVndShort(r.hourlyRate)}/h)</span>
            </div>
            <strong style="color:var(--primary)">${formatVnd(amount)}</strong>
          </div>
          <div class="rev-progress">
            <div class="rev-progress-fill" style="width:${pct}%;background:${esc(r.roomColor || '#2563eb')}"></div>
          </div>
          <div class="muted" style="font-size:11.5px">${r.bookingsCount} lượt đặt đã xác nhận • Tổng ${r.totalHours} giờ thuê</div>
        </div>
      `;
    }).join('') : '<div class="empty-state">Chưa có dữ liệu doanh thu phòng.</div>';
  }

  state.managerStaffFilter = 'All';

  async function loadManagerDashboardStaff() {
    try {
      const staff = await api('/api/users');
      state.users = staff;
      renderManagerDashboardStaff();
    } catch (err) {
      showToast('Không tải được danh sách nhân viên', err.message, 'error');
    }
  }

  function renderManagerDashboardStaff() {
    const tbody = $('manager-staff-tbody');
    const roleFilter = state.managerStaffFilter || 'All';
    const list = (state.users || []).filter((u) => roleFilter === 'All' || u.role === roleFilter);
    if (!list.length) {
      const label = roleFilter === 'Customer' ? 'khách hàng' : roleFilter === 'Employee' ? 'nhân viên' : 'nhân viên hoặc khách hàng';
      tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Chưa có tài khoản ${label} nào.</td></tr>`;
      return;
    }
    tbody.innerHTML = list.map((u) => `
      <tr>
        <td>
          <div style="font-weight:700">${esc(u.fullName)}</div>
          <div class="muted">@${esc(u.username)}</div>
        </td>
        <td>
          <div>${esc(u.email)}</div>
          <div class="muted">${esc(u.department || '—')}</div>
        </td>
        <td>${roleBadge(u.role)}</td>
        <td>${u.isActive ? '<span class="badge badge-success">Hoạt động</span>' : '<span class="badge badge-danger">Đã khóa</span>'}</td>
        <td class="text-right">
          <div style="display:inline-flex;gap:6px;">
            <button type="button" class="btn btn-outline btn-sm" data-edit-user="${u.id}">Sửa</button>
            <button type="button" class="btn btn-outline btn-sm" style="color:var(--danger)" data-delete-user="${u.id}" data-delete-username="${esc(u.username)}">Xóa</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  // ---------- Rooms ----------
  async function loadRooms() {
    try {
      const search = $('filter-room-search')?.value || '';
      const status = $('filter-room-status')?.value || 'All';
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (status && status !== 'All') params.set('status', status);

      const rooms = await api(`/api/rooms?${params.toString()}`);
      if (!search && status === 'All') {
        state.rooms = rooms;
        populateRoomSelects();
      }
      renderRoomsDirectory(rooms);
    } catch (err) {
      showToast('Lỗi tải danh sách phòng', err.message, 'error');
    }
  }

  function populateRoomSelects() {
    const filterSel = $('filter-booking-room');
    const currentFilter = filterSel.value;
    filterSel.innerHTML = '<option value="">Tất cả phòng</option>' +
      state.rooms.map((r) => `<option value="${r.id}">${esc(r.code)} - ${esc(r.name)} (${r.capacity} chỗ)</option>`).join('');
    filterSel.value = currentFilter;

    const modalSel = $('booking-room');
    const currentModal = modalSel.value;
    modalSel.innerHTML = state.rooms
      .map((r) => `<option value="${r.id}" ${r.status !== 'Available' ? 'disabled' : ''}>${esc(r.code)} - ${esc(r.name)} (${r.capacity} chỗ)${r.status !== 'Available' ? ' [Bảo trì]' : ''}</option>`)
      .join('');
    if (currentModal) modalSel.value = currentModal;
  }

  function renderRoomsDirectory(rooms) {
    const isAdmin = state.user?.role === 'Admin';
    const grid = $('rooms-directory-grid');
    if (!rooms.length) {
      grid.innerHTML = '<div class="empty-state">Không tìm thấy phòng họp phù hợp.</div>';
      return;
    }

    grid.innerHTML = rooms.map((r) => {
      const tags = (r.equipment || '').split(',').map((s) => s.trim()).filter(Boolean)
        .map((t) => `<span class="equip-tag">${esc(t)}</span>`).join('');
      return `
        <div class="room-card">
          <div class="room-card-accent" style="background:${esc(r.colorHex)}"></div>
          <div class="room-status-top">
            <div>
              <div class="room-code">${esc(r.code)} • ${esc(r.location)}</div>
              <div class="room-name">${esc(r.name)}</div>
            </div>
            ${statusBadge(r.status)}
          </div>
          <div class="muted">Sức chứa: <strong>${r.capacity} người</strong> • Giá: <strong style="color:var(--primary)">${formatVnd(r.hourlyRate)}/giờ</strong></div>
          ${r.description ? `<div style="font-size:13px;color:#334155">${esc(r.description)}</div>` : ''}
          ${tags ? `<div class="equip-tags">${tags}</div>` : ''}
          <div class="room-card-footer">
            <div>
              ${r.status === 'Available'
                ? `<button class="btn btn-primary btn-sm" onclick="window.__quickBookRoom(${r.id})">Đặt phòng</button>`
                : '<span class="muted">Tạm ngưng đặt</span>'}
            </div>
            ${isAdmin ? `
              <div style="display:flex;gap:6px;">
                <button class="btn btn-outline btn-sm" onclick="window.__editRoom(${r.id})">Sửa</button>
                <button class="btn btn-outline btn-sm" style="color:var(--danger)" data-delete-room="${r.id}" data-name="${esc(r.name)}">Xóa</button>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  // ---------- Find Available Rooms ----------
  async function runFindAvailableRooms() {
    const date = $('find-date').value;
    const start = $('find-start').value;
    const end = $('find-end').value;
    const capacity = $('find-capacity').value;
    const equipment = $('find-equipment').value.trim();

    if (!date || !start || !end) return;

    const params = new URLSearchParams({
      startTime: buildIsoLocal(date, start),
      endTime: buildIsoLocal(date, end),
    });
    if (capacity) params.set('minCapacity', capacity);
    if (equipment) params.set('equipment', equipment);

    try {
      const data = await api(`/api/rooms/available?${params.toString()}`);
      const summary = $('find-summary-bar');
      summary.classList.remove('hidden');
      summary.innerHTML = `
        <span>Khung giờ: <strong>${start} - ${end}</strong> ngày <strong>${formatDate(data.startTime)}</strong></span>
        <span>Tìm thấy <strong>${data.availableCount} / ${data.totalRooms}</strong> phòng đang trống</span>
      `;

      const grid = $('find-results-grid');
      if (!data.items.length) {
        grid.innerHTML = '<div class="empty-state">Không có phòng nào đáp ứng điều kiện sức chứa / thiết bị.</div>';
        return;
      }

      grid.innerHTML = data.items.map((item) => {
        const r = item.room;
        const tags = (r.equipment || '').split(',').map((s) => s.trim()).filter(Boolean)
          .map((t) => `<span class="equip-tag">${esc(t)}</span>`).join('');

        const conflictsHtml = item.conflictingBookings.length
          ? `<div class="conflict-mini"><strong>Lịch đang chiếm dụng:</strong><br/>${item.conflictingBookings
              .map((c) => `• ${formatTime(c.startTime)}-${formatTime(c.endTime)}: ${esc(c.title)} (${esc(c.userFullName)})`)
              .join('<br/>')}</div>`
          : '';

        return `
          <div class="room-card ${item.isAvailable ? 'available-highlight' : 'busy-highlight'}">
            <div class="room-card-accent" style="background:${item.isAvailable ? '#10b981' : '#94a3b8'}"></div>
            <div class="room-status-top">
              <div>
                <div class="room-code">${esc(r.code)} • ${esc(r.location)}</div>
                <div class="room-name">${esc(r.name)}</div>
              </div>
              ${item.isAvailable
                ? '<span class="badge badge-success">Đang trống</span>'
                : `<span class="badge badge-danger">${esc(item.reason)}</span>`}
            </div>
            <div class="muted">Sức chứa: <strong>${r.capacity} người</strong> • Giá: <strong style="color:var(--primary)">${formatVnd(r.hourlyRate)}/giờ</strong></div>
            ${tags ? `<div class="equip-tags">${tags}</div>` : ''}
            ${conflictsHtml}
            <div class="room-card-footer">
              ${item.isAvailable
                ? `<button class="btn btn-success btn-block btn-sm" onclick="window.__bookFromSearch(${r.id}, '${date}', '${start}', '${end}', ${Number(capacity) || 1})">Đặt phòng này ngay</button>`
                : `<button class="btn btn-outline btn-block btn-sm" disabled>Không khả dụng khung giờ này</button>`}
            </div>
          </div>
        `;
      }).join('');
    } catch (err) {
      showToast('Lỗi tìm phòng trống', err.message, 'error');
    }
  }

  // ---------- Schedule & Bookings ----------
  async function loadBookings() {
    const dateStr = $('schedule-date').value || toDateInputValue(new Date());
    const roomId = $('filter-booking-room').value;
    const status = $('filter-booking-status').value;
    const mineOnly = $('filter-booking-mine').checked;
    const search = $('filter-booking-search').value.trim();

    const params = new URLSearchParams();
    if (state.scheduleMode === 'timeline') {
      params.set('from', `${dateStr}T00:00:00`);
      params.set('to', `${dateStr}T23:59:59`);
    }
    if (roomId) params.set('roomId', roomId);
    if (status && status !== 'All') params.set('status', status);
    if (mineOnly) params.set('mineOnly', 'true');
    if (search && state.scheduleMode === 'list') params.set('search', search);

    try {
      state.bookings = await api(`/api/bookings?${params.toString()}`);
      if (state.scheduleMode === 'timeline') {
        renderTimeline(dateStr, state.bookings);
      } else {
        renderBookingsTable(state.bookings);
      }
    } catch (err) {
      showToast('Lỗi tải lịch họp', err.message, 'error');
    }
  }

  function renderTimeline(dateStr, bookings) {
    const startHour = Number(state.settings?.openHour ?? 7);
    const endHour = Math.max(startHour + 1, Number(state.settings?.closeHour ?? 20));
    const hourCount = endHour - startHour;
    const totalMinutes = hourCount * 60;
    const selectedRoomId = Number($('filter-booking-room').value) || 0;
    const roomsToShow = selectedRoomId ? state.rooms.filter((r) => r.id === selectedRoomId) : state.rooms;

    const hoursHtml = Array.from({ length: hourCount }, (_, i) => {
      const h = startHour + i;
      return `<div class="timeline-hour-label">${String(h).padStart(2, '0')}:00</div>`;
    }).join('');

    const rowsHtml = roomsToShow.map((room) => {
      const isMaint = room.status !== 'Available';
      const roomBookings = bookings.filter((b) => b.roomId === room.id && b.status !== 'Cancelled');

      const slotsHtml = Array.from({ length: hourCount }, (_, i) => {
        const h = startHour + i;
        const sTime = `${String(h).padStart(2, '0')}:00`;
        const eTime = `${String(Math.min(h + 1, 23)).padStart(2, '0')}:00`;
        return isMaint
          ? `<div class="timeline-slot" title="Phòng đang bảo trì"></div>`
          : `<div class="timeline-slot" title="Nhấn để đặt ${esc(room.name)} lúc ${sTime}" onclick="window.__bookFromSearch(${room.id}, '${dateStr}', '${sTime}', '${eTime}', 4)"></div>`;
      }).join('');

      const dayStart = new Date(`${dateStr}T00:00:00`);
      const eventsHtml = roomBookings.map((b) => {
        const bs = new Date(b.startTime);
        const be = new Date(b.endTime);
        const startMin = Math.max(0, (bs - dayStart) / 60000 - startHour * 60);
        const endMin = Math.min(totalMinutes, (be - dayStart) / 60000 - startHour * 60);
        if (endMin <= startMin) return '';

        const leftPct = (startMin / totalMinutes) * 100;
        const widthPct = Math.max(2.5, ((endMin - startMin) / totalMinutes) * 100);
        const bg = b.status === 'Pending' ? '#d97706' : (room.colorHex || '#2563eb');

        return `
          <div class="timeline-event ${b.status === 'Pending' ? 'pending' : ''}"
               style="left:${leftPct}%;width:${widthPct}%;background:${esc(bg)}"
               title="${esc(b.title)} (${formatTime(b.startTime)} - ${formatTime(b.endTime)}) - ${esc(b.userFullName)}"
               onclick="event.stopPropagation(); window.__openBookingDetail(${b.id})">
            <div class="timeline-event-title">${esc(b.title)}</div>
            <div class="timeline-event-sub">${formatTime(b.startTime)}-${formatTime(b.endTime)} • ${esc(b.userFullName)}</div>
          </div>
        `;
      }).join('');

      return `
        <div class="timeline-row">
          <div class="timeline-room-cell">
            <div class="room-code">${esc(room.code)} • ${room.capacity} chỗ</div>
            <div style="font-weight:700;font-size:13.5px">${esc(room.name)}</div>
            ${isMaint ? '<span class="badge badge-danger" style="width:fit-content;margin-top:3px">Bảo trì</span>' : ''}
          </div>
          <div class="timeline-track ${isMaint ? 'maintenance' : ''}" style="grid-template-columns: repeat(${hourCount}, 1fr)">
            ${slotsHtml}
            ${eventsHtml}
          </div>
        </div>
      `;
    }).join('');

    $('timeline-container').innerHTML = `
      <div class="timeline-table">
        <div class="timeline-header-row">
          <div class="timeline-room-col">Phòng họp (${formatDate(dateStr + 'T00:00:00')})</div>
          <div class="timeline-hours-grid" style="grid-template-columns: repeat(${hourCount}, 1fr)">${hoursHtml}</div>
        </div>
        ${rowsHtml || '<div class="empty-state">Không có phòng họp nào.</div>'}
      </div>
    `;
  }

  function renderBookingsTable(bookings) {
    const tbody = $('bookings-table-body');
    if (!bookings.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Chưa có lịch họp nào khớp bộ lọc.</td></tr>';
      return;
    }

    tbody.innerHTML = bookings.map((b) => `
      <tr>
        <td>
          <div style="font-weight:700;cursor:pointer;color:var(--primary)" onclick="window.__openBookingDetail(${b.id})">${esc(b.title)}</div>
          <div class="muted">${b.attendeesCount} người tham dự${b.participants ? ` • ${esc(b.participants)}` : ''}</div>
        </td>
        <td>
          <div style="font-weight:600">${esc(b.roomName)}</div>
          <div class="muted">${esc(b.roomCode)} • ${esc(b.roomLocation)}</div>
        </td>
        <td>
          <div style="font-weight:600">${formatTime(b.startTime)} - ${formatTime(b.endTime)}</div>
          <div class="muted">${formatDate(b.startTime)}</div>
        </td>
        <td>
          <div>${esc(b.userFullName)}</div>
          <div class="muted">${esc(b.userDepartment || b.userRole)}</div>
        </td>
        <td>
          ${statusBadge(b.status)}
          ${b.cancelReason ? `<div class="muted" style="margin-top:3px">Lý do: ${esc(b.cancelReason)}</div>` : ''}
        </td>
        <td class="text-right">
          <div style="display:inline-flex;gap:6px;">
            <button class="btn btn-outline btn-sm" onclick="window.__openBookingDetail(${b.id})">Chi tiết</button>
            ${canApproveBooking(b) ? `<button class="btn btn-success btn-sm" onclick="window.__approveBooking(${b.id})">Duyệt</button>` : ''}
            ${canModifyBooking(b) ? `<button class="btn btn-outline btn-sm" onclick="window.__editBooking(${b.id})">Sửa</button>` : ''}
            ${canModifyBooking(b) || canApproveBooking(b) ? `<button class="btn btn-outline btn-sm" style="color:var(--danger)" data-cancel-booking="${b.id}" data-title="${esc(b.title)}">Hủy</button>` : ''}
            ${state.user?.role === 'Admin' ? `<button class="btn btn-outline btn-sm" style="color:var(--danger)" data-delete-booking="${b.id}" data-title="${esc(b.title)}">Xóa</button>` : ''}
          </div>
        </td>
      </tr>
    `).join('');
  }

  // ---------- Services Management & Picker ----------
  async function loadServices() {
    try {
      const cat = $('filter-service-category')?.value || 'All';
      const params = new URLSearchParams();
      if (cat && cat !== 'All') params.set('category', cat);
      const list = await api(`/api/services?${params.toString()}`);
      if (cat === 'All') state.services = list;
      renderServicesGrid(list);
    } catch (err) {
      showToast('Lỗi tải danh mục dịch vụ', err.message, 'error');
    }
  }

  function renderServicesGrid(services) {
    const grid = $('services-grid');
    if (!grid) return;
    const isAdmin = state.user?.role === 'Admin';
    if (!services.length) {
      grid.innerHTML = '<div class="empty-state">Chưa có dịch vụ nào. Admin có thể bấm "+ Thêm dịch vụ mới" để tạo.</div>';
      return;
    }

    const colorMap = { 'Ăn uống': '#d97706', 'Thiết bị': '#2563eb', 'Hỗ trợ': '#059669', 'Khác': '#7c3aed' };
    grid.innerHTML = services.map((s) => `
      <div class="room-card ${s.isActive ? '' : 'busy-highlight'}">
        <div class="room-card-accent" style="background:${colorMap[s.category] || '#2563eb'}"></div>
        <div class="room-status-top">
          <div>
            <div class="room-code">${esc(s.category)} • ${esc(s.priceInfo || 'Miễn phí')}</div>
            <div class="room-name">${esc(s.name)}</div>
          </div>
          ${s.isActive ? '<span class="badge badge-success">Đang cung cấp</span>' : '<span class="badge badge-muted">Tạm ngưng</span>'}
        </div>
        ${s.description ? `<div style="font-size:13px;color:#334155">${esc(s.description)}</div>` : ''}
        <div class="room-card-footer">
          <span class="muted">${s.isActive ? 'Có thể chọn khi đặt phòng' : 'Đang ẩn khỏi form đặt phòng'}</span>
          ${isAdmin ? `
            <div style="display:flex;gap:6px;">
              <button class="btn btn-outline btn-sm" onclick="window.__editService(${s.id})">Sửa</button>
              <button class="btn btn-outline btn-sm" style="color:var(--danger)" data-delete-service="${s.id}" data-name="${esc(s.name)}">Xóa</button>
            </div>
          ` : ''}
        </div>
      </div>
    `).join('');
  }

  function renderBookingServicesPicker(selectedCsv = '') {
    const picker = $('booking-services-picker');
    if (!picker) return;
    const raw = selectedCsv || '';
    const pipeSet = raw.includes('|')
      ? new Set(raw.split('|').map((s) => s.trim()).filter(Boolean))
      : null;

    const activeServices = state.services.filter((s) => s.isActive);
    if (!activeServices.length) {
      picker.innerHTML = '<span class="muted">Hiện chưa có dịch vụ đi kèm nào được bật.</span>';
      return;
    }

    picker.innerHTML = activeServices.map((s) => {
      const checked = pipeSet
        ? pipeSet.has(s.name)
        : raw.toLowerCase().includes(s.name.toLowerCase());
      return `
        <label class="service-chip ${checked ? 'checked' : ''}">
          <input type="checkbox" value="${esc(s.name)}" ${checked ? 'checked' : ''} onchange="this.parentElement.classList.toggle('checked', this.checked); window.__recalcCost && window.__recalcCost();" />
          <span>${esc(s.name)}</span>
          ${s.priceInfo ? `<small style="opacity:0.75">(${esc(s.priceInfo)})</small>` : ''}
        </label>
      `;
    }).join('');
  }

  function getSelectedBookingServices() {
    return Array.from(document.querySelectorAll('#booking-services-picker input[type="checkbox"]:checked'))
      .map((cb) => cb.value)
      .join(' | ');
  }

  // ---------- System Settings (Admin No-Code) ----------
  async function loadAdminSettings() {
    if (state.user?.role !== 'Admin') return;
    try {
      const s = await api('/api/settings');
      $('set-company-name').value = s.companyName || '';
      $('set-primary-color').value = s.primaryColor || '#2563eb';
      $('set-subtitle').value = s.systemSubtitle || '';
      $('set-login-headline').value = s.loginHeadline || '';
      $('set-login-desc').value = s.loginDescription || '';
      $('set-banner').value = s.announcementBanner || '';
      $('set-open-hour').value = s.openHour;
      $('set-close-hour').value = s.closeHour;
      $('set-min-mins').value = s.minBookingMinutes;
      $('set-max-hours').value = s.maxBookingHours;
      $('set-approval-mode').value = s.approvalMode || 'AdminOnly';
      $('set-allow-register').checked = Boolean(s.allowSelfRegistration);

      $('set-smtp-enabled').checked = Boolean(s.smtpEnabled);
      $('set-smtp-host').value = s.smtpHost || 'smtp.gmail.com';
      $('set-smtp-port').value = s.smtpPort || 587;
      $('set-smtp-from').value = s.smtpFromEmail || '';
      $('set-smtp-user').value = s.smtpUsername || '';
      $('set-smtp-pass').value = '';
      $('set-smtp-pass').placeholder = s.hasSmtpPassword ? 'Đã lưu mật khẩu (để trống nếu giữ nguyên)' : 'Nhập mật khẩu ứng dụng SMTP';
      $('settings-updated-at').textContent = `Cập nhật lần cuối: ${formatDateTime(s.updatedAt)}`;
    } catch (err) {
      showToast('Không tải được cài đặt', err.message, 'error');
    }
  }

  // ---------- Booking Modal + Real-time Conflict Check ----------
  function openBookingModal(preset = {}) {
    $('booking-form-error').classList.add('hidden');
    $('conflict-check-box').classList.add('hidden');

    const isEdit = Boolean(preset.id);
    $('modal-booking-title').textContent = isEdit ? 'Chỉnh sửa lịch họp' : 'Đặt phòng họp mới';
    $('btn-save-booking').textContent = isEdit ? 'Lưu thay đổi' : 'Xác nhận đặt phòng';
    $('booking-id').value = preset.id || '';

    const slot = getDefaultBookingSlot();

    $('booking-title').value = preset.title || '';
    $('booking-attendees').value = preset.attendeesCount || 5;
    $('booking-participants').value = preset.participants || '';
    $('booking-desc').value = preset.description || '';
    renderBookingServicesPicker(preset.requestedServices || '');
    $('booking-date').value = preset.date || slot.date;
    $('booking-start').value = preset.start || slot.start;
    $('booking-end').value = preset.end || slot.end;

    const firstAvail = state.rooms.find((r) => r.status === 'Available');
    const selectedRoomId = preset.roomId || (firstAvail ? firstAvail.id : '');
    const selectedRoom = state.rooms.find((r) => r.id === Number(selectedRoomId));
    if (selectedRoom && selectedRoom.status !== 'Available') {
      $('booking-room').value = firstAvail ? firstAvail.id : '';
      $('booking-form-error').textContent = `Phòng ${selectedRoom.name} đang bảo trì. Hệ thống đã chọn gợi ý phòng trống khả dụng, bạn có thể đổi sang phòng khác.`;
      $('booking-form-error').classList.remove('hidden');
    } else {
      $('booking-room').value = selectedRoomId;
    }

    openModal('modal-booking');
    triggerConflictCheck();
  }

  function updateBookingCostPreview() {
    const box = $('booking-cost-preview');
    if (!box) return;
    const roomId = Number($('booking-room').value);
    const start = $('booking-start').value;
    const end = $('booking-end').value;
    const attendees = Math.max(1, Number($('booking-attendees').value) || 1);
    const room = state.rooms.find((r) => r.id === roomId);

    if (!room || !start || !end || end <= start) {
      box.classList.add('hidden');
      return;
    }

    const [sh, sm] = start.split(':').map(Number);
    const [eh, em] = end.split(':').map(Number);
    const hours = Math.max(0.25, ((eh * 60 + em) - (sh * 60 + sm)) / 60);
    const roomFee = Math.round(hours * (Number(room.hourlyRate) || 0));

    let serviceFee = 0;
    const selectedNames = Array.from(document.querySelectorAll('#booking-services-picker input[type="checkbox"]:checked'))
      .map((cb) => cb.value);

    selectedNames.forEach((name) => {
      const svc = state.services.find((s) => s.name === name);
      if (svc && Number(svc.price) > 0) {
        const perPerson = (svc.priceInfo || '').toLowerCase().includes('người');
        serviceFee += perPerson ? Number(svc.price) * attendees : Number(svc.price);
      }
    });

    const total = roomFee + serviceFee;
    box.classList.remove('hidden');
    box.innerHTML = `
      <div>
        <strong>Ước tính chi phí:</strong>
        Tiền phòng (${hours.toFixed(1).replace('.0', '')}h × ${formatVnd(room.hourlyRate)}): <strong>${formatVnd(roomFee)}</strong>
        ${serviceFee > 0 ? ` + Dịch vụ: <strong>${formatVnd(serviceFee)}</strong>` : ''}
      </div>
      <div style="font-size:15px;font-weight:800;color:var(--primary)">Tổng: ${formatVnd(total)}</div>
    `;
  }

  function triggerConflictCheck() {
    updateBookingCostPreview();
    clearTimeout(state.conflictTimer);
    state.conflictTimer = setTimeout(runConflictCheck, 220);
  }

  async function runConflictCheck() {
    const roomId = $('booking-room').value;
    const date = $('booking-date').value;
    const start = $('booking-start').value;
    const end = $('booking-end').value;
    const excludeId = $('booking-id').value;
    const attendees = $('booking-attendees').value || 1;
    const box = $('conflict-check-box');

    if (!roomId || !date || !start || !end) {
      box.classList.add('hidden');
      return;
    }

    if (end <= start) {
      box.className = 'conflict-box conflict';
      box.classList.remove('hidden');
      box.innerHTML = '<strong>Lỗi thời gian:</strong> Giờ kết thúc phải sau giờ bắt đầu.';
      return;
    }

    const params = new URLSearchParams({
      roomId,
      startTime: buildIsoLocal(date, start),
      endTime: buildIsoLocal(date, end),
      minCapacity: attendees,
    });
    if (excludeId) params.set('excludeBookingId', excludeId);

    try {
      const res = await api(`/api/bookings/check-conflict?${params.toString()}`);
      box.classList.remove('hidden');
      if (!res.hasConflict) {
        box.className = 'conflict-box ok';
        box.innerHTML = `<strong>✓ Không có xung đột:</strong> ${esc(res.message)}`;
      } else {
        box.className = 'conflict-box conflict';
        const altHtml = res.alternativeRooms.length
          ? `<div style="margin-top:8px;font-weight:600;color:#15803d">Gợi ý phòng trống cùng khung giờ (nhấn để chọn nhanh):</div>
             <div class="alt-rooms-row">${res.alternativeRooms
               .map((r) => `<button type="button" class="alt-room-btn" onclick="window.__selectAltRoom(${r.id})">${esc(r.code)} - ${esc(r.name)} (${r.capacity} chỗ)</button>`)
               .join('')}</div>`
          : '<div style="margin-top:6px">Không còn phòng trống nào khác phù hợp sức chứa trong khung giờ này.</div>';

        box.innerHTML = `<strong>⚠ ${esc(res.message)}</strong>${altHtml}`;
      }
    } catch {
      box.classList.add('hidden');
    }
  }

  async function openBookingDetail(id) {
    try {
      const b = await api(`/api/bookings/${id}`);
      $('booking-detail-body').innerHTML = `
        <div class="detail-grid">
          <div class="detail-row"><span class="detail-label">Cuộc họp</span><strong>${esc(b.title)}</strong></div>
          <div class="detail-row"><span class="detail-label">Trạng thái</span><div>${statusBadge(b.status)}</div></div>
          <div class="detail-row"><span class="detail-label">Phòng họp</span><span>${esc(b.roomName)} (${esc(b.roomCode)}) — ${esc(b.roomLocation)}</span></div>
          <div class="detail-row"><span class="detail-label">Thời gian</span><strong>${formatTime(b.startTime)} - ${formatTime(b.endTime)}, ngày ${formatDate(b.startTime)}</strong></div>
          <div class="detail-row"><span class="detail-label">Người đặt</span><span>${esc(b.userFullName)} (${esc(b.userDepartment || b.userRole)})</span></div>
          <div class="detail-row"><span class="detail-label">Số người dự</span><span>${b.attendeesCount} / ${b.roomCapacity} chỗ</span></div>
          ${b.participants ? `<div class="detail-row"><span class="detail-label">Thành phần</span><span>${esc(b.participants)}</span></div>` : ''}
          ${b.requestedServices ? `<div class="detail-row"><span class="detail-label">Dịch vụ đi kèm</span><span>${esc(b.requestedServices)}</span></div>` : ''}
          <div class="detail-row"><span class="detail-label">Chi phí dự kiến</span><strong style="color:var(--primary)">${formatVnd(b.totalAmount)}</strong> <span class="muted">(Phòng: ${formatVnd(b.roomFee)}${b.serviceFee > 0 ? ` + Dịch vụ: ${formatVnd(b.serviceFee)}` : ''})</span></div>
          ${b.description ? `<div class="detail-row"><span class="detail-label">Nội dung</span><span>${esc(b.description)}</span></div>` : ''}
          ${b.cancelReason ? `<div class="detail-row"><span class="detail-label">Lý do hủy</span><span style="color:var(--danger)">${esc(b.cancelReason)}</span></div>` : ''}
          <div class="detail-row"><span class="detail-label">Ngày tạo</span><span class="muted">${formatDateTime(b.createdAt)}</span></div>
        </div>
      `;

      const actions = ['<button class="btn btn-outline" data-close-modal="modal-booking-detail">Đóng</button>'];
      if (canApproveBooking(b)) {
        actions.push(`<button class="btn btn-success" onclick="window.__approveBooking(${b.id}); document.getElementById('modal-booking-detail').classList.add('hidden')">Phê duyệt</button>`);
      }
      if (canModifyBooking(b)) {
        actions.push(`<button class="btn btn-primary" onclick="document.getElementById('modal-booking-detail').classList.add('hidden'); window.__editBooking(${b.id})">Sửa lịch</button>`);
        actions.push(`<button class="btn btn-danger" data-close-modal="modal-booking-detail" data-cancel-booking="${b.id}" data-title="${esc(b.title)}">Hủy lịch</button>`);
      } else if (canApproveBooking(b)) {
        actions.push(`<button class="btn btn-danger" data-close-modal="modal-booking-detail" data-cancel-booking="${b.id}" data-title="${esc(b.title)}">Từ chối lịch</button>`);
      }
      if (state.user?.role === 'Admin') {
        actions.push(`<button class="btn btn-outline" style="color:var(--danger)" data-close-modal="modal-booking-detail" data-delete-booking="${b.id}" data-title="${esc(b.title)}">Xóa vĩnh viễn</button>`);
      }
      $('booking-detail-footer').innerHTML = actions.join('');
      openModal('modal-booking-detail');
    } catch (err) {
      showToast('Không thể tải chi tiết lịch họp', err.message, 'error');
    }
  }

  // ---------- Notifications ----------
  async function loadNotifications(silent = false) {
    try {
      const prevTopId = state.notifications[0]?.id;
      const data = await api('/api/notifications?limit=60');
      state.notifications = data.items || [];
      state.unreadCount = data.unreadCount || 0;
      renderNotificationBadges();
      renderNotificationsDropdown();

      if (silent && prevTopId && state.notifications[0] && state.notifications[0].id !== prevTopId) {
        const latest = state.notifications[0];
        showToast(latest.title, latest.message, latest.type === 'BookingCancelled' ? 'warning' : 'success');
      }
    } catch { /* ignore */ }
  }

  function renderNotificationBadges() {
    const count = state.unreadCount;
    const text = count > 99 ? '99+' : String(count);
    ['bell-badge', 'nav-notif-badge', 'cust-notif-badge'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.textContent = text;
      el.classList.toggle('hidden', count === 0);
    });
  }

  function renderNotificationsDropdown() {
    const list = $('notif-dropdown-list');
    const items = state.notifications.slice(0, 6);
    if (!items.length) {
      list.innerHTML = '<div class="empty-state" style="padding:20px">Chưa có thông báo nào.</div>';
      return;
    }
    list.innerHTML = items.map((n) => `
      <div class="notif-item ${n.isRead ? '' : 'unread'}" onclick="window.__readNotif(${n.id}, ${n.bookingId || 'null'})">
        <span class="notif-dot"></span>
        <div>
          <div class="notif-title">${esc(n.title)}</div>
          <div class="notif-msg">${esc(n.message)}</div>
          <div class="notif-meta"><span>${formatDateTime(n.createdAt)}</span><span>Kênh: ${esc(n.channel)}</span></div>
        </div>
      </div>
    `).join('');
  }

  function renderNotificationsFull() {
    const container = $('notifications-full-list');
    if (!state.notifications.length) {
      container.innerHTML = '<div class="empty-state">Bạn chưa có thông báo nào.</div>';
      return;
    }
    container.innerHTML = state.notifications.map((n) => `
      <div class="notif-item ${n.isRead ? '' : 'unread'}" onclick="window.__readNotif(${n.id}, ${n.bookingId || 'null'})">
        <span class="notif-dot"></span>
        <div style="flex:1">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
            <div class="notif-title">${esc(n.title)}</div>
            <span class="badge ${n.isRead ? 'badge-muted' : 'badge-primary'}">${n.isRead ? 'Đã đọc' : 'Mới'}</span>
          </div>
          <div class="notif-msg">${esc(n.message)}</div>
          <div class="notif-meta">
            <span>Thời gian: ${formatDateTime(n.createdAt)}</span>
            <span>Kênh gửi: ${esc(n.channel)}</span>
          </div>
        </div>
      </div>
    `).join('');
  }

  // ---------- Users / Staff Management (Admin & Manager) ----------
  async function loadUsers() {
    if (!['Admin', 'Manager'].includes(state.user?.role)) return;
    const search = $('filter-user-search').value.trim();
    const role = $('filter-user-role').value;
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (role && role !== 'All') params.set('role', role);

    try {
      state.users = await api(`/api/users?${params.toString()}`);
      const tbody = $('users-table-body');
      if (!state.users.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Không tìm thấy tài khoản nào.</td></tr>';
        return;
      }
      const isAdmin = state.user.role === 'Admin';
      tbody.innerHTML = state.users.map((u) => {
        const canManage = isAdmin || u.role === 'Employee' || u.role === 'Customer';
        return `
        <tr>
          <td>
            <div style="font-weight:700">${esc(u.fullName)}</div>
            <div class="muted">@${esc(u.username)}</div>
          </td>
          <td>
            <div>${esc(u.email)}</div>
            <div class="muted">${esc(u.department || '—')}</div>
          </td>
          <td>${roleBadge(u.role)}</td>
          <td>${u.isActive ? '<span class="badge badge-success">Hoạt động</span>' : '<span class="badge badge-danger">Đã khóa</span>'}</td>
          <td class="text-right">
            ${canManage ? `<div style="display:inline-flex;gap:6px;"><button type="button" class="btn btn-outline btn-sm" data-edit-user="${u.id}">${isAdmin ? 'Sửa / Phân quyền' : 'Sửa nhân viên'}</button>${u.id !== state.user.id ? `<button type="button" class="btn btn-outline btn-sm" style="color:var(--danger)" data-delete-user="${u.id}" data-delete-username="${esc(u.username)}">Xóa</button>` : ''}</div>` : '<span class="muted">—</span>'}
          </td>
        </tr>
      `;
      }).join('');
    } catch (err) {
      showToast('Lỗi tải danh sách người dùng', err.message, 'error');
    }
  }

  // ---------- Customer Portal (Dedicated Luxury Booking UI) ----------
  state.customerView = 'cust-home';
  state.customerBookings = [];
  state.customerBookingFilter = 'All';

  function switchCustomerView(view) {
    state.customerView = view;
    document.querySelectorAll('.cust-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.custView === view);
    });
    document.querySelectorAll('.cust-view').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== view);
    });

    if (view === 'cust-home') {
      renderCustomerHeroStats();
      runCustomerSearch();
      renderCustomerServices();
    } else if (view === 'cust-rooms') {
      renderCustomerRoomsGallery();
    } else if (view === 'cust-services') {
      renderCustomerServices();
    } else if (view === 'cust-bookings') {
      loadCustomerBookings();
    } else if (view === 'cust-notifs') {
      loadNotifications().then(renderCustomerNotifications);
    } else if (view === 'cust-chat') {
      loadCustomerChatView();
    }
    const fab = $('cust-chat-fab');
    if (fab) fab.classList.toggle('hidden', view === 'cust-chat');
  }

  function renderCustomerHeroStats() {
    const availRooms = state.rooms.filter((r) => r.status === 'Available').length;
    const activeServices = state.services.filter((s) => s.isActive).length;
    const openH = String(state.settings?.openHour ?? 7).padStart(2, '0');
    const closeH = String(state.settings?.closeHour ?? 20).padStart(2, '0');
    const upcomingCount = state.customerBookings.filter((b) => b.status !== 'Cancelled' && new Date(b.endTime) >= new Date()).length;

    $('cust-hero-stats').innerHTML = `
      <div class="cust-stat-chip">🏢 <strong>${availRooms}</strong> phòng sẵn sàng</div>
      <div class="cust-stat-chip">✨ <strong>${activeServices}</strong> dịch vụ đi kèm</div>
      <div class="cust-stat-chip">⏰ Giờ mở cửa: <strong>${openH}:00 – ${closeH}:00</strong></div>
      <div class="cust-stat-chip">📅 Bạn có <strong>${upcomingCount}</strong> lịch sắp tới</div>
    `;
  }

  function buildCustomerRoomCard(r, opts = {}) {
    const isMaint = r.status !== 'Available';
    const available = opts.isAvailable !== undefined ? opts.isAvailable : !isMaint;
    const tags = (r.equipment || '').split(',').map((s) => s.trim()).filter(Boolean)
      .map((t) => `<span class="equip-tag">${esc(t)}</span>`).join('');

    const accent = r.colorHex || '#2563eb';
    const visualBg = available
      ? `linear-gradient(135deg, ${esc(accent)}, #0f172a)`
      : `linear-gradient(135deg, #64748b, #334155)`;

    const statusPill = isMaint
      ? '<span class="cust-glass-pill">🔧 Đang bảo trì</span>'
      : available
        ? '<span class="cust-glass-pill" style="background:rgba(5,150,105,0.8)">✓ Đang trống</span>'
        : '<span class="cust-glass-pill" style="background:rgba(220,38,38,0.8)">✕ Đã có lịch</span>';

    const ctaBtn = available
      ? (opts.date
          ? `<button class="btn btn-primary btn-sm" onclick="window.__bookFromSearch(${r.id}, '${opts.date}', '${opts.start}', '${opts.end}', ${opts.capacity || 4})">Đặt phòng này ngay →</button>`
          : `<button class="btn btn-primary btn-sm" onclick="window.__quickBookRoom(${r.id})">Đặt phòng ngay →</button>`)
      : `<button class="btn btn-outline btn-sm" disabled>${isMaint ? 'Tạm bảo trì' : 'Đã kín khung giờ'}</button>`;

    return `
      <div class="cust-room-card">
        <div class="cust-room-visual" style="background:${visualBg}">
          <div class="cust-room-visual-top">
            <span class="cust-glass-pill">👥 ${r.capacity} chỗ ngồi</span>
            ${statusPill}
          </div>
          <div class="cust-room-visual-title">
            <h3>${esc(r.name)}</h3>
            <span>${esc(r.code)} • 📍 ${esc(r.location)}</span>
          </div>
        </div>
        <div class="cust-room-body">
          ${r.description ? `<p class="cust-room-desc">${esc(r.description)}</p>` : ''}
          ${tags ? `<div class="equip-tags">${tags}</div>` : ''}
          <div class="cust-room-cta">
            <div>
              <div style="font-weight:800;color:var(--primary);font-size:14.5px">${formatVnd(r.hourlyRate)}<small class="muted" style="font-weight:600">/giờ</small></div>
              <span class="muted" style="font-size:11.5px">${available ? 'Sẵn sàng phục vụ' : esc(opts.reason || 'Không khả dụng')}</span>
            </div>
            ${ctaBtn}
          </div>
        </div>
      </div>
    `;
  }

  async function runCustomerSearch() {
    const date = $('cust-find-date')?.value;
    const start = $('cust-find-start')?.value;
    const end = $('cust-find-end')?.value;
    const cap = $('cust-find-cap')?.value;
    const equip = $('cust-find-equip')?.value.trim();

    if (!date || !start || !end) {
      $('cust-search-results').innerHTML = state.rooms.map((r) => buildCustomerRoomCard(r)).join('');
      return;
    }

    const params = new URLSearchParams({
      startTime: buildIsoLocal(date, start),
      endTime: buildIsoLocal(date, end),
    });
    if (cap) params.set('minCapacity', cap);
    if (equip) params.set('equipment', equip);

    try {
      const data = await api(`/api/rooms/available?${params.toString()}`);
      const summary = $('cust-search-summary');
      summary.classList.remove('hidden');
      summary.innerHTML = `
        <span>Khung giờ đã chọn: <strong>${start} – ${end}</strong> ngày <strong>${formatDate(data.startTime)}</strong></span>
        <span>Có <strong>${data.availableCount} / ${data.totalRooms}</strong> phòng trống phù hợp</span>
      `;

      const grid = $('cust-search-results');
      if (!data.items.length) {
        grid.innerHTML = '<div class="empty-state">Không tìm thấy phòng phù hợp với sức chứa hoặc thiết bị bạn chọn.</div>';
        return;
      }

      grid.innerHTML = data.items
        .map((item) => buildCustomerRoomCard(item.room, {
          isAvailable: item.isAvailable,
          reason: item.reason,
          date,
          start,
          end,
          capacity: Number(cap) || 4,
        }))
        .join('');
    } catch (err) {
      showToast('Lỗi tìm phòng trống', err.message, 'error');
    }
  }

  function renderCustomerRoomsGallery() {
    const q = ($('cust-room-search')?.value || '').trim().toLowerCase();
    const list = state.rooms.filter((r) => {
      if (!q) return true;
      return r.name.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        (r.equipment && r.equipment.toLowerCase().includes(q));
    });
    const grid = $('cust-rooms-gallery');
    if (!grid) return;
    grid.innerHTML = list.length
      ? list.map((r) => buildCustomerRoomCard(r)).join('')
      : '<div class="empty-state">Không tìm thấy phòng họp phù hợp.</div>';
  }

  function renderCustomerServices() {
    const active = state.services.filter((s) => s.isActive);
    const icons = { 'Ăn uống': '☕', 'Thiết bị': '🎥', 'Hỗ trợ': '🎧', 'Khác': '✨' };
    const html = active.length ? active.map((s) => `
      <div class="cust-service-card">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div class="cust-service-icon">${icons[s.category] || '✨'}</div>
          <span class="badge badge-primary">${esc(s.priceInfo || 'Miễn phí')}</span>
        </div>
        <div style="font-size:15.5px;font-weight:800;margin-top:4px">${esc(s.name)}</div>
        <div class="muted" style="font-weight:600">${esc(s.category)}</div>
        ${s.description ? `<p class="cust-room-desc">${esc(s.description)}</p>` : ''}
      </div>
    `).join('') : '<div class="empty-state">Hiện chưa có dịch vụ đi kèm nào.</div>';

    if ($('cust-home-services')) $('cust-home-services').innerHTML = active.slice(0, 3).length ? active.slice(0, 3).map((s) => `
      <div class="cust-service-card">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div class="cust-service-icon">${icons[s.category] || '✨'}</div>
          <span class="badge badge-primary">${esc(s.priceInfo || 'Miễn phí')}</span>
        </div>
        <div style="font-size:15.5px;font-weight:800;margin-top:4px">${esc(s.name)}</div>
        ${s.description ? `<p class="cust-room-desc">${esc(s.description)}</p>` : ''}
      </div>
    `).join('') : '<div class="empty-state">Hiện chưa có dịch vụ đi kèm nào.</div>';

    if ($('cust-services-full')) $('cust-services-full').innerHTML = html;
  }

  async function loadCustomerBookings() {
    try {
      state.customerBookings = await api('/api/bookings?mineOnly=true');
      const upcomingCount = state.customerBookings.filter((b) => b.status !== 'Cancelled' && new Date(b.endTime) >= new Date()).length;
      const badge = $('cust-bookings-count');
      if (badge) {
        badge.textContent = String(upcomingCount);
        badge.classList.toggle('hidden', upcomingCount === 0);
      }
      renderCustomerHeroStats();
      renderCustomerBookingsList();
    } catch (err) {
      showToast('Không tải được lịch đặt của bạn', err.message, 'error');
    }
  }

  function renderCustomerBookingsList() {
    const container = $('cust-bookings-list');
    if (!container) return;
    const filter = state.customerBookingFilter;
    const list = state.customerBookings
      .filter((b) => filter === 'All' || b.status === filter)
      .sort((a, b) => new Date(b.startTime) - new Date(a.startTime));

    if (!list.length) {
      container.innerHTML = '<div class="card empty-state">Bạn chưa có lịch đặt phòng nào ở trạng thái này. Hãy chọn một phòng đẹp và đặt ngay!</div>';
      return;
    }

    container.innerHTML = list.map((b) => `
      <div class="cust-ticket">
        <div class="cust-ticket-stub">
          <div class="cust-ticket-time">${formatTime(b.startTime)} – ${formatTime(b.endTime)}</div>
          <div class="cust-ticket-date">${formatDate(b.startTime)}</div>
          <div style="margin-top:4px">${statusBadge(b.status)}</div>
        </div>
        <div class="cust-ticket-main">
          <div class="cust-ticket-title">${esc(b.title)}</div>
          <div class="muted">🏢 <strong>${esc(b.roomName)}</strong> (${esc(b.roomCode)}) • 📍 ${esc(b.roomLocation)} • 👥 ${b.attendeesCount} người</div>
          ${b.requestedServices ? `<div style="font-size:12.5px;color:var(--primary)">✨ Dịch vụ đi kèm: <strong>${esc(b.requestedServices)}</strong></div>` : ''}
          ${b.description ? `<div class="muted">${esc(b.description)}</div>` : ''}
          ${b.cancelReason ? `<div style="font-size:12.5px;color:var(--danger)">Lý do hủy: ${esc(b.cancelReason)}</div>` : ''}
        </div>
        <div class="cust-ticket-actions">
          <button class="btn btn-outline btn-sm" onclick="window.__openBookingDetail(${b.id})">Chi tiết</button>
          ${canModifyBooking(b) ? `<button class="btn btn-outline btn-sm" onclick="window.__editBooking(${b.id})">Chỉnh sửa</button>` : ''}
          ${canModifyBooking(b) ? `<button class="btn btn-outline btn-sm" style="color:var(--danger)" data-cancel-booking="${b.id}" data-title="${esc(b.title)}">Hủy lịch</button>` : ''}
        </div>
      </div>
    `).join('');
  }

  function renderCustomerNotifications() {
    const container = $('cust-notifs-list');
    if (!container) return;
    if (!state.notifications.length) {
      container.innerHTML = '<div class="empty-state">Bạn chưa có thông báo nào.</div>';
      return;
    }
    container.innerHTML = state.notifications.map((n) => `
      <div class="notif-item ${n.isRead ? '' : 'unread'}" onclick="window.__readNotif(${n.id}, ${n.bookingId || 'null'})">
        <span class="notif-dot"></span>
        <div style="flex:1">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
            <div class="notif-title">${esc(n.title)}</div>
            <span class="badge ${n.isRead ? 'badge-muted' : 'badge-primary'}">${n.isRead ? 'Đã đọc' : 'Mới'}</span>
          </div>
          <div class="notif-msg">${esc(n.message)}</div>
          <div class="notif-meta"><span>${formatDateTime(n.createdAt)}</span><span>Kênh: ${esc(n.channel)}</span></div>
        </div>
      </div>
    `).join('');
  }

  // ---------- Live Chat Consultation (Customer <-> Staff) ----------
  async function loadChatUnreadCount() {
    if (!state.token) return;
    try {
      const res = await api('/api/chat/unread-count');
      state.chatUnreadCount = res?.unreadCount || 0;
      renderChatBadges();
    } catch { /* ignore */ }
  }

  function renderChatBadges() {
    const count = state.chatUnreadCount || 0;
    const text = count > 99 ? '99+' : String(count);
    ['nav-chat-badge', 'cust-chat-badge', 'cust-fab-badge'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.textContent = text;
      el.classList.toggle('hidden', count === 0);
    });
  }

  function renderChatMessages(containerId, messages) {
    const box = $(containerId);
    if (!box) return;
    if (!messages || !messages.length) {
      box.innerHTML = '<div class="empty-state">Chưa có tin nhắn nào. Hãy gửi tin nhắn đầu tiên để bắt đầu trao đổi!</div>';
      return;
    }

    const myId = state.user?.id;
    box.innerHTML = messages.map((m) => {
      const isMine = m.senderId === myId;
      const roleTag = m.senderRole === 'Customer' ? 'Khách hàng' : roleLabel(m.senderRole);
      return `
        <div class="chat-msg-row ${isMine ? 'mine' : 'theirs'}">
          <div class="chat-msg-sender">${isMine ? 'Bạn' : `${esc(m.senderFullName)} • ${esc(roleTag)}`}</div>
          <div class="chat-bubble">${esc(m.content)}</div>
          <div class="chat-msg-time">${formatDateTime(m.createdAt)}</div>
        </div>
      `;
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  async function loadStaffChatView() {
    await loadStaffChatThreads();
    if (!state.activeChatCustomerId && state.chatThreads.length > 0) {
      await selectStaffChatThread(state.chatThreads[0].customerId);
    } else if (state.activeChatCustomerId) {
      await selectStaffChatThread(state.activeChatCustomerId);
    }
  }

  async function loadStaffChatThreads() {
    try {
      const q = ($('staff-chat-search')?.value || '').trim();
      const params = new URLSearchParams();
      if (q) params.set('search', q);
      state.chatThreads = await api(`/api/chat/threads?${params.toString()}`);
      renderStaffChatThreads();
    } catch (err) {
      showToast('Không tải được danh sách tư vấn', err.message, 'error');
    }
  }

  function renderStaffChatThreads() {
    const container = $('staff-chat-threads');
    if (!container) return;
    if (!state.chatThreads.length) {
      container.innerHTML = '<div class="empty-state" style="padding:20px">Chưa có tài khoản Khách hàng nào.</div>';
      return;
    }

    container.innerHTML = state.chatThreads.map((t) => {
      const active = t.customerId === state.activeChatCustomerId;
      return `
        <button type="button" class="chat-thread-item ${active ? 'active' : ''}" onclick="window.__selectChatThread(${t.customerId})">
          <div class="chat-thread-top">
            <span class="chat-thread-name">${esc(t.customerFullName)}</span>
            ${t.unreadCount > 0 ? `<span class="badge badge-danger">${t.unreadCount} mới</span>` : ''}
          </div>
          <div class="chat-thread-preview">${esc(t.lastMessage)}</div>
          <div class="chat-thread-meta">
            <span>@${esc(t.customerUsername)}${t.customerDepartment ? ` • ${esc(t.customerDepartment)}` : ''}</span>
            <span>${t.lastMessageAt ? formatTime(t.lastMessageAt) : ''}</span>
          </div>
        </button>
      `;
    }).join('');
  }

  async function selectStaffChatThread(customerId) {
    state.activeChatCustomerId = customerId;
    renderStaffChatThreads();

    const thread = state.chatThreads.find((t) => t.customerId === customerId);
    if (thread) {
      $('staff-chat-peer-name').textContent = `${thread.customerFullName} (@${thread.customerUsername})`;
      $('staff-chat-peer-meta').textContent = `${thread.customerEmail}${thread.customerDepartment ? ` • ${thread.customerDepartment}` : ''}`;
    }

    $('staff-chat-online-pill').classList.remove('hidden');
    $('staff-chat-quick-replies').classList.remove('hidden');
    $('staff-chat-input').disabled = false;
    $('btn-staff-chat-send').disabled = false;

    try {
      state.chatMessages = await api(`/api/chat/messages?customerId=${customerId}`);
      renderChatMessages('staff-chat-messages', state.chatMessages);
      await api(`/api/chat/read?customerId=${customerId}`, { method: 'POST' });
      if (thread) thread.unreadCount = 0;
      renderStaffChatThreads();
      await loadChatUnreadCount();
    } catch (err) {
      showToast('Không tải được tin nhắn', err.message, 'error');
    }
  }

  async function loadCustomerChatView() {
    try {
      state.chatMessages = await api('/api/chat/messages');
      renderChatMessages('cust-chat-messages', state.chatMessages);
      await api('/api/chat/read', { method: 'POST' });
      await loadChatUnreadCount();
    } catch (err) {
      showToast('Không tải được hộp thoại tư vấn', err.message, 'error');
    }
  }

  async function sendChatMessage(content, customerId = null) {
    const text = (content || '').trim();
    if (!text) return;
    const body = state.user?.role === 'Customer'
      ? { content: text }
      : { customerId, content: text };
    return await api('/api/chat/messages', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async function handleIncomingChatMessage(msg) {
    if (!state.user || !msg) return;
    const isCustomer = state.user.role === 'Customer';

    if (isCustomer) {
      if (msg.customerId !== state.user.id) return;
      if (state.customerView === 'cust-chat') {
        if (!state.chatMessages.some((m) => m.id === msg.id)) {
          state.chatMessages.push(msg);
          renderChatMessages('cust-chat-messages', state.chatMessages);
        }
        if (msg.senderId !== state.user.id) {
          await api('/api/chat/read', { method: 'POST' }).catch(() => {});
        }
      } else if (msg.senderId !== state.user.id) {
        state.chatUnreadCount += 1;
        renderChatBadges();
        showToast(`Nhân viên tư vấn: ${msg.senderFullName}`, msg.content, 'info');
      }
      return;
    }

    // Staff (Admin / Manager / Employee)
    if (state.currentView === 'chat') {
      await loadStaffChatThreads();
      if (state.activeChatCustomerId === msg.customerId) {
        if (!state.chatMessages.some((m) => m.id === msg.id)) {
          state.chatMessages.push(msg);
          renderChatMessages('staff-chat-messages', state.chatMessages);
        }
        if (msg.senderRole === 'Customer') {
          await api(`/api/chat/read?customerId=${msg.customerId}`, { method: 'POST' }).catch(() => {});
        }
      } else if (msg.senderRole === 'Customer') {
        showToast(`Tin nhắn tư vấn mới từ ${msg.customerFullName}`, msg.content, 'info');
      }
    } else if (msg.senderRole === 'Customer') {
      showToast(`Tin nhắn tư vấn mới từ ${msg.customerFullName}`, msg.content, 'info');
    }
    await loadChatUnreadCount();
  }

  // ---------- Global Action Hooks ----------
  window.__quickBookRoom = (roomId) => openBookingModal({ roomId });
  window.__bookFromSearch = (roomId, date, start, end, attendeesCount) => {
    openBookingModal({ roomId, date, start, end, attendeesCount });
  };
  window.__selectAltRoom = (roomId) => {
    $('booking-room').value = roomId;
    triggerConflictCheck();
  };
  window.__openBookingDetail = openBookingDetail;

  window.__editBooking = async (id) => {
    try {
      const b = await api(`/api/bookings/${id}`);
      const s = new Date(b.startTime);
      const e = new Date(b.endTime);
      openBookingModal({
        id: b.id,
        roomId: b.roomId,
        title: b.title,
        description: b.description,
        attendeesCount: b.attendeesCount,
        participants: b.participants,
        requestedServices: b.requestedServices,
        date: toDateInputValue(s),
        start: toTimeInputValue(s),
        end: toTimeInputValue(e),
      });
    } catch (err) {
      showToast('Không tải được lịch họp', err.message, 'error');
    }
  };

  window.__openCancelBooking = (id, title) => {
    $('cancel-booking-id').value = id;
    $('cancel-booking-label').textContent = `Bạn có chắc muốn hủy lịch họp "${title}"?`;
    $('cancel-reason').value = '';
    openModal('modal-cancel');
  };

  window.__approveBooking = async (id) => {
    try {
      await api(`/api/bookings/${id}/approve`, { method: 'POST' });
      showToast('Phê duyệt thành công', 'Đã gửi thông báo kết quả cho người đặt phòng.', 'success');
      if (state.currentView === 'schedule') loadBookings();
      if (state.currentView === 'dashboard') loadDashboard();
      if (state.currentView === 'employee') loadEmployeePage();
    } catch (err) {
      showToast('Không thể phê duyệt', err.message, 'error');
    }
  };

  window.__readNotif = async (id, bookingId) => {
    try {
      await api(`/api/notifications/${id}/read`, { method: 'POST' });
      await loadNotifications();
      if (state.user?.role === 'Customer') renderCustomerNotifications();
      else if (state.currentView === 'notifications') renderNotificationsFull();
      if ($('notif-dropdown')) $('notif-dropdown').classList.add('hidden');
      if (bookingId) openBookingDetail(bookingId);
    } catch { /* ignore */ }
  };

  window.__recalcCost = updateBookingCostPreview;
  window.__selectChatThread = (customerId) => selectStaffChatThread(customerId);
  window.__copyLanUrl = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      showToast('Đã sao chép địa chỉ LAN', `Hãy mở ${url} trên trình duyệt của Máy 2`, 'success');
    } catch {
      showToast('Địa chỉ LAN', url, 'info');
    }
  };
  window.__editRoom = (id) => {
    const r = state.rooms.find((x) => x.id === id);
    if (!r) return;
    $('room-form-error').classList.add('hidden');
    $('modal-room-title').textContent = 'Chỉnh sửa phòng họp';
    $('room-id').value = r.id;
    $('room-code').value = r.code;
    $('room-name').value = r.name;
    $('room-location').value = r.location;
    $('room-capacity').value = r.capacity;
    $('room-hourly-rate').value = r.hourlyRate ?? 300000;
    $('room-status').value = r.status;
    $('room-equipment').value = r.equipment || '';
    $('room-color').value = r.colorHex || '#2563eb';
    $('room-desc').value = r.description || '';
    openModal('modal-room');
  };

  window.__deleteBooking = async (id, title) => {
    if (!confirm(`Xóa vĩnh viễn lịch họp "${title}" khỏi cơ sở dữ liệu LMT?`)) return;
    try {
      await api(`/api/bookings/${id}`, { method: 'DELETE' });
      showToast('Đã xóa lịch họp', title, 'warning');
      if (state.currentView === 'schedule') loadBookings();
      if (state.currentView === 'dashboard') loadDashboard();
    } catch (err) {
      showToast('Không thể xóa lịch họp', err.message, 'error');
    }
  };

  window.__editService = (id) => {
    const s = state.services.find((x) => x.id === id);
    if (!s) return;
    $('service-form-error').classList.add('hidden');
    $('modal-service-title').textContent = 'Chỉnh sửa dịch vụ';
    $('service-id').value = s.id;
    $('service-name').value = s.name;
    $('service-category').value = s.category;
    $('service-price-num').value = s.price ?? 0;
    $('service-price').value = s.priceInfo || '';
    $('service-desc').value = s.description || '';
    $('service-active').value = String(s.isActive);
    openModal('modal-service');
  };

  window.__deleteService = async (id, name) => {
    if (!confirm(`Xác nhận xóa dịch vụ "${name}"?`)) return;
    try {
      await api(`/api/services/${id}`, { method: 'DELETE' });
      showToast('Đã xóa dịch vụ', name, 'success');
      await loadServices();
    } catch (err) {
      showToast('Không thể xóa dịch vụ', err.message, 'error');
    }
  };

  window.__deleteRoom = async (id, name) => {
    if (!confirm(`Xác nhận xóa phòng họp "${name}"?`)) return;
    try {
      await api(`/api/rooms/${id}`, { method: 'DELETE' });
      showToast('Đã xóa phòng họp', name, 'success');
      await loadRooms();
    } catch (err) {
      if (err.data?.code === 'HAS_BOOKINGS') {
        if (confirm(`${err.message}\n\nNhấn OK để XÓA VĨNH VIỄN phòng "${name}" kèm toàn bộ ${err.data.bookingsCount} lịch họp của phòng này.`)) {
          try {
            await api(`/api/rooms/${id}?force=true`, { method: 'DELETE' });
            showToast('Đã xóa phòng họp & lịch liên quan', name, 'warning');
            await loadRooms();
          } catch (e2) {
            showToast('Không thể xóa phòng', e2.message, 'error');
          }
        }
      } else {
        showToast('Không thể xóa phòng', err.message, 'error');
      }
    }
  };

  window.__editUser = (id) => {
    const u = state.users.find((x) => x.id === id);
    if (!u) return;
    $('user-form-error').classList.add('hidden');
    $('modal-user-title').textContent = `Cập nhật tài khoản: ${u.username}`;
    $('user-id').value = u.id;
    $('user-username').value = u.username;
    $('user-username').disabled = true;
    $('user-fullname').value = u.fullName;
    $('user-email').value = u.email;
    $('user-dept').value = u.department || '';
    $('user-role').value = u.role;
    $('user-active').value = String(u.isActive);
    $('user-active-group').classList.remove('hidden');
    $('user-password').value = '';
    $('user-password').required = false;
    $('user-password-label').textContent = 'Đặt lại mật khẩu mới (để trống nếu không đổi)';
    openModal('modal-user');
  };

  window.__deleteUser = async (id, username) => {
    if (!confirm(`Xác nhận xóa tài khoản "${username}"?`)) return;
    try {
      await api(`/api/users/${id}`, { method: 'DELETE' });
      showToast('Đã xóa tài khoản', username, 'success');
      if (state.currentView === 'users') loadUsers();
      if (state.currentView === 'dashboard' && state.user?.role === 'Manager') loadManagerDashboardStaff();
    } catch (err) {
      if (err.data?.code === 'HAS_BOOKINGS') {
        if (confirm(`${err.message}\n\nNhấn OK để XÓA VĨNH VIỄN tài khoản "${username}" kèm toàn bộ ${err.data.bookingsCount} lịch họp của họ.`)) {
          try {
            await api(`/api/users/${id}?force=true`, { method: 'DELETE' });
            showToast('Đã xóa tài khoản & lịch liên quan', username, 'warning');
            if (state.currentView === 'users') loadUsers();
            if (state.currentView === 'dashboard' && state.user?.role === 'Manager') loadManagerDashboardStaff();
          } catch (e2) {
            showToast('Không thể xóa tài khoản', e2.message, 'error');
          }
        }
      } else {
        showToast('Không thể xóa tài khoản', err.message, 'error');
      }
    }
  };

  // ---------- Theme (Light / Dark Mode) ----------
  function applyTheme(theme) {
    const mode = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', mode);
    localStorage.setItem('lmt_theme', mode);

    const nextLabel = mode === 'dark' ? 'Chuyển sang chế độ Sáng' : 'Chuyển sang chế độ Tối';
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.setAttribute('title', nextLabel);
      btn.setAttribute('aria-label', nextLabel);
    });
  }

  function initTheme() {
    const current = document.documentElement.getAttribute('data-theme')
      || localStorage.getItem('lmt_theme')
      || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    applyTheme(current);
  }

  // ---------- Event Bindings ----------
  function bindEvents() {
    // Light / Dark Mode Toggle
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        applyTheme(current === 'dark' ? 'light' : 'dark');
      });
    });

    // Auth Tabs
    document.querySelectorAll('.auth-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.auth-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        const mode = tab.dataset.authTab;
        $('login-form').classList.toggle('hidden', mode !== 'login');
        $('register-form').classList.toggle('hidden', mode !== 'register');
      });
    });

    // Demo pills
    document.querySelectorAll('.demo-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('login-username').value = btn.dataset.demoUser;
        $('login-password').value = btn.dataset.demoPass;
      });
    });

    // Login Submit
    $('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('login-error');
      errBox.classList.add('hidden');
      try {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            username: $('login-username').value.trim(),
            password: $('login-password').value,
          }),
        });
        state.token = res.token;
        state.user = res.user;
        localStorage.setItem('lmt_token', res.token);
        showAppShell();
        await loadInitialData();
        connectRealtime();
        showToast('Đăng nhập thành công', `Xin chào ${res.user.fullName}!`, 'success');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });

    // Register Submit
    $('register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('register-error');
      errBox.classList.add('hidden');
      try {
        const res = await api('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            username: $('reg-username').value.trim(),
            fullName: $('reg-fullname').value.trim(),
            email: $('reg-email').value.trim(),
            department: $('reg-dept').value.trim(),
            password: $('reg-password').value,
          }),
        });
        state.token = res.token;
        state.user = res.user;
        localStorage.setItem('lmt_token', res.token);
        showAppShell();
        await loadInitialData();
        connectRealtime();
        showToast('Đăng ký thành công', `Chào mừng ${res.user.fullName} đến với LMT Meeting!`, 'success');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });

    // Sidebar nav
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    document.querySelectorAll('[data-goto]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.goto));
    });

    $('btn-toggle-sidebar').addEventListener('click', () => $('sidebar').classList.toggle('open'));
    $('btn-logout').addEventListener('click', () => logout(true));
    $('btn-quick-book').addEventListener('click', () => openBookingModal());

    // Notification Dropdown
    $('btn-notif-bell').addEventListener('click', (e) => {
      e.stopPropagation();
      $('notif-dropdown').classList.toggle('hidden');
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.notif-dropdown-wrap')) {
        $('notif-dropdown').classList.add('hidden');
      }
    });
    $('btn-view-all-notifs').addEventListener('click', () => {
      $('notif-dropdown').classList.add('hidden');
      switchView('notifications');
    });

    const markAllRead = async () => {
      await api('/api/notifications/read-all', { method: 'POST' });
      await loadNotifications();
      if (state.currentView === 'notifications') renderNotificationsFull();
    };
    $('btn-dropdown-read-all').addEventListener('click', markAllRead);
    $('btn-mark-all-read').addEventListener('click', markAllRead);

    // Find available rooms
    $('find-room-form').addEventListener('submit', (e) => {
      e.preventDefault();
      runFindAvailableRooms();
    });

    // Schedule mode & filters
    document.querySelectorAll('#schedule-mode-tabs .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
       

        document.querySelectorAll('#schedule-mode-tabs .seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.scheduleMode = btn.dataset.mode;
        $('schedule-timeline-panel').classList.toggle('hidden', state.scheduleMode !== 'timeline');
        $('schedule-list-panel').classList.toggle('hidden', state.scheduleMode !== 'list');
        $('timeline-date-nav').classList.toggle('hidden', state.scheduleMode !== 'timeline');
        loadBookings();
      });
    });
    const shiftDate = (days) => {
      const d = new Date($('schedule-date').value + 'T00:00:00');
      d.setDate(d.getDate() + days);
      $('schedule-date').value = toDateInputValue(d);
      loadBookings();
    };
    $('btn-prev-day').addEventListener('click', () => shiftDate(-1));
    $('btn-next-day').addEventListener('click', () => shiftDate(1));
    $('btn-today').addEventListener('click', () => {
      $('schedule-date').value = toDateInputValue(new Date());
      loadBookings();
    });

    ['schedule-date', 'filter-booking-room', 'filter-booking-status', 'filter-booking-mine'].forEach((id) => {
      $(id).addEventListener('change', loadBookings);
    });
    $('filter-booking-search').addEventListener('input', () => {
      clearTimeout(window.__searchTimer);
      window.__searchTimer = setTimeout(loadBookings, 300);
    });
    $('btn-refresh-bookings').addEventListener('click', loadBookings);

    // Booking Form + live conflict listeners
    ['booking-room', 'booking-date', 'booking-start', 'booking-end', 'booking-attendees'].forEach((id) => {
      $(id).addEventListener('change', triggerConflictCheck);
    });

    $('booking-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('booking-form-error');
      errBox.classList.add('hidden');

      const id = $('booking-id').value;
      const date = $('booking-date').value;
      const payload = {
        roomId: Number($('booking-room').value),
        title: $('booking-title').value.trim(),
        description: $('booking-desc').value.trim(),
        attendeesCount: Number($('booking-attendees').value),
        participants: $('booking-participants').value.trim(),
        requestedServices: getSelectedBookingServices(),
        startTime: buildIsoLocal(date, $('booking-start').value),
        endTime: buildIsoLocal(date, $('booking-end').value),
      };

      try {
        if (id) {
          const res = await api(`/api/bookings/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
          const msg = res.status === 'Pending' ? `${payload.title} (Đang chờ phê duyệt)` : payload.title;
          showToast('Cập nhật lịch họp thành công', msg, 'success');
        } else {
          const res = await api('/api/bookings', { method: 'POST', body: JSON.stringify(payload) });
          if (res.status === 'Pending') {
            showToast('Đã gửi yêu cầu đặt phòng', `${payload.title} — Đang chờ phê duyệt`, 'info');
          } else {
            showToast('Đặt phòng thành công', payload.title, 'success');
          }
        }
        closeModal('modal-booking');
        await loadNotifications();
        if (state.user?.role === 'Customer') {
          await loadCustomerBookings();
          if (state.customerView === 'cust-home') runCustomerSearch();
        } else {
          if (state.currentView === 'dashboard') loadDashboard();
          if (state.currentView === 'employee') loadEmployeePage();
          if (state.currentView === 'schedule') loadBookings();
          if (state.currentView === 'find-room') runFindAvailableRooms();
        }
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
        if (err.status === 409) runConflictCheck();
      }
    });

    // Cancel Booking Form
    $('cancel-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('cancel-booking-id').value;
      try {
        await api(`/api/bookings/${id}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason: $('cancel-reason').value.trim() }),
        });
        closeModal('modal-cancel');
        showToast('Đã hủy lịch họp', 'Thông báo kết quả đã được gửi.', 'warning');
        await loadNotifications();
        if (state.user?.role === 'Customer') {
          await loadCustomerBookings();
          if (state.customerView === 'cust-home') runCustomerSearch();
        } else {
          if (state.currentView === 'dashboard') loadDashboard();
          if (state.currentView === 'employee') loadEmployeePage();
          if (state.currentView === 'schedule') loadBookings();
        }
      } catch (err) {
        showToast('Lỗi hủy lịch', err.message, 'error');
      }
    });

    // Rooms filters & Admin Add Room
    $('filter-room-search').addEventListener('input', () => {
      clearTimeout(window.__roomSearchTimer);
      window.__roomSearchTimer = setTimeout(loadRooms, 250);
    });
    $('filter-room-status').addEventListener('change', loadRooms);

    // Services filter & Admin Add/Edit Service
    $('filter-service-category').addEventListener('change', loadServices);
    $('btn-add-service').addEventListener('click', () => {
      $('service-form-error').classList.add('hidden');
      $('modal-service-title').textContent = 'Thêm dịch vụ mới';
      $('service-form').reset();
      $('service-id').value = '';
      $('service-active').value = 'true';
      openModal('modal-service');
    });

    $('service-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('service-form-error');
      errBox.classList.add('hidden');
      const id = $('service-id').value;
      const payload = {
        name: $('service-name').value.trim(),
        category: $('service-category').value,
        priceInfo: $('service-price').value.trim(),
        price: Number($('service-price-num').value) || 0,
        description: $('service-desc').value.trim(),
        isActive: $('service-active').value === 'true',
      };
      try {
        if (id) {
          await api(`/api/services/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
          showToast('Đã cập nhật dịch vụ', payload.name, 'success');
        } else {
          await api('/api/services', { method: 'POST', body: JSON.stringify(payload) });
          showToast('Đã thêm dịch vụ mới', payload.name, 'success');
        }
        closeModal('modal-service');
        $('filter-service-category').value = 'All';
        await loadServices();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });

    // Admin System Settings (No-Code)
    $('settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('settings-form-error');
      errBox.classList.add('hidden');
      const payload = {
        companyName: $('set-company-name').value.trim(),
        systemSubtitle: $('set-subtitle').value.trim(),
        loginHeadline: $('set-login-headline').value.trim(),
        loginDescription: $('set-login-desc').value.trim(),
        primaryColor: $('set-primary-color').value,
        announcementBanner: $('set-banner').value.trim(),
        openHour: Number($('set-open-hour').value),
        closeHour: Number($('set-close-hour').value),
        minBookingMinutes: Number($('set-min-mins').value),
        maxBookingHours: Number($('set-max-hours').value),
        approvalMode: $('set-approval-mode').value,
        allowSelfRegistration: $('set-allow-register').checked,
        smtpEnabled: $('set-smtp-enabled').checked,
        smtpHost: $('set-smtp-host').value.trim(),
        smtpPort: Number($('set-smtp-port').value) || 587,
        smtpUsername: $('set-smtp-user').value.trim(),
        smtpPassword: $('set-smtp-pass').value || null,
        smtpFromEmail: $('set-smtp-from').value.trim(),
      };
      try {
        const updated = await api('/api/settings', { method: 'PUT', body: JSON.stringify(payload) });
        applyPublicSettings(updated);
        state.settings = updated;
        $('settings-updated-at').textContent = `Cập nhật lần cuối: ${formatDateTime(updated.updatedAt)}`;
        $('set-smtp-pass').value = '';
        showToast('Đã lưu cài đặt trang web', 'Mọi thay đổi đã có hiệu lực ngay lập tức!', 'success');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });

    $('btn-add-room').addEventListener('click', () => {
      $('room-form-error').classList.add('hidden');
      $('modal-room-title').textContent = 'Thêm phòng họp mới';
      $('room-form').reset();
      $('room-id').value = '';
      $('room-color').value = '#2563eb';
      openModal('modal-room');
    });

    $('room-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('room-form-error');
      errBox.classList.add('hidden');
      const id = $('room-id').value;
      const payload = {
        code: $('room-code').value.trim(),
        name: $('room-name').value.trim(),
        location: $('room-location').value.trim(),
        capacity: Number($('room-capacity').value),
        hourlyRate: Number($('room-hourly-rate').value) || 0,
        status: $('room-status').value,
        equipment: $('room-equipment').value.trim(),
        colorHex: $('room-color').value,
        description: $('room-desc').value.trim(),
      };
      try {
        if (id) {
          await api(`/api/rooms/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
          showToast('Đã cập nhật phòng họp', payload.name, 'success');
        } else {
          await api('/api/rooms', { method: 'POST', body: JSON.stringify(payload) });
          showToast('Đã thêm phòng họp mới', payload.name, 'success');
        }
        closeModal('modal-room');
        $('filter-room-search').value = '';
        $('filter-room-status').value = 'All';
        await loadRooms();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });

    // Users Admin
    $('filter-user-search').addEventListener('input', () => {
      clearTimeout(window.__userSearchTimer);
      window.__userSearchTimer = setTimeout(loadUsers, 250);
    });
    $('filter-user-role').addEventListener('change', loadUsers);

    const openAddUserModal = () => {
      $('user-form-error').classList.add('hidden');
      $('modal-user-title').textContent = state.user?.role === 'Manager' ? 'Thêm nhân viên / khách hàng mới' : 'Tạo tài khoản mới';
      $('user-form').reset();
      $('user-id').value = '';
      $('user-role').value = 'Employee';
      $('user-username').disabled = false;
      $('user-active-group').classList.add('hidden');
      $('user-password').required = true;
      $('user-password-label').textContent = 'Mật khẩu *';
      openModal('modal-user');
    };
    $('btn-add-user').addEventListener('click', openAddUserModal);
    if ($('btn-mgr-quick-add-staff')) $('btn-mgr-quick-add-staff').addEventListener('click', openAddUserModal);
    document.querySelectorAll('#mgr-staff-tabs .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#mgr-staff-tabs .seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.managerStaffFilter = btn.dataset.mrole;
        renderManagerDashboardStaff();
      });
    });

    // Delegated click handlers for Edit / Delete User (works in both Users page and Manager Dashboard)
    document.addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-edit-user]');
      if (editBtn) {
        window.__editUser(Number(editBtn.dataset.editUser));
        return;
      }
      const delBtn = e.target.closest('[data-delete-user]');
      if (delBtn) {
        window.__deleteUser(Number(delBtn.dataset.deleteUser), delBtn.dataset.deleteUsername || '');
        return;
      }
      const cancelBookingBtn = e.target.closest('[data-cancel-booking]');
      if (cancelBookingBtn) {
        e.stopPropagation();
        window.__openCancelBooking(Number(cancelBookingBtn.dataset.cancelBooking), cancelBookingBtn.dataset.title || '');
        return;
      }
      const delBookingBtn = e.target.closest('[data-delete-booking]');
      if (delBookingBtn) {
        window.__deleteBooking(Number(delBookingBtn.dataset.deleteBooking), delBookingBtn.dataset.title || '');
        return;
      }
      const delRoomBtn = e.target.closest('[data-delete-room]');
      if (delRoomBtn) {
        window.__deleteRoom(Number(delRoomBtn.dataset.deleteRoom), delRoomBtn.dataset.name || '');
        return;
      }
      const delServiceBtn = e.target.closest('[data-delete-service]');
      if (delServiceBtn) {
        window.__deleteService(Number(delServiceBtn.dataset.deleteService), delServiceBtn.dataset.name || '');
      }
    });

    $('user-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('user-form-error');
      errBox.classList.add('hidden');
      const id = $('user-id').value;
      try {
        if (id) {
          await api(`/api/users/${id}`, {
            method: 'PUT',
            body: JSON.stringify({
              fullName: $('user-fullname').value.trim(),
              email: $('user-email').value.trim(),
              department: $('user-dept').value.trim(),
              role: $('user-role').value,
              isActive: $('user-active').value === 'true',
              newPassword: $('user-password').value || null,
            }),
          });
          showToast('Cập nhật người dùng thành công', $('user-fullname').value.trim(), 'success');
        } else {
          await api('/api/users', {
            method: 'POST',
            body: JSON.stringify({
              username: $('user-username').value.trim(),
              fullName: $('user-fullname').value.trim(),
              email: $('user-email').value.trim(),
              department: $('user-dept').value.trim(),
              role: $('user-role').value,
              password: $('user-password').value,
            }),
          });
          showToast('Tạo tài khoản thành công', $('user-username').value.trim(), 'success');
        }
        closeModal('modal-user');
        if (state.currentView === 'users') loadUsers();
        if (state.currentView === 'dashboard' && state.user?.role === 'Manager') loadManagerDashboardStaff();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });

    // Change Password
    $('btn-change-pass').addEventListener('click', () => {
      $('password-form').reset();
      $('password-form-error').classList.add('hidden');
      openModal('modal-password');
    });

    $('password-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('password-form-error');
      errBox.classList.add('hidden');
      try {
        await api('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: $('pass-current').value,
            newPassword: $('pass-new').value,
          }),
        });
        closeModal('modal-password');
        showToast('Đổi mật khẩu thành công', 'Mật khẩu mới đã được áp dụng.', 'success');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });

    // Customer Portal event bindings
    document.querySelectorAll('[data-cust-view]').forEach((el) => {
      el.addEventListener('click', () => switchCustomerView(el.dataset.custView));
    });
    if ($('cust-btn-quick-book')) $('cust-btn-quick-book').addEventListener('click', () => openBookingModal());
    if ($('cust-btn-new-booking')) $('cust-btn-new-booking').addEventListener('click', () => openBookingModal());
    if ($('cust-btn-logout')) $('cust-btn-logout').addEventListener('click', () => logout(true));
    if ($('cust-btn-pass')) {
      $('cust-btn-pass').addEventListener('click', () => {
        $('password-form').reset();
        $('password-form-error').classList.add('hidden');
        openModal('modal-password');
      });
    }
    if ($('cust-search-form')) {
      $('cust-search-form').addEventListener('submit', (e) => {
        e.preventDefault();
        runCustomerSearch();
      });
    }
    if ($('cust-room-search')) {
      $('cust-room-search').addEventListener('input', () => renderCustomerRoomsGallery());
    }
    document.querySelectorAll('#cust-booking-filters .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#cust-booking-filters .seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.customerBookingFilter = btn.dataset.cstatus;
        renderCustomerBookingsList();
      });
    });
    if ($('cust-btn-read-all')) {
      $('cust-btn-read-all').addEventListener('click', async () => {
        await api('/api/notifications/read-all', { method: 'POST' });
        await loadNotifications();
        renderCustomerNotifications();
      });
    }

    // Live Chat event bindings (Staff & Customer)
    if ($('staff-chat-search')) {
      $('staff-chat-search').addEventListener('input', () => {
        clearTimeout(window.__chatSearchTimer);
        window.__chatSearchTimer = setTimeout(loadStaffChatThreads, 250);
      });
    }
    if ($('btn-refresh-chat')) {
      $('btn-refresh-chat').addEventListener('click', loadStaffChatView);
    }
    if ($('staff-chat-form')) {
      $('staff-chat-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!state.activeChatCustomerId) return;
        const input = $('staff-chat-input');
        const sendBtn = $('btn-staff-chat-send');
        const text = input.value.trim();
        if (!text || sendBtn.disabled) return;
        sendBtn.disabled = true;
        try {
          input.value = '';
          const msg = await sendChatMessage(text, state.activeChatCustomerId);
          if (msg && !state.chatMessages.some((m) => m.id === msg.id)) {
            state.chatMessages.push(msg);
            renderChatMessages('staff-chat-messages', state.chatMessages);
          }
          await loadStaffChatThreads();
        } catch (err) {
          input.value = text;
          showToast('Gửi tin nhắn thất bại', err.message, 'error');
        } finally {
          sendBtn.disabled = false;
          input.focus();
        }
      });
    }
    document.querySelectorAll('[data-staff-reply]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!state.activeChatCustomerId) return;
        $('staff-chat-input').value = btn.dataset.staffReply || '';
        $('staff-chat-input').focus();
      });
    });

    if ($('cust-chat-fab')) {
      $('cust-chat-fab').addEventListener('click', () => switchCustomerView('cust-chat'));
    }
    if ($('cust-chat-refresh')) {
      $('cust-chat-refresh').addEventListener('click', loadCustomerChatView);
    }
    if ($('cust-chat-form')) {
      $('cust-chat-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = $('cust-chat-input');
        const sendBtn = $('btn-cust-chat-send');
        const text = input.value.trim();
        if (!text || sendBtn.disabled) return;
        sendBtn.disabled = true;
        try {
          input.value = '';
          const msg = await sendChatMessage(text);
          if (msg && !state.chatMessages.some((m) => m.id === msg.id)) {
            state.chatMessages.push(msg);
            renderChatMessages('cust-chat-messages', state.chatMessages);
          }
        } catch (err) {
          input.value = text;
          showToast('Gửi tin nhắn thất bại', err.message, 'error');
        } finally {
          sendBtn.disabled = false;
          input.focus();
        }
      });
    }
    document.querySelectorAll('[data-cust-reply]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const text = btn.dataset.custReply || '';
        if (!text) return;
        try {
          const msg = await sendChatMessage(text);
          if (msg && !state.chatMessages.some((m) => m.id === msg.id)) {
            state.chatMessages.push(msg);
            renderChatMessages('cust-chat-messages', state.chatMessages);
          }
        } catch (err) {
          showToast('Gửi tin nhắn thất bại', err.message, 'error');
        }
      });
    });

    // Close modal buttons & backdrop click
    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) closeModal(closeBtn.dataset.closeModal);
      if (e.target.classList.contains('modal-backdrop')) {
        e.target.classList.add('hidden');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initSession();
    try {
      bindEvents();
    } catch (err) {
      console.error('Lỗi khởi tạo sự kiện giao diện:', err);
    }
  });
})();

