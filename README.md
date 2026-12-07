# Civic Voice Web Application

A simple, full-stack civic engagement portal where citizens can register, log in, submit complaints or community suggestions by civic issue category, track progress with a live status timeline, and manage resolutions from an admin dashboard.

## Tech Stack
- **Backend:** Node.js + Express (`server.js`)
- **Database:** SQLite via Node's built-in `node:sqlite` (`db.js`, stored in `data/civic_voice.db`)
- **Authentication:** `node:crypto` (`scryptSync` password hashing + HMAC-SHA256 HTTP-only session cookies in `auth.js`)
- **Frontend:** Vanilla HTML, CSS, and JavaScript (`public/index.html`, `public/styles.css`, `public/app.js`)

## Features
1. **Home Page:** Overview stats, recent public complaints & suggestions, search/type/category/status filters, and community upvotes.
2. **Citizen Registration & Login:** Create a citizen account or log in with seeded demo accounts.
3. **Submit Suggestions & Complaints:** Submit complaints or suggestions with category, priority, and location; generates a tracking code (e.g., `CV-2026-0005`).
4. **Civic Issue Categories:** 8 pre-seeded municipal categories with open/resolved counts and quick filtering.
5. **Complaint Tracking:** Look up any report by tracking code to view official remarks and chronological status history, plus "My Submitted Reports" for logged-in citizens.
6. **Admin Dashboard:** Update statuses (`Submitted` → `Under Review` → `In Progress` → `Resolved` → `Closed`), add official remarks, delete reports, and manage civic categories.

## How to Run

```powershell
# Start the server
npm.cmd start
```
*(If PowerShell allows local scripts, `npm start` also works; otherwise `node server.js` or `npm.cmd start` works everywhere on Windows.)*

Open your browser at: **http://localhost:3000**

## Demo Accounts
- **Citizen:** `citizen@civicvoice.local` / `Citizen@123`
- **Admin:** `admin@civicvoice.local` / `Admin@123`
