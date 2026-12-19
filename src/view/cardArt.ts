import { CARD_BY_ID } from '../rules/cards';
import type { CardDef, CardKind, Deck } from '../rules/types';
import { HEROES, HERO_BY_ID, heroKey, type HeroLook, type HeroPick } from './heroes';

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
  enhancer: 'VILLAIN ENHANCER',
  trap: 'TRAP',
  wandering: 'REINFORCEMENTS',
  unit: 'UNIT',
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
  none: 'GEAR',
};

export function kindLabel(d: CardDef): string {
  if (d.kind === 'item' && d.slot) return `${KIND_LABEL.item} · ${SLOT_LABEL[d.slot]}`;
  if (d.id === 'b_rift') return 'BOSS · FINAL SHOWDOWN';
  return KIND_LABEL[d.kind];
}

function badgeValue(d: CardDef): string | null {
  if (d.kind === 'villain') return String(d.level ?? 0);
  if (d.kind === 'enhancer') return `${(d.enhance ?? 0) > 0 ? '+' : ''}${d.enhance}`;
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
  if (d.kind === 'villain') {
    if (d.id === 'b_rift') return 'WIN = TEAM LEADER';
    const ranks = d.ranksGranted ?? 1;
    return `LOOT ${d.treasures ?? 0} · +${ranks} RANK${ranks > 1 ? 'S' : ''}`;
  }
  if (d.gold) return `${d.gold} GOLD`;
  if (d.kind === 'enhancer') return `LOOT ${(d.treasureMod ?? 0) > 0 ? '+' : ''}${d.treasureMod}`;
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
  o_decoy: 0.42,
  u_rescue: 0.42,
  u_strike: 0.5,
  u_support: 0.38,
  u_recon: 0.38,
  e_rookie: 0.36,
  e_live: 0.4,
  e_terluka: 0.34,
  e_overdrive: 0.45,
  e_bersenjata: 0.45,
  t_bocor: 0.47,
  t_wipe: 0.42,
  t_sabotase: 0.42,
  t_pickpocket: 0.46,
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

/** Hero ID card. The hero side is in full colour; the secret-identity side is a faded file photo. */
export function heroFace(pick: HeroPick, side: 'hero' | 'civilian'): HTMLCanvasElement {
  const key = `${heroKey(pick)}:${side}:${detail}`;
  const cached = faceCache.get(key);
  if (cached) return cached;
  const h = HERO_BY_ID[pick.id];
  const civ = side === 'civilian';
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const g = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  g.addColorStop(0, civ ? '#8a93a3' : h.color.mid);
  g.addColorStop(1, civ ? '#4a5568' : h.color.base);
  ctx.fillStyle = g;
  ctx.fillRect(10, 10, CARD_W - 20, CARD_H - 20);
  benDay(ctx, 10, 10, CARD_W - 20, CARD_H - 20, 'rgba(16,24,40,0.16)', 8, 1.7);
  ctx.strokeStyle = PALETTE.night;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, CARD_W - 20, CARD_H - 20);

  // portrait panel
  const ax = 22, ay = 64, aw = CARD_W - 44, ah = 330;
  const img = heroImages.get(heroKey(pick));
  ctx.save();
  ctx.beginPath();
  ctx.rect(ax, ay, aw, ah);
  ctx.clip();
  ctx.fillStyle = h.color.mid;
  ctx.fillRect(ax, ay, aw, ah);
  if (img) {
    if (civ) ctx.filter = 'grayscale(1) sepia(0.35) contrast(1.05) brightness(1.05)';
    drawArt(ctx, img, h.focus, ax, ay, aw, ah);
    ctx.filter = 'none';
  }
  if (civ) {
    // CLASSIFIED stamp across the file photo
    ctx.translate(ax + aw / 2, ay + ah * 0.62);
    ctx.rotate(-0.22);
    ctx.font = `400 46px ${TITLE_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const sw = ctx.measureText('CLASSIFIED').width + 30;
    ctx.strokeStyle = '#e8283c';
    ctx.lineWidth = 6;
    ctx.strokeRect(-sw / 2, -32, sw, 64);
    ctx.fillStyle = '#e8283c';
    ctx.fillText('CLASSIFIED', 0, 3);
  }
  ctx.restore();
  ctx.strokeStyle = PALETTE.night;
  ctx.lineWidth = 5;
  ctx.strokeRect(ax, ay, aw, ah);

  // header: candidate letter and card type
  fitFont(ctx, `CANDIDATE ${h.letter}`, CARD_W - 150, 40, 400, TITLE_FONT);
  ctx.textBaseline = 'alphabetic';
  inkText(ctx, `CANDIDATE ${h.letter}`, 22, 52, '#ffffff', 8, 4);
  ctx.save();
  ctx.font = `700 italic 14px ${BODY_FONT}`;
  const tag = 'HERO ID CARD';
  const tw = ctx.measureText(tag).width + 18;
  ctx.translate(CARD_W - 22 - tw, 22);
  ctx.rotate(0.03);
  ctx.fillStyle = CAPTION;
  ctx.fillRect(0, 0, tw, 24);
  ctx.strokeStyle = PALETTE.night;
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, tw, 24);
  ctx.fillStyle = PALETTE.night;
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, 9, 13);
  ctx.restore();

  // caption: candidate title and the side's rule
  const tx = 22, ty = 404, tw2 = CARD_W - 44, th = 78;
  ctx.fillStyle = PAPER;
  ctx.fillRect(tx, ty, tw2, th);
  ctx.strokeStyle = PALETTE.night;
  ctx.lineWidth = 4;
  ctx.strokeRect(tx, ty, tw2, th);
  ctx.fillStyle = PALETTE.night;
  ctx.textBaseline = 'top';
  fitFont(ctx, h.title.toUpperCase(), tw2 - 24, 26, 400, TITLE_FONT);
  ctx.fillText(h.title.toUpperCase(), tx + 12, ty + 9);
  ctx.font = `700 15px ${BODY_FONT}`;
  ctx.fillStyle = civ ? '#4a5568' : h.color.base;
  ctx.fillText(civ ? 'SECRET IDENTITY · +1 ESCAPE, -1 COMBAT' : 'HERO MODE · +1 COMBAT', tx + 12, ty + 46);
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
  const pal = PALETTE[d.deck];
  const boss = d.id === 'b_rift';
  const body = boss ? { mid: '#8f3ae0', base: '#3a0f7a' } : pal;
  const [c, ctx] = faceCanvas();
  ctx.lineJoin = 'round';

  // newsprint border + inked body with Ben-Day dots
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const g = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  g.addColorStop(0, body.mid);
  g.addColorStop(1, body.base);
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
  ag.addColorStop(0, boss ? '#ffe680' : pal.glow);
  ag.addColorStop(0.45, boss ? '#ffb020' : PALETTE.gold);
  ag.addColorStop(1, boss ? '#c0306a' : pal.mid);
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
    emblem(ctx, d, ax + aw / 2, ay + ah / 2 + 10, 1.3, boss ? '#3a0f7a' : pal.base);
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
    burst(ctx, bx, by, 46, 30, 14, d.kind === 'villain' ? '#ffffff' : PALETTE.gold);
    ctx.save();
    ctx.translate(bx, by + 2);
    ctx.rotate(-0.12);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitFont(ctx, badge, 50, 40, 400, TITLE_FONT);
    ctx.fillStyle = d.kind === 'villain' ? '#e8283c' : PALETTE.night;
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
    inkText(ctx, f, 24, CARD_H - 30, boss ? PALETTE.gold : PALETTE.gold, 5, 2);
  }
  faceCache.set(key, c);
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
