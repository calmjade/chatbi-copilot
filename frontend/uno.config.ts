import { defineConfig, presetUno } from 'unocss';

export default defineConfig({
  presets: [presetUno()],
  theme: {
    colors: {
      surface: '#0b1120',
      panel: '#111827',
      card: '#162033',
    },
  },
});
