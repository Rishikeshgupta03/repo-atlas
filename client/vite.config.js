import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Extra hostnames for the dev server, comma separated, from the environment only.
const extraHosts = (process.env.VITE_ALLOWED_HOSTS || '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3011,
    allowedHosts: extraHosts,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
});
