import * as THREE from 'three';

// Flat, banded shaders for the comic VFX. uT is effect progress 0..1, uTime is seconds.
// Colours are linear; colorspace_fragment converts them for the screen.

const UV_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Fault lines: drawn outward by aDist, hot core first, plain ink as they cool. */
const CRACK_VERT = /* glsl */ `
attribute float aDist; attribute float aSide;
varying float vDist; varying float vSide;
void main() { vDist = aDist; vSide = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const CRACK_FRAG = /* glsl */ `
uniform float uT; varying float vDist; varying float vSide;
void main() {
  if (vDist > smoothstep(0.0, 0.16, uT) * 1.02) discard;
  float hotness = step(uT, 0.5) * step(abs(vSide), 0.55);
  vec3 hot = mix(vec3(1.0, 0.16, 0.03), vec3(1.0, 0.78, 0.2), step(abs(vSide), 0.26));
  gl_FragColor = vec4(mix(vec3(0.006, 0.01, 0.022), hot, hotness), 1.0 - smoothstep(0.72, 1.0, uT));
  #include <colorspace_fragment>
}`;

/** Flame tongues in four flat bands: ink, red, orange, yellow. */
const FLAME_VERT = /* glsl */ `
attribute float aSeed; varying vec2 vUv; varying float vSeed;
void main() { vUv = uv; vSeed = aSeed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FLAME_FRAG = /* glsl */ `
uniform float uT; uniform float uTime; varying vec2 vUv; varying float vSeed;
void main() {
  float h = smoothstep(0.0, 0.16, uT) * (1.0 - smoothstep(0.66, 1.0, uT));
  float y = vUv.y / max(h, 0.001);
  if (y > 1.0) discard;
  float sway = (sin(y * 5.0 - uTime * 11.0 + vSeed * 6.0) * 0.09 + sin(y * 11.0 - uTime * 17.0 + vSeed * 3.0) * 0.045) * y;
  float x = abs(vUv.x - 0.5 + sway) * 2.0;
  float d = 0.86 * sqrt(min(1.0, max(0.0, y * 5.0))) * (1.0 - y) - x;
  if (d < 0.0) discard;
  vec3 c = vec3(0.006, 0.01, 0.022);
  if (d > 0.08) c = vec3(0.85, 0.03, 0.02);
  if (d > 0.22) c = vec3(1.0, 0.27, 0.01);
  if (d > 0.42) c = vec3(1.0, 0.78, 0.12);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/** A hem of light falls to the street, then the barred curtain thins from the top. */
const CURTAIN_FRAG = /* glsl */ `
uniform float uT; varying vec2 vUv;
void main() {
  float front = 1.0 - smoothstep(0.0, 0.38, uT);
  if (vUv.y < front) discard;
  float bars = step(0.42, fract(vUv.x * 28.0));
  float hem = step(vUv.y, front + 0.07);
  float a = max(bars * 0.8, hem) * (1.0 - smoothstep(0.5, 1.0, uT + vUv.y * 0.35));
  if (a < 0.02) discard;
  gl_FragColor = vec4(mix(vec3(0.05, 0.75, 0.28), vec3(0.9, 1.0, 0.85), hem), a);
  #include <colorspace_fragment>
}`;

/** Two-tone sunburst fan on the table. */
const RAYS_FRAG = /* glsl */ `
uniform float uT; uniform float uTime; varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float fan = step(0.5, fract(atan(p.y, p.x + 1e-5) / 6.2831853 * 14.0 + uTime * 0.12));
  float a = step(r, smoothstep(0.0, 0.2, uT) * (0.82 + 0.16 * fan));
  a *= smoothstep(0.1, 0.22, r) * (1.0 - smoothstep(0.35, 1.0, r)) * (1.0 - smoothstep(0.75, 1.0, uT));
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(vec3(1.0, 0.95, 0.65), vec3(1.0, 0.55, 0.02), fan), a * 0.8);
  #include <colorspace_fragment>
}`;

/** Lightning ribbon: white core, violet body, ink edge. */
const BOLT_FRAG = /* glsl */ `
uniform float uT; varying vec2 vUv;
void main() {
  if (vUv.y > smoothstep(0.0, 0.14, uT) * 1.02) discard;
  float s = abs(vUv.x * 2.0 - 1.0);
  vec3 c = s < 0.34 ? vec3(1.0) : (s < 0.72 ? vec3(0.42, 0.12, 1.0) : vec3(0.02, 0.0, 0.08));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * A card lands: its own outline runs outward over the mat in white, colour and ink. uJag turns
 * the line into a jumping electric zigzag. The plane is EDGE_PLANE card widths in size.
 */
export const EDGE_PLANE = { w: 2.4, d: 2.8 };
const EDGE_FRAG = /* glsl */ `
uniform float uT; uniform float uTime; uniform float uJag; uniform vec3 uColor; varying vec2 vUv;
float hash(float n) { return fract(sin(n * 91.7) * 4375.85); }
void main() {
  vec2 p = (vUv - 0.5) * vec2(${EDGE_PLANE.w.toFixed(1)}, ${EDGE_PLANE.d.toFixed(1)});
  vec2 q = abs(p) - vec2(0.44, 0.64);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.06;
  if (d < 0.0) discard;
  float along = (p.x * sign(p.y + 1e-4) - p.y * sign(p.x + 1e-4)) * 7.0;
  float cell = floor(along) + floor(uTime * 16.0) * 7.0;
  float zig = mix(hash(cell), hash(cell + 1.0), fract(along)) - 0.5;
  float grow = 1.0 - pow(1.0 - uT, 3.0);
  float s = abs(d + zig * uJag * 0.26 - grow * 0.5) / (0.105 * (1.0 - uT * 0.75));
  float glow = step(d, 0.09) * (1.0 - step(0.45, uT));
  if (s > 1.0 && glow < 0.5) discard;
  vec3 c = s < 0.36 ? vec3(1.0) : (s < 0.76 || s > 1.0 ? uColor : vec3(0.006, 0.01, 0.022));
  gl_FragColor = vec4(c, 1.0 - smoothstep(0.7, 1.0, uT));
  #include <colorspace_fragment>
}`;

/** One sword stroke across a card: white core, yellow, ink; it draws along x and then thins out. */
const CUT_FRAG = /* glsl */ `
uniform float uT; varying vec2 vUv;
void main() {
  if (vUv.x > smoothstep(0.0, 0.3, uT) * 1.02) discard;
  float w = pow(max(0.0001, sin(3.14159 * clamp(vUv.x, 0.0, 1.0))), 0.6) * (1.0 - smoothstep(0.35, 1.0, uT));
  float s = abs(vUv.y * 2.0 - 1.0) / max(w, 0.001);
  if (s > 1.0) discard;
  gl_FragColor = vec4(s < 0.45 ? vec3(1.0) : (s < 0.72 ? vec3(1.0, 0.62, 0.04) : vec3(0.006, 0.01, 0.022)), 1.0);
  #include <colorspace_fragment>
}`;

const SOURCES = {
  crack: [CRACK_VERT, CRACK_FRAG],
  flame: [FLAME_VERT, FLAME_FRAG],
  curtain: [UV_VERT, CURTAIN_FRAG],
  rays: [UV_VERT, RAYS_FRAG],
  bolt: [UV_VERT, BOLT_FRAG],
  edge: [UV_VERT, EDGE_FRAG],
  cut: [UV_VERT, CUT_FRAG],
} as const;

export type ComicShader = keyof typeof SOURCES;

export function comicMaterial(kind: ComicShader): THREE.ShaderMaterial {
  const [vertexShader, fragmentShader] = SOURCES[kind];
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { uT: { value: 0 }, uTime: { value: 0 }, uJag: { value: 0 }, uColor: { value: new THREE.Color('#ffffff') } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}
