import express from "express";
import helmet from "helmet";
import Database from "better-sqlite3";
import {
  randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash
} from "node:crypto";
import { promisify } from "node:util";
import path from "node:path";
import fs from "node:fs";
import { getCloudBackupConfiguration, runCloudBackup } from "./cloud-backup.mjs";

const scrypt = promisify(scryptCallback);
const app = express();
// Render terminates HTTPS at one trusted reverse proxy. This lets Express
// see the real client IP for the sign-in attempt limiter.
app.set("trust proxy", 1);
const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || "development";
const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, "ew-dashboard.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week INTEGER NOT NULL,
  workout INTEGER NOT NULL,
  date TEXT NOT NULL,
  unit TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  lifts_json TEXT NOT NULL,
  finisher_json TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(week, workout, archived)
);
CREATE TABLE IF NOT EXISTS checkins (
  date TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS macros (
  date TEXT PRIMARY KEY,
  foods_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_workouts_date ON workouts(date);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON auth_sessions(expires_at);
`);

const username = process.env.ADMIN_USERNAME?.trim();
const password = process.env.ADMIN_PASSWORD;
const existingUser = db.prepare("SELECT id FROM users WHERE id=1").get();
if (!existingUser && username && password) {
  if (password.length < 12) {
    console.error("ADMIN_PASSWORD must be at least 12 characters. Account was not created.");
    process.exit(1);
  }
  const salt = randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt, 64);
  db.prepare("INSERT INTO users (id, username, password_hash, password_salt) VALUES (1, ?, ?, ?)")
    .run(username, Buffer.from(hash).toString("hex"), salt);
  console.log(`Created the private dashboard account for "${username}".`);
}
if (!db.prepare("SELECT id FROM users WHERE id=1").get()) {
  console.warn("No dashboard account exists yet. Set ADMIN_USERNAME and ADMIN_PASSWORD, then restart.");
}

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://api.fontshare.com"],
      fontSrc: ["'self'", "https://api.fontshare.com", "data:"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'", "https://world.openfoodfacts.org"],
      mediaSrc: ["'self'", "blob:"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: NODE_ENV === "production" ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: "64kb" }));

const COOKIE = "ew_session";
const SESSION_MS = 14 * 24 * 60 * 60 * 1000;
const sha = value => createHash("sha256").update(value).digest("hex");
const cookieOptions = {
  httpOnly: true, secure: NODE_ENV === "production", sameSite: "strict",
  path: "/", maxAge: SESSION_MS
};

function originGuard(req, res, next) {
  const origin = req.get("origin");
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.host !== req.get("host")) return res.status(403).json({ error: "Cross-origin request blocked." });
    } catch { return res.status(403).json({ error: "Invalid request origin." }); }
  }
  next();
}
app.use("/api", (req, res, next) => {
  // Private workout, nutrition, and account responses must never be stored by
  // shared browser/proxy caches. The service worker also excludes /api routes.
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Vary", "Cookie");
  next();
});
app.use("/api", originGuard);

function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i >= 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}
function requireAuth(req, res, next) {
  const token = readCookie(req, COOKIE);
  if (!token) return res.status(401).json({ error: "Sign in required." });
  const row = db.prepare("SELECT user_id, expires_at FROM auth_sessions WHERE token_hash=?").get(sha(token));
  if (!row || row.expires_at < Date.now()) {
    if (row) db.prepare("DELETE FROM auth_sessions WHERE token_hash=?").run(sha(token));
    res.clearCookie(COOKIE, cookieOptions);
    return res.status(401).json({ error: "Session expired. Sign in again." });
  }
  req.userId = row.user_id;
  next();
}
function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function boundedNumber(value, min, max, nullable = false) {
  if (nullable && (value === null || value === "" || value === undefined)) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error("A numeric value is outside the allowed range.");
  return n;
}
function safeFoods(foods) {
  if (!Array.isArray(foods) || foods.length > 150) throw new Error("Food list is invalid or too long.");
  return foods.map(food => ({
    name: String(food?.name || "").trim().slice(0, 100),
    protein: boundedNumber(food?.protein, 0, 2000),
    carbs: boundedNumber(food?.carbs, 0, 2000),
    fat: boundedNumber(food?.fat, 0, 2000)
  })).map(food => {
    if (!food.name) throw new Error("Every food needs a name.");
    return food;
  });
}
function sessionShape(row) {
  return {
    week: row.week, workout: row.workout, date: row.date, unit: row.unit,
    notes: row.notes, lifts: JSON.parse(row.lifts_json),
    finisher: row.finisher_json ? JSON.parse(row.finisher_json) : null,
    ...(row.archived ? { archived: true } : {})
  };
}
function getSetting(key) {
  return db.prepare("SELECT value FROM settings WHERE key=?").get(key)?.value;
}
function setSetting(key, value) {
  db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, value);
}

app.get("/api/health", (_req, res) => res.json({ ok: true }));
const loginAttempts = new Map();
app.post("/api/auth/login", async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  // Keep this in-memory limiter bounded if the service receives many distinct IPs.
  if (loginAttempts.size > 1000) {
    for (const [key, value] of loginAttempts) if (value.resetAt < now) loginAttempts.delete(key);
  }
  const attempt = loginAttempts.get(ip) || { count: 0, resetAt: now + 15 * 60 * 1000 };
  if (attempt.resetAt < now) { attempt.count = 0; attempt.resetAt = now + 15 * 60 * 1000; }
  if (attempt.count >= 10) return res.status(429).json({ error: "Too many sign-in attempts. Try again in 15 minutes." });
  const user = db.prepare("SELECT * FROM users WHERE id=1").get();
  const submittedUser = String(req.body?.username || "").trim();
  const submittedPassword = String(req.body?.password || "");
  if (!user || submittedUser !== user.username || submittedPassword.length > 256) {
    attempt.count += 1; loginAttempts.set(ip, attempt);
    await new Promise(resolve => setTimeout(resolve, 350));
    return res.status(401).json({ error: "Username or password is incorrect." });
  }
  const candidate = Buffer.from(await scrypt(submittedPassword, user.password_salt, 64));
  const stored = Buffer.from(user.password_hash, "hex");
  if (candidate.length !== stored.length || !timingSafeEqual(candidate, stored)) {
    attempt.count += 1; loginAttempts.set(ip, attempt);
    await new Promise(resolve => setTimeout(resolve, 350));
    return res.status(401).json({ error: "Username or password is incorrect." });
  }
  loginAttempts.delete(ip);
  const token = randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)")
    .run(sha(token), user.id, Date.now() + SESSION_MS);
  res.cookie(COOKIE, token, cookieOptions);
  res.json({ ok: true, username: user.username });
});
app.get("/api/auth/me", requireAuth, (_req, res) => {
  const user = db.prepare("SELECT username FROM users WHERE id=1").get();
  res.json({ ok: true, username: user.username });
});
app.post("/api/auth/logout", requireAuth, (req, res) => {
  const token = readCookie(req, COOKIE);
  db.prepare("DELETE FROM auth_sessions WHERE token_hash=?").run(sha(token));
  res.clearCookie(COOKIE, cookieOptions);
  res.json({ ok: true });
});
app.use("/api", requireAuth);

app.get("/api/rotation", (req, res) => {
  let startDate = getSetting("rotation_start_date");
  if (!startDate) {
    startDate = validDate(req.query.start_date) ? req.query.start_date : new Date().toISOString().slice(0, 10);
    setSetting("rotation_start_date", startDate);
  }
  const sessions = db.prepare("SELECT * FROM workouts WHERE archived=0 ORDER BY week, workout").all().map(sessionShape);
  const archive = db.prepare("SELECT * FROM workouts WHERE archived=1 ORDER BY week, workout").all().map(sessionShape);
  res.json({ start_date: startDate, sessions, archive });
});

function saveWorkout(req, res, archived) {
  try {
    const b = req.body || {};
    const week = boundedNumber(b.week, 1, 10000);
    const workout = boundedNumber(b.workout, 0, 20);
    if (!validDate(b.date)) throw new Error("Workout date is invalid.");
    if (!["lb", "kg"].includes(b.unit)) throw new Error("Weight unit must be lb or kg.");
    if (!Array.isArray(b.lifts) || b.lifts.length > 30) throw new Error("Workout lift list is invalid.");
    const lifts = b.lifts.map(lift => {
      const name = String(lift?.name || "").trim().slice(0, 100);
      if (!name || !Array.isArray(lift.sets) || lift.sets.length > 30) throw new Error("Exercise or set list is invalid.");
      return { name, sets: lift.sets.map(set => ({
        weight: boundedNumber(set.weight, 0, 3000),
        reps: boundedNumber(set.reps, 1, 200)
      })) };
    });
    const notes = String(b.notes || "").slice(0, 500);
    let finisher = null;
    if (b.finisher?.kind === "cardio") finisher = { kind: "cardio", minutes: boundedNumber(b.finisher.minutes, 1, 300) };
    else if (b.finisher?.kind === "abs") finisher = { kind: "abs" };
    const archivedFlag = archived ? 1 : 0;
    db.prepare(`INSERT INTO workouts(week,workout,date,unit,notes,lifts_json,finisher_json,archived,updated_at)
      VALUES(?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(week,workout,archived) DO UPDATE SET date=excluded.date,unit=excluded.unit,
      notes=excluded.notes,lifts_json=excluded.lifts_json,finisher_json=excluded.finisher_json,updated_at=CURRENT_TIMESTAMP`)
      .run(week, workout, b.date, b.unit, notes, JSON.stringify(lifts), finisher ? JSON.stringify(finisher) : null, archivedFlag);
    const row = db.prepare("SELECT * FROM workouts WHERE week=? AND workout=? AND archived=?").get(week, workout, archivedFlag);
    res.json(sessionShape(row));
  } catch (error) { res.status(400).json({ error: error.message || "Invalid workout." }); }
}
app.post("/api/rotation/sessions", (req, res) => saveWorkout(req, res, false));
app.post("/api/sessions", (req, res) => saveWorkout(req, res, true));

app.get("/api/checkin/:date", (req, res) => {
  if (!validDate(req.params.date)) return res.status(400).json({ error: "Invalid date." });
  const row = db.prepare("SELECT data_json FROM checkins WHERE date=?").get(req.params.date);
  res.json(row ? JSON.parse(row.data_json) : {});
});
app.post("/api/checkin/:date", (req, res) => {
  try {
    const date = req.params.date;
    if (!validDate(date)) throw new Error("Invalid date.");
    const b = req.body || {};
    const data = {
      weight: boundedNumber(b.weight, 0.1, 1500, true),
      unit: ["lb", "kg"].includes(b.unit) ? b.unit : "lb",
      sleep: boundedNumber(b.sleep, 0, 24, true),
      energy: boundedNumber(b.energy, 1, 5, true),
      soreness: boundedNumber(b.soreness, 1, 5, true),
      notes: String(b.notes || "").slice(0, 500)
    };
    db.prepare(`INSERT INTO checkins(date,data_json) VALUES(?,?)
      ON CONFLICT(date) DO UPDATE SET data_json=excluded.data_json,updated_at=CURRENT_TIMESTAMP`)
      .run(date, JSON.stringify(data));
    res.json(data);
  } catch (error) { res.status(400).json({ error: error.message || "Invalid check-in." }); }
});

app.get("/api/macros/:date", (req, res) => {
  if (!validDate(req.params.date)) return res.status(400).json({ error: "Invalid date." });
  const row = db.prepare("SELECT foods_json FROM macros WHERE date=?").get(req.params.date);
  res.json({ foods: row ? JSON.parse(row.foods_json) : [] });
});
app.post("/api/macros/:date", (req, res) => {
  try {
    const date = req.params.date;
    if (!validDate(date)) throw new Error("Invalid date.");
    const foods = safeFoods(req.body?.foods);
    db.prepare(`INSERT INTO macros(date,foods_json) VALUES(?,?)
      ON CONFLICT(date) DO UPDATE SET foods_json=excluded.foods_json,updated_at=CURRENT_TIMESTAMP`)
      .run(date, JSON.stringify(foods));
    res.json({ foods });
  } catch (error) { res.status(400).json({ error: error.message || "Invalid food list." }); }
});

app.get("/api/barcode/:digits", async (req, res) => {
  const digits = req.params.digits;
  if (!/^(?:\d{8}|\d{12,14})$/.test(digits)) return res.status(400).json({ error: "Invalid barcode." });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(`https://world.openfoodfacts.org/api/v2/product/${digits}.json?fields=product,code,status`, {
      headers: { "User-Agent": "EW-Dashboard/1.0 (personal nutrition tracker)" },
      signal: controller.signal
    });
    if (!response.ok) return res.status(502).json({ error: "Product lookup unavailable." });
    const result = await response.json();
    const p = result.product;
    if (result.status !== 1 || !p) return res.status(404).json({ error: "No matching food." });
    const n = p.nutriments || {};
    const per100 = {
      protein: n.proteins_100g == null || !Number.isFinite(Number(n.proteins_100g)) ? null : Number(n.proteins_100g),
      carbs: n.carbohydrates_100g == null || !Number.isFinite(Number(n.carbohydrates_100g)) ? null : Number(n.carbohydrates_100g),
      fat: n.fat_100g == null || !Number.isFinite(Number(n.fat_100g)) ? null : Number(n.fat_100g)
    };
    const hasMacros = Object.values(per100).some(v => v !== null);
    if (!hasMacros) return res.status(404).json({ error: "No nutrition data." });
    const modes = [{
      id: "hundred", label: "Per 100 g", unit: "g",
      values: per100
    }];
    const serving = Number(n["proteins_serving"]) + Number(n["carbohydrates_serving"]) + Number(n["fat_serving"]);
    const servingValues = {
      protein: n.proteins_serving == null ? null : Number(n.proteins_serving),
      carbs: n.carbohydrates_serving == null ? null : Number(n.carbohydrates_serving),
      fat: n.fat_serving == null ? null : Number(n.fat_serving)
    };
    if (p.serving_size && Object.values(servingValues).some(v => v !== null) && Number.isFinite(serving)) {
      modes.push({ id: "serving", label: `Per serving (${String(p.serving_size).slice(0, 35)})`, values: servingValues });
    }
    res.json({
      name: String(p.product_name || p.product_name_en || "Food product").slice(0, 100),
      brand: String(p.brands || "").slice(0, 120),
      modes
    });
  } catch {
    res.status(502).json({ error: "Product lookup timed out or failed." });
  } finally { clearTimeout(timeout); }
});

app.get("/api/export", (req, res) => {
  const rows = db.prepare("SELECT * FROM workouts ORDER BY date,week,workout").all();
  const header = ["date","week","workout","unit","exercise","set","weight","reps","notes","archived"];
  // Neutralize spreadsheet formula prefixes in user-entered text fields.
  const quote = value => {
    let text = String(value ?? "");
    if (/^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = "'" + text;
    return `"${text.replaceAll('"','""')}"`;
  };
  const lines = [header.join(",")];
  for (const row of rows) {
    const lifts = JSON.parse(row.lifts_json);
    for (const lift of lifts) lift.sets.forEach((set, index) => {
      lines.push([
        row.date,row.week,row.workout,row.unit,lift.name,index+1,set.weight,set.reps,row.notes,row.archived
      ].map(quote).join(","));
    });
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="ew-workout-history.csv"');
  res.send(lines.join("\r\n"));
});

app.use("/api", (_req, res) => res.status(404).json({ error: "API route not found." }));

const frontendDir = path.resolve(process.cwd(), "../frontend");
if (fs.existsSync(path.join(frontendDir, "index.html"))) {
  app.use(express.static(frontendDir, { index: "index.html", etag: true, maxAge: NODE_ENV === "production" ? "1h" : 0 }));
  app.get("*", (_req, res) => res.sendFile(path.join(frontendDir, "index.html")));
} else {
  app.get("/", (_req, res) => res.status(200).send("EW Dashboard API is running. Configure the frontend directory for deployment."));
}
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Unexpected server error." });
});
function startCloudBackupScheduler() {
  let config;
  try {
    config = getCloudBackupConfiguration();
  } catch (error) {
    console.error("[Backup] Automatic cloud backups are disabled because the configuration is invalid:", error.message);
    return;
  }
  if (!config) {
    console.log("[Backup] Automatic cloud backups are not configured.");
    return;
  }

  const intervalMs = config.intervalHours * 60 * 60 * 1000;
  const lastBackup = Date.parse(getSetting("cloud_backup_last_success") || "");
  const sinceLastBackup = Number.isFinite(lastBackup) ? Date.now() - lastBackup : Infinity;
  const firstDelay = sinceLastBackup >= 0 && sinceLastBackup < intervalMs
    ? Math.max(1000, intervalMs - sinceLastBackup)
    : 60 * 1000;
  let backupInProgress = false;

  const runScheduledBackup = async () => {
    if (backupInProgress) return;
    backupInProgress = true;
    try {
      const result = await runCloudBackup(db, { config });
      setSetting("cloud_backup_last_success", new Date().toISOString());
      console.log(`[Backup] Encrypted off-site backup uploaded: ${result.key} (${result.encryptedBytes} bytes).`);
      if (result.pruned) console.log(`[Backup] Removed ${result.pruned} expired cloud backup(s).`);
    } catch (error) {
      // Do not print credentials or environment values; the error message is from the SDK/local backup flow.
      console.error("[Backup] Automatic off-site backup failed:", error.message);
    } finally {
      backupInProgress = false;
    }
  };

  const firstRun = setTimeout(() => { void runScheduledBackup(); }, firstDelay);
  const recurring = setInterval(() => { void runScheduledBackup(); }, intervalMs);
  firstRun.unref?.();
  recurring.unref?.();
  console.log(`[Backup] Encrypted off-site backups enabled; next run in about ${Math.round(firstDelay / 60000)} minute(s), then every ${config.intervalHours} hour(s).`);
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(`EW Dashboard listening on ${PORT}`);
  startCloudBackupScheduler();
});
