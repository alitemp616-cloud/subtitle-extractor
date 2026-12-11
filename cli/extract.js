// Headless run of Subtitle Extractor's own pipeline (same services the window uses).
// Usage: node_modules/.bin/electron cli/extract.js <youtube-url | video-file> <out.srt> [fps=2] [lang=eng] [keep-video-path]
// keep-video-path: for a URL, save the downloaded video there (it is otherwise deleted) so frames can be checked by eye.
// Needs `npm run build:electron` first (reads dist-electron). Prints one JSON line to stdout.
const { app } = require('electron');
const { existsSync, copyFileSync } = require('fs');
const { join } = require('path');

const svc = (name) => require(join(__dirname, '..', 'dist-electron', 'services', name));
const quiet = () => {};
// Same defaults as ExtractView: bottom 30% of the frame, white text, 720p max.
const REGION = { x: 0, y: 0.7, width: 1, height: 0.3 };
const FORMAT = 'bv*[height<=720][ext=mp4]/bv*[height<=720]/b[height<=720]/b';

async function run(src, out, fps, lang, keep) {
  const yt = svc('ytDlp.js');
  let videoPath = src;
  const downloaded = !existsSync(src);
  if (downloaded) {
    if (!yt.isValidYouTubeUrl(src)) throw new Error('Not a YouTube URL or an existing file: ' + src);
    const dl = await yt.handleDownloadVideo(src, FORMAT, quiet);
    if (!dl.success) throw new Error(dl.error || 'Download failed');
    videoPath = dl.videoPath;
  }
  try {
    const fr = await svc('ffmpeg.js').handleExtractFrames(videoPath, fps, REGION, true, quiet);
    if (!fr.success) throw new Error(fr.error || 'Frame extraction failed');
    const ocr = await svc('ocr.js').handleRunOcr(fr.framesDir, REGION, lang, fps, quiet);
    if (!ocr.success) throw new Error(ocr.error || 'OCR failed');
    const gen = await svc('srt.js').handleGenerateSrt(ocr.subtitles, out);
    if (!gen.success) throw new Error(gen.error || 'Could not write SRT');
    const low = ocr.subtitles.filter((s) => s.confidence < 60).length;
    return { ok: true, srt: out, entries: ocr.subtitles.length, lowConfidence: low, fps, lang, video: downloaded && keep ? keep : videoPath };
  } finally {
    if (downloaded && keep && videoPath) copyFileSync(videoPath, keep);
    svc('ffmpeg.js').cleanupFrames();
    if (downloaded) yt.cleanupTempVideo();
  }
}

app.whenReady().then(async () => {
  if (app.dock) app.dock.hide();
  const [src, out, fps = '2', lang = 'eng', keep] = process.argv.slice(2);
  let code = 0;
  try {
    if (!src || !out) throw new Error('Usage: extract.js <url|file> <out.srt> [fps] [lang]');
    console.log(JSON.stringify(await run(src, out, Number(fps), lang, keep)));
  } catch (e) {
    console.log(JSON.stringify({ ok: false, error: String(e.message || e) }));
    code = 1;
  }
  app.exit(code);
});
