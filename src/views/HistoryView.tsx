import React, { useState, useEffect } from 'react';
import { HistoryEntry } from '../types';

export default function HistoryView() {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadHistory();
  }, []);

  async function loadHistory() {
    const entries = await window.api.getHistory();
    setHistory(entries);
    setLoading(false);
  }

  async function handleDelete(id: string) {
    await window.api.deleteHistoryEntry(id);
    loadHistory();
  }

  async function handleOpenFile(path: string) {
    await window.api.openPath(path);
  }

  async function handleReopenUrl(url: string) {
    await window.api.openExternal(url);
  }

  if (loading) {
    return <div className="text-secondary">Loading history</div>;
  }

  return (
    <div className="fade-in">
      <h1 className="page-title">History</h1>
      <p className="page-subtitle">Past extractions</p>

      {history.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 3v5h5" />
              <path d="M3.05 13A9 9 0 1 0 6 5.3L3 8" />
              <path d="M12 7v5l4 2" />
            </svg>
          </div>
          <p>No extraction jobs yet</p>
          <p className="text-sm text-tertiary mt-8">Extract subtitles from a YouTube video to see it here</p>
        </div>
      ) : (
        <div className="history-list">
          {history.map((entry) => (
            <div key={entry.id} className="history-item">
              <div className="history-info">
                <div className="history-title">{entry.title}</div>
                <div className="history-meta">
                  <span className="font-mono">{formatDate(entry.date)}</span>
                  <span>{entry.subtitleCount} subtitles</span>
                  <span className="text-tertiary" style={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {entry.outputPath}
                  </span>
                </div>
              </div>
              <div className="history-actions">
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleOpenFile(entry.outputPath)}
                  title="Open output file"
                >
                  Open file
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => handleReopenUrl(entry.url)}
                  title="Open YouTube URL"
                >
                  Source
                </button>
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() => handleDelete(entry.id)}
                  title="Delete from history"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) +
    ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
