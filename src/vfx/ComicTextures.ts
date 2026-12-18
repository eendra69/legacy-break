import * as THREE from 'three';

// Canvas art for the combat VFX, baked once at boot: lettered bursts and an inked dust puff.

const INK = '#101828';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.lineJoin = 'round';
  return [c, ctx];
}

function texture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Irregular jagged star, the same on every run (no Math.random). */
function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, inner: number, seed: number): void {
  const points = 13;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const wobble = 0.86 + 0.14 * Math.sin(i * 12.9898 + seed * 78.233);
    const k = i % 2 === 0 ? wobble : inner * wobble;
    ctx.lineTo(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k);
  }
  ctx.closePath();
}

export interface BurstLook {
  word: string;
  outer: string;
  inner: string;
  letters: string;
  seed: number;
}

/** "POW" balloon: ink shadow, two-tone jagged star, halftone and outlined lettering. */
export function burstTexture(look: BurstLook, font: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(640, 448);
  const cx = 320, cy = 224;
  ctx.fillStyle = INK;
  starPath(ctx, cx + 10, cy + 12, 296, 200, 0.7, look.seed);
  ctx.fill();
  starPath(ctx, cx, cy, 296, 200, 0.7, look.seed);
  ctx.fillStyle = look.outer;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 12;
  ctx.stroke();
  starPath(ctx, cx, cy, 226, 148, 0.76, look.seed + 1);
  ctx.fillStyle = look.inner;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = look.outer;
  ctx.globalAlpha = 0.5;
  for (let row = 0; row < 24; row++) {
    const y = 70 + row * 14;
    const r = ((y - 190) / 210) * 6;
    if (r < 0.6) continue;
    for (let x = 80 + (row % 2) * 7; x < 570; x += 14) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.translate(cx, cy + 6);
  ctx.rotate(-0.09);
  let size = 150;
  do {
    size -= 4;
    ctx.font = `400 ${size}px ${font}`;
  } while (ctx.measureText(look.word).width > 430 && size > 40);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 26;
  ctx.strokeText(look.word, 5, 7);
  ctx.strokeText(look.word, 0, 0);
  ctx.fillStyle = look.letters;
  ctx.fillText(look.word, 0, 0);
  return texture(c);
}

/** White dust puff with an ink rim; tinted per instance. */
export function puffTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  const lobes: [number, number, number][] = [[64, 70, 34], [38, 74, 22], [90, 76, 22], [50, 48, 24], [80, 50, 23]];
  const layer = (color: string, dx: number, dy: number, grow: number, k: number) => {
    ctx.fillStyle = color;
    for (const [x, y, r] of lobes) {
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r * k + grow, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  layer(INK, 0, 0, 6, 1);
  layer('#c9ced8', 0, 0, 0, 1);
  layer('#ffffff', -3, -6, 0, 0.82);
  return texture(c);
}
