// Control surfaces: another phone, tablet or laptop runs one job of the studio
// (switcher, sound, CG, insert, program monitor) over a PeerJS data channel.
// Shared by the studio (main.ts / remote.ts) and the control page (ctl.ts).

export const ROLES = ['switcher', 'audio', 'cg', 'insert', 'program'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_INFO: Record<Role, { name: string; what: string }> = {
  switcher: { name: 'Switcher', what: 'เลือก PVW / PGM, CUT, AUTO, FTB และทรานซิชัน' },
  audio: { name: 'Sound', what: 'เฟดเดอร์ ปิดเสียง และมิเตอร์ของทุกช่อง รวมถึง Master' },
  cg: { name: 'CG', what: 'กราฟิกและข้อความ: ขึ้น / ลง Overlay และแก้ข้อความสด' },
  insert: { name: 'Insert', what: 'คลิปวิดีโอและเพลย์ลิสต์: คิวขึ้น PVW, TAKE, เล่น / หยุด' },
  program: { name: 'Program', what: 'จอ Program พร้อมเสียง สำหรับมอนิเตอร์หรือจอในฉาก' },
};

export interface CtlSource {
  id: string;
  name: string;
  kind: string;
  /** number key on the studio (1-9), 0 when it has none */
  n: number;
  pgm: boolean;
  pvw: boolean;
  /** overlay channel (0-based), -1 when not a graphic */
  ch: number;
  on: boolean;
}

export interface CtlAudio { id: string; name: string; volume: number; muted: boolean; db: number }
export interface CtlText { id: string; name: string; kind: string; style: string; title: string; sub: string; ch: number; on: boolean }
export interface CtlClip { id: string; name: string; kind: string; playing: boolean; pos: number; dur: number; index: number; count: number; pgm: boolean; pvw: boolean }

/** what the studio tells a control surface; each role gets only the parts it shows */
export interface CtlState {
  t: 'state';
  role: Role;
  project: string;
  pgmName: string;
  pvwName: string;
  live: boolean;
  rec: boolean;
  sources?: CtlSource[];
  transition?: string;
  inTransition?: boolean;
  ftb?: boolean;
  overlays?: { name: string; on: boolean }[];
  audio?: CtlAudio[];
  master?: { volume: number; db: number };
  texts?: CtlText[];
  clips?: CtlClip[];
}

export type CtlCmd =
  | { t: 'pvw'; id: string }
  | { t: 'take'; id: string }
  | { t: 'cut' }
  | { t: 'auto' }
  | { t: 'ftb' }
  | { t: 'transition'; v: 'mix' | 'dip' | 'wipe' }
  | { t: 'ovl'; ch: number }
  | { t: 'graphic'; id: string }
  | { t: 'text'; id: string; title: string; sub: string }
  | { t: 'volume'; id: string; v: number }
  | { t: 'mute'; id: string }
  | { t: 'master'; v: number }
  | { t: 'play'; id: string }
  | { t: 'restart'; id: string }
  | { t: 'next'; id: string };

/** which commands each role may send: a CG link cannot cut cameras, a Sound link cannot take clips */
export const ALLOWED: Record<Role, readonly CtlCmd['t'][]> = {
  switcher: ['pvw', 'take', 'cut', 'auto', 'ftb', 'transition', 'ovl'],
  audio: ['volume', 'mute', 'master'],
  cg: ['graphic', 'text', 'ovl'],
  insert: ['pvw', 'take', 'cut', 'auto', 'play', 'restart', 'next'],
  program: [],
};

export function isCmd(role: Role, x: unknown): x is CtlCmd {
  const t = (x as { t?: unknown } | null)?.t;
  return typeof t === 'string' && (ALLOWED[role] as readonly string[]).includes(t);
}

export const isRole = (x: unknown): x is Role => typeof x === 'string' && (ROLES as readonly string[]).includes(x);
