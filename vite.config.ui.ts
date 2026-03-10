import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [react(), viteSingleFile()],
  root: resolve(__dirname, 'src/ui'),
  build: {
    outDir: resolve(__dirname, 'dist/ui'),
    emptyOutDir: true,
    target: 'es2020',
  },
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
    },
  },
  define: {
    // Injected into src/shared/constants.ts — override with VITE_API_URL env var
    __API_BASE_URL__: JSON.stringify(process.env.VITE_API_URL || 'http://localhost:3001'),
  },
});
