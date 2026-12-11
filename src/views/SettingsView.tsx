import React, { useState } from 'react';
import { AppSettings, DependencyCheckResult, OcrRegion, OCR_LANGUAGES } from '../types';

export default function SettingsView({
  settings,
  onSave,
  deps,
  onRefreshDeps,
}: {
  settings: AppSettings;
  onSave: (s: AppSettings) => void;
  deps: DependencyCheckResult | null;
  onRefreshDeps: () => void;
}) {
  const [local, setLocal] = useState<AppSettings>(settings);
  const [saved, setSaved] = useState(false);

  function update<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
    const updated = { ...local, [key]: value };
    setLocal(updated);
    onSave(updated);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  function updateRegion(field: keyof OcrRegion, value: number) {
    const updated = { ...local, ocrRegion: { ...local.ocrRegion, [field]: value } };
    setLocal(updated);
    onSave(updated);
  }

  return (
    <div className="fade-in">
      <h1 className="page-title">Settings</h1>
      <p className="page-subtitle">OCR and export preferences</p>

      {saved && (
        <div className="success-message" style={{ marginBottom: 16 }}>
          Settings saved
        </div>
      )}

      {/* OCR Settings */}
      <div className="card">
        <div className="settings-group">
          <div className="settings-group-title">OCR processing</div>

          <div className="setting-row">
            <div>
              <div className="setting-label">Sampling frequency</div>
              <div className="setting-description">Frames per second to extract for OCR analysis. Higher gives more accurate timestamps but runs slower.</div>
            </div>
            <div className="setting-control">
              <div className="flex-row">
                <input
                  type="range"
                  className="slider"
                  min={1}
                  max={10}
                  step={1}
                  value={local.ocrFps}
                  onChange={(e) => update('ocrFps', parseInt(e.target.value, 10))}
                />
                <span className="text-sm font-mono" style={{ minWidth: 50 }}>{local.ocrFps} fps</span>
              </div>
            </div>
          </div>

          <div className="setting-row">
            <div>
              <div className="setting-label">OCR language</div>
              <div className="setting-description">Language model for Tesseract text recognition</div>
            </div>
            <div className="setting-control">
              <select
                className="input"
                style={{ width: 200 }}
                value={local.ocrLanguage}
                onChange={(e) => update('ocrLanguage', e.target.value)}
              >
                {OCR_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>{lang.label}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="settings-group">
          <div className="settings-group-title">YouTube sign-in</div>

          <div className="setting-row">
            <div>
              <div className="setting-label">Browser</div>
              <div className="setting-description">YouTube blocks anonymous downloads with a "confirm you're not a bot" check. The app borrows the sign-in from this browser, on your Mac only. Chrome may ask for your Mac password the first time.</div>
            </div>
            <div className="setting-control">
              <select
                className="input"
                style={{ width: 140 }}
                value={local.youtubeBrowser}
                onChange={(e) => update('youtubeBrowser', e.target.value)}
              >
                <option value="chrome">Chrome</option>
                <option value="safari">Safari</option>
                <option value="firefox">Firefox</option>
                <option value="brave">Brave</option>
                <option value="edge">Edge</option>
                <option value="">None</option>
              </select>
            </div>
          </div>
        </div>

        <div className="settings-group">
          <div className="settings-group-title">Subtitle detection region</div>

          <div className="setting-row">
            <div>
              <div className="setting-label">Detection mode</div>
              <div className="setting-description">Auto detects text in the bottom 30% of the frame. Manual lets you specify a custom region.</div>
            </div>
            <div className="setting-control">
              <select
                className="input"
                style={{ width: 140 }}
                value={local.regionMode}
                onChange={(e) => update('regionMode', e.target.value as 'auto' | 'manual')}
              >
                <option value="auto">Automatic</option>
                <option value="manual">Manual</option>
              </select>
            </div>
          </div>

          {local.regionMode === 'manual' && (
            <div className="fade-in" style={{ paddingTop: 12 }}>
              <div className="setting-description mb-16">
                Values are fractions of video dimensions (0.0 to 1.0). Default: bottom 30%.
              </div>
              <div className="region-selector">
                <div className="region-field">
                  <label>X</label>
                  <input
                    type="number"
                    className="input"
                    min={0}
                    max={1}
                    step={0.05}
                    value={local.ocrRegion.x}
                    onChange={(e) => updateRegion('x', parseFloat(e.target.value) || 0)}
                  />
                </div>
                <div className="region-field">
                  <label>Y</label>
                  <input
                    type="number"
                    className="input"
                    min={0}
                    max={1}
                    step={0.05}
                    value={local.ocrRegion.y}
                    onChange={(e) => updateRegion('y', parseFloat(e.target.value) || 0)}
                  />
                </div>
                <div className="region-field">
                  <label>W</label>
                  <input
                    type="number"
                    className="input"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={local.ocrRegion.width}
                    onChange={(e) => updateRegion('width', parseFloat(e.target.value) || 1)}
                  />
                </div>
                <div className="region-field">
                  <label>H</label>
                  <input
                    type="number"
                    className="input"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={local.ocrRegion.height}
                    onChange={(e) => updateRegion('height', parseFloat(e.target.value) || 0.3)}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Export and cleanup */}
      <div className="card">
        <div className="settings-group">
          <div className="settings-group-title">Export and cleanup</div>

          <div className="setting-row">
            <div>
              <div className="setting-label">Default export location</div>
              <div className="setting-description">Choose where exported subtitle files are saved by default</div>
            </div>
            <div className="setting-control">
              <input
                className="input"
                style={{ width: 300 }}
                placeholder="Same as last save location"
                value={local.defaultExportDir}
                onChange={(e) => update('defaultExportDir', e.target.value)}
              />
            </div>
          </div>

          <div className="setting-row">
            <div>
              <div className="setting-label">Clean up temporary files</div>
              <div className="setting-description">Delete downloaded videos and extracted frames after processing</div>
            </div>
            <div className="setting-control">
              <div
                className={`toggle ${local.autoCleanup ? 'on' : ''}`}
                onClick={() => update('autoCleanup', !local.autoCleanup)}
              >
                <div className="toggle-handle" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Dependencies */}
      <div className="card">
        <div className="settings-group" style={{ marginBottom: 0 }}>
          <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
            <div className="settings-group-title" style={{ margin: 0 }}>Dependency status</div>
            <button className="btn btn-secondary btn-sm" onClick={onRefreshDeps}>
              Recheck
            </button>
          </div>

          {deps && (
            <>
              {deps.isMac ? (
                <div className="badge badge-info mb-16">macOS detected</div>
              ) : (
                <div className="badge badge-warning mb-16">
                  This app is designed for macOS. Some features may not work on other platforms.
                </div>
              )}

              <table className="dep-table">
                <thead>
                  <tr>
                    <th>Tool</th>
                    <th>Status</th>
                    <th>Version</th>
                    <th>Install command</th>
                  </tr>
                </thead>
                <tbody>
                  {deps.dependencies.map((dep) => (
                    <tr key={dep.name}>
                      <td className="dep-name">{dep.name}</td>
                      <td>
                        {dep.installed ? (
                          <span className="badge badge-success">Installed</span>
                        ) : (
                          <span className="badge badge-error">Missing</span>
                        )}
                      </td>
                      <td className="dep-version">{dep.version || '—'}</td>
                      <td>
                        {!dep.installed && (
                          <code
                            className="install-cmd"
                            onClick={() => navigator.clipboard.writeText(dep.installInstructions)}
                            title="Click to copy"
                          >
                            {dep.installInstructions}
                          </code>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {!deps.allInstalled && (
                <div className="mt-16">
                  <div className="setting-description mb-16">
                    Install missing dependencies using Homebrew. If you don't have Homebrew, install it from{' '}
                    <a
                      href="#"
                      onClick={(e) => { e.preventDefault(); window.api.openExternal('https://brew.sh'); }}
                      style={{ color: 'var(--accent)' }}
                    >
                      brew.sh
                    </a>
                    , then run these commands in Terminal:
                  </div>
                  <div className="card" style={{ background: 'var(--bg-primary)', fontFamily: 'var(--font-mono)', fontSize: 12, lineHeight: 1.8 }}>
                    {deps.dependencies
                      .filter((d) => !d.installed)
                      .map((d) => (
                        <div key={d.name}>
                          <span className="text-tertiary">$ </span>
                          {d.installInstructions}
                        </div>
                      ))}
                    {deps.dependencies.some((d) => d.name === 'tesseract' && !d.installed) && (
                      <div className="mt-8 text-tertiary text-xs">
                        For additional languages: brew install tesseract-lang
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
