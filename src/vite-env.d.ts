/// <reference types="vite/client" />

interface ThreeGameDiagnostics {
  frame: number;
  phase: string;
  turn: number;
  active: number;
  waitingOn: number | null;
  winner: number | null;
  ranks: number[];
  /** Training Day step, 'done' after the last one, null outside the tutorial. */
  tutorial: string | null;
  humanHand: number;
  animating: boolean;
  /** District dioramas loaded from GLB (others use procedural props). */
  models: string[];
  cardArt: string[];
  heroArt: string[];
  audio: { context: string; mood: string; cues: boolean; takes: number; songs: string[]; playing: string | null; played: Record<string, number> };
  renderer: {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
  };
  canvas: {
    clientWidth: number;
    clientHeight: number;
    width: number;
    height: number;
    dpr: number;
  };
}

interface ThreeGameTestHooks {
  /** Seed for the next match created by setState/start. */
  seed(value: number): void | Promise<void>;
  /** title | main | combat | showdown | gameOver */
  setState(name: string): { state: string } | Promise<{ state: string }>;
  /** Stop bots and animations; rendering continues. */
  setPausedForScreenshot(paused: boolean): void | Promise<void>;
  setReducedMotion(enabled: boolean): void | Promise<void>;
  hideDebugUi(hidden: boolean): void | Promise<void>;
  /** Bot think time in ms (tests use a small value). */
  setBotDelay(ms: number): void;
}

interface Window {
  __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics;
  __THREE_GAME_TEST_HOOKS__?: ThreeGameTestHooks;
}
