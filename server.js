import express from "express";
import multer from "multer";
import QRCode from "qrcode";
import { Ytdl } from "@distube/ytdl-core";
const ytdlClient = new Ytdl();
const isYouTubeUrl = (u = "") => /(?:youtube\.com\/(?:watch|shorts|embed|live)|youtu\.be\/)/i.test(String(u));
import { execFile, spawn } from "child_process";
import { promisify } from "util";
import fs from "fs";
import path from "path";
import os from "os";
import crypto from "crypto";
import net from "net";
import dns from "dns/promises";
import { fileURLToPath } from "url";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3030;
const MIRAVE_PIN = (process.env.MIRAVE_PIN || "").trim();
const IS_VERCEL = process.env.VERCEL === "1";
const EXEC_TIMEOUT_MS = IS_VERCEL ? 55_000 : 120_000;

const UPLOADS_DIR = IS_VERCEL ? path.join(os.tmpdir(), "mirave-tools-uploads") : path.join(__dirname, "uploads");
const OUTPUTS_DIR = IS_VERCEL ? path.join(os.tmpdir(), "mirave-tools-outputs") : path.join(__dirname, "outputs");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(OUTPUTS_DIR, { recursive: true });

app.disable("x-powered-by");

// Security headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
  next();
});

// Hanya terima alamat yang memang milik mesin ini (mencegah DNS rebinding)
function hostAllowed(req) {
  if (IS_VERCEL) return true;
  try {
    const h = new URL(`http://${req.headers.host || ""}`).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (h === "localhost" || net.isIP(h) || h.endsWith(".local") || h === os.hostname().toLowerCase()) return true;
    return (process.env.ALLOWED_HOSTS || "").split(",").map((s) => s.trim().toLowerCase()).includes(h);
  } catch {
    return false;
  }
}

// Origin harus sama persis dengan alamat server, kecuali didaftarkan di CORS_ORIGINS
function isAllowedOrigin(origin, req) {
  if (!origin) return true;
  const extra = (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (extra.includes(origin)) return true;
  try {
    const u = new URL(origin);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const reqHost = String((IS_VERCEL && req.headers["x-forwarded-host"]) || req.headers.host || "")
      .split(",")[0].trim().toLowerCase();
    return u.host.toLowerCase() === reqHost;
  } catch {
    return false;
  }
}

app.use((req, res, next) => {
  if (!hostAllowed(req)) return res.status(403).json({ error: "Host not allowed." });
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin, req)) {
    return res.status(403).json({ error: "Origin not allowed." });
  }
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Device-Name, X-Mirave-Pin");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (["POST", "PUT", "DELETE", "PATCH"].includes(req.method)) {
    const fetchSite = req.headers["sec-fetch-site"];
    if (fetchSite === "cross-site" && !origin) {
      return res.status(403).json({ error: "Cross-site request blocked." });
    }
  }
  next();
});

// Rate limiter
const rateBuckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of rateBuckets.entries()) {
    if (now > b.resetAt) rateBuckets.delete(k);
  }
}, 60_000).unref();

function getClientIp(req) {
  const fwd = IS_VERCEL ? (req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || "") : "";
  const firstFwd = typeof fwd === "string" ? fwd.split(",")[0].trim() : "";
  const raw = (firstFwd || req.socket?.remoteAddress || "127.0.0.1").toString().replace(/^::ffff:/, "");
  return raw === "::1" ? "127.0.0.1" : raw;
}

let limiterCount = 0;
function rateLimit(maxReqs, windowMs) {
  const limiterId = ++limiterCount; // satu ember per pembatas, bukan per alamat URL
  return (req, res, next) => {
    const ip = getClientIp(req);
    const key = `${ip}:${limiterId}`;
    const now = Date.now();
    let bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > maxReqs) {
      return res.status(429).json({ error: "Too many requests, try again shortly." });
    }
    next();
  };
}

// Ruang pribadi per PIN. MIRAVE_PIN (opsional) menjadi kode akses tambahan ke server.
const SESSION_COOKIE = "mirave_tools_session";

function loadSecret() {
  if (process.env.MIRAVE_SECRET) return process.env.MIRAVE_SECRET;
  // Di Vercel tiap instance harus memakai kunci yang sama, kalau tidak sesi hilang saat refresh
  if (IS_VERCEL) {
    const seed = `${process.env.VERCEL_PROJECT_ID || ""}:${process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_URL || ""}`;
    return crypto.createHash("sha256").update(`mirave:${seed}`).digest("hex");
  }
  const file = path.join(__dirname, ".mirave-secret");
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    const secret = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}
const SERVER_SECRET = loadSecret();
const sign = (room) => crypto.createHmac("sha256", SERVER_SECRET + MIRAVE_PIN).update(room).digest("hex");

function safeEqual(x, y) {
  const a = Buffer.from(String(x));
  const b = Buffer.from(String(y));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sessionRoom(req) {
  const found = String(req.headers.cookie || "").split(";").map((c) => c.trim()).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  if (!found) return "";
  const [room, signature] = found.slice(SESSION_COOKIE.length + 1).split(".");
  return /^[a-f0-9]{32}$/.test(room) && signature && safeEqual(signature, sign(room)) ? room : "";
}

function weakPin(pin) {
  return /^(.)\1+$/.test(pin) || "01234567890".includes(pin) || "09876543210".includes(pin);
}

// Maksimal 10 percobaan masuk per 10 menit untuk tiap alamat IP
const loginAttempts = new Map();
function tooManyAttempts(req) {
  const ip = getClientIp(req);
  const now = Date.now();
  let a = loginAttempts.get(ip);
  if (!a || now > a.resetAt) a = { count: 0, resetAt: now + 10 * 60_000 };
  a.count += 1;
  if (loginAttempts.size > 5000) loginAttempts.clear();
  loginAttempts.set(ip, a);
  return a.count > 10;
}

function requireRoom(req, res, next) {
  if (sessionRoom(req)) return next();
  res.status(401).json({ error: "Enter your PIN first." });
}

function setSessionCookie(res, value, maxAge) {
  const secure = IS_VERCEL ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`);
}

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public"), { dotfiles: "deny" }));
// Hasil konversi hanya bisa diunduh oleh ruang yang membuatnya
const outputOwner = new Map(); // nama file -> ruang
function ownOutput(req, res, next) {
  const room = sessionRoom(req);
  if (!room) return res.status(401).json({ error: "Enter your PIN first." });
  if (outputOwner.get(req.path.slice(1)) !== room) return res.status(404).end();
  next();
}

app.get("/api/session", (req, res) => {
  res.json({ ok: Boolean(sessionRoom(req)), access: Boolean(MIRAVE_PIN) });
});
// Daftar ruang yang sudah dibuat. Di Vercel tidak ada penyimpanan tetap, jadi tidak diperiksa.
const ROOMS_FILE = path.join(__dirname, ".mirave-rooms.json");
function readRooms() {
  try {
    return new Set(JSON.parse(fs.readFileSync(ROOMS_FILE, "utf8")));
  } catch {
    return new Set();
  }
}
const roomExists = (room) => readRooms().has(room);

function checkPinRequest(req, res) {
  if (tooManyAttempts(req)) {
    res.status(429).json({ error: "Too many attempts. Wait 10 minutes." });
    return "";
  }
  const pin = String(req.body?.pin ?? "");
  if (MIRAVE_PIN && !safeEqual(req.body?.access ?? "", MIRAVE_PIN)) {
    res.status(401).json({ error: "Wrong server access code." });
    return "";
  }
  if (pin.length < 6 || pin.length > 64 || weakPin(pin)) {
    res.status(400).json({ error: "PIN needs at least 6 characters and can't be a sequence or one repeated character." });
    return "";
  }
  return crypto.scryptSync(pin, SERVER_SECRET, 16).toString("hex");
}

app.post("/api/register", express.json({ limit: "1kb" }), (req, res) => {
  const room = checkPinRequest(req, res);
  if (!room) return;
  if (!IS_VERCEL) {
    if (roomExists(room)) return res.status(409).json({ error: "This PIN is already in use. Pick another one or sign in." });
    const rooms = readRooms().add(room);
    if (rooms.size > 1000) return res.status(429).json({ error: "Too many PINs on this server." });
    fs.writeFileSync(ROOMS_FILE, JSON.stringify([...rooms]), { mode: 0o600 });
  }
  res.json({ ok: true });
});

app.post("/api/login", express.json({ limit: "1kb" }), (req, res) => {
  const room = checkPinRequest(req, res);
  if (!room) return;
  if (!IS_VERCEL && !roomExists(room)) {
    return res.status(404).json({ error: "PIN not found. Create it first." });
  }
  setSessionCookie(res, `${room}.${sign(room)}`, 30 * 24 * 3600);
  res.json({ ok: true });
});
app.post("/api/logout", (req, res) => {
  setSessionCookie(res, "", 0);
  res.json({ ok: true });
});
app.use(
  "/outputs",
  ownOutput,
  express.static(OUTPUTS_DIR, {
    dotfiles: "deny",
    setHeaders: (res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "sandbox");
    },
  })
);
app.use("/api", rateLimit(300, 60_000), requireRoom);
app.use("/api", (req, res, next) => {
  const room = sessionRoom(req);
  const send = res.json.bind(res);
  res.json = (body) => {
    for (const item of [body, ...(body?.results || []), ...(body?.pages || [])]) {
      if (item?.url?.startsWith("/outputs/")) outputOwner.set(item.url.slice(9), room);
    }
    return send(body);
  };
  next();
});

// Batas total ruang disk agar upload tidak bisa memenuhi penyimpanan
const MAX_DISK_BYTES = (Number(process.env.MIRAVE_MAX_DISK_GB) || 10) * 1024 ** 3;

function diskUsed() {
  let total = 0;
  for (const dir of [UPLOADS_DIR, OUTPUTS_DIR]) {
    try {
      for (const name of fs.readdirSync(dir)) total += fs.statSync(path.join(dir, name)).size;
    } catch {}
  }
  return total;
}

function checkDisk(req, res, next) {
  if (diskUsed() + (Number(req.headers["content-length"]) || 0) > MAX_DISK_BYTES) {
    return res.status(413).json({ error: "Storage is full. Delete old files first." });
  }
  next();
}

// Track active connected devices per room (or LAN locally)
const connectedDevices = new Map();

function parseDeviceLabel(ua = "") {
  const s = ua.toLowerCase();
  if (s.includes("iphone")) return "iPhone";
  if (s.includes("ipad")) return "iPad";
  if (s.includes("android")) return "Android";
  if (s.includes("mac os") || s.includes("macintosh")) return "macOS";
  if (s.includes("windows")) return "Windows PC";
  if (s.includes("linux")) return "Linux PC";
  return "Web Device";
}

function getRoomId(req) {
  return sessionRoom(req);
}

function registerDevice(req, roomId) {
  const rawId = (req.query?.deviceId || req.headers["x-mirave-device"] || "").toString().trim();
  const deviceId = /^[a-zA-Z0-9_-]{6,48}$/.test(rawId) ? rawId : null;
  if (!deviceId) return;
  const ip = getClientIp(req);
  const ua = req.headers["user-agent"] || "";
  const label = parseDeviceLabel(ua);
  const key = `${roomId}|${deviceId}`;
  if (connectedDevices.size < 300 || connectedDevices.has(key)) {
    connectedDevices.set(key, {
      id: deviceId,
      roomId,
      ip,
      device: label,
      lastSeen: Date.now(),
    });
  }
}

function getActiveDevices(roomId = "lan") {
  const cutoff = Date.now() - 90 * 1000;
  for (const [k, v] of connectedDevices.entries()) {
    if (v.lastSeen < cutoff) connectedDevices.delete(k);
  }
  const list = Array.from(connectedDevices.values()).filter((v) => v.roomId === roomId);
  return list.sort((a, b) => b.lastSeen - a.lastSeen);
}

const SAFE_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tiff", ".tif", ".avif", ".heic", ".ico"]);
const SAFE_MEDIA_EXTS = new Set([".mp3", ".flac", ".wav", ".aac", ".m4a", ".ogg", ".opus", ".mp4", ".webm", ".mov", ".mkv", ".avi", ".m4v", ".gif"]);
const SAFE_PDF_EXTS = new Set([".pdf"]);

function isPrivateOrLocalHost(hostname) {
  const h = (hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  const ipVer = net.isIP(h);
  if (ipVer === 4) {
    const parts = h.split(".").map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  } else if (ipVer === 6) {
    if (h === "::1" || h === "::" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("::ffff:")) {
      return true;
    }
  }
  return false;
}

function validateExternalMediaUrl(rawUrl) {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || trimmed.startsWith("-")) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    if (isPrivateOrLocalHost(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

// Nama domain bisa menunjuk ke IP lokal, jadi alamat hasil DNS ikut diperiksa
async function resolvesToPublic(url) {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    const found = await dns.lookup(host, { all: true });
    return found.length > 0 && found.every((a) => !isPrivateOrLocalHost(a.address));
  } catch {
    return false;
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").replace(/[^a-zA-Z0-9.]/g, "").slice(0, 16);
    const id = crypto.randomBytes(6).toString("hex");
    cb(null, `${Date.now()}-${id}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500 MB max local file
});

// Tolak file teks yang menyamar (playlist, SVG, MVG, PostScript) dan .pdf yang bukan PDF
function looksDisguised(file) {
  const head = Buffer.alloc(1024);
  const fd = fs.openSync(file.path, "r");
  const n = fs.readSync(fd, head, 0, head.length, 0);
  fs.closeSync(fd);
  const text = head.subarray(0, n).toString("latin1");
  if (path.extname(file.originalname || "").toLowerCase() === ".pdf") return !text.includes("%PDF-");
  return /^(\xef\xbb\xbf)?\s*(<|#EXTM3U|ffconcat|push |viewbox |%!)/i.test(text);
}

function checkContent(req, res, next) {
  const files = req.files || (req.file ? [req.file] : []);
  if (files.some(looksDisguised)) {
    for (const f of files) fs.rmSync(f.path, { force: true });
    return res.status(400).json({ error: "File content doesn't match its format." });
  }
  next();
}

// Cleanup temp files older than 60 minutes
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const dir of [UPLOADS_DIR, OUTPUTS_DIR]) {
    try {
      for (const entry of fs.readdirSync(dir)) {
        const full = path.join(dir, entry);
        const stat = fs.statSync(full);
        if (stat.mtimeMs < cutoff) {
          fs.rmSync(full, { recursive: true, force: true });
        }
      }
    } catch {
      // ignore cleanup errors
    }
  }
}, 15 * 60 * 1000);

function getLocalIP() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
  return "127.0.0.1";
}

async function hasBinary(cmd) {
  try {
    await execFileAsync("which", [cmd]);
    return true;
  } catch {
    return false;
  }
}

function safeBaseName(name) {
  return path.basename(name, path.extname(name)).replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 60) || "mirave-output";
}

function removeFiles(files = []) {
  for (const f of files) {
    if (f && fs.existsSync(f)) {
      fs.rmSync(f, { force: true });
    }
  }
}

// ---------------------------------------------------------------------------
// Health & LAN QR
// ---------------------------------------------------------------------------
app.get("/api/health", async (req, res) => {
  const [ffmpeg, ffprobe, magick, gs, pdftoppm, ytdlp] = await Promise.all([
    hasBinary("ffmpeg"),
    hasBinary("ffprobe"),
    hasBinary("magick"),
    hasBinary("gs"),
    hasBinary("pdftoppm"),
    hasBinary("yt-dlp"),
  ]);
  const roomId = getRoomId(req);
  registerDevice(req, roomId);
  const lanIp = getLocalIP();
  const host = req.headers.host || "";
  const lanUrl = IS_VERCEL && host ? `https://${host}/?room=${encodeURIComponent(roomId)}` : `http://${lanIp}:${PORT}`;
  const qrDataUrl = await QRCode.toDataURL(lanUrl, {
    margin: 2,
    width: 240,
    color: { dark: "#000000", light: "#ffffff" },
  });

  res.json({
    ok: true,
    roomId,
    lanUrl,
    qrDataUrl,
    devices: getActiveDevices(roomId),
    engines: {
      ffmpeg,
      ffprobe,
      magick,
      gs,
      pdftoppm,
      ytdlCore: true,
      ytdlp,
    },
  });
});

app.get("/api/devices", (req, res) => {
  const roomId = getRoomId(req);
  registerDevice(req, roomId);
  res.json({ ok: true, devices: getActiveDevices(roomId) });
});

// ---------------------------------------------------------------------------
// 1. MEDIA & AUDIO/VIDEO TOOLS (FFmpeg + FFprobe)
// ---------------------------------------------------------------------------
app.post("/api/media/probe", checkDisk, upload.single("file"), checkContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "File not found." });
  const ext = path.extname(req.file.originalname || "").toLowerCase();
  if (!SAFE_MEDIA_EXTS.has(ext)) {
    removeFiles([req.file.path]);
    return res.status(400).json({ error: "Unsupported media format." });
  }
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      req.file.path,
    ], { timeout: EXEC_TIMEOUT_MS });
    const info = JSON.parse(stdout);
    const vStream = (info.streams || []).find((s) => s.codec_type === "video");
    const aStream = (info.streams || []).find((s) => s.codec_type === "audio");
    res.json({
      filename: req.file.originalname,
      size: req.file.size,
      duration: Number(info.format?.duration || 0),
      bitrate: Number(info.format?.bit_rate || 0),
      video: vStream
        ? { codec: vStream.codec_name, width: vStream.width, height: vStream.height }
        : null,
      audio: aStream
        ? { codec: aStream.codec_name, sampleRate: aStream.sample_rate, channels: aStream.channels }
        : null,
    });
  } catch (err) {
    console.error("ffprobe error:", err.message);
    res.status(500).json({ error: "Could not read media metadata." });
  } finally {
    removeFiles([req.file.path]);
  }
});

app.post("/api/media/process", rateLimit(20, 60_000), checkDisk, upload.single("file"), checkContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "File not found." });
  const ext = path.extname(req.file.originalname || "").toLowerCase();
  if (!SAFE_MEDIA_EXTS.has(ext)) {
    removeFiles([req.file.path]);
    return res.status(400).json({ error: "Unsupported media format." });
  }
  const {
    format = "mp3",
    bitrate = "320k",
    quality = "balanced",
    startTime = "",
    endTime = "",
    speed = "1",
    volume = "100",
    resolution = "original",
    fps = "original",
    mute = "false",
  } = req.body;

  const allowedBitrates = new Set(["64k", "96k", "128k", "192k", "256k", "320k"]);
  const safeBitrate = allowedBitrates.has(bitrate) ? bitrate : "320k";
  const allowedFormats = new Set(["mp3", "flac", "wav", "aac", "ogg", "mp4", "webm", "gif"]);
  const targetFmt = allowedFormats.has(format) ? format : "mp3";
  const outExt = targetFmt === "aac" ? "m4a" : targetFmt;
  const outName = `${safeBaseName(req.file.originalname)}-${crypto.randomBytes(3).toString("hex")}.${outExt}`;
  const outPath = path.join(OUTPUTS_DIR, outName);

  const args = ["-y"];
  if (startTime && /^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(startTime.trim())) {
    args.push("-ss", startTime.trim());
  }
  args.push("-i", req.file.path);
  if (endTime && /^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(endTime.trim())) {
    args.push("-to", endTime.trim());
  }

  const spd = Math.min(2.0, Math.max(0.5, parseFloat(speed) || 1.0));
  const vol = Math.min(200, Math.max(10, parseInt(volume, 10) || 100));
  const aFilters = [];
  if (Math.abs(spd - 1.0) > 0.01) aFilters.push(`atempo=${spd.toFixed(2)}`);
  if (vol !== 100) aFilters.push(`volume=${(vol / 100).toFixed(2)}`);

  const vFilters = [];
  if (Math.abs(spd - 1.0) > 0.01) vFilters.push(`setpts=${(1 / spd).toFixed(3)}*PTS`);
  if (resolution === "1080") vFilters.push("scale=-2:1080");
  else if (resolution === "720") vFilters.push("scale=-2:720");
  else if (resolution === "480") vFilters.push("scale=-2:480");
  if (["60", "30", "24"].includes(fps)) vFilters.push(`fps=${fps}`);

  if (["mp3", "flac", "wav", "aac", "ogg"].includes(targetFmt)) {
    args.push("-vn");
    if (aFilters.length) args.push("-af", aFilters.join(","));
    if (targetFmt === "mp3") args.push("-c:a", "libmp3lame", "-b:a", safeBitrate);
    else if (targetFmt === "flac") args.push("-c:a", "flac");
    else if (targetFmt === "wav") args.push("-c:a", "pcm_s16le");
    else if (targetFmt === "aac") args.push("-c:a", "aac", "-b:a", safeBitrate);
    else if (targetFmt === "ogg") args.push("-c:a", "libvorbis", "-b:a", safeBitrate);
  } else if (targetFmt === "mp4") {
    const crf = quality === "compact" ? "28" : quality === "high" ? "19" : "23";
    if (vFilters.length) args.push("-vf", vFilters.join(","));
    args.push("-c:v", "libx264", "-preset", "fast", "-crf", crf, "-pix_fmt", "yuv420p");
    if (mute === "true") {
      args.push("-an");
    } else {
      if (aFilters.length) args.push("-af", aFilters.join(","));
      args.push("-c:a", "aac", "-b:a", "192k");
    }
    args.push("-movflags", "+faststart");
  } else if (targetFmt === "webm") {
    const crf = quality === "compact" ? "34" : quality === "high" ? "24" : "30";
    if (vFilters.length) args.push("-vf", vFilters.join(","));
    args.push("-c:v", "libvpx-vp9", "-crf", crf, "-b:v", "0");
    if (mute === "true") args.push("-an");
    else {
      if (aFilters.length) args.push("-af", aFilters.join(","));
      args.push("-c:a", "libopus");
    }
  } else if (targetFmt === "gif") {
    const gifScale = resolution === "480" ? "480" : "640";
    const gifFps = ["24", "30"].includes(fps) ? fps : "15";
    args.push("-vf", `fps=${gifFps},scale=${gifScale}:-1:flags=lanczos`, "-loop", "0");
  }

  args.push(outPath);

  try {
    await execFileAsync("ffmpeg", args, { maxBuffer: 1024 * 1024 * 20, timeout: EXEC_TIMEOUT_MS });
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: req.file.size,
      outputSize: outStat.size,
    });
  } catch (err) {
    console.error("ffmpeg error:", err.stderr || err.message);
    removeFiles([outPath]);
    res.status(500).json({ error: "FFmpeg could not process the media file." });
  } finally {
    removeFiles([req.file.path]);
  }
});

// ---------------------------------------------------------------------------
// 2. IMAGE TOOLS (ImageMagick - Supports Batch, Rotate, Flip, Filters)
// ---------------------------------------------------------------------------
app.post("/api/image/process", rateLimit(30, 60_000), checkDisk, upload.array("files", 20), checkContent, async (req, res) => {
  const files = req.files || [];
  if (files.length === 0) return res.status(400).json({ error: "Image not found." });
  for (const file of files) {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!SAFE_IMAGE_EXTS.has(ext)) {
      removeFiles(files.map((f) => f.path));
      return res.status(400).json({ error: "Unsupported image format." });
    }
  }
  const {
    format = "webp",
    quality = "85",
    maxWidth = "",
    stripMeta = "true",
    rotate = "0",
    flip = "none",
    filter = "none",
  } = req.body;
  const allowed = new Set(["png", "jpg", "webp", "avif", "ico"]);
  const targetFmt = allowed.has(format) ? format : "webp";
  const q = Math.min(100, Math.max(10, parseInt(quality, 10) || 85));
  const mw = parseInt(maxWidth, 10);
  const rot = parseInt(rotate, 10);

  const results = [];
  try {
    for (const file of files) {
      const outName = `${safeBaseName(file.originalname)}-${crypto.randomBytes(3).toString("hex")}.${targetFmt}`;
      const outPath = path.join(OUTPUTS_DIR, outName);
      const args = [file.path];
      if (stripMeta === "true") args.push("-strip");
      if ([90, 180, 270].includes(rot)) args.push("-rotate", String(rot));
      if (flip === "horizontal") args.push("-flop");
      else if (flip === "vertical") args.push("-flip");
      if (filter === "grayscale") args.push("-colorspace", "Gray");
      else if (filter === "sharpen") args.push("-sharpen", "0x1.5");
      else if (filter === "blur") args.push("-blur", "0x2");
      if (Number.isFinite(mw) && mw >= 16 && mw <= 8000) {
        args.push("-resize", `${mw}x${mw}>`);
      }
      if (targetFmt === "ico") {
        args.push("-define", "icon:auto-resize=256,128,64,48,32,16");
      } else {
        args.push("-quality", String(q));
      }
      args.push(outPath);
      await execFileAsync("magick", args, { timeout: EXEC_TIMEOUT_MS });
      const outStat = fs.statSync(outPath);
      results.push({
        filename: outName,
        url: `/outputs/${outName}`,
        originalSize: file.size,
        outputSize: outStat.size,
      });
    }
    res.json({ ok: true, results, ...results[0] });
  } catch (err) {
    console.error("magick error:", err.stderr || err.message);
    res.status(500).json({ error: "Could not process the image." });
  } finally {
    removeFiles(files.map((f) => f.path));
  }
});

// ---------------------------------------------------------------------------
// 3. PDF TOOLS (Ghostscript + pdftoppm + ImageMagick)
// ---------------------------------------------------------------------------
function hasValidExt(files, allowedSet) {
  return files.every((f) => allowedSet.has(path.extname(f.originalname || "").toLowerCase()));
}

app.post("/api/pdf/merge", rateLimit(20, 60_000), checkDisk, upload.array("files", 25), checkContent, async (req, res) => {
  const files = req.files || [];
  if (files.length < 2) {
    removeFiles(files.map((f) => f.path));
    return res.status(400).json({ error: "Pick at least 2 PDF files to merge." });
  }
  if (!hasValidExt(files, SAFE_PDF_EXTS)) {
    removeFiles(files.map((f) => f.path));
    return res.status(400).json({ error: "All files must be .pdf." });
  }
  const outName = `merged-${crypto.randomBytes(4).toString("hex")}.pdf`;
  const outPath = path.join(OUTPUTS_DIR, outName);
  const totalIn = files.reduce((acc, f) => acc + f.size, 0);

  try {
    await execFileAsync(
      "gs",
      [
        "-dSAFER",
        "-dBATCH",
        "-dNOPAUSE",
        "-q",
        "-sDEVICE=pdfwrite",
        `-sOutputFile=${outPath}`,
        ...files.map((f) => f.path),
      ],
      { timeout: EXEC_TIMEOUT_MS }
    );
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: totalIn,
      outputSize: outStat.size,
    });
  } catch (err) {
    console.error("gs merge error:", err.stderr || err.message);
    removeFiles([outPath]);
    res.status(500).json({ error: "Could not merge the PDFs." });
  } finally {
    removeFiles(files.map((f) => f.path));
  }
});

app.post("/api/pdf/compress", rateLimit(20, 60_000), checkDisk, upload.single("file"), checkContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "PDF file not found." });
  if (!hasValidExt([req.file], SAFE_PDF_EXTS)) {
    removeFiles([req.file.path]);
    return res.status(400).json({ error: "File must be a .pdf." });
  }
  const level = req.body.level || "ebook";
  const presetMap = { screen: "/screen", ebook: "/ebook", printer: "/printer" };
  const gsPreset = presetMap[level] || "/ebook";
  const outName = `${safeBaseName(req.file.originalname)}-compressed-${crypto.randomBytes(3).toString("hex")}.pdf`;
  const outPath = path.join(OUTPUTS_DIR, outName);

  try {
    await execFileAsync(
      "gs",
      [
        "-dSAFER",
        "-sDEVICE=pdfwrite",
        "-dCompatibilityLevel=1.4",
        `-dPDFSETTINGS=${gsPreset}`,
        "-dNOPAUSE",
        "-dQUIET",
        "-dBATCH",
        `-sOutputFile=${outPath}`,
        req.file.path,
      ],
      { timeout: EXEC_TIMEOUT_MS }
    );
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: req.file.size,
      outputSize: outStat.size,
    });
  } catch (err) {
    console.error("gs compress error:", err.stderr || err.message);
    removeFiles([outPath]);
    res.status(500).json({ error: "Could not compress the PDF." });
  } finally {
    removeFiles([req.file.path]);
  }
});

app.post("/api/pdf/split", rateLimit(20, 60_000), checkDisk, upload.single("file"), checkContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "PDF file not found." });
  if (!hasValidExt([req.file], SAFE_PDF_EXTS)) {
    removeFiles([req.file.path]);
    return res.status(400).json({ error: "File must be a .pdf." });
  }
  const pages = (req.body.pages || "1").replace(/\s+/g, "");
  if (!/^[0-9,-]+$/.test(pages) || pages.length > 64) {
    removeFiles([req.file.path]);
    return res.status(400).json({ error: "Invalid page range. Example: 1-3 or 1,3,5" });
  }
  const outName = `${safeBaseName(req.file.originalname)}-p${pages.replace(/,/g, "_")}-${crypto.randomBytes(2).toString("hex")}.pdf`;
  const outPath = path.join(OUTPUTS_DIR, outName);

  try {
    await execFileAsync(
      "gs",
      [
        "-dSAFER",
        "-sDEVICE=pdfwrite",
        "-dNOPAUSE",
        "-dBATCH",
        "-dQUIET",
        `-sPageList=${pages}`,
        `-sOutputFile=${outPath}`,
        req.file.path,
      ],
      { timeout: EXEC_TIMEOUT_MS }
    );
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: req.file.size,
      outputSize: outStat.size,
    });
  } catch (err) {
    console.error("gs split error:", err.stderr || err.message);
    removeFiles([outPath]);
    res.status(500).json({ error: "Could not split the PDF." });
  } finally {
    removeFiles([req.file.path]);
  }
});

app.post("/api/pdf/to-images", rateLimit(20, 60_000), checkDisk, upload.single("file"), checkContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "PDF file not found." });
  if (!hasValidExt([req.file], SAFE_PDF_EXTS)) {
    removeFiles([req.file.path]);
    return res.status(400).json({ error: "File must be a .pdf." });
  }
  const prefix = `pdfpage-${crypto.randomBytes(4).toString("hex")}`;
  const outPrefix = path.join(OUTPUTS_DIR, prefix);
  try {
    await execFileAsync("pdftoppm", ["-png", "-r", "150", req.file.path, outPrefix], { timeout: EXEC_TIMEOUT_MS });
    const generated = fs
      .readdirSync(OUTPUTS_DIR)
      .filter((f) => f.startsWith(prefix) && f.endsWith(".png"))
      .sort();
    res.json({
      ok: true,
      pages: generated.map((name) => ({ filename: name, url: `/outputs/${name}` })),
    });
  } catch (err) {
    console.error("pdftoppm error:", err.stderr || err.message);
    res.status(500).json({ error: "Could not convert the PDF to PNG." });
  } finally {
    removeFiles([req.file.path]);
  }
});

app.post("/api/pdf/from-images", rateLimit(20, 60_000), checkDisk, upload.array("files", 30), checkContent, async (req, res) => {
  const files = req.files || [];
  if (files.length === 0) return res.status(400).json({ error: "Pick at least 1 image." });
  if (!hasValidExt(files, SAFE_IMAGE_EXTS)) {
    removeFiles(files.map((f) => f.path));
    return res.status(400).json({ error: "Unsupported image format." });
  }
  const outName = `images-to-pdf-${crypto.randomBytes(4).toString("hex")}.pdf`;
  const outPath = path.join(OUTPUTS_DIR, outName);
  const totalIn = files.reduce((acc, f) => acc + f.size, 0);

  try {
    await execFileAsync("magick", [...files.map((f) => f.path), "-auto-orient", outPath], { timeout: EXEC_TIMEOUT_MS });
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: totalIn,
      outputSize: outStat.size,
    });
  } catch (err) {
    console.error("magick img2pdf error:", err.stderr || err.message);
    removeFiles([outPath]);
    res.status(500).json({ error: "Could not create a PDF from the images." });
  } finally {
    removeFiles(files.map((f) => f.path));
  }
});

app.post("/api/pdf/rotate", rateLimit(20, 60_000), checkDisk, upload.single("file"), checkContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "PDF file not found." });
  if (!hasValidExt([req.file], SAFE_PDF_EXTS)) {
    removeFiles([req.file.path]);
    return res.status(400).json({ error: "File must be a .pdf." });
  }
  const deg = parseInt(req.body.angle || "90", 10);
  const angle = [90, 180, 270].includes(deg) ? deg : 90;
  const psRotate = angle === 90 ? 3 : angle === 180 ? 2 : 1; // Ghostscript PageOrientation 0..3
  const outName = `${safeBaseName(req.file.originalname)}-rot${angle}-${crypto.randomBytes(2).toString("hex")}.pdf`;
  const outPath = path.join(OUTPUTS_DIR, outName);

  try {
    await execFileAsync(
      "gs",
      [
        "-dSAFER",
        "-sDEVICE=pdfwrite",
        "-dNOPAUSE",
        "-dBATCH",
        "-dQUIET",
        "-dAutoRotatePages=/None",
        "-c",
        `<</Orientation ${psRotate}>> setpagedevice`,
        "-f",
        req.file.path,
        `-sOutputFile=${outPath}`,
      ],
      { timeout: EXEC_TIMEOUT_MS }
    );
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: req.file.size,
      outputSize: outStat.size,
    });
  } catch (err) {
    console.error("gs rotate error:", err.stderr || err.message);
    removeFiles([outPath]);
    res.status(500).json({ error: "Could not rotate the PDF." });
  } finally {
    removeFiles([req.file.path]);
  }
});

// ---------------------------------------------------------------------------
// 4. QR CODE STUDIO (Supports size & error correction)
// ---------------------------------------------------------------------------
app.post("/api/util/qr", async (req, res) => {
  const { text = "", dark = "#000000", light = "#ffffff", ecLevel = "M", size = 512 } = req.body || {};
  const payload = String(text || "").trim();
  if (!payload) return res.status(400).json({ error: "Text or URL cannot be empty." });
  const width = Math.min(1024, Math.max(128, parseInt(size, 10) || 512));
  const safeDark = /^#[0-9a-fA-F]{6}$/.test(String(dark)) ? String(dark) : "#000000";
  const safeLight = /^#[0-9a-fA-F]{6}$/.test(String(light)) ? String(light) : "#ffffff";
  try {
    const opts = {
      width,
      margin: 2,
      errorCorrectionLevel: ["L", "M", "Q", "H"].includes(ecLevel) ? ecLevel : "M",
      color: { dark: safeDark, light: safeLight },
    };
    const [pngDataUrl, svg] = await Promise.all([
      QRCode.toDataURL(payload, opts),
      QRCode.toString(payload, { ...opts, type: "svg" }),
    ]);
    res.json({ ok: true, pngDataUrl, svg });
  } catch (err) {
    res.status(500).json({ error: `Failed to generate QR Code: ${err.message}` });
  }
});

// ---------------------------------------------------------------------------
// 5. VIDEO / AUDIO DOWNLOADER (YouTube via ytdl-core, others via yt-dlp if available)
// ---------------------------------------------------------------------------
app.post("/api/download/info", rateLimit(30, 60_000), async (req, res) => {
  const safeUrl = validateExternalMediaUrl(req.body?.url);
  if (!safeUrl || !(await resolvesToPublic(safeUrl))) {
    return res.status(400).json({ error: "Invalid or blocked media URL." });
  }

  if (isYouTubeUrl(safeUrl)) {
    try {
      const info = await ytdlClient.getInfo(safeUrl);
      const vd = info.videoDetails;
      const thumbs = vd.thumbnails || [];
      const thumb = thumbs[thumbs.length - 1]?.url || "";
      const formats = [];
      const muxed = (info.formats || []).filter((f) => f.hasVideo && f.hasAudio);
      const seenQ = new Set();
      for (const f of muxed) {
        if (f.qualityLabel && !seenQ.has(f.qualityLabel)) {
          seenQ.add(f.qualityLabel);
          formats.push({
            itag: String(f.itag),
            label: `MP4 Video (${f.qualityLabel})`,
            ext: "mp4",
            type: "video",
          });
        }
      }
      formats.push({ itag: "bestaudio", label: "Audio Terbaik (M4A / WebM)", ext: "m4a", type: "audio" });
      return res.json({
        ok: true,
        source: "youtube",
        title: vd.title,
        author: vd.author?.name || "YouTube",
        duration: Number(vd.lengthSeconds || 0),
        thumbnail: thumb,
        formats,
      });
    } catch (err) {
      console.error("ytdl info error:", err.message);
      return res.status(500).json({ error: "Could not fetch YouTube info." });
    }
  }

  // Fallback to yt-dlp for TikTok / IG / SoundCloud / etc. (strictly --no-exec --no-config --)
  if (await hasBinary("yt-dlp")) {
    try {
      const { stdout } = await execFileAsync(
        "yt-dlp",
        ["--dump-single-json", "--no-warnings", "--no-exec", "--no-config", "--no-playlist", "--", safeUrl],
        { timeout: 30_000 }
      );
      const data = JSON.parse(stdout);
      return res.json({
        ok: true,
        source: "yt-dlp",
        title: data.title || "Media",
        author: data.uploader || data.extractor_key || "Web",
        duration: Number(data.duration || 0),
        thumbnail: data.thumbnail || "",
        formats: [
          { itag: "ytdlp-mp4", label: "MP4 Video (Terbaik)", ext: "mp4", type: "video" },
          { itag: "ytdlp-mp3", label: "MP3 Audio (320kbps)", ext: "mp3", type: "audio" },
        ],
      });
    } catch (err) {
      console.error("yt-dlp info error:", err.message);
      return res.status(500).json({ error: "Could not read media info from that URL." });
    }
  }

  return res.status(400).json({
    error: "This URL needs yt-dlp on your system. YouTube works out of the box; install yt-dlp for TikTok/IG.",
  });
});

app.get("/api/download/stream", rateLimit(20, 60_000), async (req, res) => {
  const { url = "", itag = "bestaudio", title = "mirave-media", ext = "mp4" } = req.query;
  const safeUrl = validateExternalMediaUrl(String(url));
  if (!safeUrl || !(await resolvesToPublic(safeUrl))) return res.status(400).send("URL tidak valid atau tidak diizinkan");
  const cleanName = `${safeBaseName(String(title))}.${ext === "mp3" || ext === "m4a" ? ext : "mp4"}`;

  if (isYouTubeUrl(safeUrl) && !String(itag).startsWith("ytdlp-")) {
    try {
      res.setHeader("Content-Disposition", `attachment; filename="${cleanName}"`);
      const opt = itag === "bestaudio" ? { filter: "audioonly", quality: "highestaudio" } : { quality: String(itag).replace(/[^0-9]/g, "") || "highest" };
      const stream = await ytdlClient.download(safeUrl, opt);
      if (typeof stream?.pipe !== "function") {
        throw new Error("Stream unavailable");
      }
      stream.on("error", (err) => {
        console.error("ytdl stream error:", err.message);
        if (!res.headersSent) res.status(502).send("Gagal mengunduh stream");
        else res.end();
      });
      req.on("close", () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.pipe(res);
      return;
    } catch (err) {
      console.error("ytdl stream init error:", err.message);
      return res.status(500).send("Gagal memulai unduhan");
    }
  }

  if (await hasBinary("yt-dlp")) {
    res.setHeader("Content-Disposition", `attachment; filename="${cleanName}"`);
    const args =
      itag === "ytdlp-mp3"
        ? ["--no-exec", "--no-config", "--no-playlist", "-x", "--audio-format", "mp3", "-o", "-", "--", safeUrl]
        : ["--no-exec", "--no-config", "--no-playlist", "-f", "bv*+ba/b", "--merge-output-format", "mp4", "-o", "-", "--", safeUrl];
    const child = spawn("yt-dlp", args);
    child.stdout.pipe(res);
    child.on("error", () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    req.on("close", () => {
      if (!child.killed) child.kill("SIGKILL");
    });
    return;
  }

  res.status(400).send("Unsupported download source");
});

// Global error handler (prevent stack trace / path leaks)
app.use((err, _req, res, _next) => {
  console.error("Server error:", err.message);
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "File is larger than the 500 MB limit." });
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON." });
  }
  res.status(err.status || 500).json({ error: "Terjadi kesalahan pada server." });
});

if (!IS_VERCEL) {
  app.listen(PORT, "0.0.0.0", () => {
    const ip = getLocalIP();
    console.log(`\n  Mirave Tools berjalan di:`);
    console.log(`  - Lokal : http://localhost:${PORT}`);
    console.log(`  - Wi-Fi : http://${ip}:${PORT}\n`);
  });
}

export default app;
