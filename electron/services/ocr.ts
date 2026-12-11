import { execFile } from 'child_process';
import { promisify } from 'util';
import { join } from 'path';
import { existsSync, readdirSync, rmSync } from 'fs';
import { app } from 'electron';
import { startJob } from './cancel';

const execFileAsync = promisify(execFile);

export interface OcrRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrResult {
  text: string;
  confidence: number;
  timestamp: number;
}

export interface SubtitleEntry {
  id: string;
  index: number;
  start: number;
  end: number;
  text: string;
  confidence: number;
}

type ProgressCallback = (channel: string, data: unknown) => void;

interface FrameInfo {
  path: string;
  timestamp: number;
  filename: string;
}

export async function handleRunOcr(
  framesDir: string,
  _region: OcrRegion,
  language: string,
  fps: number,
  progress: ProgressCallback
): Promise<{ success: boolean; subtitles?: SubtitleEntry[]; error?: string }> {
  if (!existsSync(framesDir)) {
    return { success: false, error: 'Frames directory not found.' };
  }

  const frames = readdirSync(framesDir)
    .filter((f) => f.endsWith('.png'))
    .sort()
    .map((f, i, arr) => {
      const match = f.match(/frame_(\d+)\.png/);
      let timestamp: number;
      if (match) {
        const pts = parseInt(match[1], 10);
        timestamp = pts < 100000 ? pts / fps : i / fps;
      } else {
        timestamp = i / fps;
      }
      return { path: join(framesDir, f), timestamp, filename: f, index: i, total: arr.length };
    });

  if (frames.length === 0) {
    return { success: false, error: 'No frames were extracted for OCR. The video may be too short or corrupted.' };
  }

  const ocrResults: OcrResult[] = [];
  const signal = startJob();
  const lang = language || 'eng';

  for (let i = 0; i < frames.length; i++) {
    if (signal.aborted) return { success: false, error: 'Canceled.' };
    const frame = frames[i];
    progress('ocr-progress', {
      percent: Math.round((i / frames.length) * 100),
      message: `OCR processing frame ${i + 1} of ${frames.length}`,
    });

    try {
      // One TSV call gives both the words and their confidences.
      const { stdout } = await execFileAsync(
        'tesseract',
        [frame.path, 'stdout', '-l', lang, '--psm', '6', 'tsv'],
        { timeout: 30000, maxBuffer: 10 * 1024 * 1024, signal }
      );
      const { text, confidence } = parseTsv(stdout);
      // Frames with no real subtitle (background, logos, calligraphy) come back as low-confidence noise.
      const looksLikeSubtitle = confidence >= MIN_CONFIDENCE && (text.match(/[\p{L}\p{N}]/gu) ?? []).length >= MIN_CHARS;
      ocrResults.push({ text: looksLikeSubtitle ? text : '', confidence, timestamp: frame.timestamp });
    } catch {
      if (signal.aborted) return { success: false, error: 'Canceled.' };
      ocrResults.push({ text: '', confidence: 0, timestamp: frame.timestamp });
    }
  }

  progress('ocr-progress', { percent: 100, message: 'OCR complete. Building subtitle entries...' });

  const subtitles = buildSubtitles(ocrResults, fps);

  if (subtitles.length === 0) {
    return {
      success: false,
      error: 'No subtitle text was detected in the video. The video may not contain burned-in subtitles, or you may need to adjust the detection region and sampling rate.',
    };
  }

  progress('ocr-progress', { percent: 100, message: `Found ${subtitles.length} subtitle entries` });

  return { success: true, subtitles };
}

const MIN_CONFIDENCE = 60; // measured on a real video: keeps ~99% of true subtitle frames, drops ~2/3 of noise

const MIN_WORD_CONFIDENCE = 50;
const MIN_ENTRY_SECONDS = 0.6;
const MIN_CHARS = 4; // a lone stray symbol or letter is never a subtitle

function parseTsv(tsv: string): { text: string; confidence: number } {
  const lines = new Map<string, string[]>();
  const confs: number[] = [];
  for (const row of tsv.split('\n').slice(1)) {
    const c = row.split('\t');
    if (c.length < 12 || c[0] !== '5') continue; // level 5 = word
    const word = c[11].trim();
    const conf = parseFloat(c[10]);
    if (!word || isNaN(conf) || conf < 0) continue;
    if (conf < MIN_WORD_CONFIDENCE && word.length <= 3) continue; // stray logo/calligraphy glyphs: short and unsure
    const key = `${c[2]}.${c[3]}.${c[4]}`; // block.paragraph.line
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key)!.push(word);
    confs.push(conf);
  }
  return {
    text: cleanOcrText([...lines.values()].map((w) => w.join(' ')).join('\n')),
    confidence: confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : 0,
  };
}

function cleanOcrText(raw: string): string {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
}

function buildSubtitles(results: OcrResult[], fps: number): SubtitleEntry[] {
  let entries: SubtitleEntry[] = [];
  const frameDuration = 1 / fps;
  const gapThreshold = 2.0; // seconds gap before starting a new subtitle group
  const similarityThreshold = 0.7; // lenient: noise over the text makes the same subtitle read differently frame to frame

  let currentText = '';
  let currentStart = 0;
  let bestConfidence = 0; // confidence of the frame whose text we keep for the group
  let currentConfidences: number[] = [];
  let lastTimestamp = 0;

  for (let i = 0; i < results.length; i++) {
    const result = results[i];

    if (!result.text) {
      // Empty frame — if we have current text and enough gap, close the entry
      if (currentText && result.timestamp - lastTimestamp > gapThreshold) {
        entries.push(createEntry(entries.length + 1, currentStart, lastTimestamp + frameDuration, currentText, avgConfidence(currentConfidences)));
        currentText = '';
        currentConfidences = [];
      }
      continue;
    }

    if (!currentText) {
      currentText = result.text;
      bestConfidence = result.confidence;
      currentStart = result.timestamp;
      currentConfidences = [result.confidence];
      lastTimestamp = result.timestamp;
    } else {
      const sim = textSimilarity(normalizeText(currentText), normalizeText(result.text));

      if (sim >= similarityThreshold) {
        // Same subtitle — keep the most confident reading (the longest one tends to be the noisiest)
        if (result.confidence > bestConfidence) {
          currentText = result.text;
          bestConfidence = result.confidence;
        }
        currentConfidences.push(result.confidence);
        lastTimestamp = result.timestamp;
      } else {
        // Different text — close current entry, start new one
        entries.push(createEntry(entries.length + 1, currentStart, result.timestamp, currentText, avgConfidence(currentConfidences)));
        currentText = result.text;
        bestConfidence = result.confidence;
        currentStart = result.timestamp;
        currentConfidences = [result.confidence];
        lastTimestamp = result.timestamp;
      }
    }
  }

  // Close last entry
  if (currentText) {
    const endTime = lastTimestamp + frameDuration;
    entries.push(createEntry(entries.length + 1, currentStart, endTime, currentText, avgConfidence(currentConfidences)));
  }

  // Lines fading in/out are read as half-words for a frame or two; real subtitles stay up well past this.
  // Measured on a 7-minute video: 90 of 144 entries were such fragments, and none were real lines.
  entries = entries.filter((e) => e.end - e.start >= MIN_ENTRY_SECONDS);

  // Post-process: fix overlapping timestamps and ensure minimum duration
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].end <= entries[i].start) {
      entries[i].end = entries[i].start + 1.0;
    }
    if (i > 0 && entries[i].start < entries[i - 1].end) {
      entries[i].start = entries[i - 1].end;
    }
  }

  // Renumber
  entries.forEach((e, i) => { e.index = i + 1; });

  return entries;
}

function createEntry(index: number, start: number, end: number, text: string, confidence: number): SubtitleEntry {
  return {
    id: `sub_${index}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    index,
    start,
    end,
    text,
    confidence,
  };
}

function avgConfidence(confidences: number[]): number {
  if (confidences.length === 0) return 0;
  return Math.round(confidences.reduce((a, b) => a + b, 0) / confidences.length);
}

function textSimilarity(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;

  // Levenshtein-based similarity
  const longer = a.length >= b.length ? a : b;
  const shorter = a.length >= b.length ? b : a;
  const dist = levenshtein(longer, shorter);
  return 1 - dist / longer.length;
}

function levenshtein(a: string, b: string): number {
  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b[i - 1] === a[j - 1]) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }

  return matrix[b.length][a.length];
}

export function cleanupOcrTemp(): void {
  const dir = join(app.getPath('temp'), 'subtitle-extractor', 'frames');
  if (existsSync(dir)) {
    rmSync(dir, { recursive: true, force: true });
  }
}
