import express from "express";
import cors from "cors";
import multer from "multer";
import QRCode from "qrcode";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const ytdl = require("@distube/ytdl-core");
import { execFile, spawn } from "child_process";
import { promisify } from "util";
import fs from "fs";
import path from "path";
import os from "os";
import crypto from "crypto";
import { fileURLToPath } from "url";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3030;

const UPLOADS_DIR = path.join(__dirname, "uploads");
const OUTPUTS_DIR = path.join(__dirname, "outputs");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(OUTPUTS_DIR, { recursive: true });

app.use(cors());
app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use("/outputs", express.static(OUTPUTS_DIR));

// Track active connected devices on LAN / localhost
const connectedDevices = new Map();

function parseDeviceLabel(ua = "") {
  const s = ua.toLowerCase();
  if (s.includes("iphone")) return "iPhone";
  if (s.includes("ipad")) return "iPad";
  if (s.includes("android")) return "Android";
  if (s.includes("mac os") || s.includes("macintosh")) return "macOS";
  if (s.includes("windows")) return "Windows PC";
  if (s.includes("linux")) return "Linux PC";
  return "Perangkat Web";
}

app.use((req, _res, next) => {
  if (req.path.startsWith("/api/") || req.path === "/") {
    const rawIp = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "127.0.0.1").toString();
    const ip = rawIp.replace(/^::ffff:/, "");
    const ua = req.headers["user-agent"] || "";
    const key = `${ip}|${parseDeviceLabel(ua)}`;
    connectedDevices.set(key, {
      ip: ip === "::1" ? "127.0.0.1" : ip,
      device: parseDeviceLabel(ua),
      lastSeen: Date.now(),
    });
  }
  next();
});

function getActiveDevices() {
  const cutoff = Date.now() - 3 * 60 * 1000;
  for (const [k, v] of connectedDevices.entries()) {
    if (v.lastSeen < cutoff) connectedDevices.delete(k);
  }
  return Array.from(connectedDevices.values()).sort((a, b) => b.lastSeen - a.lastSeen);
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || "";
    const id = crypto.randomBytes(6).toString("hex");
    cb(null, `${Date.now()}-${id}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500 MB max local file
});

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
app.get("/api/health", async (_req, res) => {
  const [ffmpeg, ffprobe, magick, gs, pdftoppm, ytdlp] = await Promise.all([
    hasBinary("ffmpeg"),
    hasBinary("ffprobe"),
    hasBinary("magick"),
    hasBinary("gs"),
    hasBinary("pdftoppm"),
    hasBinary("yt-dlp"),
  ]);
  const lanIp = getLocalIP();
  const lanUrl = `http://${lanIp}:${PORT}`;
  const qrDataUrl = await QRCode.toDataURL(lanUrl, {
    margin: 2,
    width: 240,
    color: { dark: "#000000", light: "#ffffff" },
  });

  res.json({
    ok: true,
    lanUrl,
    qrDataUrl,
    devices: getActiveDevices(),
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

app.get("/api/devices", (_req, res) => {
  res.json({ ok: true, devices: getActiveDevices() });
});

// ---------------------------------------------------------------------------
// 1. MEDIA & AUDIO/VIDEO TOOLS (FFmpeg + FFprobe)
// ---------------------------------------------------------------------------
app.post("/api/media/probe", upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "File tidak ditemukan." });
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      req.file.path,
    ]);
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
    res.status(500).json({ error: `Gagal membaca metadata media: ${err.message}` });
  } finally {
    removeFiles([req.file.path]);
  }
});

app.post("/api/media/process", upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "File tidak ditemukan." });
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
    if (targetFmt === "mp3") args.push("-c:a", "libmp3lame", "-b:a", bitrate);
    else if (targetFmt === "flac") args.push("-c:a", "flac");
    else if (targetFmt === "wav") args.push("-c:a", "pcm_s16le");
    else if (targetFmt === "aac") args.push("-c:a", "aac", "-b:a", bitrate);
    else if (targetFmt === "ogg") args.push("-c:a", "libvorbis", "-b:a", bitrate);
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
    await execFileAsync("ffmpeg", args, { maxBuffer: 1024 * 1024 * 20 });
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: req.file.size,
      outputSize: outStat.size,
    });
  } catch (err) {
    removeFiles([outPath]);
    res.status(500).json({ error: `FFmpeg gagal memproses: ${err.stderr || err.message}` });
  } finally {
    removeFiles([req.file.path]);
  }
});

// ---------------------------------------------------------------------------
// 2. IMAGE TOOLS (ImageMagick - Supports Batch, Rotate, Flip, Filters)
// ---------------------------------------------------------------------------
app.post("/api/image/process", upload.array("files", 20), async (req, res) => {
  const files = req.files || [];
  if (files.length === 0) return res.status(400).json({ error: "Gambar tidak ditemukan." });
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
      await execFileAsync("magick", args);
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
    res.status(500).json({ error: `Gagal memproses gambar: ${err.stderr || err.message}` });
  } finally {
    removeFiles(files.map((f) => f.path));
  }
});

// ---------------------------------------------------------------------------
// 3. PDF TOOLS (Ghostscript + pdftoppm + ImageMagick)
// ---------------------------------------------------------------------------
app.post("/api/pdf/merge", upload.array("files", 25), async (req, res) => {
  const files = req.files || [];
  if (files.length < 2) {
    removeFiles(files.map((f) => f.path));
    return res.status(400).json({ error: "Pilih minimal 2 file PDF untuk digabungkan." });
  }
  const outName = `merged-${crypto.randomBytes(4).toString("hex")}.pdf`;
  const outPath = path.join(OUTPUTS_DIR, outName);
  const totalIn = files.reduce((acc, f) => acc + f.size, 0);

  try {
    await execFileAsync("gs", [
      "-dBATCH",
      "-dNOPAUSE",
      "-q",
      "-sDEVICE=pdfwrite",
      `-sOutputFile=${outPath}`,
      ...files.map((f) => f.path),
    ]);
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: totalIn,
      outputSize: outStat.size,
    });
  } catch (err) {
    removeFiles([outPath]);
    res.status(500).json({ error: `Gagal menggabungkan PDF: ${err.stderr || err.message}` });
  } finally {
    removeFiles(files.map((f) => f.path));
  }
});

app.post("/api/pdf/compress", upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "File PDF tidak ditemukan." });
  const level = req.body.level || "ebook";
  const presetMap = { screen: "/screen", ebook: "/ebook", printer: "/printer" };
  const gsPreset = presetMap[level] || "/ebook";
  const outName = `${safeBaseName(req.file.originalname)}-compressed-${crypto.randomBytes(3).toString("hex")}.pdf`;
  const outPath = path.join(OUTPUTS_DIR, outName);

  try {
    await execFileAsync("gs", [
      "-sDEVICE=pdfwrite",
      "-dCompatibilityLevel=1.4",
      `-dPDFSETTINGS=${gsPreset}`,
      "-dNOPAUSE",
      "-dQUIET",
      "-dBATCH",
      `-sOutputFile=${outPath}`,
      req.file.path,
    ]);
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: req.file.size,
      outputSize: outStat.size,
    });
  } catch (err) {
    removeFiles([outPath]);
    res.status(500).json({ error: `Gagal mengompres PDF: ${err.stderr || err.message}` });
  } finally {
    removeFiles([req.file.path]);
  }
});

app.post("/api/pdf/split", upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "File PDF tidak ditemukan." });
  const pages = (req.body.pages || "1").replace(/\s+/g, "");
  if (!/^[0-9,-]+$/.test(pages)) {
    removeFiles([req.file.path]);
    return res.status(400).json({ error: "Format halaman tidak valid. Contoh: 1-3 atau 1,3,5" });
  }
  const outName = `${safeBaseName(req.file.originalname)}-p${pages.replace(/,/g, "_")}-${crypto.randomBytes(2).toString("hex")}.pdf`;
  const outPath = path.join(OUTPUTS_DIR, outName);

  try {
    await execFileAsync("gs", [
      "-sDEVICE=pdfwrite",
      "-dNOPAUSE",
      "-dBATCH",
      "-dQUIET",
      `-sPageList=${pages}`,
      `-sOutputFile=${outPath}`,
      req.file.path,
    ]);
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: req.file.size,
      outputSize: outStat.size,
    });
  } catch (err) {
    removeFiles([outPath]);
    res.status(500).json({ error: `Gagal memisahkan PDF: ${err.stderr || err.message}` });
  } finally {
    removeFiles([req.file.path]);
  }
});

app.post("/api/pdf/to-images", upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "File PDF tidak ditemukan." });
  const prefix = `pdfpage-${crypto.randomBytes(4).toString("hex")}`;
  const outPrefix = path.join(OUTPUTS_DIR, prefix);
  try {
    await execFileAsync("pdftoppm", ["-png", "-r", "150", req.file.path, outPrefix]);
    const generated = fs
      .readdirSync(OUTPUTS_DIR)
      .filter((f) => f.startsWith(prefix) && f.endsWith(".png"))
      .sort();
    res.json({
      ok: true,
      pages: generated.map((name) => ({ filename: name, url: `/outputs/${name}` })),
    });
  } catch (err) {
    res.status(500).json({ error: `Gagal mengonversi PDF ke PNG: ${err.stderr || err.message}` });
  } finally {
    removeFiles([req.file.path]);
  }
});

app.post("/api/pdf/from-images", upload.array("files", 30), async (req, res) => {
  const files = req.files || [];
  if (files.length === 0) return res.status(400).json({ error: "Pilih minimal 1 gambar." });
  const outName = `images-to-pdf-${crypto.randomBytes(4).toString("hex")}.pdf`;
  const outPath = path.join(OUTPUTS_DIR, outName);
  const totalIn = files.reduce((acc, f) => acc + f.size, 0);

  try {
    await execFileAsync("magick", [...files.map((f) => f.path), "-auto-orient", outPath]);
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: totalIn,
      outputSize: outStat.size,
    });
  } catch (err) {
    removeFiles([outPath]);
    res.status(500).json({ error: `Gagal membuat PDF dari gambar: ${err.stderr || err.message}` });
  } finally {
    removeFiles(files.map((f) => f.path));
  }
});

app.post("/api/pdf/rotate", upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "File PDF tidak ditemukan." });
  const deg = parseInt(req.body.angle || "90", 10);
  const angle = [90, 180, 270].includes(deg) ? deg : 90;
  const psRotate = angle === 90 ? 3 : angle === 180 ? 2 : 1; // Ghostscript PageOrientation 0..3
  const outName = `${safeBaseName(req.file.originalname)}-rot${angle}-${crypto.randomBytes(2).toString("hex")}.pdf`;
  const outPath = path.join(OUTPUTS_DIR, outName);

  try {
    await execFileAsync("gs", [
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
    ]);
    const outStat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: outName,
      url: `/outputs/${outName}`,
      originalSize: req.file.size,
      outputSize: outStat.size,
    });
  } catch (err) {
    removeFiles([outPath]);
    res.status(500).json({ error: `Gagal memutar PDF: ${err.stderr || err.message}` });
  } finally {
    removeFiles([req.file.path]);
  }
});

// ---------------------------------------------------------------------------
// 4. QR CODE STUDIO (Supports size & error correction)
// ---------------------------------------------------------------------------
app.post("/api/util/qr", async (req, res) => {
  const { text = "", dark = "#000000", light = "#ffffff", ecLevel = "M", size = 512 } = req.body;
  if (!text.trim()) return res.status(400).json({ error: "Teks atau URL tidak boleh kosong." });
  const width = Math.min(1024, Math.max(128, parseInt(size, 10) || 512));
  try {
    const opts = {
      width,
      margin: 2,
      errorCorrectionLevel: ["L", "M", "Q", "H"].includes(ecLevel) ? ecLevel : "M",
      color: { dark, light },
    };
    const [pngDataUrl, svg] = await Promise.all([
      QRCode.toDataURL(text, opts),
      QRCode.toString(text, { ...opts, type: "svg" }),
    ]);
    res.json({ ok: true, pngDataUrl, svg });
  } catch (err) {
    res.status(500).json({ error: `Gagal membuat QR Code: ${err.message}` });
  }
});

// ---------------------------------------------------------------------------
// 5. VIDEO / AUDIO DOWNLOADER (YouTube via ytdl-core, others via yt-dlp if available)
// ---------------------------------------------------------------------------
app.post("/api/download/info", async (req, res) => {
  const { url = "" } = req.body;
  if (!url.trim()) return res.status(400).json({ error: "Masukkan URL video atau musik." });

  if (ytdl.validateURL(url)) {
    try {
      const info = await ytdl.getInfo(url);
      const vd = info.videoDetails;
      const thumbs = vd.thumbnails || [];
      const thumb = thumbs[thumbs.length - 1]?.url || "";
      const formats = [];
      const muxed = ytdl.filterFormats(info.formats, "audioandvideo");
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
      return res.status(500).json({ error: `Gagal mengambil info YouTube: ${err.message}` });
    }
  }

  // Fallback to yt-dlp for TikTok / IG / SoundCloud / etc.
  if (await hasBinary("yt-dlp")) {
    try {
      const { stdout } = await execFileAsync("yt-dlp", ["--dump-single-json", "--no-warnings", url]);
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
      return res.status(500).json({ error: `yt-dlp gagal membaca URL: ${err.message}` });
    }
  }

  return res.status(400).json({
    error: "URL ini membutuhkan yt-dlp di sistem Anda. Untuk saat ini YouTube didukung langsung; pasang yt-dlp untuk TikTok/IG.",
  });
});

app.get("/api/download/stream", async (req, res) => {
  const { url = "", itag = "bestaudio", title = "mirave-media", ext = "mp4" } = req.query;
  if (!url) return res.status(400).send("URL required");
  const cleanName = `${safeBaseName(String(title))}.${ext === "mp3" || ext === "m4a" ? ext : "mp4"}`;

  if (ytdl.validateURL(String(url)) && !String(itag).startsWith("ytdlp-")) {
    try {
      res.setHeader("Content-Disposition", `attachment; filename="${cleanName}"`);
      const opt = itag === "bestaudio" ? { filter: "audioonly", quality: "highestaudio" } : { quality: String(itag) };
      ytdl(String(url), opt).pipe(res);
      return;
    } catch (err) {
      return res.status(500).send(err.message);
    }
  }

  if (await hasBinary("yt-dlp")) {
    res.setHeader("Content-Disposition", `attachment; filename="${cleanName}"`);
    const args =
      itag === "ytdlp-mp3"
        ? ["-x", "--audio-format", "mp3", "-o", "-", String(url)]
        : ["-f", "bv*+ba/b", "--merge-output-format", "mp4", "-o", "-", String(url)];
    const child = spawn("yt-dlp", args);
    child.stdout.pipe(res);
    child.on("error", () => res.end());
    return;
  }

  res.status(400).send("Unsupported download source");
});

app.listen(PORT, "0.0.0.0", () => {
  const ip = getLocalIP();
  console.log(`\n  Mirave Tools berjalan di:`);
  console.log(`  - Lokal : http://localhost:${PORT}`);
  console.log(`  - Wi-Fi : http://${ip}:${PORT}\n`);
});
