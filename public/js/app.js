(() => {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const t = (key, vars) => (window.miraveI18n ? window.miraveI18n.t(key, vars) : key);

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url, allowRelative = true) {
    const s = String(url ?? "").trim();
    if (!s) return "";
    if (allowRelative && (s.startsWith("/") || s.startsWith("icons/") || s.startsWith("blob:"))) return escapeHtml(s);
    try {
      const u = new URL(s);
      if (u.protocol === "http:" || u.protocol === "https:") return escapeHtml(u.toString());
    } catch {}
    return "";
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
  }

  function formatDuration(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function showResult(el, data, previewType = null) {
    el.style.display = "flex";
    el.classList.remove("error");
    if (data.error) {
      el.classList.add("error");
      el.innerHTML = `<div class="result-meta"><strong>${escapeHtml(t("res_failed"))}</strong><span>${escapeHtml(data.error)}</span></div>`;
      return;
    }

    if (Array.isArray(data.results) && data.results.length > 1) {
      el.innerHTML = `
        <div class="result-meta" style="width:100%;">
          <strong>${escapeHtml(t("res_done_multi", { n: data.results.length }))}</strong>
          <ul class="file-list" style="margin-top:8px;">
            ${data.results
              .map((r) => {
                const saved = r.originalSize && r.outputSize ? Math.round(((r.originalSize - r.outputSize) / r.originalSize) * 100) : 0;
                const fn = escapeHtml(r.filename);
                const href = safeUrl(r.url);
                return `<li><span>${fn} <small style="color:var(--text-muted)">(${formatBytes(r.outputSize)}${saved > 0 ? `, -${saved}%` : ""})</small></span><a class="btn-secondary btn-sm" href="${href}" download="${fn}">${escapeHtml(t("res_download"))}</a></li>`;
              })
              .join("")}
          </ul>
        </div>
      `;
      return;
    }

    const saved =
      data.originalSize && data.outputSize
        ? Math.round(((data.originalSize - data.outputSize) / data.originalSize) * 100)
        : null;
    const sizeText =
      data.originalSize && data.outputSize
        ? `${formatBytes(data.originalSize)} → ${formatBytes(data.outputSize)}${saved > 0 ? ` (${t("res_saved", { pct: saved })})` : ""}`
        : formatBytes(data.outputSize || 0);

    const safeFileUrl = safeUrl(data.url);
    const safeFilename = escapeHtml(data.filename);
    let previewHtml = "";
    if (previewType === "audio") {
      previewHtml = `<audio class="media-preview" controls src="${safeFileUrl}"></audio>`;
    } else if (previewType === "video") {
      previewHtml = `<video class="media-preview" controls src="${safeFileUrl}"></video>`;
    } else if (previewType === "image") {
      previewHtml = `<img class="media-preview" style="object-fit:contain;" src="${safeFileUrl}" alt="${safeFilename}">`;
    }

    el.innerHTML = `
      <div class="result-meta">
        <strong>${safeFilename}</strong>
        <span>${escapeHtml(sizeText)}</span>
      </div>
      <a class="btn-primary btn-sm" href="${safeFileUrl}" download="${safeFilename}">${escapeHtml(t("res_download_file"))}</a>
      ${previewHtml}
    `;
  }

  function setupDropzone(zoneId, inputId, onFiles) {
    const zone = $(zoneId);
    const input = $(inputId);
    if (!zone || !input) return;
    zone.addEventListener("click", () => {
      input.value = "";
      input.click();
    });
    zone.addEventListener("dragover", (e) => {
      e.preventDefault();
      zone.classList.add("dragover");
    });
    zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
    zone.addEventListener("drop", (e) => {
      e.preventDefault();
      zone.classList.remove("dragover");
      if (e.dataTransfer.files?.length) onFiles(Array.from(e.dataTransfer.files));
    });
    input.addEventListener("change", () => {
      if (input.files?.length) onFiles(Array.from(input.files));
    });
  }

  // -------------------------------------------------------------------------
  // Navigation & Search
  // -------------------------------------------------------------------------
  function setSidebarOpen(open) {
    $("#sidebar")?.classList.toggle("open", open);
    $("#sidebar-backdrop")?.classList.toggle("open", open);
  }

  function switchView(viewId, subtab) {
    $$(".nav-item").forEach((n) => n.classList.toggle("active", n.dataset.view === viewId));
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${viewId}`));
    setSidebarOpen(false);

    if (subtab) {
      const container = $(`#view-${viewId}`);
      const btn = container?.querySelector(`.tab-btn[data-tab="${subtab}"]`);
      if (btn) btn.click();
    }
  }

  $$(".nav-item").forEach((item) => item.addEventListener("click", () => switchView(item.dataset.view)));
  $$(".tool-card").forEach((card) => card.addEventListener("click", () => switchView(card.dataset.jump, card.dataset.subtab)));
  $("#btn-mobile-menu")?.addEventListener("click", () => setSidebarOpen(!$("#sidebar")?.classList.contains("open")));
  $("#sidebar-backdrop")?.addEventListener("click", () => setSidebarOpen(false));

  $$(".tabs").forEach((tabBar) => {
    tabBar.addEventListener("click", (e) => {
      const btn = e.target.closest(".tab-btn");
      if (!btn) return;
      const view = tabBar.closest(".view");
      view.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      view.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${btn.dataset.tab}`));
    });
  });

  const searchInput = $("#tool-search-input");
  searchInput?.addEventListener("input", () => {
    const q = searchInput.value.trim().toLowerCase();
    if (q && !$("#view-overview").classList.contains("active")) switchView("overview");
    let visibleCount = 0;
    $$(".tool-card").forEach((card) => {
      const hay = `${card.textContent} ${card.dataset.keywords || ""}`.toLowerCase();
      const hidden = q.length > 0 && !hay.includes(q);
      card.classList.toggle("hidden", hidden);
      if (!hidden) visibleCount++;
    });
    const emptyEl = $("#overview-empty");
    if (emptyEl) emptyEl.style.display = visibleCount === 0 ? "block" : "none";
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
      e.preventDefault();
      searchInput?.focus();
    }
  });

  // -------------------------------------------------------------------------
  // Health, Connected Devices & LAN QR Modal
  // -------------------------------------------------------------------------
  function getToolsRoomId() {
    const h = window.location.hostname || "";
    const isLocal = ["localhost", "127.0.0.1"].includes(h) || /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);
    if (isLocal) return "";
    try {
      const params = new URLSearchParams(window.location.search);
      let room = (params.get("room") || "").trim();
      if (!/^[a-zA-Z0-9_-]{4,32}$/.test(room)) {
        room = (localStorage.getItem("mirave_tools_room") || "").trim();
      }
      if (!/^[a-zA-Z0-9_-]{4,32}$/.test(room)) {
        const bytes = new Uint8Array(6);
        crypto.getRandomValues(bytes);
        room = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      }
      localStorage.setItem("mirave_tools_room", room);
      if (params.get("room") !== room) {
        params.set("room", room);
        window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}${window.location.hash || ""}`);
      }
      return room;
    } catch {
      return "";
    }
  }

  function getToolsDeviceId() {
    try {
      let id = (localStorage.getItem("mirave_tools_device_id") || "").trim();
      if (!/^[a-zA-Z0-9_-]{6,48}$/.test(id)) {
        const bytes = new Uint8Array(8);
        crypto.getRandomValues(bytes);
        id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
        localStorage.setItem("mirave_tools_device_id", id);
      }
      return id;
    } catch {
      return "web-" + Math.random().toString(36).slice(2, 10);
    }
  }

  const toolsRoomId = getToolsRoomId();
  const toolsDeviceId = getToolsDeviceId();
  let serverEngines = { ffmpeg: false, magick: false, gs: false, pdftoppm: false };

  function buildDeviceApiUrl(basePath) {
    const q = new URLSearchParams();
    if (toolsRoomId) q.set("room", toolsRoomId);
    if (toolsDeviceId) q.set("deviceId", toolsDeviceId);
    return `${basePath}?${q.toString()}`;
  }

  let lastDevices = [];
  function renderConnectedDevices(devices = lastDevices) {
    lastDevices = Array.isArray(devices) ? devices : [];
    const count = lastDevices.length || 1;
    const label = $("#connected-devices-label");
    if (label) {
      const names = lastDevices.map((d) => d.device).slice(0, 2).join(", ");
      label.textContent = count === 1
        ? (names ? t("devices_one_named", { name: names }) : t("devices_1"))
        : t("devices_many", { count, names });
    }
    const list = $("#modal-devices-list");
    if (list) {
      list.innerHTML = lastDevices.length
        ? lastDevices.map((d) => `<li><span>${escapeHtml(d.device)}${d.id === toolsDeviceId ? " (You)" : ""}</span><span class="size">${escapeHtml(d.ip)}</span></li>`).join("")
        : `<li><span>${escapeHtml(t("this_device"))}</span><span class="size">Local</span></li>`;
    }
  }
  window.addEventListener("mirave-lang-change", () => renderConnectedDevices(lastDevices));

  async function loadHealth() {
    try {
      const res = await fetch(buildDeviceApiUrl("/api/health"));
      const data = await res.json();
      if (data.engines) serverEngines = data.engines;
      if (data.qrDataUrl) $("#modal-qr-img").src = data.qrDataUrl;
      if (data.lanUrl) $("#modal-lan-url").textContent = data.lanUrl;
      if (data.devices) renderConnectedDevices(data.devices);
    } catch {
      // ignore
    }
  }
  loadHealth();
  setInterval(async () => {
    try {
      const res = await fetch(buildDeviceApiUrl("/api/devices"));
      const data = await res.json();
      if (data.devices) renderConnectedDevices(data.devices);
    } catch {
      // ignore
    }
  }, 5000);

  const openQrModal = () => $("#modal-qr")?.classList.add("open");
  const closeQrModal = () => $("#modal-qr")?.classList.remove("open");
  $("#btn-open-qr")?.addEventListener("click", openQrModal);
  $("#btn-topbar-qr")?.addEventListener("click", openQrModal);
  $("#btn-connected-devices")?.addEventListener("click", openQrModal);
  $("#btn-close-qr")?.addEventListener("click", closeQrModal);
  $("#modal-qr")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-qr") closeQrModal();
  });

  // -------------------------------------------------------------------------
  // 1. Media & Audio Studio
  // -------------------------------------------------------------------------
  let mediaFile = null;
  const mediaFmt = $("#media-format");
  function syncMediaFields() {
    const fmt = mediaFmt.value;
    const isAudio = ["mp3", "flac", "wav", "aac", "ogg"].includes(fmt);
    const isVideo = fmt === "mp4" || fmt === "webm";
    $("#media-bitrate-field").style.display = isAudio && fmt !== "flac" && fmt !== "wav" ? "flex" : "none";
    $("#media-quality-field").style.display = isVideo ? "flex" : "none";
    $("#media-res-field").style.display = !isAudio ? "flex" : "none";
    $("#media-fps-field").style.display = !isAudio ? "flex" : "none";
    $("#media-mute-field").style.display = isVideo ? "flex" : "none";
  }
  mediaFmt?.addEventListener("change", syncMediaFields);

  $("#media-speed")?.addEventListener("input", (e) => {
    $("#media-speed-val").textContent = `${parseFloat(e.target.value).toFixed(1)}x`;
  });
  $("#media-volume")?.addEventListener("input", (e) => {
    $("#media-volume-val").textContent = `${e.target.value}%`;
  });

  setupDropzone("#media-dropzone", "#media-file-input", async (files) => {
    mediaFile = files[0];
    $("#media-dz-title").textContent = mediaFile.name;
    $("#media-dz-sub").textContent = formatBytes(mediaFile.size);
    $("#btn-media-process").disabled = false;
    $("#media-result").style.display = "none";

    const strip = $("#media-meta-strip");
    if (!serverEngines.ffmpeg) {
      // Client-side metadata probe on serverless/browser mode
      const url = URL.createObjectURL(mediaFile);
      const isVid = mediaFile.type.startsWith("video/");
      const el = document.createElement(isVid ? "video" : "audio");
      el.preload = "metadata";
      el.onloadedmetadata = () => {
        const pills = [`${formatDuration(el.duration)}`];
        if (isVid && el.videoWidth && el.videoHeight) pills.push(`${el.videoWidth}×${el.videoHeight}`);
        strip.innerHTML = pills.map((p) => `<span class="meta-pill">${escapeHtml(p)}</span>`).join("");
        strip.style.display = "flex";
        URL.revokeObjectURL(url);
      };
      el.onerror = () => URL.revokeObjectURL(url);
      el.src = url;
      return;
    }

    const fd = new FormData();
    fd.append("file", mediaFile);
    try {
      const res = await fetch("/api/media/probe", { method: "POST", body: fd });
      const info = await res.json();
      if (res.ok) {
        const pills = [`${formatDuration(info.duration)}`];
        if (info.video) pills.push(`Video: ${info.video.codec} ${info.video.width}×${info.video.height}`);
        if (info.audio) pills.push(`Audio: ${info.audio.codec} ${info.audio.sampleRate}Hz`);
        strip.innerHTML = pills.map((p) => `<span class="meta-pill">${escapeHtml(p)}</span>`).join("");
        strip.style.display = "flex";
      }
    } catch {
      // ignore
    }
  });

  function parseTimeSec(str) {
    const s = String(str || "").trim();
    if (!s) return null;
    if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    const parts = s.split(":").map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  function encodeWavBlob(audioBuffer) {
    const numCh = Math.min(2, audioBuffer.numberOfChannels);
    const sr = audioBuffer.sampleRate;
    const len = audioBuffer.length;
    const bytesPerSample = 2;
    const dataSize = len * numCh * bytesPerSample;
    const buf = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buf);
    const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * numCh * bytesPerSample, true);
    view.setUint16(32, numCh * bytesPerSample, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);
    let offset = 44;
    const channels = Array.from({ length: numCh }, (_, c) => audioBuffer.getChannelData(c));
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < numCh; c++) {
        const s = Math.max(-1, Math.min(1, channels[c][i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([buf], { type: "audio/wav" });
  }

  async function processAudioClientSide(file, { speed, volume, startTime, endTime }) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error("Web Audio API is not supported in this browser.");
    const ctx = new AudioCtx();
    try {
      const arr = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      const startSec = Math.max(0, parseTimeSec(startTime) || 0);
      const endSec = Math.min(decoded.duration, parseTimeSec(endTime) || decoded.duration);
      const dur = Math.max(0.1, endSec - startSec);
      const spd = Math.min(2.0, Math.max(0.5, parseFloat(speed) || 1.0));
      const outFrames = Math.max(1, Math.ceil((dur / spd) * decoded.sampleRate));
      const offline = new OfflineAudioContext(Math.min(2, decoded.numberOfChannels), outFrames, decoded.sampleRate);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.playbackRate.value = spd;
      const gain = offline.createGain();
      gain.gain.value = Math.min(2.0, Math.max(0.1, (parseFloat(volume) || 100) / 100));
      src.connect(gain);
      gain.connect(offline.destination);
      src.start(0, startSec, dur);
      const rendered = await offline.startRendering();
      const blob = encodeWavBlob(rendered);
      const base = (file.name || "audio").replace(/\.[^.]+$/, "");
      return {
        ok: true,
        filename: `${base}.wav`,
        url: URL.createObjectURL(blob),
        originalSize: file.size,
        outputSize: blob.size,
      };
    } finally {
      ctx.close().catch(() => {});
    }
  }

  $("#btn-media-process")?.addEventListener("click", async () => {
    if (!mediaFile) return;
    const btn = $("#btn-media-process");
    btn.disabled = true;
    btn.textContent = t("processing");
    const fmt = mediaFmt.value;
    const isAudio = ["mp3", "flac", "wav", "aac", "ogg"].includes(fmt);

    const previewType = isAudio ? "audio" : fmt === "gif" ? "image" : "video";

    try {
      if (!serverEngines.ffmpeg) {
        if (!isAudio) {
          throw new Error("Video transcoding requires running Mirave Tools locally with FFmpeg.");
        }
        const data = await processAudioClientSide(mediaFile, {
          speed: $("#media-speed").value,
          volume: $("#media-volume").value,
          startTime: $("#media-start").value,
          endTime: $("#media-end").value,
        });
        showResult($("#media-result"), data, "audio");
        return;
      }

      const fd = new FormData();
      fd.append("file", mediaFile);
      fd.append("format", fmt);
      fd.append("bitrate", $("#media-bitrate").value);
      fd.append("quality", $("#media-quality").value);
      fd.append("resolution", $("#media-resolution").value);
      fd.append("fps", $("#media-fps").value);
      fd.append("speed", $("#media-speed").value);
      fd.append("volume", $("#media-volume").value);
      fd.append("mute", String($("#media-mute").checked));
      fd.append("startTime", $("#media-start").value);
      fd.append("endTime", $("#media-end").value);

      const res = await fetch("/api/media/process", { method: "POST", body: fd });
      const data = await res.json();
      showResult($("#media-result"), res.ok ? data : { error: data.error }, res.ok ? previewType : null);
    } catch (err) {
      showResult($("#media-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = t("btn_media_process");
    }
  });

  // -------------------------------------------------------------------------
  // 2. Batch Image & PDF Studio
  // -------------------------------------------------------------------------
  let imgFiles = [];
  $("#img-quality")?.addEventListener("input", (e) => {
    $("#img-quality-val").textContent = e.target.value;
  });

  setupDropzone("#img-dropzone", "#img-file-input", (files) => {
    imgFiles = files;
    $("#img-dz-title").textContent = files.length === 1 ? files[0].name : `${files.length} files`;
    $("#img-file-list").innerHTML = files.map((f) => `<li><span>${escapeHtml(f.name)}</span><span class="size">${formatBytes(f.size)}</span></li>`).join("");
    $("#btn-img-process").disabled = files.length === 0;
    $("#img-result").style.display = "none";
  });

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Failed to decode ${file.name}`)); };
      img.src = url;
    });
  }

  function applySharpenCanvas(ctx, w, h) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const src = imgData.data;
    const out = new Uint8ClampedArray(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
          out[idx] = src[idx]; out[idx + 1] = src[idx + 1]; out[idx + 2] = src[idx + 2]; out[idx + 3] = src[idx + 3];
          continue;
        }
        for (let c = 0; c < 3; c++) {
          const val = 5 * src[idx + c]
            - src[((y - 1) * w + x) * 4 + c]
            - src[((y + 1) * w + x) * 4 + c]
            - src[(y * w + (x - 1)) * 4 + c]
            - src[(y * w + (x + 1)) * 4 + c];
          out[idx + c] = Math.max(0, Math.min(255, val));
        }
        out[idx + 3] = src[idx + 3];
      }
    }
    imgData.data.set(out);
    ctx.putImageData(imgData, 0, 0);
  }

  async function pngBlobToIcoBlob(canvas) {
    const icoCanvas = document.createElement("canvas");
    const sz = Math.min(256, Math.max(16, Math.max(canvas.width, canvas.height)));
    icoCanvas.width = sz;
    icoCanvas.height = sz;
    const ictx = icoCanvas.getContext("2d");
    ictx.drawImage(canvas, 0, 0, sz, sz);
    const pngBlob = await new Promise((res) => icoCanvas.toBlob(res, "image/png"));
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    const buf = new ArrayBuffer(22 + pngBytes.length);
    const view = new DataView(buf);
    view.setUint16(0, 0, true);
    view.setUint16(2, 1, true);
    view.setUint16(4, 1, true);
    view.setUint8(6, sz >= 256 ? 0 : sz);
    view.setUint8(7, sz >= 256 ? 0 : sz);
    view.setUint8(8, 0);
    view.setUint8(9, 0);
    view.setUint16(10, 1, true);
    view.setUint16(12, 32, true);
    view.setUint32(14, pngBytes.length, true);
    view.setUint32(18, 22, true);
    new Uint8Array(buf, 22).set(pngBytes);
    return new Blob([buf], { type: "image/x-icon" });
  }

  async function processImagesClientSide(files, opts) {
    const results = [];
    for (const file of files) {
      const img = await loadImageFromFile(file);
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      const mw = parseInt(opts.maxWidth, 10);
      if (Number.isFinite(mw) && mw >= 16 && mw <= 8000 && Math.max(w, h) > mw) {
        const scale = mw / Math.max(w, h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
      }
      const rot = parseInt(opts.rotate, 10) || 0;
      const swap = rot === 90 || rot === 270;
      const cw = swap ? h : w;
      const ch = swap ? w : h;

      const canvas = document.createElement("canvas");
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext("2d");
      if (opts.filter === "grayscale") ctx.filter = "grayscale(100%)";
      else if (opts.filter === "blur") ctx.filter = "blur(2px)";

      ctx.save();
      ctx.translate(cw / 2, ch / 2);
      if (rot) ctx.rotate((rot * Math.PI) / 180);
      ctx.scale(opts.flip === "horizontal" ? -1 : 1, opts.flip === "vertical" ? -1 : 1);
      if (opts.format === "jpg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(-w / 2, -h / 2, w, h);
      }
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();

      if (opts.filter === "sharpen" && cw * ch <= 4000 * 4000) {
        applySharpenCanvas(ctx, cw, ch);
      }

      const q = Math.min(1, Math.max(0.1, (parseInt(opts.quality, 10) || 85) / 100));
      let outExt = opts.format;
      let blob;
      if (opts.format === "ico") {
        blob = await pngBlobToIcoBlob(canvas);
      } else {
        const mimeMap = { webp: "image/webp", jpg: "image/jpeg", png: "image/png", avif: "image/avif" };
        const mime = mimeMap[opts.format] || "image/webp";
        blob = await new Promise((res) => canvas.toBlob(res, mime, q));
        if (!blob || (opts.format === "avif" && blob.type !== "image/avif")) {
          outExt = "webp";
          blob = await new Promise((res) => canvas.toBlob(res, "image/webp", q));
        }
      }
      const base = (file.name || "image").replace(/\.[^.]+$/, "");
      const filename = `${base}.${outExt}`;
      results.push({
        filename,
        url: URL.createObjectURL(blob),
        originalSize: file.size,
        outputSize: blob.size,
      });
    }
    return { ok: true, results, ...results[0] };
  }

  $("#btn-img-process")?.addEventListener("click", async () => {
    if (imgFiles.length === 0) return;
    const btn = $("#btn-img-process");
    btn.disabled = true;
    btn.textContent = t("processing");
    const opts = {
      format: $("#img-format").value,
      quality: $("#img-quality").value,
      maxWidth: $("#img-maxwidth").value,
      rotate: $("#img-rotate").value,
      flip: $("#img-flip").value,
      filter: $("#img-filter").value,
      stripMeta: String($("#img-strip").checked),
    };

    try {
      if (!serverEngines.magick) {
        const data = await processImagesClientSide(imgFiles, opts);
        showResult($("#img-result"), data, imgFiles.length === 1 ? "image" : null);
        return;
      }

      const fd = new FormData();
      imgFiles.forEach((f) => fd.append("files", f));
      Object.entries(opts).forEach(([k, v]) => fd.append(k, v));

      const res = await fetch("/api/image/process", { method: "POST", body: fd });
      const data = await res.json();
      showResult($("#img-result"), res.ok ? data : { error: data.error }, res.ok && imgFiles.length === 1 ? "image" : null);
    } catch (err) {
      showResult($("#img-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = t("btn_img_process");
    }
  });

  // PDF Merge
  let pdfMergeFiles = [];
  setupDropzone("#pdf-merge-dropzone", "#pdf-merge-input", (files) => {
    pdfMergeFiles = files;
    $("#pdf-merge-list").innerHTML = files.map((f) => `<li><span>${escapeHtml(f.name)}</span><span class="size">${formatBytes(f.size)}</span></li>`).join("");
    $("#btn-pdf-merge").disabled = files.length < 2;
    $("#pdf-merge-result").style.display = "none";
  });
  $("#btn-pdf-merge")?.addEventListener("click", async () => {
    const btn = $("#btn-pdf-merge");
    if (!serverEngines.gs) {
      showResult($("#pdf-merge-result"), { error: "PDF Merge requires running Mirave Tools locally with Ghostscript." });
      return;
    }
    btn.disabled = true;
    btn.textContent = t("processing");
    const fd = new FormData();
    pdfMergeFiles.forEach((f) => fd.append("files", f));
    try {
      const res = await fetch("/api/pdf/merge", { method: "POST", body: fd });
      const data = await res.json();
      showResult($("#pdf-merge-result"), res.ok ? data : { error: data.error });
    } catch (err) {
      showResult($("#pdf-merge-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = t("btn_pdf_merge");
    }
  });

  // PDF Compress
  let pdfCompFile = null;
  setupDropzone("#pdf-compress-dropzone", "#pdf-compress-input", (files) => {
    pdfCompFile = files[0];
    $("#pdf-compress-title").textContent = pdfCompFile.name;
    $("#pdf-compress-sub").textContent = formatBytes(pdfCompFile.size);
    $("#btn-pdf-compress").disabled = false;
    $("#pdf-compress-result").style.display = "none";
  });
  $("#btn-pdf-compress")?.addEventListener("click", async () => {
    const btn = $("#btn-pdf-compress");
    if (!serverEngines.gs) {
      showResult($("#pdf-compress-result"), { error: "PDF Compress requires running Mirave Tools locally with Ghostscript." });
      return;
    }
    btn.disabled = true;
    btn.textContent = t("processing");
    const fd = new FormData();
    fd.append("file", pdfCompFile);
    fd.append("level", $("#pdf-compress-level").value);
    try {
      const res = await fetch("/api/pdf/compress", { method: "POST", body: fd });
      const data = await res.json();
      showResult($("#pdf-compress-result"), res.ok ? data : { error: data.error });
    } catch (err) {
      showResult($("#pdf-compress-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = t("btn_pdf_compress");
    }
  });

  // PDF Split
  let pdfSplitFile = null;
  setupDropzone("#pdf-split-dropzone", "#pdf-split-input", (files) => {
    pdfSplitFile = files[0];
    $("#pdf-split-title").textContent = pdfSplitFile.name;
    $("#pdf-split-sub").textContent = formatBytes(pdfSplitFile.size);
    $("#btn-pdf-split").disabled = false;
    $("#pdf-split-result").style.display = "none";
  });
  $("#btn-pdf-split")?.addEventListener("click", async () => {
    const btn = $("#btn-pdf-split");
    if (!serverEngines.gs) {
      showResult($("#pdf-split-result"), { error: "PDF Split requires running Mirave Tools locally with Ghostscript." });
      return;
    }
    btn.disabled = true;
    btn.textContent = t("processing");
    const fd = new FormData();
    fd.append("file", pdfSplitFile);
    fd.append("pages", $("#pdf-split-pages").value);
    try {
      const res = await fetch("/api/pdf/split", { method: "POST", body: fd });
      const data = await res.json();
      showResult($("#pdf-split-result"), res.ok ? data : { error: data.error });
    } catch (err) {
      showResult($("#pdf-split-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = t("btn_pdf_split");
    }
  });

  // PDF Rotate
  let pdfRotateFile = null;
  setupDropzone("#pdf-rotate-dropzone", "#pdf-rotate-input", (files) => {
    pdfRotateFile = files[0];
    $("#pdf-rotate-title").textContent = pdfRotateFile.name;
    $("#pdf-rotate-sub").textContent = formatBytes(pdfRotateFile.size);
    $("#btn-pdf-rotate").disabled = false;
    $("#pdf-rotate-result").style.display = "none";
  });
  $("#btn-pdf-rotate")?.addEventListener("click", async () => {
    const btn = $("#btn-pdf-rotate");
    if (!serverEngines.gs) {
      showResult($("#pdf-rotate-result"), { error: "PDF Rotate requires running Mirave Tools locally with Ghostscript." });
      return;
    }
    btn.disabled = true;
    btn.textContent = t("processing");
    const fd = new FormData();
    fd.append("file", pdfRotateFile);
    fd.append("angle", $("#pdf-rotate-angle").value);
    try {
      const res = await fetch("/api/pdf/rotate", { method: "POST", body: fd });
      const data = await res.json();
      showResult($("#pdf-rotate-result"), res.ok ? data : { error: data.error });
    } catch (err) {
      showResult($("#pdf-rotate-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = t("btn_pdf_rotate");
    }
  });

  // PDF to PNG
  let pdfToImgFile = null;
  setupDropzone("#pdf-toimg-dropzone", "#pdf-toimg-input", (files) => {
    pdfToImgFile = files[0];
    $("#pdf-toimg-title").textContent = pdfToImgFile.name;
    $("#pdf-toimg-sub").textContent = formatBytes(pdfToImgFile.size);
    $("#btn-pdf-toimg").disabled = false;
    $("#pdf-toimg-result").style.display = "none";
  });
  $("#btn-pdf-toimg")?.addEventListener("click", async () => {
    const btn = $("#btn-pdf-toimg");
    if (!serverEngines.pdftoppm) {
      showResult($("#pdf-toimg-result"), { error: "PDF to PNG requires running Mirave Tools locally with pdftoppm." });
      return;
    }
    btn.disabled = true;
    btn.textContent = t("processing");
    const fd = new FormData();
    fd.append("file", pdfToImgFile);
    try {
      const res = await fetch("/api/pdf/to-images", { method: "POST", body: fd });
      const data = await res.json();
      const box = $("#pdf-toimg-result");
      box.style.display = "flex";
      if (!res.ok) {
        showResult(box, { error: data.error });
      } else {
        box.classList.remove("error");
        box.innerHTML = `
          <div class="result-meta">
            <strong>${data.pages.length} PNG Pages Ready</strong>
            <span>Click each page to download:</span>
          </div>
          <div class="actions-row" style="margin-top:0;">
            ${data.pages.map((p, i) => `<a class="btn-secondary btn-sm" href="${safeUrl(p.url)}" download="${escapeHtml(p.filename)}">Page ${i + 1}</a>`).join("")}
          </div>
        `;
      }
    } catch (err) {
      showResult($("#pdf-toimg-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = t("btn_pdf_toimg");
    }
  });

  // Images to PDF
  let img2PdfFiles = [];
  setupDropzone("#img2pdf-dropzone", "#img2pdf-input", (files) => {
    img2PdfFiles = files;
    $("#img2pdf-list").innerHTML = files.map((f) => `<li><span>${escapeHtml(f.name)}</span><span class="size">${formatBytes(f.size)}</span></li>`).join("");
    $("#btn-img2pdf").disabled = files.length === 0;
    $("#img2pdf-result").style.display = "none";
  });
  async function buildPdfFromImagesClientSide(files) {
    const enc = new TextEncoder();
    const parts = [enc.encode("%PDF-1.4\n")];
    const offsets = [0];
    let byteLen = parts[0].length;
    const pushObj = (body) => {
      offsets.push(byteLen);
      const b = typeof body === "string" ? enc.encode(body) : body;
      parts.push(b);
      byteLen += b.length;
    };

    const pages = [];
    for (const file of files) {
      const img = await loadImageFromFile(file);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const jpgBlob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.92));
      const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
      pages.push({ w, h, jpgBytes });
    }

    const totalPages = pages.length;
    // Object 1: Catalog, Object 2: Pages
    pushObj("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    const pageObjIds = pages.map((_, idx) => 3 + idx * 3);
    pushObj(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${totalPages} >>\nendobj\n`);

    pages.forEach((p, idx) => {
      const pageId = 3 + idx * 3;
      const imgId = pageId + 1;
      const contentId = pageId + 2;
      const contentStream = `q\n${p.w} 0 0 ${p.h} 0 0 cm\n/Im0 Do\nQ\n`;
      pushObj(`${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`);
      const imgHeader = enc.encode(`${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpgBytes.length} >>\nstream\n`);
      const imgFooter = enc.encode("\nendstream\nendobj\n");
      const imgCombined = new Uint8Array(imgHeader.length + p.jpgBytes.length + imgFooter.length);
      imgCombined.set(imgHeader, 0);
      imgCombined.set(p.jpgBytes, imgHeader.length);
      imgCombined.set(imgFooter, imgHeader.length + p.jpgBytes.length);
      pushObj(imgCombined);
      pushObj(`${contentId} 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);
    });

    const xrefStart = byteLen;
    let xref = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) {
      xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    xref += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
    parts.push(enc.encode(xref));

    const blob = new Blob(parts, { type: "application/pdf" });
    return {
      ok: true,
      filename: "mirave-images.pdf",
      url: URL.createObjectURL(blob),
      originalSize: files.reduce((s, f) => s + f.size, 0),
      outputSize: blob.size,
    };
  }

  $("#btn-img2pdf")?.addEventListener("click", async () => {
    const btn = $("#btn-img2pdf");
    btn.disabled = true;
    btn.textContent = t("processing");
    try {
      if (!serverEngines.magick) {
        const data = await buildPdfFromImagesClientSide(img2PdfFiles);
        showResult($("#img2pdf-result"), data);
        return;
      }
      const fd = new FormData();
      img2PdfFiles.forEach((f) => fd.append("files", f));
      const res = await fetch("/api/pdf/from-images", { method: "POST", body: fd });
      const data = await res.json();
      showResult($("#img2pdf-result"), res.ok ? data : { error: data.error });
    } catch (err) {
      showResult($("#img2pdf-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = t("btn_img2pdf");
    }
  });

  // -------------------------------------------------------------------------
  // 3. QR Code Studio & Dev Utilities Pro
  // -------------------------------------------------------------------------
  $("#qr-type")?.addEventListener("change", (e) => {
    const t = e.target.value;
    $("#qr-text-fields").style.display = t === "text" ? "block" : "none";
    $("#qr-wifi-fields").style.display = t === "wifi" ? "block" : "none";
    $("#qr-wa-fields").style.display = t === "wa" ? "block" : "none";
    $("#qr-vcard-fields").style.display = t === "vcard" ? "block" : "none";
  });

  let qrSvgUrl = null;
  let qrDebounce = null;

  async function generateQR() {
    const typeVal = $("#qr-type")?.value || "text";
    const statusEl = $("#qr-status");
    let text = "";
    if (typeVal === "text") {
      text = $("#qr-input")?.value || "";
    } else if (typeVal === "wifi") {
      const ssid = ($("#qr-wifi-ssid")?.value || "").trim();
      const pass = $("#qr-wifi-pass")?.value || "";
      const sec = $("#qr-wifi-sec")?.value || "WPA";
      if (ssid) text = `WIFI:T:${sec};S:${ssid};P:${pass};;`;
    } else if (typeVal === "wa") {
      const phone = ($("#qr-wa-phone")?.value || "").replace(/[^0-9]/g, "");
      const msg = encodeURIComponent($("#qr-wa-msg")?.value || "");
      if (phone) text = `https://wa.me/${phone}${msg ? `?text=${msg}` : ""}`;
    } else if (typeVal === "vcard") {
      const fn = ($("#qr-vc-name")?.value || "").trim();
      const tel = ($("#qr-vc-phone")?.value || "").trim();
      const email = ($("#qr-vc-email")?.value || "").trim();
      if (fn || tel || email) {
        text = `BEGIN:VCARD\nVERSION:3.0\nFN:${fn}\nTEL:${tel}\nEMAIL:${email}\nEND:VCARD`;
      }
    }

    if (!text.trim()) {
      if (statusEl) statusEl.textContent = t("qr_empty_err") === "qr_empty_err" ? "Enter content to generate QR." : t("qr_empty_err");
      $("#qr-download-actions").style.display = "none";
      return;
    }

    if (statusEl) statusEl.textContent = "";
    try {
      const res = await fetch("/api/util/qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          dark: $("#qr-dark")?.value || "#000000",
          light: $("#qr-light")?.value || "#ffffff",
          size: Number($("#qr-size")?.value || 512),
          ecLevel: $("#qr-ec")?.value || "M",
        }),
      });
      const data = await res.json();
      if (res.ok && data.pngDataUrl) {
        $("#qr-preview-img").src = data.pngDataUrl;
        $("#btn-qr-dl-png").href = data.pngDataUrl;
        if (data.svg) {
          if (qrSvgUrl) URL.revokeObjectURL(qrSvgUrl);
          const svgBlob = new Blob([data.svg], { type: "image/svg+xml" });
          qrSvgUrl = URL.createObjectURL(svgBlob);
          $("#btn-qr-dl-svg").href = qrSvgUrl;
          $("#btn-qr-dl-svg").style.display = "inline-flex";
        } else {
          $("#btn-qr-dl-svg").style.display = "none";
        }
        $("#qr-download-actions").style.display = "flex";
      } else {
        if (statusEl) statusEl.textContent = data.error || "Failed to generate QR Code.";
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = `Error: ${err.message}`;
    }
  }

  function scheduleQR() {
    clearTimeout(qrDebounce);
    qrDebounce = setTimeout(generateQR, 220);
  }

  $("#btn-qr-generate")?.addEventListener("click", generateQR);
  ["#qr-input", "#qr-wifi-ssid", "#qr-wifi-pass", "#qr-wa-phone", "#qr-wa-msg", "#qr-vc-name", "#qr-vc-phone", "#qr-vc-email"].forEach((sel) => {
    $(sel)?.addEventListener("input", scheduleQR);
  });
  ["#qr-type", "#qr-wifi-sec", "#qr-size", "#qr-ec", "#qr-dark", "#qr-light"].forEach((sel) => {
    $(sel)?.addEventListener("change", generateQR);
  });
  generateQR();

  // JSON Formatter
  $("#btn-json-format")?.addEventListener("click", () => {
    try {
      const obj = JSON.parse($("#dev-json-input").value);
      $("#dev-json-input").value = JSON.stringify(obj, null, 2);
      $("#json-status").textContent = "Valid JSON";
    } catch (e) {
      $("#json-status").textContent = `Error: ${e.message}`;
    }
  });
  $("#btn-json-minify")?.addEventListener("click", () => {
    try {
      const obj = JSON.parse($("#dev-json-input").value);
      $("#dev-json-input").value = JSON.stringify(obj);
      $("#json-status").textContent = "Minified";
    } catch (e) {
      $("#json-status").textContent = `Error: ${e.message}`;
    }
  });
  $("#btn-json-copy")?.addEventListener("click", () => {
    navigator.clipboard?.writeText($("#dev-json-input").value);
    $("#json-status").textContent = t("btn_copied");
  });

  // Base64 & URL
  $("#btn-b64-enc")?.addEventListener("click", () => {
    try {
      $("#dev-codec-output").value = btoa(unescape(encodeURIComponent($("#dev-codec-input").value)));
    } catch (e) {
      $("#dev-codec-output").value = `Error: ${e.message}`;
    }
  });
  $("#btn-b64-dec")?.addEventListener("click", () => {
    try {
      $("#dev-codec-output").value = decodeURIComponent(escape(atob($("#dev-codec-input").value.trim())));
    } catch (e) {
      $("#dev-codec-output").value = `Error: ${e.message}`;
    }
  });
  $("#btn-url-enc")?.addEventListener("click", () => {
    $("#dev-codec-output").value = encodeURIComponent($("#dev-codec-input").value);
  });
  $("#btn-url-dec")?.addEventListener("click", () => {
    try {
      $("#dev-codec-output").value = decodeURIComponent($("#dev-codec-input").value);
    } catch (e) {
      $("#dev-codec-output").value = `Error: ${e.message}`;
    }
  });

  // JWT Decoder
  $("#dev-jwt-input")?.addEventListener("input", (e) => {
    const token = e.target.value.trim();
    if (!token) {
      $("#jwt-status").textContent = t("dev_jwt_wait");
      $("#jwt-header").textContent = "-";
      $("#jwt-payload").textContent = "-";
      return;
    }
    const parts = token.split(".");
    if (parts.length < 2) {
      $("#jwt-status").textContent = t("invalid_jwt");
      return;
    }
    try {
      const decodePart = (p) => {
        const b64 = p.replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        return JSON.stringify(JSON.parse(decodeURIComponent(escape(atob(padded)))), null, 2);
      };
      $("#jwt-header").textContent = decodePart(parts[0]);
      $("#jwt-payload").textContent = decodePart(parts[1]);
      $("#jwt-status").textContent = "OK";
    } catch {
      $("#jwt-status").textContent = t("invalid_jwt_body");
    }
  });

  // Regex Tester
  function runRegex() {
    const pat = $("#dev-regex-pattern").value;
    const flags = $("#dev-regex-flags").value;
    const text = $("#dev-regex-text").value;
    if (!pat) {
      $("#regex-count").textContent = t("dev_regex_match", { n: 0 });
      $("#regex-matches").textContent = "-";
      return;
    }
    try {
      const re = new RegExp(pat, flags.includes("g") ? flags : `${flags}g`);
      const matches = [];
      let m;
      while ((m = re.exec(text)) !== null && matches.length < 50) {
        matches.push(m[0]);
        if (m[0] === "") re.lastIndex++;
      }
      $("#regex-count").textContent = t(matches.length === 1 ? "dev_regex_match" : "dev_regex_matches", { n: matches.length });
      $("#regex-matches").textContent = matches.length ? matches.slice(0, 20).join("  |  ") : "-";
    } catch (err) {
      $("#regex-count").textContent = t("invalid_regex");
      $("#regex-matches").textContent = err.message;
    }
  }
  $("#dev-regex-pattern")?.addEventListener("input", runRegex);
  $("#dev-regex-flags")?.addEventListener("input", runRegex);
  $("#dev-regex-text")?.addEventListener("input", runRegex);

  // Hash & UUID
  async function digestText(algo, str) {
    const buf = await crypto.subtle.digest(algo, new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  $("#dev-hash-input")?.addEventListener("input", async (e) => {
    const val = e.target.value;
    if (!val) {
      $("#hash-sha256").textContent = "-";
      $("#hash-sha512").textContent = "-";
      $("#hash-sha1").textContent = "-";
      return;
    }
    const [s256, s512, s1] = await Promise.all([
      digestText("SHA-256", val),
      digestText("SHA-512", val),
      digestText("SHA-1", val),
    ]);
    $("#hash-sha256").textContent = s256;
    $("#hash-sha512").textContent = s512;
    $("#hash-sha1").textContent = s1;
  });
  const genUuid = () => {
    $("#hash-uuid").textContent = crypto.randomUUID ? crypto.randomUUID() : "uuid-unavailable";
  };
  $("#btn-gen-uuid")?.addEventListener("click", genUuid);
  genUuid();

  // Timestamp & Color Converter
  function updateTimestamp(raw) {
    const val = raw.trim();
    if (!val) return;
    let d;
    if (/^\d+$/.test(val)) {
      const n = Number(val);
      d = new Date(val.length <= 10 ? n * 1000 : n);
    } else {
      d = new Date(val);
    }
    if (isNaN(d.getTime())) {
      $("#ts-output").textContent = t("invalid_format");
      return;
    }
    const locale = window.miraveI18n?.getLang() === "id" ? "id-ID" : "en-US";
    $("#ts-output").textContent = `${d.toLocaleString(locale)}  •  ${d.toISOString()}  •  ${Math.floor(d.getTime() / 1000)}`;
  }
  $("#dev-ts-input")?.addEventListener("input", (e) => updateTimestamp(e.target.value));
  $("#btn-ts-now")?.addEventListener("click", () => {
    const now = Math.floor(Date.now() / 1000);
    $("#dev-ts-input").value = String(now);
    updateTimestamp(String(now));
  });

  function updateColor(hex) {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
    $("#dev-color-picker").value = hex;
    $("#dev-color-hex").value = hex;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    let h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h /= 6;
    }
    $("#color-rgb").textContent = `rgb(${r}, ${g}, ${b})  •  hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
  }
  $("#dev-color-picker")?.addEventListener("input", (e) => updateColor(e.target.value));
  $("#dev-color-hex")?.addEventListener("input", (e) => updateColor(e.target.value));

  // -------------------------------------------------------------------------
  // 4. Video & Audio Downloader
  // -------------------------------------------------------------------------
  const dlHistory = [];
  $("#btn-dl-fetch")?.addEventListener("click", async () => {
    const url = $("#dl-url-input").value.trim();
    const status = $("#dl-status");
    const card = $("#dl-preview-card");
    if (!url) return;
    status.textContent = t("dl_fetching");
    card.style.display = "none";

    try {
      const res = await fetch("/api/download/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) {
        status.textContent = data.error || t("dl_failed");
        return;
      }
      status.textContent = "";
      $("#dl-thumb").src = safeUrl(data.thumbnail) || "icons/mirave-logo.svg";
      $("#dl-title").textContent = data.title;
      $("#dl-author").textContent = `${data.author} • ${formatDuration(data.duration)}`;
      $("#dl-formats").innerHTML = (data.formats || [])
        .map((f) => {
          const href = `/api/download/stream?url=${encodeURIComponent(url)}&itag=${encodeURIComponent(f.itag)}&title=${encodeURIComponent(data.title)}&ext=${encodeURIComponent(f.ext)}`;
          const safeLabel = escapeHtml(f.label);
          return `<a class="${f.type === "audio" ? "btn-secondary" : "btn-primary"} btn-sm dl-link-btn" data-label="${safeLabel}" href="${href}">${safeLabel}</a>`;
        })
        .join("");
      card.style.display = "flex";

      $$(".dl-link-btn").forEach((a) => {
        a.addEventListener("click", () => {
          dlHistory.unshift({ title: data.title, label: a.dataset.label });
          $("#dl-history-wrap").style.display = "block";
          $("#dl-history-list").innerHTML = dlHistory
            .slice(0, 6)
            .map((h) => `<li><span>${escapeHtml(h.title)}</span><span class="size">${escapeHtml(h.label)}</span></li>`)
            .join("");
        });
      });
    } catch (err) {
      status.textContent = `Error: ${err.message}`;
    }
  });
})();
