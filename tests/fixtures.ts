// Every spec imports `test` from here so coverage is collected when COVERAGE=1:
// from the main page, and from the phone / guest / output pages opened with `openPage`.
import { test as base, expect, type BrowserContextOptions, type Page } from '@playwright/test';
import MCR from 'monocart-coverage-reports';
import { coverageOn, coverageOptions } from './support/coverage';

async function startCoverage(page: Page): Promise<void> {
  if (coverageOn) await page.coverage.startJSCoverage({ resetOnNavigation: false });
}

async function collectCoverage(page: Page): Promise<void> {
  if (!coverageOn || page.isClosed()) return;
  const list = await page.coverage.stopJSCoverage();
  if (list.length) await MCR(coverageOptions).add(list);
}

export const test = base.extend<{
  coverage: void;
  /** a page in its own browser context (a second device); closed after the test */
  openPage: (options?: BrowserContextOptions) => Promise<Page>;
}>({
  coverage: [async ({ page }, use) => {
    await startCoverage(page);
    await use();
    await collectCoverage(page);
  }, { auto: true }],

  openPage: async ({ browser }, use) => {
    const pages: Page[] = [];
    await use(async (options) => {
      const ctx = await browser.newContext(options);
      const p = await ctx.newPage();
      await startCoverage(p);
      pages.push(p);
      return p;
    });
    for (const p of pages) {
      await collectCoverage(p);
      await p.context().close();
    }
  },
});

export { expect };
export type { Page };
