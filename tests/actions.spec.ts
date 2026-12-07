import { expect, test, type Page } from './fixtures';
import { addTile, cards, makeWebm, pgmName, pvwName } from './helpers';

test.skip(({ isMobile }) => isMobile, 'desktop-only flow');

const insp = (page: Page) => page.locator('#insp');
const dlg = (page: Page) => page.locator('#dlg');
const toast = (page: Page) => page.locator('.wm-toast');

async function rail(page: Page, cat: string) {
  await page.locator(`#rail [data-cat="${cat}"]`).click();
}

async function advanced(page: Page) {
  const btn = insp(page).locator('[data-act="advanced"]');
  if (await btn.isVisible() && (await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
}

test('effects gallery, the new-tile button and the add chooser', async ({ page }) => {
  await page.goto('/');
  // an effect with nothing to put it on explains what to do
  await rail(page, 'effect');
  await page.locator('[data-tile="fx-gray"]').click();
  await expect(toast(page)).toContainText('เลือกแหล่งภาพในแถบล่างก่อน');

  await addTile(page, 'source', 'bars');
  await rail(page, 'effect');
  await page.locator('[data-tile="fx-sepia"]').click();
  await expect(toast(page)).toContainText('ใส่เอฟเฟกต์ซีเปียให้ Color Bars แล้ว');
  // in the effects gallery the "new" tile clears the effect
  await page.locator('#gallery [data-act="new-tile"]').click();
  await expect(toast(page)).toContainText('ล้างเอฟเฟกต์ของ Color Bars แล้ว');

  // in the sources gallery it opens a chooser of everything that can be added
  await rail(page, 'source');
  await page.locator('#gallery [data-act="new-tile"]').click();
  await dlg(page).locator('[data-choose="black"]').click();
  await expect(cards(page)).toHaveCount(2);
  await expect(dlg(page)).not.toBeVisible();

  // text, comment and graphic add their default item straight away
  for (const cat of ['text', 'comment']) {
    const n = await cards(page).count();
    await rail(page, cat);
    await page.locator('#gallery [data-act="new-tile"]').click();
    await expect(cards(page)).toHaveCount(n + 1);
  }
  // graphics: the new tile asks for a logo picture
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    c.getContext('2d')!.fillRect(0, 0, 64, 64);
    return c.toDataURL('image/png').split(',')[1];
  });
  await rail(page, 'graphic');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#gallery [data-act="new-tile"]').click()]);
  await chooser.setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(cards(page)).toHaveCount(5);
});

test('tiles and cards can be dragged onto the monitors', async ({ page }) => {
  await page.goto('/');
  await addTile(page, 'source', 'bars');
  await rail(page, 'source');
  await page.locator('[data-tile="black"]').dragTo(page.locator('#mon-pvw'));
  await expect(pvwName(page)).toHaveText('จอดำ');
  await cards(page).nth(1).dragTo(page.locator('#mon-pgm'));
  await expect(pgmName(page)).toHaveText('จอดำ');
  await cards(page).first().dragTo(page.locator('#mon-pvw'));
  await expect(pvwName(page)).toHaveText('Color Bars');
});

test('settings can clear the whole scene', async ({ page }) => {
  await page.goto('/');
  await addTile(page, 'source', 'bars');
  await addTile(page, 'source', 'black');
  await page.locator('[data-act="settings"]').click();
  await expect(dlg(page)).toContainText('คีย์ลัด');
  await dlg(page).locator('#clear-scene').click();
  await expect(cards(page)).toHaveCount(0);
  await expect(toast(page)).toContainText('ล้างฉากแล้ว');
  await page.locator('[data-act="settings"]').click();
  await dlg(page).locator('#clear-scene').click();
  await expect(toast(page)).toContainText('ฉากว่างอยู่แล้ว');
});

test('inspector tools: preview, reset, overlay, score and saved titles', async ({ page }) => {
  await page.goto('/');
  await addTile(page, 'source', 'bars');
  await addTile(page, 'source', 'black');
  await cards(page).nth(1).click();
  await insp(page).locator('[data-act="send-pvw"]').click();
  await expect(pvwName(page)).toHaveText('จอดำ');

  await advanced(page);
  await insp(page).locator('[data-act="reset-props"]').click();
  await expect(toast(page)).toContainText('คืนค่าเริ่มต้นของ จอดำ แล้ว');

  // put it over Program and take it off again
  await insp(page).locator('[data-act="ovl-assign"]').click();
  await expect(cards(page).nth(1)).toContainText('Overlay');
  await insp(page).locator('[data-act="ovl-remove"]').click();
  await expect(cards(page).nth(1)).not.toContainText('Overlay');

  // scoreboard: points up, then reset
  await addTile(page, 'graphic', 'g-score');
  await insp(page).locator('[data-act="score"][data-team="A"][data-d="1"]').first().click();
  await insp(page).locator('[data-act="score"][data-team="B"][data-d="1"]').first().click();
  const score = () => page.evaluate(() => (window as unknown as { __webmix: { scene: { sources: { kind: string; props: { scoreA: number; scoreB: number } }[] } } })
    .__webmix.scene.sources.find((s) => s.kind === 'score')!.props);
  await expect.poll(score).toMatchObject({ scoreA: 1, scoreB: 1 });
  await advanced(page);
  await insp(page).locator('[data-act="score-reset"]').click();
  await expect.poll(score).toMatchObject({ scoreA: 0, scoreB: 0 });

  // saved title: save, delete, undo the delete
  await addTile(page, 'text', 't-l3');
  await insp(page).locator('[data-act="preset-save"]').click();
  await expect(insp(page).locator('[data-act="preset"]')).toHaveCount(1);
  await insp(page).locator('[data-act="preset-del"]').click();
  await expect(insp(page).locator('[data-act="preset"]')).toHaveCount(0);
  await toast(page).locator('[data-act="toast-action"]').click();
  await expect(insp(page).locator('[data-act="preset"]')).toHaveCount(1);

  // loudness meter restarts on request
  await rail(page, 'audio');
  await page.locator('#g-extra [data-act="lufs-reset"]').click();
  await expect(toast(page)).toContainText('เริ่มวัดความดัง Integrated ใหม่');
});

test('video restart, and playlists go back and take more files', async ({ page }) => {
  await page.goto('/');
  const a = await makeWebm(page, 800, 120);
  const b = await makeWebm(page, 800, 0);
  await rail(page, 'source');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-tile="playlist"]').click()]);
  await chooser.setFiles([{ name: 'one.webm', mimeType: 'video/webm', buffer: a }, { name: 'two.webm', mimeType: 'video/webm', buffer: b }]);
  await cards(page).first().click();
  await insp(page).locator('[data-act="tab"][data-val="เล่น"]').click();
  const items = insp(page).locator('.pl-item');
  await insp(page).locator('[data-act="pl-prev"]').click();
  await expect(items.nth(1)).toHaveAttribute('aria-current', 'true');
  await insp(page).locator('[data-act="restart"]').click();
  await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('.media-pool video')!.currentTime)).toBeLessThan(0.7);

  const [more] = await Promise.all([page.waitForEvent('filechooser'), insp(page).locator('[data-act="pl-add"]').click()]);
  await more.setFiles({ name: 'three.webm', mimeType: 'video/webm', buffer: a });
  await expect(toast(page)).toContainText('เพิ่ม 1 ไฟล์ในเพลย์ลิสต์แล้ว');
  await expect(items).toHaveText(['one.webm', 'two.webm', 'three.webm']);
  const meta = () => page.evaluate(() => (window as unknown as { __webmix: { scene: { sources: { meta: string }[] } } }).__webmix.scene.sources[0].meta);
  await expect.poll(meta).toBe('3 ไฟล์');
});

test('camera errors say what to do; cameras come back after a reload', async ({ page }) => {
  // let the test make getUserMedia fail the way real devices do
  await page.addInitScript(() => {
    const md = navigator.mediaDevices;
    const orig = md.getUserMedia.bind(md);
    md.getUserMedia = (c) => {
      const name = localStorage.getItem('test-gum-error');
      return name ? Promise.reject(new DOMException('test', name)) : orig(c);
    };
  });
  await page.goto('/');
  const fail = (name: string) => page.evaluate((n) => localStorage.setItem('test-gum-error', n), name);
  for (const [name, says] of [
    ['NotAllowedError', 'เบราว์เซอร์ไม่ได้อนุญาตกล้อง'],
    ['NotFoundError', 'ไม่พบกล้อง'],
    ['NotReadableError', 'ถูกโปรแกรมอื่นใช้อยู่'],
    ['SecurityError', 'ลองใช้ Chrome หรือ Edge'],
  ]) {
    await fail(name);
    await addTile(page, 'source', 'cam');
    await expect(toast(page)).toContainText(says);
  }
  await expect(cards(page)).toHaveCount(0);

  await page.evaluate(() => localStorage.removeItem('test-gum-error'));
  await addTile(page, 'source', 'cam');
  await expect(cards(page)).toHaveCount(1);
  const live = () => page.evaluate(() => [...document.querySelectorAll<HTMLVideoElement>('.media-pool video')].some((v) => v.videoWidth > 0));
  await expect.poll(live).toBe(true);

  // after a reload the camera reconnects by itself
  await page.waitForTimeout(500);
  await page.reload();
  await expect.poll(live).toBe(true);

  // if it cannot, the inspector offers a reconnect button that works once the camera is back
  await fail('NotReadableError');
  await page.reload();
  await cards(page).first().click();
  await expect(insp(page).locator('[data-act="reconnect"]')).toBeVisible();
  await insp(page).locator('[data-act="reconnect"]').click();
  await expect(toast(page)).toContainText('ถูกโปรแกรมอื่นใช้อยู่');
  await page.evaluate(() => localStorage.removeItem('test-gum-error'));
  await insp(page).locator('[data-act="reconnect"]').click();
  await expect(toast(page)).toContainText('เชื่อมต่อ กล้อง 1 แล้ว');
  await expect.poll(live).toBe(true);
});
