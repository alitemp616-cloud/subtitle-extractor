import {
  DependencyCheckResult,
  VideoInfo,
  SubtitleEntry,
  HistoryEntry,
  AppSettings,
  DEFAULT_SETTINGS,
} from '../types';

type ProgressListener = (data: any) => void;

const progressChannels: Map<string, Set<ProgressListener>> = new Map();

function emitProgress(channel: string, data: any) {
  const listeners = progressChannels.get(channel);
  if (listeners) {
    listeners.forEach((fn) => fn(data));
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// localStorage-backed settings
function getSettingsLocal(key: string): any {
  try {
    const raw = localStorage.getItem(`se-preview-${key}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setSettingsLocal(key: string, value: any): boolean {
  try {
    localStorage.setItem(`se-preview-${key}`, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// localStorage-backed history
function getHistoryLocal(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem('se-preview-history');
    return raw ? JSON.parse(raw) : getDefaultHistory();
  } catch {
    return getDefaultHistory();
  }
}

function saveHistoryLocal(entries: HistoryEntry[]) {
  try {
    localStorage.setItem('se-preview-history', JSON.stringify(entries));
  } catch {
    // ignore
  }
}

function getDefaultHistory(): HistoryEntry[] {
  return [
    {
      id: 'job_sample1',
      title: 'Japanese Cooking Tutorial — Ramen from Scratch',
      url: 'https://www.youtube.com/watch?v=demo1',
      date: new Date(Date.now() - 86400000 * 2).toISOString(),
      outputPath: '~/Downloads/ramen_tutorial.srt',
      subtitleCount: 142,
    },
    {
      id: 'job_sample2',
      title: 'Korean Drama — Episode 12 (Hardcoded Subs)',
      url: 'https://www.youtube.com/watch?v=demo2',
      date: new Date(Date.now() - 86400000 * 5).toISOString(),
      outputPath: '~/Downloads/kdrama_ep12.srt',
      subtitleCount: 876,
    },
  ];
}

// Sample video data
const SAMPLE_VIDEO: VideoInfo = {
  title: 'Learn Spanish — Common Phrases for Travel (Hardcoded Subtitles)',
  duration: 312,
  thumbnail: '',
  uploader: 'Language Plus',
  url: '',
};

const SAMPLE_SUBTITLES: SubtitleEntry[] = [
  { id: 's1', index: 1, start: 1.0, end: 3.5, text: 'Hello and welcome to this lesson.', confidence: 94 },
  { id: 's2', index: 2, start: 3.5, end: 6.0, text: 'Today we will learn common Spanish phrases.', confidence: 91 },
  { id: 's3', index: 3, start: 6.5, end: 9.0, text: 'Where is the bathroom?', confidence: 88 },
  { id: 's4', index: 4, start: 9.0, end: 11.5, text: 'Donde esta el bano?', confidence: 72 },
  { id: 's5', index: 5, start: 12.0, end: 15.0, text: 'How much does this cost?', confidence: 85 },
  { id: 's6', index: 6, start: 15.0, end: 18.0, text: 'Cuanto cuesta esto?', confidence: 58 },
  { id: 's7', index: 7, start: 18.5, end: 21.0, text: 'Can you help me, please?', confidence: 90 },
  { id: 's8', index: 8, start: 21.0, end: 24.0, text: 'Puede ayudarme, por favor?', confidence: 65 },
  { id: 's9', index: 9, start: 24.5, end: 27.0, text: 'I would like a coffee.', confidence: 92 },
  { id: 's10', index: 10, start: 27.0, end: 30.0, text: 'Quisiera un cafe.', confidence: 79 },
  { id: 's11', index: 11, start: 30.5, end: 33.0, text: 'Thank you very much!', confidence: 96 },
  { id: 's12', index: 12, start: 33.0, end: 36.0, text: 'Muchas gracias!', confidence: 83 },
  { id: 's13', index: 13, start: 36.5, end: 39.0, text: 'See you tomorrow.', confidence: 89 },
  { id: 's14', index: 14, start: 39.0, end: 42.0, text: 'Hasta manana.', confidence: 74 },
  { id: 's15', index: 15, start: 42.5, end: 45.0, text: 'Practice these phrases every day.', confidence: 87 },
];

const MOCK_API = {
  checkDependencies: async (): Promise<DependencyCheckResult> => {
    await delay(300);
    return {
      isMac: false,
      allInstalled: true,
      dependencies: [
        { name: 'yt-dlp', command: 'yt-dlp', installed: true, version: '2024.12.03', path: '/usr/local/bin/yt-dlp', installInstructions: 'brew install yt-dlp' },
        { name: 'ffmpeg', command: 'ffmpeg', installed: true, version: 'ffmpeg 6.1.1', path: '/usr/local/bin/ffmpeg', installInstructions: 'brew install ffmpeg' },
        { name: 'ffprobe', command: 'ffprobe', installed: true, version: 'ffprobe 6.1.1', path: '/usr/local/bin/ffprobe', installInstructions: 'brew install ffmpeg' },
        { name: 'tesseract', command: 'tesseract', installed: true, version: 'tesseract 5.3.4', path: '/usr/local/bin/tesseract', installInstructions: 'brew install tesseract' },
      ],
    };
  },

  getVideoInfo: async (url: string): Promise<{ success: boolean; info?: VideoInfo; error?: string }> => {
    await delay(800);
    if (!url || (!url.includes('youtube') && !url.includes('youtu.be'))) {
      return { success: false, error: 'Invalid YouTube URL. Please enter a valid URL like https://www.youtube.com/watch?v=...' };
    }
    return { success: true, info: { ...SAMPLE_VIDEO, url } };
  },

  downloadVideo: async (_url: string, _format: string): Promise<{ success: boolean; videoPath?: string; error?: string }> => {
    for (let i = 0; i <= 100; i += 5) {
      await delay(120);
      emitProgress('download-progress', { percent: i });
      emitProgress('download-status', { message: i < 100 ? `Downloading video... ${i}%` : 'Download complete' });
    }
    return { success: true, videoPath: '/tmp/preview/source_video.mp4' };
  },

  cancelDownload: async (): Promise<{ success: boolean }> => {
    return { success: true };
  },

  getPreviewFrame: async (_videoPath: string): Promise<{ success: boolean; dataUrl?: string; error?: string }> => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b5876"/><stop offset="1" stop-color="#4e4376"/></linearGradient></defs><rect width="1280" height="720" fill="url(#g)"/><text x="640" y="620" font-size="44" fill="#fff" text-anchor="middle" font-family="Helvetica">Sample subtitle line goes here</text></svg>';
    return { success: true, dataUrl: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` };
  },

  extractFrames: async (_videoPath: string, fps: number, _region: any, _whiteText: boolean): Promise<{ success: boolean; framesDir?: string; frames?: any[]; videoWidth?: number; videoHeight?: number; error?: string }> => {
    const totalFrames = Math.floor(312 * fps);
    for (let i = 0; i <= 100; i += 10) {
      await delay(100);
      emitProgress('extract-progress', { percent: i, message: i < 100 ? `Extracting frames... ${i}%` : `Extracted ${totalFrames} frames` });
    }
    return { success: true, framesDir: '/tmp/preview/frames', frames: [], videoWidth: 1280, videoHeight: 720 };
  },

  runOcr: async (_framesDir: string, _region: any, _language: string, _fps: number): Promise<{ success: boolean; subtitles?: SubtitleEntry[]; error?: string }> => {
    const totalFrames = 624;
    for (let i = 0; i <= 100; i += 8) {
      await delay(130);
      emitProgress('ocr-progress', {
        percent: i,
        message: i < 100 ? `OCR processing frame ${Math.floor((i / 100) * totalFrames)} of ${totalFrames}` : 'OCR complete. Building subtitle entries...',
      });
    }
    return { success: true, subtitles: SAMPLE_SUBTITLES };
  },

  generateSrt: async (subtitles: SubtitleEntry[], _outputPath: string): Promise<{ success: boolean; error?: string }> => {
    const srt = subtitles
      .map((sub, i) => {
        const start = formatSrtTimestamp(sub.start);
        const end = formatSrtTimestamp(sub.end);
        return `${i + 1}\n${start} --> ${end}\n${sub.text}`;
      })
      .join('\n\n');
    downloadBlob(srt + '\n', 'subtitles.srt', 'text/plain');
    return { success: true };
  },

  generateTxt: async (subtitles: SubtitleEntry[], _outputPath: string): Promise<{ success: boolean; error?: string }> => {
    const txt = subtitles.map((s) => s.text).join('\n');
    downloadBlob(txt + '\n', 'subtitles.txt', 'text/plain');
    return { success: true };
  },

  saveFileDialog: async (defaultName: string, _filters: any): Promise<{ success: boolean; path?: string; error?: string }> => {
    return { success: true, path: `~/Downloads/${defaultName}` };
  },

  openPath: async (_path: string): Promise<{ success: boolean; error?: string }> => {
    return { success: true };
  },

  getHistory: async (): Promise<HistoryEntry[]> => {
    await delay(200);
    return getHistoryLocal();
  },

  saveHistoryEntry: async (entry: HistoryEntry): Promise<{ success: boolean }> => {
    const history = getHistoryLocal();
    const filtered = history.filter((h) => h.id !== entry.id);
    filtered.unshift(entry);
    saveHistoryLocal(filtered.slice(0, 100));
    return { success: true };
  },

  deleteHistoryEntry: async (id: string): Promise<{ success: boolean }> => {
    const history = getHistoryLocal();
    saveHistoryLocal(history.filter((h) => h.id !== id));
    return { success: true };
  },

  updateHistoryEntry: async (_id: string, _updates: any): Promise<{ success: boolean }> => {
    return { success: true };
  },

  getSettings: async (key: string): Promise<any> => {
    return getSettingsLocal(key);
  },

  setSettings: async (key: string, value: any): Promise<boolean> => {
    return setSettingsLocal(key, value);
  },

  openExternal: async (url: string): Promise<void> => {
    window.open(url, '_blank');
  },

  onProgress: (channel: string, callback: ProgressListener): (() => void) => {
    if (!progressChannels.has(channel)) {
      progressChannels.set(channel, new Set());
    }
    progressChannels.get(channel)!.add(callback);
    return () => {
      progressChannels.get(channel)?.delete(callback);
    };
  },
};

function formatSrtTimestamp(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function downloadBlob(content: string, filename: string, type: string) {
  const blob = new Blob([content], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function injectMockApi() {
  (window as any).api = MOCK_API;
  if (!getSettingsLocal('app-settings')) {
    setSettingsLocal('app-settings', DEFAULT_SETTINGS);
  }
}
