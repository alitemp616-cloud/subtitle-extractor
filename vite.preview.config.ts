import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  plugins: [react()],
  base: './',
  root: '.',
  build: {
    outDir: 'dist-preview',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        preview: resolve(__dirname, 'preview.html'),
      },
    },
  },
  server: {
    port: 5175,
    host: '0.0.0.0',
    strictPort: false,
  },
  preview: {
    port: 5175,
    host: '0.0.0.0',
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
});
