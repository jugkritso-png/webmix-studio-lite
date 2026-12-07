// A control surface (ctl.html?call=<studio>&role=<job>&key=<secret>): one job of the studio on
// another phone, tablet or laptop. The studio checks the key for the role, sends the state a few
// times a second, and runs only the commands that role may send.
import '../design/components/bundle.css';
import '../design/tokens.css';
import './ctl.css';
import type { DataConnection, Peer as PeerT } from 'peerjs';
import { isRole, ROLE_INFO, type CtlCmd, type CtlState, type Role } from './control';
import { icon, logo } from './icons';
import { peerOptions, signalFromLocation } from './remote';

const q = new URLSearchParams(location.search);
const studio = q.get('call') ?? '';
const roleParam = q.get('role');
const role: Role | null = isRole(roleParam) ? roleParam : null;
const key = q.get('key') ?? '';
const sig = signalFromLocation();
const root = document.getElementById('ctl')!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let peer: PeerT | null = null;
let conn: DataConnection | null = null;
let retry = 0;
let state: CtlState | null = null;
let denied = false;
let connected = false;
let builtKey = '';
let pending = false;

/* ---------- connection ---------- */

function send(cmd: CtlCmd): void {
  if (conn?.open) void conn.send(cmd);
}

async function connect(): Promise<void> {
  if (!studio || !role || denied) return;
  const { Peer } = await import('peerjs');
  peer?.destroy();
  const p = new Peer(peerOptions(sig));
  peer = p;
  p.on('open', () => {
    const c = p.connect(studio, { metadata: { kind: 'control', role, key }, reliable: true });
    conn = c;
    c.on('open', () => {
      connected = true;
      say('');
      renderHead();
    });
    c.on('data', (d) => {
      const msg = d as { t?: string };
      if (msg.t === 'denied') {
        denied = true;
        connected = false;
        say('ลิงก์นี้ใช้ไม่ได้แล้ว ขอลิงก์ใหม่จากสตูดิโอ (อุปกรณ์ควบคุม)', true);
        p.destroy();
        renderHead();
        return;
      }
      if (msg.t === 'state') {
        state = d as CtlState;
        update();
      }
    });
    c.on('close', dropped);
  });
  // the program monitor gets the picture and sound as a call
  p.on('call', (call) => {
    call.answer();
    call.on('stream', (s) => {
      const v = document.getElementById('pgm') as HTMLVideoElement | null;
      if (!v) return;
      v.srcObject = s;
      v.muted = false;
      void v.play().catch(() => {
        v.muted = true;
        void v.play().catch(() => undefined);
        say('แตะจอเพื่อเปิดเสียง');
      });
    });
  });
  p.on('error', (err: { type: string }) => {
    say(err.type === 'peer-unavailable' ? 'ไม่พบสตูดิโอ เปิด WebMix ค้างไว้แล้วรอสักครู่' : 'เชื่อมต่อไม่ได้ กำลังลองใหม่…', true);
    dropped();
  });
}

function dropped(): void {
  if (denied) return;
  connected = false;
  conn = null;
  renderHead();
  window.clearTimeout(retry);
  // studios get reloaded and Wi-Fi blinks: keep trying
  retry = window.setTimeout(() => void connect(), 3000);
}

function say(msg: string, error = false): void {
  const el = document.getElementById('status');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('is-err', error);
}

/* ---------- rendering ---------- */

const fmt = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const fmtDb = (v: number) => (v <= 0.0001 ? '−∞ dB' : `${(20 * Math.log10(v)).toFixed(1)} dB`);
/** −60…0 dBFS onto 0…1 */
const bar = (db: number) => Math.min(1, Math.max(0, (db + 60) / 60));

function shell(): void {
  const info = role ? ROLE_INFO[role] : null;
  root.innerHTML = `
    <header class="ctl__top">${logo()}<b>WebMix</b><span class="tag">${info ? esc(info.name) : '—'}</span>
      <span class="ctl__project" id="project"></span><span class="grow"></span>
      <span class="wm-chip" id="chip">ยังไม่เชื่อมต่อ</span></header>
    <div class="ctl__air" id="air"></div>
    <section class="ctl__body ${role === 'program' ? 'ctl__body--program' : ''}" id="body">
      ${role === 'program' ? '<video id="pgm" playsinline autoplay></video>' : ''}
      ${!role || !studio ? '<p class="wm-note ctl__empty">ลิงก์นี้ไม่สมบูรณ์ ขอลิงก์หรือ QR ใหม่จากสตูดิโอ (ปุ่มอุปกรณ์ควบคุม)</p>' : ''}
    </section>
    <p class="ctl__status" id="status" role="status"></p>`;
}

function renderHead(): void {
  const chip = document.getElementById('chip');
  if (chip) {
    chip.className = `wm-chip ${connected ? 'wm-chip--ok' : ''}`;
    chip.innerHTML = connected ? '<span class="wm-dot"></span>เชื่อมต่อแล้ว' : denied ? 'ถูกตัดการเชื่อมต่อ' : 'ยังไม่เชื่อมต่อ';
  }
  const air = document.getElementById('air');
  if (air && state) {
    air.innerHTML = `<span class="ctl__bus is-pgm">PGM <b>${esc(state.pgmName || '—')}</b></span>
      <span class="ctl__bus is-pvw">PVW <b>${esc(state.pvwName || '—')}</b></span>
      ${state.live ? '<span class="wm-chip wm-chip--live"><span class="wm-dot"></span>LIVE</span>' : ''}
      ${state.rec ? '<span class="wm-chip wm-chip--warn"><span class="wm-dot"></span>REC</span>' : ''}`;
  }
  const project = document.getElementById('project');
  if (project && state) project.textContent = state.project;
}

const keyBtn = (cmd: string, id: string, label: string, n: number, cls: string, extra = '') =>
  `<button type="button" class="ctl-key ${cls}" data-cmd="${cmd}" data-id="${esc(id)}" ${extra}>${n ? `<span class="ctl-key__n">${n}</span>` : ''}<span class="ctl-key__name">${esc(label)}</span></button>`;

function overlayRow(st: CtlState): string {
  return `<div class="ctl-ovl">${(st.overlays ?? []).map((o, i) =>
    `<button type="button" class="ctl-ovl__btn" data-cmd="ovl" data-ch="${i}" aria-pressed="${o.on}" ${o.name ? '' : 'disabled'} title="${esc(o.name || 'ว่าง')}">${i + 1}<small>${esc(o.name || '—')}</small></button>`).join('')}</div>`;
}

function switcherHtml(st: CtlState): string {
  const buses = (st.sources ?? []).filter((x) => x.ch < 0);
  return `
    <h2 class="label">PROGRAM</h2>
    <div class="ctl-grid">${buses.map((x) => keyBtn('take', x.id, x.name, x.n, x.pgm ? 'is-pgm' : '', `aria-pressed="${x.pgm}"`)).join('') || '<p class="wm-note">ยังไม่มีแหล่งภาพ</p>'}</div>
    <h2 class="label">PREVIEW</h2>
    <div class="ctl-grid">${buses.map((x) => keyBtn('pvw', x.id, x.name, x.n, x.pvw ? 'is-pvw' : '', `aria-pressed="${x.pvw}"`)).join('')}</div>
    <div class="ctl-row">
      <div class="wm-seg" role="group" aria-label="ทรานซิชัน">${(['mix', 'dip', 'wipe'] as const).map((t) =>
        `<button type="button" data-cmd="transition" data-v="${t}" aria-pressed="${st.transition === t}">${t.toUpperCase()}</button>`).join('')}</div>
    </div>
    <div class="ctl-row">
      <button type="button" class="ctl-big" data-cmd="ftb" aria-pressed="${!!st.ftb}">FTB</button>
      <span class="grow"></span>
      <button type="button" class="ctl-big" data-cmd="cut">CUT</button>
      <button type="button" class="ctl-big ctl-big--auto ${st.inTransition ? 'is-running' : ''}" data-cmd="auto">AUTO</button>
    </div>
    <h2 class="label">OVERLAY</h2>${overlayRow(st)}`;
}

function audioHtml(st: CtlState): string {
  const strip = (id: string, name: string, volume: number, muted: boolean, cmd: 'volume' | 'master') => `
    <div class="ctl-strip ${muted ? 'is-muted' : ''}">
      <div class="ctl-strip__top"><b>${esc(name)}</b><output data-dbtext="${esc(id)}">${fmtDb(volume)}</output></div>
      <div class="ctl-meter" data-meter="${esc(id)}"><span></span></div>
      <div class="ctl-strip__row">
        <input type="range" class="wm-slider" min="0" max="150" value="${Math.round(volume * 100)}" data-cmd="${cmd}" data-id="${esc(id)}" aria-label="ระดับเสียง ${esc(name)}">
        ${cmd === 'volume' ? `<button type="button" class="wm-btn wm-btn--icon" data-cmd="mute" data-id="${esc(id)}" aria-pressed="${muted}" aria-label="${muted ? 'เปิดเสียง' : 'ปิดเสียง'} ${esc(name)}">${icon(muted ? 'mute' : 'speaker')}</button>` : ''}
      </div>
    </div>`;
  return `${strip('master', 'MASTER', st.master?.volume ?? 1, false, 'master')}
    ${(st.audio ?? []).map((a) => strip(a.id, a.name, a.volume, a.muted, 'volume')).join('') || '<p class="wm-note">ยังไม่มีแหล่งเสียงในสตูดิโอ</p>'}`;
}

function cgHtml(st: CtlState): string {
  const list = st.texts ?? [];
  return `${list.map((t) => `
    <div class="ctl-card ${t.on ? 'is-on' : ''}">
      <div class="ctl-card__top"><b>${esc(t.name)}</b><span class="tag">${t.ch >= 0 ? `OVL ${t.ch + 1}` : t.kind.toUpperCase()}</span><span class="grow"></span>
        <button type="button" class="ctl-big ${t.on ? 'is-pgm' : ''}" data-cmd="graphic" data-id="${esc(t.id)}" aria-pressed="${t.on}">${t.on ? 'ON AIR' : 'ขึ้นจอ'}</button></div>
      ${t.kind === 'text' ? `<div class="ctl-card__edit">
        <input class="wm-input" data-title="${esc(t.id)}" value="${esc(t.title)}" placeholder="หัวเรื่อง" aria-label="หัวเรื่อง ${esc(t.name)}">
        <input class="wm-input" data-sub="${esc(t.id)}" value="${esc(t.sub)}" placeholder="บรรทัดรอง" aria-label="บรรทัดรอง ${esc(t.name)}">
        <button type="button" class="wm-btn" data-cmd="text" data-id="${esc(t.id)}">อัปเดต</button></div>` : ''}
    </div>`).join('') || '<p class="wm-note">ยังไม่มีกราฟิกหรือข้อความในสตูดิโอ</p>'}
    <h2 class="label">OVERLAY</h2>${overlayRow(st)}`;
}

function insertHtml(st: CtlState): string {
  const list = st.clips ?? [];
  return `${list.map((c) => `
    <div class="ctl-card ${c.pgm ? 'is-on' : c.pvw ? 'is-cued' : ''}">
      <div class="ctl-card__top"><b>${esc(c.name)}</b>
        <span class="tag">${c.pgm ? 'PGM' : c.pvw ? 'PVW' : c.kind === 'audio' ? 'AUDIO' : 'VT'}</span>
        <span class="grow"></span><output class="ctl-time" data-time="${esc(c.id)}">${fmt(c.pos)} / ${fmt(c.dur)}</output></div>
      <div class="ctl-row">
        ${c.kind !== 'audio' ? `<button type="button" class="wm-btn" data-cmd="pvw" data-id="${esc(c.id)}" aria-pressed="${c.pvw}">CUE</button>
        <button type="button" class="wm-btn ${c.pgm ? '' : 'wm-btn--primary'}" data-cmd="take" data-id="${esc(c.id)}">TAKE</button>` : ''}
        <button type="button" class="wm-btn wm-btn--icon" data-cmd="play" data-id="${esc(c.id)}" aria-label="${c.playing ? 'หยุดชั่วคราว' : 'เล่น'} ${esc(c.name)}">${icon(c.playing ? 'pause' : 'play')}</button>
        <button type="button" class="wm-btn wm-btn--icon" data-cmd="restart" data-id="${esc(c.id)}" aria-label="เริ่มใหม่ ${esc(c.name)}">${icon('refresh')}</button>
        ${c.count > 1 ? `<button type="button" class="wm-btn wm-btn--icon" data-cmd="next" data-id="${esc(c.id)}" aria-label="ไฟล์ถัดไป ${esc(c.name)}">${icon('next')}</button><span class="wm-note">${c.index + 1}/${c.count}</span>` : ''}
      </div>
    </div>`).join('') || '<p class="wm-note">ยังไม่มีคลิปในสตูดิโอ เพิ่มวิดีโอหรือเพลย์ลิสต์ก่อน</p>'}
    <div class="ctl-row"><span class="grow"></span>
      <button type="button" class="ctl-big" data-cmd="cut">CUT</button>
      <button type="button" class="ctl-big ctl-big--auto ${st.inTransition ? 'is-running' : ''}" data-cmd="auto">AUTO</button></div>`;
}

function programHtml(st: CtlState): string {
  return `<div class="ctl-prog__bar">${(st.overlays ?? []).filter((o) => o.on).map((o) => `<span class="tag">${esc(o.name)}</span>`).join('')}</div>`;
}

/** everything that changes the layout; meters and clip times are patched in place */
function layoutKey(st: CtlState): string {
  return JSON.stringify({
    ...st, project: '', pgmName: '', pvwName: '', live: false, rec: false,
    audio: st.audio?.map((a) => ({ ...a, db: 0, volume: 0 })), master: st.master && { db: 0, volume: 0 },
    clips: st.clips?.map((c) => ({ ...c, pos: 0, dur: 0 })),
  });
}

/**
 * someone is pressing a key, dragging a fader or typing: do not rebuild under their finger
 * (a button replaced between pointerdown and pointerup never gets its click)
 */
const busy = () => {
  const a = document.activeElement;
  return pressing || (a instanceof HTMLInputElement && a.type !== 'range' && a.closest('#body') !== null);
};
let pressing = false;

function update(): void {
  if (!state) return;
  renderHead();
  const body = document.getElementById('body');
  if (!body) return;
  const k = layoutKey(state);
  if (k !== builtKey) {
    if (busy()) pending = true;
    else {
      builtKey = k;
      pending = false;
      if (role === 'program') {
        body.querySelector('.ctl-prog__bar')?.remove();
        body.insertAdjacentHTML('beforeend', programHtml(state));
      } else {
        body.innerHTML = role === 'switcher' ? switcherHtml(state) : role === 'audio' ? audioHtml(state) : role === 'cg' ? cgHtml(state) : insertHtml(state);
      }
    }
  }
  // live values
  const levels = [{ id: 'master', db: state.master?.db ?? -120, volume: state.master?.volume ?? 1 }, ...(state.audio ?? [])];
  for (const a of levels) {
    const m = body.querySelector<HTMLElement>(`[data-meter="${CSS.escape(a.id)}"] span`);
    if (m) {
      m.style.width = `${bar(a.db) * 100}%`;
      m.parentElement!.classList.toggle('is-hot', a.db > -6);
    }
    const slider = body.querySelector<HTMLInputElement>(`input[data-id="${CSS.escape(a.id)}"]`);
    if (slider && !pressing && document.activeElement !== slider) slider.value = String(Math.round(a.volume * 100));
    const out = body.querySelector(`[data-dbtext="${CSS.escape(a.id)}"]`);
    if (out && !pressing) out.textContent = fmtDb(a.volume);
  }
  for (const c of state.clips ?? []) {
    const t = body.querySelector(`[data-time="${CSS.escape(c.id)}"]`);
    if (t) t.textContent = `${fmt(c.pos)} / ${fmt(c.dur)}`;
  }
}

/* ---------- input ---------- */

root.addEventListener('click', (e) => {
  const v = document.getElementById('pgm') as HTMLVideoElement | null;
  if (v?.muted && v.srcObject) {
    v.muted = false;
    void v.play().catch(() => undefined);
    say('');
  }
  const el = (e.target as Element).closest<HTMLElement>('button[data-cmd]');
  if (!el) return;
  const t = el.dataset.cmd!;
  const id = el.dataset.id ?? '';
  if (t === 'text') {
    const title = root.querySelector<HTMLInputElement>(`[data-title="${CSS.escape(id)}"]`)?.value ?? '';
    const sub = root.querySelector<HTMLInputElement>(`[data-sub="${CSS.escape(id)}"]`)?.value ?? '';
    send({ t: 'text', id, title, sub });
    (document.activeElement as HTMLElement | null)?.blur();
    say('อัปเดตข้อความแล้ว');
    return;
  }
  if (t === 'transition') return send({ t: 'transition', v: el.dataset.v as 'mix' | 'dip' | 'wipe' });
  if (t === 'ovl') return send({ t: 'ovl', ch: Number(el.dataset.ch) });
  if (t === 'cut' || t === 'auto' || t === 'ftb') return send({ t });
  if (['pvw', 'take', 'graphic', 'mute', 'play', 'restart', 'next'].includes(t)) send({ t, id } as CtlCmd);
});

let lastSend = 0;
root.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.type !== 'range' || !el.dataset.cmd) return;
  const v = Number(el.value) / 100;
  const out = root.querySelector(`[data-dbtext="${CSS.escape(el.dataset.id ?? '')}"]`);
  if (out) out.textContent = fmtDb(v);
  const now = performance.now();
  if (now - lastSend < 50) return;
  lastSend = now;
  send(el.dataset.cmd === 'master' ? { t: 'master', v } : { t: 'volume', id: el.dataset.id!, v });
});
root.addEventListener('change', (e) => {
  // always land on the value the finger stopped at
  const el = e.target as HTMLInputElement;
  if (el.type !== 'range' || !el.dataset.cmd) return;
  const v = Number(el.value) / 100;
  send(el.dataset.cmd === 'master' ? { t: 'master', v } : { t: 'volume', id: el.dataset.id!, v });
});
root.addEventListener('pointerdown', () => {
  pressing = true;
});
const release = () => {
  if (!pressing) return;
  pressing = false;
  // after the click that follows this pointerup has been handled
  if (pending) window.setTimeout(update, 60);
};
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);
root.addEventListener('focusout', () => window.setTimeout(() => pending && update(), 0));
root.addEventListener('keydown', (e) => {
  // Enter in a CG field sends the update
  const el = e.target as HTMLInputElement;
  if (e.key !== 'Enter' || !(el.dataset.title || el.dataset.sub)) return;
  root.querySelector<HTMLButtonElement>(`button[data-cmd="text"][data-id="${CSS.escape(el.dataset.title || el.dataset.sub || '')}"]`)?.click();
});

shell();
if (role && studio) {
  say('กำลังเชื่อมต่อสตูดิโอ…');
  void connect();
}
