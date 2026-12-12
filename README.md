# Subtitle Extractor for macOS

A native Mac app that reads **burned-in subtitles** (text that is part of the video picture) from YouTube videos or local MP4/MOV files and saves them as SRT or TXT. It uses Apple's built-in text recognition, so it also works on videos with no caption track.

## Install

1. Download the `.dmg` from the [latest release](../../releases/latest). Needs an Apple Silicon Mac on macOS 14 or later.
2. Open it and drag **Subtitle Extractor** to Applications.
3. The app isn't notarised by Apple, so macOS blocks a downloaded copy the first time. Run this once:

```bash
xattr -cr "/Applications/Subtitle Extractor.app"
```

4. For YouTube links, install the downloader (local files don't need it):

```bash
brew install yt-dlp
```

## Use

1. Paste a YouTube link and press **Analyze**, then **Start extraction**. Or open a video file.
2. Draw a box around the subtitles.
3. Fix anything in the list, then **Export SRT** or **Export TXT**.

**Settings** has the subtitle language (including Arabic), how many frames per second to read, and which browser's YouTube sign-in to use when YouTube asks you to "confirm you're not a bot".

## Use from AI agents (MCP)

`mcp/server.js` lets AI agents run the same extraction. It needs Node.js, plus the app installed.

```bash
cd mcp && npm install
```

```json
{ "mcpServers": { "subtitle-extractor": { "command": "node", "args": ["/full/path/to/mcp/server.js"] } } }
```

For Claude Code:

```bash
claude mcp add subtitle-extractor -- node /full/path/to/mcp/server.js
```

| Tool | What it does |
|------|--------------|
| `get_video_info` | Title, length and uploader of a YouTube link |
| `get_preview_frame` | One frame, to choose the subtitle area |
| `extract_subtitles` | Returns SRT; can also write `.srt` / `.txt` |
| `list_ocr_languages` | Language codes such as `en-US`, `ar-SA` |

YouTube sign-in is off for agents unless they pass `youtube_browser` or you set `SUBTITLE_EXTRACTOR_BROWSER`. Agents can read any video path and write `.srt`/`.txt` files anywhere they name, so only register it with agents you trust.

## Build

Needs Xcode (or its command line tools).

```bash
swift test
```

```bash
./build.sh
```

The DMG lands in `release/`.

| Path | Contents |
|------|----------|
| `Sources/Core.swift` | Download, frame reading, OCR, grouping, export |
| `Sources/*View.swift`, `Model.swift`, `App.swift` | The window |
| `Sources/CLI.swift` | Command mode used by the agent server |
| `mcp/` | Agent (MCP) server and its end-to-end test |

The earlier Electron version is in the history under release `v1.0.0`.
