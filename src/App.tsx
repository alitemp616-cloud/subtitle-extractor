import React, { useState, useEffect } from 'react';
import ExtractView from './views/ExtractView';
import HistoryView from './views/HistoryView';
import SettingsView from './views/SettingsView';
import { ViewName, DependencyCheckResult, DEFAULT_SETTINGS, AppSettings } from './types';

declare global {
  interface Window {
    api: {
      checkDependencies: () => Promise<DependencyCheckResult>;
      getVideoInfo: (url: string) => Promise<{ success: boolean; info?: any; error?: string }>;
      downloadVideo: (url: string, format: string) => Promise<{ success: boolean; videoPath?: string; error?: string }>;
      cancelDownload: () => Promise<{ success: boolean }>;
      getPreviewFrame: (videoPath: string) => Promise<{ success: boolean; dataUrl?: string; error?: string }>;
      extractFrames: (videoPath: string, fps: number, region: any, whiteText: boolean) => Promise<any>;
      runOcr: (framesDir: string, region: any, language: string, fps: number) => Promise<any>;
      generateSrt: (subtitles: any[], outputPath: string) => Promise<{ success: boolean; error?: string }>;
      generateTxt: (subtitles: any[], outputPath: string) => Promise<{ success: boolean; error?: string }>;
      saveFileDialog: (defaultName: string, filters: { name: string; extensions: string[] }[]) => Promise<{ success: boolean; path?: string; error?: string }>;
      openPath: (path: string) => Promise<{ success: boolean; error?: string }>;
      getHistory: () => Promise<any[]>;
      saveHistoryEntry: (entry: any) => Promise<{ success: boolean }>;
      deleteHistoryEntry: (id: string) => Promise<{ success: boolean }>;
      updateHistoryEntry: (id: string, updates: any) => Promise<{ success: boolean }>;
      getSettings: (key: string) => Promise<any>;
      setSettings: (key: string, value: any) => Promise<boolean>;
      openExternal: (url: string) => Promise<void>;
      onProgress: (channel: string, callback: (data: any) => void) => () => void;
    };
  }
}

export default function App() {
  const [view, setView] = useState<ViewName>('extract');
  const [deps, setDeps] = useState<DependencyCheckResult | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    loadDependencies();
    loadSettings();
  }, []);

  async function loadDependencies() {
    const result = await window.api.checkDependencies();
    setDeps(result);
  }

  async function loadSettings() {
    const stored = await window.api.getSettings('app-settings');
    if (stored) {
      setSettings({ ...DEFAULT_SETTINGS, ...stored });
    }
  }

  async function saveSettings(newSettings: AppSettings) {
    setSettings(newSettings);
    await window.api.setSettings('app-settings', newSettings);
  }

  return (
    <div className="app">
      <div className="titlebar-drag" />
      <div className="app-body">
        <nav className="sidebar">
          <div className="sidebar-logo">
            <div className="sidebar-logo-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="4" width="20" height="16" rx="2" />
                <path d="M7 15h3" />
                <path d="M14 15h3" />
                <path d="M7 11h10" />
              </svg>
            </div>
            <span className="sidebar-logo-text">Subtitle Extractor</span>
          </div>

          <button className={`nav-item ${view === 'extract' ? 'active' : ''}`} onClick={() => setView('extract')}>
            <span className="nav-item-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </span>
            <span>Extract</span>
          </button>

          <button className={`nav-item ${view === 'history' ? 'active' : ''}`} onClick={() => setView('history')}>
            <span className="nav-item-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 3v5h5" />
                <path d="M3.05 13A9 9 0 1 0 6 5.3L3 8" />
                <path d="M12 7v5l4 2" />
              </svg>
            </span>
            <span>History</span>
          </button>

          <button className={`nav-item ${view === 'settings' ? 'active' : ''}`} onClick={() => setView('settings')}>
            <span className="nav-item-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </span>
            <span>Settings</span>
          </button>

          <div className="sidebar-footer">
            {deps && !deps.allInstalled && (
              <div style={{ color: 'var(--warning)', marginBottom: 4 }}>
                Some dependencies missing
              </div>
            )}
            v1.0.0
          </div>
        </nav>

        <main className="main-content">
          {view === 'extract' && <ExtractView settings={settings} deps={deps} onRefreshDeps={loadDependencies} />}
          {view === 'history' && <HistoryView />}
          {view === 'settings' && (
            <SettingsView settings={settings} onSave={saveSettings} deps={deps} onRefreshDeps={loadDependencies} />
          )}
        </main>
      </div>
    </div>
  );
}
