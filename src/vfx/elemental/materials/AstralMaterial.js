import {
  ShaderMaterial,
  AdditiveBlending,
  NormalBlending,
  DoubleSide,
  Color,
  Vector2,
  Vector3,
  BufferGeometry,
  BufferAttribute,
  Sphere
} from 'three';
import { noiseGLSL } from '../shaders/lib/noise.glsl.js';
import { commonGLSL } from '../shaders/lib/common.glsl.js';
import { sharedUniforms } from '../core/FrameUniforms.js';

/**
 * ASTRAL — the materials behind the star-bolt.
 *
 * Two families, both fully procedural:
 *
 *   - **Sprites**: one camera-facing quad per layer of the effect, placed in
 *     world space by the vertex shader from `uCenter`/`uSize`/`uRotation`, and
 *     shaded by one of five silhouettes picked with a define. A sprite owns no
 *     state beyond its uniforms, so the ability re-poses every one of them from
 *     `settings.astral` each frame.
 *   - **The tail**: a strip drawn between two world points and turned to face
 *     the camera around its own axis, tapering from the head back. Two passes
 *     share it — a hot additive streak and a wider dark wake under it, which is
 *     what keeps the comet readable over a bright floor.
 *
 * Nothing here is a texture.
 */
export const AstralSprite = Object.freeze({
  GLOW: 0, // soft radial glow — halos, and the dark disc under the burst
  FLARE: 1, // four-pointed star: hot core plus a horizontal and a vertical ray
  RING: 2, // thin ring with travelling bright arcs — the spinning shell
  STARBURST: 3, // a fan of uneven rays — the moment of impact
  NEBULA: 4 // a churning violet cloud with stars in it — what the burst leaves
});

const SPRITE_VERTEX = /* glsl */ `
  uniform vec3  uCenter;
  uniform vec2  uSize;
  uniform float uRotation;

  varying vec2  vP;
  varying float vViewZ;

  ${noiseGLSL}

  void main() {
    vP = position.xy * 2.0;
    vec4 mv = viewMatrix * vec4(uCenter, 1.0);
    mv.xy += rot2(uRotation) * (position.xy * uSize);
    vViewZ = mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const SPRITE_FRAGMENT = /* glsl */ `
  uniform vec3  uColorA;   // the hottest part
  uniform vec3  uColorB;   // the body
  uniform vec3  uColorC;   // the edge / the dark
  uniform float uIntensity;
  uniform float uOpacity;
  uniform float uSharp;
  uniform float uAge;      // 0..1 through this sprite's own life
  uniform float uSeed;
  uniform float uRays;
  uniform float uVertical; // FLARE: how strong the vertical ray is next to the horizontal
  uniform float uSoftFade;

  uniform float uTime;
  uniform float uGlobalGlow;
  uniform vec2  uResolution;
  uniform sampler2D uSceneDepth;
  uniform float uCameraNear;
  uniform float uCameraFar;

  varying vec2  vP;
  varying float vViewZ;

  ${noiseGLSL}
  ${commonGLSL}

  void main() {
    vec2 p = vP;
    float r = length(p);
    vec3 color;
    float alpha;

    #if MODE == 0
      // GLOW
      float g = exp(-r * r * uSharp) * (1.0 - smoothstep(0.8, 1.0, r));
      color = mix(uColorB, uColorA, g * g);
      alpha = g;

    #elif MODE == 1
      // FLARE — the four-pointed star
      float core = exp(-r * r * 22.0);
      float rayH = pow(max(0.0, 1.0 - abs(p.x)), 2.2) * exp(-abs(p.y) * uSharp);
      float rayV = pow(max(0.0, 1.0 - abs(p.y)), 2.2) * exp(-abs(p.x) * uSharp) * uVertical;
      float halo = exp(-r * r * 5.0) * 0.3;
      float e = core + rayH + rayV;
      color = mix(uColorB, uColorA, clamp(core * 1.5 + max(rayH, rayV) * 0.8, 0.0, 1.0));
      color += uColorC * halo;
      alpha = clamp(e + halo, 0.0, 1.0);

    #elif MODE == 2
      // RING — a shell with bright arcs chasing round it
      float radius = 0.72;
      float width = max(0.02, 0.06 * uSharp);
      float band = exp(-pow((r - radius) / width, 2.0));
      float ang = atan(p.y, p.x);
      float arcs = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(ang * 2.0 + uSeed * 6.0), 3.0);
      arcs += 0.4 * pow(0.5 + 0.5 * sin(ang * 5.0 - uSeed * 3.0), 6.0);
      float fill = exp(-r * r * 3.0) * 0.18;
      color = mix(uColorB, uColorA, clamp(band * arcs, 0.0, 1.0));
      alpha = clamp(band * arcs + fill, 0.0, 1.0) * (1.0 - smoothstep(0.92, 1.0, r));

    #elif MODE == 3
      // STARBURST — rays of uneven length out of a white core
      float ang = atan(p.y, p.x) / 6.2831853 + 0.5;
      float n = max(3.0, uRays);
      float rays = 0.0;
      for (int k = 0; k < 2; k++) {
        float kk = float(k);
        float a = ang * n + kk * 0.5;
        float id = floor(a);
        float local = fract(a) - 0.5;
        float len = mix(0.35, 1.0, hash11(id + uSeed * 13.0 + kk * 71.0));
        float thin = pow(max(0.0, 1.0 - abs(local) * 2.0), 10.0 + 10.0 * kk);
        rays += thin * (1.0 - smoothstep(0.0, len, r)) * (1.0 - 0.45 * kk);
      }
      float core = exp(-r * r * uSharp);
      float halo = exp(-r * r * 3.0) * 0.45;
      color = mix(uColorB, uColorA, clamp(core + rays * 0.6, 0.0, 1.0));
      color = mix(uColorC, color, clamp(core + rays + 0.3, 0.0, 1.0));
      alpha = clamp(core + rays + halo, 0.0, 1.0) * (1.0 - smoothstep(0.9, 1.0, r));

    #else
      // NEBULA — a churning cloud with stars caught in it
      vec2 q = rot2(r * 2.2 - uTime * 0.7 - uSeed) * p;
      float n = fbm3(vec3(q * 1.7, uSeed * 3.0 + uTime * 0.35));
      float body = smoothstep(1.0, 0.25, r) * (0.55 + 0.9 * n);
      // It disperses from the inside out: the threshold climbs with age.
      float cloud = smoothstep(uAge * 0.85, uAge * 0.85 + 0.3, body);
      float edge = smoothstep(0.0, 0.25, cloud) - smoothstep(0.4, 0.9, cloud);

      vec2 cellP = p * 9.0;
      vec2 cell = floor(cellP);
      float h = hash13(vec3(cell, uSeed * 7.0));
      float star = step(1.0 - uRays, h);
      float tw = 0.6 + 0.4 * sin(uTime * 14.0 + h * 40.0);
      float speck = star * exp(-length(fract(cellP) - 0.5) * 9.0) * tw * smoothstep(1.0, 0.3, r);
      speck *= 1.0 - smoothstep(0.6, 1.0, uAge);

      color = mix(uColorC, uColorB, edge + n * 0.35);
      color = mix(color, uColorA * 3.0, clamp(speck * 2.0, 0.0, 1.0));
      alpha = clamp(cloud * 0.85 + speck, 0.0, 1.0);
    #endif

    alpha *= uOpacity;
    vec2 screenUV = gl_FragCoord.xy / uResolution;
    alpha *= softFade(uSceneDepth, screenUV, vViewZ, uCameraNear, uCameraFar, uSoftFade);
    if (alpha < 0.003) discard;

    gl_FragColor = vec4(color * uIntensity * uGlobalGlow, alpha);
  }
`;

/**
 * One layer of the effect.
 *
 * @param {number} mode AstralSprite.*
 * @param {object} [options]
 * @param {boolean} [options.additive=true] false for the layers that must darken
 */
export function createAstralSpriteMaterial(mode, { additive = true } = {}) {
  return new ShaderMaterial({
    defines: { MODE: mode },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: additive ? AdditiveBlending : NormalBlending,
    side: DoubleSide,
    toneMapped: false,
    uniforms: sharedUniforms({
      uCenter: { value: new Vector3() },
      uSize: { value: new Vector2(1, 1) },
      uRotation: { value: 0 },
      uColorA: { value: new Color(1, 1, 1) },
      uColorB: { value: new Color(0.6, 0.5, 1) },
      uColorC: { value: new Color(0.2, 0.1, 0.5) },
      uIntensity: { value: 1 },
      uOpacity: { value: 0 },
      uSharp: { value: 4 },
      uAge: { value: 0 },
      uSeed: { value: 0 },
      uRays: { value: 12 },
      uVertical: { value: 1 },
      uSoftFade: { value: 0.4 }
    }),
    vertexShader: SPRITE_VERTEX,
    fragmentShader: SPRITE_FRAGMENT
  });
}

/* -------------------------------------------------------------------- */
/* The tail                                                              */
/* -------------------------------------------------------------------- */

const TAIL_VERTEX = /* glsl */ `
  uniform vec3  uHead;
  uniform vec3  uTail;
  uniform float uWidth;
  uniform float uWidthEnd;   // width at the far end, as a fraction of uWidth
  uniform float uWidthCurve;
  uniform float uSway;
  uniform float uScroll;
  uniform float uSeed;
  uniform float uTime;

  varying float vT;
  varying float vSide;
  varying float vLen;
  varying float vViewZ;

  ${noiseGLSL}

  void main() {
    float t = position.x;     // 0 at the far end of the tail, 1 at the head
    float s = position.y;     // -1..1 across

    vec3 axis = uHead - uTail;
    float len = length(axis);
    vec3 dir = len > 1e-4 ? axis / len : vec3(0.0, 0.0, 1.0);
    vec3 world = uTail + axis * t;

    vec3 toCam = normalize(cameraPosition - world);
    vec3 side = cross(dir, toCam);
    float sl = length(side);
    side = sl > 1e-4 ? side / sl : vec3(0.0, 1.0, 0.0);

    float taper = mix(uWidthEnd, 1.0, pow(t, max(uWidthCurve, 0.05)));
    // Rounded off just behind the head so the streak tucks in under the flare.
    float k = clamp((t - 0.86) / 0.14, 0.0, 1.0);
    float cap = sqrt(max(0.0, 1.0 - k * k));
    float w = uWidth * taper * cap;

    // The far end wanders a little: it is loose gas, not a rod.
    float sway = snoise(vec3(t * len * 0.5 - uTime * uScroll * 0.25, uSeed, 0.0)) * uSway * (1.0 - t);
    world += side * (s * w + sway);

    vT = t;
    vSide = s;
    vLen = len;
    vec4 mv = viewMatrix * vec4(world, 1.0);
    vViewZ = mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const TAIL_FRAGMENT = /* glsl */ `
  uniform vec3  uColorHead;
  uniform vec3  uColorMid;
  uniform vec3  uColorEnd;
  uniform float uSharp;
  uniform float uScroll;
  uniform float uWisp;
  uniform float uIntensity;
  uniform float uOpacity;
  uniform float uSeed;
  uniform float uSoftFade;

  uniform float uTime;
  uniform float uGlobalGlow;
  uniform vec2  uResolution;
  uniform sampler2D uSceneDepth;
  uniform float uCameraNear;
  uniform float uCameraFar;

  varying float vT;
  varying float vSide;
  varying float vLen;
  varying float vViewZ;

  ${noiseGLSL}
  ${commonGLSL}

  void main() {
    float v = clamp(abs(vSide), 0.0, 1.0);
    // Streaks of gas that race backwards along the tail.
    float n = snoise(vec3(vT * vLen * 1.4 + uTime * uScroll, vSide * 1.6, uSeed));
    float wisp = mix(1.0, 0.45 + 0.75 * (n * 0.5 + 0.5), uWisp);

    #ifdef TAIL_DARK
      float profile = pow(1.0 - v, 0.8);
      vec3 color = uColorEnd;
      float alpha = profile * smoothstep(0.0, 0.6, vT) * wisp;
    #else
      float profile = pow(1.0 - v, max(uSharp, 0.05));
      vec3 color = vT < 0.5
        ? mix(uColorEnd, uColorMid, vT * 2.0)
        : mix(uColorMid, uColorHead, (vT - 0.5) * 2.0);
      color = mix(color, uColorHead, pow(profile, 4.0) * vT);
      float alpha = profile * pow(vT, 1.3) * wisp;
    #endif

    alpha *= uOpacity;
    vec2 screenUV = gl_FragCoord.xy / uResolution;
    alpha *= softFade(uSceneDepth, screenUV, vViewZ, uCameraNear, uCameraFar, uSoftFade);
    if (alpha < 0.003) discard;

    #ifdef TAIL_DARK
      gl_FragColor = vec4(color, alpha);
    #else
      gl_FragColor = vec4(color * uIntensity * uGlobalGlow, alpha);
    #endif
  }
`;

/**
 * The comet tail. `dark` builds the wake drawn under the hot streak.
 */
export function createAstralTailMaterial({ dark = false } = {}) {
  return new ShaderMaterial({
    defines: dark ? { TAIL_DARK: '' } : {},
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: dark ? NormalBlending : AdditiveBlending,
    side: DoubleSide,
    toneMapped: false,
    uniforms: sharedUniforms({
      uHead: { value: new Vector3() },
      uTail: { value: new Vector3() },
      uWidth: { value: 0.25 },
      uWidthEnd: { value: 0.2 },
      uWidthCurve: { value: 1 },
      uSway: { value: 0 },
      uScroll: { value: 4 },
      uSeed: { value: 0 },
      uColorHead: { value: new Color(1, 1, 1) },
      uColorMid: { value: new Color(0.5, 0.3, 1) },
      uColorEnd: { value: new Color(0.2, 0.1, 0.6) },
      uSharp: { value: 1.5 },
      uWisp: { value: 0.5 },
      uIntensity: { value: 1 },
      uOpacity: { value: 0 },
      uSoftFade: { value: 0.4 }
    }),
    vertexShader: TAIL_VERTEX,
    fragmentShader: TAIL_FRAGMENT
  });
}

/**
 * The strip the tail is drawn on: `segments` steps from the far end (x = 0) to
 * the head (x = 1), two vertices across (y = ±1). The vertex shader places it.
 */
export function createAstralTailGeometry(segments = 40) {
  const count = (segments + 1) * 2;
  const position = new Float32Array(count * 3);
  const index = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    position.set([t, -1, 0, t, 1, 0], i * 6);
    if (i < segments) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.boundingSphere = new Sphere(new Vector3(), 1e4);
  return geometry;
}
