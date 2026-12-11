import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import { join } from 'path';
import { checkDependencies } from './services/dependencyChecker';
import {
  handleDownloadVideo,
  handleGetVideoInfo,
  handleCancelDownload,
} from './services/ytDlp';
import { handleExtractFrames, handleGetPreviewFrame } from './services/ffmpeg';
import { handleRunOcr } from './services/ocr';
import { handleGenerateSrt, handleGenerateTxt } from './services/srt';
import {
  handleGetHistory,
  handleSaveHistoryEntry,
  handleDeleteHistoryEntry,
  handleUpdateHistoryEntry,
} from './services/history';
import { handleSaveFileDialog, handleOpenPath } from './services/fileDialog';
import Store from 'electron-store';

// GUI-launched apps don't inherit the shell PATH, so Homebrew tools aren't found.
process.env.PATH = ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].filter(Boolean).join(':');

const store = new Store();

// Browser whose YouTube sign-in yt-dlp borrows (YouTube's bot check blocks anonymous requests). Defaults to Chrome.
const youtubeBrowser = () => ((store.get('app-settings') as { youtubeBrowser?: string } | undefined)?.youtubeBrowser ?? 'chrome');

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#1e1e1e',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5174');
  } else {
    mainWindow.loadFile(join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // Dev runs the stock Electron binary, so it shows Electron's icon; the packaged app gets build/icon.png embedded.
  if (process.env.NODE_ENV === 'development' && process.platform === 'darwin') {
    app.dock?.setIcon(join(__dirname, '../build/icon.png'));
  }
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

function registerIpcHandlers() {
  ipcMain.handle('check-dependencies', async () => {
    return await checkDependencies();
  });

  ipcMain.handle('get-video-info', async (_e, url: string) => {
    return await handleGetVideoInfo(url, sendProgress, youtubeBrowser());
  });

  ipcMain.handle('download-video', async (_e, url: string, format: string) => {
    return await handleDownloadVideo(url, format, sendProgress, youtubeBrowser());
  });

  ipcMain.handle('cancel-download', async () => {
    return await handleCancelDownload();
  });

  ipcMain.handle('get-preview-frame', async (_e, videoPath: string) => {
    return await handleGetPreviewFrame(videoPath);
  });

  ipcMain.handle('extract-frames', async (_e, videoPath: string, fps: number, region: OcrRegion | null, whiteText: boolean) => {
    return await handleExtractFrames(videoPath, fps, region, !!whiteText, sendProgress);
  });

  ipcMain.handle('run-ocr', async (_e, framesDir: string, region: OcrRegion, language: string, fps: number) => {
    return await handleRunOcr(framesDir, region, language, fps, sendProgress);
  });

  ipcMain.handle('generate-srt', async (_e, subtitles: SubtitleEntry[], outputPath: string) => {
    return await handleGenerateSrt(subtitles, outputPath);
  });

  ipcMain.handle('generate-txt', async (_e, subtitles: SubtitleEntry[], outputPath: string) => {
    return await handleGenerateTxt(subtitles, outputPath);
  });

  ipcMain.handle('save-file-dialog', async (_e, defaultName: string, filters: { name: string; extensions: string[] }[]) => {
    return await handleSaveFileDialog(defaultName, filters);
  });

  ipcMain.handle('open-path', async (_e, path: string) => {
    return await handleOpenPath(path);
  });

  ipcMain.handle('get-history', async () => {
    return handleGetHistory();
  });

  ipcMain.handle('save-history-entry', async (_e, entry: HistoryEntry) => {
    return handleSaveHistoryEntry(entry);
  });

  ipcMain.handle('delete-history-entry', async (_e, id: string) => {
    return handleDeleteHistoryEntry(id);
  });

  ipcMain.handle('update-history-entry', async (_e, id: string, updates: Partial<HistoryEntry>) => {
    return handleUpdateHistoryEntry(id, updates);
  });

  ipcMain.handle('get-settings', async (_e, key: string) => {
    return store.get(key);
  });

  ipcMain.handle('set-settings', async (_e, key: string, value: unknown) => {
    store.set(key, value);
    return true;
  });

  ipcMain.handle('open-external', async (_e, url: string) => {
    await shell.openExternal(url);
  });
}

function sendProgress(channel: string, data: unknown) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

// Type re-exports for IPC
export interface OcrRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SubtitleEntry {
  id: string;
  index: number;
  start: number;
  end: number;
  text: string;
  confidence: number;
}

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  date: string;
  outputPath: string;
  subtitleCount: number;
}
