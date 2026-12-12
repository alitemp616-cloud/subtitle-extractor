#!/usr/bin/env node
// MCP server (stdio) so AI agents can use Subtitle Extractor. It drives the app's own `cli` mode,
// so agents and the window run the same code. Needs the app installed (or `swift build -c release`) and yt-dlp.
// Register it with an MCP client:  command "node", args ["<this repo>/mcp/server.js"]
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } = require('fs');
const readline = require('readline');

const APP = [
  process.env.SUBTITLE_EXTRACTOR_APP,
  path.join(__dirname, '..', '.build', 'release', 'SubtitleExtractor'),
  '/Applications/Subtitle Extractor.app/Contents/MacOS/SubtitleExtractor',
].find((p) => p && existsSync(p));
if (!APP) {
  console.error('Subtitle Extractor was not found. Install the app, or run `swift build -c release` in the project folder.');
  process.exit(1);
}

// One folder per process, so two agents never delete each other's files.
const TMP = path.join(os.tmpdir(), `subtitle-extractor-mcp-${process.pid}`);
const children = new Set();

// Runs `SubtitleExtractor cli <command>`, which prints progress lines and then a result or an error.
function app(command, args, { onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(APP, ['cli', command, JSON.stringify(args)], { stdio: ['ignore', 'pipe', 'ignore'], signal });
    children.add(child);
    let last = {};
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (typeof msg.progress === 'number') onProgress?.(msg.progress, msg.message);
      else last = msg;
    });
    child.on('error', reject);
    child.on('close', () => {
      children.delete(child);
      if ('result' in last) resolve(last.result);
      else reject(new Error(last.error || 'Subtitle Extractor stopped unexpectedly.'));
    });
  });
}

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');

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

// The downloads share one temp file, so run one job at a time.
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
async function videoFor(source, browser, opts) {
  if (existsSync(source)) return path.resolve(source);
  if (cached && cached.url === source && existsSync(cached.path)) return cached.path;
  const file = await app('download', { url: source, folder: TMP, browser: browser || DEFAULT_BROWSER }, opts);
  cached = { url: source, path: file };
  return file;
}

const server = new McpServer({ name: 'subtitle-extractor', version: '2.0.0' });

server.registerTool(
  'get_video_info',
  {
    title: 'Get YouTube video info',
    description: 'Title, duration, uploader and thumbnail of a YouTube video. Cheap; use it to check a link before extracting.',
    inputSchema: { url: z.string().describe('YouTube URL'), youtube_browser: browserArg },
  },
  async ({ url, youtube_browser }) => {
    try {
      return ok(await app('info', { url, browser: youtube_browser || DEFAULT_BROWSER }));
    } catch (e) {
      return fail(e.message);
    }
  }
);

server.registerTool(
  'get_preview_frame',
  {
    title: 'Get a frame from the middle of the video',
    description:
      'Returns one JPEG frame from the middle of the video so you can see where the burned-in subtitles sit and pick the region ' +
      'for extract_subtitles. Downloads the video if needed (it is reused by the next extract_subtitles call for the same URL).',
    inputSchema: { source: z.string().describe('YouTube URL, or path of a local MP4/MOV file'), youtube_browser: browserArg },
  },
  ({ source, youtube_browser }, extra) =>
    exclusive(async () => {
      const video = await videoFor(source, youtube_browser, { signal: extra?.signal });
      mkdirSync(TMP, { recursive: true });
      const out = path.join(TMP, 'preview.jpg');
      await app('preview', { video, out }, { signal: extra?.signal });
      return { content: [{ type: 'image', data: readFileSync(out).toString('base64'), mimeType: 'image/jpeg' }] };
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
      'pixels, so it works on videos with no caption track. Long videos take a minute or more. ' +
      'Tips: call get_preview_frame first to choose a tight region; check low_confidence_entries and fix them against the video.',
    inputSchema: {
      source: z.string().describe('YouTube URL, or path of a local MP4/MOV file'),
      language: z.string().default('en-US').describe('Language code from list_ocr_languages, e.g. en-US, ar-SA, fr-FR'),
      fps: z.number().int().min(1).max(10).default(2).describe('Frames sampled per second. Higher gives sharper timing but runs slower'),
      region: region.optional(),
      white_text: z.boolean().default(true).describe('True when the subtitles are white; rescues lines lost in busy backgrounds'),
      output_path: z.string().optional().describe('Also write the result to this .srt or .txt path'),
      youtube_browser: browserArg,
    },
  },
  ({ source, language, fps, region: r, white_text, output_path, youtube_browser }, extra) =>
    exclusive(async () => {
      if (output_path && !/\.(srt|txt)$/i.test(output_path)) return fail('output_path must end in .srt or .txt');
      const token = extra?._meta?.progressToken;
      // One monotonic 0-100 bar across download (0-30) and reading (30-100).
      const report = (from, to) => (percent, message) => {
        if (token === undefined) return;
        extra.sendNotification({
          method: 'notifications/progress',
          params: { progressToken: token, progress: from + ((to - from) * percent) / 100, total: 100, message },
        }).catch(() => {});
      };
      const signal = extra?.signal;
      const video = await videoFor(source, youtube_browser, { onProgress: report(0, 30), signal });
      const res = await app(
        'extract',
        { video, language, fps, whiteText: white_text, region: r && [r.x, r.y, r.width, r.height] },
        { onProgress: report(30, 100), signal }
      );
      if (output_path) writeFileSync(output_path, /\.txt$/i.test(output_path) ? res.txt : res.srt, 'utf-8');
      return ok({
        entries: res.entries,
        low_confidence_entries: res.low_confidence_entries,
        output_path: output_path || null,
        srt: res.srt,
      });
    })
);

server.registerTool(
  'list_ocr_languages',
  {
    title: 'List OCR languages',
    description: 'Language codes usable as `language` in extract_subtitles.',
    inputSchema: {},
  },
  async () => {
    try {
      return ok({ languages: await app('languages', {}) });
    } catch (e) {
      return fail(e.message);
    }
  }
);

const cleanup = () => {
  for (const child of children) child.kill();
  rmSync(TMP, { recursive: true, force: true });
};
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
// The client closing our stdin means it is gone; don't linger as an orphan.
process.stdin.on('close', () => process.exit(0));

server.connect(new StdioServerTransport()).catch((e) => {
  console.error(e);
  process.exit(1);
});
