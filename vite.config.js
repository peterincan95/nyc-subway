import { defineConfig } from 'vite';

export default defineConfig(async ({ command }) => ({
  base: './',   // relative paths, so a build works from any folder on a static host
  server: { port: 5202, strictPort: true },
  build: { chunkSizeWarningLimit: 1000 },   // three.js is one large chunk
  // The dev editor is a linked local package, loaded only by the dev server, so builds never need it
  plugins:
    command === 'serve'
      ? [
          (await import('carto-dev-editor/vite')).default({
            copy: ['src/strings.js'],
            css: ['src/style.css'],
            config: ['src/config.js'],
            icons: 'src/icons.js',
            effects: 'src/symbol-effects.js',
          }),
        ]
      : [],
}));
