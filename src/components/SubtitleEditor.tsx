import React from 'react';
import { SubtitleEntry } from '../types';

export default function SubtitleEditor({
  subtitles,
  onChange,
  onExportSrt,
  onExportTxt,
}: {
  subtitles: SubtitleEntry[];
  onChange: (subs: SubtitleEntry[]) => void;
  onExportSrt: () => void;
  onExportTxt: () => void;
}) {
  const lowConfidenceCount = subtitles.filter((s) => s.confidence < 60).length;

  function updateEntry(id: string, updates: Partial<SubtitleEntry>) {
    onChange(subtitles.map((s) => (s.id === id ? { ...s, ...updates } : s)));
  }

  function deleteEntry(id: string) {
    const filtered = subtitles.filter((s) => s.id !== id);
    renumber(filtered);
  }

  function addEntry() {
    const last = subtitles[subtitles.length - 1];
    const newEntry: SubtitleEntry = {
      id: `sub_manual_${Date.now()}`,
      index: subtitles.length + 1,
      start: last ? last.end : 0,
      end: last ? last.end + 2 : 2,
      text: '',
      confidence: 100,
    };
    onChange([...subtitles, newEntry]);
  }

  function mergeEntry(id: string) {
    const idx = subtitles.findIndex((s) => s.id === id);
    if (idx < 0 || idx >= subtitles.length - 1) return;
    const current = subtitles[idx];
    const next = subtitles[idx + 1];
    const merged: SubtitleEntry = {
      ...current,
      end: next.end,
      text: `${current.text} ${next.text}`.trim(),
    };
    const updated = [...subtitles];
    updated.splice(idx, 2, merged);
    renumber(updated);
  }

  function splitEntry(id: string) {
    const idx = subtitles.findIndex((s) => s.id === id);
    if (idx < 0) return;
    const entry = subtitles[idx];
    const midTime = (entry.start + entry.end) / 2;
    const words = entry.text.split(' ');
    const halfLen = Math.ceil(words.length / 2);

    const first: SubtitleEntry = {
      ...entry,
      end: midTime,
      text: words.slice(0, halfLen).join(' '),
    };
    const second: SubtitleEntry = {
      ...entry,
      id: `sub_split_${Date.now()}`,
      start: midTime,
      text: words.slice(halfLen).join(' '),
    };

    const updated = [...subtitles];
    updated.splice(idx, 1, first, second);
    renumber(updated);
  }

  function renumber(list: SubtitleEntry[]) {
    onChange(list.map((s, i) => ({ ...s, index: i + 1 })));
  }

  function formatTimeInput(seconds: number): string {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.round((seconds % 1) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  }

  function parseTimeInput(value: string): number {
    const match = value.match(/(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/);
    if (!match) return 0;
    const h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const s = parseInt(match[3], 10);
    const ms = parseInt(match[4].padEnd(3, '0'), 10);
    return h * 3600 + m * 60 + s + ms / 1000;
  }

  function getConfidenceClass(conf: number): string {
    if (conf < 60) return 'low';
    if (conf < 80) return 'medium';
    return 'high';
  }

  return (
    <div className="subtitle-editor">
      <div className="card">
        <div className="editor-toolbar">
          <div>
            <h2 className="editor-title">Review subtitles</h2>
            <div className="editor-stats">
              <span>{subtitles.length} entries</span>
              {lowConfidenceCount > 0 && (
                <span className="badge badge-warning">
                  {lowConfidenceCount} low confidence
                </span>
              )}
            </div>
          </div>
          <div className="flex-row">
            <button className="btn btn-secondary btn-sm" onClick={addEntry}>
              Add entry
            </button>
          </div>
        </div>

        <div className="subtitle-list">
          {subtitles.map((sub) => (
            <div
              key={sub.id}
              className={`subtitle-row ${sub.confidence < 60 ? 'low-confidence' : ''}`}
            >
              <div className="sub-index">{sub.index}</div>
              <input
                className="sub-time"
                type="text"
                value={formatTimeInput(sub.start)}
                onChange={(e) => updateEntry(sub.id, { start: parseTimeInput(e.target.value) })}
                title="Start time"
              />
              <input
                className="sub-time"
                type="text"
                value={formatTimeInput(sub.end)}
                onChange={(e) => updateEntry(sub.id, { end: parseTimeInput(e.target.value) })}
                title="End time"
              />
              <textarea
                className="sub-text"
                value={sub.text}
                onChange={(e) => updateEntry(sub.id, { text: e.target.value })}
                rows={1}
              />
              <div className={`sub-confidence ${getConfidenceClass(sub.confidence)}`}>
                {sub.confidence > 0 ? `${Math.round(sub.confidence)}%` : '—'}
              </div>
              <div className="sub-actions">
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => mergeEntry(sub.id)}
                  title="Merge with next entry"
                  disabled={sub.index >= subtitles.length}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12" />
                    <polyline points="12 5 19 12 12 19" />
                  </svg>
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => splitEntry(sub.id)}
                  title="Split entry"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <polyline points="5 12 12 5 19 12" />
                    <polyline points="5 19 12 12 19 19" />
                  </svg>
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => deleteEntry(sub.id)}
                  title="Delete entry"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--error)' }}>
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="export-bar">
        <div className="export-bar-info">
          {subtitles.length} subtitles ready to export
        </div>
        <button className="btn btn-secondary" onClick={onExportTxt}>
          Export TXT
        </button>
        <button className="btn btn-primary btn-lg" onClick={onExportSrt}>
          Export SRT
        </button>
      </div>
    </div>
  );
}
