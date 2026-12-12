import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Custom UI static build (ADR-0010): relative asset paths, output served by manifest resource `main`.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'build', emptyOutDir: true },
});
