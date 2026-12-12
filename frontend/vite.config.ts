import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import UnoCSS from 'unocss/vite';
import unoConfig from './uno.config';

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [vue(), UnoCSS({ ...unoConfig, configFile: false })],
  server: {
    port: 9023,
    proxy: {
      '/api': {
        target: 'http://localhost:8093',
        changeOrigin: true,
      },
    },
  },
});
