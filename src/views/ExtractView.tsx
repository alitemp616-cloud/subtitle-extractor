import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  VideoInfo,
  SubtitleEntry,
  AppSettings,
  DependencyCheckResult,
  OcrRegion,
} from '../types';
import SubtitleEditor from '../components/SubtitleEditor';
import RegionPicker from '../components/RegionPicker';

const DEFAULT_REGION: OcrRegion = { x: 0, y: 0.7, width: 1, height: 0.3 };

type ProcessingStage = 'idle' | 'info' | 'downloading' | 'selecting' | 'extracting' | 'ocr' | 'editing' | 'done' | 'error';

interface ProgressState {
  download: { percent: number; message: string };
  extract: { percent: number; message: string };
  ocr: { percent: number; message: string };
}

export default function ExtractView({
  settings,
  deps,
  onRefreshDeps,
}: {
  settings: AppSettings;
  deps: DependencyCheckResult | null;
  onRefreshDeps: () => void;
}) {
  const [url, setUrl] = useState('');
  const [videoInfo, setVideoInfo] = useState<VideoInfo | null>(null);
  const [stage, setStage] = useState<ProcessingStage>('idle');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [subtitles, setSubtitles] = useState<SubtitleEntry[]>([]);
  const [videoPath, setVideoPath] = useState('');
  const [framesDir, setFramesDir] = useState('');
  const [previewFrame, setPreviewFrame] = useState('');
  const [progress, setProgress] = useState<ProgressState>({
    download: { percent: 0, message: '' },
    extract: { percent: 0, message: '' },
    ocr: { percent: 0, message: '' },
  });

  const canceled = useRef(false);
  const unsubRefs: (() => void)[] = [];

  useEffect(() => {
    const unsub1 = window.api.onProgress('download-progress', (data: any) => {
      setProgress((p) => ({ ...p, download: { percent: data.percent, message: data.message || '' } }));
    });
    const unsub2 = window.api.onProgress('download-status', (data: any) => {
      setProgress((p) => ({ ...p, download: { ...p.download, message: data.message } }));
    });
    const unsub3 = window.api.onProgress('extract-progress', (data: any) => {
      setProgress((p) => ({ ...p, extract: { percent: data.percent, message: data.message || '' } }));
    });
    const unsub4 = window.api.onProgress('ocr-progress', (data: any) => {
      setProgress((p) => ({ ...p, ocr: { percent: data.percent, message: data.message || '' } }));
    });

    unsubRefs.push(unsub1, unsub2, unsub3, unsub4);
    return () => unsubRefs.forEach((fn) => fn());
  }, []);

  const reset = useCallback(() => {
    setStage('idle');
    setError('');
    setSuccess('');
    setVideoInfo(null);
    setSubtitles([]);
    setVideoPath('');
    setFramesDir('');
    setPreviewFrame('');
    setProgress({ download: { percent: 0, message: '' }, extract: { percent: 0, message: '' }, ocr: { percent: 0, message: '' } });
  }, []);

  async function handlePaste() {
    try {
      const text = await navigator.clipboard.readText();
      setUrl(text.trim());
    } catch {
      // clipboard not available
    }
  }

  async function handleAnalyze() {
    setError('');
    setSuccess('');
    setVideoInfo(null);
    setStage('info');

    const result = await window.api.getVideoInfo(url);
    if (result.success && result.info) {
      setVideoInfo(result.info);
    } else {
      setError(result.error || 'Failed to get video information.');
      setStage('error');
    }
  }

  async function handleStartExtraction() {
    if (!videoInfo) return;
    setError('');
    setSuccess('');
    setSubtitles([]);
    canceled.current = false;
    setProgress({ download: { percent: 0, message: 'Starting download' }, extract: { percent: 0, message: '' }, ocr: { percent: 0, message: '' } });

    // Step 1: Download
    setStage('downloading');
    const dlResult = await window.api.downloadVideo(url, 'bv*[height<=720][ext=mp4]/bv*[height<=720]/b[height<=720]/b');
    if (canceled.current) return;
    if (!dlResult.success || !dlResult.videoPath) {
      setError(dlResult.error || 'Download failed.');
      setStage('error');
      return;
    }
    setVideoPath(dlResult.videoPath);

    // Step 2: let the user mark the subtitle area on a frame from the middle of the video
    const frame = await window.api.getPreviewFrame(dlResult.videoPath);
    if (canceled.current) return;
    if (frame.success && frame.dataUrl) {
      setPreviewFrame(frame.dataUrl);
      setStage('selecting');
    } else {
      // No picker available; fall back to the saved/default area rather than blocking extraction.
      await runPipeline(dlResult.videoPath, initialRegion);
    }
  }

  const initialRegion: OcrRegion = settings.regionMode === 'manual' ? settings.ocrRegion : DEFAULT_REGION;

  async function runPipeline(path: string, region: OcrRegion, whiteText = true) {
    canceled.current = false;
    setError('');
    setPreviewFrame('');

    // Step 3: Extract frames (cropped to the chosen area)
    setStage('extracting');
    const extractResult = await window.api.extractFrames(path, settings.ocrFps, region, whiteText);
    if (canceled.current) return;
    if (!extractResult.success || !extractResult.framesDir) {
      setError(extractResult.error || 'Frame extraction failed.');
      setStage('error');
      return;
    }
    setFramesDir(extractResult.framesDir);

    // Step 4: OCR
    setStage('ocr');
    const ocrResult = await window.api.runOcr(extractResult.framesDir, region, settings.ocrLanguage, settings.ocrFps);
    if (canceled.current) return;
    if (!ocrResult.success || !ocrResult.subtitles) {
      setError(ocrResult.error || 'OCR processing failed.');
      setStage('error');
      return;
    }

    setSubtitles(ocrResult.subtitles);
    setStage('editing');
  }

  // Stops whichever step is running and goes back to the video, ready to start again.
  async function handleCancel() {
    canceled.current = true;
    await window.api.cancelDownload();
    setError('');
    setStage('idle');
  }

  async function handleExportSrt() {
    if (subtitles.length === 0) return;
    const defaultName = videoInfo ? `${sanitizeFilename(videoInfo.title)}.srt` : 'subtitles.srt';
    const result = await window.api.saveFileDialog(defaultName, [
      { name: 'SubRip Subtitle', extensions: ['srt'] },
    ]);
    if (!result.success || !result.path) return;

    const srtResult = await window.api.generateSrt(subtitles, result.path);
    if (srtResult.success) {
      setSuccess(`Exported SRT to ${result.path}`);
      saveToHistory(result.path);
      setStage('done');
    } else {
      setError(srtResult.error || 'Failed to export SRT.');
    }
  }

  async function handleExportTxt() {
    if (subtitles.length === 0) return;
    const defaultName = videoInfo ? `${sanitizeFilename(videoInfo.title)}.txt` : 'subtitles.txt';
    const result = await window.api.saveFileDialog(defaultName, [
      { name: 'Text File', extensions: ['txt'] },
    ]);
    if (!result.success || !result.path) return;

    const txtResult = await window.api.generateTxt(subtitles, result.path);
    if (txtResult.success) {
      setSuccess(`Exported TXT to ${result.path}`);
    } else {
      setError(txtResult.error || 'Failed to export TXT.');
    }
  }

  async function saveToHistory(outputPath: string) {
    if (!videoInfo) return;
    await window.api.saveHistoryEntry({
      id: `job_${Date.now()}`,
      title: videoInfo.title,
      url: videoInfo.url,
      date: new Date().toISOString(),
      outputPath,
      subtitleCount: subtitles.length,
    });
  }

  const isProcessing = stage === 'downloading' || stage === 'selecting' || stage === 'extracting' || stage === 'ocr';
  const steps = [
    { key: 'downloading', label: 'Download', stage: 'downloading' },
    { key: 'selecting', label: 'Select area', stage: 'selecting' },
    { key: 'extracting', label: 'Extract frames', stage: 'extracting' },
    { key: 'ocr', label: 'OCR', stage: 'ocr' },
    { key: 'editing', label: 'Review and export', stage: 'editing' },
  ];

  function getStepState(stepStage: string): 'active' | 'done' | 'error' | '' {
    if (stage === 'error' && isProcessing) {
      const stageMap: Record<string, string> = { downloading: 'downloading', selecting: 'selecting', extracting: 'extracting', ocr: 'ocr' };
      if (stageMap[stepStage] && stage === stageMap[stepStage]) return 'error';
    }
    const order = ['idle', 'info', 'downloading', 'selecting', 'extracting', 'ocr', 'editing', 'done'];
    const currentIdx = order.indexOf(stage);
    const stepIdx = order.indexOf(stepStage);
    if (currentIdx > stepIdx) return 'done';
    if (currentIdx === stepIdx) return 'active';
    return '';
  }

  return (
    <div className="fade-in">
      <h1 className="page-title">Extract subtitles</h1>
      <p className="page-subtitle">Paste a YouTube link to read its burned-in subtitles into an SRT or TXT file</p>

      {/* Dependency warning */}
      {deps && !deps.allInstalled && (
        <div className="error-message" style={{ marginBottom: 16 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <div>
            Some required tools are not installed. Install them from <strong>Settings &gt; Dependency status</strong>.
          </div>
        </div>
      )}

      {/* URL Input */}
      <div className="card">
        <label className="input-label">YouTube URL</label>
        <div className="url-row">
          <input
            className="input"
            type="text"
            placeholder="https://www.youtube.com/watch?v=..."
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && url && !isProcessing) handleAnalyze(); }}
            disabled={isProcessing}
          />
          <button className="btn btn-secondary" onClick={handlePaste} disabled={isProcessing}>
            Paste
          </button>
          <button
            className="btn btn-primary"
            onClick={handleAnalyze}
            disabled={!url || isProcessing}
          >
            Analyze
          </button>
        </div>

        {/* Video Info */}
        {videoInfo && (
          <div className="video-info fade-in">
            {videoInfo.thumbnail && (
              <div className="video-thumbnail">
                <img src={videoInfo.thumbnail} alt="Thumbnail" />
              </div>
            )}
            <div className="video-details">
              <div className="video-title">{videoInfo.title}</div>
              <div className="video-meta">
                <span className="video-meta-item font-mono">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                  {formatDuration(videoInfo.duration)}
                </span>
                <span className="video-meta-item font-mono">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                  {videoInfo.uploader}
                </span>
              </div>
              <div className="mt-16 flex-row" style={{ flexWrap: 'wrap' }}>
                <button
                  className="btn btn-primary btn-lg"
                  onClick={handleStartExtraction}
                  disabled={isProcessing}
                >
                  {isProcessing ? 'Processing' : 'Start extraction'}
                </button>
                <span className="text-sm text-tertiary" style={{ alignSelf: 'center' }}>
                  {settings.ocrFps} fps · you'll pick the subtitle area on a frame
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Processing Steps */}
      {isProcessing && (
        <div className="card fade-in">
          <div className="steps">
            {steps.map((step) => (
              <div key={step.key} className={`step ${getStepState(step.stage)}`}>
                {step.label}
              </div>
            ))}
          </div>

          {/* Download progress */}
          {stage === 'downloading' && (
            <div className="progress-container">
              <div className="progress-bar">
                <div className="progress-fill" style={{ transform: `scaleX(${progress.download.percent / 100})` }} />
              </div>
              <div className="progress-label">
                <span>{progress.download.message || 'Downloading video'}</span>
                <span>{Math.round(progress.download.percent)}%</span>
              </div>
            </div>
          )}

          {/* Extract progress */}
          {stage === 'extracting' && (
            <div className="progress-container">
              <div className="progress-bar">
                <div className="progress-fill" style={{ transform: `scaleX(${progress.extract.percent / 100})` }} />
              </div>
              <div className="progress-label">
                <span>{progress.extract.message || 'Extracting frames'}</span>
                <span>{Math.round(progress.extract.percent)}%</span>
              </div>
            </div>
          )}

          {/* OCR progress */}
          {stage === 'ocr' && (
            <div className="progress-container">
              <div className="progress-bar">
                <div className="progress-fill" style={{ transform: `scaleX(${progress.ocr.percent / 100})` }} />
              </div>
              <div className="progress-label">
                <span>{progress.ocr.message || 'Running OCR'}</span>
                <span>{Math.round(progress.ocr.percent)}%</span>
              </div>
            </div>
          )}

          {stage !== 'selecting' && (
            <div className="mt-16">
              <button className="btn btn-secondary btn-sm" onClick={handleCancel}>
                Cancel
              </button>
            </div>
          )}
        </div>
      )}

      {/* Subtitle area picker */}
      {stage === 'selecting' && previewFrame && (
        <RegionPicker
          imageUrl={previewFrame}
          initial={initialRegion}
          onConfirm={(region, whiteText) => runPipeline(videoPath, region, whiteText)}
          onCancel={() => { setStage('idle'); setPreviewFrame(''); }}
        />
      )}

      {/* Error */}
      {error && stage === 'error' && (
        <div className="error-message fade-in">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
            <circle cx="12" cy="12" r="10" />
            <line x1="15" y1="9" x2="9" y2="15" />
            <line x1="9" y1="9" x2="15" y2="15" />
          </svg>
          <div>{error}</div>
        </div>
      )}

      {/* Success */}
      {success && stage === 'done' && (
        <div className="success-message fade-in">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <div>{success}</div>
        </div>
      )}

      {/* Subtitle Editor */}
      {stage === 'editing' && subtitles.length > 0 && (
        <div className="fade-in">
          <SubtitleEditor
            subtitles={subtitles}
            onChange={setSubtitles}
            onExportSrt={handleExportSrt}
            onExportTxt={handleExportTxt}
          />
        </div>
      )}

      {/* Reset button when done or error */}
      {(stage === 'done' || stage === 'error') && (
        <div className="mt-16">
          <button className="btn btn-secondary" onClick={reset}>
            New extraction
          </button>
        </div>
      )}
    </div>
  );
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function sanitizeFilename(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_').slice(0, 100);
}
