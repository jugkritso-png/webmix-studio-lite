// Program Output page (out.html?call=<studio id>): nothing but the Program picture and sound.
// Load it in an OBS Browser Source and start OBS's Virtual Camera to use WebMix as a webcam
// in Zoom / Meet / Teams, or open it on another screen as a clean feed.
import '../design/tokens.css';
import type { MediaConnection, Peer as PeerT } from 'peerjs';
import { peerOptions, signalFromLocation } from './remote';

const q = new URLSearchParams(location.search);
const studio = q.get('call') ?? '';
const video = document.getElementById('pgm') as HTMLVideoElement;
const status = document.getElementById('status')!;
// ?audio=0 keeps this page silent (for a second screen next to the studio)
video.muted = q.get('audio') === '0';

const style = document.createElement('style');
style.textContent = `html,body{margin:0;height:100%;background:var(--card-ground);overflow:hidden}
  video{display:block;width:100%;height:100%;object-fit:contain;background:var(--card-ground)}
  .out__status{position:fixed;left:16px;bottom:16px;margin:0;padding:6px 10px;border-radius:var(--radius-sm);
    background:var(--panel);color:var(--muted);font:500 14px/20px var(--font-sans);cursor:default}
  .out__status:empty{display:none}`;
document.head.append(style);

let peer: PeerT | null = null;
let call: MediaConnection | null = null;
let retry = 0;

function say(msg: string): void {
  status.textContent = msg;
}

async function connect(): Promise<void> {
  if (!studio) return say('ลิงก์นี้ไม่มีรหัสสตูดิโอ ขอลิงก์ใหม่จาก WebMix → เอาต์พุต → กล้องเสมือน');
  const { Peer } = await import('peerjs');
  peer?.destroy();
  const p = new Peer(peerOptions(signalFromLocation()));
  peer = p;
  p.on('open', () => {
    say('กำลังรอภาพจากสตูดิโอ…');
    p.connect(studio, { metadata: { kind: 'output' }, reliable: true });
  });
  p.on('call', (c) => {
    call = c;
    c.answer();
    c.on('stream', (s) => {
      video.srcObject = s;
      void video.play().then(() => say('')).catch(() => say('แตะหน้าจอเพื่อเริ่มเสียง'));
    });
    c.on('close', dropped);
  });
  p.on('error', (err: { type: string }) => {
    say(err.type === 'peer-unavailable' ? 'ไม่พบสตูดิโอ เปิด WebMix ค้างไว้แล้วรอสักครู่' : 'เชื่อมต่อไม่ได้ กำลังลองใหม่…');
    dropped();
  });
}

function dropped(): void {
  call = null;
  window.clearTimeout(retry);
  // studios get reloaded and Wi-Fi blinks: keep trying, an OBS source should heal by itself
  retry = window.setTimeout(() => void connect(), 3000);
}

document.addEventListener('click', () => {
  if (video.paused) void video.play().then(() => say(''));
});

void connect();
