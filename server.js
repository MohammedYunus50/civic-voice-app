const path = require('node:path');
const express = require('express');
const { initDatabase, generateTrackingCode } = require('./db');
const {
  hashPassword,
  verifyPassword,
  createSessionToken,
  createAuthMiddleware,
  setSessionCookie,
  clearSessionCookie,
} = require('./auth');

const PORT = Number(process.env.PORT) || 3000;
const VALID_TYPES = new Set(['complaint', 'suggestion']);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);
const VALID_STATUSES = new Set([
  'Submitted',
  'Under Review',
  'In Progress',
  'Resolved',
  'Closed',
]);

const db = initDatabase();
const { attachUser, requireAuth, requireAdmin } = createAuthMiddleware(db);

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(attachUser);
app.use(express.static(path.join(__dirname, 'public')));

// Helper to fetch full submission row with category info
const SUBMISSION_SELECT = `
  SELECT
    s.id,
    s.tracking_code,
    s.user_id,
    s.citizen_name,
    s.citizen_email,
    s.type,
    s.category_id,
    c.name AS category_name,
    c.slug AS category_slug,
    c.icon AS category_icon,
    c.color AS category_color,
    c.department AS department,
    s.title,
    s.description,
    s.location,
    s.priority,
    s.status,
    s.admin_remark,
    s.upvotes,
    s.created_at,
    s.updated_at
  FROM submissions s
  JOIN categories c ON c.id = s.category_id
`;

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    neighborhood: user.neighborhood,
    role: user.role,
    created_at: user.created_at,
  };
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'Civic Voice API', database: 'sqlite' });
});

// ========================
// AUTHENTICATION ROUTES
// ========================
app.get('/api/auth/me', (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

app.post('/api/auth/register', (req, res) => {
  const { name, email, password, phone = '', neighborhood = '' } = req.body || {};

  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Full name is required.' });
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
    return res.status(400).json({ error: 'A valid email address is required.' });
  }
  if (!password || String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const passwordHash = hashPassword(String(password));
  const result = db
    .prepare(
      `INSERT INTO users (name, email, password_hash, phone, neighborhood, role)
       VALUES (?, ?, ?, ?, ?, 'citizen')`
    )
    .run(
      String(name).trim(),
      normalizedEmail,
      passwordHash,
      String(phone).trim(),
      String(neighborhood).trim()
    );

  const user = db
    .prepare('SELECT id, name, email, phone, neighborhood, role, created_at FROM users WHERE id = ?')
    .get(Number(result.lastInsertRowid));

  const token = createSessionToken(user);
  setSessionCookie(res, token);
  res.status(201).json({ user: sanitizeUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);
  if (!user || !verifyPassword(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const token = createSessionToken(user);
  setSessionCookie(res, token);
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

// ========================
// STATS & CATEGORIES
// ========================
app.get('/api/stats', (_req, res) => {
  const counts = db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN type = 'complaint' THEN 1 ELSE 0 END) AS complaints,
        SUM(CASE WHEN type = 'suggestion' THEN 1 ELSE 0 END) AS suggestions,
        SUM(CASE WHEN status = 'Submitted' THEN 1 ELSE 0 END) AS submitted,
        SUM(CASE WHEN status = 'Under Review' THEN 1 ELSE 0 END) AS underReview,
        SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS inProgress,
        SUM(CASE WHEN status IN ('Resolved', 'Closed') THEN 1 ELSE 0 END) AS resolved
      FROM submissions
    `)
    .get();

  const citizens = db
    .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'citizen'")
    .get().count;

  const activeCategories = db
    .prepare('SELECT COUNT(*) AS count FROM categories WHERE is_active = 1')
    .get().count;

  res.json({
    total: counts.total || 0,
    complaints: counts.complaints || 0,
    suggestions: counts.suggestions || 0,
    submitted: counts.submitted || 0,
    underReview: counts.underReview || 0,
    inProgress: counts.inProgress || 0,
    resolved: counts.resolved || 0,
    citizens: citizens || 0,
    activeCategories: activeCategories || 0,
  });
});

app.get('/api/categories', (req, res) => {
  const includeInactive = req.query.all === 'true' && req.user?.role === 'admin';
  const whereClause = includeInactive ? '' : 'WHERE c.is_active = 1';

  const rows = db
    .prepare(`
      SELECT
        c.id,
        c.name,
        c.slug,
        c.description,
        c.department,
        c.icon,
        c.color,
        c.is_active,
        COUNT(s.id) AS total_submissions,
        SUM(CASE WHEN s.status IN ('Submitted', 'Under Review', 'In Progress') THEN 1 ELSE 0 END) AS open_submissions,
        SUM(CASE WHEN s.status IN ('Resolved', 'Closed') THEN 1 ELSE 0 END) AS resolved_submissions
      FROM categories c
      LEFT JOIN submissions s ON s.category_id = c.id
      ${whereClause}
      GROUP BY c.id
      ORDER BY c.id ASC
    `)
    .all();

  res.json({ categories: rows });
});

app.post('/api/categories', requireAdmin, (req, res) => {
  const {
    name,
    description,
    department,
    icon = '🏛️',
    color = '#2563eb',
  } = req.body || {};

  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Category name is required.' });
  }
  if (!description || !String(description).trim()) {
    return res.status(400).json({ error: 'Category description is required.' });
  }
  if (!department || !String(department).trim()) {
    return res.status(400).json({ error: 'Responsible department is required.' });
  }

  const cleanName = String(name).trim();
  const slug = slugify(cleanName);
  const existing = db
    .prepare('SELECT id FROM categories WHERE name = ? OR slug = ?')
    .get(cleanName, slug);
  if (existing) {
    return res.status(409).json({ error: 'A category with this name already exists.' });
  }

  const result = db
    .prepare(
      `INSERT INTO categories (name, slug, description, department, icon, color)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      cleanName,
      slug,
      String(description).trim(),
      String(department).trim(),
      String(icon).trim() || '🏛️',
      String(color).trim() || '#2563eb'
    );

  const category = db
    .prepare('SELECT * FROM categories WHERE id = ?')
    .get(Number(result.lastInsertRowid));
  res.status(201).json({ category });
});

app.patch('/api/categories/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Category not found.' });
  }

  const isActive =
    typeof req.body?.is_active === 'boolean'
      ? req.body.is_active
        ? 1
        : 0
      : existing.is_active;

  db.prepare('UPDATE categories SET is_active = ? WHERE id = ?').run(isActive, id);
  const updated = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  res.json({ category: updated });
});

// ========================
// SUBMISSIONS & TRACKING
// ========================
app.get('/api/submissions', (req, res) => {
  const { type, category_id, status, search, mine } = req.query;

  const conditions = [];
  const params = [];

  if (type && VALID_TYPES.has(String(type))) {
    conditions.push('s.type = ?');
    params.push(String(type));
  }
  if (category_id && Number(category_id) > 0) {
    conditions.push('s.category_id = ?');
    params.push(Number(category_id));
  }
  if (status && VALID_STATUSES.has(String(status))) {
    conditions.push('s.status = ?');
    params.push(String(status));
  }
  if (mine === 'true') {
    if (!req.user) {
      return res.status(401).json({ error: 'Log in to view your personal submissions.' });
    }
    conditions.push('(s.user_id = ? OR LOWER(s.citizen_email) = LOWER(?))');
    params.push(req.user.id, req.user.email);
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    conditions.push(
      '(s.tracking_code LIKE ? OR s.title LIKE ? OR s.description LIKE ? OR s.location LIKE ?)'
    );
    params.push(q, q, q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(`${SUBMISSION_SELECT} ${where} ORDER BY s.created_at DESC, s.id DESC`)
    .all(...params);

  res.json({ submissions: rows });
});

app.get('/api/submissions/track/:code', (req, res) => {
  const rawCode = String(req.params.code || '').trim().toUpperCase();
  if (!rawCode) {
    return res.status(400).json({ error: 'Tracking code is required.' });
  }

  const submission = db
    .prepare(`${SUBMISSION_SELECT} WHERE UPPER(s.tracking_code) = ?`)
    .get(rawCode);

  if (!submission) {
    return res.status(404).json({
      error: `No complaint or suggestion found with tracking code "${rawCode}".`,
    });
  }

  const history = db
    .prepare(
      'SELECT id, status, note, changed_by, created_at FROM status_history WHERE submission_id = ? ORDER BY id ASC'
    )
    .all(submission.id);

  res.json({ submission, history });
});

app.get('/api/submissions/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid submission ID.' });
  }

  const submission = db.prepare(`${SUBMISSION_SELECT} WHERE s.id = ?`).get(id);
  if (!submission) {
    return res.status(404).json({ error: 'Submission not found.' });
  }

  const history = db
    .prepare(
      'SELECT id, status, note, changed_by, created_at FROM status_history WHERE submission_id = ? ORDER BY id ASC'
    )
    .all(submission.id);

  res.json({ submission, history });
});

app.post('/api/submissions', (req, res) => {
  const {
    type,
    category_id,
    title,
    description,
    location,
    priority = 'medium',
    citizen_name,
    citizen_email,
  } = req.body || {};

  if (!VALID_TYPES.has(String(type))) {
    return res.status(400).json({ error: 'Type must be either "complaint" or "suggestion".' });
  }

  const catId = Number(category_id);
  const category = db
    .prepare('SELECT id, name FROM categories WHERE id = ? AND is_active = 1')
    .get(catId);
  if (!category) {
    return res.status(400).json({ error: 'Please select a valid civic issue category.' });
  }

  if (!title || String(title).trim().length < 4) {
    return res.status(400).json({ error: 'Title must be at least 4 characters.' });
  }
  if (!description || String(description).trim().length < 10) {
    return res.status(400).json({ error: 'Description must be at least 10 characters.' });
  }
  if (!location || String(location).trim().length < 2) {
    return res.status(400).json({ error: 'Location or neighborhood is required.' });
  }
  if (!VALID_PRIORITIES.has(String(priority))) {
    return res.status(400).json({ error: 'Priority must be low, medium, or high.' });
  }

  const finalName = req.user ? req.user.name : String(citizen_name || '').trim();
  const finalEmail = req.user
    ? req.user.email
    : String(citizen_email || '').trim().toLowerCase();

  if (!finalName) {
    return res.status(400).json({ error: 'Your name is required (or log in first).' });
  }
  if (!finalEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalEmail)) {
    return res.status(400).json({ error: 'A valid contact email is required.' });
  }

  const trackingCode = generateTrackingCode(db);
  const insertResult = db
    .prepare(`
      INSERT INTO submissions (
        tracking_code, user_id, citizen_name, citizen_email, type,
        category_id, title, description, location, priority, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted')
    `)
    .run(
      trackingCode,
      req.user ? req.user.id : null,
      finalName,
      finalEmail,
      String(type),
      catId,
      String(title).trim(),
      String(description).trim(),
      String(location).trim(),
      String(priority)
    );

  const subId = Number(insertResult.lastInsertRowid);
  const label = type === 'complaint' ? 'Complaint' : 'Suggestion';
  db.prepare(
    'INSERT INTO status_history (submission_id, status, note, changed_by) VALUES (?, ?, ?, ?)'
  ).run(subId, 'Submitted', `${label} submitted under ${category.name}.`, finalName);

  const created = db.prepare(`${SUBMISSION_SELECT} WHERE s.id = ?`).get(subId);
  const history = db
    .prepare(
      'SELECT id, status, note, changed_by, created_at FROM status_history WHERE submission_id = ? ORDER BY id ASC'
    )
    .all(subId);

  res.status(201).json({ submission: created, history });
});

app.post('/api/submissions/:id/upvote', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM submissions WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Submission not found.' });
  }

  db.prepare('UPDATE submissions SET upvotes = upvotes + 1 WHERE id = ?').run(id);
  const updated = db.prepare('SELECT id, upvotes FROM submissions WHERE id = ?').get(id);
  res.json(updated);
});

app.patch('/api/submissions/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Submission not found.' });
  }

  const { status, admin_remark, priority } = req.body || {};

  const nextStatus = status !== undefined ? String(status) : existing.status;
  if (!VALID_STATUSES.has(nextStatus)) {
    return res.status(400).json({ error: 'Invalid status value.' });
  }

  const nextPriority = priority !== undefined ? String(priority) : existing.priority;
  if (!VALID_PRIORITIES.has(nextPriority)) {
    return res.status(400).json({ error: 'Invalid priority value.' });
  }

  const nextRemark =
    admin_remark !== undefined ? String(admin_remark).trim() : existing.admin_remark;

  db.prepare(`
    UPDATE submissions
    SET status = ?, priority = ?, admin_remark = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(nextStatus, nextPriority, nextRemark, id);

  if (nextStatus !== existing.status || nextRemark !== existing.admin_remark) {
    const historyNote =
      nextRemark ||
      `Status updated from ${existing.status} to ${nextStatus}.`;
    db.prepare(
      'INSERT INTO status_history (submission_id, status, note, changed_by) VALUES (?, ?, ?, ?)'
    ).run(id, nextStatus, historyNote, req.user.name);
  }

  const updated = db.prepare(`${SUBMISSION_SELECT} WHERE s.id = ?`).get(id);
  const history = db
    .prepare(
      'SELECT id, status, note, changed_by, created_at FROM status_history WHERE submission_id = ? ORDER BY id ASC'
    )
    .all(id);

  res.json({ submission: updated, history });
});

app.delete('/api/submissions/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM submissions WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Submission not found.' });
  }

  db.prepare('DELETE FROM submissions WHERE id = ?').run(id);
  res.json({ ok: true, deletedId: id });
});

// Fallback for client routes so refreshing /track or /admin still serves the app
app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found.' });
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Civic Voice server running at http://localhost:${PORT}`);
});
