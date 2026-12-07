// Code coverage from Chromium's V8 counters, mapped back to src/ through the build's source maps.
// Only runs with COVERAGE=1 (npm run test:coverage); a plain `npm test` pays nothing for it.
import type { CoverageReportOptions } from 'monocart-coverage-reports';

export const coverageOn = !!process.env.COVERAGE;

export const coverageOptions: CoverageReportOptions = {
  name: 'WebMix Studio Lite — coverage',
  outputDir: './coverage',
  reports: ['v8', 'console-summary', ['lcovonly', { file: 'lcov.info' }], ['json-summary', { file: 'coverage-summary.json' }]],
  // our bundles only: not PeerJS loaded from elsewhere, not the worklets
  entryFilter: (entry) => entry.url.includes('/assets/') && entry.url.endsWith('.js'),
  sourceFilter: (path) => path.startsWith('src/'),
  sourcePath: (path) => path.replace(/^(\.\.\/)+/, ''),
};
