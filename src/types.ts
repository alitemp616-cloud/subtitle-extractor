export interface SubtitleEntry {
  id: string;
  index: number;
  start: number;
  end: number;
  text: string;
  confidence: number;
}

export interface VideoInfo {
  title: string;
  duration: number;
  thumbnail: string;
  uploader: string;
  url: string;
}

export interface OcrRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DependencyStatus {
  name: string;
  command: string;
  installed: boolean;
  version: string | null;
  path: string | null;
  installInstructions: string;
}

export interface DependencyCheckResult {
  isMac: boolean;
  dependencies: DependencyStatus[];
  allInstalled: boolean;
}

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  date: string;
  outputPath: string;
  subtitleCount: number;
}

export type ViewName = 'extract' | 'history' | 'settings';

export interface AppSettings {
  ocrFps: number;
  regionMode: 'auto' | 'manual';
  ocrRegion: OcrRegion;
  ocrLanguage: string;
  youtubeBrowser: string; // browser whose YouTube sign-in yt-dlp borrows; '' = none
  defaultExportDir: string;
  autoCleanup: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  ocrFps: 2,
  regionMode: 'auto',
  ocrRegion: { x: 0, y: 0.7, width: 1, height: 0.3 },
  ocrLanguage: 'eng',
  youtubeBrowser: 'chrome',
  defaultExportDir: '',
  autoCleanup: true,
};

export const OCR_LANGUAGES = [
  { code: 'eng', label: 'English' },
  { code: 'spa', label: 'Spanish' },
  { code: 'fra', label: 'French' },
  { code: 'deu', label: 'German' },
  { code: 'ita', label: 'Italian' },
  { code: 'por', label: 'Portuguese' },
  { code: 'nld', label: 'Dutch' },
  { code: 'rus', label: 'Russian' },
  { code: 'jpn', label: 'Japanese' },
  { code: 'kor', label: 'Korean' },
  { code: 'chi_sim', label: 'Chinese (Simplified)' },
  { code: 'chi_tra', label: 'Chinese (Traditional)' },
  { code: 'ara', label: 'Arabic' },
  { code: 'hin', label: 'Hindi' },
];
