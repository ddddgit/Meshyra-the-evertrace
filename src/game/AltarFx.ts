import * as THREE from 'three';
import { ELEMENT_ALTAR } from './data';
import { NOISE, coals, embers, flameSheet, splashes, stream, waterSheet } from './YardFx';
import { mulberry32 } from './sceneUtil';
import type { AltarElement } from './ElementAltar';

/**
 * The five-element altar's elements alive (ELEMENT_ALTAR.fx): water swirling in rings round the driftwood and
 * pouring down it into a pool, flames and sparks in the charred stump, lightning crackling over the purple shard,
 * glints flashing on the ice crystals with cold mist spilling from their foot over white rime, bubbles rising out of
 * the poison and bursting in a low green mist.
 *
 * Each element's effects are drawn in its own space: the foot of the element on the boards, y up, its front (+z)
 * toward the deck's middle. One clock drives everything but the lightning, whose bolts are laid anew each time one
 * strikes.
 */

// ------------------------------------------------------------------------------------------------ water

/**
 * A ring of water, `radius` round, flowing: `arcs` of water chase each other round it, each thickest just behind
 * its head and drawn out to a thread at its tail, with gaps between. Lies flat in its own space (tilt it by turning
 * the mesh).
 */
function waterRing(time: { value: number }, radius: number, thick: number, speed: number, arcs: number, seed: number): THREE.Mesh {
  const seg = 180;
  const round = 10;
  const pos: number[] = [];
  const off: number[] = [];
  const along: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    const a = u * Math.PI * 2;
    for (let j = 0; j <= round; j++) {
      const b = (j / round) * Math.PI * 2;
      pos.push(Math.cos(a) * radius, 0, Math.sin(a) * radius);
      // the tube's cross-section: out from the ring and up
      off.push(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b));
      along.push(u, j / round);
    }
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < round; j++) {
      const a = i * (round + 1) + j;
      const b = a + round + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aOff', new THREE.Float32BufferAttribute(off, 3));
  geo.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 2));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uThick: { value: thick }, uSpeed: { value: speed }, uArcs: { value: arcs }, uSeed: { value: seed } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec3 aOff;
      attribute vec2 aAlong;
      uniform float uTime;
      uniform float uThick;
      uniform float uSpeed;
      uniform float uArcs;
      uniform float uSeed;
      varying vec2 vAlong;
      varying float vBody;
      varying vec3 vNormalW;
      varying vec3 vToEye;
      void main() {
        // where along its arc this point is: 0 its tail, 1 its head
        float s = fract(aAlong.x * uArcs - uTime * uSpeed + uSeed);
        if (uSpeed < 0.0) s = 1.0 - s;
        float body = smoothstep(0.0, 0.6, s) * smoothstep(1.0, 0.9, s);
        float thick = uThick * body * (0.85 + 0.2 * sin(aAlong.x * 47.0 - uTime * 9.0 + uSeed * 7.0));
        vec3 p = position + aOff * thick;
        // the ring wavers as it goes
        p.y += sin(aAlong.x * 12.566 + uTime * 1.3 + uSeed * 3.0) * 0.05;
        vBody = body;
        vAlong = aAlong;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * aOff);
        vToEye = normalize(cameraPosition - world.xyz);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeed;
      uniform float uSeed;
      varying vec2 vAlong;
      varying float vBody;
      varying vec3 vNormalW;
      varying vec3 vToEye;
      ${NOISE}
      void main() {
        if (vBody < 0.03) discard;
        // streaks racing round with the water
        float flow = fbm(vec2(vAlong.x * 70.0 - uTime * 8.0 * sign(uSpeed), vAlong.y * 5.0 + uSeed * 9.0));
        float rim = pow(max(1.0 - abs(dot(normalize(vNormalW), vToEye)), 0.0), 1.6);
        vec3 col = mix(vec3(0.32, 0.66, 0.95), vec3(0.93, 0.98, 1.0), clamp(smoothstep(0.45, 0.8, flow) * 0.8 + rim * 0.6, 0.0, 1.0));
        float alpha = (0.42 + 0.38 * rim + 0.25 * smoothstep(0.5, 0.8, flow)) * smoothstep(0.03, 0.25, vBody);
        gl_FragColor = vec4(col * 1.1, clamp(alpha, 0.0, 0.95));
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Drops flung off a ring of water: each leaves the ring along its way round and a little outward, and falls (the
 * fall is the world's, whatever the ring's tilt).
 */
function ringDrops(time: { value: number }, count: number, radius: number, speed: number): THREE.Points {
  const geo = new THREE.BufferGeometry();
  const rand = mulberry32(count * 13 + 5);
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = rand();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uRadius: { value: radius }, uSpeed: { value: speed } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uRadius;
      uniform float uSpeed;
      varying float vLife;
      void main() {
        float span = 0.6 + aSeed.x * 0.7;
        float t = fract(uTime / span + aSeed.y);
        vLife = t;
        float a = aSeed.z * 6.2832 + floor(uTime / span + aSeed.y) * 2.4;
        vec3 at = vec3(cos(a) * uRadius, 0.0, sin(a) * uRadius);
        vec3 along = vec3(-sin(a), 0.0, cos(a)) * sign(uSpeed);
        vec3 out_ = vec3(cos(a), 0.0, sin(a));
        vec3 v = along * (0.5 + aSeed.x * 0.9) + out_ * (0.25 + aSeed.y * 0.5) + vec3(0.0, 0.3 + aSeed.z * 0.5, 0.0);
        vec4 world = modelMatrix * vec4(at + v * t * span, 1.0);
        world.y -= 4.9 * (t * span) * (t * span);
        vec4 mv = viewMatrix * world;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.025 + 0.03 * aSeed.z) * projectionMatrix[1][1] * 720.0 / max(0.1, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float hi = smoothstep(0.22, 0.0, length(gl_PointCoord - vec2(0.38, 0.36)));
        gl_FragColor = vec4(mix(vec3(0.6, 0.82, 1.0), vec3(1.0), hi), smoothstep(0.5, 0.25, d) * (1.0 - vLife) * 0.85);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;
  return points;
}

// ------------------------------------------------------------------------------------------------ lightning

interface Bolt {
  /** When it shows until, when the next one goes, and when it next flickers into a new shape. */
  end: number;
  next: number;
  shape: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
}

/**
 * Lightning crackling over the shard: bolts between points round it (on a round `radius` out from its middle, from
 * `from` to `to` of its height), jagged, each lasting a moment and twitching into a new shape once or twice before it
 * goes. Every few seconds they all strike at once. Drawn as ribbons turned to the camera: a wide violet glow and a
 * thin white core.
 */
class Lightning {
  readonly group = new THREE.Group();
  /** How bright the last strike still is (1 as it strikes, fading). */
  flash = 0;
  private readonly bolts: Bolt[] = [];
  private readonly points = 17;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos: Float32Array;
  private readonly tan: Float32Array;
  private readonly alpha: Float32Array;
  private readonly rand = mulberry32(7717);
  private nextStrike = 2;

  constructor(private readonly height: number) {
    const T = ELEMENT_ALTAR.fx.thunder;
    const n = T.bolts * this.points * 2;
    this.pos = new Float32Array(n * 3);
    this.tan = new Float32Array(n * 3);
    this.alpha = new Float32Array(n);
    const side = new Float32Array(n);
    const idx: number[] = [];
    for (let b = 0; b < T.bolts; b++) {
      for (let i = 0; i < this.points; i++) {
        const v = (b * this.points + i) * 2;
        side[v] = -1;
        side[v + 1] = 1;
        if (i < this.points - 1) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
      this.bolts.push({ end: 0, next: this.rand() * 1.5, shape: 0, from: new THREE.Vector3(), to: new THREE.Vector3() });
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aTan', new THREE.BufferAttribute(this.tan, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    this.geo.setIndex(idx);
    const make = (width: number, colour: number, strength: number, sharp: number) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uWidth: { value: width }, uColour: { value: new THREE.Color(colour) }, uStrength: { value: strength }, uSharp: { value: sharp } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: /* glsl */ `
          attribute vec3 aTan;
          attribute float aSide;
          attribute float aAlpha;
          uniform float uWidth;
          varying float vSide;
          varying float vAlpha;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            vec3 along = normalize(mat3(modelMatrix) * aTan + vec3(1e-5));
            vec3 toEye = normalize(cameraPosition - world.xyz);
            world.xyz += normalize(cross(along, toEye) + vec3(1e-5)) * aSide * uWidth;
            vSide = aSide;
            vAlpha = aAlpha;
            gl_Position = projectionMatrix * viewMatrix * world;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColour;
          uniform float uStrength;
          uniform float uSharp;
          varying float vSide;
          varying float vAlpha;
          void main() {
            // (max: across the ribbon vSide can come out a hair past 1, and pow of a number below 0 is NaN, which the
            // bloom spread over the whole screen as a black frame, 2026-12-19; and NaN fails every test, so the
            // discard is written to catch it too)
            float k = pow(max(1.0 - abs(vSide), 0.0), uSharp) * vAlpha;
            if (!(k >= 0.004)) discard;
            gl_FragColor = vec4(uColour * k * uStrength, k);
          }
        `,
      });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 7;
      return mesh;
    };
    this.group.add(make(T.width, T.colour, 1.6, 1.6), make(T.coreWidth, T.core, 2.6, 0.8));
  }

  /** A point round the shard: on a round out from its middle, at some height. */
  private somewhere(out: THREE.Vector3): THREE.Vector3 {
    const T = ELEMENT_ALTAR.fx.thunder;
    const a = this.rand() * Math.PI * 2;
    const r = T.radius[0] + this.rand() * (T.radius[1] - T.radius[0]);
    return out.set(Math.cos(a) * r, (T.from + this.rand() * (T.to - T.from)) * this.height, Math.sin(a) * r);
  }

  /** Lay bolt `b` out afresh between its ends: halved again and again, each middle pushed aside. */
  private lay(b: number, visible: number): void {
    const bolt = this.bolts[b];
    let line = [bolt.from.clone(), bolt.to.clone()];
    const side = new THREE.Vector3();
    while (line.length < this.points) {
      const next: THREE.Vector3[] = [line[0]];
      for (let i = 1; i < line.length; i++) {
        const p = line[i - 1];
        const q = line[i];
        const len = p.distanceTo(q);
        const dir = q.clone().sub(p).normalize();
        side.set(this.rand() - 0.5, this.rand() - 0.5, this.rand() - 0.5);
        side.addScaledVector(dir, -side.dot(dir)).normalize();
        const mid = p.clone().add(q).multiplyScalar(0.5).addScaledVector(side, len * (0.18 + this.rand() * 0.22));
        // round the shard, not through it
        const r = Math.hypot(mid.x, mid.z);
        const least = ELEMENT_ALTAR.fx.thunder.radius[0] * 0.8;
        if (r < least) mid.set((mid.x / (r || 1)) * least, mid.y, (mid.z / (r || 1)) * least);
        next.push(mid, q);
      }
      line = next;
    }
    for (let i = 0; i < this.points; i++) {
      const p = line[i];
      const q = line[Math.min(this.points - 1, i + 1)];
      const o = line[Math.max(0, i - 1)];
      for (let s = 0; s < 2; s++) {
        const v = (b * this.points + i) * 2 + s;
        this.pos.set([p.x, p.y, p.z], v * 3);
        this.tan.set([q.x - o.x, q.y - o.y, q.z - o.z], v * 3);
        // brightest in its middle, a little dimmer at its ends
        this.alpha[v] = visible * (0.55 + 0.45 * Math.sin((Math.PI * i) / (this.points - 1)));
      }
    }
  }

  private hide(b: number): void {
    this.alpha.fill(0, b * this.points * 2, (b + 1) * this.points * 2);
  }

  update(time: number, dt: number): void {
    const T = ELEMENT_ALTAR.fx.thunder;
    const span = (r: [number, number]) => r[0] + this.rand() * (r[1] - r[0]);
    let changed = false;
    // every few seconds a strike: all of them at once, and a flash
    const strike = time >= this.nextStrike;
    if (strike) {
      this.nextStrike = time + span(T.strike);
      this.flash = 1;
    }
    this.flash = Math.max(0, this.flash - dt * 3.5);
    this.bolts.forEach((bolt, b) => {
      if (strike || (time >= bolt.next && time >= bolt.end)) {
        this.somewhere(bolt.from);
        this.somewhere(bolt.to);
        // (a strike reaches from the top down to the boards)
        if (strike && b < 3) {
          bolt.from.y = this.height * (0.9 + this.rand() * 0.1);
          bolt.to.y = 0.05;
        }
        bolt.end = time + span(T.last) * (strike ? 1.8 : 1);
        bolt.shape = time + 0.04 + this.rand() * 0.05;
        bolt.next = bolt.end + span(T.wait);
        this.lay(b, strike ? 1.3 : 0.8 + this.rand() * 0.4);
        changed = true;
      } else if (time < bolt.end && time >= bolt.shape) {
        // it twitches into a new shape between the same ends
        bolt.shape = time + 0.04 + this.rand() * 0.05;
        this.lay(b, 0.7 + this.rand() * 0.5);
        changed = true;
      } else if (time >= bolt.end && this.alpha[b * this.points * 2] > 0) {
        this.hide(b);
        changed = true;
      }
    });
    if (changed) {
      this.geo.attributes.position.needsUpdate = true;
      (this.geo.attributes.aTan as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}

/** A soft round of added light lying on the boards. */
function lightPool(radius: number, colour: number): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColour: { value: new THREE.Color(colour) }, uStrength: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColour;
      uniform float uStrength;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float k = smoothstep(1.0, 0.0, d) * uStrength;
        gl_FragColor = vec4(uColour * k, k);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2).rotateX(-Math.PI / 2), mat);
  mesh.renderOrder = 3;
  return mesh;
}

// ------------------------------------------------------------------------------------------------ poison

/**
 * Bubbles rising out of the poison's pool: each comes up somewhere new in the pool, swells as it rises (a few only
 * just clear the surface), wobbles, and bursts. Green, one in five purple; they glow a little.
 */
function bubbles(time: { value: number }, count: number, pool: number, rise: [number, number], size: [number, number]): THREE.Points {
  const geo = new THREE.BufferGeometry();
  const rand = mulberry32(count * 7 + 11);
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = rand();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uPool: { value: pool }, uRise: { value: new THREE.Vector2(...rise) }, uSize: { value: new THREE.Vector2(...size) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPool;
      uniform vec2 uRise;
      uniform vec2 uSize;
      varying float vPop;
      varying float vPurple;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        float span = 1.8 + aSeed.x * 2.6;
        float k = uTime / span + aSeed.y;
        float t = fract(k);
        float round_ = floor(k);
        // a new place in the pool each time round
        float a = hash(round_ * 12.9898 + aSeed.z * 78.233) * 6.2832;
        float r = uPool * sqrt(hash(round_ * 39.3468 + aSeed.x * 11.135));
        // most only just clear the surface; some rise high
        float high = pow(aSeed.z, 2.2);
        float rise = mix(uRise.x, uRise.y, high);
        float pop = smoothstep(0.88, 1.0, t);
        vec3 p = vec3(cos(a) * r, 0.03 + rise * t * (0.4 + 0.6 * t), sin(a) * r);
        p.x += sin(t * 9.0 + aSeed.x * 30.0) * 0.03 * high;
        p.z += cos(t * 7.0 + aSeed.y * 30.0) * 0.03 * high;
        float s = mix(uSize.x, uSize.y, aSeed.x) * smoothstep(0.0, 0.3, t) * (1.0 + pop * 0.7);
        vPop = pop;
        vPurple = step(0.8, hash(aSeed.y * 91.7));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = s * projectionMatrix[1][1] * 720.0 / max(0.1, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vPop;
      varying float vPurple;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        // a thin bright skin, a faint inside, a glint up on one side
        float skin = smoothstep(0.62, 0.93, d) * (1.0 - smoothstep(0.93, 1.0, d));
        float glint = smoothstep(0.3, 0.0, length(c - vec2(-0.17, -0.17)));
        vec3 tint = mix(vec3(0.55, 1.0, 0.22), vec3(0.78, 0.4, 1.0), vPurple);
        float a = (skin * 0.9 + 0.12 + glint * 0.7) * (1.0 - vPop);
        gl_FragColor = vec4((tint * (skin + 0.15) + vec3(glint) * 0.8) * a, a);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}

/**
 * `count` wisps of low mist as squares lying flat over the ground: each has its corners (-1..1) and three random
 * numbers of its own. (They were puffs turned to the camera, as points and then as upright squares: low as they are,
 * each one's lower part went into the ground, which cut it off along a straight line, and the mist showed as
 * hard-edged rectangles. Lying flat, a wisp never meets the ground.)
 */
function puffQuads(count: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const corners = [-1, -1, 1, -1, 1, 1, -1, 1];
  const corner = new Float32Array(count * 8);
  const seeds = new Float32Array(count * 12);
  const idx: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = [rand(), rand(), rand()];
    for (let k = 0; k < 4; k++) {
      corner.set([corners[k * 2], corners[k * 2 + 1]], (i * 4 + k) * 2);
      seeds.set(s, (i * 4 + k) * 3);
    }
    const b = i * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 12), 3));
  geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geo.setIndex(idx);
  return geo;
}

/** A low green mist drifting round the poison: big soft puffs, slowly turning and breathing. */
function mist(time: { value: number }, count: number, pool: number): THREE.Mesh {
  const geo = puffQuads(count, count * 3 + 29);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uPool: { value: pool } },
    transparent: true,
    depthWrite: false,
    // (lying flat: seen from above or, low down, from under its edge)
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      attribute vec2 aCorner;
      uniform float uTime;
      uniform float uPool;
      varying float vBreath;
      varying vec2 vCorner;
      varying float vSeed;
      void main() {
        float a = aSeed.x * 6.2832 + uTime * (0.05 + aSeed.y * 0.06) * (aSeed.z > 0.5 ? 1.0 : -1.0);
        float r = uPool * (0.5 + aSeed.y * 0.9);
        vec3 p = vec3(cos(a) * r, 0.25 + aSeed.z * 0.55 + sin(uTime * 0.4 + aSeed.x * 9.0) * 0.08, sin(a) * r);
        vBreath = 0.6 + 0.4 * sin(uTime * 0.5 + aSeed.y * 20.0);
        vCorner = aCorner;
        vSeed = aSeed.y;
        // lying flat, turning slowly, low over the ground
        float turn = aSeed.x * 6.2832 + uTime * 0.04;
        vec2 c = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * aCorner * (0.8 + aSeed.z * 0.6);
        p.xz += c;
        p.y = 0.06 + aSeed.z * 0.4;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying float vBreath;
      varying vec2 vCorner;
      varying float vSeed;
      ${NOISE}
      void main() {
        float d = length(vCorner);
        if (d > 1.0) discard;
        // a wisp: thin and torn, not a disc
        float n = fbm(vCorner * 1.6 + vSeed * 17.0 + vec2(uTime * 0.05, -uTime * 0.03));
        float a = pow(1.0 - d, 1.4) * smoothstep(0.3, 0.75, n) * 0.22 * vBreath;
        gl_FragColor = vec4(0.55, 0.85, 0.35, a);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

// ------------------------------------------------------------------------------------------------ frost

/**
 * Glints over the ice: each sits at its own place on the crystals and flashes now and then, a sharp four-pointed
 * star that is there and gone; between flashes it is a faint pale speck.
 */
function sparkles(time: { value: number }, count: number, radius: [number, number], from: number, to: number): THREE.Points {
  const rand = mulberry32(count * 17 + 3);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    // (more of them low, where the crystals are widest)
    const h = from + Math.pow(rand(), 1.4) * (to - from);
    const r = (radius[0] + rand() * (radius[1] - radius[0])) * (1.05 - h * 0.7);
    pos.set([Math.cos(a) * r, h, Math.sin(a) * r], i * 3);
    seed.set([rand(), rand(), rand()], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uHeight: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uHeight;
      varying float vFlash;
      varying float vTurn;
      void main() {
        // a sharp flash once in a while, each in its own time
        float beat = sin(uTime * (0.8 + aSeed.x * 1.6) + aSeed.y * 40.0);
        vFlash = pow(max(beat, 0.0), 12.0);
        vTurn = aSeed.z * 1.57;
        vec4 mv = modelViewMatrix * vec4(position.x, position.y * uHeight, position.z, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.05 + 0.22 * vFlash) * (0.7 + aSeed.z * 0.6) * projectionMatrix[1][1] * 720.0 / max(0.1, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vFlash;
      varying float vTurn;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float s = sin(vTurn), co = cos(vTurn);
        c = vec2(c.x * co - c.y * s, c.x * s + c.y * co);
        float d = length(c);
        // a bright point with four thin rays
        float core = smoothstep(0.16, 0.0, d);
        float rays = (smoothstep(0.05, 0.0, abs(c.x)) + smoothstep(0.05, 0.0, abs(c.y))) * smoothstep(0.5, 0.0, d);
        float k = core * (0.25 + vFlash) + rays * vFlash;
        if (k < 0.01) discard;
        gl_FragColor = vec4(vec3(0.82, 0.93, 1.0) * k * 2.2, k);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 7;
  return points;
}

/** Specks of ice in the cold air round the crystals: drifting slowly round and down, glinting as they turn. */
function flecks(time: { value: number }, count: number, radius: number, height: number): THREE.Points {
  const geo = new THREE.BufferGeometry();
  const rand = mulberry32(count * 5 + 21);
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = rand();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uRadius: { value: radius }, uHeight: { value: height } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uRadius;
      uniform float uHeight;
      varying float vGlint;
      varying float vLife;
      void main() {
        float span = 5.0 + aSeed.x * 5.0;
        float t = fract(uTime / span + aSeed.y);
        vLife = t;
        float a = aSeed.z * 6.2832 + uTime * (0.15 + aSeed.x * 0.2);
        float r = uRadius * (0.4 + aSeed.y * 0.8);
        // they come down slowly from above the crystals to the boards
        vec3 p = vec3(cos(a) * r, uHeight * (1.1 - t * 1.08), sin(a) * r);
        vGlint = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (3.0 + aSeed.z * 4.0) + aSeed.x * 30.0), 6.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.018 + 0.02 * aSeed.z) * projectionMatrix[1][1] * 720.0 / max(0.1, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vGlint;
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float k = smoothstep(0.5, 0.0, d) * vGlint * smoothstep(0.0, 0.1, vLife) * smoothstep(1.0, 0.85, vLife);
        gl_FragColor = vec4(vec3(0.85, 0.95, 1.0) * k * 1.6, k);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}

/**
 * Cold mist spilling from the foot of the crystals: each puff comes out of the ice low down, rolls outward over the
 * boards as it spreads and thins, and sinks (cold air falls).
 */
function coldMist(time: { value: number }, count: number, spread: number): THREE.Mesh {
  const geo = puffQuads(count, count * 11 + 7);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uSpread: { value: spread } },
    transparent: true,
    depthWrite: false,
    // (lying flat: seen from above or, low down, from under its edge)
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      attribute vec2 aCorner;
      uniform float uTime;
      uniform float uSpread;
      varying float vLife;
      varying float vSeed;
      varying vec2 vCorner;
      void main() {
        float span = 4.5 + aSeed.x * 3.5;
        float k = uTime / span + aSeed.y;
        float t = fract(k);
        float a = aSeed.z * 6.2832 + floor(k) * 2.1 + t * 0.6;
        float r = 0.35 + uSpread * pow(t, 0.7) * (0.6 + aSeed.x * 0.5);
        vec3 p = vec3(cos(a) * r, 0.5 * (1.0 - t) * (0.6 + aSeed.y * 0.6) + 0.08, sin(a) * r);
        vLife = t;
        vSeed = aSeed.x;
        vCorner = aCorner;
        // lying flat and spreading as it rolls out, turning a little
        float turn = aSeed.y * 6.2832 + t * 0.8;
        vec2 c = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * aCorner * (0.35 + 0.9 * t) * (0.8 + aSeed.z * 0.5);
        p.xz += c;
        p.y = 0.04 + 0.3 * (1.0 - t) * (0.5 + aSeed.y * 0.6);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying float vLife;
      varying float vSeed;
      varying vec2 vCorner;
      ${NOISE}
      void main() {
        float d = length(vCorner);
        if (d > 1.0) discard;
        // (a pale haze in the dusk, not a light: dim, torn into wisps, thin where they pile up)
        float n = fbm(vCorner * 1.8 + vSeed * 23.0 + vec2(uTime * 0.06, uTime * 0.04));
        float a = pow(1.0 - d, 1.3) * smoothstep(0.28, 0.72, n) * smoothstep(0.0, 0.15, vLife) * smoothstep(1.0, 0.55, vLife) * 0.5;
        gl_FragColor = vec4(mix(vec3(0.68, 0.74, 0.8), vec3(0.78, 0.82, 0.86), vSeed), a);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

/**
 * White rime round the ice: feathery frost, thickest at the foot of the crystals, glinting. Its outline is a frost's,
 * not a ring: lobes reaching out and bays pulled in, fingers of frost creeping out along the ground, and thin
 * patches inside where the ground shows through.
 */
function rime(time: { value: number }, radius: number): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vAt;
      ${NOISE}
      void main() {
        float r = length(vAt);
        float edge = ${radius.toFixed(3)};
        vec2 dir = vAt / max(r, 1e-4);
        // lobes and bays all round, and fingers of frost reaching further out
        float lobes = fbm(dir * 1.7 + 5.3) * 0.7 + fbm(dir * 5.0 + 1.1) * 0.3;
        float reach = edge * (0.45 + 0.75 * lobes);
        float fingers = fbm(dir * 7.0 + vec2(r * 0.9, -r * 0.7) + 2.4);
        reach += smoothstep(0.55, 0.85, fingers) * edge * 0.35;
        float n = fbm(vAt * 3.0);
        float cover = smoothstep(reach, reach * 0.45, r + (n - 0.5) * 0.3);
        // thin in patches, the ground showing through; feathered in needles
        cover *= 0.5 + 0.5 * smoothstep(0.32, 0.62, fbm(vAt * 4.5 + 9.0));
        float needles = fbm(dir * 9.0 + vec2(r * 14.0));
        cover *= 0.62 + 0.38 * smoothstep(0.35, 0.7, needles);
        if (cover < 0.02) discard;
        float glint = pow(noise(vAt * 40.0 + floor(uTime * 3.0) * 7.0), 14.0) * 3.0;
        gl_FragColor = vec4(vec3(0.9, 0.95, 1.0) + glint, cover * 0.7);
      }
    `,
  });
  // (room for the fingers that reach past the radius)
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.35, 48).rotateX(-Math.PI / 2), mat);
  mesh.renderOrder = 3;
  return mesh;
}

// ------------------------------------------------------------------------------------------------ the altar

export class AltarFx {
  readonly group = new THREE.Group();
  private readonly time = { value: 0 };
  private lightning: Lightning | null = null;
  private strikeGlow: THREE.Mesh | null = null;
  private firelight: THREE.PointLight | null = null;

  /** `footAt`: what each element stands on there (the boards, or the ground). */
  constructor(elements: AltarElement[], footAt: (x: number, z: number) => number) {
    this.group.name = 'altar:fx';
    const F = ELEMENT_ALTAR.fx;
    for (const e of elements) {
      const height = ELEMENT_ALTAR.elements[e.path].height;
      const here = new THREE.Group();
      here.name = `altar:fx:${e.path}`;
      here.position.set(e.x, footAt(e.x, e.z), e.z);
      here.rotation.y = e.face;
      if (e.path === 'water') {
        F.water.rings.forEach((r, i) => {
          const tilt = new THREE.Group();
          tilt.position.y = r.height * height;
          tilt.rotation.set(r.tilt, i * 1.7, 0, 'YXZ');
          tilt.add(waterRing(this.time, r.radius, r.thick, r.speed, r.arcs, i * 0.37), ringDrops(this.time, Math.round(F.water.drops / F.water.rings.length), r.radius, r.speed));
          here.add(tilt);
        });
        // streams pouring down the driftwood into a pool on the boards
        const lands: THREE.Vector3[] = [];
        F.water.streams.forEach(([x, z, h], i) => {
          const from = new THREE.Vector3(x, h * height, z);
          const to = new THREE.Vector3(x * 2.1, 0.03, z * 2.1);
          here.add(stream(this.time, from, to, 0.035, i * 3.1));
          lands.push(to);
        });
        if (lands.length) here.add(splashes(this.time, lands, 10, 0.16));
        if (F.water.pool > 0) {
          const pool = waterSheet(this.time, F.water.pool, lands.map((p) => [p.x, p.z - F.water.poolIn] as [number, number]), 0, F.water.ragged, 7.3);
          pool.position.set(0, 0.02, F.water.poolIn);
          here.add(pool);
        }
      } else if (e.path === 'fire') {
        F.fire.flames.forEach(([x, z, w, h], i) => {
          const f = flameSheet(this.time, w, h, 0.13 + i * 0.29, i === 0 ? 1.15 : 1.25);
          f.position.set(x, 0.12, z);
          here.add(f);
        });
        here.add(embers(this.time, F.fire.embers, 0.45, height * 1.4));
        const glow = coals(this.time, F.fire.coals);
        glow.position.y = 0.03;
        here.add(glow);
        const L = F.fire.light;
        this.firelight = new THREE.PointLight(L.colour, L.strength, L.reach, 1.6);
        this.firelight.position.set(0, L.height, 0);
        here.add(this.firelight);
      } else if (e.path === 'thunder') {
        this.lightning = new Lightning(height);
        here.add(this.lightning.group);
        // (its flash on the ground only with the pools of colour: ELEMENT_ALTAR.glow.show)
        if (ELEMENT_ALTAR.glow.show) {
          this.strikeGlow = lightPool(2.4, F.thunder.colour);
          this.strikeGlow.position.y = 0.04;
          here.add(this.strikeGlow);
        }
      } else if (e.path === 'frost') {
        const R = F.frost;
        const glints = sparkles(this.time, R.sparkles, R.radius, R.from, R.to);
        (glints.material as THREE.ShaderMaterial).uniforms.uHeight.value = height;
        here.add(glints, flecks(this.time, R.flecks, R.radius[1] * 1.2, height), coldMist(this.time, R.mist, R.spread));
        if (R.rime > 0) {
          const frost = rime(this.time, R.rime);
          frost.position.y = 0.025;
          here.add(frost);
        }
      } else if (e.path === 'poison') {
        here.add(bubbles(this.time, F.poison.bubbles, F.poison.pool, F.poison.rise, F.poison.size), mist(this.time, F.poison.mist, F.poison.pool));
      }
      this.group.add(here);
    }
  }

  update(time: number, dt: number): void {
    this.time.value = time;
    this.lightning?.update(time, dt);
    if (this.strikeGlow && this.lightning) ((this.strikeGlow.material as THREE.ShaderMaterial).uniforms.uStrength.value = this.lightning.flash * 0.9);
    if (this.firelight) {
      const L = ELEMENT_ALTAR.fx.fire.light;
      const flicker = 0.5 * Math.sin(time * 2.3) + 0.3 * Math.sin(time * 7.1 + 1.3) + 0.2 * Math.sin(time * 13.7 + 4.1);
      this.firelight.intensity = L.strength * (1 + L.flicker * flicker);
    }
  }
}

