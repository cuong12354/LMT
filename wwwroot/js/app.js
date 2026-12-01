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
    users: ['Phân quyền người dùng', 'Quản lý tài khoản và vai trò Admin / Manager / Employee'],
    settings: ['Cài đặt trang web (No-Code)', 'Chủ hệ thống tự chỉnh sửa thương hiệu, màu sắc, giờ hoạt động, quy tắc duyệt & Email'],
  };

  const $ = (id) => document.getElementById(id);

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
      default: return '<span class="badge badge-muted">Employee</span>';
    }
  }

  function roleLabel(role) {
    if (role === 'Admin') return 'Quản trị viên (Admin)';
    if (role === 'Manager') return 'Quản lý (Manager)';
    return 'Nhân viên (Employee)';
  }

  function canModifyBooking(booking) {
    if (!state.user || booking.status === 'Cancelled') return false;
    return state.user.role === 'Admin' || state.user.role === 'Manager' || booking.userId === state.user.id;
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
  }

  function showAppShell() {
    $('auth-screen').classList.add('hidden');
    $('app-shell').classList.remove('hidden');

    const initials = (state.user.fullName || state.user.username)
      .split(' ')
      .filter(Boolean)
      .slice(-2)
      .map((s) => s[0].toUpperCase())
      .join('');

    $('user-avatar').textContent = initials || 'U';
    $('sidebar-user-name').textContent = state.user.fullName;
    $('sidebar-user-role').textContent = roleLabel(state.user.role);

    const isAdmin = state.user.role === 'Admin';
    document.querySelectorAll('.admin-only').forEach((el) => {
      el.classList.toggle('hidden', !isAdmin);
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

    if (s.primaryColor) {
      document.documentElement.style.setProperty('--primary', s.primaryColor);
      document.documentElement.style.setProperty('--primary-hover', s.primaryColor);
    }

    const banner = $('global-announcement');
    if (banner) {
      if (s.announcementBanner && s.announcementBanner.trim()) {
        banner.textContent = `📢 ${s.announcementBanner.trim()}`;
        banner.classList.remove('hidden');
      } else {
        banner.classList.add('hidden');
      }
    }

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
    const todayStr = toDateInputValue(new Date());
    $('find-date').value = todayStr;
    $('schedule-date').value = todayStr;

    await Promise.all([loadRooms(), loadServices(), loadNotifications()]);
    switchView('dashboard');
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
        if (state.currentView === 'notifications') renderNotificationsFull();

        const toastType = notif.type === 'BookingCancelled' ? 'warning' : 'success';
        showToast(notif.title, notif.message, toastType);
      });

      conn.on('ScheduleChanged', (evt) => {
        if (evt?.action === 'SettingsChanged') loadPublicSettings();
        if (evt?.action === 'ServiceChanged') loadServices();
        if (state.currentView === 'dashboard') loadDashboard();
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
    if ((view === 'users' || view === 'settings') && state.user?.role !== 'Admin') view = 'dashboard';
    state.currentView = view;

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === view);
    });
    document.querySelectorAll('.view').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${view}`);
    });

    const [title, sub] = VIEW_META[view] || [state.settings.companyName || 'LMT Meeting', ''];
    $('page-title').textContent = title;
    $('page-subtitle').textContent = sub;
    $('sidebar').classList.remove('open');

    if (view === 'dashboard') loadDashboard();
    else if (view === 'find-room') runFindAvailableRooms();
    else if (view === 'schedule') loadBookings();
    else if (view === 'rooms') loadRooms();
    else if (view === 'services') loadServices();
    else if (view === 'notifications') loadNotifications().then(renderNotificationsFull);
    else if (view === 'users') loadUsers();
    else if (view === 'settings') loadAdminSettings();
  }

  // ---------- Dashboard ----------
  async function loadDashboard() {
    try {
      const data = await api('/api/dashboard/summary');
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
              <button class="btn btn-outline btn-sm" style="color:var(--danger)" onclick="window.__openCancelBooking(${b.id}, '${esc(b.title)}')">Từ chối</button>
            </div>
          </div>
        `).join('');
      } else {
        pendingCard.classList.add('hidden');
      }
    } catch (err) {
      showToast('Không tải được tổng quan', err.message, 'error');
    }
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
          <div class="muted">Sức chứa: <strong>${r.capacity} người</strong></div>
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
                <button class="btn btn-outline btn-sm" style="color:var(--danger)" onclick="window.__deleteRoom(${r.id}, '${esc(r.name)}')">Xóa</button>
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
            <div class="muted">Sức chứa: <strong>${r.capacity} người</strong></div>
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
            ${canModifyBooking(b) ? `<button class="btn btn-outline btn-sm" style="color:var(--danger)" onclick="window.__openCancelBooking(${b.id}, '${esc(b.title)}')">Hủy</button>` : ''}
            ${state.user?.role === 'Admin' ? `<button class="btn btn-outline btn-sm" style="color:var(--danger)" onclick="window.__deleteBooking(${b.id}, '${esc(b.title)}')">Xóa</button>` : ''}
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
              <button class="btn btn-outline btn-sm" style="color:var(--danger)" onclick="window.__deleteService(${s.id}, '${esc(s.name)}')">Xóa</button>
            </div>
          ` : ''}
        </div>
      </div>
    `).join('');
  }

  function renderBookingServicesPicker(selectedCsv = '') {
    const picker = $('booking-services-picker');
    if (!picker) return;
    const selectedSet = new Set(
      (selectedCsv || '').split(',').map((s) => s.trim()).filter(Boolean)
    );
    const activeServices = state.services.filter((s) => s.isActive);
    if (!activeServices.length) {
      picker.innerHTML = '<span class="muted">Hiện chưa có dịch vụ đi kèm nào được bật.</span>';
      return;
    }

    picker.innerHTML = activeServices.map((s) => {
      const checked = selectedSet.has(s.name);
      return `
        <label class="service-chip ${checked ? 'checked' : ''}">
          <input type="checkbox" value="${esc(s.name)}" ${checked ? 'checked' : ''} onchange="this.parentElement.classList.toggle('checked', this.checked)" />
          <span>${esc(s.name)}</span>
          ${s.priceInfo ? `<small style="opacity:0.75">(${esc(s.priceInfo)})</small>` : ''}
        </label>
      `;
    }).join('');
  }

  function getSelectedBookingServices() {
    return Array.from(document.querySelectorAll('#booking-services-picker input[type="checkbox"]:checked'))
      .map((cb) => cb.value)
      .join(', ');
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

    const now = new Date();
    const nextHour = new Date(now.getTime() + 60 * 60 * 1000);
    nextHour.setMinutes(0, 0, 0);
    const endDefault = new Date(nextHour.getTime() + 60 * 60 * 1000);

    $('booking-title').value = preset.title || '';
    $('booking-attendees').value = preset.attendeesCount || 5;
    $('booking-participants').value = preset.participants || '';
    $('booking-desc').value = preset.description || '';
    renderBookingServicesPicker(preset.requestedServices || '');
    $('booking-date').value = preset.date || toDateInputValue(nextHour);
    $('booking-start').value = preset.start || toTimeInputValue(nextHour);
    $('booking-end').value = preset.end || toTimeInputValue(endDefault);

    const firstAvail = state.rooms.find((r) => r.status === 'Available');
    $('booking-room').value = preset.roomId || (firstAvail ? firstAvail.id : '');

    openModal('modal-booking');
    triggerConflictCheck();
  }

  function triggerConflictCheck() {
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
        actions.push(`<button class="btn btn-danger" onclick="document.getElementById('modal-booking-detail').classList.add('hidden'); window.__openCancelBooking(${b.id}, '${esc(b.title)}')">Hủy lịch</button>`);
      }
      if (state.user?.role === 'Admin') {
        actions.push(`<button class="btn btn-outline" style="color:var(--danger)" onclick="document.getElementById('modal-booking-detail').classList.add('hidden'); window.__deleteBooking(${b.id}, '${esc(b.title)}')">Xóa vĩnh viễn</button>`);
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
    ['bell-badge', 'nav-notif-badge'].forEach((id) => {
      const el = $(id);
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

  // ---------- Users (Admin) ----------
  async function loadUsers() {
    if (state.user?.role !== 'Admin') return;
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
      tbody.innerHTML = state.users.map((u) => `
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
              <button class="btn btn-outline btn-sm" onclick="window.__editUser(${u.id})">Sửa / Phân quyền</button>
              ${u.id !== state.user.id
                ? `<button class="btn btn-outline btn-sm" style="color:var(--danger)" onclick="window.__deleteUser(${u.id}, '${esc(u.username)}')">Xóa</button>`
                : ''}
            </div>
          </td>
        </tr>
      `).join('');
    } catch (err) {
      showToast('Lỗi tải danh sách người dùng', err.message, 'error');
    }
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
    } catch (err) {
      showToast('Không thể phê duyệt', err.message, 'error');
    }
  };

  window.__readNotif = async (id, bookingId) => {
    try {
      await api(`/api/notifications/${id}/read`, { method: 'POST' });
      await loadNotifications();
      if (state.currentView === 'notifications') renderNotificationsFull();
      $('notif-dropdown').classList.add('hidden');
      if (bookingId) openBookingDetail(bookingId);
    } catch { /* ignore */ }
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
      loadUsers();
    } catch (err) {
      if (err.data?.code === 'HAS_BOOKINGS') {
        if (confirm(`${err.message}\n\nNhấn OK để XÓA VĨNH VIỄN tài khoản "${username}" kèm toàn bộ ${err.data.bookingsCount} lịch họp của họ.`)) {
          try {
            await api(`/api/users/${id}?force=true`, { method: 'DELETE' });
            showToast('Đã xóa tài khoản & lịch liên quan', username, 'warning');
            loadUsers();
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
  function applyTheme(theme, notify = false) {
    const mode = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', mode);
    localStorage.setItem('lmt_theme', mode);

    const nextLabel = mode === 'dark' ? 'Chuyển sang chế độ Sáng' : 'Chuyển sang chế độ Tối';
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.setAttribute('title', nextLabel);
      btn.setAttribute('aria-label', nextLabel);
    });

    if (notify) {
      showToast(
        mode === 'dark' ? 'Đã bật chế độ Tối' : 'Đã bật chế độ Sáng',
        'Giao diện đã được lưu tự động cho các lần truy cập sau.',
        'info'
      );
    }
  }

  function initTheme() {
    const current = document.documentElement.getAttribute('data-theme')
      || localStorage.getItem('lmt_theme')
      || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    applyTheme(current, false);
  }

  // ---------- Event Bindings ----------
  function bindEvents() {
    // Light / Dark Mode Toggle
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        applyTheme(current === 'dark' ? 'light' : 'dark', true);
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
        if (state.currentView === 'dashboard') loadDashboard();
        if (state.currentView === 'schedule') loadBookings();
        if (state.currentView === 'find-room') runFindAvailableRooms();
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
        if (state.currentView === 'dashboard') loadDashboard();
        if (state.currentView === 'schedule') loadBookings();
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

    $('btn-add-user').addEventListener('click', () => {
      $('user-form-error').classList.add('hidden');
      $('modal-user-title').textContent = 'Tạo tài khoản mới';
      $('user-form').reset();
      $('user-id').value = '';
      $('user-username').disabled = false;
      $('user-active-group').classList.add('hidden');
      $('user-password').required = true;
      $('user-password-label').textContent = 'Mật khẩu *';
      openModal('modal-user');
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
        loadUsers();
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
    bindEvents();
    initSession();
  });
})();

