import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(async ({ command }) => {
  const plugins = [react()];
  if (command === 'serve') {
    const { apiDevPlugin } = await import('./server/viteDevPlugin.js');
    plugins.push(apiDevPlugin());
  }

  return {
    plugins,
    server: {
      host: '0.0.0.0',
      port: 5173
    },
    build: {
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('html5-qrcode') || id.includes('qrcode')) {
                return 'scanner-vendor';
              }
              if (id.includes('lucide-react')) {
                return 'icons-vendor';
              }
              if (id.includes('motion') || id.includes('canvas-confetti')) {
                return 'animation-vendor';
              }
              if (id.includes('react') || id.includes('react-dom')) {
                return 'react-vendor';
              }
            }
          }
        }
      }
    }
  };
})
