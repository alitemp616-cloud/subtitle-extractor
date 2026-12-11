import { execFile } from 'child_process';
import { promisify } from 'util';
import { join, basename } from 'path';
import { app } from 'electron';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'fs';
import { startJob } from './cancel';

const execFileAsync = promisify(execFile);

export interface OcrRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExtractedFrame {
  path: string;
  timestamp: number;
  filename: string;
}

type ProgressCallback = (channel: string, data: unknown) => void;

function getFramesDir(): string {
  const dir = join(app.getPath('temp'), 'subtitle-extractor', 'frames');
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

export async function handleExtractFrames(
  videoPath: string,
  fps: number,
  region: OcrRegion | null,
  whiteText: boolean,
  progress: ProgressCallback
): Promise<{ success: boolean; framesDir?: string; frames?: ExtractedFrame[]; videoWidth?: number; videoHeight?: number; error?: string }> {
  if (!existsSync(videoPath)) {
    return { success: false, error: 'Video file not found. Please re-download the video.' };
  }

  // Get video dimensions
  let videoWidth = 1280;
  let videoHeight = 720;
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v', 'error',
        '-select_streams', 'v:0',
        '-show_entries', 'stream=width,height',
        '-of', 'csv=p=0',
        videoPath,
      ],
      { timeout: 10000 }
    );
    const parts = stdout.trim().split(',');
    videoWidth = parseInt(parts[0], 10) || 1280;
    videoHeight = parseInt(parts[1], 10) || 720;
  } catch {
    // use defaults
  }

  const framesDir = getFramesDir();

  // Build crop filter if region is specified
  let vf = `fps=${fps}`;
  if (region) {
    const x = Math.min(Math.round(region.x * videoWidth), videoWidth - 2);
    const y = Math.min(Math.round(region.y * videoHeight), videoHeight - 2);
    // rounding must never push the crop past the frame edge, or ffmpeg rejects it
    const w = Math.max(2, Math.min(Math.round(region.width * videoWidth), videoWidth - x));
    const h = Math.max(2, Math.min(Math.round(region.height * videoHeight), videoHeight - y));
    // 2x upscale + grayscale: small burned-in text OCRs far better (318 vs 247 readable frames on a test video)
    vf = `${vf},crop=${w}:${h}:${x}:${y},scale=iw*2:ih*2:flags=lanczos,format=gray`;
    // Keep only near-white pixels (black text on white): removes busy backgrounds and stray logo glyphs.
    // Only right for white subtitles; gray or dark text would be wiped out, hence the user-facing checkbox.
    if (whiteText) vf += ",lut=y='if(gt(val,215),0,255)'";
  }

  progress('extract-progress', { percent: 0, message: 'Extracting frames...' });
  const signal = startJob();

  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-i', videoPath,
        '-vf', vf,
        '-frame_pts', 'true',
        join(framesDir, 'frame_%08d.png'),
      ],
      { timeout: 600000, maxBuffer: 50 * 1024 * 1024, signal }
    );
  } catch (err) {
    if (signal.aborted) return { success: false, error: 'Canceled.' };
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: `Frame extraction failed: ${msg}` };
  }

  // List extracted frames and compute timestamps
  const files = readdirSync(framesDir)
    .filter((f) => f.endsWith('.png'))
    .sort();

  const frames: ExtractedFrame[] = files.map((f, i) => {
    // With -frame_pts, the frame number is the PTS. Otherwise, estimate from index and fps.
    const match = f.match(/frame_(\d+)\.png/);
    let timestamp: number;
    if (match) {
      const pts = parseInt(match[1], 10);
      // PTS might be in ticks — use index-based estimation as fallback
      timestamp = pts < 100000 ? pts / fps : i / fps;
    } else {
      timestamp = i / fps;
    }
    return {
      path: join(framesDir, f),
      timestamp,
      filename: f,
    };
  });

  progress('extract-progress', { percent: 100, message: `Extracted ${frames.length} frames` });

  return {
    success: true,
    framesDir,
    frames,
    videoWidth,
    videoHeight,
  };
}

// One frame from the middle of the video, as a data URL, for the region picker.
export async function handleGetPreviewFrame(
  videoPath: string
): Promise<{ success: boolean; dataUrl?: string; error?: string }> {
  if (!existsSync(videoPath)) {
    return { success: false, error: 'Video file not found. Please re-download the video.' };
  }
  const out = join(app.getPath('temp'), 'subtitle-extractor', 'preview-frame.jpg');
  try {
    mkdirSync(join(app.getPath('temp'), 'subtitle-extractor'), { recursive: true });
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath],
      { timeout: 10000 }
    );
    const mid = (parseFloat(stdout.trim()) || 0) / 2;
    await execFileAsync(
      'ffmpeg',
      ['-y', '-ss', String(mid), '-i', videoPath, '-frames:v', '1', '-q:v', '2', out],
      { timeout: 30000 }
    );
    return { success: true, dataUrl: `data:image/jpeg;base64,${readFileSync(out).toString('base64')}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: `Could not grab a preview frame: ${msg}` };
  }
}

export function cleanupFrames(): void {
  const dir = join(app.getPath('temp'), 'subtitle-extractor', 'frames');
  if (existsSync(dir)) {
    rmSync(dir, { recursive: true, force: true });
  }
}
