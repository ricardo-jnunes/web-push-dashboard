import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Em dev, o Vite repassa /api para o servidor Node (server/index.js).
    proxy: { '/api': 'http://localhost:3000' },
  },
});
