import * as THREE from 'three';
import { BODY_FONT, PALETTE, TITLE_FONT } from './cardArt';

// The set around the game: table frame, floor, player mats, plates and card shapes.
// Enamel navy and brushed gold are the two house materials.

export const NAVY = '#12306e';
export const NAVY_DEEP = '#0b1f4a';
export const GOLD = '#f2b92c';

export const enamel = new THREE.MeshStandardMaterial({ color: '#0f2b66', roughness: 0.2, metalness: 0.35 });
export const enamelDeep = new THREE.MeshStandardMaterial({ color: NAVY_DEEP, roughness: 0.4, metalness: 0.2 });
export const gold = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.3, metalness: 0.85, emissive: '#7a4a00', emissiveIntensity: 0.35 });

export function texture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

function sheet(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Outline of a rounded rectangle on the XZ plane, clockwise seen from above. */
function outline(w: number, d: number, r: number, steps: number): [number, number][] {
  const pts: [number, number][] = [];
  const corners: [number, number, number][] = [
    [w / 2 - r, d / 2 - r, 0],
    [-w / 2 + r, d / 2 - r, 1],
    [-w / 2 + r, -d / 2 + r, 2],
    [w / 2 - r, -d / 2 + r, 3],
  ];
  for (const [x, z, q] of corners)
    for (let i = 0; i <= steps; i++) {
      const a = (q + i / steps) * (Math.PI / 2);
      pts.push([x + Math.cos(a) * r, z + Math.sin(a) * r]);
    }
  return pts;
}

/** A slab with rounded corners. Material slots match BoxGeometry: 0 edge, 2 top, 3 bottom. */
export function roundedSlab(w: number, h: number, d: number, r: number, steps = 5): THREE.BufferGeometry {
  return prism(outline(w, d, r, steps), w, h, d);
}

/** The same slab cut in two along a straight line through its middle; `n` points at the first piece. */
export function splitSlab(w: number, h: number, d: number, r: number, n: [number, number], steps = 5): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const pts = outline(w, d, r, steps);
  const piece = (sign: number): THREE.BufferGeometry => {
    const depth = ([x, z]: [number, number]) => sign * (x * n[0] + z * n[1]);
    const out: [number, number][] = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const a = depth(p);
      const b = depth(q);
      if (a >= 0) out.push(p);
      if (a * b < 0) out.push([p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)]);
    });
    return prism(out, w, h, d);
  };
  return [piece(1), piece(-1)];
}

/** Upright prism over a convex outline, textured as part of a w × d card. */
function prism(pts: [number, number][], w: number, h: number, d: number): THREE.BufferGeometry {
  const cx = pts.reduce((t, p) => t + p[0], 0) / pts.length;
  const cz = pts.reduce((t, p) => t + p[1], 0) / pts.length;
  const n = pts.length;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const geo = new THREE.BufferGeometry();
  const cap = (y: number, up: number) => {
    const from = pos.length / 3;
    const first = idx.length;
    pos.push(cx, y, cz);
    nor.push(0, up, 0);
    uv.push(cx / w + 0.5, (-up * cz) / d + 0.5);
    for (const [x, z] of pts) {
      pos.push(x, y, z);
      nor.push(0, up, 0);
      uv.push(x / w + 0.5, (-up * z) / d + 0.5);
    }
    for (let i = 0; i < n; i++) {
      const a = from + 1 + i;
      const b = from + 1 + ((i + 1) % n);
      if (up > 0) idx.push(from, b, a);
      else idx.push(from, a, b);
    }
    geo.addGroup(first, n * 3, up > 0 ? 2 : 3);
  };
  cap(h / 2, 1);
  cap(-h / 2, -1);
  const from = pos.length / 3;
  const first = idx.length;
  for (let i = 0; i <= n; i++) {
    const [x, z] = pts[i % n];
    const [px, pz] = pts[(i + n - 1) % n];
    const [qx, qz] = pts[(i + 1) % n];
    const len = Math.hypot(qz - pz, qx - px) || 1;
    for (const y of [h / 2, -h / 2]) {
      pos.push(x, y, z);
      nor.push((qz - pz) / len, 0, -(qx - px) / len);
      uv.push(i / n, y / h + 0.5);
    }
  }
  for (let i = 0; i < n; i++) {
    const a = from + i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  geo.addGroup(first, n * 6, 0);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

function roundRect(hx: number, hz: number, r: number, into: THREE.Shape | THREE.Path): void {
  into.moveTo(-hx + r, -hz);
  into.lineTo(hx - r, -hz).absarc(hx - r, -hz + r, r, -Math.PI / 2, 0, false);
  into.lineTo(hx, hz - r).absarc(hx - r, hz - r, r, 0, Math.PI / 2, false);
  into.lineTo(-hx + r, hz).absarc(-hx + r, hz - r, r, Math.PI / 2, Math.PI, false);
  into.lineTo(-hx, -hz + r).absarc(-hx + r, -hz + r, r, Math.PI, Math.PI * 1.5, false);
}

function ring(hx: number, hz: number, r: number, width: number, height: number, bevel: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  roundRect(hx, hz, r, s);
  const hole = new THREE.Path();
  roundRect(hx - width, hz - width, Math.max(0.05, r - width), hole);
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 10 });
  g.rotateX(-Math.PI / 2);
  return g;
}

function starShape(outer: number, inner: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? inner : outer;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return s;
}

/** Lacquered frame with a gold inlay, a gold lip around the map and a star medallion on each corner. */
export function tableFrame(centerZ: number): THREE.Group {
  const g = new THREE.Group();
  g.position.z = centerZ;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.castShadow = shadow;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  add(ring(13.85, 9.72, 1.1, 0.95, 0.42, 0.09), enamel, -0.1);
  add(ring(13.6, 9.47, 0.9, 0.17, 0.03, 0.015), gold, 0.41, false);
  add(ring(13.0, 8.88, 0.3, 0.14, 0.2, 0.03), gold, 0.02);
  const body = new THREE.Mesh(roundedSlab(27.3, 1.1, 19.05, 1), enamelDeep);
  body.position.y = -0.62;
  g.add(body);
  const foot = new THREE.Mesh(roundedSlab(27.6, 0.12, 19.35, 1.1), gold);
  foot.position.y = -0.72;
  g.add(foot);
  const disc = new THREE.CylinderGeometry(0.56, 0.62, 0.16, 32);
  const face = new THREE.CylinderGeometry(0.45, 0.45, 0.04, 32);
  const star = new THREE.ExtrudeGeometry(starShape(0.36, 0.15), { depth: 0.05, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
  star.rotateX(-Math.PI / 2);
  for (const x of [-13.12, 13.12])
    for (const z of [-8.99, 8.99]) {
      for (const [geo, mat, y] of [[disc, gold, 0.44], [face, enamelDeep, 0.53], [star, gold, 0.55]] as const) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.castShadow = geo === disc;
        g.add(m);
      }
    }
  return g;
}

/** The HOC operations floor far below the table, painted as one sheet with the table's shadow in it. */
export function hocFloor(): THREE.Mesh {
  const size = 2048;
  const world = 92;
  const [c, ctx] = sheet(size, size);
  const mid = size / 2;
  const px = size / world;
  const base = ctx.createRadialGradient(mid - 300, mid - 420, 80, mid, mid, size * 0.62);
  base.addColorStop(0, '#4aa5ff');
  base.addColorStop(0.45, '#2273e6');
  base.addColorStop(1, '#1046ae');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  // sunburst inlay
  ctx.save();
  ctx.translate(mid, mid);
  for (let i = 0; i < 36; i += 2) {
    const a = (i / 36) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, size, a, a + (Math.PI * 2) / 36);
    ctx.fillStyle = 'rgba(255,255,255,0.075)';
    ctx.fill();
  }
  // halftone that grows toward the edge
  ctx.fillStyle = 'rgba(8,32,96,0.2)';
  const gap = 13;
  for (let y = -mid; y < mid; y += gap)
    for (let x = -mid + ((Math.round(y / gap) & 1) * gap) / 2; x < mid; x += gap) {
      const r = (Math.hypot(x, y) / mid - 0.42) * 6.4;
      if (r > 0.5) {
        ctx.beginPath();
        ctx.arc(x, y, Math.min(r, 5), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  // league rings
  const circle = (r: number, w: number, color: string) => {
    ctx.beginPath();
    ctx.arc(0, 0, r * px, 0, Math.PI * 2);
    ctx.lineWidth = w * px;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  circle(21.3, 3.1, 'rgba(10,34,98,0.62)');
  circle(19.65, 0.2, GOLD);
  circle(22.95, 0.2, GOLD);
  circle(25.2, 0.12, 'rgba(255,255,255,0.4)');
  ctx.font = `400 ${1.75 * px}px ${TITLE_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  const words = 'HERO OVERSIGHT COMMISSION  ★  NOBLEMURE CITY  ★  ';
  const full = words.repeat(2);
  for (let i = 0; i < full.length; i++) {
    ctx.save();
    ctx.rotate((i / full.length) * Math.PI * 2);
    ctx.translate(0, -21.25 * px);
    ctx.fillStyle = full[i] === '★' ? GOLD : 'rgba(255,255,255,0.5)';
    ctx.fillText(full[i], 0, 0);
    ctx.restore();
  }
  // window light falling across the room
  ctx.rotate(-0.42);
  for (let i = -4; i < 5; i++) {
    const g = ctx.createLinearGradient(0, -mid, 0, mid);
    g.addColorStop(0, 'rgba(255,246,214,0.2)');
    g.addColorStop(1, 'rgba(255,246,214,0)');
    ctx.fillStyle = g;
    ctx.fillRect(i * 11 * px, -size, 5.2 * px, size * 2);
  }
  ctx.restore();
  // soft shadow of the table, thrown away from the key light
  ctx.save();
  ctx.filter = 'blur(34px)';
  ctx.fillStyle = 'rgba(4,16,56,0.62)';
  ctx.beginPath();
  ctx.roundRect(mid - 14.5 * px + 46, mid - 10.6 * px + 30, 29 * px, 21 * px, 60);
  ctx.fill();
  ctx.restore();
  const m = new THREE.Mesh(new THREE.PlaneGeometry(world, world), new THREE.MeshBasicMaterial({ map: texture(c), color: '#a3b4d0', fog: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(0, -6, -2.2);
  return m;
}

/** Printed sheet that lies on the table. */
export function decal(c: HTMLCanvasElement, w: number, d: number): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ map: texture(c), transparent: true, depthWrite: false, roughness: 0.45, metalness: 0 }),
  );
  m.rotation.x = -Math.PI / 2;
  m.receiveShadow = true;
  return m;
}

function panel(ctx: CanvasRenderingContext2D, w: number, h: number, r: number, fill: string | CanvasGradient, line = 7): void {
  ctx.beginPath();
  ctx.roundRect(line, line, w - line * 2, h - line * 2, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = line;
  ctx.strokeStyle = GOLD;
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(line * 2.4, line * 2.4, w - line * 4.8, h - line * 4.8, Math.max(2, r - line * 1.4));
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.stroke();
}

/** Player mat: smoked glass with a fine border, so the cards stand clear of the map. */
export function matSheet(w: number, d: number): HTMLCanvasElement {
  const H = Math.round((1024 * d) / w);
  const [c, ctx] = sheet(1024, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(18,48,110,0.82)');
  g.addColorStop(1, 'rgba(11,31,74,0.82)');
  ctx.beginPath();
  ctx.roundRect(6, 6, 1012, H - 12, 30);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.stroke();
  return c;
}

/** What lights up on the active player's mat: the border and a soft inner edge. */
export function matGlow(w: number, d: number): HTMLCanvasElement {
  const H = Math.round((1024 * d) / w);
  const [c, ctx] = sheet(1024, H);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 1024, H);
  ctx.beginPath();
  ctx.roundRect(8, 8, 1008, H - 16, 28);
  ctx.clip();
  ctx.strokeStyle = '#ffffff';
  for (const [w, a] of [[64, 0.1], [40, 0.16], [12, 1]]) {
    ctx.globalAlpha = a;
    ctx.lineWidth = w;
    ctx.stroke();
  }
  return c;
}

/** Tag beside the items a player carries without using them. */
export function idleTag(w: number, d: number): HTMLCanvasElement {
  const [c, ctx] = sheet(w * 200, d * 200);
  ctx.beginPath();
  ctx.roundRect(4, 4, c.width - 8, c.height - 8, 16);
  ctx.fillStyle = '#ffe9a8';
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = PALETTE.night;
  ctx.stroke();
  ctx.fillStyle = PALETTE.night;
  ctx.font = `400 ${c.height * 0.74}px ${TITLE_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NOT IN USE', c.width / 2, c.height * 0.54, c.width - 28);
  return c;
}

/** District nameplate with three chaos sockets at its right end. */
export function districtPlate(name: string, sub: string, color: string, w: number, d: number, sockets: number[]): HTMLCanvasElement {
  const k = 220;
  const [c, ctx] = sheet(w * k, d * k);
  const g = ctx.createLinearGradient(0, 0, 0, c.height);
  g.addColorStop(0, '#1b469c');
  g.addColorStop(1, NAVY_DEEP);
  panel(ctx, c.width, c.height, 34, g);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(26, 30, 16, c.height - 60, 8);
  ctx.fill();
  const dots = (sockets[0] + w / 2) * k - 37; // left edge of the first socket
  ctx.font = `400 74px ${TITLE_FONT}`;
  const label = ctx.measureText('CHAOS').width;
  const fit = (text: string, size: number, room: number, font: (n: number) => string) => {
    ctx.font = font(size);
    while (ctx.measureText(text).width > room && size > 18) ctx.font = font(--size);
  };
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  fit(name.toUpperCase(), 84, dots - 18 - label - 26 - 62, (n) => `400 ${n}px ${TITLE_FONT}`);
  ctx.fillText(name.toUpperCase(), 62, c.height * 0.37);
  ctx.fillStyle = '#ffdf7a';
  fit(sub, 46, dots - 23 - 62, (n) => `700 ${n}px ${BODY_FONT}`);
  ctx.fillText(sub, 62, c.height * 0.74);
  // what the dots count; it sits beside them, above the end of a long rule line
  ctx.font = `400 74px ${TITLE_FONT}`;
  ctx.fillStyle = '#ffc2c9';
  ctx.fillText('CHAOS', dots - 18 - label, c.height * 0.38);
  for (const x of sockets) {
    ctx.beginPath();
    ctx.arc((x + w / 2) * k, c.height / 2, 37, 0, Math.PI * 2);
    ctx.fillStyle = '#061333';
    ctx.fill();
  }
  return c;
}

/** Tray that keeps a deck and its discard pile together. */
export function traySheet(color: string, w: number, d: number): HTMLCanvasElement {
  const k = 180;
  const [c, ctx] = sheet(w * k, d * k);
  const g = ctx.createLinearGradient(0, 0, 0, c.height);
  g.addColorStop(0, 'rgba(27,70,156,0.92)');
  g.addColorStop(1, 'rgba(11,31,74,0.92)');
  panel(ctx, c.width, c.height, 34, g);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 5;
  ctx.setLineDash([22, 14]);
  for (const x of [c.width * 0.27, c.width * 0.73]) {
    ctx.beginPath();
    ctx.roundRect(x - 0.54 * k, c.height / 2 - 0.74 * k, 1.08 * k, 1.48 * k, 16);
    ctx.stroke();
  }
  return c;
}

/** Arena marking under a fight: comic burst between two rings. White, tinted by the material. */
export function arenaSheet(): HTMLCanvasElement {
  const [c, ctx] = sheet(768, 768);
  ctx.translate(384, 384);
  ctx.strokeStyle = ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(0, 0, 366, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 296, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 48; i++) {
    ctx.save();
    ctx.rotate((i / 48) * Math.PI * 2);
    ctx.beginPath();
    const tall = i % 4 === 0;
    ctx.moveTo(-9, -302);
    ctx.lineTo(9, -302);
    ctx.lineTo(0, tall ? -352 : -326);
    ctx.fill();
    ctx.restore();
  }
  const g = ctx.createRadialGradient(0, 0, 60, 0, 0, 300);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,255,255,0.28)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 296, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

/** Thin paper lines for the sides of a deck. */
export function deckEdge(): THREE.MeshStandardMaterial {
  const [c, ctx] = sheet(8, 128);
  for (let y = 0; y < 128; y++) {
    ctx.fillStyle = y % 4 === 0 ? '#b9ad94' : y % 2 ? '#fffaf0' : '#efe6d2';
    ctx.fillRect(0, y, 8, 1);
  }
  return new THREE.MeshStandardMaterial({ map: texture(c), roughness: 0.8 });
}
