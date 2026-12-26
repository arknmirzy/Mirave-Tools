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
    if (allowRelative && (s.startsWith("/") || s.startsWith("icons/"))) return escapeHtml(s);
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
    zone.addEventListener("click", () => input.click());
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
        ? lastDevices.map((d) => `<li><span>${escapeHtml(d.device)}</span><span class="size">${escapeHtml(d.ip)}</span></li>`).join("")
        : `<li><span>${escapeHtml(t("this_device"))}</span><span class="size">127.0.0.1</span></li>`;
    }
  }
  window.addEventListener("mirave-lang-change", () => renderConnectedDevices(lastDevices));

  async function loadHealth() {
    try {
      const res = await fetch("/api/health");
      const data = await res.json();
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
      const res = await fetch("/api/devices");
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

    const fd = new FormData();
    fd.append("file", mediaFile);
    try {
      const res = await fetch("/api/media/probe", { method: "POST", body: fd });
      const info = await res.json();
      if (res.ok) {
        const pills = [`Durasi: ${formatDuration(info.duration)}`];
        if (info.video) pills.push(`Video: ${info.video.codec} ${info.video.width}×${info.video.height}`);
        if (info.audio) pills.push(`Audio: ${info.audio.codec} ${info.audio.sampleRate}Hz`);
        const strip = $("#media-meta-strip");
        strip.innerHTML = pills.map((p) => `<span class="meta-pill">${escapeHtml(p)}</span>`).join("");
        strip.style.display = "flex";
      }
    } catch {
      // ignore
    }
  });

  $("#btn-media-process")?.addEventListener("click", async () => {
    if (!mediaFile) return;
    const btn = $("#btn-media-process");
    btn.disabled = true;
    btn.textContent = t("processing");
    const fd = new FormData();
    fd.append("file", mediaFile);
    fd.append("format", mediaFmt.value);
    fd.append("bitrate", $("#media-bitrate").value);
    fd.append("quality", $("#media-quality").value);
    fd.append("resolution", $("#media-resolution").value);
    fd.append("fps", $("#media-fps").value);
    fd.append("speed", $("#media-speed").value);
    fd.append("volume", $("#media-volume").value);
    fd.append("mute", String($("#media-mute").checked));
    fd.append("startTime", $("#media-start").value);
    fd.append("endTime", $("#media-end").value);

    const previewType = ["mp3", "flac", "wav", "aac", "ogg"].includes(mediaFmt.value)
      ? "audio"
      : mediaFmt.value === "gif"
      ? "image"
      : "video";

    try {
      const res = await fetch("/api/media/process", { method: "POST", body: fd });
      const data = await res.json();
      showResult($("#media-result"), res.ok ? data : { error: data.error }, res.ok ? previewType : null);
    } catch (err) {
      showResult($("#media-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = "Proses Media";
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

  $("#btn-img-process")?.addEventListener("click", async () => {
    if (imgFiles.length === 0) return;
    const btn = $("#btn-img-process");
    btn.disabled = true;
    btn.textContent = t("processing");
    const fd = new FormData();
    imgFiles.forEach((f) => fd.append("files", f));
    fd.append("format", $("#img-format").value);
    fd.append("quality", $("#img-quality").value);
    fd.append("maxWidth", $("#img-maxwidth").value);
    fd.append("rotate", $("#img-rotate").value);
    fd.append("flip", $("#img-flip").value);
    fd.append("filter", $("#img-filter").value);
    fd.append("stripMeta", String($("#img-strip").checked));

    try {
      const res = await fetch("/api/image/process", { method: "POST", body: fd });
      const data = await res.json();
      showResult($("#img-result"), res.ok ? data : { error: data.error }, res.ok && imgFiles.length === 1 ? "image" : null);
    } catch (err) {
      showResult($("#img-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = "Proses Gambar";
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
    btn.disabled = true;
    btn.textContent = "Menggabungkan...";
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
      btn.textContent = "Gabungkan PDF";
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
    btn.disabled = true;
    btn.textContent = "Mengompres...";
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
      btn.textContent = "Kompres PDF";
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
    btn.disabled = true;
    btn.textContent = "Memisahkan...";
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
      btn.textContent = "Ekstrak Halaman";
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
    btn.disabled = true;
    btn.textContent = "Memutar...";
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
      btn.textContent = "Putar PDF";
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
    btn.disabled = true;
    btn.textContent = "Mengonversi...";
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
            <strong>${data.pages.length} Halaman PNG Siap</strong>
            <span>Klik masing-masing halaman untuk mengunduh:</span>
          </div>
          <div class="actions-row" style="margin-top:0;">
            ${data.pages.map((p, i) => `<a class="btn-secondary btn-sm" href="${safeUrl(p.url)}" download="${escapeHtml(p.filename)}">Hal ${i + 1}</a>`).join("")}
          </div>
        `;
      }
    } catch (err) {
      showResult($("#pdf-toimg-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = "Konversi ke PNG";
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
  $("#btn-img2pdf")?.addEventListener("click", async () => {
    const btn = $("#btn-img2pdf");
    btn.disabled = true;
    btn.textContent = "Membuat PDF...";
    const fd = new FormData();
    img2PdfFiles.forEach((f) => fd.append("files", f));
    try {
      const res = await fetch("/api/pdf/from-images", { method: "POST", body: fd });
      const data = await res.json();
      showResult($("#img2pdf-result"), res.ok ? data : { error: data.error });
    } catch (err) {
      showResult($("#img2pdf-result"), { error: err.message });
    } finally {
      btn.disabled = false;
      btn.textContent = "Buat PDF";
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
      $("#jwt-status").textContent = "Tempel Token";
      $("#jwt-header").textContent = "-";
      $("#jwt-payload").textContent = "-";
      return;
    }
    const parts = token.split(".");
    if (parts.length < 2) {
      $("#jwt-status").textContent = "Format tidak valid";
      return;
    }
    try {
      const decodePart = (p) => JSON.stringify(JSON.parse(decodeURIComponent(escape(atob(p.replace(/-/g, "+").replace(/_/g, "/"))))), null, 2);
      $("#jwt-header").textContent = decodePart(parts[0]);
      $("#jwt-payload").textContent = decodePart(parts[1]);
      $("#jwt-status").textContent = "Terbaca";
    } catch {
      $("#jwt-status").textContent = "Gagal decode";
    }
  });

  // Regex Tester
  function runRegex() {
    const pat = $("#dev-regex-pattern").value;
    const flags = $("#dev-regex-flags").value;
    const text = $("#dev-regex-text").value;
    if (!pat) {
      $("#regex-count").textContent = "0 match";
      $("#regex-matches").textContent = "-";
      return;
    }
    try {
      const re = new RegExp(pat, flags.includes("g") ? flags : `${flags}g`);
      const matches = Array.from(text.matchAll(re)).map((m) => m[0]);
      $("#regex-count").textContent = `${matches.length} match`;
      $("#regex-matches").textContent = matches.length ? matches.slice(0, 20).join("  |  ") : "(tidak ada kecocokan)";
    } catch (err) {
      $("#regex-count").textContent = "Regex Error";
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
      $("#ts-output").textContent = "Format tidak valid";
      return;
    }
    $("#ts-output").textContent = `${d.toLocaleString("id-ID")}  •  ${d.toISOString()}  •  ${Math.floor(d.getTime() / 1000)}`;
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
