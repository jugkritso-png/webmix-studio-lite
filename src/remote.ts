// Phone cameras and remote guests over WebRTC (PeerJS), like WebMix Pro.
// The studio owns one PeerJS id; cam.html on a phone or laptop calls it with its camera.
// Guests also get the Program picture back with a mix-minus of the audio (they do not hear themselves).
// Without a Stream Gateway this uses the public PeerJS broker (works on most Wi-Fi; mobile data
// behind strict NAT needs the TURN server that a gateway provides).
import type { DataConnection, MediaConnection, Peer as PeerT, PeerOptions } from 'peerjs';
import { isCmd, isRole, ROLES, type CtlCmd, type CtlState, type Role } from './control';
import { publicBase } from './native';

export type RemoteKind = 'phone' | 'guest';
export type Tally = 'pgm' | 'pvw' | 'off';

export interface Signal {
  /** PeerJS server */
  h?: string;
  p?: number;
  s?: 0 | 1;
  pa?: string;
  /** TURN server and short-lived credentials from a gateway */
  th?: string;
  tp?: number;
  u?: string;
  c?: string;
}

export interface Caller {
  peerId: string;
  clientId: string;
  kind: RemoteKind;
  name: string;
}

let PeerClass: typeof PeerT | null = null;
async function loadPeer(): Promise<typeof PeerT> {
  if (!PeerClass) PeerClass = (await import('peerjs')).Peer;
  return PeerClass;
}

export const b64url = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64url = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

/** ?peer=host:port[/path] on the studio page points at a self-hosted PeerJS server */
export function signalFromLocation(): Signal | null {
  const q = new URLSearchParams(location.search);
  const sig = q.get('sig');
  if (sig) {
    try {
      return JSON.parse(unb64url(sig)) as Signal;
    } catch { /* ignore a broken link */ }
  }
  const peer = q.get('peer');
  if (!peer) return null;
  const m = /^([^:/]+)(?::(\d+))?(\/.*)?$/.exec(peer);
  if (!m) return null;
  const local = ['localhost', '127.0.0.1'].includes(m[1]);
  return { h: m[1], p: Number(m[2] ?? (local ? 9000 : 443)), s: local ? 0 : 1, pa: m[3] ?? '/' };
}

export function peerOptions(sig: Signal | null): PeerOptions {
  const o: PeerOptions = { debug: 0 };
  if (sig?.h) Object.assign(o, { host: sig.h, port: sig.p ?? 443, secure: sig.s !== 0, path: sig.pa ?? '/' });
  const ice: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (sig?.th && sig.u && sig.c) {
    const port = sig.tp ?? 3478;
    ice.push({ urls: [`turn:${sig.th}:${port}?transport=udp`, `turn:${sig.th}:${port}?transport=tcp`], username: sig.u, credential: sig.c });
  }
  o.config = { iceServers: ice };
  return o;
}

/** ask a gateway for its PeerJS + TURN details (GET /ice?token=…), as Pro does */
export async function signalFromGateway(gateway: string): Promise<Signal | null> {
  try {
    const u = new URL(gateway);
    u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
    u.pathname = '/ice';
    const res = await fetch(u.toString(), { cache: 'no-store' });
    if (!res.ok) return null;
    const j = await res.json() as { peer?: { host: string; port: number; secure: boolean; path: string }; turn?: { host: string; port: number; username: string; credential: string } };
    const sig: Signal = {};
    if (j.peer) Object.assign(sig, { h: j.peer.host, p: j.peer.port, s: j.peer.secure ? 1 : 0, pa: j.peer.path });
    if (j.turn) Object.assign(sig, { th: j.turn.host, tp: j.turn.port, u: j.turn.username, c: j.turn.credential });
    return Object.keys(sig).length ? sig : null;
  } catch {
    return null;
  }
}

export interface StudioHandlers {
  /** a phone or guest started sending; return the source id to show it under */
  onStream(caller: Caller, stream: MediaStream): void;
  onLeave(caller: Caller): void;
  onStatus(): void;
  /** Program picture + mix-minus audio for a guest identified by clientId */
  returnFeed(clientId: string): MediaStream;
  /** Program picture + full master audio for an output page (OBS virtual camera, another screen) */
  programFeed(): MediaStream;
  /** what a control surface of this role should show now */
  controlState(role: Role): CtlState;
  /** a control surface asked for something its role allows */
  onCommand(role: Role, cmd: CtlCmd): void;
}

/** keep the Program feed sharp: allow a high bitrate and drop frames rather than resolution */
async function boost(call: MediaConnection, kbps: number): Promise<void> {
  const pc = call.peerConnection;
  for (let i = 0; i < 20 && pc.connectionState !== 'connected'; i++) await new Promise((r) => setTimeout(r, 250));
  for (const sender of pc.getSenders()) {
    if (sender.track?.kind !== 'video') continue;
    const p = sender.getParameters();
    if (!p.encodings?.length) p.encodings = [{}];
    p.encodings[0].maxBitrate = kbps * 1000;
    p.degradationPreference = 'maintain-resolution';
    await sender.setParameters(p).catch(() => undefined);
  }
}

/**
 * A page that is closed or loses its network never says goodbye: PeerJS only reports 'close' when
 * the other side hangs up on purpose. Check the connection itself once a second and close the call
 * when it has been gone for a few seconds, then tidy up as for a hang-up
 * (the output count, a phone's card going quiet). Polling, because PeerJS sets up the connection
 * of an outgoing call later and its state events are not always delivered; a call that never
 * connects at all (the page was gone before it answered) is closed after `setupMs`.
 */
function closeWhenGone(call: MediaConnection, onGone: () => void, graceMs = 5000, setupMs = 15000): void {
  const born = Date.now();
  let up = false;
  let since = 0;
  const timer = window.setInterval(() => {
    const st = call.peerConnection?.iceConnectionState;
    if (st === 'connected' || st === 'completed') up = true;
    // a call to a page that went away before it answered never gets past 'new'
    const neverUp = !up && Date.now() - born >= setupMs;
    const lost = st === 'failed' || st === 'disconnected' || st === 'closed';
    if (lost) since ||= Date.now();
    else since = 0;
    if (neverUp || st === 'failed' || (lost && Date.now() - since >= graceMs)) {
      window.clearInterval(timer);
      call.close(); // PeerJS emits 'close' only for a call that had opened, so tidy up directly too
      onGone();
    }
  }, 1000);
  call.on('close', () => window.clearInterval(timer));
}

const ID_KEY = 'webmix-lite.studio-id';
const KEYS_KEY = 'webmix-lite.control-keys';

const newKey = () => {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};

/** one secret per role, kept so control links survive a studio reload; a new one revokes the old link */
function loadKeys(): Record<Role, string> {
  let saved: Partial<Record<Role, string>> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEYS_KEY) ?? '{}') as Partial<Record<Role, string>>;
  } catch { /* private mode or a broken value: start fresh */ }
  const keys = Object.fromEntries(ROLES.map((r) => [r, typeof saved[r] === 'string' && saved[r] ? saved[r] : newKey()])) as Record<Role, string>;
  try {
    localStorage.setItem(KEYS_KEY, JSON.stringify(keys));
  } catch { /* links last until the page is closed */ }
  return keys;
}
/** how long the studio waits for the matching server before saying it cannot reach it */
const BROKER_WAIT_MS = 10_000;

export class Studio {
  peer: PeerT | null = null;
  id = '';
  status: 'offline' | 'connecting' | 'ready' | 'unavailable' = 'offline';
  private conns = new Map<string, DataConnection>();
  private calls = new Map<string, MediaConnection>();
  private tallies = new Map<string, Tally>();
  /** output pages receiving Program, by their PeerJS id */
  private outputs = new Map<string, MediaConnection>();
  /** phones / guests the operator removed: their automatic call-backs are turned away */
  private removed = new Set<string>();
  /** control surfaces by their PeerJS id */
  private controls = new Map<string, { conn: DataConnection; role: Role }>();
  private keys = loadKeys();
  private brokerTimer = 0;
  sig: Signal | null;

  constructor(private h: StudioHandlers, sig: Signal | null) {
    this.sig = sig;
  }

  async start(): Promise<void> {
    if (this.peer && !this.peer.destroyed) return;
    let id: string;
    try {
      id = localStorage.getItem(ID_KEY) ?? '';
      if (!id) {
        id = `webmix-lite-${Math.random().toString(36).slice(2, 8)}`;
        localStorage.setItem(ID_KEY, id);
      }
    } catch {
      id = `webmix-lite-${Math.random().toString(36).slice(2, 8)}`;
    }
    this.create(await loadPeer().catch(() => null), id, 0);
  }

  private create(Peer: typeof PeerT | null, id: string, attempt: number): void {
    if (!Peer) {
      this.status = 'unavailable';
      this.h.onStatus();
      return;
    }
    const peer = new Peer(id, peerOptions(this.sig));
    this.peer = peer;
    this.connecting();
    peer.on('open', (openId) => {
      window.clearTimeout(this.brokerTimer);
      this.id = openId;
      this.status = 'ready';
      this.h.onStatus();
    });
    peer.on('disconnected', () => {
      // keep saying "cannot reach" while it is down; keep trying in the background
      if (this.status !== 'offline') this.connecting();
      window.setTimeout(() => !peer.destroyed && peer.disconnected && peer.reconnect(), 2000);
    });
    peer.on('error', (err: { type: string }) => {
      if (err.type === 'unavailable-id') {
        // after a reload the broker may still hold our id for a moment; then fall back to a fresh one
        peer.destroy();
        window.setTimeout(() => this.create(Peer, attempt < 3 ? id : `webmix-lite-${Math.random().toString(36).slice(2, 8)}`, attempt + 1), 2000);
      } else if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(err.type)) {
        this.status = 'offline';
        this.h.onStatus();
      }
    });
    peer.on('connection', (conn) => {
      const kind = (conn.metadata as { kind?: string } | undefined)?.kind;
      if (kind === 'output') return this.onOutput(peer, conn);
      if (kind === 'control') return this.onControl(peer, conn);
      this.conns.set(conn.peer, conn);
      conn.on('open', () => {
        const t = this.tallies.get(conn.peer);
        if (t) void conn.send({ type: 'tally', state: t });
      });
      conn.on('close', () => this.conns.delete(conn.peer));
    });
    peer.on('call', (call) => this.onCall(call));
  }

  /** waiting for the matching server; if it does not answer in time, say so instead of spinning */
  private connecting(): void {
    this.status = 'connecting';
    this.h.onStatus();
    window.clearTimeout(this.brokerTimer);
    this.brokerTimer = window.setTimeout(() => {
      // 'open', a new peer and destroy() all clear this timer, so only the status needs checking
      if (this.status !== 'connecting') return;
      this.status = 'offline';
      this.h.onStatus();
    }, BROKER_WAIT_MS);
  }

  /** an output page asked for Program: call it back with the picture and the master audio */
  private onOutput(peer: PeerT, conn: DataConnection): void {
    const send = () => {
      this.outputs.get(conn.peer)?.close();
      const call = peer.call(conn.peer, this.h.programFeed(), { metadata: { kind: 'program' } });
      this.outputs.set(conn.peer, call);
      void boost(call, 12_000);
      const gone = () => {
        if (this.outputs.get(conn.peer) === call) this.outputs.delete(conn.peer);
        this.h.onStatus();
      };
      call.on('close', gone);
      closeWhenGone(call, gone);
      this.h.onStatus();
    };
    conn.on('open', send);
    conn.on('close', () => {
      this.outputs.get(conn.peer)?.close();
      this.outputs.delete(conn.peer);
      this.h.onStatus();
    });
  }

  /** a control surface: check its role's key, send it the state, run what its role may do */
  private onControl(peer: PeerT, conn: DataConnection): void {
    const md = conn.metadata as { role?: unknown; key?: unknown };
    const role = md.role;
    if (!isRole(role) || md.key !== this.keys[role]) {
      conn.on('open', () => {
        void conn.send({ t: 'denied' });
        window.setTimeout(() => conn.close(), 500);
      });
      return;
    }
    this.controls.set(conn.peer, { conn, role });
    conn.on('open', () => {
      void conn.send(this.h.controlState(role));
      this.h.onStatus();
    });
    conn.on('data', (d) => {
      if (isCmd(role, d)) this.h.onCommand(role, d);
    });
    conn.on('close', () => {
      this.controls.delete(conn.peer);
      this.h.onStatus();
    });
    // the program monitor also gets the picture and sound
    if (role === 'program') this.onOutput(peer, conn);
  }

  /** send every connected control surface the state for its role */
  pushControl(): void {
    for (const { conn, role } of this.controls.values()) if (conn.open) void conn.send(this.h.controlState(role));
  }

  controlCount(role: Role): number {
    let n = 0;
    for (const c of this.controls.values()) if (c.role === role && c.conn.open) n++;
    return n;
  }

  get hasControls(): boolean {
    return this.controls.size > 0;
  }

  controlLink(role: Role): string {
    const u = new URL('ctl.html', publicBase());
    u.searchParams.set('call', this.id);
    u.searchParams.set('role', role);
    u.searchParams.set('key', this.keys[role]);
    if (this.sig) u.searchParams.set('sig', b64url(JSON.stringify(this.sig)));
    return u.toString();
  }

  /** make a new link for a role: devices holding the old one are disconnected */
  revokeControl(role: Role): void {
    this.keys[role] = newKey();
    try {
      localStorage.setItem(KEYS_KEY, JSON.stringify(this.keys));
    } catch { /* kept for this session */ }
    for (const [id, c] of this.controls) {
      if (c.role !== role) continue;
      if (c.conn.open) void c.conn.send({ t: 'denied' });
      window.setTimeout(() => c.conn.close(), 300);
      this.controls.delete(id);
    }
    this.h.onStatus();
  }

  get outputCount(): number {
    return this.outputs.size;
  }

  /** the page OBS (or any screen) opens to receive Program */
  outputLink(): string {
    const u = new URL('out.html', publicBase());
    u.searchParams.set('call', this.id);
    if (this.sig) u.searchParams.set('sig', b64url(JSON.stringify(this.sig)));
    return u.toString();
  }

  private onCall(call: MediaConnection): void {
    const md = (call.metadata ?? {}) as { kind?: string; name?: string; clientId?: string; retry?: boolean };
    const caller: Caller = {
      peerId: call.peer,
      clientId: String(md.clientId || call.peer).slice(0, 64),
      kind: md.kind === 'guest' ? 'guest' : 'phone',
      name: String(md.name || '').slice(0, 40),
    };
    if (this.removed.has(caller.clientId)) {
      // an automatic call-back from a camera the operator removed: turn it away;
      // the person pressing Connect again is a deliberate rejoin
      if (md.retry) return void call.close();
      this.removed.delete(caller.clientId);
    }
    this.calls.get(caller.clientId)?.close();
    this.calls.set(caller.clientId, call);
    if (caller.kind === 'guest') call.answer(this.h.returnFeed(caller.clientId));
    else call.answer();
    let got = false;
    call.on('stream', (stream) => {
      if (got) return; // PeerJS can fire once per track
      got = true;
      this.h.onStream(caller, stream);
    });
    const gone = () => {
      if (this.calls.get(caller.clientId) === call) {
        this.calls.delete(caller.clientId);
        this.h.onLeave(caller);
      }
    };
    call.on('close', gone);
    closeWhenGone(call, gone);
  }

  link(kind: RemoteKind, name = ''): string {
    // the Android app has no public address: phones and guests use the web version's page
    const u = new URL('cam.html', publicBase());
    u.searchParams.set('call', this.id);
    if (kind === 'guest') {
      u.searchParams.set('guest', '1');
      if (name) u.searchParams.set('name', name);
    }
    if (this.sig) u.searchParams.set('sig', b64url(JSON.stringify(this.sig)));
    return u.toString();
  }

  /** tell a phone / guest whether it is on air (red), in preview (green) or neither */
  tally(peerId: string, state: Tally): void {
    if (this.tallies.get(peerId) === state) return;
    this.tallies.set(peerId, state);
    const conn = this.conns.get(peerId);
    if (conn?.open) void conn.send({ type: 'tally', state });
  }

  /** the operator removed a phone / guest: end its call and tell it to stop calling back */
  remove(clientId: string): void {
    this.removed.add(clientId);
    const call = this.calls.get(clientId);
    if (!call) return;
    const conn = this.conns.get(call.peer);
    if (conn?.open) void conn.send({ type: 'removed' });
    call.close();
  }

  destroy(): void {
    window.clearTimeout(this.brokerTimer);
    this.peer?.destroy();
    this.peer = null;
    this.status = 'offline';
  }
}
