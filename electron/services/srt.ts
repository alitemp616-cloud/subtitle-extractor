import { writeFileSync } from 'fs';

export interface SubtitleEntry {
  id: string;
  index: number;
  start: number;
  end: number;
  text: string;
  confidence: number;
}

export async function handleGenerateSrt(
  subtitles: SubtitleEntry[],
  outputPath: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const srt = subtitles
      .map((sub, i) => {
        const start = formatSrtTimestamp(sub.start);
        const end = formatSrtTimestamp(sub.end);
        return `${i + 1}\n${start} --> ${end}\n${sub.text}`;
      })
      .join('\n\n');

    writeFileSync(outputPath, srt + '\n', 'utf-8');
    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: `Failed to write SRT file: ${msg}` };
  }
}

export async function handleGenerateTxt(
  subtitles: SubtitleEntry[],
  outputPath: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const txt = subtitles
      .map((sub) => sub.text)
      .join('\n');

    writeFileSync(outputPath, txt + '\n', 'utf-8');
    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: `Failed to write TXT file: ${msg}` };
  }
}

export function formatSrtTimestamp(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 1000);

  // Handle ms rounding to 1000
  const totalSecs = secs + (ms >= 1000 ? 1 : 0);
  const adjustedMs = ms >= 1000 ? 0 : ms;

  const h = String(hrs).padStart(2, '0');
  const m = String(mins).padStart(2, '0');
  const s = String(totalSecs % 60).padStart(2, '0');
  const milli = String(adjustedMs).padStart(3, '0');

  return `${h}:${m}:${s},${milli}`;
}
