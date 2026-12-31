import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: ['index.html', 'room.html', 'logins.html'] } },
  server: {
    proxy: {
      '/create': 'http://127.0.0.1:8000',
      '^/logins$': 'http://127.0.0.1:8000',
      '/join': 'http://127.0.0.1:8000',
      '/ws': { target: 'ws://127.0.0.1:8000', ws: true },
    },
  },
});
