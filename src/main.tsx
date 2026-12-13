import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles.css';

// Detect if running in Electron (has the preload bridge) or in a browser preview.
// In the browser, inject the mock API with sample data so the UI is fully interactive.
const isElectron = typeof window !== 'undefined' && !!(window as any).api;

async function bootstrap() {
  if (!isElectron) {
    const { injectMockApi } = await import('./preview/mockApi');
    injectMockApi();
    await import('./preview/preview.css');
  }

  const root = ReactDOM.createRoot(document.getElementById('root')!);

  if (!isElectron) {
    const { PreviewBanner } = await import('./preview/PreviewBanner');
    root.render(
      <React.StrictMode>
        <PreviewBanner />
        <App />
      </React.StrictMode>
    );
  } else {
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  }
}

bootstrap();
