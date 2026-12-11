import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const SERVER = `http://localhost:${process.env.SERVER_PORT ?? 3001}`;

export default defineConfig({
  plugins: [react()],
  server: {
    // 同じ Wi-Fi のスマホから http://<PCのIP>:5173 で参加できるように
    host: true,
    proxy: {
      '/api': SERVER,
      '/socket.io': { target: SERVER, ws: true },
    },
    // ../shared の型・定数を読むため
    fs: { allow: ['..'] },
  },
});
