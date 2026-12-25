import * as THREE from 'three';
import { comicMaterial, EDGE_PLANE, type ComicShader } from './ComicShaders';
import { burstTexture, puffTexture, type BurstLook } from './ComicTextures';

// Comic-style combat VFX. Flat ink-outlined shapes instead of glow: the table is bright, so
// additive light and bloom would wash out. Objects are pooled at construction, per-frame code
// creates no three.js objects, and motion depends only on effect time and a seeded RNG.

const INK = '#101828';
const UP = new THREE.Vector3(0, 1, 0);
const MAX_SHARDS = 160;
const MAX_PUFFS = 40;
const MAX_STREAKS = 72;
const MAX_CHEVRONS = 15;
const BOLTS = 3;
const BOLT_SEGS = 12;

export type BurstId = 'win' | 'loss' | 'ko' | 'victory';

const BURSTS: Record<BurstId, BurstLook> = {
  win: { word: 'KAPOW!', outer: '#ff8a1e', inner: '#ffe14a', letters: '#ffffff', seed: 1 },
  loss: { word: 'CRASH!', outer: '#7a1fa8', inner: '#ff5a4a', letters: '#ffffff', seed: 2 },
  ko: { word: 'K.O.!', outer: '#d3122c', inner: '#ffffff', letters: '#ff3344', seed: 3 },
  victory: { word: 'LEGACY!', outer: '#1b66e0', inner: '#ffd23a', letters: '#ffffff', seed: 4 },
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** One place in a fixed pool. `t` starts negative for delayed effects. */
interface Slot {
  live: boolean;
  t: number;
  dur: number;
}
interface Particle extends Slot {
  i: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  axis: THREE.Vector3;
  spin: number;
  scale: THREE.Vector3;
  gravity: number;
  drag: number;
}
interface Streak extends Slot {
  i: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  width: number;
  length: number;
}
interface Chevron extends Slot {
  pos: THREE.Vector3;
}
interface Burst extends Slot {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  size: number;
  stamp: boolean;
}
interface ShaderFx extends Slot {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
}
interface Cue {
  live: boolean;
  t: number;
  run: () => void;
}

const slot = () => ({ live: false, t: 0, dur: 1 });
const particle = (_: unknown, i: number): Particle => ({
  ...slot(),
  i,
  pos: new THREE.Vector3(),
  vel: new THREE.Vector3(),
  axis: new THREE.Vector3(0, 1, 0),
  spin: 0,
  scale: new THREE.Vector3(1, 1, 1),
  gravity: 0,
  drag: 0,
});
const flat = (extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ toneMapped: false, fog: false, ...extra });

export class CombatVfx {
  readonly root = new THREE.Group();
  reducedMotion = false;
  /** Vertical band (screen units, -1 to 1) the HUD leaves free for lettering. */
  readonly free = { bottom: -0.36, top: 0.6 };
  private seed = 0x51f15e;
  private time = 0;
  private camera: THREE.PerspectiveCamera | null = null;

  private readonly shards = Array.from({ length: MAX_SHARDS }, particle);
  private readonly puffs = Array.from({ length: MAX_PUFFS }, particle);
  private readonly streaks = Array.from(
    { length: MAX_STREAKS },
    (_, i): Streak => ({ ...slot(), i, from: new THREE.Vector3(), to: new THREE.Vector3(), width: 0.1, length: 1 }),
  );
  private readonly chevrons = Array.from({ length: MAX_CHEVRONS }, (): Chevron => ({ ...slot(), pos: new THREE.Vector3() }));
  private readonly cues = Array.from({ length: 24 }, (): Cue => ({ live: false, t: 0, run: () => undefined }));
  private readonly shardMesh: THREE.InstancedMesh;
  private readonly shardInk: THREE.InstancedMesh;
  private readonly puffMesh: THREE.InstancedMesh;
  private readonly streakMesh: THREE.InstancedMesh;
  private readonly chevronMesh: THREE.InstancedMesh;
  private readonly chevronInk: THREE.InstancedMesh;
  private readonly bursts: Burst[];
  private readonly burstTex: Record<BurstId, THREE.Texture>;
  private readonly cracks: ShaderFx[];
  private readonly flames: ShaderFx[];
  private readonly curtains: ShaderFx[];
  private readonly rays: ShaderFx[];
  private readonly bolts: ShaderFx[];
  private readonly edges: ShaderFx[];
  private readonly cuts: ShaderFx[];
  private readonly shaderPools: ShaderFx[][];
  private readonly pools: { live: boolean }[][];
  private readonly boltPos: THREE.BufferAttribute;
  private boltStep = -1;

  // scratch
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly x = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor(titleFont: string, private readonly onShake: (amount: number) => void) {
    const shardGeo = new THREE.TetrahedronGeometry(0.2);
    this.shardMesh = this.instanced(shardGeo, flat(), MAX_SHARDS);
    this.shardInk = this.inkShell(shardGeo.clone().scale(1.5, 1.5, 1.5), this.shardMesh, MAX_SHARDS, THREE.BackSide);

    this.puffMesh = this.instanced(new THREE.PlaneGeometry(1, 1), flat({ map: puffTexture(), alphaTest: 0.5 }), MAX_PUFFS);

    // speed lines: tapered, lying flat on the table, long axis = +x
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.28, 0, 0.5, 0.5, 0, 0, 0.28, 0, -0.5], 3));
    streakGeo.setIndex([0, 1, 2, 0, 2, 3]);
    this.streakMesh = this.instanced(streakGeo, flat({ side: THREE.DoubleSide }), MAX_STREAKS);

    const outline = [[-0.6, -0.32], [0, 0.14], [0.6, -0.32], [0.6, 0.04], [0, 0.5], [-0.6, 0.04]].map(([x, y]) => new THREE.Vector2(x, y));
    const chevronGeo = new THREE.ShapeGeometry(new THREE.Shape(outline)).translate(0, -0.09, 0);
    this.chevronMesh = this.instanced(chevronGeo, flat({ color: '#ffd23a' }), MAX_CHEVRONS);
    this.chevronInk = this.inkShell(chevronGeo.clone().scale(1.24, 1.42, 1).translate(0, 0, -0.03), this.chevronMesh, MAX_CHEVRONS, THREE.FrontSide);

    this.burstTex = {
      win: burstTexture(BURSTS.win, titleFont),
      loss: burstTexture(BURSTS.loss, titleFont),
      ko: burstTexture(BURSTS.ko, titleFont),
      victory: burstTexture(BURSTS.victory, titleFont),
    };
    const burstGeo = new THREE.PlaneGeometry(1, 0.7);
    this.bursts = Array.from({ length: 3 }, (_, i): Burst => {
      const mesh = new THREE.Mesh(burstGeo, flat({ map: this.burstTex.win, transparent: true, depthTest: false, depthWrite: false }));
      this.adopt(mesh, 30 + i);
      return { ...slot(), mesh, size: 4, stamp: false };
    });

    this.cracks = this.shaderPool(2, 'crack', this.crackGeometry(), 2);
    this.flames = this.shaderPool(3, 'flame', this.flameGeometry(), 12);
    // dioramas are taller than the flame roots: draw the fire over the buildings
    for (const f of this.flames) f.mesh.material.depthTest = false;
    this.curtains = this.shaderPool(2, 'curtain', new THREE.CylinderGeometry(1.7, 1.7, 3, 48, 1, true).translate(0, 1.5, 0), 12);
    this.rays = this.shaderPool(1, 'rays', new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2), 1);
    const boltGeo = this.boltGeometry();
    this.boltPos = boltGeo.getAttribute('position') as THREE.BufferAttribute;
    this.bolts = this.shaderPool(1, 'bolt', boltGeo, 14);
    this.edges = this.shaderPool(2, 'edge', new THREE.PlaneGeometry(EDGE_PLANE.w, EDGE_PLANE.d).rotateX(-Math.PI / 2), 3);
    this.cuts = this.shaderPool(2, 'cut', new THREE.PlaneGeometry(2.5, 0.2).rotateX(-Math.PI / 2).translate(0, 0.03, 0), 15);
    this.shaderPools = [this.cracks, this.flames, this.curtains, this.rays, this.bolts, this.edges, this.cuts];
    this.pools = [this.cues, this.shards, this.puffs, this.streaks, this.chevrons, this.bursts, ...this.shaderPools];
  }

  // ------------------------------------------------------------ effects

  /** Emergency call: speed lines rush in to the combat pad, then dust on contact. */
  clash(at: THREE.Vector3, delay = 0): void {
    if (this.reducedMotion) return;
    this.cue(delay, () => this.converge(at, 26, '#e8283c', 0.34));
    this.cue(delay + 0.3, () => {
      this.dust(at, 8, 2.1, '#ffe9c8', 0.75);
      this.onShake(0.4);
    });
  }

  /** A card slapped down into the fight: rays jump out in the colour of the side it helps. */
  boost(at: THREE.Vector3, heroes: boolean): void {
    if (this.reducedMotion) return;
    const color = heroes ? '#1aa8ff' : '#ff2a3c';
    const n = 12;
    for (let i = 0; i < n; i++) {
      const a = ((i + this.rand() * 0.5) / n) * Math.PI * 2;
      const st = this.streak(0.36, 0, i % 3 === 0 ? INK : i % 3 === 1 ? color : '#ffd23a', 0.3, 1.3);
      st.from.set(at.x + Math.cos(a) * 0.6, 0.12, at.z + Math.sin(a) * 0.6);
      st.to.set(at.x + Math.cos(a) * 2.1, 0.12, at.z + Math.sin(a) * 2.1);
    }
    this.explode(at, 8, 2.6, [color, '#ffffff', '#ffd23a']);
    this.onShake(0.3);
  }

  /** An important card lands on a mat: its outline races outward in the colour of its kind. */
  land(at: THREE.Vector3, yaw: number, size: number, color: string, electric: boolean): void {
    if (this.reducedMotion) return;
    const f = this.take(this.edges, electric ? 0.62 : 0.5);
    f.mesh.position.copy(at).y = 0.08;
    f.mesh.rotation.set(0, yaw, 0);
    f.mesh.scale.setScalar(size);
    f.mesh.material.uniforms.uColor.value.set(color);
    f.mesh.material.uniforms.uJag.value = electric ? 1 : 0;
  }

  /** One stroke across a standing card; `angle` is the slope of the cut on its face. */
  cut(card: THREE.Object3D, angle: number, delay: number): void {
    if (this.reducedMotion) return;
    const f = this.take(this.cuts, 0.4, delay);
    f.mesh.position.copy(card.position);
    f.mesh.quaternion.copy(card.quaternion).multiply(this.q.setFromAxisAngle(UP, angle));
    f.mesh.scale.copy(card.scale);
  }

  /** The body blow that ends a fight, `delay` seconds from now. */
  strike(at: THREE.Vector3, heroes: boolean, delay: number): void {
    this.cue(delay, () => this.boost(at, heroes));
  }

  /** Win: lines pull in, the blow lands during the hold, then a lettered burst throws gold and red shards. */
  win(at: THREE.Vector3, delay = 0, hold = 0.2): void {
    this.cue(delay, () => this.converge(at, 22, '#ff8a1e', 0.24));
    this.cue(delay + hold, () => {
      this.burst('win', at, 5.2, 1.15, false);
      this.explode(at, 34, 5.5, ['#ffd23a', '#ff8a1e', '#ff4a3d', '#ffffff']);
      this.onShake(0.3);
    });
  }

  /** Loss: the table splits open under the fight, with rubble and dark smoke. */
  loss(at: THREE.Vector3, delay = 0): void {
    this.cue(delay, () => {
      this.fire(this.cracks, at, 1.9, this.rand() * Math.PI * 2);
      this.burst('loss', at, 4.8, 1.1, false);
      this.explode(at, 16, 3.6, ['#7a8396', '#505a6e', '#a7afbf']);
      this.onShake(0.42);
    });
    this.cue(delay + 0.12, () => this.dust(at, 10, 2.4, '#8b7f96', 1.1));
  }

  /** KO: the verdict is stamped down on the seat from above. */
  ko(at: THREE.Vector3, delay = 0): void {
    this.cue(delay, () => this.burst('ko', at, 4.6, 1.4, true));
    this.cue(delay + 0.17, () => {
      this.dust(at, 14, 3, '#ffffff', 0.95);
      this.fire(this.cracks, at, 1.6, this.rand() * Math.PI * 2);
      this.onShake(0.62);
    });
  }

  /** Chaos rises: inked flames stand up in the district. */
  chaosUp(at: THREE.Vector3, delay = 0): void {
    this.cue(delay, () => {
      this.fire(this.flames, at, 1.7, 0);
      this.dust(at, 5, 1.6, '#5b5266', 1.5, 1.5);
    });
  }

  /** Chaos falls: a green curtain of light comes down over the streets. */
  chaosDown(at: THREE.Vector3, delay = 0): void {
    this.cue(delay, () => this.fire(this.curtains, at, 1.2, 0));
  }

  /** Rank up: gold chevrons climb over the seat, more for a bigger jump. */
  rankUp(at: THREE.Vector3, ranks: number, delay = 0): void {
    this.cue(delay, () => {
      const n = Math.min(4, Math.max(1, ranks)) + 1;
      for (let i = 0; i < n; i++) {
        const c = this.take(this.chevrons, 1.15, i * 0.09);
        c.pos.copy(at).y = 0.4 + (n - i) * 0.72;
      }
    });
  }

  /** Good roll: a straight dash from the pad to the roller's seat. */
  dash(from: THREE.Vector3, to: THREE.Vector3, delay = 0): void {
    if (this.reducedMotion) return;
    this.cue(delay, () => {
      this.v.subVectors(to, from).setY(0).normalize();
      this.x.set(-this.v.z, 0, this.v.x);
      for (let i = 0; i < 9; i++) {
        const side = (i - 4) * 0.24;
        const y = 0.12 + i * 0.012;
        const st = this.streak(0.42, i * 0.018, i % 4 === 0 ? INK : i % 2 === 0 ? '#ffffff' : '#1aa8ff', 0.32, 3.6);
        st.from.copy(from).addScaledVector(this.x, side).setY(y);
        st.to.copy(to).addScaledVector(this.x, side * 1.8).setY(y);
      }
      this.dust(from, 4, 0.9, '#d6f1ff', 0.6);
    });
  }

  /** Bad roll: three claw cuts across the pad. */
  slash(at: THREE.Vector3, delay = 0): void {
    if (this.reducedMotion) return;
    this.cue(delay, () => {
      for (let i = 0; i < 3; i++) {
        const off = (i - 1) * 0.75;
        for (const ink of [true, false]) {
          const st = this.streak(0.5, i * 0.07, ink ? INK : '#ff2a3c', ink ? 0.5 : 0.3, ink ? 3.5 : 3.2);
          const y = ink ? 0.3 : 0.34;
          st.from.set(at.x - 1.5 + off, y, at.z - 1.5);
          st.to.set(at.x + 0.9 + off, y, at.z + 1.3);
        }
      }
      this.onShake(0.2);
    });
  }

  /** Boss moments: forked lightning drops on the portal. */
  lightning(at: THREE.Vector3, delay = 0): void {
    if (this.reducedMotion) return;
    this.cue(delay, () => {
      this.boltStep = -1;
      this.fire(this.bolts, at, 0.55, 0);
      this.explode(at, 14, 4.2, ['#b06bff', '#ffffff', '#6a2bff']);
      this.onShake(0.5);
    });
  }

  /** Match won: a fan of rays at the seat and confetti cannons from both table ends. */
  victory(seat: THREE.Vector3, delay = 0): void {
    const cannons = () => {
      this.confetti(-9, 1);
      this.confetti(9, -1);
    };
    this.cue(delay, () => {
      this.fire(this.rays, seat, 3.6, 0);
      this.burst('victory', seat, 6, 2.4, false);
      cannons();
    });
    this.cue(delay + 0.7, cannons);
  }

  // ------------------------------------------------------------ building blocks

  private rand(): number {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private cue(delay: number, run: () => void): void {
    if (delay <= 0) {
      run();
      return;
    }
    const c = this.cues.find((x) => !x.live);
    if (!c) return;
    c.live = true;
    c.t = delay;
    c.run = run;
  }

  /** Next free slot, or the one closest to finishing when the pool is full. */
  private take<T extends Slot>(pool: T[], dur: number, delay = 0): T {
    let best = pool[0];
    for (const s of pool) {
      if (!s.live) {
        best = s;
        break;
      }
      if (s.t / s.dur > best.t / best.dur) best = s;
    }
    best.live = true;
    best.t = -delay;
    best.dur = dur;
    return best;
  }

  private tint(mesh: THREE.InstancedMesh, i: number, color: string): void {
    mesh.setColorAt(i, this.c.set(color));
    mesh.instanceColor!.needsUpdate = true;
  }

  private streak(dur: number, delay: number, color: string, width: number, length: number): Streak {
    const st = this.take(this.streaks, dur, delay);
    st.width = width;
    st.length = length;
    this.tint(this.streakMesh, st.i, color);
    return st;
  }

  private converge(at: THREE.Vector3, n: number, color: string, dur: number): void {
    if (this.reducedMotion) return;
    for (let i = 0; i < n; i++) {
      const a = ((i + this.rand() * 0.7) / n) * Math.PI * 2;
      const r = 4.2 + this.rand() * 1.8;
      const st = this.streak(dur * (0.75 + this.rand() * 0.25), 0, i % 4 === 0 ? INK : color, 0.22 + this.rand() * 0.22, 2 + this.rand() * 1.2);
      st.from.set(at.x + Math.cos(a) * r, 0.1, at.z + Math.sin(a) * r);
      st.to.set(at.x + Math.cos(a) * 1.5, 0.1, at.z + Math.sin(a) * 1.5);
    }
  }

  private shard(dur: number, color: string): Particle {
    const p = this.take(this.shards, dur);
    p.pos.copy(this.p);
    p.axis.set(this.rand() - 0.5, this.rand() - 0.5, this.rand() - 0.5).addScalar(1e-4).normalize();
    p.spin = 5 + this.rand() * 9;
    p.gravity = 11;
    p.drag = 0;
    this.tint(this.shardMesh, p.i, color);
    return p;
  }

  private explode(at: THREE.Vector3, n: number, speed: number, colors: string[]): void {
    if (this.reducedMotion) return;
    this.p.copy(at).y = 0.5;
    for (let i = 0; i < n; i++) {
      const sh = this.shard(0.8 + this.rand() * 0.45, colors[i % colors.length]);
      const a = ((i + this.rand()) / n) * Math.PI * 2;
      const sp = speed * (0.55 + this.rand() * 0.6);
      sh.vel.set(Math.cos(a) * sp, 3.4 + this.rand() * 3.6, Math.sin(a) * sp);
      sh.scale.setScalar(0.7 + this.rand() * 1.1);
    }
  }

  private confetti(x: number, dir: number): void {
    if (this.reducedMotion) return;
    const colors = ['#ffd23a', '#ff3d4a', '#2f8dff', '#ffffff', '#35d07f'];
    this.p.set(x, 0.4, 3);
    for (let i = 0; i < 36; i++) {
      const sh = this.shard(1.9 + this.rand() * 0.8, colors[i % colors.length]);
      sh.vel.set(dir * (3 + this.rand() * 8), 6 + this.rand() * 5, -3.5 + this.rand() * 5);
      sh.scale.set(1.1, 0.35 + this.rand() * 0.5, 0.7);
      sh.gravity = 6.5;
      sh.drag = 0.35;
    }
  }

  private dust(at: THREE.Vector3, n: number, spread: number, color: string, dur: number, rise = 0.5): void {
    if (this.reducedMotion) return;
    for (let i = 0; i < n; i++) {
      const p = this.take(this.puffs, dur * (0.75 + this.rand() * 0.35));
      const a = ((i + this.rand() * 0.5) / n) * Math.PI * 2;
      p.pos.set(at.x + Math.cos(a) * 0.5, 0.35, at.z + Math.sin(a) * 0.5);
      p.vel.set(Math.cos(a) * spread, rise, Math.sin(a) * spread);
      p.scale.setScalar(0.75 + this.rand() * 0.7);
      p.spin = this.rand() * Math.PI * 2;
      this.tint(this.puffMesh, p.i, color);
    }
  }

  private burst(id: BurstId, at: THREE.Vector3, size: number, dur: number, stamp: boolean): void {
    const b = this.take(this.bursts, dur);
    const pos = b.mesh.position;
    b.mesh.material.map = this.burstTex[id];
    b.size = size;
    b.stamp = stamp;
    pos.copy(at).y = 1.1;
    const cam = this.camera;
    if (!cam) return;
    // portrait views crop the side seats and the HUD covers the near one: slide to a clear spot
    const halfH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.position.distanceTo(pos);
    const halfW = halfH * cam.aspect;
    b.size = Math.min(size, halfW * 1.2);
    const limX = Math.max(0, 1 - (b.size * 0.52) / halfW);
    const tall = (b.size * 0.36) / halfH;
    this.p.copy(pos).project(cam);
    const nx = THREE.MathUtils.clamp(this.p.x, -limX, limX);
    const ny = THREE.MathUtils.clamp(this.p.y, this.free.bottom + tall, this.free.top - tall);
    if (nx !== this.p.x || ny !== this.p.y) pos.set(nx, ny, this.p.z).unproject(cam);
  }

  private fire(pool: ShaderFx[], at: THREE.Vector3, dur: number, yaw: number): void {
    if (this.reducedMotion) return;
    const f = this.take(pool, dur);
    f.mesh.position.copy(at).y = 0.07;
    f.mesh.rotation.set(0, yaw, 0);
  }

  // ------------------------------------------------------------ geometry

  private adopt(mesh: THREE.Mesh, order: number): void {
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    this.root.add(mesh);
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, max: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    this.adopt(mesh, 10);
    return mesh;
  }

  /** Dark shell that shares the source mesh's instance transforms. */
  private inkShell(geo: THREE.BufferGeometry, of: THREE.InstancedMesh, max: number, side: THREE.Side): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, flat({ color: INK, side }), max);
    mesh.instanceMatrix = of.instanceMatrix;
    this.adopt(mesh, 9);
    return mesh;
  }

  private shaderPool(n: number, kind: ComicShader, geo: THREE.BufferGeometry, order: number): ShaderFx[] {
    return Array.from({ length: n }, () => {
      const mesh = new THREE.Mesh(geo, comicMaterial(kind));
      this.adopt(mesh, order);
      return { ...slot(), mesh };
    });
  }

  /** Branching fault lines on the table; aDist runs 0 to 1 from the centre to each tip. */
  private crackGeometry(): THREE.BufferGeometry {
    const pos: number[] = [];
    const dist: number[] = [];
    const side: number[] = [];
    const idx: number[] = [];
    const line = (x0: number, z0: number, angle: number, length: number, width: number, d0: number, branch: boolean) => {
      const segs = branch ? 4 : 7;
      let x = x0, z = z0, a = angle, prev = -1;
      for (let i = 0; i <= segs; i++) {
        const k = i / segs;
        const w = width * (1 - k) + 0.004;
        const nx = -Math.sin(a) * w, nz = Math.cos(a) * w;
        const b = pos.length / 3;
        pos.push(x + nx, 0, z + nz, x - nx, 0, z - nz);
        const d = d0 + (1 - d0) * k;
        dist.push(d, d);
        side.push(1, -1);
        if (prev >= 0) idx.push(prev, prev + 1, b, prev + 1, b + 1, b);
        prev = b;
        if (!branch && (i === 2 || i === 4)) line(x, z, a + (i === 2 ? 0.8 : -0.75), length * 0.36, w * 0.7, d, true);
        a = angle + (this.rand() - 0.5) * 1.1;
        x += (Math.cos(a) * length) / segs;
        z += (Math.sin(a) * length) / segs;
      }
    };
    for (let i = 0; i < 8; i++) line(0, 0, (i / 8) * Math.PI * 2 + this.rand() * 0.4, 2.5 + this.rand() * 1.1, 0.15, 0, false);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
    g.setIndex(idx);
    return g;
  }

  /** Five flame quads in one draw call; the mesh faces the camera. */
  private flameGeometry(): THREE.BufferGeometry {
    const pos: number[] = [];
    const uv: number[] = [];
    const seed: number[] = [];
    const idx: number[] = [];
    const tongues = [[-1.45, 1.5, 1.0, -0.2], [1.4, 1.7, 1.1, -0.1], [-0.7, 2.3, 1.3, 0], [0.75, 2.1, 1.25, 0.05], [0, 1.6, 1.2, 0.15]];
    tongues.forEach(([x, h, w, z], i) => {
      pos.push(x - w / 2, 0, z, x + w / 2, 0, z, x + w / 2, h, z, x - w / 2, h, z);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      seed.push(i, i, i, i);
      const b = i * 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    g.setIndex(idx);
    return g;
  }

  private boltGeometry(): THREE.BufferGeometry {
    const n = BOLTS * (BOLT_SEGS + 1) * 2;
    const uv: number[] = [];
    const idx: number[] = [];
    for (let b = 0; b < BOLTS; b++) {
      for (let i = 0; i <= BOLT_SEGS; i++) {
        const k = (b * (BOLT_SEGS + 1) + i) * 2;
        uv.push(0, i / BOLT_SEGS, 1, i / BOLT_SEGS);
        if (i < BOLT_SEGS) idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  /** New zigzag for every bolt, from 7 units up down to the pad. */
  private reshapeBolts(): void {
    for (let b = 0; b < BOLTS; b++) {
      for (let i = 0; i <= BOLT_SEGS; i++) {
        const k = i / BOLT_SEGS;
        const cx = (b - 1) * (2.4 - 1.7 * k) + (this.rand() - 0.5) * 0.9;
        const w = (b === 1 ? 0.2 : 0.13) * (1 - 0.5 * k);
        const o = (b * (BOLT_SEGS + 1) + i) * 2;
        this.boltPos.setXYZ(o, cx - w, 7 * (1 - k), 0);
        this.boltPos.setXYZ(o + 1, cx + w, 7 * (1 - k), 0);
      }
    }
    this.boltPos.needsUpdate = true;
  }

  // ------------------------------------------------------------ frame

  update(dt: number, camera: THREE.Camera): void {
    this.camera = camera as THREE.PerspectiveCamera;
    this.time += dt;
    for (const c of this.cues) {
      if (!c.live) continue;
      c.t -= dt;
      if (c.t <= 0) {
        c.live = false;
        c.run();
      }
    }
    this.updateShards(dt);
    this.updatePuffs(dt, camera);
    this.updateStreaks(dt);
    this.updateChevrons(dt, camera);
    this.updateBursts(dt, camera);
    for (const pool of this.shaderPools) this.updateShaders(pool, dt, camera);
  }

  /** Advance a slot; false while waiting, finished or idle. */
  private step(s: Slot, dt: number): boolean {
    if (!s.live) return false;
    s.t += dt;
    if (s.t >= s.dur) s.live = false;
    return s.live && s.t >= 0;
  }

  private updateShards(dt: number): void {
    let any = false;
    for (const p of this.shards) {
      if (this.step(p, dt)) {
        any = true;
        const t = p.drag > 0 ? (1 - Math.exp(-p.drag * p.t)) / p.drag : p.t;
        this.p.copy(p.pos).addScaledVector(p.vel, t);
        this.p.y = Math.max(0.12, this.p.y - 0.5 * p.gravity * t * t);
        this.q.setFromAxisAngle(p.axis, p.spin * p.t);
        this.s.copy(p.scale).multiplyScalar(1 - smooth(0.7, 1, p.t / p.dur));
        this.m.compose(this.p, this.q, this.s);
      } else this.m.makeScale(0, 0, 0);
      this.shardMesh.setMatrixAt(p.i, this.m);
    }
    this.show(this.shardMesh, any);
    this.shardInk.visible = any;
  }

  private updatePuffs(dt: number, camera: THREE.Camera): void {
    let any = false;
    for (const p of this.puffs) {
      if (this.step(p, dt)) {
        any = true;
        const k = p.t / p.dur;
        this.p.copy(p.pos).addScaledVector(p.vel, easeOut(k));
        this.q.setFromAxisAngle(this.v.set(0, 0, 1), p.spin + k * 0.5).premultiply(camera.quaternion);
        this.s.copy(p.scale).multiplyScalar(smooth(0, 0.18, k) * (1 + k * 0.5) * (1 - smooth(0.5, 1, k)));
        this.m.compose(this.p, this.q, this.s);
      } else this.m.makeScale(0, 0, 0);
      this.puffMesh.setMatrixAt(p.i, this.m);
    }
    this.show(this.puffMesh, any);
  }

  private updateStreaks(dt: number): void {
    let any = false;
    for (const st of this.streaks) {
      if (this.step(st, dt)) {
        any = true;
        const k = st.t / st.dur;
        this.x.subVectors(st.to, st.from).setY(0).normalize();
        this.v.crossVectors(this.x, UP);
        this.m.makeBasis(this.x, UP, this.v);
        this.m.scale(this.s.set(st.length * Math.sin(Math.PI * (0.12 + k * 0.87)), 1, st.width * (1 - k * 0.6)));
        this.m.setPosition(this.p.lerpVectors(st.from, st.to, easeOut(k)));
      } else this.m.makeScale(0, 0, 0);
      this.streakMesh.setMatrixAt(st.i, this.m);
    }
    this.show(this.streakMesh, any);
  }

  private updateChevrons(dt: number, camera: THREE.Camera): void {
    let any = false;
    for (let i = 0; i < this.chevrons.length; i++) {
      const c = this.chevrons[i];
      if (this.step(c, dt)) {
        any = true;
        const k = c.t / c.dur;
        this.p.copy(c.pos);
        let size = 1.05 * (1 - smooth(0.78, 1, k));
        if (!this.reducedMotion) {
          this.p.y += easeOut(k) * 1.5 - 0.6;
          size *= smooth(0, 0.14, k) * (1 + 0.35 * Math.sin(Math.PI * clamp01(k / 0.3)));
        }
        this.m.compose(this.p, camera.quaternion, this.s.setScalar(size));
      } else this.m.makeScale(0, 0, 0);
      this.chevronMesh.setMatrixAt(i, this.m);
    }
    this.show(this.chevronMesh, any);
    this.chevronInk.visible = any;
  }

  private updateBursts(dt: number, camera: THREE.Camera): void {
    for (const b of this.bursts) {
      b.mesh.visible = this.step(b, dt);
      if (!b.mesh.visible) continue;
      b.mesh.quaternion.copy(camera.quaternion);
      const out = smooth(b.dur - 0.18, b.dur, b.t);
      let k = 1;
      let alpha = 1 - out;
      if (!this.reducedMotion) {
        if (b.stamp) {
          // falls in from the camera side and lands at 0.17 s with a small squash
          const fall = clamp01(b.t / 0.17);
          k = 1 + 2.4 * (1 - fall * fall) - 0.14 * Math.sin(Math.PI * clamp01((b.t - 0.17) / 0.16));
          alpha *= smooth(0, 0.08, b.t);
        } else k = b.t < 0.07 ? 0.25 + (b.t / 0.07) * 1.05 : 1 + 0.3 * Math.exp(-(b.t - 0.07) * 14);
        k *= 1 + out * 0.15;
      }
      b.mesh.scale.setScalar(b.size * k);
      b.mesh.material.opacity = alpha;
    }
  }

  private updateShaders(pool: ShaderFx[], dt: number, camera: THREE.Camera): void {
    for (const f of pool) {
      f.mesh.visible = this.step(f, dt);
      if (!f.mesh.visible) continue;
      const u = f.mesh.material.uniforms;
      u.uT.value = f.t / f.dur;
      u.uTime.value = this.time;
      if (pool === this.flames) f.mesh.quaternion.copy(camera.quaternion);
      if (pool === this.bolts) {
        const step = Math.floor(f.t / 0.07);
        if (step !== this.boltStep) {
          this.boltStep = step;
          this.reshapeBolts();
        }
      }
    }
  }

  private show(mesh: THREE.InstancedMesh, any: boolean): void {
    mesh.visible = any;
    if (any) mesh.instanceMatrix.needsUpdate = true;
  }

  get active(): boolean {
    return this.pools.some((pool) => pool.some((s) => s.live));
  }

  /** Drop every running effect (test states, new match). */
  clear(): void {
    for (const pool of this.pools) for (const s of pool) s.live = false;
    for (const o of this.root.children) o.visible = false;
  }

  /** Upload textures and compile shaders before the first fight, so no effect starts with a hitch. */
  warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    for (const t of Object.values(this.burstTex)) renderer.initTexture(t);
    renderer.initTexture((this.puffMesh.material as THREE.MeshBasicMaterial).map!);
    renderer.compile(this.root, camera, scene);
  }

  /** The table frees geometries, materials and current maps; this frees the rest. */
  dispose(): void {
    for (const t of Object.values(this.burstTex)) t.dispose();
    for (const m of [this.shardMesh, this.shardInk, this.puffMesh, this.streakMesh, this.chevronMesh, this.chevronInk]) m.dispose();
  }
}
