import * as THREE from 'three';
import { FALLS } from './data';
import { applyPbr, mulberry32 } from './sceneUtil';

/**
 * The falls, made the way they are asked for: nothing is modelled.
 *
 *   the rock wall   one block, pushed in and out by noise into ledges, bulges and cracks, darker where it is wet
 *                   and green with moss on everything that faces the sky. It comes first: the water hangs on it.
 *   the curtain     ONE curved sheet close against the rock. White streaks run down it from top to bottom; its
 *                   sides thin away to nothing, so it has no edge.
 *   the mist        EIGHT soft sheets at its foot, always facing the eye, each turning slowly and swelling and
 *                   shrinking out of step with the others.
 *
 * The pool under it is the lake's own surface (PondWater), which is told where the water lands and makes foam
 * there; and the sound is in audio.ts, louder the nearer Meshy stands.
 */

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
`;

/** Smooth noise in three dimensions, for shaping the rock. */
function noise3(x: number, y: number, z: number): number {
  const h = (i: number, j: number, k: number) => {
    const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const s = (t: number) => t * t * (3 - 2 * t);
  const [fx, fy, fz] = [s(x - ix), s(y - iy), s(z - iz)];
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(
    mix(mix(h(ix, iy, iz), h(ix + 1, iy, iz), fx), mix(h(ix, iy + 1, iz), h(ix + 1, iy + 1, iz), fx), fy),
    mix(mix(h(ix, iy, iz + 1), h(ix + 1, iy, iz + 1), fx), mix(h(ix, iy + 1, iz + 1), h(ix + 1, iy + 1, iz + 1), fx), fy),
    fz,
  );
}

/**
 * The rock wall, standing at the origin: its face looks down -x, it is `width` across (along z), `height` high and
 * `depth` thick. `wetHalf` is half the width of the dark wet stripe down the middle of its face, where the water runs.
 */
export function rockWall(width: number, height: number, depth: number, wetHalf: number): THREE.Mesh {
  const geo = new THREE.BoxGeometry(depth, height, width, 10, 44, 34);
  geo.translate(depth / 2, height / 2, 0);
  const p = geo.getAttribute('position');
  const colour = new Float32Array(p.count * 3);
  const rock = new THREE.Color();
  const moss = new THREE.Color(FALLS.wall.moss);
  const v = new THREE.Vector3();
  // shape first, colour after (the colour depends on which way the finished surface faces)
  const crackAt = (y: number, z: number) => {
    // a few long cracks running up the face, wandering as they go
    const wander = (noise3(0, y * 0.25, 7) - 0.5) * 2.4;
    const cell = (z + wander + width) / 2.3;
    const near = Math.abs(cell - Math.round(cell)) * 2.3;
    return Math.max(0, 1 - near / 0.22) * (0.5 + 0.5 * noise3(Math.round(cell) * 3.1, y * 0.4, 2));
  };
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const up = v.y / height;
    // big bulges, smaller lumps, and ledges that step it back as it rises
    const lump = (noise3(v.x * 0.35 + 3, v.y * 0.3, v.z * 0.35) - 0.5) * 1.5 + (noise3(v.x * 1.1, v.y * 0.9 + 9, v.z * 1.1) - 0.5) * 0.55 + (noise3(v.x * 2.9, v.y * 2.6, v.z * 2.9 + 5) - 0.5) * 0.18;
    const ledge = (Math.floor(up * 5 + noise3(0, 3, v.z * 0.4) * 0.8) / 5) * FALLS.wall.lean;
    const crack = crackAt(v.y, v.z);
    const front = v.x < depth * 0.5;
    // out from the block's own middle line, so the face, the back and the two ends all swell and pinch
    const fromAxisZ = v.z / (width / 2);
    const fromAxisX = (v.x - depth / 2) / (depth / 2);
    v.x += fromAxisX * lump * 0.9 + (front ? ledge + crack * 0.45 : -ledge * 0.3);
    v.z += fromAxisZ * (lump * 0.8 - up * 0.5);
    // the top is broken, not a level line; the foot runs into the ground
    if (up > 0.96) v.y += (noise3(v.x * 0.5 + 20, 0, v.z * 0.5) - 0.4) * 1.6;
    if (up < 0.02) v.y -= 1.2;
    p.setXYZ(i, v.x, v.y, v.z);
    colour[i * 3] = crack;
  }
  geo.computeVertexNormals();
  const n = geo.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const crack = colour[i * 3];
    const tone = 0.62 + 0.38 * noise3(v.x * 0.8, v.y * 0.5, v.z * 0.8) - crack * 0.45;
    rock.setHex(FALLS.wall.rock).multiplyScalar(tone);
    // wet and dark where the water runs down the face
    const wet = wetHalf > 0 && v.x < depth * 0.6 ? Math.max(0, 1 - Math.abs(v.z) / (wetHalf * 1.5)) : 0;
    rock.multiplyScalar(1 - 0.38 * wet);
    // moss on whatever faces the sky, in patches on the face lower down, and thick along the top
    const sky = Math.max(0, n.getY(i));
    const patch = Math.max(0, noise3(v.x * 0.6 + 40, v.y * 0.45, v.z * 0.6) - 0.52) * 2.2;
    const green = Math.min(1, sky * 1.5 + patch * (1 - wet * 0.5) + Math.max(0, (v.y - height * 0.9) / (height * 0.1)) * 0.8) * (1 - crack * 0.6);
    rock.lerp(moss, green * FALLS.wall.mossy);
    colour.set([rock.r, rock.g, rock.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  const mesh = new THREE.Mesh(geo, applyPbr(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.96 }), 'rock', 2.2, 3));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'falls:rockWall';
  return mesh;
}

/** Vines hung from the wall's top down its face: ribbons of leaf, to be drawn with a leaf-spray material that takes vertex colours. */
export function vines(width: number, height: number, wetHalf: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const V = FALLS.vines;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const deep = new THREE.Color(V.colours[0]);
  const lit = new THREE.Color(V.colours[1]);
  const c = new THREE.Color();
  for (let made = 0, tries = 0; made < V.count && tries < V.count * 20; tries++) {
    const z = (rand() - 0.5) * width * 0.9;
    // not down the middle, where the water falls
    if (Math.abs(z) < wetHalf + 0.5) continue;
    made++;
    const top = height * (0.82 + 0.2 * rand());
    const length = V.length[0] + (V.length[1] - V.length[0]) * rand();
    const wide = V.width * (0.7 + 0.6 * rand());
    const tone = rand();
    const base = pos.length / 3;
    const rows = 7;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      // it hangs a little clear of the rock and wanders sideways as it falls
      const out = -0.35 - 0.25 * Math.sin(t * Math.PI) - t * FALLS.wall.lean * 0.6;
      const drift = Math.sin(t * 5 + tone * 9) * 0.22;
      for (const side of [-0.5, 0.5]) {
        pos.push(out, top - length * t, z + drift + side * wide * (1 - t * 0.4));
        nor.push(-0.85, 0.5, 0);
        uv.push(side + 0.5, (t * length) / (wide * 1.6));
        c.copy(deep).lerp(lit, (0.3 + 0.7 * tone) * (1 - t * 0.35));
        col.push(c.r, c.g, c.b);
      }
      if (j < rows) {
        const o = base + j * 2;
        index.push(o, o + 2, o + 1, o + 1, o + 2, o + 3, o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

/**
 * A falling sheet of water, standing at the origin and looking down -x: ONE plane, curved (it bows out across
 * its width and leans away from the rock as it drops), `width` across, falling from `top` to `foot`.
 */
export function curtain(time: { value: number }, width: number, top: number, foot: number, speed: number, shape: { off: number; bow: number; throw: number } = FALLS.curtain): THREE.Mesh {
  const C = { ...FALLS.curtain, ...shape };
  const drop = top - foot;
  const geo = new THREE.PlaneGeometry(width, drop, 12, 28);
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const across = p.getX(i) / (width / 2); // -1..1
    const down = 0.5 - p.getY(i) / drop; // 0 at the lip, 1 at the foot
    // z in the plane's own space becomes "out from the rock": bowed across, and thrown clear as it falls
    const out = C.off + C.bow * (1 - across * across) + C.throw * down * down;
    p.setXYZ(i, -out, p.getY(i) + (top + foot) / 2, p.getX(i));
  }
  geo.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uDrop: { value: drop }, uSpeed: { value: speed }, uOpacity: { value: C.opacity }, uWidth: { value: width }, uDense: { value: FALLS.curtain.dense } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uDrop, uSpeed, uOpacity, uWidth, uDense;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        // metres fallen at this point, less the metres the water has fallen since the clock began: so the picture runs down at uSpeed
        float fallen = (1.0 - vUv.y) * uDrop;
        float run = fallen - uTime * uSpeed;
        // white streaks, long down the fall and narrow across it, at three sizes; the water speeds up, so they stretch lower down
        float stretch = 1.0 + fallen * 0.08;
        // (measured in metres across, so a wide fall has more streaks, not fatter ones)
        float across = vUv.x * uWidth * uDense;
        float streak = noise(vec2(across * 2.6, run * 0.55 / stretch)) * 0.42 + noise(vec2(across * 6.5 + 4.0, run * 1.3 / stretch)) * 0.33 + noise(vec2(across * 15.0, run * 2.6)) * 0.25;
        // the sides thin away to nothing: no edge, and a ragged one
        float side = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float edge = smoothstep(0.0, 0.3, side + (noise(vec2(run * 0.4, vUv.x * 3.0)) - 0.5) * 0.2);
        // thin where it leaves the lip, and breaking up into spray at the foot
        float lip = smoothstep(0.0, 0.04, 1.0 - vUv.y);
        float foot = 1.0 - smoothstep(0.88, 1.0, 1.0 - vUv.y) * 0.4;
        // a heavy fall: white almost everywhere, with only thin darker runs between the streaks
        float body = smoothstep(0.12, 0.6, streak);
        vec3 col = mix(vec3(0.66, 0.83, 0.92), vec3(1.0), body);
        float alpha = (0.55 + 0.45 * body) * edge * lip * foot * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  mesh.name = 'falls:curtain';
  return mesh;
}

/** The mist at the foot of a fall: `FALLS.mist.sheets` soft sheets in one draw, each turning and breathing on its own. */
export function mist(time: { value: number }, width: number, seed: number, scale = 1): THREE.InstancedMesh {
  const M = FALLS.mist;
  const rand = mulberry32(seed);
  const geo = new THREE.PlaneGeometry(1, 1);
  const where = new Float32Array(M.sheets * 4);
  const how = new Float32Array(M.sheets * 4);
  for (let i = 0; i < M.sheets; i++) {
    // spread along the foot of the fall and a little out from it, some higher than others
    where.set([-(0.3 + rand() * M.out), 0.3 + rand() * M.up, (rand() - 0.5) * width * 1.3, M.size[0] + rand() * (M.size[1] - M.size[0])], i * 4);
    how.set([rand() * 6.2832, (0.08 + rand() * 0.14) * (rand() < 0.5 ? 1 : -1), 0.35 + rand() * 0.5, rand() * 6.2832], i * 4);
  }
  geo.setAttribute('aWhere', new THREE.InstancedBufferAttribute(where, 4));
  geo.setAttribute('aHow', new THREE.InstancedBufferAttribute(how, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uOpacity: { value: M.opacity }, uRise: { value: new THREE.Vector2(M.rise, M.riseRate) }, uScale: { value: scale } },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec4 aWhere;   // x, y, z of its middle; its size
      attribute vec4 aHow;     // turn at the start, turns a second, breaths a second, where in its breath
      uniform float uTime, uScale;
      uniform vec2 uRise;
      varying vec2 vUv;
      varying float vBreath;
      void main() {
        vUv = uv;
        // growing and shrinking...
        float breath = 0.5 + 0.5 * sin(uTime * aHow.z + aHow.w);
        // ...and drifting upward: each rises from the water, thins, and begins again below
        float life = fract(uTime * uRise.y * (0.7 + 0.6 * fract(aHow.w * 3.7)) + aHow.w);
        vBreath = breath * (1.0 - life * life) * smoothstep(0.0, 0.12, life);
        // (its place is scaled with whatever it stands in; its own size has to be scaled by hand, being set in the eye's space)
        float size = aWhere.w * uScale * (0.7 + 0.6 * breath);
        size *= 0.75 + 0.6 * fract(uTime * 0.0 + aHow.w);
        // turning slowly in its own plane, which always faces the eye
        float turn = aHow.x + uTime * aHow.y;
        vec2 corner = vec2(position.x * cos(turn) - position.y * sin(turn), position.x * sin(turn) + position.y * cos(turn)) * size;
        vec4 middle = modelViewMatrix * vec4(aWhere.xyz + vec3(0.0, life * uRise.x, 0.0), 1.0);
        middle.xy += corner;
        gl_Position = projectionMatrix * middle;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uOpacity;
      varying vec2 vUv;
      varying float vBreath;
      ${NOISE}
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        // soft to nothing at its rim, and uneven inside: a puff, not a disc
        float puff = smoothstep(1.0, 0.15, d) * (0.55 + 0.45 * noise(vUv * 3.5 + vec2(uTime * 0.12, -uTime * 0.2)));
        gl_FragColor = vec4(vec3(0.97, 0.99, 1.0), puff * uOpacity * vBreath);
      }
    `,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, M.sheets);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.name = 'falls:mist';
  return mesh;
}

/**
 * A rainbow in the mist: one sheet that faces the eye, with an arc of the spectrum drawn on it. It shows when the
 * sun is behind whoever is looking (as a rainbow does) and fades as they walk round to the side.
 */
export function rainbow(sun: THREE.Vector3, scale = 1): THREE.Mesh {
  const R = FALLS.rainbow;
  const toSun = new THREE.Vector2(sun.x, sun.z).normalize();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSize: { value: new THREE.Vector2(R.width * scale, R.height * scale) }, uStrength: { value: 0 } },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform vec2 uSize;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 middle = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        middle.xy += position.xy * uSize;
        gl_Position = projectionMatrix * middle;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uStrength;
      varying vec2 vUv;
      vec3 spectrum(float t) {
        // red on the outside of the bow, violet on the inside
        return clamp(vec3(abs(t * 6.0 - 3.0) - 1.0, 2.0 - abs(t * 6.0 - 2.0), 2.0 - abs(t * 6.0 - 4.0)), 0.0, 1.0);
      }
      void main() {
        // an arc about a point below the sheet's foot
        vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y + 0.35);
        float d = length(p * vec2(0.9, 1.0));
        // a narrow bow, soft at both edges
        float band = smoothstep(0.98, 1.03, d) * (1.0 - smoothstep(1.1, 1.16, d));
        float t = clamp((1.15 - d) / 0.16, 0.0, 1.0);
        // strongest low in the mist, gone at the sheet's edges
        float fade = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y)) * smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
        gl_FragColor = vec4(spectrum(t * 0.8) * band * fade * uStrength, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.name = 'falls:rainbow';
  const at = new THREE.Vector3();
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    // how squarely the sun is behind the eye, looking at the mist
    mesh.getWorldPosition(at);
    const look = new THREE.Vector2(at.x - camera.position.x, at.z - camera.position.z).normalize();
    // (and it is something seen across the water: it fades out as the eye comes right up to the mist)
    const far = Math.hypot(at.x - camera.position.x, at.z - camera.position.z);
    mat.uniforms.uStrength.value = R.strength * Math.max(0, Math.min(1, (-look.dot(toSun) - 0.25) / 0.5)) * Math.max(0, Math.min(1, (far - R.nearest) / 6));
  };
  return mesh;
}
