const state = {
  user: null,
  categories: [],
  adminCategories: [],
  currentView: 'home',
  lastCreatedCode: '',
};

const VALID_VIEWS = new Set(['home', 'categories', 'submit', 'track', 'auth', 'admin']);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(isoString) {
  if (!isoString) return '';
  const normalized = isoString.includes('T') ? isoString : isoString.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusBadgeClass(status) {
  switch (status) {
    case 'Submitted':
      return 'badge-submitted';
    case 'Under Review':
      return 'badge-review';
    case 'In Progress':
      return 'badge-progress';
    case 'Resolved':
      return 'badge-resolved';
    case 'Closed':
      return 'badge-closed';
    default:
      return 'badge-submitted';
  }
}

let toastTimer = null;
function showToast(message, variant = 'default') {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `toast ${variant === 'default' ? '' : variant}`;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
  }, 3200);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

// ========================
// NAVIGATION
// ========================
function navigateTo(view, updateHash = true) {
  const target = VALID_VIEWS.has(view) ? view : 'home';
  state.currentView = target;

  document.querySelectorAll('.view').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${target}`);
  });

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === target);
  });

  document.getElementById('nav-links').classList.remove('open');
  document.getElementById('mobile-menu-btn').setAttribute('aria-expanded', 'false');

  if (updateHash && window.location.hash !== `#${target}`) {
    window.location.hash = target;
  }

  if (target === 'home') {
    loadStats();
    loadHomeSubmissions();
  } else if (target === 'categories') {
    loadCategories();
  } else if (target === 'submit') {
    renderSubmitAuthState();
  } else if (target === 'track') {
    loadMySubmissions();
  } else if (target === 'admin') {
    loadAdminView();
  }
}

// ========================
// AUTHENTICATION UI
// ========================
async function refreshCurrentUser() {
  const data = await api('/api/auth/me');
  state.user = data.user;
  renderNavAuth();
  renderSubmitAuthState();
}

function renderNavAuth() {
  const container = document.getElementById('nav-auth-area');
  if (!state.user) {
    container.innerHTML = `
      <button type="button" class="btn btn-outline btn-sm" data-nav="auth">
        Login / Register
      </button>
    `;
    return;
  }

  const roleClass = state.user.role === 'admin' ? 'role-tag admin' : 'role-tag';
  container.innerHTML = `
    <span class="user-pill">
      <span>${escapeHtml(state.user.name)}</span>
      <span class="${roleClass}">${escapeHtml(state.user.role)}</span>
    </span>
    <button type="button" class="btn btn-outline btn-sm" id="logout-btn">Logout</button>
  `;

  document.getElementById('logout-btn').addEventListener('click', handleLogout);
}

async function handleLogout() {
  try {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    renderNavAuth();
    renderSubmitAuthState();
    showToast('Signed out successfully.', 'success');
    if (state.currentView === 'admin') {
      loadAdminView();
    } else if (state.currentView === 'track') {
      loadMySubmissions();
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function setAuthTab(tab) {
  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.authTab === tab);
  });
  document.getElementById('login-form').classList.toggle('hidden', tab !== 'login');
  document.getElementById('register-form').classList.toggle('hidden', tab !== 'register');
}

// ========================
// STATS & CATEGORIES
// ========================
async function loadStats() {
  try {
    const stats = await api('/api/stats');
    document.getElementById('stat-total').textContent = stats.total;
    document.getElementById('stat-in-progress').textContent = stats.inProgress;
    document.getElementById('stat-resolved').textContent = stats.resolved;
    document.getElementById('stat-citizens').textContent = stats.citizens;
    return stats;
  } catch (err) {
    showToast(err.message, 'error');
    return null;
  }
}

async function loadCategories() {
  try {
    const { categories } = await api('/api/categories');
    state.categories = categories;
    populateCategorySelects(categories);
    renderCategoriesGrid(categories);
    return categories;
  } catch (err) {
    showToast(err.message, 'error');
    return [];
  }
}

function populateCategorySelects(categories) {
  const selectConfigs = [
    { id: 'home-filter-category', placeholder: 'All Categories' },
    { id: 'admin-filter-category', placeholder: 'All Categories' },
    { id: 'submit-category', placeholder: 'Choose a category...' },
  ];

  for (const cfg of selectConfigs) {
    const select = document.getElementById(cfg.id);
    if (!select) continue;
    const prevValue = select.value;
    select.innerHTML = `<option value="">${cfg.placeholder}</option>`;
    for (const cat of categories) {
      const opt = document.createElement('option');
      opt.value = String(cat.id);
      opt.textContent = `${cat.icon} ${cat.name}`;
      select.appendChild(opt);
    }
    if (prevValue && categories.some((c) => String(c.id) === prevValue)) {
      select.value = prevValue;
    }
  }
}

function renderCategoriesGrid(categories) {
  const grid = document.getElementById('categories-grid');
  if (!categories.length) {
    grid.innerHTML = '<div class="empty-state">No active civic categories found.</div>';
    return;
  }

  grid.innerHTML = categories
    .map(
      (cat) => `
      <article class="category-card" style="--cat-color: ${escapeHtml(cat.color)}">
        <div class="cat-header">
          <div class="cat-icon" aria-hidden="true">${escapeHtml(cat.icon)}</div>
          <div>
            <h3>${escapeHtml(cat.name)}</h3>
            <small>${escapeHtml(cat.department)}</small>
          </div>
        </div>
        <p class="muted">${escapeHtml(cat.description)}</p>
        <div class="cat-stats">
          <span><strong>${cat.total_submissions}</strong> Total</span>
          <span><strong>${cat.open_submissions}</strong> Open</span>
          <span><strong>${cat.resolved_submissions}</strong> Resolved</span>
        </div>
        <div class="cat-actions">
          <button
            type="button"
            class="btn btn-primary btn-sm report-cat-btn"
            data-cat-id="${cat.id}"
          >
            Report Here
          </button>
          <button
            type="button"
            class="btn btn-outline btn-sm filter-cat-btn"
            data-cat-id="${cat.id}"
          >
            View Reports
          </button>
        </div>
      </article>
    `
    )
    .join('');

  grid.querySelectorAll('.report-cat-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('submit-category').value = btn.dataset.catId;
      navigateTo('submit');
    });
  });

  grid.querySelectorAll('.filter-cat-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('home-filter-category').value = btn.dataset.catId;
      navigateTo('home');
    });
  });
}

// ========================
// HOME SUBMISSIONS FEED
// ========================
async function loadHomeSubmissions() {
  const listEl = document.getElementById('home-submissions-list');
  const params = new URLSearchParams();
  const search = document.getElementById('home-search').value.trim();
  const type = document.getElementById('home-filter-type').value;
  const categoryId = document.getElementById('home-filter-category').value;
  const status = document.getElementById('home-filter-status').value;

  if (search) params.set('search', search);
  if (type) params.set('type', type);
  if (categoryId) params.set('category_id', categoryId);
  if (status) params.set('status', status);

  try {
    const query = params.toString();
    const { submissions } = await api(`/api/submissions${query ? `?${query}` : ''}`);
    if (!submissions.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          No complaints or suggestions match your filters. Try resetting filters or submitting a new report!
        </div>
      `;
      return;
    }

    listEl.innerHTML = submissions
      .map(
        (item) => `
        <article class="issue-card">
          <div class="card-top">
            <span class="tracking-pill">${escapeHtml(item.tracking_code)}</span>
            <div style="display:flex; gap:0.35rem; align-items:center;">
              <span class="badge ${item.type === 'complaint' ? 'badge-complaint' : 'badge-suggestion'}">
                ${item.type === 'complaint' ? 'Complaint' : 'Suggestion'}
              </span>
              <span class="badge ${statusBadgeClass(item.status)}">
                ${escapeHtml(item.status)}
              </span>
            </div>
          </div>

          <h3 class="issue-title">${escapeHtml(item.title)}</h3>
          <p class="issue-desc">${escapeHtml(item.description)}</p>

          <div class="issue-meta">
            <span>${escapeHtml(item.category_icon)} ${escapeHtml(item.category_name)}</span>
            <span>📍 ${escapeHtml(item.location)}</span>
            <span class="priority-dot priority-${escapeHtml(item.priority)}">
              ● ${escapeHtml(item.priority)} priority
            </span>
          </div>

          ${
            item.admin_remark
              ? `<div class="remark-preview"><strong>Official Remark:</strong> ${escapeHtml(
                  item.admin_remark
                )}</div>`
              : ''
          }

          <div class="card-footer">
            <button
              type="button"
              class="btn btn-outline btn-sm upvote-btn"
              data-id="${item.id}"
            >
              👍 Support (<span class="upvote-count">${item.upvotes}</span>)
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm track-btn"
              data-code="${escapeHtml(item.tracking_code)}"
            >
              Track Timeline →
            </button>
          </div>
        </article>
      `
      )
      .join('');

    listEl.querySelectorAll('.upvote-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const updated = await api(`/api/submissions/${btn.dataset.id}/upvote`, {
            method: 'POST',
          });
          btn.querySelector('.upvote-count').textContent = updated.upvotes;
          showToast('Thank you for supporting this civic report!', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    listEl.querySelectorAll('.track-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        openTrackingForCode(btn.dataset.code);
      });
    });
  } catch (err) {
    listEl.innerHTML = `<div class="form-error">${escapeHtml(err.message)}</div>`;
  }
}

// ========================
// SUBMIT FORM
// ========================
function renderSubmitAuthState() {
  const banner = document.getElementById('submit-auth-banner');
  const guestFields = document.getElementById('guest-contact-fields');
  const nameInput = document.getElementById('submit-citizen-name');
  const emailInput = document.getElementById('submit-citizen-email');

  if (state.user) {
    banner.innerHTML = `
      <span>
        Submitting as <strong>${escapeHtml(state.user.name)}</strong> (${escapeHtml(state.user.email)}).
        Your report will automatically appear in <em>My Submitted Reports</em>.
      </span>
    `;
    guestFields.classList.add('hidden');
    nameInput.required = false;
    emailInput.required = false;
  } else {
    banner.innerHTML = `
      <span>
        Submitting as guest. Log in to keep all your reports synced to your citizen account.
      </span>
      <button type="button" class="btn btn-outline btn-sm" data-nav="auth">
        Login / Register
      </button>
    `;
    guestFields.classList.remove('hidden');
    nameInput.required = true;
    emailInput.required = true;
  }
}

function setSubmitType(type) {
  document.getElementById('submit-type').value = type;
  document.getElementById('type-btn-complaint').classList.toggle('active', type === 'complaint');
  document
    .getElementById('type-btn-suggestion')
    .classList.toggle('active', type === 'suggestion');
}

// ========================
// TRACKING & MY SUBMISSIONS
// ========================
async function openTrackingForCode(code) {
  document.getElementById('track-code-input').value = code;
  navigateTo('track');
  await lookupTrackingCode(code);
}

async function lookupTrackingCode(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  const resultEl = document.getElementById('track-result');
  if (!code) return;

  resultEl.innerHTML = '<p class="muted">Searching tracking records...</p>';
  try {
    const { submission, history } = await api(
      `/api/submissions/track/${encodeURIComponent(code)}`
    );
    resultEl.innerHTML = `
      <div class="track-detail-card">
        <div class="card-top" style="margin-bottom:0.7rem;">
          <span class="tracking-pill">${escapeHtml(submission.tracking_code)}</span>
          <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
            <span class="badge ${
              submission.type === 'complaint' ? 'badge-complaint' : 'badge-suggestion'
            }">
              ${submission.type === 'complaint' ? 'Complaint' : 'Suggestion'}
            </span>
            <span class="badge ${statusBadgeClass(submission.status)}">
              ${escapeHtml(submission.status)}
            </span>
          </div>
        </div>

        <h3 style="margin:0 0 0.45rem;">${escapeHtml(submission.title)}</h3>
        <p style="margin:0 0 0.8rem;">${escapeHtml(submission.description)}</p>

        <div class="issue-meta" style="margin-bottom:0.8rem;">
          <span>${escapeHtml(submission.category_icon)} ${escapeHtml(submission.category_name)} (${escapeHtml(submission.department)})</span>
          <span>📍 ${escapeHtml(submission.location)}</span>
          <span>👤 ${escapeHtml(submission.citizen_name)}</span>
          <span>🕒 Submitted ${escapeHtml(formatDate(submission.created_at))}</span>
        </div>

        ${
          submission.admin_remark
            ? `<div class="remark-preview" style="margin-bottom:1rem;">
                <strong>Latest Official Remark:</strong> ${escapeHtml(submission.admin_remark)}
              </div>`
            : ''
        }

        <h4 style="margin:0.8rem 0 0.4rem;">Status History Timeline</h4>
        <ul class="timeline">
          ${history
            .map(
              (entry) => `
            <li>
              <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap;">
                <span class="badge ${statusBadgeClass(entry.status)}">${escapeHtml(entry.status)}</span>
                <small class="muted">${escapeHtml(formatDate(entry.created_at))} · by ${escapeHtml(entry.changed_by)}</small>
              </div>
              <div style="margin-top:0.25rem;">${escapeHtml(entry.note)}</div>
            </li>
          `
            )
            .join('')}
        </ul>
      </div>
    `;
  } catch (err) {
    resultEl.innerHTML = `<div class="form-error">${escapeHtml(err.message)}</div>`;
  }
}

async function loadMySubmissions() {
  const container = document.getElementById('my-submissions-body');
  if (!state.user) {
    container.innerHTML = `
      <div class="empty-state">
        <p style="margin-top:0;">Log in with your citizen account to view all your submitted complaints and suggestions.</p>
        <button type="button" class="btn btn-primary btn-sm" data-nav="auth">
          Login / Register
        </button>
      </div>
    `;
    return;
  }

  try {
    const { submissions } = await api('/api/submissions?mine=true');
    if (!submissions.length) {
      container.innerHTML = `
        <div class="empty-state">
          You have not submitted any complaints or suggestions yet.
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="admin-list">
        ${submissions
          .map(
            (s) => `
          <div class="admin-cat-row" style="flex-wrap:wrap;">
            <div>
              <span class="tracking-pill">${escapeHtml(s.tracking_code)}</span>
              <strong style="margin-left:0.4rem;">${escapeHtml(s.title)}</strong>
              <div class="muted" style="font-size:0.84rem; margin-top:0.2rem;">
                ${escapeHtml(s.category_icon)} ${escapeHtml(s.category_name)} · 📍 ${escapeHtml(s.location)}
              </div>
            </div>
            <div style="display:flex; gap:0.5rem; align-items:center;">
              <span class="badge ${statusBadgeClass(s.status)}">${escapeHtml(s.status)}</span>
              <button
                type="button"
                class="btn btn-outline btn-sm my-track-btn"
                data-code="${escapeHtml(s.tracking_code)}"
              >
                View Timeline
              </button>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    container.querySelectorAll('.my-track-btn').forEach((btn) => {
      btn.addEventListener('click', () => lookupTrackingCode(btn.dataset.code));
    });
  } catch (err) {
    container.innerHTML = `<div class="form-error">${escapeHtml(err.message)}</div>`;
  }
}

// ========================
// ADMIN DASHBOARD
// ========================
async function loadAdminView() {
  const gate = document.getElementById('admin-gate');
  const content = document.getElementById('admin-content');

  if (!state.user || state.user.role !== 'admin') {
    gate.classList.remove('hidden');
    content.classList.add('hidden');
    return;
  }

  gate.classList.add('hidden');
  content.classList.remove('hidden');

  await Promise.all([loadAdminStats(), loadAdminSubmissions(), loadAdminCategories()]);
}

async function loadAdminStats() {
  const kpisEl = document.getElementById('admin-kpis');
  const stats = await loadStats();
  if (!stats) return;

  kpisEl.innerHTML = `
    <div class="kpi-box"><span>Total Submissions</span><strong>${stats.total}</strong></div>
    <div class="kpi-box"><span>Submitted (New)</span><strong>${stats.submitted}</strong></div>
    <div class="kpi-box"><span>Under Review</span><strong>${stats.underReview}</strong></div>
    <div class="kpi-box"><span>In Progress</span><strong>${stats.inProgress}</strong></div>
    <div class="kpi-box"><span>Resolved / Closed</span><strong>${stats.resolved}</strong></div>
  `;
}

async function loadAdminSubmissions() {
  const listEl = document.getElementById('admin-submissions-list');
  const params = new URLSearchParams();
  const search = document.getElementById('admin-search').value.trim();
  const type = document.getElementById('admin-filter-type').value;
  const categoryId = document.getElementById('admin-filter-category').value;
  const status = document.getElementById('admin-filter-status').value;

  if (search) params.set('search', search);
  if (type) params.set('type', type);
  if (categoryId) params.set('category_id', categoryId);
  if (status) params.set('status', status);

  try {
    const query = params.toString();
    const { submissions } = await api(`/api/submissions${query ? `?${query}` : ''}`);
    if (!submissions.length) {
      listEl.innerHTML = '<div class="empty-state">No submissions match the selected filters.</div>';
      return;
    }

    const statuses = ['Submitted', 'Under Review', 'In Progress', 'Resolved', 'Closed'];
    const priorities = ['low', 'medium', 'high'];

    listEl.innerHTML = submissions
      .map(
        (s) => `
      <div class="admin-item" data-id="${s.id}">
        <div class="card-top">
          <div>
            <span class="tracking-pill">${escapeHtml(s.tracking_code)}</span>
            <strong style="margin-left:0.45rem;">${escapeHtml(s.title)}</strong>
          </div>
          <div style="display:flex; gap:0.4rem; align-items:center;">
            <span class="badge ${s.type === 'complaint' ? 'badge-complaint' : 'badge-suggestion'}">
              ${escapeHtml(s.type)}
            </span>
            <span class="badge ${statusBadgeClass(s.status)}">${escapeHtml(s.status)}</span>
          </div>
        </div>

        <div class="issue-meta">
          <span>${escapeHtml(s.category_icon)} ${escapeHtml(s.category_name)}</span>
          <span>📍 ${escapeHtml(s.location)}</span>
          <span>👤 ${escapeHtml(s.citizen_name)} (${escapeHtml(s.citizen_email)})</span>
          <span>👍 ${s.upvotes} supports</span>
        </div>

        <p style="margin:0; font-size:0.92rem;">${escapeHtml(s.description)}</p>

        <div class="admin-controls">
          <select class="admin-status-select" aria-label="Status">
            ${statuses
              .map(
                (st) =>
                  `<option value="${st}" ${s.status === st ? 'selected' : ''}>${st}</option>`
              )
              .join('')}
          </select>

          <select class="admin-priority-select" aria-label="Priority">
            ${priorities
              .map(
                (pr) =>
                  `<option value="${pr}" ${s.priority === pr ? 'selected' : ''}>Priority: ${pr}</option>`
              )
              .join('')}
          </select>

          <input
            type="text"
            class="admin-remark-input"
            value="${escapeHtml(s.admin_remark)}"
            placeholder="Official department remark..."
            aria-label="Official remark"
          />

          <button type="button" class="btn btn-primary btn-sm admin-save-btn">Save Update</button>
          <button type="button" class="btn btn-danger btn-sm admin-delete-btn">Delete</button>
        </div>
      </div>
    `
      )
      .join('');

    listEl.querySelectorAll('.admin-item').forEach((row) => {
      const id = row.dataset.id;
      const saveBtn = row.querySelector('.admin-save-btn');
      const deleteBtn = row.querySelector('.admin-delete-btn');

      saveBtn.addEventListener('click', async () => {
        const statusVal = row.querySelector('.admin-status-select').value;
        const priorityVal = row.querySelector('.admin-priority-select').value;
        const remarkVal = row.querySelector('.admin-remark-input').value;

        saveBtn.disabled = true;
        try {
          await api(`/api/submissions/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: statusVal,
              priority: priorityVal,
              admin_remark: remarkVal,
            }),
          });
          showToast('Submission updated and history recorded.', 'success');
          await Promise.all([loadAdminStats(), loadAdminSubmissions()]);
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          saveBtn.disabled = false;
        }
      });

      deleteBtn.addEventListener('click', async () => {
        if (!window.confirm('Delete this submission permanently?')) return;
        deleteBtn.disabled = true;
        try {
          await api(`/api/submissions/${id}`, { method: 'DELETE' });
          showToast('Submission deleted.', 'success');
          await Promise.all([loadAdminStats(), loadAdminSubmissions(), loadCategories()]);
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          deleteBtn.disabled = false;
        }
      });
    });
  } catch (err) {
    listEl.innerHTML = `<div class="form-error">${escapeHtml(err.message)}</div>`;
  }
}

async function loadAdminCategories() {
  const container = document.getElementById('admin-categories-list');
  try {
    const { categories } = await api('/api/categories?all=true');
    state.adminCategories = categories;
    container.innerHTML = categories
      .map(
        (cat) => `
      <div class="admin-cat-row">
        <div>
          <strong>${escapeHtml(cat.icon)} ${escapeHtml(cat.name)}</strong>
          <div class="muted" style="font-size:0.82rem;">
            ${escapeHtml(cat.department)} · ${cat.total_submissions} reports
          </div>
        </div>
        <button
          type="button"
          class="btn btn-sm ${cat.is_active ? 'btn-outline' : 'btn-secondary'} toggle-cat-btn"
          data-id="${cat.id}"
          data-active="${cat.is_active ? '1' : '0'}"
        >
          ${cat.is_active ? 'Active (Disable)' : 'Disabled (Enable)'}
        </button>
      </div>
    `
      )
      .join('');

    container.querySelectorAll('.toggle-cat-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextActive = btn.dataset.active !== '1';
        try {
          await api(`/api/categories/${btn.dataset.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ is_active: nextActive }),
          });
          showToast('Category updated.', 'success');
          await Promise.all([loadAdminCategories(), loadCategories()]);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="form-error">${escapeHtml(err.message)}</div>`;
  }
}

// ========================
// EVENT WIRING & BOOTSTRAP
// ========================
function wireEvents() {
  // Global delegated click handler for [data-nav]
  document.addEventListener('click', (event) => {
    const navTrigger = event.target.closest('[data-nav]');
    if (navTrigger) {
      navigateTo(navTrigger.dataset.nav);
    }
  });

  // Mobile nav toggle
  const mobileBtn = document.getElementById('mobile-menu-btn');
  mobileBtn.addEventListener('click', () => {
    const navLinks = document.getElementById('nav-links');
    const isOpen = navLinks.classList.toggle('open');
    mobileBtn.setAttribute('aria-expanded', String(isOpen));
  });

  // Home filters
  ['home-search', 'home-filter-type', 'home-filter-category', 'home-filter-status'].forEach(
    (id) => {
      const el = document.getElementById(id);
      const evtName = el.tagName === 'INPUT' ? 'input' : 'change';
      el.addEventListener(evtName, loadHomeSubmissions);
    }
  );

  document.getElementById('home-reset-filters').addEventListener('click', () => {
    document.getElementById('home-search').value = '';
    document.getElementById('home-filter-type').value = '';
    document.getElementById('home-filter-category').value = '';
    document.getElementById('home-filter-status').value = '';
    loadHomeSubmissions();
  });

  // Submit type segmented buttons
  document.getElementById('type-btn-complaint').addEventListener('click', () => {
    setSubmitType('complaint');
  });
  document.getElementById('type-btn-suggestion').addEventListener('click', () => {
    setSubmitType('suggestion');
  });

  // Submit form
  document.getElementById('submit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('submit-error');
    const submitBtn = document.getElementById('submit-btn');
    errEl.classList.add('hidden');
    submitBtn.disabled = true;

    const payload = {
      type: document.getElementById('submit-type').value,
      category_id: Number(document.getElementById('submit-category').value),
      priority: document.getElementById('submit-priority').value,
      title: document.getElementById('submit-title').value,
      location: document.getElementById('submit-location').value,
      description: document.getElementById('submit-description').value,
      citizen_name: document.getElementById('submit-citizen-name').value,
      citizen_email: document.getElementById('submit-citizen-email').value,
    };

    try {
      const { submission } = await api('/api/submissions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      state.lastCreatedCode = submission.tracking_code;
      document.getElementById('created-tracking-code').textContent = submission.tracking_code;
      document.getElementById('submit-confirmation').classList.remove('hidden');
      document.getElementById('submit-form').reset();
      setSubmitType('complaint');
      showToast(`Submitted! Tracking code: ${submission.tracking_code}`, 'success');
      await Promise.all([loadStats(), loadCategories()]);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('submit-reset-btn').addEventListener('click', () => {
    document.getElementById('submit-error').classList.add('hidden');
    setSubmitType('complaint');
  });

  document.getElementById('copy-tracking-btn').addEventListener('click', async () => {
    if (!state.lastCreatedCode) return;
    try {
      await navigator.clipboard.writeText(state.lastCreatedCode);
      showToast('Tracking code copied to clipboard!', 'success');
    } catch {
      showToast(`Your tracking code is ${state.lastCreatedCode}`);
    }
  });

  document.getElementById('track-created-btn').addEventListener('click', () => {
    if (state.lastCreatedCode) {
      openTrackingForCode(state.lastCreatedCode);
    }
  });

  // Track form & sample chips
  document.getElementById('track-form').addEventListener('submit', (e) => {
    e.preventDefault();
    lookupTrackingCode(document.getElementById('track-code-input').value);
  });

  document.querySelectorAll('[data-track-sample]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = btn.dataset.trackSample;
      document.getElementById('track-code-input').value = code;
      lookupTrackingCode(code);
    });
  });

  document.getElementById('refresh-my-submissions').addEventListener('click', loadMySubmissions);

  // Auth tabs & forms
  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.addEventListener('click', () => setAuthTab(btn.dataset.authTab));
  });

  document.getElementById('demo-citizen-btn').addEventListener('click', () => {
    document.getElementById('login-email').value = 'citizen@civicvoice.local';
    document.getElementById('login-password').value = 'Citizen@123';
  });

  document.getElementById('demo-admin-btn').addEventListener('click', () => {
    document.getElementById('login-email').value = 'admin@civicvoice.local';
    document.getElementById('login-password').value = 'Admin@123';
  });

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('login-error');
    errEl.classList.add('hidden');

    try {
      const { user } = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('login-email').value,
          password: document.getElementById('login-password').value,
        }),
      });
      state.user = user;
      renderNavAuth();
      renderSubmitAuthState();
      showToast(`Welcome back, ${user.name}!`, 'success');
      navigateTo(user.role === 'admin' ? 'admin' : 'home');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('register-error');
    errEl.classList.add('hidden');

    try {
      const { user } = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('reg-name').value,
          email: document.getElementById('reg-email').value,
          phone: document.getElementById('reg-phone').value,
          neighborhood: document.getElementById('reg-neighborhood').value,
          password: document.getElementById('reg-password').value,
        }),
      });
      state.user = user;
      renderNavAuth();
      renderSubmitAuthState();
      document.getElementById('register-form').reset();
      showToast(`Account created! Welcome, ${user.name}.`, 'success');
      navigateTo('home');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // Admin quick login & filters
  document.getElementById('quick-admin-login-btn').addEventListener('click', async () => {
    try {
      const { user } = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: 'admin@civicvoice.local',
          password: 'Admin@123',
        }),
      });
      state.user = user;
      renderNavAuth();
      renderSubmitAuthState();
      showToast('Signed in as Civic Admin.', 'success');
      loadAdminView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('admin-refresh-btn').addEventListener('click', loadAdminView);

  ['admin-search', 'admin-filter-type', 'admin-filter-category', 'admin-filter-status'].forEach(
    (id) => {
      const el = document.getElementById(id);
      const evtName = el.tagName === 'INPUT' ? 'input' : 'change';
      el.addEventListener(evtName, loadAdminSubmissions);
    }
  );

  document.getElementById('admin-category-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('admin-cat-error');
    errEl.classList.add('hidden');

    try {
      await api('/api/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('cat-name').value,
          department: document.getElementById('cat-dept').value,
          icon: document.getElementById('cat-icon').value,
          color: document.getElementById('cat-color').value,
          description: document.getElementById('cat-desc').value,
        }),
      });
      document.getElementById('admin-category-form').reset();
      document.getElementById('cat-icon').value = '📚';
      document.getElementById('cat-color').value = '#2563eb';
      showToast('Civic category added.', 'success');
      await Promise.all([loadAdminCategories(), loadCategories()]);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  window.addEventListener('hashchange', () => {
    const hashView = window.location.hash.replace(/^#/, '');
    if (VALID_VIEWS.has(hashView)) {
      navigateTo(hashView, false);
    }
  });
}

async function init() {
  wireEvents();
  await Promise.all([refreshCurrentUser(), loadCategories()]);

  const initialHash = window.location.hash.replace(/^#/, '');
  navigateTo(VALID_VIEWS.has(initialHash) ? initialHash : 'home', false);
}

init().catch((err) => {
  showToast(`Startup error: ${err.message}`, 'error');
});
