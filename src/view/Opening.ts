import * as THREE from 'three';
import type { CueName } from '../audio/cues';
import type { Deck } from '../rules/types';

// Before the first turn both decks come up to the viewer, are riffled, go back to their trays
// and deal to every seat. The cards here are stand-ins: the real hands appear when it is over.

const CARDS = 26;
const SHOW = { x: 3.1, y: 2, z: 0.9, scale: 2.1, tilt: 0.3 };
/** Seconds: packets apart, first card falls, last card falls, squared up, back on the tray, last deal away. */
const T = { split: 0.32, from: 0.42, to: 0.95, square: 1.12, home: 1.36, deal: 1.3, gap: 0.03, fly: 0.36 };
const PER_SEAT = 4;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => clamp01(x) ** 2 * (3 - 2 * clamp01(x));

interface Pack {
  deck: Deck;
  mesh: THREE.InstancedMesh;
  home: THREE.Vector3;
  sign: number;
}

export class Opening {
  readonly root = new THREE.Group();
  private readonly packs: Pack[];
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly e = new THREE.Euler();
  private t = -1;
  private end = 0;
  private sounded = 0;
  private seats: THREE.Vector3[] = [];
  private onDone: (() => void) | null = null;

  constructor(
    geo: THREE.BufferGeometry,
    edge: THREE.Material,
    back: (deck: Deck) => THREE.Material,
    homes: Record<Deck, THREE.Vector3>,
    private readonly sound: (name: CueName) => void,
  ) {
    this.root.visible = false;
    this.packs = (['alarm', 'arsenal'] as Deck[]).map((deck, i) => {
      const mesh = new THREE.InstancedMesh(geo, [edge, edge, back(deck), back(deck), edge, edge], CARDS);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      this.root.add(mesh);
      return { deck, mesh, home: homes[deck], sign: i ? 1 : -1 };
    });
  }

  get active(): boolean {
    return this.t >= 0;
  }

  play(seats: THREE.Vector3[], onDone: () => void): void {
    this.seats = seats;
    this.onDone = onDone;
    this.t = 0;
    this.sounded = 0;
    this.end = T.deal + (seats.length * PER_SEAT - 1) * T.gap + T.fly;
    this.root.visible = true;
    this.pose();
  }

  /** Jump to the end; the match starts at once. */
  finish(): void {
    if (!this.active) return;
    if (this.t < T.deal) this.sound('deal'); // the hand is still dealt
    this.close(true);
  }

  /** Drop it without starting anything (another match, the title, test states). */
  cancel(): void {
    if (this.active) this.close(false);
  }

  private close(tell: boolean): void {
    this.t = -1;
    this.root.visible = false;
    const done = this.onDone;
    this.onDone = null;
    if (tell) done?.();
  }

  update(dt: number): void {
    if (!this.active) return;
    this.t += dt;
    // a few card ticks for the riffle, then the deal
    const beats: [number, CueName][] = [[0, 'card'], [T.from, 'card'], [T.from + 0.14, 'card'], [T.from + 0.28, 'card'], [T.from + 0.42, 'card'], [T.square - 0.04, 'place'], [T.deal, 'deal']];
    while (this.sounded < beats.length && this.t >= beats[this.sounded][0]) this.sound(beats[this.sounded++][1]);
    if (this.t >= this.end) this.close(true);
    else this.pose();
  }

  private pose(): void {
    const t = this.t;
    const up = smooth(t / T.split) * (1 - smooth((t - T.square) / (T.home - T.square)));
    const size = 1 + (SHOW.scale - 1) * up;
    const thick = 0.016 + 0.014 * up;
    for (const pack of this.packs) {
      for (let i = 0; i < CARDS; i++) {
        const side = i % 2 ? 1 : -1;
        // 0 while held in its packet, 1 once it lies on the shared pile
        const fell = smooth((t - T.from - (i / CARDS) * (T.to - T.from)) / 0.15);
        const apart = smooth((t - 0.1) / (T.split - 0.1)) * (1 - fell);
        const square = 1 - smooth((t - T.to) / (T.square - T.to));
        this.p.set(side * (0.6 * apart + 0.1 * fell * square), i * thick + 0.16 * apart + 0.2 * Math.sin(Math.PI * fell) * up, 0);
        this.e.set(0, 0, side * -0.42 * apart);
        this.p.multiplyScalar(size);
        // tilt the whole pile toward the viewer while it is up
        this.p.applyAxisAngle(X, SHOW.tilt * up);
        this.q.setFromEuler(this.e).premultiply(this.v.setFromAxisAngle(X, SHOW.tilt * up));
        this.p.x += pack.home.x + (pack.sign * SHOW.x - pack.home.x) * up;
        this.p.y += 0.02 + SHOW.y * up;
        this.p.z += pack.home.z + (SHOW.z - pack.home.z) * up;
        let scale = size;
        const order = CARDS - 1 - i;
        if (order < this.seats.length * PER_SEAT) {
          const k = clamp01((t - T.deal - order * T.gap) / T.fly);
          if (k > 0) {
            const go = 1 - (1 - k) ** 2;
            const seat = this.seats[order % this.seats.length];
            this.p.lerp(seat, go).y += Math.sin(Math.PI * k) * 0.9;
            this.q.multiply(this.v.setFromAxisAngle(Y, pack.sign * go * 3.4));
            scale *= 1 - smooth((k - 0.82) / 0.18);
          }
        }
        this.m.compose(this.p, this.q, this.s.setScalar(scale));
        pack.mesh.setMatrixAt(i, this.m);
      }
      pack.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private readonly v = new THREE.Quaternion();

  dispose(): void {
    for (const p of this.packs) p.mesh.dispose();
  }
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
