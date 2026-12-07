import { expect, test, type Page } from './fixtures';
import { addTile, cards } from './helpers';

test.skip(({ isMobile }) => isMobile, 'desktop-only flow');
test.use({ permissions: ['camera', 'microphone', 'clipboard-read', 'clipboard-write'] });

const dlg = (page: Page) => page.locator('#dlg');
const toast = (page: Page) => page.locator('.wm-toast');
const decodeSig = (link: string) => {
  const s = new URL(link).searchParams.get('sig') ?? '';
  return JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as Record<string, unknown>;
};

test('the studio takes its broker and TURN details from the gateway', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('webmix-lite.gateway', 'ws://localhost:8090/?token=test-token'));
  await page.goto('/');
  await addTile(page, 'source', 'bars');
  await page.locator('[data-tile="phone"]').click();
  const link = dlg(page).locator('#remote-link');
  // the studio restarts on the gateway's broker, then links carry its TURN details
  await expect.poll(async () => {
    const v = await link.inputValue();
    return v.includes('sig=') ? decodeSig(v) : null;
  }, { timeout: 15000 }).toMatchObject({ h: 'localhost', p: 9000, th: 'localhost', tp: 3478, u: 'webmix' });
  // the copy button puts the link on the clipboard
  await dlg(page).locator('#remote-copy').click();
  await expect(toast(page)).toContainText('คัดลอกลิงก์แล้ว');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await link.inputValue());
});

for (const [label, gateway] of [
  ['a wrong token', 'ws://localhost:8090/?token=nope'],
  ['no PeerJS / TURN on the gateway', 'ws://localhost:8090/?token=no-relay'],
  ['an unreachable secure gateway', 'wss://localhost:8091/?token=test-token'],
]) {
  test(`with ${label} the studio keeps its own matching server`, async ({ page }) => {
    await page.addInitScript((g) => sessionStorage.setItem('webmix-lite.gateway', g), gateway);
    await page.goto('/?peer=localhost:9000');
    await addTile(page, 'source', 'bars');
    await page.locator('[data-tile="phone"]').click();
    const link = dlg(page).locator('#remote-link');
    await expect(link).toHaveValue(/sig=/, { timeout: 15000 });
    await page.waitForTimeout(1000); // the gateway answer has come back by now
    const sig = decodeSig(await link.inputValue());
    expect(sig).toMatchObject({ h: 'localhost', p: 9000, s: 0 });
    expect(sig).not.toHaveProperty('th');
  });
}

test('a matching server that does not answer is reported, not left spinning', async ({ page }) => {
  await page.goto('/?peer=localhost:9009');
  await addTile(page, 'source', 'bars');
  await page.locator('[data-tile="phone"]').click();
  await expect(dlg(page).locator('#remote-status')).toContainText('เชื่อมต่อเซิร์ฟเวอร์จับคู่ไม่ได้', { timeout: 15000 });
  await expect(dlg(page).locator('#remote-link')).toHaveValue('');
});

test('a blocked PeerJS says so instead of spinning', async ({ page }) => {
  await page.route(/\/assets\/bundler-.*\.js$/, (r) => r.abort());
  await page.goto('/?peer=localhost:9000');
  await addTile(page, 'source', 'bars');
  await page.locator('[data-tile="phone"]').click();
  await expect(dlg(page).locator('#remote-status')).toContainText('โหลดระบบเชื่อมต่อไม่ได้', { timeout: 15000 });
});

test('a studio whose id is taken comes up under a fresh one', async ({ page, openPage }) => {
  test.setTimeout(60_000);
  const first = await openPage();
  await first.goto('/?peer=localhost:9000');
  await addTile(first, 'source', 'bars');
  await first.locator('[data-tile="phone"]').click();
  await expect(first.locator('#dlg #remote-link')).toHaveValue(/call=webmix-lite-/, { timeout: 15000 });
  const taken = new URL(await first.locator('#dlg #remote-link').inputValue()).searchParams.get('call')!;

  await page.addInitScript((id) => localStorage.setItem('webmix-lite.studio-id', id), taken);
  await page.goto('/?peer=localhost:9000');
  await addTile(page, 'source', 'bars');
  await page.locator('[data-tile="phone"]').click();
  await expect(dlg(page).locator('#remote-link')).toHaveValue(/call=webmix-lite-/, { timeout: 30000 });
  expect(new URL(await dlg(page).locator('#remote-link').inputValue()).searchParams.get('call')).not.toBe(taken);
});

test('phones hang up, output pages leave, and removed cards end the call', async ({ page, openPage }) => {
  test.setTimeout(120_000);
  await page.goto('/?peer=localhost:9000');
  await addTile(page, 'source', 'bars');
  await page.locator('[data-tile="phone"]').click();
  const link = dlg(page).locator('#remote-link');
  await expect(link).toHaveValue(/call=/, { timeout: 15000 });
  const phone = await openPage({ permissions: ['camera', 'microphone'] });
  await phone.goto(await link.inputValue());
  await phone.locator('#name').fill('กล้องหลัง');
  await phone.locator('#go').click();
  await expect(cards(page)).toHaveCount(2, { timeout: 20000 });

  // the phone hangs up: the card stays, the operator is told
  await expect(phone.locator('#cam-chip')).toContainText('เชื่อมต่อแล้ว', { timeout: 15000 });
  await phone.locator('#go').click();
  await expect(toast(page)).toContainText('กล้องหลัง วางสายแล้ว', { timeout: 15000 });
  await expect(cards(page)).toHaveCount(2);

  // it calls back in, then the operator removes the card and the call ends
  await phone.locator('#go').click();
  await expect(phone.locator('#cam-chip')).toContainText('เชื่อมต่อแล้ว', { timeout: 15000 });
  await expect(toast(page)).toContainText('เชื่อมต่อกลับมาแล้ว', { timeout: 15000 });
  await page.keyboard.press('Escape');
  await cards(page).nth(1).click();
  await page.locator('#insp [data-act="delete"]').click();
  await expect(cards(page)).toHaveCount(1);
  // the media is kept 8 s for undo; then the call ends and the phone is told it was removed
  await expect(phone.locator('#status')).toContainText('สตูดิโอนำกล้องนี้ออกจากรายการแล้ว', { timeout: 15000 });
  await expect(phone.locator('#go')).toContainText('เชื่อมต่อ');
  // it does not call back by itself
  await page.waitForTimeout(5000);
  await expect(cards(page)).toHaveCount(1);
  // the person can still choose to come back
  await phone.locator('#go').click();
  await expect(cards(page)).toHaveCount(2, { timeout: 20000 });
  await expect(cards(page).nth(1)).toContainText('กล้องหลัง');

  // an output page joins and leaves; the studio keeps count
  await cards(page).first().click();
  await page.locator('#insp [data-act="deselect"]').click();
  await page.locator('#insp [data-act="vcam"]').click();
  const out = page.locator('#vcam-link');
  await expect(out).toHaveValue(/out\.html/, { timeout: 15000 });
  await page.locator('#vcam-copy').click();
  await expect(toast(page)).toContainText('คัดลอกลิงก์แล้ว');
  const obs = await openPage();
  await obs.goto(await out.inputValue());
  await expect(page.locator('#vcam-status')).toContainText('ส่ง Program ให้ 1', { timeout: 20000 });
  await obs.close();
  // closing the page sends no goodbye: the studio notices the connection is gone
  await expect(page.locator('#vcam-status')).toContainText('ยังไม่มีปลายทางเชื่อมต่อ', { timeout: 30000 });
  await page.keyboard.press('Escape');

  // same for a phone whose tab is closed: the operator is told it left
  await page.locator('[data-tile="phone"]').click();
  await expect(link).toHaveValue(/call=/, { timeout: 15000 });
  const gone = await openPage({ permissions: ['camera', 'microphone'] });
  await gone.goto(await link.inputValue());
  await gone.locator('#name').fill('กล้องข้าง');
  await gone.locator('#go').click();
  await expect(gone.locator('#cam-chip')).toContainText('เชื่อมต่อแล้ว', { timeout: 15000 });
  await gone.close();
  await expect(toast(page)).toContainText('กล้องข้าง วางสายแล้ว', { timeout: 25000 });
});
