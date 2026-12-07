import { expect, test, type Page } from './fixtures';
import { addTile, cards } from './helpers';

test.skip(({ isMobile }) => isMobile, 'desktop-only flow');

/** what the browser does when another app comes to the front: the page is hidden and animation frames stop */
async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    const w = window as unknown as { __raf?: typeof requestAnimationFrame };
    w.__raf ??= window.requestAnimationFrame.bind(window);
    Object.defineProperty(document, 'hidden', { get: () => h, configurable: true });
    Object.defineProperty(document, 'visibilityState', { get: () => (h ? 'hidden' : 'visible'), configurable: true });
    window.requestAnimationFrame = h ? () => 0 : w.__raf;
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

/** a fingerprint of the whole Program picture */
const pgmHash = (page: Page) => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>('#cv-pgm')!;
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  let h = 0;
  for (let i = 0; i < d.length; i += 4093) h = (h * 31 + d[i]) | 0;
  return h;
});

test('Program keeps being drawn while the app is in the background', async ({ page }) => {
  await page.goto('/');
  await addTile(page, 'source', 'cam', 'pgm');
  const live = () => page.evaluate(() => [...document.querySelectorAll<HTMLVideoElement>('.media-pool video')].some((v) => v.videoWidth > 0));
  await expect.poll(live).toBe(true);

  await setHidden(page, true);
  // the fake camera moves every frame: Program must keep changing with no animation frames at all
  const seen = new Set<number>();
  for (let i = 0; i < 10; i++) {
    seen.add(await pgmHash(page));
    await page.waitForTimeout(120);
  }
  expect(seen.size).toBeGreaterThan(5);

  // back in front: the display drives it again and the worker stops
  await setHidden(page, false);
  const before = await pgmHash(page);
  await expect.poll(() => pgmHash(page)).not.toBe(before);
});

test('a camera the system took away comes back when the app returns', async ({ page }) => {
  await page.goto('/');
  await addTile(page, 'source', 'cam', 'pgm');
  await expect(cards(page)).toHaveCount(1);
  const liveTracks = () => page.evaluate(() => [...document.querySelectorAll<HTMLVideoElement>('.media-pool video')]
    .flatMap((v) => (v.srcObject as MediaStream | null)?.getVideoTracks() ?? []).filter((t) => t.readyState === 'live').length);
  await expect.poll(liveTracks).toBe(1);

  await setHidden(page, true);
  // Android ends the capture while the app is behind another one (when it was not allowed to keep it)
  await page.evaluate(() => document.querySelectorAll<HTMLVideoElement>('.media-pool video').forEach((v) => (v.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop())));
  await expect.poll(liveTracks).toBe(0);
  await setHidden(page, false);
  await expect.poll(liveTracks, { timeout: 10000 }).toBe(1);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLVideoElement>('.media-pool video')].some((v) => v.videoWidth > 0))).toBe(true);
});
