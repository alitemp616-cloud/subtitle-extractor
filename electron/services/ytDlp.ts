import { execFile, ChildProcess } from 'child_process';
import { promisify } from 'util';
import { join } from 'path';
import { app } from 'electron';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'fs';
import { cancelJob } from './cancel';

const execFileAsync = promisify(execFile);

export interface VideoInfo {
  title: string;
  duration: number;
  thumbnail: string;
  uploader: string;
  url: string;
}

type ProgressCallback = (channel: string, data: unknown) => void;

let downloadProcess: ChildProcess | null = null;

function getTempDir(): string {
  const dir = join(app.getPath('temp'), 'subtitle-extractor');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

export async function handleGetVideoInfo(
  url: string,
  _progress: ProgressCallback,
  browser = ''
): Promise<{ success: boolean; info?: VideoInfo; error?: string }> {
  if (!isValidYouTubeUrl(url)) {
    return { success: false, error: 'Invalid YouTube URL. Please enter a valid URL like https://www.youtube.com/watch?v=...' };
  }

  try {
    const { stdout } = await execFileAsync(
      'yt-dlp',
      ['--dump-json', '--no-warnings', '--no-playlist', ...cookieArgs(browser), url],
      { timeout: 30000, maxBuffer: 10 * 1024 * 1024 }
    );

    const data = JSON.parse(stdout.trim().split('\n')[0]);
    return {
      success: true,
      info: {
        title: data.title || 'Unknown Title',
        duration: data.duration || 0,
        thumbnail: data.thumbnail || '',
        uploader: data.uploader || data.channel || 'Unknown',
        url,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Unsupported URL') || msg.includes('is not a valid URL')) {
      return { success: false, error: 'This does not appear to be a valid YouTube URL.' };
    }
    if (msg.includes('Private video') || msg.includes('unavailable')) {
      return { success: false, error: 'This video is private or unavailable.' };
    }
    if (msg.includes('not a bot')) {
      return { success: false, error: "YouTube is asking for a sign-in to confirm this app isn't a bot. Sign in to YouTube in the browser chosen under Settings > YouTube sign-in, then try again." };
    }
    if (/cookies|keychain|could not find .* cookies/i.test(msg) && browser) {
      return { success: false, error: `Couldn't read the YouTube sign-in from ${browser}. Make sure ${browser} is installed and you're signed in to YouTube, or pick another browser in Settings.` };
    }
    if (/confirm your age|age[- ]restricted|inappropriate for some users/i.test(msg)) {
      return { success: false, error: 'This video is age-restricted and needs a signed-in account to download.' };
    }
    return { success: false, error: `Failed to get video info: ${msg}` };
  }
}

const BROWSERS = ['chrome', 'safari', 'firefox', 'brave', 'edge'];

function cookieArgs(browser: string): string[] {
  return BROWSERS.includes(browser) ? ['--cookies-from-browser', browser] : [];
}

type DownloadResult = { success: boolean; videoPath?: string; error?: string };

// YouTube sometimes hands out video links that 403; a fresh attempt usually gets a good one.
export async function handleDownloadVideo(url: string, format: string, progress: ProgressCallback, browser = ''): Promise<DownloadResult> {
  let result = await downloadOnce(url, format, progress, browser);
  for (let retry = 1; retry <= 2 && !result.success && result.error?.includes('403'); retry++) {
    progress('download-status', { message: `YouTube refused the download (403). Retrying (${retry}/2)...` });
    await new Promise((r) => setTimeout(r, 3000));
    result = await downloadOnce(url, format, progress, browser);
  }
  return result;
}

async function downloadOnce(
  url: string,
  format: string,
  progress: ProgressCallback,
  browser: string
): Promise<DownloadResult> {
  if (!isValidYouTubeUrl(url)) {
    return { success: false, error: 'Invalid YouTube URL.' };
  }

  const tempDir = getTempDir();

  // Clean up any previous downloads in temp
  try {
    const existing = readdirSync(tempDir).filter((f) => f.endsWith('.mp4') || f.endsWith('.webm'));
    for (const f of existing) {
      rmSync(join(tempDir, f));
    }
  } catch {
    // ignore
  }

  const outputPath = join(tempDir, 'source_video.%(ext)s');

  return new Promise((resolve) => {
    const args = [
      '--no-playlist',
      '--no-warnings',
      '-f', format || 'bv*[height<=720][ext=mp4]/bv*[height<=720]/b[height<=720]/b',
      '-o', outputPath,
      ...cookieArgs(browser),
      '--newline',
      '--progress',
      url,
    ];

    downloadProcess = execFile('yt-dlp', args, { maxBuffer: 10 * 1024 * 1024 }, (error, stdout) => {
      downloadProcess = null;

      if (error) {
        const msg = error.message;
        if (msg.includes('HTTP Error 429')) {
          resolve({ success: false, error: 'YouTube is rate-limiting downloads. Please try again later.' });
          return;
        }
        if (msg.includes('Unable to download')) {
          resolve({ success: false, error: 'Unable to download this video. It may be restricted or region-locked.' });
          return;
        }
        resolve({ success: false, error: `Download failed: ${msg}` });
        return;
      }

      // Find the downloaded file
      try {
        const files = readdirSync(tempDir);
        const videoFile = files.find((f) => f.startsWith('source_video'));
        if (videoFile) {
          resolve({ success: true, videoPath: join(tempDir, videoFile) });
        } else {
          resolve({ success: false, error: 'Download completed but video file was not found.' });
        }
      } catch {
        resolve({ success: false, error: 'Download completed but temp directory is inaccessible.' });
      }
    });

    downloadProcess.stdout?.on('data', (data: Buffer) => {
      const text = data.toString();
      const progressMatch = text.match(/(\d+\.?\d*)%/);
      if (progressMatch) {
        const percent = parseFloat(progressMatch[1]);
        progress('download-progress', { percent });
      }
    });

    downloadProcess.stderr?.on('data', (data: Buffer) => {
      const text = data.toString();
      if (text.includes('Downloading')) {
        progress('download-status', { message: text.trim() });
      }
    });
  });
}

export async function handleCancelDownload(): Promise<{ success: boolean }> {
  cancelJob(); // also stops frame extraction / OCR if that is what's running
  if (downloadProcess) {
    downloadProcess.kill('SIGTERM');
    downloadProcess = null;
  }
  return { success: true };
}

export function isValidYouTubeUrl(url: string): boolean {
  const patterns = [
    /^https?:\/\/(www\.)?youtube\.com\/watch\?v=[\w-]+/,
    /^https?:\/\/(www\.)?youtube\.com\/watch\?[\w=&-]*v=[\w-]+/,
    /^https?:\/\/youtu\.be\/[\w-]+/,
    /^https?:\/\/(www\.)?youtube\.com\/embed\/[\w-]+/,
    /^https?:\/\/(www\.)?youtube\.com\/shorts\/[\w-]+/,
  ];
  return patterns.some((p) => p.test(url));
}

export function cleanupTempVideo(): void {
  const tempDir = getTempDir();
  try {
    const files = readdirSync(tempDir);
    for (const f of files) {
      if (f.startsWith('source_video')) {
        rmSync(join(tempDir, f));
      }
    }
  } catch {
    // ignore
  }
}
