import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const appVersion = pkg.version || '1.0.0';
// GitHub Actions gives every workflow run a number. Use it as the build number
// so the loading screen shows the exact deploy; locally use package.json "build".
const appBuild = String(process.env.GITHUB_RUN_NUMBER || process.env.BUILD_NUMBER || pkg.build || '1');

// GitHub Pages serves the site from /<repo>/, so every URL in the build must be
// relative. This plugin also writes an empty .nojekyll file so Pages does not
// run Jekyll over the dist output. appInfo writes the version and build number
// into the loading screen.
const noJekyll = {
  name: 'github-pages-nojekyll',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '.nojekyll', source: '' });
  },
};
const appInfo = {
  name: 'flare-app-info',
  transformIndexHtml(html) {
    return html
      .replaceAll('%APP_VERSION%', appVersion)
      .replaceAll('%APP_BUILD%', appBuild);
  },
};

export default defineConfig({
  base: './',
  plugins: [noJekyll, appInfo],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_BUILD__: JSON.stringify(appBuild),
  },
  server: { host: '0.0.0.0', port: 3000 },
  preview: { host: '0.0.0.0', port: 3000 },
  build: { target: 'es2020', chunkSizeWarningLimit: 1800 },
});
