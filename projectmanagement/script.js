/* ===========================================================
   EVENTORA — APPLICATION LOGIC
   Modular vanilla JS. Sections:
   1. State & Storage
   2. Utilities
   3. Toasts & Modals
   4. CRUD Operations
   5. Rendering (cards, recent, calendar)
   6. Filters / Search / Sort
   7. Stats, Counters & Charts
   8. Countdown engine
   9. Calendar view
   10. Gallery
   11. Import / Export
   12. Misc UI (dark mode, sidebar, particles, clock)
   13. Init
   =========================================================== */

/* ---------------------------------------------------------
   1. STATE & STORAGE
   --------------------------------------------------------- */
const STORAGE_KEY = 'eventora_events_v1';
const FAV_KEY = 'eventora_favorites_v1';
const THEME_KEY = 'eventora_theme_v1';

let events = [];               // in-memory mirror of localStorage
let favorites = new Set();     // favorite event ids
let charts = {};                // Chart.js instances
let calendarCursor = new Date(); // month currently shown in calendar view
let pendingDeleteId = null;     // id awaiting confirmation modal

// Default category -> fallback Unsplash image (used if user leaves banner blank)
const CATEGORY_IMAGES = {
  Birthday: 'https://images.unsplash.com/photo-1530103862676-de8c9debad1d?w=800&q=80',
  Wedding: 'https://images.unsplash.com/photo-1519741497674-611481863552?w=800&q=80',
  Concert: 'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?w=800&q=80',
  Fest: 'https://images.unsplash.com/photo-1459749411175-04bf5292ceea?w=800&q=80',
  Conference: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=800&q=80',
  Travel: 'https://images.unsplash.com/photo-1488646953014-85cb44e25828?w=800&q=80',
  Other: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=800&q=80'
};

// Gallery content — the "Cute Image Section" featuring event-themed Unsplash photos
const GALLERY_ITEMS = [
  { title: 'Birthday Party', sub: 'Celebrate another year in style', img: 'https://images.unsplash.com/photo-1530103862676-de8c9debad1d?w=900&q=80', category: 'Birthday' },
  { title: 'Wedding Event', sub: 'Where two stories become one', img: 'https://images.unsplash.com/photo-1519741497674-611481863552?w=900&q=80', category: 'Wedding' },
  { title: 'Music Concert', sub: 'Lights, sound, and pure energy', img: 'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?w=900&q=80', category: 'Concert' },
  { title: 'College Fest', sub: 'Campus energy at its peak', img: 'https://images.unsplash.com/photo-1459749411175-04bf5292ceea?w=900&q=80', category: 'Fest' },
  { title: 'Tech Conference', sub: 'Where ideas meet innovation', img: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=900&q=80', category: 'Conference' },
  { title: 'Travel Meetup', sub: 'New places, new connections', img: 'https://images.unsplash.com/photo-1488646953014-85cb44e25828?w=900&q=80', category: 'Travel' }
];

/** Load events array from localStorage (returns [] if nothing stored / invalid) */
function loadEvents() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Failed to parse stored events', e);
    return [];
  }
}

/** Persist the current events array to localStorage */
function saveEvents() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
}

/** Load favorites set from localStorage */
function loadFavorites() {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch (e) {
    return new Set();
  }
}

/** Persist favorites set */
function saveFavorites() {
  localStorage.setItem(FAV_KEY, JSON.stringify([...favorites]));
}

/* ---------------------------------------------------------
   2. UTILITIES
   --------------------------------------------------------- */

/** Generate a reasonably unique id */
function generateId() {
  return 'evt_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

/** Combine date + time strings into a JS Date object */
function getEventDateTime(ev) {
  return new Date(`${ev.date}T${ev.time || '00:00'}`);
}

/** Returns 'Upcoming' | 'Ongoing' | 'Completed' based on current time.
 *  Ongoing = event start time is within the last 2 hours (treated as "happening now"). */
function getEventStatus(ev) {
  const now = new Date();
  const start = getEventDateTime(ev);
  const ongoingWindow = 2 * 60 * 60 * 1000; // 2 hours
  const diff = now - start;

  if (diff < 0) return 'Upcoming';
  if (diff >= 0 && diff <= ongoingWindow) return 'Ongoing';
  return 'Completed';
}

/** Checks whether an event's date is today (calendar date match) */
function isToday(ev) {
  const today = new Date();
  const d = new Date(ev.date + 'T00:00:00');
  return d.getFullYear() === today.getFullYear() &&
         d.getMonth() === today.getMonth() &&
         d.getDate() === today.getDate();
}

/** Format a Date object as a friendly string e.g. "Jul 12, 2026" */
function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Format 24h time string "14:30" -> "2:30 PM" */
function formatTime(timeStr) {
  if (!timeStr) return '';
  const [h, m] = timeStr.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

/** Escape HTML to prevent injection when rendering user-entered text */
function escapeHTML(str = '') {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/** Debounce helper for the search input */
function debounce(fn, delay = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

/* ---------------------------------------------------------
   3. TOASTS & MODALS
   --------------------------------------------------------- */

const TOAST_ICONS = {
  success: 'fa-circle-check',
  error: 'fa-circle-exclamation',
  info: 'fa-circle-info',
  warning: 'fa-triangle-exclamation'
};

/** Show a toast notification. type: success | error | info | warning */
function showToast(message, type = 'info', duration = 3200) {
  const stack = document.getElementById('toastStack');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `<i class="fa-solid ${TOAST_ICONS[type] || TOAST_ICONS.info}"></i><span>${escapeHTML(message)}</span>`;
  stack.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('leaving');
    setTimeout(() => toast.remove(), 350);
  }, duration);
}

/** Open the delete-confirmation modal for a given event id */
function openConfirmModal(id) {
  pendingDeleteId = id;
  const ev = events.find(e => e.id === id);
  document.getElementById('confirmMessage').textContent =
    ev ? `"${ev.name}" will be permanently removed. This action can't be undone.` : 'This action can\'t be undone.';
  document.getElementById('confirmOverlay').classList.add('show');
}

function closeConfirmModal() {
  document.getElementById('confirmOverlay').classList.remove('show');
  pendingDeleteId = null;
}

/** Open the create/edit event form modal. Pass an event object to edit, or null to create. */
function openFormModal(eventToEdit = null) {
  const overlay = document.getElementById('formOverlay');
  const title = document.getElementById('formTitle');
  const form = document.getElementById('eventForm');
  form.reset();

  if (eventToEdit) {
    title.innerHTML = '<i class="fa-solid fa-pen"></i> Edit Event';
    document.getElementById('eventId').value = eventToEdit.id;
    document.getElementById('eventName').value = eventToEdit.name;
    document.getElementById('eventDesc').value = eventToEdit.description || '';
    document.getElementById('eventDate').value = eventToEdit.date;
    document.getElementById('eventTime').value = eventToEdit.time;
    document.getElementById('eventCategory').value = eventToEdit.category;
    document.getElementById('eventLocation').value = eventToEdit.location || '';
    document.getElementById('eventPriority').value = eventToEdit.priority;
    document.getElementById('eventImage').value = eventToEdit.image || '';
  } else {
    title.innerHTML = '<i class="fa-solid fa-calendar-plus"></i> Create New Event';
    document.getElementById('eventId').value = '';
  }

  overlay.classList.add('show');
}

function closeFormModal() {
  document.getElementById('formOverlay').classList.remove('show');
}

/* ---------------------------------------------------------
   4. CRUD OPERATIONS
   --------------------------------------------------------- */

/** CREATE or UPDATE depending on whether the hidden id field is populated */
function handleFormSubmit(e) {
  e.preventDefault();

  const id = document.getElementById('eventId').value;
  const category = document.getElementById('eventCategory').value;
  const imageInput = document.getElementById('eventImage').value.trim();

  const payload = {
    name: document.getElementById('eventName').value.trim(),
    description: document.getElementById('eventDesc').value.trim(),
    date: document.getElementById('eventDate').value,
    time: document.getElementById('eventTime').value,
    category,
    location: document.getElementById('eventLocation').value.trim(),
    priority: document.getElementById('eventPriority').value,
    image: imageInput || CATEGORY_IMAGES[category] || CATEGORY_IMAGES.Other
  };

  if (!payload.name || !payload.date || !payload.time || !payload.category) {
    showToast('Please fill in all required fields.', 'warning');
    return;
  }

  if (id) {
    updateEvent(id, payload);
  } else {
    createEvent(payload);
  }

  closeFormModal();
  refreshAll();
}

/** CREATE: add a new event to state + storage */
function createEvent(data) {
  const newEvent = {
    id: generateId(),
    createdAt: Date.now(),
    ...data
  };
  events.push(newEvent);
  saveEvents();
  showToast(`"${newEvent.name}" was created successfully!`, 'success');
}

/** UPDATE: merge new data into an existing event */
function updateEvent(id, data) {
  const idx = events.findIndex(e => e.id === id);
  if (idx === -1) return;
  events[idx] = { ...events[idx], ...data };
  saveEvents();
  showToast(`"${events[idx].name}" was updated.`, 'success');
}

/** DELETE: remove an event by id (called after modal confirmation) */
function deleteEvent(id) {
  const ev = events.find(e => e.id === id);
  events = events.filter(e => e.id !== id);
  favorites.delete(id);
  saveEvents();
  saveFavorites();
  showToast(ev ? `"${ev.name}" was deleted.` : 'Event deleted.', 'error');
  refreshAll();
}

/** Toggle favorite status for an event */
function toggleFavorite(id) {
  if (favorites.has(id)) {
    favorites.delete(id);
  } else {
    favorites.add(id);
    showToast('Added to favorites ⭐', 'info', 1800);
  }
  saveFavorites();
  renderEvents();
}

/* ---------------------------------------------------------
   5. RENDERING — EVENT CARDS
   --------------------------------------------------------- */

/** Build the HTML for a single event card */
function buildEventCard(ev, index) {
  const status = getEventStatus(ev);
  const isFav = favorites.has(ev.id);
  const dt = getEventDateTime(ev);
  const now = new Date();
  const hoursUntil = (dt - now) / 36e5;
  const showReminder = status === 'Upcoming' && hoursUntil <= 24;

  return `
    <div class="event-card fade-in" style="--delay:${Math.min(index * 0.05, 0.4)}s" data-id="${ev.id}">
      <div class="event-card-img">
        <img src="${escapeHTML(ev.image)}" alt="${escapeHTML(ev.name)}" loading="lazy"
             onerror="this.src='${CATEGORY_IMAGES.Other}'" />
        <div class="badge-row">
          <span class="badge badge-category">${escapeHTML(ev.category)}</span>
          <span class="badge badge-priority-${ev.priority}">${ev.priority}</span>
        </div>
        <span class="status-pill status-${status}">
          <i class="fa-solid ${status === 'Ongoing' ? 'fa-circle-dot' : status === 'Completed' ? 'fa-check' : 'fa-clock'}"></i>
          ${status}
        </span>
        <button class="favorite-btn ${isFav ? 'active' : ''}" data-fav="${ev.id}" title="Toggle favorite">
          <i class="fa-${isFav ? 'solid' : 'regular'} fa-heart"></i>
        </button>
      </div>

      <div class="event-card-body">
        <h4 class="event-title">${escapeHTML(ev.name)}</h4>

        <div class="event-meta">
          <span><i class="fa-solid fa-calendar"></i> ${formatDate(ev.date)}</span>
          <span><i class="fa-solid fa-clock"></i> ${formatTime(ev.time)}</span>
          ${ev.location ? `<span><i class="fa-solid fa-location-dot"></i> ${escapeHTML(ev.location)}</span>` : ''}
        </div>

        ${ev.description ? `<p class="event-desc">${escapeHTML(ev.description)}</p>` : ''}

        ${showReminder ? `<span class="reminder-badge"><i class="fa-solid fa-bell"></i> Happening soon</span>` : ''}

        <div class="countdown" data-countdown="${ev.id}" data-datetime="${ev.date}T${ev.time}">
          <span class="cd-label">Countdown</span>
          <span class="cd-value">—</span>
        </div>

        <div class="event-card-footer">
          <button class="btn btn-ghost" data-edit="${ev.id}"><i class="fa-solid fa-pen"></i> Edit</button>
          <button class="btn btn-danger" data-delete="${ev.id}"><i class="fa-solid fa-trash"></i> Delete</button>
        </div>
      </div>
    </div>
  `;
}

/** Render the events grid based on current filters/search/sort, and the empty state if needed */
function renderEvents() {
  const grid = document.getElementById('eventsGrid');
  const emptyState = document.getElementById('emptyState');
  const list = getFilteredSortedEvents();

  if (list.length === 0) {
    grid.innerHTML = '';
    emptyState.style.display = 'block';
  } else {
    emptyState.style.display = 'none';
    grid.innerHTML = list.map((ev, i) => buildEventCard(ev, i)).join('');
  }

  attachCardListeners();
  updateAllCountdowns();
}

/** Render the "Recently Added" horizontal row on the dashboard (last 6 events by createdAt) */
function renderRecent() {
  const row = document.getElementById('recentRow');
  const recent = [...events].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);

  if (recent.length === 0) {
    row.innerHTML = `<p class="muted">No events yet — create your first one to see it here.</p>`;
    return;
  }

  row.innerHTML = recent.map(ev => `
    <div class="recent-card" data-jump="${ev.id}">
      <img src="${escapeHTML(ev.image)}" alt="${escapeHTML(ev.name)}" onerror="this.src='${CATEGORY_IMAGES.Other}'" />
      <div class="recent-card-body">
        <h4>${escapeHTML(ev.name)}</h4>
        <span>${formatDate(ev.date)} • ${escapeHTML(ev.category)}</span>
      </div>
    </div>
  `).join('');

  row.querySelectorAll('[data-jump]').forEach(card => {
    card.addEventListener('click', () => {
      switchSection('events');
      showToast('Jumped to All Events', 'info', 1500);
    });
  });
}

/** Attach click listeners for edit / delete / favorite buttons inside rendered cards */
function attachCardListeners() {
  document.querySelectorAll('[data-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const ev = events.find(e => e.id === btn.dataset.edit);
      if (ev) openFormModal(ev);
    });
  });

  document.querySelectorAll('[data-delete]').forEach(btn => {
    btn.addEventListener('click', () => openConfirmModal(btn.dataset.delete));
  });

  document.querySelectorAll('[data-fav]').forEach(btn => {
    btn.addEventListener('click', () => toggleFavorite(btn.dataset.fav));
  });
}

/* ---------------------------------------------------------
   6. FILTERS / SEARCH / SORT
   --------------------------------------------------------- */

/** Reads all active filter/sort/search controls and returns the resulting event list */
function getFilteredSortedEvents() {
  const searchTerm = document.getElementById('searchInput').value.trim().toLowerCase();
  const category = document.getElementById('filterCategory').value;
  const priority = document.getElementById('filterPriority').value;
  const status = document.getElementById('filterStatus').value;
  const sortBy = document.getElementById('sortBy').value;

  let list = events.filter(ev => {
    const matchesSearch = !searchTerm || ev.name.toLowerCase().includes(searchTerm);
    const matchesCategory = category === 'all' || ev.category === category;
    const matchesPriority = priority === 'all' || ev.priority === priority;
    const matchesStatus = status === 'all' || getEventStatus(ev) === status;
    return matchesSearch && matchesCategory && matchesPriority && matchesStatus;
  });

  const priorityRank = { High: 0, Medium: 1, Low: 2 };

  switch (sortBy) {
    case 'date-asc':
      list.sort((a, b) => getEventDateTime(a) - getEventDateTime(b));
      break;
    case 'date-desc':
      list.sort((a, b) => getEventDateTime(b) - getEventDateTime(a));
      break;
    case 'added-desc':
      list.sort((a, b) => b.createdAt - a.createdAt);
      break;
    case 'priority':
      list.sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);
      break;
    case 'name':
      list.sort((a, b) => a.name.localeCompare(b.name));
      break;
  }

  return list;
}

function resetFilters() {
  document.getElementById('searchInput').value = '';
  document.getElementById('filterCategory').value = 'all';
  document.getElementById('filterPriority').value = 'all';
  document.getElementById('filterStatus').value = 'all';
  document.getElementById('sortBy').value = 'date-asc';
  renderEvents();
}

/* ---------------------------------------------------------
   7. STATS, ANIMATED COUNTERS & CHARTS
   --------------------------------------------------------- */

/** Animate a number from its current displayed value up/down to a target */
function animateCounter(el, target) {
  const start = parseInt(el.dataset.count || '0', 10);
  const duration = 700;
  const startTime = performance.now();

  function tick(now) {
    const progress = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
    const value = Math.round(start + (target - start) * eased);
    el.textContent = value;
    el.dataset.count = value;
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

/** Recalculate dashboard counters and progress bar */
function updateStats() {
  const total = events.length;
  const upcoming = events.filter(e => getEventStatus(e) === 'Upcoming').length;
  const completed = events.filter(e => getEventStatus(e) === 'Completed').length;
  const today = events.filter(isToday).length;

  animateCounter(document.getElementById('statTotal'), total);
  animateCounter(document.getElementById('statUpcoming'), upcoming);
  animateCounter(document.getElementById('statCompleted'), completed);
  animateCounter(document.getElementById('statToday'), today);

  const pct = total === 0 ? 0 : Math.round((completed / total) * 100);
  document.getElementById('progressFill').style.width = pct + '%';
  document.getElementById('progressSummary').textContent = `${completed} of ${total} events completed`;
}

/** Build / refresh the three Chart.js statistics charts */
function updateCharts() {
  const categoryCounts = {};
  const priorityCounts = { High: 0, Medium: 0, Low: 0 };
  const statusCounts = { Upcoming: 0, Ongoing: 0, Completed: 0 };

  events.forEach(ev => {
    categoryCounts[ev.category] = (categoryCounts[ev.category] || 0) + 1;
    priorityCounts[ev.priority] = (priorityCounts[ev.priority] || 0) + 1;
    statusCounts[getEventStatus(ev)] = (statusCounts[getEventStatus(ev)] || 0) + 1;
  });

  const palette = ['#6C5CE7', '#FF6B6B', '#2DD4BF', '#FBBF24', '#4FA3FF', '#A29BFE', '#FD79A8'];
  const gridColor = getComputedStyle(document.body).getPropertyValue('--border');
  const textColor = getComputedStyle(document.body).getPropertyValue('--text-muted');

  // Destroy old chart instances before re-creating (Chart.js requirement)
  Object.values(charts).forEach(c => c && c.destroy());

  charts.category = new Chart(document.getElementById('categoryChart'), {
    type: 'doughnut',
    data: {
      labels: Object.keys(categoryCounts),
      datasets: [{ data: Object.values(categoryCounts), backgroundColor: palette, borderWidth: 0 }]
    },
    options: {
      plugins: { legend: { position: 'bottom', labels: { color: textColor, font: { family: 'Inter' } } } },
      cutout: '65%'
    }
  });

  charts.priority = new Chart(document.getElementById('priorityChart'), {
    type: 'bar',
    data: {
      labels: ['High', 'Medium', 'Low'],
      datasets: [{
        data: [priorityCounts.High, priorityCounts.Medium, priorityCounts.Low],
        backgroundColor: ['#FF6B6B', '#FBBF24', '#2DD4BF'],
        borderRadius: 8
      }]
    },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: textColor }, grid: { color: gridColor } },
        y: { ticks: { color: textColor, stepSize: 1 }, grid: { color: gridColor }, beginAtZero: true }
      }
    }
  });

  charts.status = new Chart(document.getElementById('statusChart'), {
    type: 'line',
    data: {
      labels: ['Upcoming', 'Ongoing', 'Completed'],
      datasets: [{
        label: 'Events',
        data: [statusCounts.Upcoming, statusCounts.Ongoing, statusCounts.Completed],
        borderColor: '#6C5CE7',
        backgroundColor: 'rgba(108,92,231,0.18)',
        tension: 0.4,
        fill: true,
        pointBackgroundColor: '#8E7CFF',
        pointRadius: 5
      }]
    },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: textColor }, grid: { color: gridColor } },
        y: { ticks: { color: textColor, stepSize: 1 }, grid: { color: gridColor }, beginAtZero: true }
      }
    }
  });
}

/* ---------------------------------------------------------
   8. COUNTDOWN ENGINE
   --------------------------------------------------------- */

/** Update every countdown readout currently in the DOM. Called every second via interval. */
function updateAllCountdowns() {
  document.querySelectorAll('[data-countdown]').forEach(el => {
    const target = new Date(el.dataset.datetime);
    const valueEl = el.querySelector('.cd-value');
    const now = new Date();
    const diff = target - now;

    el.classList.remove('is-today', 'is-past');

    if (diff <= 0) {
      // event has started/passed
      const elapsed = Math.abs(diff);
      if (elapsed < 2 * 60 * 60 * 1000) {
        valueEl.textContent = 'Happening now';
        el.classList.add('is-today');
      } else {
        valueEl.textContent = 'Event ended';
        el.classList.add('is-past');
      }
      return;
    }

    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    const secs = Math.floor((diff % 60000) / 1000);

    if (days === 0) el.classList.add('is-today');

    valueEl.textContent = days > 0
      ? `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`
      : `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  });
}

/* ---------------------------------------------------------
   9. CALENDAR VIEW
   --------------------------------------------------------- */

const PRIORITY_DOT_COLOR = { High: '#FF6B6B', Medium: '#FBBF24', Low: '#2DD4BF' };

/** Render the month calendar grid based on calendarCursor */
function renderCalendar() {
  const grid = document.getElementById('calendarGrid');
  const label = document.getElementById('calMonthLabel');
  const year = calendarCursor.getFullYear();
  const month = calendarCursor.getMonth();

  label.textContent = calendarCursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = new Date();

  // map date-string -> events on that day
  const eventsByDate = {};
  events.forEach(ev => {
    (eventsByDate[ev.date] = eventsByDate[ev.date] || []).push(ev);
  });

  let html = '';
  for (let i = 0; i < firstDay; i++) html += `<div class="cal-cell empty"></div>`;

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayEvents = eventsByDate[dateStr] || [];
    const isCurrentToday = today.getFullYear() === year && today.getMonth() === month && today.getDate() === day;

    html += `
      <div class="cal-cell ${isCurrentToday ? 'today' : ''}">
        <div class="cal-date">${day}</div>
        <div class="cal-dot-row">
          ${dayEvents.slice(0, 4).map(ev => `<span class="cal-dot" style="background:${PRIORITY_DOT_COLOR[ev.priority]}" title="${escapeHTML(ev.name)}"></span>`).join('')}
        </div>
        ${dayEvents[0] ? `<div class="cal-event-name">${escapeHTML(dayEvents[0].name)}</div>` : ''}
      </div>
    `;
  }

  grid.innerHTML = html;
}

/* ---------------------------------------------------------
   10. GALLERY
   --------------------------------------------------------- */

/** Render the featured Unsplash gallery and wire up "Plan one" quick-create buttons */
function renderGallery() {
  const grid = document.getElementById('galleryGrid');
  grid.innerHTML = GALLERY_ITEMS.map(item => `
    <div class="gallery-card fade-in">
      <img src="${item.img}" alt="${item.title}" loading="lazy" />
      <div class="gallery-overlay">
        <h4>${item.title}</h4>
        <span>${item.sub}</span>
        <button class="btn btn-primary" data-gallery-category="${item.category}">
          <i class="fa-solid fa-plus"></i> Plan one
        </button>
      </div>
    </div>
  `).join('');

  grid.querySelectorAll('[data-gallery-category]').forEach(btn => {
    btn.addEventListener('click', () => {
      openFormModal(null);
      document.getElementById('eventCategory').value = btn.dataset.galleryCategory;
    });
  });
}

/* ---------------------------------------------------------
   11. IMPORT / EXPORT
   --------------------------------------------------------- */

/** Export current events array as a downloadable JSON file */
function exportEvents() {
  if (events.length === 0) {
    showToast('No events to export yet.', 'warning');
    return;
  }
  const blob = new Blob([JSON.stringify(events, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `eventora-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Events exported successfully!', 'success');
}

/** Import events from a user-selected JSON file, merging with existing data */
function importEvents(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const imported = JSON.parse(e.target.result);
      if (!Array.isArray(imported)) throw new Error('Invalid format');

      // Basic shape validation + re-id to avoid collisions
      const cleaned = imported
        .filter(ev => ev && ev.name && ev.date)
        .map(ev => ({
          id: generateId(),
          name: ev.name,
          description: ev.description || '',
          date: ev.date,
          time: ev.time || '00:00',
          category: ev.category || 'Other',
          location: ev.location || '',
          priority: ev.priority || 'Medium',
          image: ev.image || CATEGORY_IMAGES[ev.category] || CATEGORY_IMAGES.Other,
          createdAt: Date.now()
        }));

      events = events.concat(cleaned);
      saveEvents();
      refreshAll();
      showToast(`Imported ${cleaned.length} event(s) successfully!`, 'success');
    } catch (err) {
      showToast('Could not import file — make sure it\'s a valid Eventora JSON export.', 'error');
    }
  };
  reader.readAsText(file);
}

/* ---------------------------------------------------------
   12. MISC UI — dark mode, sidebar, particles, clock, ripple
   --------------------------------------------------------- */

/** Toggle dark / light mode and persist preference */
function toggleDarkMode() {
  document.body.classList.toggle('light-mode');
  const isLight = document.body.classList.contains('light-mode');
  localStorage.setItem(THEME_KEY, isLight ? 'light' : 'dark');

  const icon = document.querySelector('#darkModeToggle i');
  icon.className = isLight ? 'fa-solid fa-sun' : 'fa-solid fa-moon';

  updateCharts(); // re-theme chart text/grid colors
}

/** Apply saved theme preference on load */
function applySavedTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'light') {
    document.body.classList.add('light-mode');
    document.querySelector('#darkModeToggle i').className = 'fa-solid fa-sun';
  }
}

/** Switch visible dashboard section (sidebar navigation) */
function switchSection(sectionId) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.getElementById(sectionId).classList.add('active');

  document.querySelectorAll('.nav-link').forEach(link => {
    link.classList.toggle('active', link.dataset.section === sectionId);
  });

  // Close mobile sidebar after navigating
  document.getElementById('sidebar').classList.remove('open');

  // Re-render section-specific content lazily
  if (sectionId === 'calendar') renderCalendar();
  if (sectionId === 'stats') updateCharts();

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/** Generate floating ambient particles in the background */
function createParticles() {
  const container = document.getElementById('particles');
  const count = window.innerWidth < 700 ? 18 : 35;
  let html = '';
  for (let i = 0; i < count; i++) {
    const size = Math.random() * 4 + 2;
    const left = Math.random() * 100;
    const duration = Math.random() * 14 + 10;
    const delay = Math.random() * 14;
    html += `<span class="particle" style="
      width:${size}px; height:${size}px; left:${left}%;
      animation-duration:${duration}s; animation-delay:${delay}s;
      bottom:-20px;"></span>`;
  }
  container.innerHTML = html;
}

/** Live ticking clock in the topbar */
function startClock() {
  const clockEl = document.getElementById('liveClock');
  function tick() {
    clockEl.textContent = new Date().toLocaleTimeString('en-US', { hour12: true });
  }
  tick();
  setInterval(tick, 1000);
}

/** Add a material-style ripple effect to any .btn on click */
function attachRippleEffect() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn');
    if (!btn) return;
    const ripple = document.createElement('span');
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    ripple.className = 'ripple';
    ripple.style.width = ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
    ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
    btn.appendChild(ripple);
    setTimeout(() => ripple.remove(), 650);
  });
}

/** Scroll-triggered fade-in reveal for elements with .fade-in using IntersectionObserver */
function initScrollAnimations() {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.style.animationPlayState = 'running';
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1 });

  document.querySelectorAll('.fade-in').forEach(el => observer.observe(el));
}

/* ---------------------------------------------------------
   13. REFRESH / INIT
   --------------------------------------------------------- */

/** Central refresh function — call after any data mutation */
function refreshAll() {
  renderEvents();
  renderRecent();
  updateStats();
  renderCalendar();
  if (document.getElementById('stats').classList.contains('active')) updateCharts();
}

function bindEventListeners() {
  // Sidebar navigation
  document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      switchSection(link.dataset.section);
    });
  });

  // Mobile sidebar toggle
  document.getElementById('sidebarToggle').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
  });

  // New event buttons
  document.getElementById('newEventBtn').addEventListener('click', () => openFormModal(null));
  document.getElementById('emptyCreateBtn').addEventListener('click', () => openFormModal(null));

  // Form modal
  document.getElementById('eventForm').addEventListener('submit', handleFormSubmit);
  document.getElementById('formClose').addEventListener('click', closeFormModal);
  document.getElementById('formCancel').addEventListener('click', closeFormModal);
  document.getElementById('formOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'formOverlay') closeFormModal();
  });

  // Confirm modal
  document.getElementById('confirmCancel').addEventListener('click', closeConfirmModal);
  document.getElementById('confirmOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'confirmOverlay') closeConfirmModal();
  });
  document.getElementById('confirmOk').addEventListener('click', () => {
    if (pendingDeleteId) deleteEvent(pendingDeleteId);
    closeConfirmModal();
  });

  // Search & filters
  document.getElementById('searchInput').addEventListener('input', debounce(renderEvents, 200));
  document.getElementById('filterCategory').addEventListener('change', renderEvents);
  document.getElementById('filterPriority').addEventListener('change', renderEvents);
  document.getElementById('filterStatus').addEventListener('change', renderEvents);
  document.getElementById('sortBy').addEventListener('change', renderEvents);
  document.getElementById('resetFilters').addEventListener('click', resetFilters);

  // Dark mode
  document.getElementById('darkModeToggle').addEventListener('click', toggleDarkMode);

  // Export / Import / Clear all
  document.getElementById('exportBtn').addEventListener('click', exportEvents);
  document.getElementById('importBtn').addEventListener('click', () => document.getElementById('importInput').click());
  document.getElementById('importInput').addEventListener('change', (e) => {
    if (e.target.files[0]) importEvents(e.target.files[0]);
    e.target.value = '';
  });
  document.getElementById('clearAllBtn').addEventListener('click', () => {
    if (events.length === 0) { showToast('Nothing to clear.', 'info'); return; }
    pendingDeleteId = 'ALL';
    document.getElementById('confirmMessage').textContent = `This will permanently delete all ${events.length} event(s). This action can't be undone.`;
    document.getElementById('confirmOverlay').classList.add('show');
  });

  // Override confirmOk behavior for "clear all" — checked via pendingDeleteId === 'ALL'
  document.getElementById('confirmOk').addEventListener('click', () => {
    if (pendingDeleteId === 'ALL') {
      events = [];
      favorites.clear();
      saveEvents();
      saveFavorites();
      refreshAll();
      showToast('All events cleared.', 'error');
      closeConfirmModal();
    }
  });

  // Calendar navigation
  document.getElementById('calPrev').addEventListener('click', () => {
    calendarCursor.setMonth(calendarCursor.getMonth() - 1);
    renderCalendar();
  });
  document.getElementById('calNext').addEventListener('click', () => {
    calendarCursor.setMonth(calendarCursor.getMonth() + 1);
    renderCalendar();
  });

  // Keyboard: Esc closes modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeFormModal();
      closeConfirmModal();
    }
  });
}

/** Seed a few sample events on first-ever run so the dashboard isn't empty */
function seedSampleEventsIfEmpty() {
  if (events.length > 0) return;
  const today = new Date();
  const fmt = (d) => d.toISOString().slice(0, 10);

  const plusDays = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return fmt(d); };

  events = [
    {
      id: generateId(), createdAt: Date.now() - 5000,
      name: 'Aarav & Diya Wedding', description: 'Reception ceremony at the garden hall — outdoor seating arranged.',
      date: plusDays(12), time: '18:30', category: 'Wedding', location: 'Taj Lands End, Mumbai',
      priority: 'High', image: CATEGORY_IMAGES.Wedding
    },
    {
      id: generateId(), createdAt: Date.now() - 4000,
      name: 'Indie Nights: Live Concert', description: 'Acoustic indie line-up featuring 4 local bands.',
      date: plusDays(5), time: '19:00', category: 'Concert', location: 'Phoenix Marketcity, Chennai',
      priority: 'Medium', image: CATEGORY_IMAGES.Concert
    },
    {
      id: generateId(), createdAt: Date.now() - 3000,
      name: 'DevSummit 2026', description: 'Annual developer conference — keynotes, workshops & networking.',
      date: plusDays(2), time: '09:00', category: 'Conference', location: 'IIT Madras Research Park',
      priority: 'High', image: CATEGORY_IMAGES.Conference
    },
    {
      id: generateId(), createdAt: Date.now() - 2000,
      name: "Kiara's 7th Birthday", description: 'Theme: under the sea! Cake cutting at 5 PM sharp.',
      date: fmt(today), time: '16:00', category: 'Birthday', location: 'Home — Besant Nagar',
      priority: 'Medium', image: CATEGORY_IMAGES.Birthday
    },
    {
      id: generateId(), createdAt: Date.now() - 1000,
      name: 'Backpackers Goa Meetup', description: 'Sunset meetup for solo travelers heading to Goa next month.',
      date: plusDays(20), time: '17:00', category: 'Travel', location: 'Baga Beach, Goa',
      priority: 'Low', image: CATEGORY_IMAGES.Travel
    },
    {
      id: generateId(), createdAt: Date.now(),
      name: 'Velocity College Fest', description: 'Three-day cultural fest with bands, stalls and competitions.',
      date: plusDays(-3), time: '10:00', category: 'Fest', location: 'SRM University Campus',
      priority: 'Medium', image: CATEGORY_IMAGES.Fest
    }
  ];
  saveEvents();
}

/** Application bootstrap */
function init() {
  events = loadEvents();
  favorites = loadFavorites();
  seedSampleEventsIfEmpty();

  applySavedTheme();
  bindEventListeners();
  attachRippleEffect();
  createParticles();
  startClock();
  initScrollAnimations();
  renderGallery();

  refreshAll();

  // Tick countdowns every second
  setInterval(updateAllCountdowns, 1000);

  // Re-evaluate statuses (upcoming/ongoing/completed can change as time passes) every 30s
  setInterval(refreshAll, 30000);

  // Hide loading screen once everything is ready
  setTimeout(() => {
    document.getElementById('loader').classList.add('hidden');
  }, 900);
}

document.addEventListener('DOMContentLoaded', init);