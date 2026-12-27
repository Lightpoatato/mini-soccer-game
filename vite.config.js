import { defineConfig } from 'vite';

// GitHub Pages serves the site from /<repo>/, so every URL in the build must be
// relative. This plugin also writes an empty .nojekyll file so Pages does not
// run Jekyll over the dist output.
const noJekyll = {
  name: 'github-pages-nojekyll',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '.nojekyll', source: '' });
  },
};

export default defineConfig({
  base: './',
  plugins: [noJekyll],
  server: { host: '0.0.0.0', port: 3000 },
  preview: { host: '0.0.0.0', port: 3000 },
  build: { target: 'es2020', chunkSizeWarningLimit: 1800 },
});
