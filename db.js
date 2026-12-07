const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'civic_voice.db');

/**
 * Initialize SQLite database, create schema if missing, and seed starter data.
 */
function initDatabase() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      neighborhood TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'citizen' CHECK(role IN ('citizen', 'admin')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      department TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '🏛️',
      color TEXT NOT NULL DEFAULT '#2563eb',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tracking_code TEXT NOT NULL UNIQUE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      citizen_name TEXT NOT NULL,
      citizen_email TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('complaint', 'suggestion')),
      category_id INTEGER NOT NULL REFERENCES categories(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      location TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low', 'medium', 'high')),
      status TEXT NOT NULL DEFAULT 'Submitted' CHECK(status IN ('Submitted', 'Under Review', 'In Progress', 'Resolved', 'Closed')),
      admin_remark TEXT NOT NULL DEFAULT '',
      upvotes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      changed_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedInitialData(db);
  return db;
}

function seedInitialData(db) {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (name, email, password_hash, phone, neighborhood, role)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertUser.run(
      'Civic Admin',
      'admin@civicvoice.local',
      hashPassword('Admin@123'),
      '555-0100',
      'City Hall',
      'admin'
    );

    insertUser.run(
      'Maya Patel',
      'citizen@civicvoice.local',
      hashPassword('Citizen@123'),
      '555-0142',
      'Oakwood District',
      'citizen'
    );
  }

  const catCount = db.prepare('SELECT COUNT(*) AS count FROM categories').get().count;
  if (catCount === 0) {
    const categories = [
      [
        'Roads & Potholes',
        'roads-potholes',
        'Damaged roads, potholes, broken sidewalks, and crosswalk markings.',
        'Public Works Department',
        '🛣️',
        '#2563eb',
      ],
      [
        'Water Supply & Drainage',
        'water-drainage',
        'Water pipe leaks, blocked storm drains, flooding, and water quality issues.',
        'Water & Sanitation',
        '💧',
        '#0891b2',
      ],
      [
        'Streetlights & Electricity',
        'streetlights-electricity',
        'Outage of streetlamps, exposed wiring, and dark public pathways.',
        'Municipal Power Grid',
        '💡',
        '#d97706',
      ],
      [
        'Waste Management & Sanitation',
        'waste-sanitation',
        'Missed garbage pickups, overflowing public bins, and illegal dumping.',
        'Sanitation Services',
        '♻️',
        '#16a34a',
      ],
      [
        'Public Parks & Green Spaces',
        'parks-recreation',
        'Park maintenance, broken playground gear, tree trimming, and benches.',
        'Parks & Recreation',
        '🌳',
        '#059669',
      ],
      [
        'Traffic & Public Transit',
        'traffic-transit',
        'Malfunctioning traffic signals, bus shelter repairs, and congestion.',
        'Transport Authority',
        '🚦',
        '#dc2626',
      ],
      [
        'Public Safety & Noise',
        'public-safety-noise',
        'Hazardous intersections, noise disturbances, and neighborhood safety.',
        'Civic Safety Office',
        '🛡️',
        '#7c3aed',
      ],
      [
        'Community Suggestions',
        'community-suggestions',
        'Ideas for bike lanes, community events, library hours, and city services.',
        'Civic Planning Office',
        '💬',
        '#4f46e5',
      ],
    ];

    const insertCat = db.prepare(`
      INSERT INTO categories (name, slug, description, department, icon, color)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const cat of categories) {
      insertCat.run(...cat);
    }
  }

  const subCount = db.prepare('SELECT COUNT(*) AS count FROM submissions').get().count;
  if (subCount === 0) {
    const citizen = db
      .prepare("SELECT id, name, email FROM users WHERE email = 'citizen@civicvoice.local'")
      .get();

    const getCatId = (slug) =>
      db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug).id;

    const samples = [
      {
        tracking_code: 'CV-2026-0001',
        user_id: citizen ? citizen.id : null,
        citizen_name: citizen ? citizen.name : 'Maya Patel',
        citizen_email: citizen ? citizen.email : 'citizen@civicvoice.local',
        type: 'complaint',
        category_id: getCatId('roads-potholes'),
        title: 'Large pothole near Oakwood Elementary crosswalk',
        description:
          'A deep pothole has formed right before the north crosswalk on Maple Avenue, causing cars to swerve near school drop-off.',
        location: 'Maple Ave & 4th St, Oakwood District',
        priority: 'high',
        status: 'In Progress',
        admin_remark: 'Road crew inspected the site. Asphalt patching scheduled for Friday morning.',
        upvotes: 14,
        history: [
          ['Submitted', 'Complaint registered by citizen.', 'Maya Patel'],
          ['Under Review', 'Assigned to Public Works Department.', 'Civic Admin'],
          ['In Progress', 'Road crew dispatched for repair scheduling.', 'Civic Admin'],
        ],
      },
      {
        tracking_code: 'CV-2026-0002',
        user_id: citizen ? citizen.id : null,
        citizen_name: citizen ? citizen.name : 'Maya Patel',
        citizen_email: citizen ? citizen.email : 'citizen@civicvoice.local',
        type: 'suggestion',
        category_id: getCatId('community-suggestions'),
        title: 'Add solar-powered benches and bike racks at Central Park',
        description:
          'Installing shaded benches and secure bicycle racks near the east park entrance would encourage cycling and weekend family visits.',
        location: 'Central Park East Gate',
        priority: 'medium',
        status: 'Under Review',
        admin_remark: 'Forwarded to Civic Planning Office for Q2 community budget review.',
        upvotes: 23,
        history: [
          ['Submitted', 'Suggestion submitted by citizen.', 'Maya Patel'],
          ['Under Review', 'Included in Q2 Civic Planning agenda.', 'Civic Admin'],
        ],
      },
      {
        tracking_code: 'CV-2026-0003',
        user_id: null,
        citizen_name: 'David Chen',
        citizen_email: 'david.chen@example.com',
        type: 'complaint',
        category_id: getCatId('streetlights-electricity'),
        title: 'Three streetlights out along Pinehurst Footpath',
        description:
          'The stretch between Pinehurst Station and Riverwalk has been completely dark since Tuesday evening.',
        location: 'Pinehurst Footpath (Posts #14–#16)',
        priority: 'high',
        status: 'Resolved',
        admin_remark: 'Faulty underground relay replaced and all three LED fixtures tested.',
        upvotes: 19,
        history: [
          ['Submitted', 'Complaint logged via portal.', 'David Chen'],
          ['In Progress', 'Electrical maintenance team assigned.', 'Civic Admin'],
          ['Resolved', 'Relay replaced; streetlights operational.', 'Civic Admin'],
        ],
      },
      {
        tracking_code: 'CV-2026-0004',
        user_id: null,
        citizen_name: 'Elena Rostova',
        citizen_email: 'elena.r@example.com',
        type: 'complaint',
        category_id: getCatId('waste-sanitation'),
        title: 'Overflowing recycling bins at Market Square',
        description:
          'Weekend market foot traffic fills the recycling containers by Saturday noon. An extra pickup is needed.',
        location: 'Market Square Plaza',
        priority: 'medium',
        status: 'Submitted',
        admin_remark: '',
        upvotes: 7,
        history: [['Submitted', 'Complaint registered by citizen.', 'Elena Rostova']],
      },
    ];

    const insertSub = db.prepare(`
      INSERT INTO submissions (
        tracking_code, user_id, citizen_name, citizen_email, type, category_id,
        title, description, location, priority, status, admin_remark, upvotes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertHist = db.prepare(`
      INSERT INTO status_history (submission_id, status, note, changed_by)
      VALUES (?, ?, ?, ?)
    `);

    for (const s of samples) {
      const result = insertSub.run(
        s.tracking_code,
        s.user_id,
        s.citizen_name,
        s.citizen_email,
        s.type,
        s.category_id,
        s.title,
        s.description,
        s.location,
        s.priority,
        s.status,
        s.admin_remark,
        s.upvotes
      );
      const subId = Number(result.lastInsertRowid);
      for (const [status, note, changedBy] of s.history) {
        insertHist.run(subId, status, note, changedBy);
      }
    }
  }
}

/**
 * Generate the next sequential tracking code such as CV-2026-0005.
 */
function generateTrackingCode(db) {
  const year = new Date().getFullYear();
  const row = db.prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM submissions').get();
  const nextNum = String(Number(row.maxId) + 1).padStart(4, '0');
  return `CV-${year}-${nextNum}`;
}

module.exports = {
  initDatabase,
  generateTrackingCode,
  DB_PATH,
};
