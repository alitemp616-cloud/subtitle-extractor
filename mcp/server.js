#!/usr/bin/env node
// MCP server (stdio) so AI agents can use Subtitle Extractor's own pipeline:
// yt-dlp download -> ffmpeg frame crop -> tesseract OCR -> SRT.
// Needs `npm run build:electron` first (it loads dist-electron) and yt-dlp, ffmpeg and tesseract on the machine.
// Register it with an MCP client:  command "node", args ["<this repo>/mcp/server.js"]
const Module = require('module');
const os = require('os');
const path = require('path');
const { existsSync, writeFileSync, rmSync } = require('fs');

// The services only ask Electron for a temp folder, so plain Node works with a stub.
// Not under /tmp: tesseract's image library silently can't open files there, and MCP clients often start servers with no TMPDIR.
// One folder per process, so two agents (or the desktop app) never delete each other's frames.
const TMP = process.env.SUBTITLE_EXTRACTOR_TMP || path.join(os.homedir(), 'Library', 'Caches', 'subtitle-extractor-mcp', String(process.pid));
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? { app: { getPath: () => TMP } } : load.call(this, request, ...rest);
};
// GUI-launched MCP clients often miss the Homebrew PATH.
process.env.PATH = ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].filter(Boolean).join(':');

const DIST = path.join(__dirname, '..', 'dist-electron', 'services');
if (!existsSync(path.join(DIST, 'ocr.js'))) {
  console.error('dist-electron is missing. Run `npm run build:electron` in the project folder first.');
  process.exit(1);
}
const svc = (name) => require(path.join(DIST, name));
const yt = svc('ytDlp.js');
const ffmpeg = svc('ffmpeg.js');
const ocr = svc('ocr.js');
const { formatSrtTimestamp } = svc('srt.js');

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { execFile } = require('child_process');
const { promisify } = require('util');

const FORMAT = 'bv*[height<=720][ext=mp4]/bv*[height<=720]/b[height<=720]/b';
// Sign-in borrowed from a browser (YouTube's bot check blocks anonymous downloads). Off unless the user opts in.
const DEFAULT_BROWSER = process.env.SUBTITLE_EXTRACTOR_BROWSER || '';

const browserArg = z
  .enum(['chrome', 'safari', 'firefox', 'brave', 'edge'])
  .optional()
  .describe(
    'Browser whose YouTube sign-in yt-dlp should borrow. Only needed when YouTube answers "confirm you\'re not a bot". ' +
      'Reads that browser\'s YouTube cookies locally; the user may get a macOS Keychain prompt. Default: env SUBTITLE_EXTRACTOR_BROWSER, else none.'
  );

const ok = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] });
const fail = (msg) => ({ isError: true, content: [{ type: 'text', text: msg }] });

// The services share temp files (one frames folder, one source video), so run one job at a time.
let busy = false;
async function exclusive(fn) {
  if (busy) return fail('Another extraction is already running. Wait for it to finish, then try again.');
  busy = true;
  try {
    return await fn();
  } catch (e) {
    return fail(String((e && e.message) || e));
  } finally {
    busy = false;
  }
}

// The last downloaded URL stays on disk so get_preview_frame then extract_subtitles downloads only once.
let cached = null; // { url, path }
async function videoFor(source, browser, progress) {
  if (existsSync(source)) return source;
  if (!yt.isValidYouTubeUrl(source)) throw new Error('source must be a YouTube URL or the path of a video file that exists on this machine.');
  if (cached && cached.url === source && existsSync(cached.path)) return cached.path;
  const dl = await yt.handleDownloadVideo(source, FORMAT, progress, browser || DEFAULT_BROWSER);
  if (!dl.success) throw new Error(dl.error || 'Download failed.');
  cached = { url: source, path: dl.videoPath };
  return dl.videoPath;
}

const server = new McpServer({ name: 'subtitle-extractor', version: '1.0.0' });

server.registerTool(
  'get_video_info',
  {
    title: 'Get YouTube video info',
    description: 'Title, duration, uploader and thumbnail of a YouTube video. Cheap; use it to check a link before extracting.',
    inputSchema: { url: z.string().describe('YouTube URL'), youtube_browser: browserArg },
  },
  async ({ url, youtube_browser }) => {
    const r = await yt.handleGetVideoInfo(url, () => {}, youtube_browser || DEFAULT_BROWSER);
    return r.success ? ok(r.info) : fail(r.error);
  }
);

server.registerTool(
  'get_preview_frame',
  {
    title: 'Get a frame from the middle of the video',
    description:
      'Returns one JPEG frame from the middle of the video so you can see where the burned-in subtitles sit and pick the region ' +
      'for extract_subtitles. Downloads the video if needed (it is reused by the next extract_subtitles call for the same URL).',
    inputSchema: { source: z.string().describe('YouTube URL, or path of a local video file'), youtube_browser: browserArg },
  },
  ({ source, youtube_browser }) =>
    exclusive(async () => {
      const video = await videoFor(source, youtube_browser, () => {});
      const f = await ffmpeg.handleGetPreviewFrame(video);
      if (!f.success) return fail(f.error);
      return { content: [{ type: 'image', data: f.dataUrl.split(',')[1], mimeType: 'image/jpeg' }] };
    })
);

const region = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(0.03).max(1),
    height: z.number().min(0.03).max(1),
  })
  .refine((r) => r.x + r.width <= 1.0001 && r.y + r.height <= 1.0001, 'region must stay inside the frame')
  .describe('Where the subtitles are, as fractions of the frame (0-1) from the top-left. Default: the bottom 30%.');

server.registerTool(
  'extract_subtitles',
  {
    title: 'Extract burned-in subtitles',
    description:
      'Reads hardcoded subtitles out of a video by OCR and returns them as SRT. This is not a caption downloader: it reads the ' +
      'pixels, so it works on videos with no caption track. Takes about as long as the video (minutes for long ones). ' +
      'Tips: call get_preview_frame first to choose a tight region; check low_confidence_entries and fix them against the video.',
    inputSchema: {
      source: z.string().describe('YouTube URL, or path of a local video file'),
      language: z.string().default('eng').describe('Tesseract language code (see list_ocr_languages), e.g. eng, ara, fra'),
      fps: z.number().int().min(1).max(10).default(2).describe('Frames sampled per second. Higher gives sharper timing but runs slower'),
      region: region.optional(),
      white_text: z.boolean().default(true).describe('True when the subtitles are white; isolates them from busy backgrounds. Set false for gray, dark or outlined text'),
      output_path: z.string().optional().describe('Also write the result to this .srt or .txt path'),
      youtube_browser: browserArg,
    },
  },
  ({ source, language, fps, region: r, white_text, output_path, youtube_browser }, extra) =>
    exclusive(async () => {
      if (output_path && !/\.(srt|txt)$/i.test(output_path)) return fail('output_path must end in .srt or .txt');
      const reg = r || { x: 0, y: 0.7, width: 1, height: 0.3 };
      const token = extra && extra._meta && extra._meta.progressToken;
      // One monotonic 0-100 bar across the three stages.
      const span = { 'download-progress': [0, 20], 'extract-progress': [20, 40], 'ocr-progress': [40, 100] };
      const progress = (channel, data) => {
        const s = span[channel];
        if (token === undefined || !s || typeof data.percent !== 'number') return;
        extra.sendNotification({
          method: 'notifications/progress',
          params: { progressToken: token, progress: s[0] + ((s[1] - s[0]) * data.percent) / 100, total: 100, message: data.message },
        }).catch(() => {});
      };
      const onAbort = () => yt.handleCancelDownload(); // also stops frame extraction and OCR
      if (extra && extra.signal) extra.signal.addEventListener('abort', onAbort);
      try {
        const video = await videoFor(source, youtube_browser, progress);
        const fr = await ffmpeg.handleExtractFrames(video, fps, reg, white_text, progress);
        if (!fr.success) return fail(fr.error);
        const res = await ocr.handleRunOcr(fr.framesDir, reg, language, fps, progress);
        if (!res.success) return fail(res.error);
        const subs = res.subtitles;
        const srt = subs.map((s, i) => `${i + 1}\n${formatSrtTimestamp(s.start)} --> ${formatSrtTimestamp(s.end)}\n${s.text}`).join('\n\n') + '\n';
        if (output_path) {
          writeFileSync(output_path, /\.txt$/i.test(output_path) ? subs.map((s) => s.text).join('\n') + '\n' : srt, 'utf-8');
        }
        return ok({
          entries: subs.length,
          low_confidence_entries: subs.filter((s) => s.confidence < 60).map((s) => s.index),
          output_path: output_path || null,
          srt,
        });
      } finally {
        if (extra && extra.signal) extra.signal.removeEventListener('abort', onAbort);
        ffmpeg.cleanupFrames();
      }
    })
);

server.registerTool(
  'list_ocr_languages',
  {
    title: 'List installed OCR languages',
    description: 'Tesseract language codes installed on this machine (usable as `language` in extract_subtitles).',
    inputSchema: {},
  },
  async () => {
    try {
      const { stdout } = await promisify(execFile)('tesseract', ['--list-langs']);
      const langs = stdout.split('\n').slice(1).map((l) => l.trim()).filter((l) => l && l !== 'osd');
      return ok({ languages: langs });
    } catch (e) {
      return fail('tesseract is not installed or not on PATH: ' + e.message);
    }
  }
);

const cleanup = () => {
  try {
    yt.cleanupTempVideo();
    rmSync(TMP, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
};
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
// The client closing our stdin means it is gone; don't linger as an orphan.
process.stdin.on('close', () => process.exit(0));

server.connect(new StdioServerTransport()).catch((e) => {
  console.error(e);
  process.exit(1);
});
