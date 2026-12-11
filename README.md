# Subtitle Extractor for macOS

A native macOS desktop application that extracts **burned-in (hardcoded) subtitles** from YouTube videos using OCR (Tesseract) and converts them into downloadable `.srt` subtitle files.

This is **not** a regular YouTube caption downloader. It performs optical character recognition on actual video frames to detect subtitles that are permanently embedded in the video image.

## Download

Get the latest `.dmg` (Apple Silicon Macs) from the [Releases page](../../releases/latest), open it and drag **Subtitle Extractor** to Applications. Then install the tools below.

The app is not signed with an Apple Developer ID, so macOS will refuse to open it the first time. Run this once, then open it normally:

```bash
xattr -cr "/Applications/Subtitle Extractor.app"
```

## Prerequisites

### System Dependencies

The app requires four command-line tools. Install them with [Homebrew](https://brew.sh):

```bash
# Install Homebrew (if you don't have it)
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

# Install required tools
brew install yt-dlp
brew install ffmpeg
brew install tesseract

# Optional: install additional Tesseract language packs
brew install tesseract-lang
```

The app will also check for these on startup and show their status in **Settings → Dependencies**.

### Node.js

Requires Node.js 18+ installed on your Mac.

## Installation

```bash
npm install
```

## Launch the App (Development)

```bash
npm run dev
```

This starts the Vite dev server and launches the Electron app in development mode with DevTools enabled.

## Build a Distributable macOS App

To create a `.dmg` installer and `.zip` for distribution:

```bash
npm run build
```

The output will be in the `release/` folder:
- `release/Subtitle Extractor-1.0.0.dmg` — macOS disk image installer
- `release/Subtitle Extractor-1.0.0-mac.zip` — zipped app bundle

To build without packaging (just to verify compilation):

```bash
npm run build:dir
```

## How to Use

1. **Paste a YouTube URL** into the input field on the Extract screen
2. **Click Analyze** to fetch video metadata (title, duration, thumbnail)
3. **Click Start Extraction** — the app will:
   - Download the video using yt-dlp (720p max to keep size manageable)
   - Extract frames at your configured sampling rate using FFmpeg
   - Run Tesseract OCR on each frame to detect subtitle text
   - Build subtitle entries with accurate start/end timestamps
4. **Review and edit** detected subtitles in the built-in editor:
   - Edit text for each entry
   - Adjust start/end timestamps
   - Delete, add, merge, or split entries
   - Entries with low OCR confidence are highlighted in yellow
5. **Export** as SRT or TXT format to your chosen location

## Settings

| Setting | Description |
|---------|-------------|
| Sampling Frequency | Frames per second extracted for OCR (default: 2, range: 1–10). Higher values give more accurate timestamps but take longer. |
| Detection Mode | Auto (bottom 30% of frame) or Manual (custom region specified as fractions of video dimensions). |
| OCR Language | Tesseract language model for text recognition. |
| Default Export Location | Where exported files are saved. |
| Auto Cleanup | Delete temporary video files and frames after processing. |
| Dependency Status | Shows which required tools are installed and provides install commands. |

## History

The app keeps a local history of all extraction jobs, including:
- Video title
- YouTube URL
- Date processed
- Output file location
- Number of subtitles extracted

You can reopen the output file or the original YouTube URL from the History screen.

## Use from AI agents (MCP)

`mcp/server.js` is a [Model Context Protocol](https://modelcontextprotocol.io) server (stdio) that gives other AI agents the same pipeline the app uses: download, crop the subtitle area, OCR, SRT. It needs the same tools as the app (yt-dlp, ffmpeg, tesseract) and a one-time build of the shared code:

```bash
npm install
npm run build:electron
```

Register it with an MCP client (Claude Desktop, Claude Code, Cursor, ...):

```json
{
  "mcpServers": {
    "subtitle-extractor": {
      "command": "node",
      "args": ["/absolute/path/to/project 3/mcp/server.js"]
    }
  }
}
```

For Claude Code: `claude mcp add subtitle-extractor -- node "/absolute/path/to/project 3/mcp/server.js"`

| Tool | What it does |
| --- | --- |
| `get_video_info` | Title, duration, uploader of a YouTube URL. |
| `get_preview_frame` | One JPEG from the middle of the video, so a vision-capable agent can see where the subtitles are and choose `region`. |
| `extract_subtitles` | Reads burned-in subtitles by OCR and returns SRT. Inputs: `source` (YouTube URL or local file), `language` (default `eng`), `fps` (1-10, default 2), `region` (`x`, `y`, `width`, `height` as 0-1 fractions, default bottom 30%), `white_text` (default true), optional `output_path` (`.srt` or `.txt`). Returns `entries`, `low_confidence_entries` (indices worth checking by eye) and the `srt` text. Sends MCP progress notifications and can be cancelled. |
| `list_ocr_languages` | Tesseract language codes installed on the machine. |

Suggested agent flow: `get_video_info`, then `get_preview_frame`, then `extract_subtitles` with a tight region, then check the `low_confidence_entries`.

Notes:
- One extraction runs at a time per server; a second call gets a "busy" error.
- YouTube sometimes answers "confirm you're not a bot". Pass `youtube_browser` (`chrome`, `safari`, `firefox`, `brave`, `edge`) or set the environment variable `SUBTITLE_EXTRACTOR_BROWSER` to borrow that browser's YouTube sign-in. This reads that browser's cookies locally and is off by default.
- Local file paths are read as given, so only register the server with agents you trust on this machine.
- Temporary files go in `~/Library/Caches/subtitle-extractor-mcp/<pid>` and are removed when the server exits.

## Architecture

```
subtitle-extractor/
├── electron/
│   ├── main.ts                    # Electron main process, IPC handlers
│   ├── preload.ts                 # Context bridge for secure renderer access
│   └── services/
│       ├── dependencyChecker.ts   # Checks yt-dlp, ffmpeg, ffprobe, tesseract
│       ├── ytDlp.ts               # YouTube video info + download
│       ├── ffmpeg.ts              # Frame extraction with crop support
│       ├── ocr.ts                 # Tesseract OCR + subtitle grouping logic
│       ├── srt.ts                 # SRT/TXT file generation
│       ├── history.ts             # Local history persistence (electron-store)
│       └── fileDialog.ts          # Native save dialogs
├── src/
│   ├── App.tsx                    # Main app shell with sidebar navigation
│   ├── main.tsx                   # React entry point
│   ├── types.ts                   # Shared TypeScript types
│   ├── styles.css                 # macOS-inspired dark theme
│   ├── views/
│   │   ├── ExtractView.tsx        # URL input, video info, processing pipeline
│   │   ├── HistoryView.tsx        # Extraction job history
│   │   └── SettingsView.tsx       # OCR settings, dependencies, export config
│   └── components/
│       └── SubtitleEditor.tsx     # Editable subtitle timeline with merge/split
├── package.json
├── tsconfig.json                  # Frontend TypeScript config
├── tsconfig.electron.json         # Electron TypeScript config (CommonJS output)
├── vite.config.ts                 # Vite build config
└── index.html
```

## Security

- Electron uses `contextIsolation: true` and `nodeIntegration: false`
- All privileged operations happen in the main process via IPC
- No remote content is loaded (local files only in production)
- Content Security Policy restricts external resources
- All processing happens locally — no video data is uploaded anywhere

## Known Limitations

- **OCR accuracy** depends on subtitle clarity, font, contrast, and background. Burned-in subtitles over complex backgrounds may produce errors. Use the review editor to fix mistakes.
- **YouTube restrictions**: Some videos cannot be downloaded due to age restrictions, regional locking, or private status. The app will display a specific error message.
- **Processing time**: OCR is CPU-intensive. A 10-minute video at 2 FPS generates 1,200 frames, each requiring a Tesseract pass. Longer videos take proportionally more time.
- **Language support**: Only languages installed in Tesseract are available. Install `tesseract-lang` for additional languages.
- **Timestamp precision**: Timestamps are derived from frame sampling rate. At 2 FPS, timestamps are accurate to ~0.5 seconds. Increase sampling frequency for tighter accuracy.
- **Non-subtitle text**: OCR may detect non-subtitle text (watermarks, logos) in the detection region. The bottom-30% default minimizes this, but manual region adjustment may be needed for some videos.
- **Multiple subtitle lines**: The app handles multi-line subtitles by joining detected text, but complex layouts may need manual editing.
