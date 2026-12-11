import { contextBridge, ipcRenderer } from 'electron';

const api = {
  checkDependencies: () => ipcRenderer.invoke('check-dependencies'),

  getVideoInfo: (url: string) => ipcRenderer.invoke('get-video-info', url),
  downloadVideo: (url: string, format: string) => ipcRenderer.invoke('download-video', url, format),
  cancelDownload: () => ipcRenderer.invoke('cancel-download'),

  getPreviewFrame: (videoPath: string) => ipcRenderer.invoke('get-preview-frame', videoPath),

  extractFrames: (videoPath: string, fps: number, region: any, whiteText: boolean) =>
    ipcRenderer.invoke('extract-frames', videoPath, fps, region, whiteText),

  runOcr: (framesDir: string, region: any, language: string, fps: number) =>
    ipcRenderer.invoke('run-ocr', framesDir, region, language, fps),

  generateSrt: (subtitles: any[], outputPath: string) =>
    ipcRenderer.invoke('generate-srt', subtitles, outputPath),
  generateTxt: (subtitles: any[], outputPath: string) =>
    ipcRenderer.invoke('generate-txt', subtitles, outputPath),

  saveFileDialog: (defaultName: string, filters: { name: string; extensions: string[] }[]) =>
    ipcRenderer.invoke('save-file-dialog', defaultName, filters),
  openPath: (path: string) => ipcRenderer.invoke('open-path', path),

  getHistory: () => ipcRenderer.invoke('get-history'),
  saveHistoryEntry: (entry: any) => ipcRenderer.invoke('save-history-entry', entry),
  deleteHistoryEntry: (id: string) => ipcRenderer.invoke('delete-history-entry', id),
  updateHistoryEntry: (id: string, updates: any) => ipcRenderer.invoke('update-history-entry', id, updates),

  getSettings: (key: string) => ipcRenderer.invoke('get-settings', key),
  setSettings: (key: string, value: any) => ipcRenderer.invoke('set-settings', key, value),

  openExternal: (url: string) => ipcRenderer.invoke('open-external', url),

  onProgress: (channel: string, callback: (data: any) => void) => {
    const handler = (_e: any, data: any) => callback(data);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
};

contextBridge.exposeInMainWorld('api', api);

export type SubtitleExtractorAPI = typeof api;
