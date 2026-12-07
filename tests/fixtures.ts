// Every spec imports `test` from here so coverage is collected from the main page when COVERAGE=1.
import { test as base, expect } from '@playwright/test';
import MCR from 'monocart-coverage-reports';
import { coverageOn, coverageOptions } from './support/coverage';

export const test = base.extend<{ coverage: void }>({
  coverage: [async ({ page }, use) => {
    if (coverageOn) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await use();
    if (!coverageOn) return;
    const list = await page.coverage.stopJSCoverage();
    if (list.length) await MCR(coverageOptions).add(list);
  }, { auto: true }],
});

export { expect };
export type { Page } from '@playwright/test';
