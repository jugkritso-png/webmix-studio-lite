import { expect, test, type Page } from './fixtures';
import { addTile, cards, makeWebm, pgmName, pvwName } from './helpers';

test.skip(({ isMobile }) => isMobile, 'studio flow runs on desktop; control pages are checked at phone size below');

const dlg = (page: Page) => page.locator('#dlg');
type W = { __webmix: { scene: { transition: string; master: number; sources: { name: string; kind: string; props: Record<string, unknown> }[] } } };
const scene = (page: Page) => page.evaluate(() => (window as unknown as W).__webmix.scene);

/** open the control devices dialog on a role and return its link */
async function controlLink(page: Page, role: string): Promise<string> {
  if (!(await dlg(page).locator('#controls').isVisible())) await page.locator('#btn-controls').click();
  await dlg(page).locator(`[data-ctl-role="${role}"]`).click();
  const link = dlg(page).locator('#ctl-link');
  await expect(link).toHaveValue(new RegExp(`ctl\\.html\\?.*role=${role}`), { timeout: 15000 });
  return link.inputValue();
}

async function openControl(openPage: (o?: object) => Promise<Page>, link: string, phone = true): Promise<Page> {
  const ctl = await openPage(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : {});
  await ctl.goto(link);
  await expect(ctl.locator('#chip')).toContainText('เชื่อมต่อแล้ว', { timeout: 15000 });
  return ctl;
}

test('a phone runs the switcher: preview, cut, transitions, auto and FTB', async ({ page, openPage }) => {
  test.setTimeout(60_000);
  await page.goto('/?peer=localhost:9000');
  await addTile(page, 'source', 'bars');
  await addTile(page, 'source', 'black');
  const ctl = await openControl(openPage, await controlLink(page, 'switcher'));
  await expect(dlg(page).locator('[data-ctl-count="switcher"]')).toHaveText('1');
  await expect(dlg(page).locator('#ctl-here')).toContainText('เชื่อมต่ออยู่ 1 เครื่อง');
  await page.keyboard.press('Escape');

  // the bus rows mirror the studio
  await expect(ctl.locator('[data-cmd="take"].is-pgm')).toContainText('Color Bars');
  await expect(ctl.locator('#air')).toContainText('PGM Color Bars');

  await ctl.locator('[data-cmd="pvw"]', { hasText: 'จอดำ' }).click();
  await expect(pvwName(page)).toHaveText('จอดำ');
  await expect(ctl.locator('[data-cmd="pvw"].is-pvw')).toContainText('จอดำ');
  await ctl.locator('[data-cmd="cut"]').click();
  await expect(pgmName(page)).toHaveText('จอดำ');
  await expect(ctl.locator('[data-cmd="take"].is-pgm')).toContainText('จอดำ');

  await ctl.locator('[data-cmd="transition"][data-v="dip"]').click();
  await expect.poll(async () => (await scene(page)).transition).toBe('dip');
  await expect(ctl.locator('[data-cmd="transition"][data-v="dip"]')).toHaveAttribute('aria-pressed', 'true');
  await ctl.locator('[data-cmd="auto"]').click();
  await expect(pgmName(page)).toHaveText('Color Bars', { timeout: 5000 });

  // TAKE straight to air, and FTB
  await ctl.locator('[data-cmd="take"]', { hasText: 'จอดำ' }).click();
  await expect(pgmName(page)).toHaveText('จอดำ');
  await ctl.locator('[data-cmd="ftb"]').click();
  await expect(ctl.locator('[data-cmd="ftb"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#chips')).toContainText('FTB');
  await ctl.locator('[data-cmd="ftb"]').click();
  await expect(ctl.locator('[data-cmd="ftb"]')).toHaveAttribute('aria-pressed', 'false');

  // fits a phone: nothing wider than the screen, keys big enough for a thumb
  expect(await ctl.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const h of await ctl.locator('.ctl-key, .ctl-big').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
  await ctl.screenshot({ path: 'docs/screenshots/control-switcher.png' });

  // the studio is reloaded: the control surface finds it again by itself
  await page.reload();
  await expect(ctl.locator('#chip')).toContainText('เชื่อมต่อแล้ว', { timeout: 30000 });
  await expect(ctl.locator('[data-cmd="take"]')).toHaveCount(2);
});

test('a tablet runs the sound: faders, mute, master and meters', async ({ page, openPage }) => {
  await page.goto('/?peer=localhost:9000');
  await addTile(page, 'audio', 'mic');
  const ctl = await openControl(openPage, await controlLink(page, 'audio'));
  const row = ctl.locator('.ctl-strip').nth(1);
  await expect(row).toContainText('ไมค์');
  // the fake microphone shows on the meter
  await expect.poll(() => row.locator('.ctl-meter span').evaluate((e) => parseFloat((e as HTMLElement).style.width) || 0), { timeout: 10000 }).toBeGreaterThan(0);

  const setRange = (sel: string, v: number) => ctl.locator(sel).evaluate((el, v) => {
    const r = el as HTMLInputElement;
    r.value = String(v);
    r.dispatchEvent(new Event('input', { bubbles: true }));
    r.dispatchEvent(new Event('change', { bubbles: true }));
  }, v);
  await setRange('.ctl-strip >> nth=1 >> input[type=range]', 50);
  await expect.poll(async () => (await scene(page)).sources[0].props.volume).toBe(0.5);
  await setRange('input[data-cmd="master"]', 80);
  await expect.poll(async () => (await scene(page)).master).toBe(0.8);
  await expect(ctl.locator('[data-dbtext="master"]')).toHaveText('-1.9 dB');

  await row.locator('[data-cmd="mute"]').click();
  await expect.poll(async () => (await scene(page)).sources[0].props.muted).toBe(true);
  await expect(row).toHaveClass(/is-muted/);
  // the studio's own mixer follows
  await page.keyboard.press('Escape');
  await page.locator('#rail [data-cat="audio"]').click();
  await expect(page.locator('#g-extra [data-act="mute"]')).toHaveAttribute('aria-pressed', 'true');
  await ctl.screenshot({ path: 'docs/screenshots/control-sound.png' });
});

test('a CG operator takes graphics on and off and edits titles live', async ({ page, openPage }) => {
  await page.goto('/?peer=localhost:9000');
  await addTile(page, 'source', 'bars');
  await addTile(page, 'text', 't-l3');
  await addTile(page, 'graphic', 'g-badge');
  const ctl = await openControl(openPage, await controlLink(page, 'cg'));
  const l3 = ctl.locator('.ctl-card', { hasText: 'หัวข้อวันนี้' });
  await expect(l3.locator('[data-cmd="graphic"]')).toHaveText('ON AIR');

  await l3.locator('[data-cmd="graphic"]').click();
  await expect(l3.locator('[data-cmd="graphic"]')).toHaveText('ขึ้นจอ');
  await expect(page.locator('#ovl-row [data-i="0"]')).toHaveAttribute('aria-pressed', 'false');

  // edit while it is off, then take it
  await l3.locator('[data-title]').fill('ข่าวเช้าวันจันทร์');
  await l3.locator('[data-sub]').fill('สด จากสตูดิโอ');
  await l3.locator('[data-sub]').press('Enter');
  await expect.poll(async () => (await scene(page)).sources.find((x) => x.kind === 'text' && x.props.style === 'lower')?.props.title).toBe('ข่าวเช้าวันจันทร์');
  await expect(cards(page).nth(1)).toContainText('ข่าวเช้าวันจันทร์');
  const card = ctl.locator('.ctl-card', { hasText: 'ข่าวเช้าวันจันทร์' });
  await card.locator('[data-cmd="graphic"]').click();
  await expect(card).toHaveClass(/is-on/);
  await expect(page.locator('#ovl-row [data-i="0"]')).toHaveAttribute('aria-pressed', 'true');

  // overlay channel keys
  await ctl.locator('[data-cmd="ovl"][data-ch="1"]').click();
  await expect(page.locator('#ovl-row [data-i="1"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(ctl.locator('[data-cmd="ovl"][data-ch="2"]')).toBeDisabled();
  await ctl.screenshot({ path: 'docs/screenshots/control-cg.png' });
});

test('an insert operator cues, takes and plays clips', async ({ page, openPage }) => {
  await page.goto('/?peer=localhost:9000');
  await addTile(page, 'source', 'bars');
  const clip = await makeWebm(page, 1500, 200);
  await page.locator('#rail [data-cat="source"]').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-tile="video"]').click()]);
  await chooser.setFiles({ name: 'vt-open.webm', mimeType: 'video/webm', buffer: clip });
  await expect(cards(page)).toHaveCount(2);

  const ctl = await openControl(openPage, await controlLink(page, 'insert'));
  const vt = ctl.locator('.ctl-card', { hasText: 'vt-open' });
  await vt.locator('[data-cmd="pvw"]').click();
  await expect(pvwName(page)).toContainText('vt-open');
  await expect(vt).toHaveClass(/is-cued/);
  await vt.locator('[data-cmd="take"]').click();
  await expect(pgmName(page)).toContainText('vt-open');
  await expect(vt).toHaveClass(/is-on/);
  const paused = () => page.evaluate(() => [...document.querySelectorAll<HTMLVideoElement>('.media-pool video')].every((v) => v.paused));
  await expect.poll(paused).toBe(false);
  await vt.locator('[data-cmd="play"]').click();
  await expect.poll(paused).toBe(true);
  await vt.locator('[data-cmd="restart"]').click();
  await expect.poll(paused).toBe(false);
  await expect(vt.locator('.ctl-time')).toHaveText(/00:0\d \/ 00:0\d/);
  // back to the camera from the insert page
  await ctl.locator('[data-cmd="cut"]').click();
  await expect(pgmName(page)).toHaveText('Color Bars');
});

test('a program monitor shows the Program picture and sound', async ({ page, openPage }) => {
  await page.goto('/?peer=localhost:9000');
  await addTile(page, 'source', 'bars');
  const ctl = await openControl(openPage, await controlLink(page, 'program'), false);
  await expect.poll(() => ctl.evaluate(() => {
    const v = document.querySelector<HTMLVideoElement>('#pgm')!;
    const s = v.srcObject as MediaStream | null;
    return s && v.videoWidth ? `${s.getVideoTracks().length}v${s.getAudioTracks().length}a` : '';
  }), { timeout: 20000 }).toBe('1v1a');
  await expect(ctl.locator('#air')).toContainText('PGM Color Bars');
});

test('each role has its own secret link, and a new link cuts off the old one', async ({ page, openPage }) => {
  await page.goto('/?peer=localhost:9000');
  await addTile(page, 'source', 'bars');
  const sw = await controlLink(page, 'switcher');

  // a switcher key does not open the sound page, and a made-up key opens nothing
  for (const bad of [sw.replace('role=switcher', 'role=audio'), sw.replace(/key=[0-9a-f]+/, 'key=0000')]) {
    const p = await openPage();
    await p.goto(bad);
    await expect(p.locator('#status')).toContainText('ลิงก์นี้ใช้ไม่ได้แล้ว', { timeout: 15000 });
    await expect(p.locator('#chip')).toContainText('ถูกตัดการเชื่อมต่อ');
  }
  // a link without its parts says so
  const broken = await openPage();
  await broken.goto(sw.split('?')[0]);
  await expect(broken.locator('.ctl__empty')).toContainText('ลิงก์นี้ไม่สมบูรณ์');

  const ctl = await openControl(openPage, sw);
  await dlg(page).locator('[data-ctl-role="switcher"]').click();
  await dlg(page).locator('#ctl-revoke').click();
  await expect(ctl.locator('#status')).toContainText('ลิงก์นี้ใช้ไม่ได้แล้ว', { timeout: 15000 });
  await expect(dlg(page).locator('#ctl-link')).not.toHaveValue(sw);
  // the new link works
  await openControl(openPage, await dlg(page).locator('#ctl-link').inputValue());
});
