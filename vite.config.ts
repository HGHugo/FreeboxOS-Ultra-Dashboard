import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { publicLogoToken } from './src/utils/logoDev';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  define: {
    'import.meta.env.VITE_LOGO_DEV_TOKEN': JSON.stringify(
      publicLogoToken(loadEnv(mode, process.cwd(), 'VITE_LOGO_DEV_TOKEN').VITE_LOGO_DEV_TOKEN)
    ),
  },
  server: {
    port: parseInt(process.env.VITE_PORT || '3000', 10),
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: `http://localhost:${process.env.PORT || '3001'}`,
        changeOrigin: true
      },
      '/ws': {
        target: `ws://localhost:${process.env.PORT || '3001'}`,
        ws: true,
        changeOrigin: true
      }
    }
  },
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    }
  }
}));