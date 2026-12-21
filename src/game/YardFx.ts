import * as THREE from 'three';
import { YARD_FX } from './data';

/**
 * The moving parts of the courtyard: the campfire's flame, embers and light, the fountain's falling water,
 * ripples and splashes, and the altar's floating crystal. The models come with a flame and with streams sculpted in place and frozen; those
 * are cut out when the models load (`cutFrozen`) and these take their place.
 *
 * Everything is drawn in the model's own space (origin on the ground under the model's middle, y up), so the
 * group is simply added to the model. One clock drives all of it: `update(time)`.
 */

export const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
    return v;
  }
`;

/**
 * Drop the triangles of a model that `frozen` says belong to a frozen flame or stream.
 * `frozen(x, y, z)` is asked about each corner, in the model's own space; a triangle goes when `corners` of its
 * corners are in (2 by default; 1 also takes the long triangles that only reach into it, which otherwise stay behind
 * as jagged teeth).
 */
export function cutFrozen(model: THREE.Object3D, frozen: (x: number, y: number, z: number) => boolean, corners = 2): number {
  let cut = 0;
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const v = new THREE.Vector3();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry.index) return;
    const pos = mesh.geometry.getAttribute('position');
    const toModel = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    const inside = new Uint8Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toModel);
      inside[i] = frozen(v.x, v.y, v.z) ? 1 : 0;
    }
    const index = mesh.geometry.index.array;
    const kept: number[] = [];
    for (let i = 0; i < index.length; i += 3) {
      // after the model was reduced a frozen stream is a few long triangles: two corners inside is enough
      if (inside[index[i]] + inside[index[i + 1]] + inside[index[i + 2]] >= corners) cut++;
      else kept.push(index[i], index[i + 1], index[i + 2]);
    }
    mesh.geometry.setIndex(kept);
  });
  return cut;
}

/** The frozen flame of the campfire model: everything over the logs, above the middle of the fire ring. */
export function frozenFlame(x: number, y: number, z: number): boolean {
  const f = YARD_FX.fire;
  return y > f.cutAbove && Math.hypot(x - f.at[0], z - f.at[2]) < f.cutRadius;
}

/** The frozen streams of the fountain model: what hangs in the air between the upper bowl and the basin. */
export function frozenStreams(x: number, y: number, z: number): boolean {
  const r = Math.hypot(x, z);
  // (what hangs in the air between one tier's lip and the water below it: rings measured on the model)
  return YARD_FX.water.cut.some((c) => y > c.from && y < c.to && r > c.inner && r < c.outer);
}

// ------------------------------------------------------------------------------------------------ fire

/** A sheet of flame that turns about the upright to face the camera. */
export function flameSheet(time: { value: number }, width: number, height: number, seed: number, strength: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(1, 1, 1, 12);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uSize: { value: new THREE.Vector2(width, height) }, uSeed: { value: seed }, uStrength: { value: strength } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    vertexShader: /* glsl */ `
      uniform vec2 uSize;
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 base = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec2 toEye = normalize(cameraPosition.xz - base.xz);
        vec3 right = vec3(toEye.y, 0.0, -toEye.x);
        // the flame leans and whips more the higher it is
        float sway = (sin(uTime * 3.1 + uSeed * 9.0 + position.y * 4.0) * 0.06 + sin(uTime * 7.3 + uSeed * 4.0) * 0.03) * position.y * position.y;
        vec3 world = base + right * (position.x * uSize.x + sway) + vec3(0.0, position.y * uSize.y, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      uniform float uStrength;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        vec2 p = vec2(vUv.x - 0.5, vUv.y);
        // noise that climbs; faster and finer toward the tip
        float n = fbm(vec2(p.x * 3.2 + uSeed * 13.0, p.y * 2.6 - uTime * 1.9)) * 0.65 + fbm(vec2(p.x * 7.0 - uSeed * 5.0, p.y * 5.5 - uTime * 3.4)) * 0.35;
        // a teardrop: wide at the foot, pinched to a tip that the noise tears apart
        float width = mix(0.42, 0.0, pow(p.y, 0.6)) * (0.7 + 0.7 * n);
        float body = smoothstep(width, width * 0.25, abs(p.x + (n - 0.5) * 0.22 * p.y));
        float tip = smoothstep(1.0, 0.35, p.y + (0.5 - n) * 0.55) * smoothstep(0.98, 0.72, p.y);
        float foot = smoothstep(0.0, 0.08, p.y);
        float heat = body * tip * foot;
        heat *= 0.55 + 0.9 * n;
        if (heat < 0.02) discard;
        // white-yellow at the heart, orange, then deep red at the fraying edge
        vec3 col = mix(vec3(0.75, 0.08, 0.0), vec3(1.0, 0.42, 0.04), smoothstep(0.08, 0.45, heat));
        col = mix(col, vec3(1.0, 0.86, 0.45), smoothstep(0.5, 0.95, heat) * (1.0 - p.y * 0.7));
        gl_FragColor = vec4(col * heat * uStrength, heat);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}

/** Sparks that lift off the fire, drift and die; each one's whole flight is worked out from the clock. */
export function embers(time: { value: number }, count: number, radius: number, rise: number): THREE.Points {
  const geo = new THREE.BufferGeometry();
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uRadius: { value: radius }, uRise: { value: rise } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uRadius;
      uniform float uRise;
      varying float vLife;
      void main() {
        float span = 1.6 + aSeed.x * 2.2;
        float t = fract(uTime / span + aSeed.y);
        vLife = t;
        float a = aSeed.z * 6.2832;
        float r = uRadius * sqrt(aSeed.x) * (1.0 + t * 1.4);
        vec3 p = vec3(cos(a) * r, 0.15 + t * uRise * (0.6 + aSeed.y * 0.6), sin(a) * r);
        p.x += sin(uTime * 2.1 + aSeed.z * 40.0 + t * 5.0) * 0.12 * t;
        p.z += cos(uTime * 1.7 + aSeed.x * 40.0 + t * 4.0) * 0.12 * t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.022 + 0.03 * aSeed.z) * (1.0 - t * 0.6) * projectionMatrix[1][1] * 720.0 / max(0.1, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.0, d) * smoothstep(0.0, 0.08, vLife) * (1.0 - vLife);
        gl_FragColor = vec4(mix(vec3(1.0, 0.75, 0.3), vec3(1.0, 0.25, 0.02), vLife) * glow * 2.2, glow);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}

/** The glow of the coals under the flame: a soft disc that breathes. */
export function coals(time: { value: number }, radius: number): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float n = fbm(vUv * 9.0 + vec2(0.0, uTime * 0.25));
        float glow = smoothstep(1.0, 0.1, d) * (0.35 + 0.65 * n) * (0.8 + 0.2 * sin(uTime * 2.3 + n * 8.0));
        gl_FragColor = vec4(vec3(1.0, 0.32, 0.05) * glow * 0.9, glow);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 24).rotateX(-Math.PI / 2), mat);
  mesh.renderOrder = 5;
  return mesh;
}

// ------------------------------------------------------------------------------------------------ water

/**
 * A sheet of water lying in a bowl: slow swell, rings spreading from where each stream lands, glints. Round, unless
 * `ragged` (0..1) pulls its edge in here and there into a natural pool's shape (lobes and bays, a seed of its own);
 * a fountain's bowls stay round.
 */
export function waterSheet(time: { value: number }, radius: number, drops: [number, number][], hole: number, ragged = 0, seed = 0): THREE.Mesh {
  const w = YARD_FX.water;
  // (up to ten places where water lands: the basin of the courtyard fountain takes ten streams)
  const points = Array.from({ length: 10 }, (_, i) => new THREE.Vector2(...(drops[i] ?? [99, 99])));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uRadius: { value: radius }, uHole: { value: hole }, uDrops: { value: points }, uDeep: { value: new THREE.Color(w.deep) }, uShallow: { value: new THREE.Color(w.shallow) }, uRagged: { value: ragged }, uSeed: { value: seed } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uRadius;
      uniform float uHole;
      uniform float uRagged;
      uniform float uSeed;
      uniform vec2 uDrops[10];
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      varying vec2 vAt;
      ${NOISE}
      void main() {
        float r = length(vAt);
        // (where the edge is, this way round: the bowl's rim, or a pool's ragged shore)
        vec2 dir = vAt / max(r, 1e-4);
        float shore = fbm(dir * 1.6 + uSeed) * 0.82 + fbm(dir * 3.8 + uSeed * 3.1) * 0.18;
        float rim = uRadius * (1.0 - uRagged * smoothstep(0.25, 0.75, shore));
        if (r > rim || r < uHole) discard;
        // rings running out from where the water lands, fading as they go
        float rings = 0.0;
        float foam = 0.0;
        for (int i = 0; i < 10; i++) {
          float d = distance(vAt, uDrops[i]);
          rings += sin(d * 34.0 - uTime * 7.5) * exp(-d * 3.2);
          foam += smoothstep(0.17, 0.02, d + (noise(vAt * 30.0 + uTime * 3.0) - 0.5) * 0.08);
        }
        // the slow swell of the whole sheet, and light caught on it
        float swell = fbm(vAt * 3.5 + vec2(uTime * 0.16, -uTime * 0.11)) + 0.5 * fbm(vAt * 8.0 - vec2(uTime * 0.23, uTime * 0.19));
        // thin bright lines where two swells cross, like light caught on small waves
        float line = abs(fbm(vAt * 6.5 + vec2(uTime * 0.21, uTime * 0.17)) - fbm(vAt * 6.5 - vec2(uTime * 0.19, -uTime * 0.13) + 31.0));
        float glint = smoothstep(0.035, 0.0, line) * 0.55 + smoothstep(0.55, 1.0, rings) * 0.5;
        vec3 col = mix(uDeep, uShallow, clamp(swell * 0.7 + rings * 0.12, 0.0, 1.0));
        col += vec3(0.8, 0.93, 0.97) * glint * 0.4;
        col = mix(col, vec3(0.93, 0.98, 1.0), clamp(foam, 0.0, 1.0) * 0.85);
        // a line of wet light against the stone
        float edge = smoothstep(rim - 0.05, rim, r) + smoothstep(uHole + 0.05, uHole, r);
        col += vec3(0.6, 0.75, 0.8) * edge * 0.25;
        gl_FragColor = vec4(col, 0.93 + 0.07 * clamp(foam + glint, 0.0, 1.0));
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 40).rotateX(-Math.PI / 2), mat);
  mesh.renderOrder = 3;
  return mesh;
}

/** One falling stream: a thin tube from a lip down to the water, streaks racing down it. */
export function stream(time: { value: number }, from: THREE.Vector3, to: THREE.Vector3, width: number, seed: number): THREE.Mesh {
  // water leaves the lip going outward and falls: a parabola in the upright plane through both ends
  const out = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
  const curve = new THREE.CatmullRomCurve3(
    Array.from({ length: 7 }, (_, i) => {
      const t = i / 6;
      return new THREE.Vector3(from.x + out.x * t, from.y + (to.y - from.y) * t * t, from.z + out.z * t);
    }),
  );
  const geo = new THREE.TubeGeometry(curve, 14, width, 7, false);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uSeed: { value: seed } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vToEye;
      void main() {
        vUv = uv;
        // the stream thickens and wavers a little as it falls
        vec3 p = position + normal * (uv.x * 0.012 + sin(uv.x * 18.0 - uTime * 11.0 + uSeed) * 0.004);
        vec4 world = modelMatrix * vec4(p, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vToEye = normalize(cameraPosition - world.xyz);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vToEye;
      ${NOISE}
      void main() {
        // streaks stretched along the fall, speeding up on the way down
        float fall = vUv.x * (1.0 + vUv.x * 0.8) * 5.0 - uTime * 4.6;
        float streak = fbm(vec2(vUv.y * 9.0 + uSeed * 7.0, fall)) * 0.7 + noise(vec2(vUv.y * 22.0, fall * 2.4)) * 0.3;
        float rim = pow(max(1.0 - abs(dot(normalize(vNormalW), vToEye)), 0.0), 1.5);
        vec3 col = mix(vec3(0.55, 0.78, 0.86), vec3(0.96, 0.99, 1.0), smoothstep(0.35, 0.8, streak) + rim * 0.5);
        float alpha = (0.38 + 0.5 * smoothstep(0.3, 0.75, streak) + rim * 0.3) * smoothstep(0.0, 0.06, vUv.x);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  return mesh;
}

/** Drops thrown up where the streams land: each hops out in a small arc, again and again. */
export function splashes(time: { value: number }, at: THREE.Vector3[], perStream: number, reach: number): THREE.Points {
  const count = at.length * perStream;
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  at.forEach((p, s) => {
    for (let i = 0; i < perStream; i++) {
      const n = (s * perStream + i) * 3;
      pos.set([p.x, p.y, p.z], n);
      seed.set([Math.random(), Math.random(), Math.random()], n);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uReach: { value: reach } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uReach;
      varying float vLife;
      void main() {
        float span = 0.35 + aSeed.x * 0.35;
        float t = fract(uTime / span + aSeed.y);
        vLife = t;
        float a = aSeed.z * 6.2832;
        float out_ = uReach * (0.3 + aSeed.x) * t;
        float up = (0.5 + aSeed.y) * uReach * 1.6 * 4.0 * t * (1.0 - t);
        vec3 p = position + vec3(cos(a) * out_, up, sin(a) * out_);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.016 + 0.02 * aSeed.z) * projectionMatrix[1][1] * 720.0 / max(0.1, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(0.92, 0.97, 1.0, smoothstep(0.5, 0.1, d) * (1.0 - vLife) * 0.9);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  return points;
}

// ------------------------------------------------------------------------------------------------ crystal

/**
 * Lift the altar's crystal out of the altar's mesh: its triangles leave the altar and become a mesh of their own
 * that shines, hung from a pivot at the crystal's middle so it can bob and turn. Returns the pivot (already added
 * to the altar), or null when the model holds no such triangles.
 */
function liftCrystal(altar: THREE.Object3D, time: { value: number }): THREE.Group | null {
  const c = YARD_FX.crystal;
  let source: THREE.Mesh | null = null;
  altar.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.index) source = o as THREE.Mesh;
  });
  const mesh = source as THREE.Mesh | null;
  if (!mesh) return null;
  const pos = mesh.geometry.getAttribute('position');
  const index = mesh.geometry.index!.array;
  const inside = (i: number) => {
    const y = pos.getY(i);
    return y > c.from && y < c.to && Math.hypot(pos.getX(i) - c.at[0], pos.getZ(i) - c.at[2]) < c.radius;
  };
  const stay: number[] = [];
  const lift: number[] = [];
  for (let i = 0; i < index.length; i += 3) (inside(index[i]) && inside(index[i + 1]) && inside(index[i + 2]) ? lift : stay).push(index[i], index[i + 1], index[i + 2]);
  if (!lift.length) return null;
  // the altar keeps the rest; the crystal shares the same corners and textures, under a material of its own
  const rest = mesh.geometry.clone();
  rest.setIndex(stay);
  const gem = mesh.geometry.clone();
  gem.setIndex(lift);
  mesh.geometry = rest;
  const base = mesh.material as THREE.MeshStandardMaterial;
  const lit = base.clone();
  lit.emissive = new THREE.Color(c.colour);
  lit.emissiveMap = base.map;
  lit.emissiveIntensity = c.shine;
  const crystal = new THREE.Mesh(gem, lit);
  crystal.name = 'yard:crystal';
  crystal.position.set(-c.at[0], -c.at[1], -c.at[2]);
  crystal.castShadow = true;

  // a soft halo that always faces the eye and breathes with the light
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      uniforms: { uTime: time, uSize: { value: c.halo }, uColour: { value: new THREE.Color(c.colour) }, uStrength: { value: c.haloStrength } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      vertexShader: /* glsl */ `
        uniform float uSize;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          mv.xy += position.xy * uSize;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColour;
        uniform float uStrength;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float glow = pow(max(0.0, 1.0 - d), 2.4) * (0.85 + 0.15 * sin(uTime * 2.1));
          // four faint rays, turning slowly
          float a = atan(vUv.y - 0.5, vUv.x - 0.5) + uTime * 0.25;
          glow += pow(max(0.0, 1.0 - d), 1.2) * pow(abs(cos(a * 2.0)), 24.0) * 0.35;
          gl_FragColor = vec4(mix(uColour, vec3(1.0), glow * 0.5) * glow * uStrength, glow);
        }
      `,
    }),
  );
  halo.name = 'yard:crystalHalo';
  halo.frustumCulled = false;
  halo.renderOrder = 6;

  const light = new THREE.PointLight(c.colour, c.light, c.reach, 1.6);
  light.name = 'yard:crystalLight';
  const pivot = new THREE.Group();
  pivot.name = 'yard:crystalPivot';
  pivot.position.set(...c.at);
  pivot.add(crystal, halo, light);
  mesh.parent!.add(pivot);
  // the pivot is the mesh's sibling: carry the mesh's own placement inside its parent, if it has any
  pivot.position.applyMatrix4(mesh.matrix);
  return pivot;
}

// ------------------------------------------------------------------------------------------------ the two

export class YardFx {
  private readonly time = { value: 0 };
  private readonly light: THREE.PointLight | null;
  private crystalPivot: THREE.Group | null = null;
  private crystalHome = 0;
  /** How awake the crystal is, 0..1: it brightens as Meshy comes near. */
  private crystalWake = 0;
  private readonly crystalAt = new THREE.Vector3();

  constructor(light: THREE.PointLight | null) {
    this.light = light;
  }

  /** Flame, embers and coal glow, to be added to the campfire model. */
  fire(): THREE.Group {
    const f = YARD_FX.fire;
    const g = new THREE.Group();
    g.name = 'yard:fire';
    g.position.set(...f.at);
    // a broad outer flame, a bright heart, and two side tongues that lick out of step with them
    g.add(flameSheet(this.time, f.width, f.height, 0.13, 1.0));
    g.add(flameSheet(this.time, f.width * 0.6, f.height * 0.72, 0.71, 1.25));
    const left = flameSheet(this.time, f.width * 0.5, f.height * 0.55, 0.37, 0.9);
    left.position.set(-f.width * 0.28, 0, f.width * 0.12);
    const right = flameSheet(this.time, f.width * 0.45, f.height * 0.5, 0.93, 0.9);
    right.position.set(f.width * 0.26, 0, -f.width * 0.15);
    g.add(left, right);
    g.add(embers(this.time, f.embers, f.width * 0.35, f.height * 2.1));
    const glow = coals(this.time, f.coals);
    glow.position.y = f.coalsDrop;
    g.add(glow);
    return g;
  }

  /** Set the altar's crystal glowing, bobbing and turning. */
  crystal(altar: THREE.Object3D): void {
    this.crystalPivot = liftCrystal(altar, this.time);
    if (this.crystalPivot) this.crystalHome = this.crystalPivot.position.y;
  }

  /** Falling streams, the two sheets of water and the splashes, to be added to the fountain model. */
  water(): THREE.Group {
    const w = YARD_FX.water;
    const g = new THREE.Group();
    g.name = 'yard:water';
    const lower: THREE.Vector3[] = [];
    const upper: THREE.Vector3[] = [];
    // a stream where each of the model's own was: from a tier's lip down to the water of the one below
    const fall = (tier: { lip: number; top: number; land: number; width: number; at: readonly number[] }, level: number, landed: THREE.Vector3[], seed: number) =>
      tier.at.forEach((deg, i) => {
        const a = (deg * Math.PI) / 180;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const to = new THREE.Vector3(c * tier.land, level, s * tier.land);
        g.add(stream(this.time, new THREE.Vector3(c * tier.lip, tier.top, s * tier.lip), to, tier.width, seed + i * 1.9));
        landed.push(to);
      });
    type Sheet = { level: number; radius: number; hole: number };
    // a fountain with a fourth sheet has it between the first tier's bowl and the top: the crown's streams land there
    const middle: Sheet | null = 'middle' in w ? (w as unknown as { middle: Sheet }).middle : null;
    const top: Sheet | null = w.top.radius > 0 ? w.top : null;
    const crownInto = middle ?? top;
    const crown: THREE.Vector3[] = [];
    fall(w.lower, w.basin.level, lower, 0);
    fall(w.upper, w.bowl.level, upper, 9);
    if (crownInto) fall(w.crown, crownInto.level, crown, 17);
    // the sheets: each rippling where its streams land
    const sheet = (s: Sheet, drops: THREE.Vector3[]) => {
      const m = waterSheet(this.time, s.radius, drops.map((p) => [p.x, p.z] as [number, number]), s.hole);
      m.position.y = s.level;
      g.add(m);
    };
    sheet(w.basin, lower);
    sheet(w.bowl, upper);
    if (middle) sheet(middle, crown);
    if (top) sheet(top, middle ? [] : crown);
    g.add(splashes(this.time, lower, w.drops, w.lower.width * 4.5));
    g.add(splashes(this.time, upper, Math.ceil(w.drops / 3), w.upper.width * 4));
    return g;
  }

  /** `near` is where Meshy stands; `dt` the seconds since the last call. */
  update(time: number, dt = 0, near: THREE.Vector3 | null = null): void {
    this.time.value = time;
    if (this.crystalPivot) {
      const c = YARD_FX.crystal;
      const swing = Math.sin((time * Math.PI * 2) / c.period);
      this.crystalPivot.position.y = this.crystalHome + swing * c.bob;
      this.crystalPivot.rotation.y = time * c.spin;
      // dark until Meshy comes near: shine, halo and light all rise together, eased so it never snaps
      const w = c.wake;
      if (near) {
        this.crystalPivot.getWorldPosition(this.crystalAt);
        const d = Math.hypot(near.x - this.crystalAt.x, near.z - this.crystalAt.z);
        const want = Math.min(1, Math.max(0, (w.far - d) / (w.far - w.near)));
        this.crystalWake += (want * want * (3 - 2 * want) - this.crystalWake) * Math.min(1, dt / w.ease);
      }
      const lift = w.rest + (w.boost - w.rest) * this.crystalWake;
      // (and a little brighter at the top of its rise)
      const light = this.crystalPivot.getObjectByName('yard:crystalLight') as THREE.PointLight;
      light.intensity = c.light * (0.85 + 0.15 * swing) * lift;
      const gem = this.crystalPivot.getObjectByName('yard:crystal') as THREE.Mesh;
      (gem.material as THREE.MeshStandardMaterial).emissiveIntensity = c.shine * lift;
      const halo = this.crystalPivot.getObjectByName('yard:crystalHalo') as THREE.Mesh;
      (halo.material as THREE.ShaderMaterial).uniforms.uStrength.value = c.haloStrength * lift;
      (halo.material as THREE.ShaderMaterial).uniforms.uSize.value = c.halo * (1 + 0.35 * this.crystalWake);
    }
    if (this.light) {
      // firelight never holds still: a slow breath with quick shivers on it
      const f = YARD_FX.fire;
      const flicker = 0.5 * Math.sin(time * 2.3) + 0.3 * Math.sin(time * 7.1 + 1.3) + 0.2 * Math.sin(time * 13.7 + 4.1);
      this.light.intensity = f.light * (1 + f.flicker * flicker);
    }
  }
}
