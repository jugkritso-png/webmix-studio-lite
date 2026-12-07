import { expect, test, type Page } from './fixtures';
import { addTile, barsOnAir, cards, pgmPixel } from './helpers';

test.skip(({ isMobile }) => isMobile, 'desktop-only flow');

const insp = (page: Page) => page.locator('#insp');
const ovlBtn = (page: Page, n: number) => page.locator(`#ovl-row [data-i="${n - 1}"]`);

async function advanced(page: Page) {
  const btn = insp(page).locator('[data-act="advanced"]');
  if (await btn.isVisible() && (await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
}

/** start on colour bars, add a graphic and check it changed Program where it should draw */
async function drawsAt(page: Page, cat: string, tile: string, fx: number, fy: number) {
  await page.goto('/');
  await addTile(page, 'source', 'bars', 'pgm');
  await barsOnAir(page);
  const bare = await pgmPixel(page, fx, fy);
  await addTile(page, cat, tile, 'pgm');
  await expect(cards(page).nth(1)).toContainText('ออนแอร์');
  await expect.poll(() => pgmPixel(page, fx, fy)).not.toEqual(bare);
  return bare;
}

test('every text style draws in its own place on Program', async ({ page }) => {
  await drawsAt(page, 'text', 't-title', 0.5, 0.5); // centred title card
  await drawsAt(page, 'text', 't-corner', 0.9, 0.09); // pill in the top-right corner
  await drawsAt(page, 'graphic', 'g-badge', 0.95, 0.09);

  // a long Thai comment wraps per character into a card at the bottom left
  const bare = await drawsAt(page, 'comment', 'c-card', 0.1, 0.85);
  await cards(page).nth(1).click();
  await insp(page).locator('[data-prop="p:title"]').fill('ขอบคุณสำหรับรายการดีๆ แบบนี้นะครับ ติดตามมาตั้งแต่ตอนแรกเลย อยากให้ทำต่อไปเรื่อยๆ');
  await insp(page).locator('[data-prop="p:title"]').press('Tab');
  await expect.poll(() => pgmPixel(page, 0.1, 0.7)).not.toEqual(await pgmPixel(page, 0.1, 0.95));
  // with spaces it wraps by word; without a sub line the card is shorter
  await insp(page).locator('[data-prop="p:sub"]').fill('');
  await insp(page).locator('[data-prop="p:sub"]').press('Tab');
  await expect.poll(() => pgmPixel(page, 0.1, 0.85)).not.toEqual(bare);
});

test('a countdown can sit big in the middle of the screen', async ({ page }) => {
  const bare = await drawsAt(page, 'graphic', 'g-timer', 0.9, 0.09);
  await cards(page).nth(1).click();
  await advanced(page);
  const centre = await pgmPixel(page, 0.5, 0.5);
  await insp(page).locator('[data-prop="p:style"][data-val="title"]').click();
  await expect.poll(() => pgmPixel(page, 0.5, 0.5)).not.toEqual(centre);
  // the corner is clear again
  await expect.poll(() => pgmPixel(page, 0.9, 0.09)).toEqual(bare);
});

test('every overlay effect brings the graphic in and out', async ({ page }) => {
  const bare = await drawsAt(page, 'text', 't-title', 0.5, 0.5);
  await page.waitForTimeout(1000); // let the first fade-in finish
  const shown = await pgmPixel(page, 0.5, 0.5);
  await cards(page).nth(1).click();
  await advanced(page);
  for (const fx of ['zoom', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'wipe', 'fade', 'cut']) {
    await insp(page).locator('select[data-ovl="fx"]').selectOption(fx);
    await ovlBtn(page, 1).click();
    await expect(ovlBtn(page, 1)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => pgmPixel(page, 0.5, 0.5), { message: `${fx} out` }).toEqual(bare);
    await ovlBtn(page, 1).click();
    await expect(ovlBtn(page, 1)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => pgmPixel(page, 0.5, 0.5), { message: `${fx} in` }).toEqual(shown);
  }
});

test('an audio file plays into the mixer and is freed when removed', async ({ page }) => {
  await page.goto('/');
  const b64 = await page.evaluate(async () => {
    const ac = new AudioContext();
    const osc = ac.createOscillator();
    const dest = ac.createMediaStreamDestination();
    osc.connect(dest);
    osc.start();
    const rec = new MediaRecorder(dest.stream, { mimeType: 'audio/webm' });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.start();
    await new Promise((r) => setTimeout(r, 800));
    await new Promise<void>((r) => { rec.onstop = () => r(); rec.stop(); });
    await ac.close();
    const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
    return btoa(s);
  });
  await page.locator('#rail [data-cat="audio"]').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-tile="audiofile"]').click()]);
  await chooser.setFiles({ name: 'tone.webm', mimeType: 'audio/webm', buffer: Buffer.from(b64, 'base64') });
  await expect(page.locator('#g-extra .mix-row:not(.mix-row--master)')).toHaveCount(1);
  await expect.poll(() => page.locator('.media-pool audio').count()).toBe(1);

  // removing the source keeps the media a few seconds for undo, then stops and drops it
  await insp(page).locator('[data-act="delete"]').click();
  await expect(page.locator('#g-extra .mix-row:not(.mix-row--master)')).toHaveCount(0);
  await expect.poll(() => page.locator('.media-pool audio').count(), { timeout: 15_000 }).toBe(0);
});
