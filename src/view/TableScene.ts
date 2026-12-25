import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CARD_BY_ID } from '../rules/cards';
import { DISTRICT_IDS, DISTRICT_INFO, spotlightHolder, unitCards } from '../rules/engine';
import type { Action, CardKind, Deck, DistrictId, GameEvent, GameState } from '../rules/types';
import {
  arenaSheet, decal, deckEdge, districtPlate, enamel, gold, hocFloor, idleTag, matGlow, matSheet, roundedSlab, splitSlab, tableFrame, traySheet,
} from './TableSet';
import type { CueName } from '../audio/cues';
import { cardBack, cardFace, BOARD, heroBoard, rankSpot, PALETTE, TITLE_FONT } from './cardArt';
import { heroKey, type HeroPick } from './heroes';
import { CombatVfx } from '../vfx/CombatVfx';
import { Opening } from './Opening';

// The 3D table for Legacy Break. Reads GameState snapshots (sync) and plays
// short animations for engine events. It never changes game state.

const CARD_SIZE = { w: 1.0, d: 1.4, h: 0.014 };
const DECK_POS: Record<Deck, THREE.Vector3> = {
  alarm: new THREE.Vector3(-4.6, 0, 1.0),
  arsenal: new THREE.Vector3(4.6, 0, 1.0),
};
const DISCARD_POS: Record<Deck, THREE.Vector3> = {
  alarm: new THREE.Vector3(-6.1, 0, 1.0),
  arsenal: new THREE.Vector3(6.1, 0, 1.0),
};
/** Authored diorama models (public/ paths). Districts without one keep procedural props. */
const DISTRICT_MODELS: Partial<Record<DistrictId, string>> = {
  harbor: 'models/districts/harbor.glb',
  downtown: 'models/districts/downtown.glb',
  ruins: 'models/districts/ruins.glb',
};
/** Boss miniature shown on the combat pad during the Final Showdown. */
const BOSS_MODEL = 'models/boss/rift.glb';
const BOSS_HEIGHT = 3.8;
/** Light on the boss, and the strength of his portal glow: low enough that the bright map keeps its colour. */
const BOSS_KEY = 5;
const BOSS_RIM = 0.35;
type BossPhase = 'hidden' | 'enter' | 'idle' | 'triumph' | 'defeat' | 'exit';
/** Sorotan Media news drone: hovers over the leader and lights their seat. */
const DRONE_MODEL = 'models/tokens/drone.glb';
const DRONE_WIDTH = 2.1;
const DRONE_ALT = 3.0;
/** Illustrated Noblemure City map for the table top; the canvas map is the fallback. */
const TABLE_MAP = 'textures/noblemure-map.webp';
/** Footprint a diorama is scaled into, on top of the 5 × 2.9 district base. */
const DIORAMA_FIT = { w: 4.7, d: 2.7, z: -0.1 };
/** Shared parts of the district chaos tokens. */
const CHAOS_X = [1.53, 1.91, 2.29];
const CHAOS_GEO = new THREE.CylinderGeometry(0.14, 0.14, 0.1, 20);
const COMBAT_POS = new THREE.Vector3(0, 0, 1.0);
/** Seconds the action die tumbles before it shows its value. */
const DIE_ROLL = 0.9;
/** Seconds a card takes to fly in and smack down on the combat pad. */
const SLAM = 0.8;
/** Seconds between a heavy blow and the short freeze that gives it weight. */
const HIT_LEAD = 0.06;
/** Ending a fight: the winner lunges, connects at BLOW, and is home again at LUNGE. */
const BLOW = 0.3;
const LUNGE = 0.78;
/** Seconds between the blow that cuts the villain's card and the lettered burst over it. */
const CUT_HOLD = 0.36;
/** The cut runs up to the right across the face; the normal points at the lower piece. */
const CUT_ANGLE = 0.62;
const CUT_NORMAL: [number, number] = [Math.sin(CUT_ANGLE), Math.cos(CUT_ANGLE)];
/** Cards worth a look when played: they face the camera for a beat, then land in this colour. */
const SHOWN: Partial<Record<CardKind, string>> = { ally: '#1aa8ff', unit: '#2fd07c', teamup: '#ff4fa3', power: '#ffd23a', item: '#ff8a1e' };
/** Smaller gear is simply put down. */
const SHOWN_ITEM_BONUS = 3;
/** Seconds from hand to mat for a shown card: rivals play faster, so turns keep their pace. */
const SHOW_OWN = 0.85;
const SHOW_RIVAL = 0.6;
const DISTRICT_POS: Record<DistrictId, THREE.Vector3> = {
  harbor: new THREE.Vector3(-6.4, 0, -3.0),
  downtown: new THREE.Vector3(0, 0, -3.0),
  ruins: new THREE.Vector3(6.4, 0, -3.0),
};

interface Seat {
  origin: THREE.Vector3;
  yaw: number;
}
const TABLE_SEATS: Seat[] = [
  { origin: new THREE.Vector3(0, 0, 4.5), yaw: 0 },
  { origin: new THREE.Vector3(-10.4, 0, 0.6), yaw: -Math.PI / 2 },
  { origin: new THREE.Vector3(0, 0, -6.5), yaw: Math.PI },
  { origin: new THREE.Vector3(10.4, 0, 0.6), yaw: Math.PI / 2 },
];
/** Upright screens are too narrow for side seats: those two rivals move to a row behind the far one. */
const PORTRAIT_SEATS: Seat[] = [
  TABLE_SEATS[0],
  { origin: new THREE.Vector3(-4.2, 0, -8.25), yaw: Math.PI },
  { origin: new THREE.Vector3(0, 0, -6.0), yaw: Math.PI },
  { origin: new THREE.Vector3(4.2, 0, -8.25), yaw: Math.PI },
];
/** Table area that must stay in view: cards of all four seats. */
export const VIEW_BOUNDS = {
  table: { x: 11.45, back: -7.75, front: 5.75 },
  portrait: { x: 8.3, back: -9.4, front: 5.75 },
};
/** Tableau card size. Rivals sit farther from the camera, so their cards are larger; each faces its owner. */
const TABLEAU = { table: { own: 1.42, rival: 1.45 }, portrait: { own: 1.3, rival: 1.38 } };
/** The "Not in use" tag beside a player's carried items. */
const TAG = { w: 1.62, d: 0.42 };
/** Mat per seat: width along the seat, depth toward the middle. */
const MATS = [{ w: 8.6, d: 2.24 }, { w: 9.2, d: 2.3 }, { w: 10.4, d: 2.3 }, { w: 9.2, d: 2.3 }];
/** Mat width of the two rivals that share the back row on upright screens. */
const BACK_ROW = 8.1;
/** Player board per seat, as an offset from the seat. Boards lie upright for the viewer, so every Rank can be read. */
const BOARDS = [{ x: -6.1, z: -0.12, w: 3.3 }, { x: 2.33, z: 0.4, w: 2.2 }, { x: -6.62, z: 0.28, w: 2.65 }, { x: -2.33, z: 0.4, w: 2.2 }];

interface Tween {
  obj: THREE.Object3D;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  toQuat: THREE.Quaternion;
  fromScale: number;
  toScale: number;
  t: number;
  dur: number;
  arc: number;
  /** Seconds to wait first; a struck card shivers while it waits. */
  delay: number;
  /** Rise, hang for a beat, then smack down. */
  slam: boolean;
  /** Stop here on the way, facing the camera, before landing. */
  show?: Target;
  onDone?: () => void;
}

/** A card or board that throws itself at the other side and springs back. */
interface Lunge {
  obj: THREE.Object3D;
  home: THREE.Vector3;
  /** Kept for cards; a board's own turn is rebuilt every frame. */
  quat: THREE.Quaternion | null;
  reach: THREE.Vector3;
  tilt: number;
  t: number;
}

/** One half of a villain card after the cut. */
interface Half {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: number;
  /** Way out for this piece, in the plane of the card. */
  out: THREE.Vector3;
  side: number;
  t: number;
}

interface Pulse {
  mesh: THREE.Mesh;
  t: number;
  dur: number;
  grow: number;
}

interface Target {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: number;
}

const tmpEuler = new THREE.Euler();
function quat(x: number, y: number, z: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(tmpEuler.set(x, y, z, 'YXZ'));
}
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
/** Turns a card's face to the viewer when multiplied onto the camera's rotation. */
const FACING = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

function canvasTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Make a Tripo GLB render correctly in this scene: drop all-zero TANGENT data (it turns a
 * normal-mapped model black) and force painted, non-metal materials (Tripo omits
 * metallicFactor, so glTF's default of full metal applies and renders black without an env map).
 */
function prepareGenerated(root: THREE.Object3D, each?: (m: THREE.Mesh) => void): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = true;
    const tan = mesh.geometry.getAttribute('tangent');
    if (tan) {
      let zero = 0;
      const n = Math.min(tan.count, 256);
      for (let i = 0; i < n; i++) if (Math.abs(tan.getX(i)) + Math.abs(tan.getY(i)) + Math.abs(tan.getZ(i)) < 1e-4) zero++;
      if (zero > n * 0.5) mesh.geometry.deleteAttribute('tangent');
    }
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const std = m as THREE.MeshStandardMaterial;
      if (!std.isMeshStandardMaterial) continue;
      std.metalnessMap = null;
      std.metalness = 0;
      std.roughness = Math.max(std.roughness, 0.6);
      std.needsUpdate = true;
    }
    each?.(mesh);
  });
}

export class TableScene {
  readonly root = new THREE.Group();
  private readonly cardGeo = roundedSlab(CARD_SIZE.w, CARD_SIZE.h, CARD_SIZE.d, 0.06);
  private readonly halfGeo = splitSlab(CARD_SIZE.w, CARD_SIZE.h, CARD_SIZE.d, 0.06, CUT_NORMAL);
  private readonly edgeMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
  private readonly faceMats = new Map<string, THREE.MeshStandardMaterial>();
  private readonly backMats = new Map<Deck, THREE.MeshStandardMaterial>();
  private readonly cards = new Map<number, THREE.Mesh>();
  private readonly tweens: Tween[] = [];
  private readonly pulses: Pulse[] = [];
  private readonly lunges: Lunge[] = [];
  private readonly halves: Half[] = [];
  private readonly turn = new THREE.Quaternion();
  private camera: THREE.Camera | null = null;
  private readonly opening: Opening;
  /** The camera leaning in on the fight: strongest of the pushes running now, 0 to 1 of the way. */
  private pushes: { t: number; hold: number; by: number }[] = [];
  lean = 0;
  private readonly deckStacks: Record<Deck, THREE.Mesh>;
  private readonly discardTops: Record<Deck, THREE.Mesh>;
  private readonly districtBases = new Map<DistrictId, THREE.Mesh>();
  /** Procedural stand-in props per district, replaced when a GLB model loads. */
  private readonly districtDecor = new Map<DistrictId, THREE.Group>();
  /** Resolves when every authored district model has loaded (or failed back to procedural). */
  readonly ready: Promise<void>;
  modelsLoaded: string[] = [];
  private tableMat!: THREE.MeshStandardMaterial;
  private readonly drone = {
    root: new THREE.Group(),
    body: new THREE.Group(),
    lens: new THREE.Mesh(
      new THREE.ConeGeometry(0.9, 3.2, 32, 1, true),
      new THREE.MeshBasicMaterial({ color: '#fff0a8', transparent: true, opacity: 0.13, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    ),
    loaded: false,
    holder: null as number | null,
    from: new THREE.Vector3(),
    to: new THREE.Vector3(),
    look: new THREE.Vector3(),
    t: 1,
    leaving: false,
  };
  private readonly boss = {
    root: new THREE.Group(),
    figure: new THREE.Group(),
    portal: new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.9, 64, 1),
      new THREE.MeshBasicMaterial({ color: '#a855ff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    ),
    light: new THREE.PointLight('#d9b8ff', 0, 12, 1.2),
    rim: new THREE.PointLight('#a855ff', 0, 7, 1.6),
    loaded: false,
    phase: 'hidden' as BossPhase,
    t: 0,
  };
  private readonly chaosPips = new Map<DistrictId, THREE.Mesh[]>();
  private readonly seatGlow: THREE.Mesh[] = [];
  /** Player board per seat with the marker on its Rank; turns over for the secret identity. */
  private readonly boards: { mesh: THREE.Mesh; marker: THREE.Mesh; key: string; flip: number; to: number; rank: number; x: number; z: number }[] = [];
  private readonly idleTags: THREE.Mesh[] = [];
  private heroPicks: HeroPick[] = [];
  private readonly sirens: THREE.PointLight[] = [];
  private readonly spot: THREE.SpotLight;
  private readonly combatRing: THREE.Mesh;
  private readonly die: THREE.Mesh;
  private dieAnim: { t: number; dur: number; from: THREE.Quaternion; to: THREE.Quaternion; spin: THREE.Vector3 } | null = null;
  private seatOf: number[] = [0, 1, 2, 3];
  private districtChoice = false;
  private hoverDistrict: DistrictId | null = null;
  private time = 0;
  private shake = 0;
  private lastPositions = new Map<number, THREE.Vector3>();
  private calm = false;
  /** Sounds waiting for their moment, on the same clock as the effects. */
  private sounds: { t: number; name: CueName }[] = [];
  onSound: (name: CueName) => void = () => undefined;
  private seats = TABLE_SEATS;
  readonly vfx = new CombatVfx(TITLE_FONT, (amount) => {
    this.shake = Math.max(this.shake, amount);
    if (amount >= 0.3 && !this.calm) this.hit = { wait: HIT_LEAD, hold: 0.03 + amount * 0.1 };
  });
  private hit = { wait: 0, hold: 0 };
  /** Cards of the fight in progress, to tell a beaten villain from one that was escaped. */
  private fight = { uids: new Set<number>(), villains: [] as number[], team: [] as number[], boss: false, stage: '' };

  get reducedMotion(): boolean {
    return this.calm;
  }
  set reducedMotion(on: boolean) {
    this.calm = on;
    this.vfx.reducedMotion = on;
  }

  constructor(private readonly scene: THREE.Scene) {
    scene.add(this.root);
    this.buildLights();
    this.buildTable();
    this.buildDistricts();
    this.buildBoss();
    this.ready = Promise.all([this.loadDistrictModels(), this.loadTableMap(), this.loadBoss(), this.loadDrone()]).then(() => undefined);
    this.deckStacks = { alarm: this.makeStack('alarm'), arsenal: this.makeStack('arsenal') };
    this.discardTops = { alarm: this.makeDiscardTop(), arsenal: this.makeDiscardTop() };
    this.combatRing = this.makeCombatRing();
    this.die = this.makeDie();
    this.spot = new THREE.SpotLight('#fff0a8', 0, 14, 0.38, 0.5, 1.2);
    this.spot.position.set(0, 9, 0);
    this.root.add(this.spot, this.spot.target);
    this.buildDrone();
    for (let i = 0; i < 4; i++) this.buildSeat(i);
    this.root.add(this.vfx.root);
    this.opening = new Opening(this.cardGeo, this.edgeMat, (d) => this.backMat(d), DECK_POS, (name) => this.onSound(name));
    this.root.add(this.opening.root);
  }

  /** Riffle both decks and deal to every seat; false when motion is off and there is nothing to wait for. */
  playOpening(players: number, onDone: () => void): boolean {
    if (this.reducedMotion) return false;
    const seats = this.seatOf.slice(0, players).map((i) => this.seats[i].origin.clone().setY(0.5));
    seats[0].z += 2.6; // toward the player's hand at the edge of the screen
    this.opening.play(seats, onDone);
    return true;
  }

  get isOpening(): boolean {
    return this.opening.active;
  }

  skipOpening(): void {
    this.opening.finish();
  }

  cancelOpening(): void {
    this.opening.cancel();
  }

  private push(by: number, delay: number, hold: number): void {
    if (!this.reducedMotion) this.pushes.push({ t: -Math.max(0, delay), hold, by });
  }

  private updatePushes(dt: number): void {
    this.lean = 0;
    for (const p of this.pushes) {
      p.t += dt;
      const inn = clamp01(p.t / 0.28);
      const out = clamp01((p.t - 0.28 - p.hold) / 0.6);
      this.lean = Math.max(this.lean, p.by * inn * inn * (3 - 2 * inn) * (1 - out * out * (3 - 2 * out)));
    }
    this.pushes = this.pushes.filter((p) => p.t < 0.88 + p.hold);
  }

  // ------------------------------------------------------------ build

  private buildLights(): void {
    this.scene.background = new THREE.Color('#1a5fd0');
    this.scene.fog = new THREE.Fog('#3a6fb8', 26, 48);
    this.root.add(hocFloor());
    this.root.add(new THREE.HemisphereLight('#e6f3ff', '#ffe2b8', 1.15));
    const key = new THREE.DirectionalLight('#fff1d2', 2.3);
    key.position.set(-6, 14, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const cam = key.shadow.camera;
    cam.left = -14;
    cam.right = 14;
    cam.top = 12;
    cam.bottom = -12;
    key.shadow.bias = -0.0005;
    key.shadow.radius = 3;
    key.shadow.intensity = 0.8;
    this.root.add(key);
    const red = new THREE.PointLight('#ff3048', 4, 10, 1.6);
    red.position.set(-7, 3, -5);
    const blue = new THREE.PointLight('#2f7dff', 4, 10, 1.6);
    blue.position.set(7, 3, -5);
    this.sirens.push(red, blue);
    this.root.add(red, blue);
  }

  private buildTable(): void {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 700;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(512, 360, 60, 512, 360, 640);
    g.addColorStop(0, '#8fc4f2');
    g.addColorStop(1, '#5a9ee0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
    // city blocks + halftone, comic-map style
    let bs = 5;
    const br = () => ((bs = (bs * 16807) % 2147483647) / 2147483647);
    const blockCols = ['#b9dcff', '#cfe6ff', '#9fe0b8', '#ffe39a', '#ffc9b8'];
    for (let x = 0; x < c.width; x += 48) {
      for (let y = 0; y < c.height; y += 52) {
        ctx.fillStyle = blockCols[Math.floor(br() * blockCols.length)];
        ctx.fillRect(x + 6, y + 6, 36, 40);
      }
    }
    ctx.fillStyle = 'rgba(30,90,200,0.07)';
    for (let y = 0; y < c.height; y += 9) for (let x = (y / 9) % 2 ? 4 : 0; x < c.width; x += 9) {
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // street-map lines of Noblemure City
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2;
    for (let x = 0; x < c.width; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 60, c.height);
      ctx.stroke();
    }
    for (let y = 0; y < c.height; y += 52) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(c.width, y - 30);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,184,0,0.55)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(0, 420);
    ctx.bezierCurveTo(300, 380, 700, 470, 1024, 400);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = `400 72px ${TITLE_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('NOBLEMURE CITY', 512, 640);
    const tex = canvasTexture(c);
    const tableMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0 });
    // print grade: full colour with softened line work and contrast, so the cards stay the sharpest thing on the table
    tableMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 ink = diffuseColor.rgb;
          vec3 soft = texture2D(map, vMapUv, 2.2).rgb; // a softer mip drops the fine line work
          ink = mix(ink, soft, 0.75);
          float l = dot(ink, vec3(0.2126, 0.7152, 0.0722));
          ink = mix(vec3(l), ink, 1.4);
          ink = mix(ink, vec3(0.20, 0.42, 0.72), 0.2);
          ink *= 0.42; // well below the cards, so they are the brightest thing on the table
          vec2 q = (vMapUv - 0.5) * vec2(1.0, 0.92);
          diffuseColor.rgb = max(ink, 0.0) * mix(1.0, 0.6, smoothstep(0.26, 0.72, length(q)));
        }`,
      );
    };
    this.tableMat = tableMat;
    const table = new THREE.Mesh(new THREE.PlaneGeometry(26, 17.75), tableMat);
    table.rotation.x = -Math.PI / 2;
    table.position.set(0, 0, -0.6);
    table.receiveShadow = true;
    this.root.add(table);

    this.root.add(tableFrame(-0.6));
  }

  private windowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#5fa8e8';
    ctx.fillRect(0, 0, 64, 128);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 4; y < 128; y += 10) {
      for (let x = 4; x < 64; x += 12) {
        if (rnd() < 0.45) continue;
        ctx.fillStyle = rnd() < 0.7 ? '#dff4ff' : '#ffe07a';
        ctx.fillRect(x, y, 7, 5);
      }
    }
    const t = canvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  private buildDistricts(): void {
    const win = this.windowTexture();
    const towerMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveMap: win, emissiveIntensity: 0.12, map: win, roughness: 0.25, metalness: 0.1 });
    const concrete = new THREE.MeshStandardMaterial({ color: '#c9ced8', roughness: 0.85 });
    const rust = new THREE.MeshStandardMaterial({ color: '#e0562e', roughness: 0.6, metalness: 0.2 });
    const water = new THREE.MeshStandardMaterial({ color: '#2fb4ff', emissive: '#1a8fe0', emissiveIntensity: 0.15, roughness: 0.15, metalness: 0.1 });
    const crates = ['#c9452f', '#2f7dc9', '#d8b23a', '#3aa37a'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }));
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    for (const id of DISTRICT_IDS) {
      const g = new THREE.Group();
      g.position.copy(DISTRICT_POS[id]);
      const base = new THREE.Mesh(
        roundedSlab(5.0, 0.24, 2.9, 0.22),
        Object.assign(enamel.clone(), { emissive: new THREE.Color('#4da3ff'), emissiveIntensity: 0 }),
      );
      base.position.y = 0.12;
      base.castShadow = base.receiveShadow = true;
      base.userData.district = id;
      g.add(base);
      const trim = new THREE.Mesh(roundedSlab(5.16, 0.1, 3.06, 0.28), gold);
      trim.position.y = -0.04;
      trim.receiveShadow = true;
      base.add(trim);
      this.districtBases.set(id, base);

      const decor = new THREE.Group();
      g.add(decor);
      this.districtDecor.set(id, decor);
      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.rotation.y = ry;
        m.castShadow = m.receiveShadow = true;
        decor.add(m);
        return m;
      };

      if (id === 'downtown') {
        for (let i = 0; i < 11; i++) {
          const h = 0.5 + rnd() * 1.9;
          const w = 0.38 + rnd() * 0.3;
          const geo = new THREE.BoxGeometry(w, h, w);
          const m = add(geo, towerMat, -2.0 + (i % 6) * 0.78 + rnd() * 0.15, 0.24 + h / 2, i < 6 ? -0.55 : 0.35);
          m.userData.district = id;
        }
      } else if (id === 'harbor') {
        add(new THREE.BoxGeometry(4.8, 0.06, 1.3), water, 0, 0.27, 0.72);
        add(new THREE.BoxGeometry(1.8, 0.12, 0.5), concrete, -1.2, 0.32, 0.4);
        for (let i = 0; i < 8; i++) {
          add(new THREE.BoxGeometry(0.42, 0.22, 0.2), crates[i % 4], -2.0 + (i % 4) * 0.48, 0.36 + Math.floor(i / 4) * 0.22, -0.7);
        }
        for (const x of [0.9, 1.9]) {
          add(new THREE.BoxGeometry(0.1, 1.6, 0.1), rust, x, 1.04, -0.2);
          add(new THREE.BoxGeometry(1.1, 0.08, 0.08), rust, x + 0.3, 1.8, -0.2);
        }
        add(new THREE.BoxGeometry(0.8, 0.5, 0.6), towerMat, -0.2, 0.49, -0.6);
      } else {
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(1.15, 20, 10, 0, Math.PI * 1.35, 0, Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: '#b9a98f', roughness: 0.85, side: THREE.DoubleSide }),
        );
        dome.position.set(-0.4, 0.24, -0.1);
        dome.rotation.y = 0.6;
        dome.castShadow = true;
        decor.add(dome);
        for (let i = 0; i < 6; i++) {
          const h = 0.3 + rnd() * 0.9;
          add(new THREE.CylinderGeometry(0.09, 0.11, h, 8), concrete, 1.0 + (i % 3) * 0.45, 0.24 + h / 2, -0.6 + Math.floor(i / 3) * 0.7);
        }
        const slab = add(new THREE.BoxGeometry(1.0, 0.08, 0.6), concrete, 1.4, 0.4, 0.75, 0.3);
        slab.rotation.z = 0.35;
        // the league emblem, still glowing
        const emblem = new THREE.Mesh(
          new THREE.TorusGeometry(0.34, 0.05, 8, 24),
          new THREE.MeshStandardMaterial({ color: PALETTE.gold, emissive: '#ffb000', emissiveIntensity: 1.2 }),
        );
        emblem.position.set(-0.4, 1.55, -0.1);
        emblem.rotation.x = Math.PI / 2;
        decor.add(emblem);
      }

      const info = DISTRICT_INFO[id];
      const accent = id === 'ruins' ? '#ff4d5e' : id === 'harbor' ? '#4db2ff' : '#ffc21a';
      const plate = decal(districtPlate(info.name, info.text, accent, 5.3, 0.92, CHAOS_X), 5.3, 0.92);
      plate.position.set(0, 0.2, 1.9);
      plate.userData.district = id;
      g.add(plate);

      const pips: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const pip = new THREE.Mesh(
          CHAOS_GEO,
          new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ff2040', emissiveIntensity: 0, roughness: 0.45 }),
        );
        pip.position.set(CHAOS_X[i], 0.25, 1.9);
        pip.castShadow = true;
        g.add(pip);
        pips.push(pip);
      }
      this.chaosPips.set(id, pips);
      this.root.add(g);
    }
  }

  private buildSeat(i: number): void {
    const seat = this.seats[i];
    const g = new THREE.Group();
    g.position.copy(seat.origin);
    g.rotation.y = seat.yaw;
    const mat = MATS[i];
    const pad = decal(matSheet(mat.w, mat.d), mat.w, mat.d);
    pad.material.emissive.set('#ffb300');
    pad.material.emissiveMap = canvasTexture(matGlow(mat.w, mat.d));
    pad.material.emissiveIntensity = 0;
    pad.position.set(0, 0.012, 0.1);
    g.add(pad);
    this.seatGlow.push(pad);
    const { w } = BOARDS[i];
    const board = new THREE.Mesh(roundedSlab(w, 0.05, (w * BOARD.h) / BOARD.w, w * 0.04), this.edgeMat);
    const marker = new THREE.Mesh(
      new THREE.CylinderGeometry(w * 0.06, w * 0.068, 0.09, 32),
      new THREE.MeshStandardMaterial({ color: '#ff3a22', emissive: '#ff2a10', emissiveIntensity: 0.25, transparent: true, opacity: 0.5, roughness: 0.12 }),
    );
    const rim = new THREE.Mesh(new THREE.TorusGeometry(w * 0.064, w * 0.011, 10, 36), gold);
    rim.rotation.x = Math.PI / 2;
    marker.add(rim); // a gold rim, so the marker also stands out on a red board
    for (const m of [board, marker]) {
      m.castShadow = m === board;
      m.receiveShadow = m === board;
      m.visible = false;
      this.root.add(m); // not in the seat's group: boards face the viewer
    }
    this.boards.push({ mesh: board, marker, key: '', flip: 0, to: 0, rank: 0, x: 0, z: 0 });
    const tag = decal(idleTag(TAG.w, TAG.d), TAG.w, TAG.d);
    tag.visible = false;
    tag.renderOrder = 1; // both are see-through sheets: always paint the tag over the mat
    this.root.add(tag); // not in the seat's group: it faces the viewer, not the owner
    this.idleTags.push(tag);
    g.visible = false;
    g.userData.seat = i;
    this.root.add(g);
  }

  /** Player index sitting at a seat, or -1. */
  playerAt(seat: number): number {
    return this.seatOf.indexOf(seat);
  }

  private seatGroup(i: number): THREE.Object3D {
    return this.root.children.find((c) => c.userData.seat === i)!;
  }

  private makeStack(deck: Deck): THREE.Mesh {
    const tray = decal(traySheet(deck === 'alarm' ? '#ff4d5e' : '#4db2ff', 3.2, 1.8), 3.2, 1.8);
    tray.position.set((DECK_POS[deck].x + DISCARD_POS[deck].x) / 2, 0.014, DECK_POS[deck].z);
    this.root.add(tray);
    const side = deckEdge();
    const m = new THREE.Mesh(roundedSlab(CARD_SIZE.w, 1, CARD_SIZE.d, 0.06), [side, side, this.backMat(deck), side, side, side]);
    m.position.copy(DECK_POS[deck]);
    m.castShadow = m.receiveShadow = true;
    this.root.add(m);
    return m;
  }

  private makeDiscardTop(): THREE.Mesh {
    const m = new THREE.Mesh(this.cardGeo, this.edgeMat);
    m.castShadow = true;
    m.visible = false;
    this.root.add(m);
    return m;
  }

  private makeCombatRing(): THREE.Mesh {
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(5.4, 5.4),
      new THREE.MeshBasicMaterial({ map: canvasTexture(arenaSheet()), color: '#ff3048', transparent: true, opacity: 0.45, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(COMBAT_POS).setY(0.017);
    this.root.add(ring);
    return ring;
  }

  private makeDie(): THREE.Mesh {
    const values = [3, 4, 1, 6, 2, 5]; // px nx py ny pz nz (opposites sum to 7)
    const mats = values.map((v) => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#ffd23a';
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = '#1d5fd8';
      ctx.lineWidth = 8;
      ctx.strokeRect(6, 6, 116, 116);
      ctx.fillStyle = '#0b1f36';
      if (v === 1) {
        ctx.fillStyle = '#ff4d5e';
        ctx.font = `400 64px ${TITLE_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('KO', 64, 68);
      } else {
        const spots: Record<number, [number, number][]> = {
          2: [[36, 36], [92, 92]],
          3: [[32, 32], [64, 64], [96, 96]],
          4: [[36, 36], [92, 36], [36, 92], [92, 92]],
          5: [[34, 34], [94, 34], [64, 64], [34, 94], [94, 94]],
          6: [[36, 30], [92, 30], [36, 64], [92, 64], [36, 98], [92, 98]],
        };
        for (const [x, y] of spots[v]) {
          ctx.beginPath();
          ctx.arc(x, y, 11, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      return new THREE.MeshStandardMaterial({ map: canvasTexture(c), roughness: 0.4 });
    });
    const die = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.62), mats);
    die.position.set(COMBAT_POS.x + 2.0, 0.31, COMBAT_POS.z + 2.2);
    die.castShadow = true;
    die.visible = false;
    die.userData.values = values;
    this.root.add(die);
    return die;
  }

  private faceMat(defId: string): THREE.MeshStandardMaterial {
    let m = this.faceMats.get(defId);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ map: canvasTexture(cardFace(defId)), color: '#cfcfcf', roughness: 0.7, envMapIntensity: 0.35 });
      this.faceMats.set(defId, m);
    }
    return m;
  }

  /** A card's picture arrived after the card was painted. */
  repaintFace(defId: string): void {
    const map = this.faceMats.get(defId)?.map;
    if (!map) return;
    map.image = cardFace(defId);
    map.needsUpdate = true;
  }

  private backMat(deck: Deck): THREE.MeshStandardMaterial {
    let m = this.backMats.get(deck);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ map: canvasTexture(cardBack(deck)), roughness: 0.36 });
      this.backMats.set(deck, m);
    }
    return m;
  }

  private makeCard(defId: string): THREE.Mesh {
    const d = CARD_BY_ID[defId];
    const mats = [this.edgeMat, this.edgeMat, this.faceMat(defId), this.backMat(d.deck), this.edgeMat, this.edgeMat];
    const m = new THREE.Mesh(this.cardGeo, mats);
    m.castShadow = true;
    m.userData.defId = defId;
    this.root.add(m);
    return m;
  }

  // ------------------------------------------------------------ sync

  private seatPoint(seatIdx: number, x: number, z: number, y = 0.02): { pos: THREE.Vector3; quat: THREE.Quaternion } {
    const seat = this.seats[seatIdx];
    const v = new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), seat.yaw).add(seat.origin);
    return { pos: v, quat: quat(0, seat.yaw, 0) };
  }

  /**
   * A player's cards on their mat: what counts lies in a row, left to right as the owner sees it;
   * items that are only carried wait in one fanned pile at the end, under a "Not in use" tag.
   */
  private tableau(seat: number, used: number[], idle: number[], targets: Map<number, Target>): void {
    const portrait = this.seats === PORTRAIT_SEATS;
    const { yaw } = this.seats[seat];
    const size = TABLEAU[portrait ? 'portrait' : 'table'][seat === 0 ? 'own' : 'rival'];
    const len = (this.isBackRow(seat) ? BACK_ROW : MATS[seat].w) - 0.32;
    const depth = MATS[seat].d * (portrait ? 0.89 : 1);
    const side = Math.abs(Math.sin(yaw)) > 0.5;

    const small = size * 0.76;
    const fan = Math.min(0.34, 1.2 / Math.max(1, idle.length - 1));
    const pile = CARD_SIZE.w * small + fan * (idle.length - 1);
    // the tag reads upright for the viewer: under the pile, or past its end on the side mats
    const room = idle.length ? (side ? pile + TAG.d + 0.1 : Math.max(pile, TAG.w)) : 0;
    const near = Math.cos(yaw) < -0.5 ? -1 : 1;
    const start = len / 2 - room;
    const pileX = side ? start : start + (room - pile) / 2;
    const pileZ = side ? 0.1 : 0.1 - near * (depth / 2 - 0.06 - (CARD_SIZE.d * small) / 2);
    idle.forEach((uid, k) => {
      const at = this.seatPoint(seat, pileX + (CARD_SIZE.w * small) / 2 + k * fan, pileZ, 0.03 + k * 0.014);
      targets.set(uid, { ...at, scale: small });
    });
    const tag = this.idleTags[seat];
    tag.visible = idle.length > 0;
    tag.position.copy(
      side ? this.seatPoint(seat, len / 2 - TAG.d / 2, 0.1, 0.03).pos : this.seatPoint(seat, start + room / 2, 0.1 + near * (depth / 2 - 0.05 - TAG.d / 2), 0.03).pos,
    );

    const card = CARD_SIZE.w * size;
    const free = len - (idle.length ? room + 0.16 : 0) - card;
    const step = Math.min(card + 0.08, free / Math.max(1, used.length - 1));
    used.forEach((uid, k) => {
      targets.set(uid, { ...this.seatPoint(seat, -len / 2 + card / 2 + k * step, 0.1, 0.03 + k * 0.004), scale: size });
    });
  }

  /** Bring the table in line with a state snapshot; new or moved cards tween. */
  sync(s: GameState, last: Action | null, events: GameEvent[] = []): void {
    const n = s.players.length;
    this.seatOf = n === 3 ? [0, 1, 3] : [0, 1, 2, 3];
    for (let i = 0; i < 4; i++) this.seatGroup(i).visible = this.seatOf.includes(i);

    const targets = new Map<number, Target>();
    // combat cards stand up facing the camera
    if (s.combat) {
      const vs = s.combat.villains;
      const figure = s.combat.isShowdown && this.boss.loaded;
      vs.forEach((v, i) => {
        if (figure && v.uid === s.bossUid) {
          // the miniature takes the stage; its card lies flat in front as the reference
          targets.set(v.uid, { pos: new THREE.Vector3(COMBAT_POS.x + 2.7, 0.06, COMBAT_POS.z + 0.9), quat: quat(0, -0.2, 0), scale: 0.95 });
          return;
        }
        const scale = v.uid === s.bossUid ? 2.7 : vs.length > 1 ? 1.9 : 2.3;
        const x = COMBAT_POS.x + (i - (vs.length - 1) / 2) * 2.3;
        targets.set(v.uid, { pos: new THREE.Vector3(x, 0.62 * scale, COMBAT_POS.z - 0.4), quat: quat(1.05, 0, 0), scale });
        v.enhancers.forEach((e, k) => {
          targets.set(e, { pos: new THREE.Vector3(x + 1.0 + k * 0.3, 0.04 + k * 0.02, COMBAT_POS.z + 1.2), quat: quat(0, 0.25, 0), scale: 0.9 });
        });
      });
      s.combat.oneshots.forEach((o, k) => {
        const side = o.side === 'heroes' ? 1 : -1;
        targets.set(o.uid, { pos: new THREE.Vector3(side * (2.6 + k * 0.35), 0.04 + k * 0.02, COMBAT_POS.z + 1.5), quat: quat(0, side * -0.3, 0), scale: 0.9 });
      });
    }
    // each player's tableau: ally, unit, powers, items
    const carried = new Set<number>();
    for (const tag of this.idleTags) tag.visible = false;
    s.players.forEach((p, pi) => {
      const seat = this.seatOf[pi];
      const row: number[] = [];
      if (p.ally !== null) row.push(p.ally);
      row.push(...unitCards(p));
      if (p.teamUp !== null) row.push(p.teamUp);
      row.push(...p.powers);
      for (const i of p.items) if (i.equipped) row.push(i.uid);
      row.push(...p.jinx);
      const idle = p.items.filter((i) => !i.equipped).map((i) => i.uid);
      idle.forEach((uid) => carried.add(uid));
      this.tableau(seat, row, idle, targets);
      const pick = this.heroPicks[pi];
      const hc = this.boards[seat];
      if (pick) {
        const key = heroKey(pick);
        if (hc.key !== key) {
          const mat = (side: 'hero' | 'civilian') => new THREE.MeshStandardMaterial({ map: canvasTexture(heroBoard(pick, side)), roughness: 0.36 });
          const old = hc.mesh.material;
          if (Array.isArray(old)) old.slice(2, 4).forEach((m) => { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); });
          hc.mesh.material = [this.edgeMat, this.edgeMat, mat('hero'), mat('civilian'), this.edgeMat, this.edgeMat];
          hc.key = key;
          hc.flip = hc.to = p.side === 'civilian' ? Math.PI : 0;
        }
        hc.to = p.side === 'civilian' ? Math.PI : 0;
        if (this.reducedMotion) hc.flip = hc.to;
      }
      const spot = BOARDS[seat], at = this.seats[seat].origin, cell = rankSpot(p.rank);
      hc.mesh.position.set(at.x + spot.x, 0.05, at.z + spot.z);
      if (hc.rank === 0 || this.reducedMotion) hc.x = hc.z = NaN; // start on the circle, no slide
      hc.rank = p.rank;
      hc.mesh.visible = !!pick && !this.isBackRow(seat);
      hc.marker.userData.to = { x: hc.mesh.position.x + (cell.x / BOARD.w - 0.5) * spot.w, z: hc.mesh.position.z + ((cell.y - BOARD.h / 2) / BOARD.w) * spot.w };
      (hc.marker.material as THREE.MeshStandardMaterial).color.set(p.finalist ? '#ffc21a' : '#ff3a22');
      if (Number.isNaN(hc.x)) ({ x: hc.x, z: hc.z } = hc.marker.userData.to);
      const glow = this.seatGlow[seat].material as THREE.MeshStandardMaterial;
      glow.emissiveIntensity = pi === s.active && s.phase !== 'gameOver' ? 1.4 : 0;
      glow.color.set(p.ko ? '#ffb3bb' : '#ffffff');
    });

    // spawn / move / retire card meshes
    const spawnFrom = (uid: number): THREE.Vector3 => {
      if (last?.t === 'kick' || uid === s.bossUid) return DECK_POS.alarm.clone().setY(0.6);
      const prev = this.lastPositions.get(uid);
      if (prev) return prev.clone();
      const actor = last ? this.seatOf[last.p] : 0;
      return this.seatPoint(actor, 0, 1.6, 1.2).pos;
    };
    const effect = (uid: number) => s.combat?.oneshots.find((o) => o.uid === uid);
    const enhancer = (uid: number) => !!s.combat?.villains.some((v) => v.enhancers.includes(uid));
    const villain = (uid: number) => uid !== s.bossUid && !!s.combat?.villains.some((v) => v.uid === uid);
    for (const [uid, t] of targets) {
      let mesh = this.cards.get(uid);
      const isNew = !mesh;
      if (!mesh) {
        mesh = this.makeCard(s.cards[uid]);
        mesh.position.copy(spawnFrom(uid));
        mesh.quaternion.copy(quat(Math.PI, 0, 0)); // face down while flying
        mesh.scale.setScalar(t.scale);
        this.cards.set(uid, mesh);
      }
      mesh.userData.idle = carried.has(uid);
      const side = effect(uid)?.side;
      if (isNew && (side || enhancer(uid))) {
        this.tweenTo(mesh, t, 0.5, 2, {
          slam: true,
          onDone: () => {
            this.vfx.boost(t.pos, side === 'heroes');
            this.sound(side === 'heroes' ? 'boostHero' : 'boostVillain');
          },
        });
      } else if (isNew && villain(uid)) {
        // the first villain lands with the clash effect; one called in later brings its own hit
        const late = last?.t === 'wandering';
        this.tweenTo(mesh, t, SLAM, 2.2, {
          slam: true,
          onDone: late
            ? () => {
                this.vfx.boost(COMBAT_POS, false);
                this.sound('clash');
              }
            : undefined,
        });
      } else if (isNew && last && !carried.has(uid) && this.isShown(s.cards[uid])) {
        const def = CARD_BY_ID[s.cards[uid]];
        const own = last.p === 0;
        this.tweenTo(mesh, t, own ? SHOW_OWN : SHOW_RIVAL, 0, {
          show: this.showPose(t, own),
          onDone: () => {
            this.vfx.land(t.pos, tmpEuler.setFromQuaternion(t.quat, 'YXZ').y, t.scale, SHOWN[def.kind]!, def.kind === 'power');
            this.sound('place');
          },
        });
      } else {
        this.tweenTo(mesh, t, 0.55, 1.2);
        if (isNew && last) this.sound('place', this.reducedMotion ? 0 : 0.42);
      }
    }
    const won = events.some((e) => e.type === 'combatResult' && e.won);
    for (const [uid, mesh] of this.cards) {
      if (targets.has(uid)) continue;
      this.cards.delete(uid);
      if (won && !this.reducedMotion && uid !== s.bossUid && this.fight.villains.includes(uid)) {
        this.cutCard(mesh);
        continue;
      }
      const deck = CARD_BY_ID[s.cards[uid]].deck;
      const dest = s.discards[deck].includes(uid) ? DISCARD_POS[deck].clone().setY(0.1) : this.seatPoint(0, 0, 3.5, 1).pos;
      const beaten = !s.combat && this.fight.stage === 'fight' && this.fight.uids.has(uid);
      this.tweenTo(mesh, { pos: dest, quat: quat(0, 0.2, 0), scale: 0.9 }, 0.45, 0.8, {
        delay: beaten ? 0.34 : 0,
        onDone: () => this.root.remove(mesh),
      });
    }
    this.fight.uids = new Set(s.combat ? [...s.combat.villains.flatMap((v) => [v.uid, ...v.enhancers]), ...s.combat.oneshots.map((o) => o.uid)] : []);
    this.fight.villains = s.combat ? s.combat.villains.map((v) => v.uid) : [];
    if (s.combat) this.fight.boss = s.combat.isShowdown;
    if (s.combat) this.fight.team = [s.active, ...(s.combat.helper !== null ? [s.combat.helper] : [])];
    this.fight.stage = s.combat?.stage ?? '';
    this.lastPositions = new Map([...targets].map(([u, t]) => [u, t.pos.clone()]));

    // decks and discards
    for (const deck of ['alarm', 'arsenal'] as Deck[]) {
      const count = s.decks[deck].length;
      const stack = this.deckStacks[deck];
      const h = Math.max(0.01, count * 0.012);
      stack.scale.y = h;
      stack.position.y = h / 2;
      stack.userData.filled = count > 0;
      stack.visible = count > 0;
      const pile = s.discards[deck];
      const top = this.discardTops[deck];
      top.visible = pile.length > 0;
      if (pile.length) {
        const defId = s.cards[pile[pile.length - 1]];
        top.material = [this.edgeMat, this.edgeMat, this.faceMat(defId), this.backMat(deck), this.edgeMat, this.edgeMat];
        top.userData.defId = defId;
        top.position.copy(DISCARD_POS[deck]).setY(Math.min(0.4, pile.length * 0.006) + 0.01);
        top.rotation.set(0, 0.12, 0);
      }
    }

    // districts
    for (const d of s.districts) {
      this.chaosPips.get(d.id)!.forEach((pip, i) => {
        const cm = pip.material as THREE.MeshStandardMaterial;
        cm.emissiveIntensity = i < d.chaos ? 0.9 : 0;
        cm.color.set(i < d.chaos ? '#ff2a3c' : '#5f7bb5');
      });
    }

    // Sorotan Media: a literal spotlight on the leader's seat
    const holder = spotlightHolder(s);
    if (this.drone.loaded) {
      this.setDroneHolder(holder);
    } else if (holder !== null) {
      const o = this.seats[this.seatOf[holder]].origin;
      this.spot.position.set(o.x * 0.6, 10, o.z * 0.6);
      this.spot.target.position.copy(o);
      this.spot.intensity = 90;
    } else {
      this.spot.intensity = 0;
    }
    this.combatRing.visible = s.combat !== null;
    if (s.combat?.isShowdown) {
      if (!this.bossOnStage) this.setBossPhase('enter');
    } else if (this.bossOnStage) {
      this.setBossPhase('exit');
    }
    const ringMat = this.combatRing.material as THREE.MeshBasicMaterial;
    ringMat.color.set(s.combat?.isShowdown ? PALETTE.gold : '#ff4d5e');
  }

  private tweenTo(
    obj: THREE.Object3D,
    t: Target,
    dur: number,
    arc: number,
    { delay = 0, slam = false, show, onDone }: { delay?: number; slam?: boolean; show?: Target; onDone?: () => void } = {},
  ): void {
    const li = this.lunges.findIndex((l) => l.obj === obj);
    if (li >= 0) {
      if (this.lunges[li].home.distanceTo(t.pos) < 0.001) return; // it springs back there by itself
      this.lunges.splice(li, 1);
    }
    // already on its way there: let it finish instead of restarting from mid-air
    if (
      !this.reducedMotion &&
      this.tweens.some((w) => w.obj === obj && w.toPos.distanceTo(t.pos) < 0.001 && w.toQuat.angleTo(t.quat) < 0.001 && w.toScale === t.scale)
    )
      return;
    for (let i = this.tweens.length - 1; i >= 0; i--) if (this.tweens[i].obj === obj) this.tweens.splice(i, 1);
    if (this.reducedMotion) {
      obj.position.copy(t.pos);
      obj.quaternion.copy(t.quat);
      obj.scale.setScalar(t.scale);
      onDone?.();
      return;
    }
    const same = obj.position.distanceTo(t.pos) < 0.001 && obj.quaternion.angleTo(t.quat) < 0.001 && Math.abs(obj.scale.x - t.scale) < 0.001;
    if (same) return;
    this.tweens.push({
      obj,
      fromPos: obj.position.clone(),
      toPos: t.pos.clone(),
      fromQuat: obj.quaternion.clone(),
      toQuat: t.quat.clone(),
      fromScale: obj.scale.x,
      toScale: t.scale,
      t: 0,
      dur,
      arc,
      delay,
      slam,
      show,
      onDone,
    });
  }

  private isShown(defId: string): boolean {
    const d = CARD_BY_ID[defId];
    return !!SHOWN[d.kind] && (d.kind !== 'item' || (d.bonus ?? 0) >= SHOWN_ITEM_BONUS);
  }

  /** Where a played card holds still for the viewer: over its mat, a little toward the middle. */
  private showPose(t: Target, own: boolean): Target {
    const pos = t.pos.clone().lerp(COMBAT_POS, own ? 0.4 : 0.35);
    pos.y = 2;
    const facing = this.camera ? this.camera.quaternion.clone().multiply(FACING) : t.quat.clone();
    return { pos, quat: facing, scale: t.scale * (own ? 1.9 : 1.75) };
  }

  /** The beaten villain's card: struck, then cut in two pieces that drop off the table. */
  private cutCard(mesh: THREE.Mesh): void {
    for (let i = this.tweens.length - 1; i >= 0; i--) if (this.tweens[i].obj === mesh) this.tweens.splice(i, 1);
    this.root.remove(mesh);
    this.halfGeo.forEach((geo, i) => {
      const half = new THREE.Mesh(geo, mesh.material);
      const side = i === 0 ? 1 : -1;
      half.castShadow = true;
      half.position.copy(mesh.position);
      half.quaternion.copy(mesh.quaternion);
      half.scale.copy(mesh.scale);
      this.root.add(half);
      this.halves.push({
        mesh: half,
        pos: mesh.position.clone(),
        quat: mesh.quaternion.clone(),
        scale: mesh.scale.x,
        out: new THREE.Vector3(CUT_NORMAL[0] * side, 0, CUT_NORMAL[1] * side).applyQuaternion(mesh.quaternion),
        side,
        t: 0,
      });
    });
    this.vfx.cut(mesh, CUT_ANGLE, BLOW);
  }

  private updateHalves(dt: number): void {
    for (let i = this.halves.length - 1; i >= 0; i--) {
      const h = this.halves[i];
      h.t += dt;
      const t = h.t - BLOW;
      h.mesh.position.copy(h.pos);
      if (t < 0) {
        h.mesh.position.x += Math.sin(this.time * 95) * 0.04; // braced for the blow
        continue;
      }
      const k = easeOut(clamp01(t / 0.4));
      const fall = Math.max(0, t - 0.22);
      h.mesh.position.addScaledVector(h.out, (0.08 + 0.42 * k) * h.scale);
      h.mesh.position.y = Math.max(0.1, h.mesh.position.y - 7 * fall * fall);
      h.mesh.quaternion.copy(h.quat).multiply(this.turn.setFromAxisAngle(UP, -h.side * (0.3 * k + 0.9 * fall)));
      h.mesh.scale.setScalar(h.scale * (1 - clamp01((t - 0.45) / 0.35) ** 2));
      if (t >= 0.8) {
        this.root.remove(h.mesh); // geometry and materials are shared
        this.halves.splice(i, 1);
      }
    }
  }

  private lunge(obj: THREE.Object3D, to: THREE.Vector3, board: boolean): void {
    if (this.reducedMotion || !obj.visible || this.lunges.some((l) => l.obj === obj) || this.tweens.some((w) => w.obj === obj)) return;
    this.lunges.push({ obj, home: obj.position.clone(), quat: board ? null : obj.quaternion.clone(), reach: to.clone().sub(obj.position), tilt: board ? 0.55 : 0.3, t: 0 });
  }

  /** Draw back, drive in until BLOW, hang for a moment, then spring home. */
  private updateLunges(dt: number): void {
    for (let i = this.lunges.length - 1; i >= 0; i--) {
      const l = this.lunges[i];
      l.t += dt;
      const back = -0.07 * Math.sin(Math.PI * clamp01(l.t / 0.16));
      const k = l.t < BLOW ? back + clamp01((l.t - 0.1) / (BLOW - 0.1)) ** 2 : 1 - easeOut(clamp01((l.t - BLOW - 0.08) / (LUNGE - BLOW - 0.08)));
      const done = l.t >= LUNGE;
      l.obj.position.copy(l.home).addScaledVector(l.reach, done ? 0 : k);
      if (l.quat) l.obj.quaternion.copy(l.quat);
      if (!done) l.obj.quaternion.premultiply(this.turn.setFromAxisAngle(RIGHT, l.tilt * clamp01(k)));
      else this.lunges.splice(i, 1);
    }
  }

  /** Put every lunging piece back (moved seats, test states). */
  private endLunges(): void {
    for (const l of this.lunges) l.t = LUNGE;
    this.updateLunges(0);
  }

  // ------------------------------------------------------------ events

  private sound(name: CueName, delay = 0): void {
    if (!this.sounds.some((x) => x.name === name && Math.abs(x.t - delay) < 0.05)) this.sounds.push({ t: delay, name });
  }

  /** Play a batch of engine events as one short sequence: roll, fight, streets, Rank. */
  onEvents(events: GameEvent[]): void {
    const seat = (player: number) => this.seats[this.seatOf[player]].origin;
    // Rank chevrons climb in front of the seat, clear of the near player's buttons
    const front = (player: number) => seat(player).clone().lerp(COMBAT_POS, 0.4);
    let at = 0; // seconds into the sequence
    let lettered = 0; // when the last lettered burst has cleared the pad
    let ranked = 0; // when the Rank chevrons have had their moment
    let streets = 0; // and when the districts have
    for (const e of events) {
      if (e.type === 'combatStart') {
        // the dust rises 0.3 s into the clash: line it up with the card landing
        this.vfx.clash(COMBAT_POS, this.bossOnStage ? at : at + SLAM - 0.3);
        this.push(this.bossOnStage ? 0.16 : 0.08, this.bossOnStage ? at + 0.1 : at + SLAM - 0.28, this.bossOnStage ? 1 : 0.15);
        if (this.bossOnStage) this.sound('boss');
        else this.sound('clash', this.reducedMotion ? 0 : at + SLAM);
      } else if (e.type === 'combatResult') {
        if (this.bossOnStage) {
          this.setBossPhase(e.won ? 'defeat' : 'triumph');
          this.vfx.lightning(COMBAT_POS, at);
          this.sound('lightning', at);
        }
        const blow = this.reducedMotion ? 0 : BLOW;
        this.push(this.fight.boss ? 0.2 : 0.14, at + blow - 0.28, e.won ? CUT_HOLD + 0.3 : 0.45);
        if (e.won) {
          const hold = blow ? BLOW + CUT_HOLD : 0.2;
          for (const p of this.fight.team) this.attack(p);
          this.vfx.strike(COMBAT_POS, true, at + blow);
          if (blow) this.sound('slash', at + blow);
          this.vfx.win(COMBAT_POS, at, hold);
          at += hold - 0.2;
        } else {
          for (const uid of this.fight.villains) {
            const card = this.cards.get(uid);
            if (card && !this.bossOnStage) this.lunge(card, card.position.clone().lerp(seat(this.fight.team[0] ?? 0), 0.55).setY(card.position.y), false);
          }
          at += blow;
          this.vfx.loss(COMBAT_POS, at);
        }
        this.sound(e.won ? 'win' : 'loss', at);
        lettered = at + 1.2;
        at += 0.45;
      } else if (e.type === 'dice') {
        this.rollDie(e.value);
        this.sound('dice', at);
        at += this.reducedMotion ? 0 : DIE_ROLL; // the result shows once the die lands
        if (e.success) this.vfx.dash(COMBAT_POS, seat(e.player), at);
        else this.vfx.slash(COMBAT_POS, at);
        this.sound(e.success ? 'dash' : 'slash', at);
        at += 0.25;
      } else if (e.type === 'ko') {
        this.vfx.ko(seat(e.player), at);
        this.sound('ko', at);
        at += 0.3;
      } else if (e.type === 'chaos') {
        if (e.to !== e.from) {
          const t = Math.max(at, lettered, ranked); // after the fight's own fanfare, or nobody hears it
          if (e.to > e.from) this.vfx.chaosUp(DISTRICT_POS[e.district], t);
          else this.vfx.chaosDown(DISTRICT_POS[e.district], t);
          this.sound(e.to > e.from ? 'chaosUp' : 'chaosDown', t);
          streets = t + 0.7;
        }
        at += 0.15;
      } else if (e.type === 'rankChange' && e.to > e.from) {
        const t = Math.max(at, lettered, streets);
        this.vfx.rankUp(front(e.player), e.to - e.from, t);
        this.sound('rankUp', t);
        ranked = t + 0.7;
      } else if (e.type === 'win') {
        const t = Math.max(at, lettered, streets);
        this.vfx.victory(seat(e.player), t);
        this.sound(e.player === 0 ? 'victory' : 'defeat', t);
      }
    }
  }

  /** A hero's board throws itself at the villain. Rivals in the back row have none: a dash speaks for them. */
  private attack(player: number): void {
    if (this.reducedMotion) return;
    const { mesh } = this.boards[this.seatOf[player]];
    const from = mesh.visible ? mesh.position : this.seats[this.seatOf[player]].origin;
    const to = from.clone().sub(COMBAT_POS).setY(0).setLength(2.5).add(COMBAT_POS).setY(0.9);
    if (mesh.visible) this.lunge(mesh, to, true);
    else this.vfx.dash(from, COMBAT_POS, BLOW - 0.2);
  }

  private pulse(at: THREE.Vector3, color: string, grow: number): void {
    if (this.reducedMotion) return;
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.85, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(at).setY(0.05);
    this.root.add(mesh);
    this.pulses.push({ mesh, t: 0, dur: 0.8, grow });
  }

  private rollDie(value: number): void {
    const values: number[] = this.die.userData.values;
    const face = values.indexOf(value);
    const up: [number, number, number][] = [
      [0, 0, Math.PI / 2],
      [0, 0, -Math.PI / 2],
      [0, 0, 0],
      [Math.PI, 0, 0],
      [-Math.PI / 2, 0, 0],
      [Math.PI / 2, 0, 0],
    ];
    const [x, , z] = up[face];
    const to = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, 0.4, z, 'YXZ'));
    this.die.visible = true;
    if (this.reducedMotion) {
      this.die.quaternion.copy(to);
      this.die.position.y = 0.31;
      return;
    }
    this.dieAnim = { t: 0, dur: DIE_ROLL, from: this.die.quaternion.clone(), to, spin: new THREE.Vector3(7.1, 5.3, 6.2) };
  }

  /**
   * Compile shaders while the title is up. The boss brings two lights, and a new light count
   * needs new programs for every lit material, so both set-ups are built ahead.
   */
  precompile(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    const sample = this.makeCard('v_preman'); // no card is on the table yet
    const shown = this.boss.root.visible;
    for (const on of [true, false]) {
      this.boss.root.visible = on;
      renderer.compile(this.scene, camera);
    }
    this.boss.root.visible = shown;
    this.root.remove(sample);
  }

  hideDie(): void {
    this.die.visible = false;
  }

  // ------------------------------------------------------------ interaction

  /** Keep fog relative to the camera so far (portrait) framings stay readable. */
  private isBackRow(seat: number): boolean {
    return this.seats === PORTRAIT_SEATS && seat % 2 === 1;
  }

  /** Move the side seats for upright screens. Returns true when the cards need a new sync. */
  setPortrait(on: boolean): boolean {
    const next = on ? PORTRAIT_SEATS : TABLE_SEATS;
    if (next === this.seats) return false;
    this.endLunges();
    this.seats = next;
    this.seats.forEach((seat, i) => {
      const g = this.seatGroup(i);
      g.position.copy(seat.origin);
      g.rotation.y = seat.yaw;
      const back = this.isBackRow(i);
      // the two rivals in the back row have no room for a board; Rank is on the player chips
      const track = i === 0 || next === TABLE_SEATS;
      for (const part of g.children) if (part !== this.seatGlow[i]) part.visible = track;
      this.seatGlow[i].scale.set(back ? BACK_ROW / MATS[i].w : 1, next === PORTRAIT_SEATS ? 0.89 : 1, 1);
    });
    this.drone.holder = null; // hover again at the moved seat
    return true;
  }

  /** Screen band left free by the HUD, in -1 to 1 units. */
  setFreeBand(bottom: number, top: number): void {
    this.vfx.free.bottom = bottom;
    this.vfx.free.top = top;
  }

  setViewDistance(d: number): void {
    const fog = this.scene.fog as THREE.Fog;
    fog.near = d + 6;
    fog.far = d + 26;
  }

  setDistrictChoice(on: boolean): void {
    this.districtChoice = on;
    if (!on) this.hoverDistrict = null;
  }

  setHover(id: DistrictId | null): void {
    this.hoverDistrict = id;
  }

  private async loadTableMap(): Promise<void> {
    try {
      const tex = await new THREE.TextureLoader().loadAsync(import.meta.env.BASE_URL + TABLE_MAP);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 16; // three.js clamps to the GPU maximum
      const old = this.tableMat.map;
      this.tableMat.map = tex;
      this.tableMat.needsUpdate = true;
      old?.dispose();
      this.modelsLoaded.push('table-map');
    } catch (err) {
      console.warn('Table map failed, keeping the drawn map', err);
    }
  }

  private buildBoss(): void {
    const b = this.boss;
    b.root.position.set(COMBAT_POS.x, 0, COMBAT_POS.z + 0.1);
    b.portal.rotation.x = -Math.PI / 2;
    b.portal.position.y = 0.03;
    b.light.position.set(0.6, 3.6, 3.2); // front key light toward the camera side
    b.rim.position.set(0, 0.6, -1.2); // portal glow behind and below
    b.figure.rotation.order = 'YXZ';
    b.root.add(b.portal, b.figure, b.light, b.rim);
    b.root.visible = false;
    this.root.add(b.root);
  }

  private buildDrone(): void {
    const d = this.drone;
    d.lens.position.y = -1.75; // beam cone hangs under the camera toward the seat
    d.root.add(d.body, d.lens);
    d.root.visible = false;
    d.root.position.set(0, 12, 0);
    this.root.add(d.root);
  }

  private async loadDrone(): Promise<void> {
    try {
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(import.meta.env.BASE_URL + DRONE_MODEL);
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const scale = DRONE_WIDTH / Math.max(size.x, size.z);
      model.scale.setScalar(scale);
      model.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
      prepareGenerated(model);
      this.drone.body.add(model);
      this.drone.loaded = true;
      this.modelsLoaded.push('drone');
    } catch (err) {
      console.warn('Drone model failed, the plain spotlight stays', err);
    }
  }

  /** Fly the drone to a new leader, or away when nobody holds Sorotan Media. */
  private setDroneHolder(holder: number | null): void {
    const d = this.drone;
    if (holder === d.holder) return;
    d.holder = holder;
    d.from.copy(d.root.position);
    if (holder === null) {
      d.to.copy(d.root.position).setY(12);
      d.leaving = true;
    } else {
      const o = this.seats[this.seatOf[holder]].origin;
      d.look.copy(o);
      // hover beside the seat's tableau, clear of the combat pad and the hand
      d.to.copy(this.seatPoint(this.seatOf[holder], 4.6, -0.4, DRONE_ALT).pos);
      // the far seat sits under the top HUD: pull its hover point toward the table centre
      if (d.to.z < -3) d.to.set(-4.6, 2.0, -2.2);
      if (!d.root.visible) d.from.copy(d.to).setY(12); // arrive from the sky
      d.root.visible = true;
      d.leaving = false;
    }
    d.t = this.reducedMotion ? 1 : 0;
  }

  private updateDrone(dt: number): void {
    const d = this.drone;
    if (!d.root.visible) return;
    d.t = Math.min(1, d.t + dt / 1.4);
    const k = easeOut(d.t);
    const tt = this.time;
    const bob = this.reducedMotion ? 0 : Math.sin(tt * 2.2) * 0.12;
    d.root.position.lerpVectors(d.from, d.to, k);
    d.root.position.y += bob + Math.sin(Math.PI * d.t) * 0.8;
    // face the seat, bank into the flight, tilt the lens down at the player
    const yaw = Math.atan2(d.look.x - d.root.position.x, d.look.z - d.root.position.z);
    const bank = (1 - k) * Math.sin(Math.PI * d.t) * 0.35;
    d.body.rotation.set(0.32 + (this.reducedMotion ? 0 : Math.sin(tt * 1.3) * 0.04), yaw, bank, 'YXZ');
    // the beam points from the drone to the seat
    const toSeat = new THREE.Vector3().subVectors(d.look, d.root.position);
    d.lens.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), toSeat.clone().normalize());
    d.lens.position.copy(toSeat.clone().multiplyScalar(0.5));
    d.lens.scale.set(1, toSeat.length() / 3.2, 1);
    (d.lens.material as THREE.MeshBasicMaterial).opacity = d.leaving ? 0 : 0.07 * k;
    this.spot.position.copy(d.root.position);
    this.spot.target.position.copy(d.look);
    this.spot.intensity = d.leaving ? 0 : 75 * k;
    if (d.leaving && d.t >= 1) d.root.visible = false;
  }

  private async loadBoss(): Promise<void> {
    try {
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(import.meta.env.BASE_URL + BOSS_MODEL);
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const scale = BOSS_HEIGHT / size.y;
      model.scale.setScalar(scale);
      model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
      prepareGenerated(model);
      this.boss.figure.add(model);
      this.boss.loaded = true;
      this.modelsLoaded.push('boss');
    } catch (err) {
      console.warn('Boss model failed, the Rift card stands in for it', err);
    }
  }

  private setBossPhase(phase: BossPhase): void {
    const b = this.boss;
    if (!b.loaded || b.phase === phase) return;
    b.phase = phase;
    b.t = 0;
    b.root.visible = true;
    if (phase === 'triumph') this.pulse(b.root.position, '#a855ff', 3);
    if (phase === 'defeat') {
      this.pulse(b.root.position, PALETTE.gold, 4.5);
      this.shake = Math.max(this.shake, 0.55);
    }
  }

  /** Code-driven boss motion: rise from the portal, hover, flinch on a win, sink on defeat. */
  private updateBoss(dt: number): void {
    const b = this.boss;
    if (!b.loaded || b.phase === 'hidden') return;
    const portal = b.portal.material as THREE.MeshBasicMaterial;
    const fig = b.figure;
    const tt = this.time;
    const dur: Record<BossPhase, number> = { hidden: 1, enter: 1.3, idle: 1, triumph: 0.8, defeat: 1.6, exit: 0.8 };
    b.t += this.reducedMotion ? 1 : dt / dur[b.phase];
    const k = Math.min(1, b.t);
    const hover = this.reducedMotion ? 0 : Math.sin(tt * 1.6) * 0.08;
    const sway = this.reducedMotion ? 0 : Math.sin(tt * 0.7) * 0.14;
    b.portal.rotation.z += dt * 0.8;
    switch (b.phase) {
      case 'enter': {
        const e = easeOut(k);
        fig.position.set(0, -BOSS_HEIGHT * (1 - e), 0);
        fig.rotation.set(-0.18 * e, (1 - e) * Math.PI * 1.5, 0);
        fig.scale.setScalar(0.6 + 0.4 * e);
        b.portal.scale.setScalar(0.2 + 0.8 * e);
        portal.opacity = 0.55 * e;
        b.light.intensity = BOSS_KEY * e;
        b.rim.intensity = BOSS_RIM * (10 * e);
        if (k >= 1) this.setBossPhase('idle');
        break;
      }
      case 'idle':
        fig.position.set(0, 0.15 + hover, 0);
        fig.rotation.set(-0.18, sway, 0);
        fig.scale.setScalar(1);
        b.portal.scale.setScalar(1);
        portal.opacity = 0.4 + 0.15 * Math.sin(tt * 3);
        b.light.intensity = BOSS_KEY;
        b.rim.intensity = BOSS_RIM * (8 + 3 * Math.sin(tt * 4.3));
        break;
      case 'triumph': {
        const bump = Math.sin(k * Math.PI);
        fig.position.set(0, 0.15 + hover + bump * 0.35, 0);
        fig.scale.setScalar(1 + bump * 0.12);
        b.rim.intensity = BOSS_RIM * (8 + bump * 18);
        if (k >= 1) this.setBossPhase('idle');
        break;
      }
      case 'defeat': {
        const jitter = this.reducedMotion ? 0 : Math.sin(tt * 70) * 0.12 * (1 - k);
        const fall = easeOut(Math.max(0, (k - 0.35) / 0.65));
        fig.position.set(jitter, 0.15 - fall * BOSS_HEIGHT, 0);
        fig.rotation.set(-0.18 - 0.5 * fall, sway * (1 - k), 0.25 * fall);
        b.portal.scale.setScalar(1 + 0.6 * k);
        portal.opacity = 0.9 * (1 - k);
        b.light.intensity = BOSS_KEY * (1 - k);
        b.rim.intensity = BOSS_RIM * (20 * (1 - k));
        if (k >= 1) this.hideBoss();
        break;
      }
      case 'exit': {
        const e = easeOut(k);
        fig.position.set(0, 0.15 - e * BOSS_HEIGHT, 0);
        b.portal.scale.setScalar(1 - 0.8 * e);
        portal.opacity = 0.6 * (1 - e);
        b.light.intensity = BOSS_KEY * (1 - e);
        b.rim.intensity = BOSS_RIM * (8 * (1 - e));
        if (k >= 1) this.hideBoss();
        break;
      }
    }
  }

  private hideBoss(): void {
    this.boss.phase = 'hidden';
    this.boss.root.visible = false;
    this.boss.light.intensity = 0;
    this.boss.rim.intensity = 0;
  }

  /** Boss is on the table (entering, hovering or reacting), not sinking away. */
  private get bossOnStage(): boolean {
    return ['enter', 'idle', 'triumph'].includes(this.boss.phase);
  }

  /** Swap procedural district props for authored GLB dioramas where one exists. */
  private async loadDistrictModels(): Promise<void> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const base = import.meta.env.BASE_URL;
    await Promise.all(
      (Object.entries(DISTRICT_MODELS) as [DistrictId, string][]).map(async ([id, file]) => {
        try {
          const gltf = await loader.loadAsync(base + file);
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const size = box.getSize(new THREE.Vector3());
          const scale = Math.min(DIORAMA_FIT.w / size.x, DIORAMA_FIT.d / size.z);
          model.scale.setScalar(scale);
          const center = box.getCenter(new THREE.Vector3());
          model.position.set(-center.x * scale, 0.24 - box.min.y * scale, -center.z * scale + DIORAMA_FIT.z);
          prepareGenerated(model, (m) => (m.userData.district = id));
          const decor = this.districtDecor.get(id)!;
          decor.clear();
          decor.add(model);
          // Shrink the click/highlight plinth to the model's footprint so no empty slab shows.
          const plinth = this.districtBases.get(id)!;
          plinth.scale.set((size.x * scale + 0.3) / 5.0, 0.6, (size.z * scale + 0.3) / 2.9);
          plinth.position.set(0, 0.07, DIORAMA_FIT.z);
          model.position.y -= 0.1;
          this.modelsLoaded.push(id);
        } catch (err) {
          console.warn(`District model ${file} failed, keeping procedural props`, err);
        }
      }),
    );
  }

  pickDistrict(raycaster: THREE.Raycaster): DistrictId | null {
    const hits = raycaster.intersectObjects([...this.root.children.filter((c) => c instanceof THREE.Group && c.children.some((m) => m.userData.district))], true);
    for (const h of hits) {
      const id = h.object.userData.district as DistrictId | undefined;
      if (id) return id;
    }
    return null;
  }

  /** The face-up card under the ray. Fingers are wide: with `reach` (NDC) the nearest card close by also counts. */
  cardAt(raycaster: THREE.Raycaster, camera: THREE.Camera, point: THREE.Vector2, reach: THREE.Vector2 | null): { defId: string; idle?: boolean } | { seat: number } | null {
    const found = new Map<THREE.Object3D, { defId: string; idle?: boolean } | { seat: number }>();
    for (const m of this.cards.values()) if (m.visible) found.set(m, { defId: m.userData.defId as string, idle: m.userData.idle as boolean });
    for (const m of Object.values(this.discardTops)) if (m.visible) found.set(m, { defId: m.userData.defId as string });
    this.boards.forEach(({ mesh }, seat) => mesh.visible && found.set(mesh, { seat }));
    const hit = raycaster.intersectObjects([...found.keys()], false)[0];
    if (hit) return found.get(hit.object)!;
    if (!reach) return null;
    let best: THREE.Object3D | null = null;
    let dist = 1;
    for (const m of found.keys()) {
      const p = m.getWorldPosition(new THREE.Vector3()).project(camera);
      const d = Math.hypot((p.x - point.x) / reach.x, (p.y - point.y) / reach.y);
      if (d < dist) [best, dist] = [m, d];
    }
    return best && found.get(best)!;
  }

  /** Finish every card tween now (test states and screenshots). */
  settle(camera: THREE.Camera): void {
    for (const tw of this.tweens) {
      tw.t = Math.max(tw.t, 1);
      tw.delay = 0;
    }
    if (this.boss.phase === 'enter') this.boss.t = 1;
    this.drone.t = 1;
    for (const hc of this.boards) {
      hc.flip = hc.to;
      if (hc.marker.userData.to) ({ x: hc.x, z: hc.z } = hc.marker.userData.to);
    }
    for (const h of this.halves) h.t = 9;
    this.endLunges();
    this.opening.cancel();
    this.pushes = [];
    this.update(0, camera);
    this.vfx.clear(); // after the cards land, so their hits are dropped too
    this.sounds = [];
    this.shake = 0;
    this.hit.hold = 0;
  }

  // ------------------------------------------------------------ frame

  /** Hero ID picks by player id; the table shows them from the next sync. */
  setHeroes(picks: HeroPick[]): void {
    this.heroPicks = picks;
  }

  private updateBoards(dt: number): void {
    for (const hc of this.boards) {
      if (hc.flip !== hc.to) {
        const step = dt * Math.PI * 2.2;
        hc.flip = Math.abs(hc.to - hc.flip) <= step ? hc.to : hc.flip + Math.sign(hc.to - hc.flip) * step;
      }
      hc.mesh.rotation.x = hc.flip; // over the long edge, so the other side is upright too
      hc.mesh.position.y = 0.05 + Math.sin(hc.flip) * 1.2;
      // the marker is lifted off while the board turns over, and slides to a new Rank
      hc.marker.visible = hc.mesh.visible && Math.sin(hc.flip) < 0.05 && !this.lunges.some((l) => l.obj === hc.mesh);
      const to = hc.marker.userData.to as { x: number; z: number } | undefined;
      if (!to) continue;
      const k = 1 - Math.exp(-dt * 7);
      hc.x += (to.x - hc.x) * k;
      hc.z += (to.z - hc.z) * k;
      hc.marker.position.set(hc.x, 0.12, hc.z);
    }
  }

  update(frameDt: number, camera: THREE.Camera): void {
    this.camera = camera;
    this.time += this.reducedMotion ? 0 : frameDt;
    // hit stop: cards and effects freeze for a few frames on a heavy blow, the shake carries on
    let dt = frameDt;
    if (this.hit.hold > 0) {
      if (this.hit.wait > 0) this.hit.wait -= frameDt;
      else {
        this.hit.hold -= frameDt;
        dt = 0;
      }
    }
    this.updateBoards(dt);
    this.updateLunges(dt);
    this.updateHalves(dt);
    this.updatePushes(dt);
    this.opening.update(dt);
    // the riffled cards stand in for the decks; once they are dealt the decks are back
    for (const stack of Object.values(this.deckStacks)) stack.visible = !!stack.userData.filled && !this.opening.active;
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      if (tw.delay > 0) {
        tw.delay -= dt;
        tw.obj.position.copy(tw.fromPos).x += tw.delay > 0 ? Math.sin(this.time * 95) * 0.07 : 0;
        continue;
      }
      tw.t += dt / tw.dur;
      const p = Math.min(1, tw.t);
      if (tw.show) {
        // up to the viewer, hold, then smack down
        const rise = easeOut(clamp01(p / 0.36));
        const drop = clamp01((p - 0.76) / 0.24) ** 2;
        tw.obj.position.lerpVectors(tw.fromPos, tw.show.pos, rise).lerp(tw.toPos, drop);
        tw.obj.quaternion.slerpQuaternions(tw.fromQuat, tw.show.quat, rise).slerp(tw.toQuat, drop);
        const big = tw.fromScale + (tw.show.scale - tw.fromScale) * rise;
        tw.obj.scale.setScalar(big + (tw.toScale - big) * drop);
        if (tw.t >= 1) {
          this.tweens.splice(i, 1);
          tw.onDone?.();
        }
        continue;
      }
      let k = easeOut(p);
      let turn = k;
      let lift = Math.sin(Math.PI * p) * 0.5;
      if (tw.slam) {
        const drop = clamp01((p - 0.78) / 0.22) ** 2;
        turn = easeOut(clamp01(p / 0.6));
        k = 0.92 * turn + 0.08 * drop;
        lift = turn * (1 - drop);
      }
      tw.obj.position.lerpVectors(tw.fromPos, tw.toPos, k);
      tw.obj.position.y += lift * tw.arc;
      tw.obj.quaternion.slerpQuaternions(tw.fromQuat, tw.toQuat, turn);
      tw.obj.scale.setScalar(tw.fromScale + (tw.toScale - tw.fromScale) * k);
      if (tw.t >= 1) {
        this.tweens.splice(i, 1);
        tw.onDone?.();
      }
    }
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.t += dt / p.dur;
      const s = 1 + p.grow * easeOut(p.t);
      p.mesh.scale.set(s, s, s);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - p.t);
      if (p.t >= 1) {
        this.root.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.pulses.splice(i, 1);
      }
    }
    if (this.dieAnim) {
      const a = this.dieAnim;
      a.t += dt / a.dur;
      const k = Math.min(1, a.t);
      const spin = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(a.spin.x * (1 - k) * k * 4, a.spin.y * (1 - k) * k * 4, a.spin.z * (1 - k) * k * 4),
      );
      this.die.quaternion.slerpQuaternions(a.from, a.to, easeOut(k)).multiply(spin);
      this.die.position.y = 0.31 + Math.abs(Math.sin(k * Math.PI * 2.5)) * (1 - k) * 1.4;
      if (a.t >= 1) {
        this.die.quaternion.copy(a.to);
        this.die.position.y = 0.31;
        this.dieAnim = null;
      }
    }
    // siren sweep and district highlight
    const tt = this.time;
    this.sirens[0].intensity = 2 + Math.max(0, Math.sin(tt * 3)) * 5;
    this.sirens[1].intensity = 2 + Math.max(0, Math.sin(tt * 3 + Math.PI)) * 5;
    for (const [id, base] of this.districtBases) {
      const mat = base.material as THREE.MeshStandardMaterial;
      const hot = this.districtChoice ? (id === this.hoverDistrict ? 0.9 : 0.25 + 0.15 * Math.sin(tt * 4)) : 0;
      mat.emissiveIntensity = hot;
    }
    (this.combatRing.material as THREE.MeshBasicMaterial).opacity = 0.88 + 0.12 * Math.sin(tt * 5);
    this.combatRing.rotation.z = tt * 0.12;
    this.updateBoss(dt);
    this.updateDrone(dt);
    this.vfx.update(dt, camera);
    if (this.sounds.length && dt > 0) {
      for (const x of this.sounds) x.t -= dt;
      const due = this.sounds.filter((x) => x.t <= 0);
      this.sounds = this.sounds.filter((x) => x.t > 0);
      for (const x of due) this.onSound(x.name);
    }
    // camera shake
    if (this.shake > 0 && !this.reducedMotion) {
      const amp = this.shake * this.shake * 0.25;
      camera.position.x += (Math.sin(tt * 61) + Math.sin(tt * 37)) * amp;
      camera.position.y += Math.sin(tt * 53) * amp;
      this.shake = Math.max(0, this.shake - frameDt * 1.6);
    }
  }

  get animating(): boolean {
    return this.tweens.length > 0 || this.lunges.length > 0 || this.halves.length > 0 || this.dieAnim !== null || this.pulses.length > 0 || this.vfx.active || ['enter', 'triumph', 'defeat', 'exit'].includes(this.boss.phase);
  }

  dispose(): void {
    this.vfx.dispose();
    this.opening.dispose();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material;
        (Array.isArray(m) ? m : [m]).forEach((x) => {
          (x as THREE.MeshStandardMaterial).map?.dispose();
          x.dispose();
        });
      }
    });
    this.scene.remove(this.root);
  }
}
