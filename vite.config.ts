import { defineConfig } from 'vite';

// GitHub Pages serves this project from https://curts0.github.io/deep-time/
// so asset URLs need the repository subpath. The build output goes to docs/,
// which Pages can serve directly from the main branch (Settings > Pages >
// Deploy from a branch > main > /docs). No GitHub Actions workflow needed.
export default defineConfig({
  base: '/deep-time/',
  build: {
    outDir: 'docs',
    emptyOutDir: true,
  },
});
