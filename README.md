# Mirave Tools

An ad-free, all-in-one local utility suite with a **Liquid Glass** interface — powered by **Node.js + Express**, **FFmpeg**, **ImageMagick**, **Ghostscript**, and **ytdl-core**.

## Features

- **Media & Audio Studio (`FFmpeg` + `FFprobe`):** Convert & extract audio (`MP3`, `FLAC`, `WAV`, `M4A/AAC`, `OGG`), convert/compress video (`MP4`, `WebM`, `GIF`), adjust speed (`0.5x–2.0x`), volume (`25%–200%`), resolution (`1080p/720p/480p`), FPS, mute audio, and trim start/end timestamps with live playback preview.
- **Batch Image Optimizer (`ImageMagick`):** Batch-convert up to 20 images at once (`WebP`, `JPG`, `PNG`, `AVIF`, `ICO`), adjust quality, resize max width, rotate/flip, apply filters (`Grayscale`, `Sharpen`, `Blur`), and strip EXIF metadata.
- **PDF Studio (`Ghostscript` + `pdftoppm`):** Merge multiple PDFs, compress PDFs (`screen`, `ebook`, `printer`), split/extract page ranges, rotate PDFs (`90°/180°/270°`), convert `PDF → PNG`, and `Images → PDF`.
- **QR Code & Dev Utilities Pro:** Vector QR Code Studio (`URL/Text`, `Wi-Fi`, `WhatsApp`, `vCard`) with `PNG` & `SVG` export; client-side **JSON Formatter**, **Base64/URL Codec**, **JWT Decoder**, **Regex Tester**, **SHA-256/512/1 Hash & UUID v4**, **Timestamp Converter**, and **Color Converter** (`HEX / RGB / HSL`).
- **Video & Audio Downloader:** Fetch YouTube metadata and download `MP4` video or `M4A/MP3` audio directly (with `yt-dlp` support for additional platforms if installed).
- **Live Connected Devices & Mobile Pairing:** See active devices connected over local Wi-Fi and scan the QR code to open Mirave Tools on your phone.

---

## Download & Installation

### Option A: Download from GitHub Releases (Recommended)
1. Open the **[Latest Releases (v1.0.0)](https://github.com/arknmirzy/Mirave-Tools/releases/latest)** page.
2. Download **`Mirave-Tools-v1.0.0.zip`**.
3. Extract the ZIP archive and open the **`Mirave-Tools`** folder.

### Option B: Using Git
```bash
git clone https://github.com/arknmirzy/Mirave-Tools.git
cd Mirave-Tools
```

---

## How to Run

### 1. On Windows
Double-click **`start.bat`** inside the `Mirave-Tools` folder.
- On first launch, it automatically installs dependencies (`npm install`) and opens `http://localhost:3030`.

### 2. On Linux / macOS
Make sure **Node.js (>= 18)** is installed (`node -v`), along with optional local engines (`ffmpeg`, `imagemagick`, `ghostscript`, `poppler`) for media, image, and PDF tools:
```bash
chmod +x start.sh
./start.sh
```
Or run manually:
```bash
npm install
npm start
```
Then open **`http://localhost:3030`** in your browser.
