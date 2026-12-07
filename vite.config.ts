import { defineConfig } from 'vite';

// base './' so the build works under any GitHub Pages sub-path
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    // source maps only for the coverage build, so coverage points at src/ files
    sourcemap: !!process.env.COVERAGE,
    rollupOptions: { input: { main: 'index.html', cam: 'cam.html', out: 'out.html', ctl: 'ctl.html' } },
  },
});
