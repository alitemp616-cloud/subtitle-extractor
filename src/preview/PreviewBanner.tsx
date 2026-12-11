import React from 'react';

export function PreviewBanner() {
  return (
    <div className="preview-banner">
      <div className="preview-banner-content">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
        <span>Browser Preview — Processing is simulated with sample data. No actual YouTube download, FFmpeg, or OCR runs.</span>
      </div>
    </div>
  );
}
