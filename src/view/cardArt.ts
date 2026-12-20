import { CARD_BY_ID } from '../rules/cards';
import type { CardDef, CardKind, Deck } from '../rules/types';
import { HEROES, HERO_BY_ID, heroKey, type HeroLook, type HeroPick } from './heroes';
import { ORIGINS } from '../rules/origins';

// Procedural comic-style card faces, drawn once per card definition and shared
// by the 3D table (CanvasTexture) and the DOM hand (data URL).

export const CARD_W = 360;
export const CARD_H = 504;

/** 90s comic lettering: display title face + hand-lettered caps (both SIL OFL, self-hosted). */
export const TITLE_FONT = '"Bangers", Impact, "Arial Black", sans-serif';
export const BODY_FONT = '"Comic Neue", "Comic Sans MS", "Segoe UI", sans-serif';
const PAPER = '#fff8e1';
const CAPTION = '#ffe14d';

export const PALETTE = {
  alarm: { base: '#c8162f', mid: '#ff4a3d', accent: '#ffd23a', ink: '#ffffff', glow: '#ffe7a0' },
  arsenal: { base: '#1452c8', mid: '#3d9cff', accent: '#ffd23a', ink: '#ffffff', glow: '#d8f1ff' },
  gold: '#ffd23a',
  night: '#101828',
};

const KIND_LABEL: Record<CardKind, string> = {
  villain: 'SUPERVILLAIN',
  enhancer: 'VILLAIN MODIFIER',
  trap: 'TRAP',
  wandering: 'REINFORCEMENTS',
  unit: 'UNIT',
  teamup: 'TEAM-UP',
  power: 'SUPERPOWER',
  ally: 'ALLY',
  item: 'EQUIPMENT',
  oneshot: 'ONE-SHOT',
  levelup: 'RANK UP',
};

const SLOT_LABEL: Record<string, string> = {
  head: 'HEAD',
  body: 'SUIT',
  feet: 'FEET',
  hand1: '1 HAND',
  hand2: '2 HANDS',
  ride: 'VEHICLE',
  none: 'GEAR',
};

export function kindLabel(d: CardDef): string {
  if (d.kind === 'item' && d.slot) return `${KIND_LABEL.item} · ${SLOT_LABEL[d.slot]}`;
  if (d.id === 'b_rift') return 'BOSS · FINAL SHOWDOWN';
  return KIND_LABEL[d.kind];
}

function badgeValue(d: CardDef): string | null {
  if (d.bonus !== undefined && d.bonus !== 0) return `+${d.bonus}`;
  if (d.kind === 'power') return `R${d.rank}`;
  return null;
}

function halftone(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = color;
  const step = 11;
  for (let yy = y; yy < y + h + step; yy += step) {
    for (let xx = x; xx < x + w + step; xx += step) {
      const off = ((yy - y) / step) % 2 ? step / 2 : 0;
      const t = (xx - x) / w;
      const r = 0.6 + 3.4 * t * t;
      ctx.beginPath();
      ctx.arc(xx + off, yy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Word-wrap text; with measureOnly, returns whether it fits without drawing. */
function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lineH: number, maxLines: number, measureOnly = false, draw = (l: string, lx: number, ly: number) => ctx.fillText(l, lx, ly)): boolean {
  const words = text.split(' ');
  let line = '';
  let lines = 0;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      if (!measureOnly) draw(line, x, y + lines * lineH);
      lines++;
      line = w;
      if (lines >= maxLines) return false;
    } else line = test;
  }
  if (line) {
    if (lines >= maxLines) return false;
    if (!measureOnly) draw(line, x, y + lines * lineH);
  }
  return true;
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, maxW: number, start: number, weight = 800, family = TITLE_FONT): number {
  let size = start;
  ctx.font = `${weight} ${size}px ${family}`;
  while (ctx.measureText(text).width > maxW && size > 12) {
    size -= 1;
    ctx.font = `${weight} ${size}px ${family}`;
  }
  return size;
}

/** Comic lettering: offset ink shadow, thick ink outline, then fill. Uses the current font. */
function inkText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string, outline: number, shadow: number): void {
  ctx.lineJoin = 'round';
  ctx.lineWidth = outline;
  ctx.strokeStyle = PALETTE.night;
  ctx.fillStyle = PALETTE.night;
  if (shadow) {
    ctx.strokeText(text, x + shadow, y + shadow);
    ctx.fillText(text, x + shadow, y + shadow);
  }
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

/** Jagged sound-effect burst with an ink outline. */
function burst(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number, points: number, fill: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? inner : outer * (0.92 + 0.08 * Math.sin(i * 2.3));
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fillStyle = PALETTE.night;
  ctx.translate(3, 3);
  ctx.fill();
  ctx.translate(-3, -3);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = PALETTE.night;
  ctx.stroke();
  ctx.restore();
}

/** Even Ben-Day dot screen (90s print look). */
function benDay(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, step: number, r: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = color;
  for (let yy = y; yy < y + h + step; yy += step) {
    const off = ((yy - y) / step) % 2 ? step / 2 : 0;
    for (let xx = x; xx < x + w + step; xx += step) {
      ctx.beginPath();
      ctx.arc(xx + off, yy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Simple vector emblem per card kind, drawn centered in the art window. */
function emblem(ctx: CanvasRenderingContext2D, d: CardDef, cx: number, cy: number, s: number, color: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  switch (d.kind) {
    case 'villain': // angular mask with eye slits
      ctx.moveTo(-60, -30);
      ctx.lineTo(0, -50);
      ctx.lineTo(60, -30);
      ctx.lineTo(48, 30);
      ctx.lineTo(0, 58);
      ctx.lineTo(-48, 30);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.moveTo(-42, -10);
      ctx.lineTo(-10, 2);
      ctx.lineTo(-38, 10);
      ctx.closePath();
      ctx.moveTo(42, -10);
      ctx.lineTo(10, 2);
      ctx.lineTo(38, 10);
      ctx.closePath();
      ctx.fill();
      break;
    case 'item': // shield
      ctx.moveTo(0, -56);
      ctx.lineTo(50, -38);
      ctx.quadraticCurveTo(48, 30, 0, 58);
      ctx.quadraticCurveTo(-48, 30, -50, -38);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -36);
      ctx.lineTo(10, -6);
      ctx.lineTo(34, -6);
      ctx.lineTo(14, 10);
      ctx.lineTo(22, 36);
      ctx.lineTo(0, 20);
      ctx.lineTo(-22, 36);
      ctx.lineTo(-14, 10);
      ctx.lineTo(-34, -6);
      ctx.lineTo(-10, -6);
      ctx.closePath();
      ctx.fill();
      break;
    case 'ally': // hero bust with cape
      ctx.arc(0, -26, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-52, 58);
      ctx.quadraticCurveTo(-40, 2, 0, 2);
      ctx.quadraticCurveTo(40, 2, 52, 58);
      ctx.closePath();
      ctx.fill();
      break;
    case 'power': // lightning bolt
      ctx.moveTo(14, -60);
      ctx.lineTo(-34, 6);
      ctx.lineTo(-4, 6);
      ctx.lineTo(-18, 60);
      ctx.lineTo(36, -12);
      ctx.lineTo(4, -12);
      ctx.closePath();
      ctx.fill();
      break;
    case 'trap': // warning triangle
      ctx.moveTo(0, -56);
      ctx.lineTo(58, 48);
      ctx.lineTo(-58, 48);
      ctx.closePath();
      ctx.stroke();
      ctx.fillRect(-5, -20, 10, 40);
      ctx.fillRect(-5, 28, 10, 10);
      break;
    case 'enhancer': // up chevrons
      for (const y of [-20, 16]) {
        ctx.moveTo(-46, y + 24);
        ctx.lineTo(0, y - 18);
        ctx.lineTo(46, y + 24);
      }
      ctx.lineWidth = 14;
      ctx.stroke();
      break;
    case 'oneshot': // burst
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const r = i % 2 ? 26 : 60;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      break;
    case 'levelup': // star
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 ? 24 : 58;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      break;
    case 'unit': // chevron badge
      ctx.moveTo(-50, -40);
      ctx.lineTo(50, -40);
      ctx.lineTo(50, 20);
      ctx.lineTo(0, 56);
      ctx.lineTo(-50, 20);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-30, -6);
      ctx.lineTo(0, 16);
      ctx.lineTo(30, -6);
      ctx.lineWidth = 12;
      ctx.stroke();
      break;
    case 'teamup': // two linked rings
      ctx.lineWidth = 15;
      for (const dx of [-28, 28]) {
        ctx.moveTo(dx + 40, 0);
        ctx.arc(dx, 0, 40, 0, Math.PI * 2);
      }
      ctx.stroke();
      break;
    case 'wandering': // two masks
      for (const dx of [-26, 26]) {
        ctx.moveTo(dx - 34, -20);
        ctx.lineTo(dx, -36);
        ctx.lineTo(dx + 34, -20);
        ctx.lineTo(dx + 26, 24);
        ctx.lineTo(dx, 42);
        ctx.lineTo(dx - 26, 24);
        ctx.closePath();
      }
      ctx.fill();
      break;
  }
  ctx.restore();
}

function footer(d: CardDef): string {
  if (d.gold) return `${d.gold} GOLD`;
  return '';
}

const faceCache = new Map<string, HTMLCanvasElement>();
/** Canvas pixels per card unit while a face is painted: 1 on the table, 2 for the close-up. */
let detail = 1;

function faceCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = CARD_W * detail;
  c.height = CARD_H * detail;
  const ctx = c.getContext('2d')!;
  ctx.scale(detail, detail);
  return [c, ctx];
}

/** Paint a face at double detail, for reading up close. */
export function closeUp(paint: () => HTMLCanvasElement): HTMLCanvasElement {
  detail = 2;
  try {
    return paint();
  } finally {
    detail = 1;
  }
}

/**
 * Painted card illustrations (public/cards/<id>.webp, portrait 480 px wide).
 * `focus` is the vertical centre of the landscape crop as a fraction of the picture height,
 * chosen per card so faces and the key prop stay inside the art panel.
 */
const ART_FOCUS: Record<string, number> = {
  v_preman: 0.3,
  v_penyelundup: 0.33,
  v_penembak: 0.36,
  v_drone: 0.42,
  v_static: 0.3,
  v_ironclad: 0.3,
  v_null: 0.3,
  v_mesin: 0.34,
  v_kaiju: 0.32,
  v_lastri: 0.27,
  // allies (owner batch 3); the ones not yet in the deck load once their card exists
  a_keystone: 0.3,
  a_echo9: 0.3,
  a_rivet: 0.3,
  a_talia: 0.28,
  a_relay: 0.32,
  a_undertow: 0.3,
  a_patch: 0.3,
  a_hale: 0.28,
  a_vox: 0.3,
  a_ghost: 0.3,
  a_torque: 0.34,
  a_rook: 0.36,
  a_kade: 0.3,
  a_callout: 0.3,
  a_murmur: 0.3,
  a_permafrost: 0.3,
  i_topeng: 0.42,
  i_helm: 0.45,
  i_kevlar: 0.36,
  i_exo: 0.38,
  i_boots: 0.47,
  i_gauntlet: 0.42,
  i_drone: 0.42,
  i_ion: 0.45,
  o_flash: 0.47,
  o_stim: 0.45,
  o_asap: 0.38,
  // M3 equipment and one-shots (owner batch, 2026-12-18)
  i_goggles: 0.42,
  i_stealth: 0.4,
  i_jet: 0.45,
  i_grapple: 0.42,
  i_shield: 0.45,
  i_baton: 0.4,
  i_arc: 0.45,
  i_comms: 0.45,
  i_bike: 0.5,
  i_van: 0.55,
  i_jetski: 0.47,
  i_cruiser: 0.54,
  o_overcharge: 0.5,
  o_freeze: 0.5,
  o_medkit: 0.45,
  // M3 supervillains (owner batch, 2026-12-18)
  v_vandal: 0.3,
  v_fixer: 0.26,
  v_driver: 0.38,
  v_hacker: 0.28,
  v_brute: 0.28,
  v_cloud: 0.38,
  v_baron: 0.27,
  v_rot: 0.3,
  v_fault: 0.3,
  v_sentinel: 0.3,
  v_gridlock: 0.35,
  v_magnet: 0.3,
  v_flyer: 0.3,
  v_blade: 0.3,
  v_ember: 0.3,
  v_mask: 0.3,
  v_mind: 0.3,
  b_rift: 0.3,
  v_stalker: 0.3,
  v_airwave: 0.3,
  o_decoy: 0.42,
  u_rescue: 0.42,
  u_strike: 0.5,
  u_support: 0.38,
  u_recon: 0.38,
  e_rookie: 0.375,
  e_live: 0.4,
  e_terluka: 0.405,
  e_overdrive: 0.45,
  e_bersenjata: 0.45,
  t_bocor: 0.47,
  t_wipe: 0.36,
  t_sabotase: 0.36,
  t_pickpocket: 0.4,
  t_emp: 0.34,
  t_visor: 0.41,
  t_unmask: 0.33,
  t_disband: 0.48,
  t_glue: 0.62,
  p_phase: 0.42,
  p_sonic: 0.5,
  p_field: 0.55,
  p_kuat: 0.4,
  p_ledakan: 0.47,
  p_tk: 0.6,
  p_kilat: 0.42,
  w_bala: 0.42,
  w_bala2: 0.43,
  l_liputan: 0.5,
  l_bus: 0.45,
  l_clip: 0.4,
  l_medal: 0.7,
  l_steal: 0.42,
  m_teamup: 0.5,
  m_teamup2: 0.5,
  t_blackout: 0.46,
  t_faith: 0.45,
  t_collapse: 0.42,
  p_flight: 0.34,
  p_senses: 0.47,
  p_healing: 0.44,
  p_optic: 0.43,
  p_telepathy: 0.42,
  p_elemental: 0.38,
  p_absorb: 0.43,
};
const artImages = new Map<string, HTMLImageElement>();

/** A picture by name: a card id, `hero:<key>` or `back:<deck>`. */
type ArtKey = string;
const artJobs = new Map<ArtKey, Promise<void>>();
let onLateArt: (defId: string) => void = () => undefined;

/** Called when a card that was already painted with its emblem gets its picture. */
export function setLateArtHandler(fn: (defId: string) => void): void {
  onLateArt = fn;
}

function fetchArt(key: ArtKey, priority: 'high' | 'low'): Promise<void> {
  let job = artJobs.get(key);
  if (job) return job;
  const [kind, name] = key.includes(':') ? (key.split(':') as ['hero' | 'back', string]) : (['card', key] as const);
  if (kind === 'card' && !(name in ART_FOCUS)) return Promise.resolve(); // drawn by code
  const folder = { card: 'cards', hero: 'heroes', back: 'backs' }[kind];
  const img = new Image();
  img.fetchPriority = priority;
  img.src = `${import.meta.env.BASE_URL}${folder}/${name}.webp`;
  job = img.decode().then(
    () => {
      if (kind === 'hero') heroImages.set(name, img);
      else if (kind === 'back') backImages.set(name as Deck, img);
      else {
        artImages.set(name, img);
        const painted = [...faceCache.keys()].filter((k) => k.startsWith(`${name}:`));
        painted.forEach((k) => faceCache.delete(k));
        urlCache.delete(name);
        if (painted.length) onLateArt(name);
      }
    },
    () => console.warn('Picture missing, a drawn one stands in:', img.src),
  );
  artJobs.set(key, job);
  return job;
}

/** The last request that could not wait: background fetches stand aside for it. */
let urgent: Promise<void> = Promise.resolve();

/** Fetch these pictures ahead of the rest. A missing one settles at once. */
export async function wantArt(keys: ArtKey[], onProgress: (part: number) => void = () => undefined): Promise<void> {
  let done = 0;
  const job = Promise.all(keys.map((k) => fetchArt(k, 'high').then(() => onProgress(++done / keys.length)))).then(() => undefined);
  urgent = job;
  await job;
}

/** True when every one of these pictures is ready to paint. */
export function hasArt(keys: ArtKey[]): boolean {
  return keys.every((k) => !(k in ART_FOCUS) || artImages.has(k)) && keys.every((k) => !k.startsWith('hero:') || heroImages.has(k.slice(5)));
}

let allArt: Promise<void> | null = null;

/** Every other picture, a few at a time, while the title screen is read. */
export function loadRemainingArt(): Promise<void> {
  allArt ??= (async () => {
    const heroes = HEROES.flatMap(({ id }) => (['m', 'f'] as HeroLook[]).map((look) => `hero:${heroKey({ id, look })}`));
    const queue = [...heroes, ...Object.keys(ART_FOCUS).filter((id) => id in CARD_BY_ID)];
    const lane = async () => {
      for (let k = queue.shift(); k !== undefined; k = queue.shift()) {
        await fetchArt(k, 'low');
        await urgent;
      }
    };
    await Promise.all(Array.from({ length: 4 }, lane));
  })();
  return allArt;
}

const backImages = new Map<Deck, HTMLImageElement>();

const heroImages = new Map<string, HTMLImageElement>();

export function heroArtLoaded(): string[] {
  return [...heroImages.keys()];
}

export const BOARD = { w: 480, h: 360 };
/** Centre of a Rank circle on the player board: two rows of five. */
export function rankSpot(rank: number): { x: number; y: number } {
  return { x: 60 + ((rank - 1) % 5) * 90, y: rank <= 5 ? 256 : 316 };
}

/**
 * Player board: portrait, candidate, sex and ability above, the Rank track below. The hero side is in
 * full colour; the secret-identity side is a faded file. With `rank`, a red marker lies on that circle.
 */
export function heroBoard(pick: HeroPick, side: 'hero' | 'civilian', rank = 0): HTMLCanvasElement {
  const scale = detail === 2 ? 2 : 1.6;
  const key = `board:${heroKey(pick)}:${side}:${rank}:${scale}`;
  const cached = faceCache.get(key);
  if (cached) return cached;
  const h = HERO_BY_ID[pick.id];
  const o = ORIGINS[pick.id];
  const civ = side === 'civilian';
  const { w: W, h: H } = BOARD;
  const c = document.createElement('canvas');
  c.width = W * scale;
  c.height = H * scale;
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  const base = civ ? '#3f4a5c' : h.color.base;
  const mid = civ ? '#8a93a3' : h.color.mid;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Rank track: the hero's colour with speed lines
  const top = 218;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(8, top, W - 16, H - top - 8, [0, 0, 12, 12]);
  ctx.clip();
  const g = ctx.createRadialGradient(W / 2, 286, 30, W / 2, 286, 280);
  g.addColorStop(0, mid);
  g.addColorStop(1, base);
  ctx.fillStyle = g;
  ctx.fillRect(0, top, W, H);
  ctx.fillStyle = 'rgba(8,12,32,0.28)';
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2, half = 0.006 + 0.004 * ((i * 7) % 4), r = 150 + ((i * 37) % 70);
    ctx.beginPath();
    ctx.moveTo(W / 2 + Math.cos(a) * r, 286 + Math.sin(a) * r * 0.5);
    ctx.lineTo(W / 2 + Math.cos(a - half) * 420, 286 + Math.sin(a - half) * 420);
    ctx.lineTo(W / 2 + Math.cos(a + half) * 420, 286 + Math.sin(a + half) * 420);
    ctx.fill();
  }
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let r = 1; r <= 10; r++) {
    const { x, y } = rankSpot(r);
    ctx.beginPath();
    ctx.arc(x, y, 26, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.font = `400 34px ${TITLE_FONT}`;
    ctx.fillStyle = base;
    ctx.fillText(String(r), x - 1, y + 2);
  }
  if (rank) {
    const { x, y } = rankSpot(rank);
    const gem = ctx.createRadialGradient(x - 8, y - 10, 3, x, y, 32);
    gem.addColorStop(0, 'rgba(255,170,140,0.6)');
    gem.addColorStop(0.6, 'rgba(255,70,40,0.6)');
    gem.addColorStop(1, 'rgba(170,16,10,0.85)');
    ctx.beginPath();
    ctx.arc(x, y, 31, 0, Math.PI * 2);
    ctx.fillStyle = gem;
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,6,6,0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = PALETTE.night; // the number shows through the marker
    ctx.fillText(String(rank), x - 1, y + 2);
  }

  // portrait with a slanted right edge
  const img = heroImages.get(heroKey(pick));
  const photo = () => {
    ctx.beginPath();
    ctx.moveTo(8, 20);
    ctx.arcTo(8, 8, 20, 8, 12);
    ctx.lineTo(206, 8);
    ctx.lineTo(206, 176);
    ctx.lineTo(168, top);
    ctx.lineTo(8, top);
    ctx.closePath();
  };
  ctx.save();
  photo();
  ctx.clip();
  ctx.fillStyle = mid;
  ctx.fillRect(0, 0, 210, top);
  if (img) {
    if (civ) ctx.filter = 'grayscale(1) sepia(0.35) contrast(1.05) brightness(1.05)';
    const sw = img.naturalWidth * 0.62;
    ctx.drawImage(img, img.naturalWidth * 0.19, img.naturalHeight * 0.055, sw, (sw * (top - 8)) / 198, 8, 8, 198, top - 8);
    ctx.filter = 'none';
  }
  if (civ) {
    ctx.translate(104, 168);
    ctx.rotate(-0.2);
    ctx.font = `400 30px ${TITLE_FONT}`;
    ctx.strokeStyle = ctx.fillStyle = '#e8283c';
    ctx.lineWidth = 4;
    ctx.strokeRect(-76, -20, 152, 40);
    ctx.fillText('CLASSIFIED', 0, 2);
  }
  ctx.restore();
  ctx.strokeStyle = PALETTE.night;
  ctx.lineWidth = 3;
  photo();
  ctx.stroke();
  // HOC seal
  const seal = (r: number, color: string) => {
    ctx.beginPath();
    ctx.arc(36, 188, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  seal(25, '#ffffff');
  seal(23, PALETTE.night);
  seal(20, civ ? '#8a93a3' : PALETTE.gold);
  seal(18, PALETTE.night);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = `400 16px ${TITLE_FONT}`;
  ctx.fillText('HOC', 35, 192);
  ctx.font = `700 11px ${BODY_FONT}`;
  ctx.fillText('★', 36, 178);

  // file data
  const x = 218, w = W - x - 16;
  ctx.fillStyle = '#e9edf4';
  ctx.fillRect(208, 8, W - 216, 178);
  ctx.fillStyle = PALETTE.night;
  ctx.fillRect(x, 16, w - 24, 34);
  ctx.textAlign = 'center';
  fitFont(ctx, h.title.toUpperCase(), w - 40, 27, 400, TITLE_FONT);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(h.title.toUpperCase(), x + (w - 24) / 2, 34);
  ctx.fillStyle = PALETTE.night;
  for (let i = 0, y = 16; y < 58; i++) {
    const bar = [2, 1, 3, 1, 2, 2, 1][i % 7]; // barcode down the edge
    ctx.fillRect(W - 32, y, 14, bar);
    y += bar + 2;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const field = (label: string, value: string, fx: number, fy: number) => {
    ctx.font = `700 12px ${BODY_FONT}`;
    ctx.fillStyle = '#6a7488';
    ctx.fillText(label, fx, fy);
    ctx.font = `700 17px ${BODY_FONT}`;
    ctx.fillStyle = PALETTE.night;
    ctx.fillText(value, fx, fy + 14);
  };
  field('Classification:', `CANDIDATE ${h.letter}`, x, 60);
  field('Sex:', pick.look === 'm' ? 'MALE' : 'FEMALE', x + 150, 60);
  ctx.font = `700 12px ${BODY_FONT}`;
  ctx.fillStyle = '#6a7488';
  ctx.fillText('Special ability:', x, 98);
  fitFont(ctx, o.ability.toUpperCase(), w, 22, 400, TITLE_FONT);
  ctx.fillStyle = civ ? '#3f4a5c' : base;
  ctx.fillText(o.ability.toUpperCase(), x, 112);
  const text = fitLines(ctx, o.text, w, 15, 3);
  ctx.font = text.font;
  ctx.fillStyle = PALETTE.night;
  text.lines.forEach((l, i) => ctx.fillText(l, x, 136 + i * text.step));

  // strip between the file and the track
  ctx.beginPath();
  ctx.moveTo(203, 184);
  ctx.lineTo(W - 8, 184);
  ctx.lineTo(W - 8, top + 1);
  ctx.lineTo(172, top + 1);
  ctx.closePath();
  ctx.fillStyle = PALETTE.night;
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const strip = civ ? 'SECRET IDENTITY · NO TRAPS, +1 ESCAPE, -1 COMBAT' : 'HERO RANK · HERO MODE +1 COMBAT';
  fitFont(ctx, strip, 250, 21, 400, TITLE_FONT);
  ctx.fillStyle = civ ? '#ffffff' : PALETTE.gold;
  ctx.fillText(strip, 330, 202);
  faceCache.set(key, c);
  return c;
}

export function cardArtLoaded(): string[] {
  return [...artImages.keys()];
}

function drawArt(ctx: CanvasRenderingContext2D, img: HTMLImageElement, focus: number, x: number, y: number, w: number, h: number): void {
  const sw = img.naturalWidth;
  const sh = Math.min(img.naturalHeight, (sw * h) / w);
  const sy = Math.max(0, Math.min(img.naturalHeight - sh, img.naturalHeight * focus - sh / 2));
  ctx.drawImage(img, 0, sy, sw, sh, x, y, w, h);
}
const backCache = new Map<Deck, HTMLCanvasElement>();
const urlCache = new Map<string, string>();

export function cardFace(defId: string): HTMLCanvasElement {
  const key = `${defId}:${detail}`;
  const cached = faceCache.get(key);
  if (cached) return cached;
  const d = CARD_BY_ID[defId];
  const unitArt = d.kind === 'unit' ? artImages.get(d.id) : undefined;
  if (unitArt) {
    const uc = unitFace(d, unitArt);
    faceCache.set(key, uc);
    return uc;
  }
  if (d.kind === 'villain') {
    const vc = villainFace(d);
    faceCache.set(key, vc);
    return vc;
  }
  if (d.kind === 'ally' || d.kind === 'item' || d.kind === 'oneshot' || d.kind === 'levelup' || d.kind === 'power' || d.kind === 'teamup' || d.kind === 'trap' || d.kind === 'wandering' || d.kind === 'enhancer') {
    const draw = d.kind === 'oneshot' ? oneShotFace : d.kind === 'levelup' ? rankUpFace : d.kind === 'power' ? powerFace : d.kind === 'teamup' ? teamUpFace : d.kind === 'trap' ? trapFace : d.kind === 'wandering' ? backupFace : d.kind === 'enhancer' ? modifierFace : gearFace;
    const ac = draw(d);
    faceCache.set(key, ac);
    return ac;
  }
  const pal = PALETTE[d.deck];
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';

  // newsprint border + inked body with Ben-Day dots
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const g = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  g.addColorStop(0, pal.mid);
  g.addColorStop(1, pal.base);
  ctx.fillStyle = g;
  ctx.fillRect(10, 10, CARD_W - 20, CARD_H - 20);
  benDay(ctx, 10, 10, CARD_W - 20, CARD_H - 20, 'rgba(16,24,40,0.16)', 8, 1.7);
  ctx.strokeStyle = PALETTE.night;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, CARD_W - 20, CARD_H - 20);

  // art panel with a slanted bottom edge, like a comic panel cut
  const ax = 22, ay = 92, aw = CARD_W - 44, ah = 222;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(ax + aw, ay);
  ctx.lineTo(ax + aw, ay + ah - 16);
  ctx.lineTo(ax, ay + ah);
  ctx.closePath();
  const ag = ctx.createRadialGradient(ax + aw * 0.5, ay + ah * 0.5, 8, ax + aw * 0.5, ay + ah * 0.5, aw * 0.75);
  ag.addColorStop(0, pal.glow);
  ag.addColorStop(0.45, PALETTE.gold);
  ag.addColorStop(1, pal.mid);
  ctx.fillStyle = ag;
  ctx.fill();
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(ax + aw / 2 + Math.cos(a) * 40, ay + ah / 2 + Math.sin(a) * 40);
    ctx.lineTo(ax + aw / 2 + Math.cos(a) * aw, ay + ah / 2 + Math.sin(a) * aw);
    ctx.stroke();
  }
  const art = artImages.get(d.id);
  if (art) {
    drawArt(ctx, art, ART_FOCUS[d.id], ax, ay, aw, ah);
  } else {
    benDay(ctx, ax, ay, aw, ah, 'rgba(16,24,40,0.14)', 9, 2.2);
    emblem(ctx, d, ax + aw / 2, ay + ah / 2 + 10, 1.3, pal.base);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(ax + aw, ay);
  ctx.lineTo(ax + aw, ay + ah - 16);
  ctx.lineTo(ax, ay + ah);
  ctx.closePath();
  ctx.strokeStyle = PALETTE.night;
  ctx.lineWidth = 5;
  ctx.stroke();

  // title: slanted display lettering, ink outline and offset drop shadow
  const badge = badgeValue(d);
  const nameMax = CARD_W - 40 - (badge ? 92 : 10);
  fitFont(ctx, d.name.toUpperCase(), nameMax, 44, 400, TITLE_FONT);
  ctx.textBaseline = 'alphabetic';
  inkText(ctx, d.name.toUpperCase(), 22, 70, '#ffffff', 8, 4);

  // value badge: jagged "POW" burst
  if (badge) {
    const bx = CARD_W - 56, by = 54;
    burst(ctx, bx, by, 46, 30, 14, PALETTE.gold);
    ctx.save();
    ctx.translate(bx, by + 2);
    ctx.rotate(-0.12);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitFont(ctx, badge, 50, 40, 400, TITLE_FONT);
    ctx.fillStyle = PALETTE.night;
    ctx.fillText(badge, 0, 2);
    ctx.restore();
  }

  // kind: yellow narration caption, tilted, overlapping the panel corner
  const kl = kindLabel(d);
  ctx.save();
  ctx.translate(18, 88);
  ctx.rotate(-0.04);
  ctx.font = `700 italic 15px ${BODY_FONT}`;
  const kw = ctx.measureText(kl).width + 20;
  ctx.fillStyle = CAPTION;
  ctx.fillRect(0, 0, kw, 26);
  ctx.strokeStyle = PALETTE.night;
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, kw, 26);
  ctx.fillStyle = PALETTE.night;
  ctx.textBaseline = 'middle';
  ctx.fillText(kl, 10, 14);
  ctx.restore();

  // rules text: hand-lettered caps in a newsprint caption box
  const tx = 22, ty = 326, tw = CARD_W - 44, th = 124;
  ctx.fillStyle = PAPER;
  ctx.fillRect(tx, ty, tw, th);
  ctx.strokeStyle = PALETTE.night;
  ctx.lineWidth = 4;
  ctx.strokeRect(tx, ty, tw, th);
  ctx.fillStyle = PALETTE.night;
  ctx.textBaseline = 'top';
  const rules = d.text.toUpperCase();
  let size = 18;
  ctx.font = `700 ${size}px ${BODY_FONT}`;
  while (size > 13 && !wrap(ctx, rules, tx + 12, ty + 10, tw - 24, size * 1.18, Math.floor((th - 14) / (size * 1.18)), true)) {
    size -= 1;
    ctx.font = `700 ${size}px ${BODY_FONT}`;
  }
  wrap(ctx, rules, tx + 12, ty + 10, tw - 24, size * 1.18, Math.floor((th - 14) / (size * 1.18)));

  // footer in display lettering
  const f = footer(d);
  if (f) {
    fitFont(ctx, f, CARD_W - 48, 24, 400, TITLE_FONT);
    ctx.textBaseline = 'middle';
    inkText(ctx, f, 24, CARD_H - 30, PALETTE.gold, 5, 2);
  }
  faceCache.set(key, c);
  return c;
}

/** Split a villain's text: what it belongs to, what it can do, and what happens if it catches you. */
export function villainText(text: string): { tag: string; ability: string; bad: string } {
  const [, before, bad] = /^(.*?)\s*Bad stuff:\s*(.*)$/.exec(text) ?? ['', text, ''];
  const [, tag, ability] = /^(?:(Redline|Tech)\.\s*)?(.*)$/.exec(before!)!;
  return { tag: tag ?? '', ability: ability!, bad: bad! };
}

interface Lines {
  lines: string[];
  font: string;
  step: number;
  h: number;
}

/** Break a text into lines at the largest size that keeps it within `max` lines. */
function fitLines(ctx: CanvasRenderingContext2D, text: string, width: number, big: number, max: number, style = '700'): Lines {
  for (let size = big; ; size--) {
    const font = `${style} ${size}px ${BODY_FONT}`;
    ctx.font = font;
    const lines: string[] = [];
    for (const word of text.toUpperCase().replace(/ -(?=\d)/g, '\u00a0-').split(' ')) {
      const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && ctx.measureText(joined).width <= width) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    if (lines.length <= max || size <= 13) return { lines, font, step: size * 1.14, h: lines.length * size * 1.14 };
  }
}

function writeLines(ctx: CanvasRenderingContext2D, b: Lines, top: number, color: string): void {
  ctx.font = b.font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  b.lines.forEach((l, i) => ctx.fillText(l, CARD_W / 2, top + (i + 0.5) * b.step));
  ctx.textAlign = 'left';
}

function centredInk(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, y: number, fill: string, outline: number, shadow: number, cx = CARD_W / 2): void {
  fitFont(ctx, text, max, size, 400, TITLE_FONT);
  ctx.textBaseline = 'middle';
  inkText(ctx, text, cx - ctx.measureText(text).width / 2, y, fill, outline, shadow);
}

/** The slot an item takes, as a small picture with its name under it. */
function slotIcon(ctx: CanvasRenderingContext2D, slot: string, cx: number, cy: number): void {
  ctx.save();
  ctx.fillStyle = PALETTE.night;
  ctx.font = `400 ${slot === 'ride' ? 13 : 15}px ${TITLE_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(SLOT_LABEL[slot], cx, cy + 20);
  ctx.translate(cx, cy - 9);
  ctx.strokeStyle = PALETTE.night;
  ctx.lineCap = 'round';
  const box = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  };
  const poly = (...pts: number[]) => {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fill();
  };
  const hand = (x: number, flip: number) => {
    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(flip, 1);
    box(-9, 0, 18, 15, 5);
    for (let i = 0; i < 4; i++) box(-9 + i * 4.7, [-11, -15, -14, -9][i], 3.9, 20, 2);
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(-8, 9);
    ctx.lineTo(-14, 1);
    ctx.stroke();
    ctx.restore();
  };
  if (slot === 'hand1') hand(2, 1);
  else if (slot === 'hand2') {
    ctx.scale(0.86, 0.86);
    hand(14, 1);
    hand(-14, -1);
  } else if (slot === 'head') {
    // helmet with an open visor
    ctx.beginPath();
    ctx.arc(0, 0, 15, Math.PI, 0);
    ctx.lineTo(15, 13);
    ctx.lineTo(-15, 13);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    box(-10, 0, 20, 6, 2);
  } else if (slot === 'body') poly(-7, -13, -18, -8, -14, 1, -10, -1, -10, 13, 10, 13, 10, -1, 14, 1, 18, -8, 7, -13, 0, -8);
  else if (slot === 'feet') poly(-9, -13, 2, -13, 2, 0, 14, 5, 14, 12, -9, 12);
  else if (slot === 'ride') {
    poly(-19, 6, -18, -1, -10, -3, -5, -11, 7, -11, 12, -3, 19, 0, 19, 6);
    for (const x of [-10, 10]) {
      ctx.beginPath();
      ctx.arc(x, 8, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  } else {
    // cog
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 4);
      box(-3.5, -15, 7, 30, 1.5);
    }
    ctx.beginPath();
    ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Card body with speed lines running to the middle: teal, or the purple of powers. */
function burstBody(ctx: CanvasRenderingContext2D, round = 0, [inner, outer, line] = ['#3fd0c4', '#0b7f86', 'rgba(6,48,60,0.5)']): void {
  const cx = CARD_W / 2, cy = CARD_H / 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(10, 10, CARD_W - 20, CARD_H - 20, round);
  ctx.clip();
  const g = ctx.createRadialGradient(cx, cy, 60, cx, cy, 330);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(10, 10, CARD_W - 20, CARD_H - 20);
  ctx.fillStyle = line;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const half = 0.008 + 0.012 * ((i * 7) % 5) / 4;
    const start = 170 + ((i * 37) % 60);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * start, cy + Math.sin(a) * start * 1.3);
    ctx.lineTo(cx + Math.cos(a - half) * 460, cy + Math.sin(a - half) * 460);
    ctx.lineTo(cx + Math.cos(a + half) * 460, cy + Math.sin(a + half) * 460);
    ctx.fill();
  }
  ctx.restore();
}

/** The price, on a gold badge at the foot of the card. */
function goldBadge(ctx: CanvasRenderingContext2D, d: CardDef): void {
  const cx = CARD_W / 2;
  ctx.beginPath();
  ctx.roundRect(cx - 50, CARD_H - 42, 100, 26, 13);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.night;
  ctx.stroke();
  ctx.font = `400 20px ${TITLE_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = PALETTE.night;
  ctx.fillText(`${d.gold ?? 0} GOLD`, cx, CARD_H - 28);
  ctx.textAlign = 'left';
}

/** One-shot card: tag and bonus on teal, the picture as a band across the card, the name under it, then when to play it. */
function oneShotFace(d: CardDef): HTMLCanvasElement {
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  burstBody(ctx, 14);

  const boxH = 78, boxY = CARD_H - 52 - boxH;
  const ay = 86, ah = boxY - 58 - ay, iw = CARD_W - 20;
  const art = artImages.get(d.id);
  if (art) drawArt(ctx, art, ART_FOCUS[d.id], 10, ay, iw, ah);
  else {
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(10, ay, iw, ah);
    benDay(ctx, 10, ay, iw, ah, 'rgba(16,24,40,0.14)', 9, 2.2);
    emblem(ctx, d, CARD_W / 2, ay + ah / 2, 1.4, '#0b7f86');
  }
  ctx.fillStyle = PALETTE.night;
  ctx.fillRect(10, ay - 2, iw, 3);
  ctx.fillRect(10, ay + ah - 1, iw, 3);
  centredInk(ctx, d.name.toUpperCase(), CARD_W - 50, 42, boxY - 28, '#ffffff', 8, 3);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(22, boxY, CARD_W - 44, boxH);
  const w = CARD_W - 68;
  const when = fitLines(ctx, d.autoEscape ? 'Play when you must escape.' : 'Play during any combat.', w, 19, 1);
  const once = fitLines(ctx, 'Usable once only.', w, 17, 1, 'italic 700');
  const top = boxY + (boxH - when.h - once.h - 8) / 2;
  writeLines(ctx, when, top, PALETTE.night);
  writeLines(ctx, once, top + when.h + 8, '#d0202a');

  ctx.save();
  ctx.translate(54, 48);
  ctx.rotate(-0.16);
  centredInk(ctx, 'ONE', 70, 27, -13, '#ffffff', 6, 2, 0);
  centredInk(ctx, 'SHOT', 70, 27, 14, '#ffffff', 6, 2, 0);
  ctx.restore();
  centredInk(ctx, d.autoEscape ? 'ESCAPE!' : `+${d.bonus ?? 0} BONUS`, 230, 40, 36, PALETTE.gold, 8, 3, 218);
  centredInk(ctx, d.autoEscape ? 'EVERY VILLAIN' : d.heroesOnly ? 'FOR THE HEROES' : 'TO EITHER SIDE', 230, 23, 66, '#ffffff', 6, 2, 218);
  goldBadge(ctx, d);
  return c;
}

/** Team-Up card: the painting fills it, with the name and its two uses across the foot. */
function teamUpFace(d: CardDef): HTMLCanvasElement {
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  burstBody(ctx, 0, ['#ffb52e', '#e2531b', 'rgba(120,30,6,0.45)']);
  const art = artImages.get(d.id);
  if (art) drawArt(ctx, art, ART_FOCUS[d.id], 10, 10, CARD_W - 20, CARD_H - 20);
  else emblem(ctx, d, CARD_W / 2, 190, 1.7, '#ffffff');
  ctx.strokeStyle = '#f47b20';
  ctx.lineWidth = 5;
  ctx.strokeRect(12, 12, CARD_W - 24, CARD_H - 24);

  const w = CARD_W - 44, h = 44, y1 = CARD_H - 22 - h * 2 - 5;
  centredInk(ctx, `${d.name.toUpperCase()}!`, CARD_W - 40, 46, y1 - 22, PALETTE.gold, 10, 3);
  const uses = [['WITH TWO UNITS', 'Both work. They must be different.'], ['WITH ONE UNIT', 'Ignore its drawbacks.']];
  uses.forEach(([when, what], i) => {
    const y = y1 + i * (h + 5);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(22, y, w, h);
    const a = fitLines(ctx, when, w - 16, 14, 1), b = fitLines(ctx, what, w - 16, 16, 1);
    const top = y + (h - a.h - b.h - 1) / 2;
    writeLines(ctx, a, top, '#b8330c');
    writeLines(ctx, b, top + a.h + 1, PALETTE.night);
  });
  return c;
}

/** Reinforcements card: blue burst, the headline over a wide picture, the name, then the rule. */
function backupFace(d: CardDef): HTMLCanvasElement {
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#0d0a0c';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  burstBody(ctx, 16, ['#3d8bf2', '#143a9c', 'rgba(4,14,60,0.55)']);

  const boxH = 112, boxY = CARD_H - 26 - boxH;
  const x = 13, w = CARD_W - 26, y = 84, h = boxY - 30 - y;
  const art = artImages.get(d.id);
  if (art) drawArt(ctx, art, ART_FOCUS[d.id], x, y, w, h);
  else {
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(x, y, w, h);
    emblem(ctx, d, CARD_W / 2, y + h / 2, 1.5, '#143a9c');
  }
  ctx.fillStyle = '#0d0a0c';
  ctx.fillRect(x, y - 3, w, 5);
  ctx.fillRect(x, y + h - 2, w, 5);

  centredInk(ctx, 'REINFORCEMENTS', CARD_W - 50, 44, 38, PALETTE.gold, 10, 3);
  centredInk(ctx, 'ANOTHER VILLAIN JOINS!', CARD_W - 60, 24, 70, '#ffffff', 6, 2);
  centredInk(ctx, d.name.toUpperCase(), CARD_W - 50, 44, boxY - 30, '#ffffff', 10, 3);

  ctx.fillStyle = PAPER;
  ctx.fillRect(24, boxY, CARD_W - 48, boxH);
  ctx.strokeStyle = '#0d0a0c';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, boxY, CARD_W - 48, boxH);
  const rules = fitLines(ctx, d.text, CARD_W - 64, 18, 5);
  writeLines(ctx, rules, boxY + (boxH - rules.h) / 2, PALETTE.night);
  return c;
}

/** Villain modifier: red with arrows up when it strengthens the villain, green with arrows down when it weakens it. */
function modifierFace(d: CardDef): HTMLCanvasElement {
  const [c, ctx] = faceCanvas();
  const n = d.enhance ?? 0;
  const up = n > 0;
  const dark = up ? '#a81410' : '#0b6b34';
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#0d0a0c';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  burstBody(ctx, 16, up ? ['#ff6a2e', dark, 'rgba(70,6,4,0.55)'] : ['#4fd86a', dark, 'rgba(2,44,24,0.55)']);

  const boxH = 92, boxY = CARD_H - 26 - boxH;
  const x = 13, w = CARD_W - 26, y = 96, h = boxY - 30 - y;
  const art = artImages.get(d.id);
  if (art) drawArt(ctx, art, ART_FOCUS[d.id], x, y, w, h);
  else {
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(x, y, w, h);
    benDay(ctx, x, y, w, h, 'rgba(16,24,40,0.14)', 9, 2.2);
    emblem(ctx, d, CARD_W / 2, y + h / 2, 1.5, dark);
  }
  ctx.fillStyle = '#0d0a0c';
  ctx.fillRect(x, y - 3, w, 5);
  ctx.fillRect(x, y + h - 2, w, 5);

  // the direction is also a shape, not only a colour
  for (const ax of [44, CARD_W - 44]) {
    const dir = up ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(ax, 44 + dir * 24);
    ctx.lineTo(ax + 24, 44);
    ctx.lineTo(ax + 11, 44);
    ctx.lineTo(ax + 11, 44 - dir * 22);
    ctx.lineTo(ax - 11, 44 - dir * 22);
    ctx.lineTo(ax - 11, 44);
    ctx.lineTo(ax - 24, 44);
    ctx.closePath();
    ctx.strokeStyle = '#0d0a0c';
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  centredInk(ctx, `VILLAIN ${up ? '+' : ''}${n}`, CARD_W - 150, 48, 42, PALETTE.gold, 11, 4);
  centredInk(ctx, 'VILLAIN MODIFIER', CARD_W - 60, 24, 78, '#ffffff', 6, 2);
  centredInk(ctx, d.name.toUpperCase(), CARD_W - 50, 46, boxY - 30, '#ffffff', 10, 3);

  ctx.fillStyle = PAPER;
  ctx.fillRect(24, boxY, CARD_W - 48, boxH);
  ctx.strokeStyle = '#0d0a0c';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, boxY, CARD_W - 48, boxH);
  const rules = fitLines(ctx, d.text, CARD_W - 80, 25, 1);
  writeLines(ctx, rules, boxY + 14, dark);
  const how = fitLines(ctx, 'Play on any villain in combat.', CARD_W - 70, 17, 1);
  writeLines(ctx, how, boxY + boxH - 14 - how.h, PALETTE.night);
  return c;
}

/** Trap card: black border, red burst, a slanted picture running to both edges, the name over its foot, then the effect. */
function trapFace(d: CardDef): HTMLCanvasElement {
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#0d0a0c';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  burstBody(ctx, 16, ['#f0303a', '#b30f1c', 'rgba(60,2,8,0.6)']);

  const boxH = 104, boxY = CARD_H - 28 - boxH;
  const x = 13, w = CARD_W - 26, y = 62, slant = 40, h = boxY - 26 - y;
  const panel = () => {
    ctx.beginPath();
    ctx.moveTo(x, y + slant);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - slant);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  };
  ctx.save();
  panel();
  ctx.clip();
  const art = artImages.get(d.id);
  if (art) drawArt(ctx, art, ART_FOCUS[d.id], x, y, w, h);
  else {
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(x, y, w, h);
    benDay(ctx, x, y, w, h, 'rgba(16,24,40,0.14)', 9, 2.2);
    emblem(ctx, d, CARD_W / 2, y + h / 2, 1.5, '#b30f1c');
  }
  ctx.restore();
  ctx.strokeStyle = '#0d0a0c';
  ctx.lineWidth = 5;
  panel();
  ctx.stroke();

  centredInk(ctx, 'TRAP', CARD_W - 80, 64, 46, PALETTE.gold, 11, 4);
  centredInk(ctx, d.name.toUpperCase(), CARD_W - 50, 46, boxY - 30, '#ffffff', 10, 3);

  ctx.fillStyle = PAPER;
  ctx.fillRect(24, boxY, CARD_W - 48, boxH);
  ctx.lineWidth = 3;
  ctx.strokeRect(24, boxY, CARD_W - 48, boxH);
  const rules = d.text.length > 70 ? fitLines(ctx, d.text, CARD_W - 64, 18, 4) : fitLines(ctx, d.text, CARD_W - 80, 24, 3);
  writeLines(ctx, rules, boxY + (boxH - rules.h) / 2, PALETTE.night);
  return c;
}

/** Power card: black border, purple body, the bonus and Power Rank on top, the picture, the name, then what else it does. */
function powerFace(d: CardDef): HTMLCanvasElement {
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#0b0712';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  burstBody(ctx, 14, ['#b13fd6', '#5c1286', 'rgba(30,4,52,0.55)']);

  const boxH = 84, boxY = CARD_H - 26 - boxH;
  const ax = 20, ay = 94, aw = CARD_W - 40, ah = boxY - 58 - ay;
  const art = artImages.get(d.id);
  if (art) drawArt(ctx, art, ART_FOCUS[d.id], ax, ay, aw, ah);
  else {
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(ax, ay, aw, ah);
    benDay(ctx, ax, ay, aw, ah, 'rgba(16,24,40,0.14)', 9, 2.2);
    emblem(ctx, d, CARD_W / 2, ay + ah / 2, 1.4, '#5c1286');
  }
  ctx.strokeStyle = '#0b0712';
  ctx.lineWidth = 4;
  ctx.strokeRect(ax, ay, aw, ah);

  centredInk(ctx, `+${d.bonus ?? 0} BONUS`, CARD_W - 60, 44, 38, PALETTE.gold, 9, 3);
  centredInk(ctx, `POWER: RANK ${d.rank}`, CARD_W - 60, 27, 73, '#ffffff', 7, 2);
  centredInk(ctx, d.name.toUpperCase(), CARD_W - 50, 42, boxY - 28, '#ffffff', 8, 3);

  ctx.fillStyle = PAPER;
  ctx.fillRect(22, boxY, CARD_W - 44, boxH);
  ctx.lineWidth = 3;
  ctx.strokeRect(22, boxY, CARD_W - 44, boxH);
  // Rank and bonus are printed above, so the box holds only the rest
  const rules = fitLines(ctx, d.text.replace(/^Rank \d\. \+\d+[.,]\s*/, ''), CARD_W - 72, 22, 3);
  writeLines(ctx, rules, boxY + (boxH - rules.h) / 2, PALETTE.night);
  return c;
}

/** Level-up card: the headline over a tall picture, then the name on teal, with a box for a special condition or a quote. */
function rankUpFace(d: CardDef): HTMLCanvasElement {
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  burstBody(ctx, 14);

  const x = 22, w = CARD_W - 44;
  const [rule, limit] = d.stealRank ? ['Choose a rival. Steal 1 Rank from them.', 'Not from Rank 1, and not to reach Rank 10.'] : [d.fetchWith ? d.text.slice(d.text.indexOf('With ')) : '', ''];
  const main = rule ? fitLines(ctx, rule, w - 20, 18, 3) : d.quote ? fitLines(ctx, `“${d.quote}”`, w - 24, 18, 2, 'italic 400') : null;
  const red = limit ? fitLines(ctx, limit, w - 20, 15, 2) : null;
  const boxH = (main?.h ?? 0) + (red ? red.h + 5 : 0) + 20;
  const boxY = CARD_H - 24 - boxH;

  // the picture runs to the card's edge, with a white gap under it
  const iw = CARD_W - 20, ah = boxY - 70;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(10, 10, iw, ah, [14, 14, 0, 0]);
  ctx.clip();
  const art = artImages.get(d.id);
  if (art) drawArt(ctx, art, ART_FOCUS[d.id], 10, 10, iw, ah);
  else {
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(10, 10, iw, ah);
    benDay(ctx, 10, 10, iw, ah, 'rgba(16,24,40,0.14)', 9, 2.2);
    emblem(ctx, d, CARD_W / 2, 30 + ah / 2, 1.6, '#0b7f86');
  }
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 10 + ah, CARD_W, 8);
  ctx.fillStyle = PALETTE.night;
  ctx.fillRect(10, 9 + ah, iw, 2);
  ctx.fillRect(10, 17 + ah, iw, 2);

  centredInk(ctx, d.stealRank ? 'STEAL A RANK!' : 'GO UP A RANK!', CARD_W - 50, 46, 40, PALETTE.gold, 10, 3);
  centredInk(ctx, d.name.toUpperCase(), CARD_W - 50, 40, boxY - 25, '#ffffff', 8, 3);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, boxY, w, boxH);
  if (main) writeLines(ctx, main, boxY + 10, rule ? PALETTE.night : '#39455e');
  if (red) writeLines(ctx, red, boxY + 15 + main!.h, '#d0202a');
  return c;
}

/** Ally and equipment cards: the bonus on top, the name over the picture, then a quote and what the card does.
 *  An ally's picture sits in a frame; an item's fills the whole card, uncropped. */
function gearFace(d: CardDef): HTMLCanvasElement {
  const [c, ctx] = faceCanvas();
  const item = d.kind === 'item';
  ctx.lineJoin = 'round';
  ctx.fillStyle = item ? '#ffffff' : PAPER;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const ix = 10, iw = CARD_W - 20, ih = CARD_H - 20, cx = CARD_W / 2;

  if (!item) burstBody(ctx);

  // the text box grows with the text; the picture takes the rest
  const x = 22, w = CARD_W - 44;
  // the slot and the bonus are printed above, so the box holds only the rest
  const rest = d.text.replace(/^([^+.]+\. )?\+\d+[.,]\s*/, '');
  const rules = rest ? fitLines(ctx, rest, w - 24, item ? 20 : 18, 5) : null;
  const quote = d.quote ? fitLines(ctx, `“${d.quote}”`, w - 24, 16, 2, 'italic 400') : null;
  const boxH = (rules?.h ?? 0) + (quote?.h ?? 0) + (rules && quote ? 6 : 0) + 20;
  const boxY = CARD_H - (item ? 50 : 24) - boxH;

  const [ax, ay, aw, ah] = item ? [ix, ix, iw, ih] : [34, 66, CARD_W - 68, boxY - 58];
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(ax, ay, aw, ah, 12);
  ctx.clip();
  const art = artImages.get(d.id);
  if (art) drawArt(ctx, art, ART_FOCUS[d.id], ax, ay, aw, ah);
  else {
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(ax, ay, aw, ah);
    benDay(ctx, ax, ay, aw, ah, 'rgba(16,24,40,0.14)', 9, 2.2);
    emblem(ctx, d, cx, ay + ah / 2, 1.4, '#0b7f86');
  }
  const shade = ctx.createLinearGradient(0, boxY - 70, 0, boxY);
  shade.addColorStop(0, 'rgba(10,14,30,0)');
  shade.addColorStop(1, 'rgba(10,14,30,0.65)');
  ctx.fillStyle = shade;
  ctx.fillRect(ax, boxY - 70, aw, item ? ay + ah - boxY + 70 : 80);
  ctx.restore();
  ctx.beginPath();
  ctx.roundRect(ax, ay, aw, ah, 12);
  ctx.strokeStyle = PALETTE.night;
  ctx.lineWidth = 4;
  if (!item) ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, boxY, w, boxH);
  if (!item) ctx.strokeRect(x, boxY, w, boxH);
  if (quote) writeLines(ctx, quote, boxY + 10, '#39455e');
  if (rules) writeLines(ctx, rules, boxY + 10 + (quote ? quote.h + 6 : 0), PALETTE.night);
  centredInk(ctx, d.name.toUpperCase(), w, 44, boxY - 22, '#ffffff', 9, 3);

  // round tag in the corner (ally, or the slot the item takes), bonus beside it
  ctx.beginPath();
  ctx.arc(44, 42, 36, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  if (item) ctx.fillRect(0, 0, 44, 42); // runs into the white border
  ctx.lineWidth = item ? 3 : 4;
  ctx.strokeStyle = PALETTE.night;
  ctx.beginPath();
  if (item) ctx.arc(44, 42, 36, -Math.PI * 0.36, Math.PI * 0.85);
  else ctx.arc(44, 42, 36, 0, Math.PI * 2);
  ctx.stroke();
  if (item) slotIcon(ctx, d.slot ?? 'none', 44, 42);
  else {
    ctx.save();
    ctx.translate(44, 43);
    ctx.rotate(-0.28);
    ctx.font = `400 26px ${TITLE_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.night;
    ctx.fillText('ALLY', 0, 0);
    ctx.restore();
  }
  if (item) goldBadge(ctx, d);
  centredInk(ctx, `+${d.bonus ?? 0} BONUS`, 220, 46, 40, PALETTE.gold, 9, 3, 212);
  return c;
}

/** Full-art villain card: Level on top, then name, ability, bad stuff and reward, stacked up from the bottom. */
function villainFace(d: CardDef): HTMLCanvasElement {
  const boss = d.id === 'b_rift';
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';
  ctx.fillStyle = PALETTE.night;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const ix = 10, iw = CARD_W - 20, ih = CARD_H - 20, cx = CARD_W / 2;
  const art = artImages.get(d.id);
  if (art) {
    // the picture starts lower so the Level never covers a face; its mirrored top edge fills the gap
    const drop = 40;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ix, ix, iw, ih);
    ctx.clip();
    drawArt(ctx, art, ART_FOCUS[d.id], ix, ix + drop, iw, ih);
    ctx.translate(0, (ix + drop) * 2);
    ctx.scale(1, -1);
    ctx.beginPath();
    ctx.rect(ix, ix + drop - 1, iw, drop + 1);
    ctx.clip();
    drawArt(ctx, art, ART_FOCUS[d.id], ix, ix + drop, iw, ih);
    ctx.restore();
  } else {
    const g = ctx.createRadialGradient(cx, 170, 8, cx, 170, 330);
    g.addColorStop(0, '#ffe680');
    g.addColorStop(0.45, boss ? '#ffb020' : PALETTE.gold);
    g.addColorStop(1, boss ? '#6a1fb0' : PALETTE.alarm.mid);
    ctx.fillStyle = g;
    ctx.fillRect(ix, ix, iw, ih);
    benDay(ctx, ix, ix, iw, ih, 'rgba(16,24,40,0.14)', 9, 2.2);
    emblem(ctx, d, cx, 175, 1.5, boss ? '#3a0f7a' : PALETTE.alarm.base);
  }

  const { tag, ability, bad } = villainText(d.text);
  const x = 22, w = CARD_W - 44;
  // heights first: a villain with little to say shows more of the picture
  const footY = CARD_H - 46;
  const badText = fitLines(ctx, bad, w - 8, 20, 3);
  const badY = footY - 6 - badText.h;
  const headY = badY - 17;
  const can = ability ? fitLines(ctx, ability, w - 24, 19, 3) : null;
  const boxH = can ? can.h + 14 : 0;
  const boxY = headY - 20 - boxH;
  const nameY = boxY - 30;

  const shade = ctx.createLinearGradient(0, nameY - 60, 0, headY - 10);
  shade.addColorStop(0, 'rgba(10,14,30,0)');
  shade.addColorStop(1, 'rgba(10,14,30,0.9)');
  ctx.fillStyle = shade;
  ctx.fillRect(ix, nameY - 60, iw, CARD_H - 10 - nameY + 60);
  const top = ctx.createLinearGradient(0, ix, 0, 96);
  top.addColorStop(0, 'rgba(10,14,30,0.72)');
  top.addColorStop(1, 'rgba(10,14,30,0)');
  ctx.fillStyle = top;
  ctx.fillRect(ix, ix, iw, 86);

  centredInk(ctx, `LEVEL ${d.level ?? 0}`, w, 54, 43, PALETTE.gold, 9, 3);
  centredInk(ctx, d.name.toUpperCase(), w, 46, nameY, '#ffffff', 8, 3);
  if (can) {
    ctx.fillStyle = CAPTION;
    ctx.fillRect(x, boxY, w, boxH);
    ctx.strokeStyle = PALETTE.night;
    ctx.lineWidth = 4;
    ctx.strokeRect(x, boxY, w, boxH);
    writeLines(ctx, can, boxY + 8, PALETTE.night);
  }
  centredInk(ctx, 'BAD STUFF', w, 29, headY, '#ff6a5c', 6, 2);
  writeLines(ctx, badText, badY, '#ffffff');

  // reward, and the faction some gear works against
  const loot = boss ? 'WIN = TEAM LEADER' : `${d.treasures} LOOT`;
  ctx.font = `400 21px ${TITLE_FONT}`;
  const chips: [string, string][] = [[loot, PALETTE.gold], ...(tag ? [[tag.toUpperCase(), '#ffffff'] as [string, string]] : [])];
  const widths = chips.map(([t]) => ctx.measureText(t).width + 22);
  let at = (CARD_W - widths.reduce((a, b) => a + b, 0) - 8 * (chips.length - 1)) / 2;
  chips.forEach(([t, fill], i) => {
    ctx.fillStyle = fill;
    ctx.fillRect(at, footY, widths[i], 29);
    ctx.strokeStyle = PALETTE.night;
    ctx.lineWidth = 3;
    ctx.strokeRect(at, footY, widths[i], 29);
    ctx.fillStyle = PALETTE.night;
    ctx.fillText(t, at + 11, footY + 16);
    at += widths[i] + 8;
  });
  ctx.strokeStyle = boss ? PALETTE.gold : PALETTE.alarm.mid;
  ctx.lineWidth = 4;
  ctx.strokeRect(ix + 2, ix + 2, iw - 4, ih - 4);
  return c;
}

/** Split a unit's text into its base bonus and its named ability ("Name: effect"). */
export function unitAbilities(text: string): { base: string; name: string; effect: string } {
  const m = /^(.*?\.)\s+([A-Z][A-Za-z ]+):\s+(.*)$/.exec(text);
  return m ? { base: m[1], name: m[2], effect: m[3] } : { base: text, name: '', effect: '' };
}

/** Full-art unit card: painting to the edges, title on top, a unit banner and two ability boxes. */
function unitFace(d: CardDef, art: HTMLImageElement): HTMLCanvasElement {
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';
  ctx.fillStyle = PALETTE.night;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const ix = 10, iy = 10, iw = CARD_W - 20, ih = CARD_H - 20;
  drawArt(ctx, art, ART_FOCUS[d.id] ?? 0.4, ix, iy, iw, ih);
  // shade top and bottom so lettering reads over the painting
  const top = ctx.createLinearGradient(0, iy, 0, iy + 120);
  top.addColorStop(0, 'rgba(10,14,30,0.35)');
  top.addColorStop(1, 'rgba(10,14,30,0)');
  ctx.fillStyle = top;
  ctx.fillRect(ix, iy, iw, 120);
  const bot = ctx.createLinearGradient(0, 250, 0, CARD_H);
  bot.addColorStop(0, 'rgba(10,14,30,0)');
  bot.addColorStop(0.35, 'rgba(10,14,30,0.15)');
  bot.addColorStop(1, 'rgba(10,14,30,0.3)');
  ctx.fillStyle = bot;
  ctx.fillRect(ix, 250, iw, CARD_H - 260);
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 4;
  ctx.strokeRect(ix + 2, iy + 2, iw - 4, ih - 4);

  // title, centered
  const title = d.name.toUpperCase();
  fitFont(ctx, title, iw - 30, 46, 400, TITLE_FONT);
  ctx.textBaseline = 'alphabetic';
  ctx.save();
  ctx.globalAlpha = 0.6; // see-through lettering: the painting shows through the name
  inkText(ctx, title, (CARD_W - ctx.measureText(title).width) / 2, 66, '#ffffff', 6, 0);
  ctx.restore();

  // banner
  const by = 288, bh = 32, bw = 176, bx = (CARD_W - bw) / 2;
  ctx.save();
  ctx.translate(CARD_W / 2, by + bh / 2);
  ctx.rotate(-0.03);
  ctx.translate(-CARD_W / 2, -(by + bh / 2));
  ctx.beginPath();
  ctx.moveTo(bx - 16, by);
  ctx.lineTo(bx + bw + 16, by);
  ctx.lineTo(bx + bw + 4, by + bh / 2);
  ctx.lineTo(bx + bw + 16, by + bh);
  ctx.lineTo(bx - 16, by + bh);
  ctx.lineTo(bx - 4, by + bh / 2);
  ctx.closePath();
  ctx.fillStyle = 'rgba(232,40,60,0.3)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();
  fitFont(ctx, 'UNIT', bw, 26, 400, TITLE_FONT);
  ctx.textBaseline = 'middle';
  inkText(ctx, 'UNIT', (CARD_W - ctx.measureText('UNIT').width) / 2, by + bh / 2 + 2, '#ffffff', 5, 2);
  ctx.restore();

  // two ability boxes
  const ab = unitAbilities(d.text);
  const box = (y: number, h: number, kicker: string, body: string) => {
    const x = 24, w = CARD_W - 48;
    ctx.fillStyle = 'rgba(10,14,30,0.28)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.textBaseline = 'top';
    let ty = y + 8;
    if (kicker) {
      ctx.font = `400 17px ${TITLE_FONT}`;
      outlined(kicker.toUpperCase(), x + 10, ty, PALETTE.gold);
      ty += 20;
    }
    const t = body.toUpperCase();
    const room = y + h - 6 - ty;
    let size = 16;
    ctx.font = `700 ${size}px ${BODY_FONT}`;
    while (size > 11 && !wrap(ctx, t, x + 10, ty, w - 20, size * 1.15, Math.floor(room / (size * 1.15)), true)) {
      size -= 1;
      ctx.font = `700 ${size}px ${BODY_FONT}`;
    }
    // ink outline first, then white letters, so text reads straight over the painting
    wrap(ctx, t, x + 10, ty, w - 20, size * 1.15, Math.floor(room / (size * 1.15)), false, (l, lx, ly) => outlined(l, lx, ly, '#ffffff'));
  };
  function outlined(txt: string, x: number, y: number, color: string): void {
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(10,14,30,0.95)';
    ctx.strokeText(txt, x, y);
    ctx.fillStyle = color;
    ctx.fillText(txt, x, y);
  }
  box(334, 62, '', ab.base);
  box(406, 82, ab.name, ab.effect);
  return c;
}

export function cardBack(deck: Deck): HTMLCanvasElement {
  const cached = backCache.get(deck);
  if (cached) return cached;
  const pal = PALETTE[deck];
  const c = document.createElement('canvas');
  c.width = CARD_W;
  c.height = CARD_H;
  const ctx = c.getContext('2d')!;
  const art = backImages.get(deck);
  if (art) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(art, 0, 0, CARD_W, CARD_H);
    ctx.translate(CARD_W / 2, 394); // calm area between the emblem and the skyline
    ctx.rotate(-0.06);
    ctx.font = `400 58px ${TITLE_FONT}`;
    ctx.textAlign = 'center';
    inkText(ctx, deck === 'alarm' ? 'ALARM!' : 'ARSENAL!', 0, 0, PALETTE.gold, 9, 5);
    backCache.set(deck, c);
    return c;
  }
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const g = ctx.createLinearGradient(0, 0, 0, CARD_H);
  g.addColorStop(0, pal.mid);
  g.addColorStop(1, pal.base);
  ctx.fillStyle = g;
  ctx.fillRect(10, 10, CARD_W - 20, CARD_H - 20);
  halftone(ctx, 10, 10, CARD_W - 20, CARD_H - 20, 'rgba(255,255,255,0.14)');
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(22, 22, CARD_W - 44, CARD_H - 44);
  ctx.translate(CARD_W / 2, CARD_H / 2);
  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  if (deck === 'alarm') {
    // siren
    ctx.arc(0, 0, 54, Math.PI, 0);
    ctx.lineTo(64, 34);
    ctx.lineTo(-64, 34);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = pal.accent;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(0, -10, 92, s < 0 ? Math.PI * 1.1 : -0.55, s < 0 ? Math.PI * 1.45 : -0.2);
      ctx.stroke();
    }
  } else {
    // shield star
    ctx.moveTo(0, -70);
    ctx.lineTo(60, -46);
    ctx.quadraticCurveTo(58, 40, 0, 72);
    ctx.quadraticCurveTo(-58, 40, -60, -46);
    ctx.closePath();
    ctx.fill();
  }
  ctx.font = `400 58px ${TITLE_FONT}`;
  ctx.textAlign = 'center';
  ctx.rotate(-0.06);
  inkText(ctx, deck === 'alarm' ? 'ALARM!' : 'ARSENAL!', 0, 160, PALETTE.gold, 9, 5);
  backCache.set(deck, c);
  return c;
}

/**
 * A card picture for the DOM, copied canvas to canvas. A data URL would read the canvas back
 * from the GPU, about 30 ms per card, which froze the page when a hand was dealt.
 */
export function cardPicture(source: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = source.width;
  c.height = source.height;
  c.getContext('2d')!.drawImage(source, 0, 0);
  return c;
}

export function cardFaceUrl(defId: string): string {
  let url = urlCache.get(defId);
  if (!url) {
    url = cardFace(defId).toDataURL('image/png');
    urlCache.set(defId, url);
  }
  return url;
}
