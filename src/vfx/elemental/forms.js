/**
 * Six more abilities with forms of their own (ours — not part of the original sandbox code).
 *
 *   blades  Orbit Blades   crescents of light swing out round the caster on two counter-turning rings, shedding sparks
 *   rain    Star Rain      streaks fall out of the sky over a marked circle, each landing in a flash, a ripple and a splash
 *   wall    Root Wall      twisted, thorned roots heave out of cracked ground in a curved wall, throwing earth and leaves
 *   orb     Skipping Orb   a ball of plasma skips down the line in shrinking hops, squashing and splashing where it lands
 *   vortex  Whirlwind      a bending funnel of torn wind travels down the line, dragging dust and leaves up round it
 *   sigil   Sigil Pillars  a hexagram burns itself into the ground, then columns of light fire from its points
 *
 * and six more again, each in a form none of the others take:
 *   chain   Chain Arc      lightning that leaps from point to point down the line, each leap a fresh jagged arc
 *   wave    Crescent Wave  an upright crescent of light thrown forward, growing taller all the way and cutting the ground
 *   well    Gravity Well   a dark sphere that drags everything round it inward on a spiral, then collapses
 *   helix   Twin Helix     two lights winding round each other down the line, bursting in a column where they meet
 *   lotus   Lotus Bloom    a bud of light that opens ring of petals after ring, then lets its petals go
 *   fan     Prism Fan      seven rays of different colours snapping open from her like a fan, each landing its own hit
 *
 * Like the originals they are drawn with small shaders rather than flat-coloured meshes: every glowing surface
 * is scrolling noise shaped by soft edges and view angle (`energy`), ground marks are drawn by one glyph shader
 * (`glyph`), and each cast owns a pool of GPU sparks (`Sparks`). They share the sandbox's light pool and camera
 * shake. Everything is built in the cast's own frame: the ground is y = 0, `dir` is the flat heading and `side`
 * its right-hand normal.
 */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh,
  Matrix4, MeshStandardMaterial, NormalBlending, OctahedronGeometry, PlaneGeometry, Points, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4,
} from 'three';

const TAU = Math.PI * 2;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const outBack = (x) => { const t = clamp01(x) - 1; return 1 + t * t * (2.7 * t + 1.7); };
/** 0 → 1 over `rise`, held, then 1 → 0 over the last `fall` seconds of `life`. */
const envelope = (age, life, rise, fall) => Math.min(ease(age / rise), ease((life - age) / fall));
/** A repeatable 0..1 number from an index, so a cast looks the same every time it is shown. */
const rnd = (i, salt = 0) => { const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return s - Math.floor(s); };

/* ------------------------------------------------------------------ shaders */

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; }
    return s;
  }
`;

/**
 * A glowing surface: noise scrolling across it picks between an edge colour and a hot core colour and tears
 * holes in it (`cut`); its outline is softened across (`softU`), toward the tail (`tail`), at the bottom and
 * the top (`softV`), and by view angle — `rim` lights only the silhouette (a shell), `core` only the middle
 * (a beam with soft sides). `bend` sways it as it rises.
 */
const ENERGY_VERT = /* glsl */ `
  uniform float uTime, uBend;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    vUv = uv;
    vec3 p = position;
    p.x += sin(p.y * 1.3 + uTime * 2.4) * uBend * p.y;
    p.z += cos(p.y * 1.1 + uTime * 1.9) * uBend * p.y;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const ENERGY_FRAG = /* glsl */ `
  uniform float uTime, uOpacity, uCut, uRim, uCore, uBoost;
  uniform vec2 uScale, uScroll;
  uniform vec4 uSoft;   // across power, tail power, bottom width, top width
  uniform vec3 uColorA, uColorB;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  ${NOISE}
  void main() {
    float n = fbm(vUv * uScale + uScroll * uTime);
    float a = smoothstep(uCut, uCut + 0.3, n);
    if (uSoft.x > 0.0) a *= pow(max(0.0, sin(3.14159 * clamp(vUv.x, 0.0, 1.0))), uSoft.x);
    if (uSoft.y > 0.0) a *= pow(1.0 - clamp(vUv.x, 0.0, 1.0), uSoft.y);
    a *= smoothstep(0.0, max(uSoft.z, 0.0001), vUv.y) * smoothstep(0.0, max(uSoft.w, 0.0001), 1.0 - vUv.y);
    float f = abs(dot(normalize(vN), normalize(vV)));
    if (uRim > 0.0) a *= pow(1.0 - f, uRim) * 1.6;
    if (uCore > 0.0) a *= pow(f, uCore);
    vec3 col = mix(uColorB, uColorA, smoothstep(0.3, 0.85, n)) * (1.0 + uBoost * n);
    gl_FragColor = vec4(col, clamp(a * uOpacity, 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

/**
 * Marks drawn on the ground, on a flat square. kind 0: a full sigil — two rings, a turning band of ticks and a
 * hexagram; 1: a targeting ring of turning dashes; 2: a soft pool of light; 3: one ripple ring; 4: cracked,
 * darkened earth. `uReveal` draws it outward from the centre.
 */
const GLYPH_FRAG = /* glsl */ `
  uniform float uTime, uOpacity, uKind, uReveal;
  uniform vec3 uColorA, uColorB;
  varying vec2 vUv;
  ${NOISE}
  float line(float d, float w) { return smoothstep(w, 0.0, abs(d)); }
  float tri(vec2 p, float rot, float size) {
    float d = -1.0;
    for (int k = 0; k < 3; k++) {
      float a = rot + float(k) * 2.0943951;
      d = max(d, dot(p, vec2(cos(a), sin(a))) - size);
    }
    return d;
  }
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p), ang = atan(p.y, p.x);
    float a = 0.0, hot = 0.0;
    if (uKind < 0.5) {
      float flick = 0.8 + 0.2 * vnoise(vec2(ang * 3.0, uTime * 6.0));
      a = line(r - 0.95, 0.018) + line(r - 0.9, 0.008) + line(r - 0.56, 0.014);
      a += line(r - 0.74, 0.045) * step(0.55, fract(ang * 24.0 / 6.2831853 + uTime * 0.35));
      a += line(tri(p, uTime * 0.25, 0.44), 0.014) + line(tri(p, uTime * 0.25 + 3.14159, 0.44), 0.014);
      a += line(tri(p, -uTime * 0.4, 0.2), 0.01);
      hot = exp(-r * 4.0) * 0.5;
      a = (a * flick + hot + exp(-r * 2.2) * 0.12) * smoothstep(uReveal, uReveal - 0.12, r);
    } else if (uKind < 1.5) {
      a = line(r - 0.95, 0.014) + line(r - 0.86, 0.04) * step(0.5, fract(ang * 16.0 / 6.2831853 - uTime * 0.5));
      a += line(r - 0.4, 0.008) * step(0.6, fract(ang * 9.0 / 6.2831853 + uTime * 0.7));
      a += exp(-r * 2.4) * 0.16 * (0.6 + 0.4 * fbm(p * 3.0 + uTime * 0.4));
      a *= smoothstep(1.0, 0.97, r);
    } else if (uKind < 2.5) {
      a = exp(-r * r * 3.2) * (0.55 + 0.45 * fbm(p * 2.6 + vec2(uTime * 0.6, -uTime * 0.4)));
      hot = a;
    } else if (uKind < 3.5) {
      float w = 0.1 * (1.0 - uReveal) + 0.02;
      a = line(r - 0.9, w) * (0.6 + 0.4 * vnoise(vec2(ang * 8.0, uTime * 3.0)));
      hot = a * 0.6;
    } else {
      float cracks = smoothstep(0.42, 0.5, fbm(p * 4.5 + 11.0)) * smoothstep(0.62, 0.5, fbm(p * 9.0));
      a = (0.55 * exp(-r * r * 2.2) + cracks * 0.5 * exp(-r * 1.6)) * smoothstep(1.0, 0.7, r);
    }
    vec3 col = mix(uColorB, uColorA, clamp(hot + a * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(a * uOpacity, 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;
const GLYPH_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** A pool of sparks moved on the GPU: each flies off, slows, falls, shrinks and cools. */
class Sparks {
  constructor(max, hot, cool, size = 0.2, gravity = 6) {
    this.max = max;
    this.cursor = 0;
    const g = new BufferGeometry();
    this.start = new BufferAttribute(new Float32Array(max * 3), 3);
    this.vel = new BufferAttribute(new Float32Array(max * 3), 3);
    this.life = new BufferAttribute(new Float32Array(max * 2).fill(-10), 2);
    g.setAttribute('position', this.start);
    g.setAttribute('aVel', this.vel);
    g.setAttribute('aLife', this.life);
    this.material = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uSize: { value: size }, uGravity: { value: gravity }, uHot: { value: new Color(hot) }, uCool: { value: new Color(cool) }, uScale: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute vec3 aVel; attribute vec2 aLife;
        uniform float uTime, uSize, uGravity, uScale;
        varying float vT;
        void main() {
          float age = uTime - aLife.x;
          vT = age / max(aLife.y, 0.001);
          float alive = step(0.0, age) * step(vT, 1.0);
          float drag = 1.8;
          vec3 p = position + aVel * (1.0 - exp(-drag * age)) / drag;
          p.y -= uGravity * age * age * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = alive * uSize * (1.0 - vT * 0.8) * uScale / max(0.1, -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uHot, uCool; varying float vT;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.0, d);
          gl_FragColor = vec4(mix(uHot, uCool, clamp(vT * 1.3, 0.0, 1.0)) * (1.0 + a), a * a * (1.0 - vT));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
  }

  /** One spark from `at` with exactly this velocity (for motion that is not an outward burst). */
  put(at, velocity, life, now) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.start.setXYZ(i, at.x, at.y, at.z);
    this.vel.setXYZ(i, velocity.x, velocity.y, velocity.z);
    this.life.setXY(i, now, life * (0.7 + Math.random() * 0.6));
    this.start.needsUpdate = this.vel.needsUpdate = this.life.needsUpdate = true;
  }

  /** Throw `n` sparks from `at`: outward at up to `speed`, lifted by `up`, living about `life` seconds. */
  emit(n, at, speed, up, life, now, spread = 0.1) {
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const a = Math.random() * TAU;
      const s = speed * (0.35 + Math.random() * 0.65);
      this.start.setXYZ(i, at.x + (Math.random() - 0.5) * spread, at.y + (Math.random() - 0.5) * spread, at.z + (Math.random() - 0.5) * spread);
      this.vel.setXYZ(i, Math.cos(a) * s, up * (0.4 + Math.random() * 0.8), Math.sin(a) * s);
      this.life.setXY(i, now, life * (0.6 + Math.random() * 0.6));
    }
    this.start.needsUpdate = this.vel.needsUpdate = this.life.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ shapes */

/**
 * A crescent: a strip that follows an arc of a unit circle, widest just behind its head and tapering to nothing
 * at the tail. u runs head → tail, v across. `upright` stands the strip on edge instead of laying it flat.
 */
function crescent(angle, width, upright, segments = 26) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const a = -u * angle;
    const w = width * Math.sin(Math.min(1, u * 7) * Math.PI / 2) * Math.pow(1 - u, 0.7);
    for (const side of [-1, 1]) {
      const r = upright ? 1 : 1 + side * w;
      pos.push(Math.cos(a) * r, upright ? side * w * 1.5 : 0, Math.sin(a) * r);
      uv.push(u, side * 0.5 + 0.5);
    }
    if (i < segments) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A tapering limb through a list of points, coloured from `from` at its foot to `to` at its tip. */
function limb(points, radii, from, to, sides = 7) {
  const pos = [], col = [], idx = [];
  const a = new Color(from), b = new Color(to), c = new Color();
  const ref = new Vector3(0.3, 0.1, 0.95).normalize();
  for (let i = 0; i < points.length; i++) {
    const t = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
    const u = new Vector3().crossVectors(t, ref).normalize();
    const w = new Vector3().crossVectors(t, u);
    c.copy(a).lerp(b, Math.pow(i / (points.length - 1), 1.6));
    for (let k = 0; k < sides; k++) {
      const an = (k / sides) * TAU + i * 0.5;      // a quarter-turn of twist per ring
      const lump = 1 + 0.16 * Math.sin(k * 2.3 + i * 1.7);
      const p = points[i].clone().addScaledVector(u, Math.cos(an) * radii[i] * lump).addScaledVector(w, Math.sin(an) * radii[i] * lump);
      pos.push(p.x, p.y, p.z);
      col.push(c.r, c.g, c.b);
    }
    if (i < points.length - 1) {
      for (let k = 0; k < sides; k++) {
        const p0 = i * sides + k, p1 = i * sides + ((k + 1) % sides);
        idx.push(p0, p1, p0 + sides, p1, p1 + sides, p0 + sides);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const GEO = {
  flat: new PlaneGeometry(2, 2),
  bladeFlat: crescent(1.9, 0.2, false),
  bladeEdge: crescent(1.6, 0.16, true),
  streak: new CylinderGeometry(0.03, 0.13, 2.6, 6, 1, true),
  ball: new SphereGeometry(1, 24, 16),
  thorn: new ConeGeometry(0.06, 0.4, 4),
  chip: new OctahedronGeometry(0.1),
  pillar: new CylinderGeometry(0.24, 0.3, 1, 18, 8, true),
  funnel: new CylinderGeometry(1, 0.16, 1, 30, 14, true),
  card: new PlaneGeometry(1, 1),
};
GEO.flat.rotateX(-Math.PI / 2);   // lies on the ground
GEO.pillar.translate(0, 0.5, 0);  // grows from its foot
GEO.funnel.translate(0, 0.5, 0);
GEO.streak.translate(0, 1.3, 0);


class Form {
  constructor(ctx) {
    this.ctx = ctx;
    this.group = new Group();
    this.age = 0;
    this.materials = [];
    this.geometries = [];
    this.light = null;
    this.isFinished = false;
  }

  /** A glowing surface (see ENERGY_FRAG). `o` overrides any of the numbers below. */
  energy(core, edge, o = {}) {
    const m = new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: o.solid ? NormalBlending : AdditiveBlending,
      vertexShader: ENERGY_VERT, fragmentShader: ENERGY_FRAG,
      uniforms: {
        uTime: { value: 0 }, uOpacity: { value: o.opacity ?? 1 }, uCut: { value: o.cut ?? -1 }, uRim: { value: o.rim ?? 0 }, uCore: { value: o.core ?? 0 },
        uBoost: { value: o.boost ?? 0.6 }, uBend: { value: o.bend ?? 0 }, uScale: { value: new Vector2(...(o.scale ?? [3, 3])) }, uScroll: { value: new Vector2(...(o.scroll ?? [0, 0])) },
        uSoft: { value: new Vector4(o.softU ?? 0, o.tail ?? 0, o.softBottom ?? 0, o.softTop ?? 0) }, uColorA: { value: new Color(core) }, uColorB: { value: new Color(edge) },
      },
    });
    this.materials.push(m);
    return m;
  }

  /** A mark on the ground (see GLYPH_FRAG), `radius` across, lying just above the ground. */
  glyph(kind, core, edge, radius, parent = this.group, dark = false) {
    const m = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: dark ? NormalBlending : AdditiveBlending, vertexShader: GLYPH_VERT, fragmentShader: GLYPH_FRAG,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 }, uKind: { value: kind }, uReveal: { value: 2 }, uColorA: { value: new Color(core) }, uColorB: { value: new Color(edge) } },
    });
    this.materials.push(m);
    const mesh = new Mesh(GEO.flat, m);
    mesh.position.y = 0.05 + this.materials.length * 0.002;
    mesh.scale.setScalar(radius);
    mesh.renderOrder = dark ? 1 : 2;
    parent.add(mesh);
    return mesh;
  }

  /** Something with a body: roots, leaves, grit. */
  solid(color, o = {}) {
    const m = new MeshStandardMaterial({ color, roughness: 0.9, ...o });
    this.materials.push(m);
    return m;
  }

  sparks(max, hot, cool, size, gravity) {
    const s = new Sparks(max, hot, cool, size, gravity);
    this.materials.push(s.material);
    this.geometries.push(s.points.geometry);
    this.group.add(s.points);
    (this.sparkPools ??= []).push(s);
    return s;
  }

  mesh(geometry, material, parent = this.group) {
    const mesh = new Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  }

  own(geometry) {
    this.geometries.push(geometry);
    return geometry;
  }

  spawn(origin, direction, distance) {
    this.origin = origin.clone();
    this.dir = direction.clone();
    this.side = new Vector3(direction.z, 0, -direction.x);
    this.distance = distance;
    this.target = origin.clone().addScaledVector(direction, distance);
    this.color = new Color(this.lightColor ?? 0xffffff);
    this.light = this.ctx.lights.acquire();
    this.build();
    this.update(0);
  }

  /** Put the pooled point light somewhere this frame. */
  shine(position, intensity, reach, dt) {
    if (this.light) this.ctx.lights.set(this.light, position, this.color, intensity, reach, dt);
  }

  update(dt) {
    this.age += dt;
    for (const m of this.materials) if (m.uniforms?.uTime) m.uniforms.uTime.value = this.age;
    this.tick(dt, this.age);
    if (this.age >= this.life) this.isFinished = true;
  }

  destroy() {
    this.group.removeFromParent();
    for (const m of this.materials) m.dispose();
    for (const g of this.geometries) g.dispose();
    if (this.light) this.ctx.lights.release(this.light);
    this.light = null;
  }
}

/* ---------------------------------------------------------------- Orbit Blades */
class OrbitBlades extends Form {
  life = 3.0;
  lightColor = 0xffc86a;

  build() {
    this.reach = Math.min(Math.max(this.distance * 0.55, 2.8), 4.8);
    const blade = { scale: [9, 1.5], scroll: [-5, 0], tail: 1.3, softBottom: 0.45, softTop: 0.45, boost: 1.6, cut: 0.12 };
    this.rings = [
      { count: 6, height: 1.05, size: 1, turn: 1, mat: this.energy(0xfff6d8, 0xffa63a, blade) },
      { count: 4, height: 1.75, size: 0.62, turn: -1.5, mat: this.energy(0xffffff, 0xffd27a, { ...blade, tail: 1.8 }) },
    ];
    for (const ring of this.rings) {
      ring.node = new Group();
      this.group.add(ring.node);
      for (let i = 0; i < ring.count; i++) {
        const one = new Group();
        one.rotation.y = (i / ring.count) * TAU;
        ring.node.add(one);
        this.mesh(GEO.bladeFlat, ring.mat, one);
        this.mesh(GEO.bladeEdge, ring.mat, one);
      }
    }
    this.pool = this.glyph(2, 0xffe2a6, 0xff9a2a, this.reach * 1.25);
    this.mark = this.glyph(1, 0xffe9b8, 0xffb347, this.reach);
    this.dust = this.sparks(260, 0xfff1c8, 0xff7a1a, 0.16, 3);
    this.group.position.copy(this.origin);
  }

  tick(dt, age) {
    const open = envelope(age, this.life, 0.5, 0.55);
    const spin = age * 5.5 + age * age * 1.1;
    for (const ring of this.rings) {
      const radius = Math.max(0.001, (0.35 + (this.reach - 0.35) * outBack(open)) * ring.size);
      ring.node.scale.set(radius, 0.6 + 0.4 * open, radius);
      ring.node.position.y = ring.height + Math.sin(age * 3.1 * ring.turn) * 0.14;
      ring.node.rotation.set(Math.sin(age * 1.7) * 0.09, spin * ring.turn, Math.cos(age * 1.3) * 0.09);
      ring.mat.uniforms.uOpacity.value = open;
      // each blade's head sheds sparks
      for (let i = 0; i < ring.count && open > 0.5; i++) {
        if (Math.random() > 0.55) continue;
        const a = -(spin * ring.turn + (i / ring.count) * TAU);
        this.dust.emit(1, new Vector3(Math.cos(a) * radius, ring.node.position.y, Math.sin(a) * radius), 1.2, 0.6, 0.5, age);
      }
    }
    this.mark.scale.setScalar(Math.max(0.001, this.reach * outBack(open)));
    this.mark.material.uniforms.uOpacity.value = 0.9 * open;
    this.pool.material.uniforms.uOpacity.value = 0.5 * open;
    this.shine(new Vector3(this.origin.x, 1.3, this.origin.z), 30 * open, this.reach * 2.6, dt);
  }
}

/* ---------------------------------------------------------------- Star Rain */
class StarRain extends Form {
  life = 2.9;
  lightColor = 0x9fb8ff;

  build() {
    this.radius = 3.6;
    this.fallTime = 0.26;
    const streak = this.energy(0xffffff, 0x7fa2ff, { scale: [2, 5], scroll: [0, 6], softBottom: 0.05, softTop: 0.85, core: 0.6, boost: 2 });
    const head = this.energy(0xffffff, 0xbfd2ff, { rim: 0, core: 1.2, boost: 2.5 });
    this.drops = [];
    for (let i = 0; i < 34; i++) {
      const r = Math.sqrt(rnd(i, 1)) * this.radius * 0.92;
      const a = rnd(i, 2) * TAU;
      const land = new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
      const node = new Group();
      this.group.add(node);
      this.mesh(GEO.streak, streak, node).scale.set(1 + rnd(i, 5), 1 + rnd(i, 6) * 0.6, 1 + rnd(i, 5));
      this.mesh(GEO.ball, head, node).scale.setScalar(0.11);
      const ripple = this.glyph(3, 0xffffff, 0x8fb0ff, 0.2);
      ripple.position.x = land.x;
      ripple.position.z = land.z;
      const flash = this.glyph(2, 0xdfe8ff, 0x7fa2ff, 0.6);
      flash.position.x = land.x;
      flash.position.z = land.z;
      this.drops.push({ node, land, ripple, flash, at: 0.4 + rnd(i, 3) * 1.55, slant: new Vector2(rnd(i, 4) - 0.5, rnd(i, 7) - 0.5).multiplyScalar(2.2), hit: false });
    }
    this.mark = this.glyph(1, 0xdfe8ff, 0x7fa2ff, this.radius);
    this.pool = this.glyph(2, 0xbfd2ff, 0x5f7fe0, this.radius * 1.1);
    this.splash = this.sparks(420, 0xffffff, 0x6f94ff, 0.17, 9);
    this.group.position.copy(this.target);
  }

  tick(dt, age) {
    const on = envelope(age, this.life, 0.3, 0.6);
    this.mark.material.uniforms.uOpacity.value = 0.85 * on;
    this.pool.material.uniforms.uOpacity.value = 0.28 * on;
    let lit = 0;
    for (const d of this.drops) {
      const t = (age - d.at) / this.fallTime;
      d.node.visible = t > 0 && t < 1;
      if (d.node.visible) {
        const h = (1 - t) * 12;
        d.node.position.set(d.land.x + d.slant.x * (1 - t), h, d.land.z + d.slant.y * (1 - t));
        d.node.rotation.set(d.slant.y * 0.085, 0, -d.slant.x * 0.085);
      }
      if (t >= 1 && !d.hit) {
        d.hit = true;
        this.splash.emit(9, d.land.clone().setY(0.1), 2.6, 3.4, 0.55, age);
        if (lit < 1) this.ctx.shake.add(0.07);
      }
      const after = (age - d.at - this.fallTime) / 0.5;
      const ringing = after > 0 && after < 1;
      d.ripple.visible = d.flash.visible = ringing;
      if (ringing) {
        d.ripple.scale.setScalar(0.25 + after * 1.25);
        d.ripple.material.uniforms.uReveal.value = after;
        d.ripple.material.uniforms.uOpacity.value = 1 - after;
        d.flash.material.uniforms.uOpacity.value = 0.6 * Math.pow(1 - after, 3);
        lit += 1 - after;
      }
    }
    this.shine(new Vector3(this.target.x, 1.2, this.target.z), 8 * on + lit * 10, this.radius * 3, dt);
  }
}

/* ---------------------------------------------------------------- Root Wall */
class RootWall extends Form {
  life = 3.8;
  lightColor = 0x9fe07a;

  build() {
    const bark = this.solid(0xffffff, { vertexColors: true, roughness: 0.95 });
    const thorn = this.solid(0x2a1f15);
    this.roots = [];
    const n = 15;
    const width = 8;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) - 0.5;
      const foot = this.target.clone().addScaledVector(this.side, u * width).addScaledVector(this.dir, -(u * u) * 3.4 + (rnd(i, 9) - 0.5) * 0.7);
      const node = new Group();
      node.position.copy(foot);
      node.rotation.y = rnd(i, 2) * TAU;
      this.group.add(node);
      const height = (2.7 + rnd(i, 4) * 2.1 - Math.abs(u) * 1.9) * (i % 2 ? 1 : 0.8);
      const thick = 0.2 + rnd(i, 5) * 0.16;
      // the main root: rises, leans out, and hooks back at the top like a claw
      const lean = 0.5 + rnd(i, 6) * 0.6;
      const pts = [0, 0.18, 0.4, 0.62, 0.82, 1].map((t) => new Vector3(Math.sin(t * 2.6) * lean * t, t * height, Math.sin(t * 5 + i) * 0.16 * t - t * t * t * lean * 0.9));
      const radii = [thick * 1.5, thick * 1.15, thick * 0.92, thick * 0.68, thick * 0.4, 0.03];
      this.mesh(this.own(limb(pts, radii, 0x3a2a1a, 0x5f8f3a)), bark, node);
      // a thinner root winding up beside it
      const twin = [0, 0.3, 0.6, 1].map((t) => new Vector3(-Math.sin(t * 3) * 0.4 - 0.25, t * height * 0.62, Math.cos(t * 4 + i) * 0.3 * t + 0.2));
      this.mesh(this.own(limb(twin, [thick * 0.8, thick * 0.55, thick * 0.3, 0.02], 0x2f2216, 0x6fa043, 6)), bark, node);
      for (let k = 0; k < 6; k++) {
        const t = 0.18 + k * 0.12;
        const at = pts[0].clone().lerp(pts[pts.length - 1], t).add(new Vector3(Math.sin(t * 2.6) * lean * t * 0.6, 0, 0));
        const th = this.mesh(GEO.thorn, thorn, node);
        const a = k * 2.4 + i;
        th.position.set(at.x + Math.cos(a) * thick, t * height, at.z + Math.sin(a) * thick);
        th.rotation.set(Math.sin(a) * 1.25, 0, -Math.cos(a) * 1.25);
      }
      this.roots.push({ node, foot, delay: Math.abs(u) * 0.7 + rnd(i, 7) * 0.08, burst: false });
    }
    const span = width * 0.62;
    this.earth = this.glyph(4, 0x1a130c, 0x1a130c, span, this.group, true);
    this.earth.position.x = this.target.x;
    this.earth.position.z = this.target.z;
    this.earth.rotation.y = Math.atan2(this.side.x, this.side.z) + Math.PI / 2;
    this.earth.scale.set(span, 1, span * 0.42);
    this.glow = this.glyph(2, 0xc8ff9a, 0x4f9a2a, span);
    this.glow.position.x = this.target.x;
    this.glow.position.z = this.target.z;
    this.glow.scale.set(span, 1, span * 0.5);
    this.glow.rotation.y = this.earth.rotation.y;
    this.dirt = this.sparks(380, 0x8a6a44, 0x3a2a1a, 0.26, 14);
    this.leaves = this.sparks(200, 0xc8ff9a, 0x4f9a2a, 0.15, 2.5);
  }

  tick(dt, age) {
    const stand = ease((this.life - age) / 0.7);
    for (const r of this.roots) {
      const up = outBack((age - r.delay) / 0.42);
      const s = Math.max(0.001, Math.min(up, stand));
      // it comes up thin and fast, then fattens, with a last shudder
      r.node.scale.set(0.55 + 0.45 * s, s, 0.55 + 0.45 * s);
      r.node.rotation.z = (1 - Math.min(1, up)) * 0.5 + Math.sin(age * 22 + r.delay * 30) * 0.02 * Math.max(0, 1 - (age - r.delay) * 1.5);
      if (!r.burst && age > r.delay) {
        r.burst = true;
        this.dirt.emit(16, r.foot.clone().setY(0.15), 2.8, 5.2, 0.8, age, 0.5);
        this.leaves.emit(6, r.foot.clone().setY(1.2), 1.6, 2.2, 1.3, age, 0.8);
        this.ctx.shake.add(0.13);
      }
    }
    const shown = envelope(age, this.life, 0.35, 0.7);
    this.earth.material.uniforms.uOpacity.value = 0.95 * shown;
    this.glow.material.uniforms.uOpacity.value = (0.3 + 0.12 * Math.sin(age * 5)) * shown;
    if (Math.random() < 0.4 && shown > 0.8) {
      const r = this.roots[Math.floor(Math.random() * this.roots.length)];
      this.leaves.emit(1, r.foot.clone().setY(1 + Math.random() * 2.5), 0.6, 0.5, 1.4, age, 0.6);
    }
    this.shine(new Vector3(this.target.x, 1.4, this.target.z), 12 * shown, 10, dt);
  }
}

/* ---------------------------------------------------------------- Skipping Orb */
class SkippingOrb extends Form {
  lightColor = 0xc79bff;

  build() {
    this.hops = 5;
    this.hopTime = 0.38;
    this.life = this.hops * this.hopTime + 0.7;
    this.ball = new Group();
    this.group.add(this.ball);
    this.mesh(GEO.ball, this.energy(0xffffff, 0xe6d2ff, { core: 1.4, boost: 3 }), this.ball).scale.setScalar(0.24);
    this.shell = this.mesh(GEO.ball, this.energy(0xf1e2ff, 0x8a4cff, { scale: [5, 4], scroll: [0.9, -1.6], cut: 0.34, rim: 0.7, boost: 2 }), this.ball);
    this.shell.scale.setScalar(0.5);
    this.halo = this.mesh(GEO.ball, this.energy(0xc79bff, 0x6a2cff, { core: 2.4, opacity: 0.55 }), this.ball);
    this.halo.scale.setScalar(1.05);
    this.motes = this.sparks(420, 0xffffff, 0x8a4cff, 0.16, 1.5);
    this.splashes = [];
    for (let h = 1; h <= this.hops; h++) {
      const at = this.origin.clone().addScaledVector(this.dir, (h / this.hops) * this.distance);
      const rings = [0, 1].map(() => {
        const g = this.glyph(3, 0xffffff, 0xa46bff, 0.2);
        g.position.x = at.x;
        g.position.z = at.z;
        return g;
      });
      const flash = this.glyph(2, 0xffffff, 0xa46bff, 1.5);
      flash.position.x = at.x;
      flash.position.z = at.z;
      this.splashes.push({ at, rings, flash, time: h * this.hopTime, hit: false, power: Math.pow(0.8, h - 1) });
    }
  }

  where(age, out) {
    const t = Math.min(age, this.hops * this.hopTime);
    const hop = Math.min(this.hops - 1, Math.floor(t / this.hopTime));
    const u = t / this.hopTime - hop;
    const along = ((hop + u) / this.hops) * this.distance;
    const height = 0.32 + 4 * u * (1 - u) * (2.5 * Math.pow(0.7, hop));
    this.hopU = u;
    return out.copy(this.origin).addScaledVector(this.dir, along).setY(height);
  }

  tick(dt, age) {
    const p = this.where(age, new Vector3());
    const alive = ease((this.life - age) / 0.55);
    // squashed flat at each landing, stretched tall at the top of each hop
    const squash = 1 - 0.45 * Math.exp(-this.hopU * 9) - 0.45 * Math.exp(-(1 - this.hopU) * 9);
    this.ball.position.copy(p);
    this.ball.scale.set((1.25 - squash * 0.25) * alive + 0.001, squash * alive + 0.001, (1.25 - squash * 0.25) * alive + 0.001);
    this.shell.rotation.set(age * 3, age * 4.4, 0);
    this.halo.scale.setScalar(1.05 + Math.sin(age * 26) * 0.08);
    if (alive > 0.3) this.motes.emit(3, p, 0.9, 0.5, 0.55, age, 0.3);
    for (const s of this.splashes) {
      if (!s.hit && age >= s.time) {
        s.hit = true;
        this.motes.emit(26, s.at.clone().setY(0.15), 3.6 * s.power + 1, 3.6 * s.power + 1, 0.7, age);
        this.ctx.shake.add(0.26 * s.power);
      }
      const flashT = (age - s.time) / 0.4;
      s.flash.visible = flashT > 0 && flashT < 1;
      if (s.flash.visible) s.flash.material.uniforms.uOpacity.value = Math.pow(1 - flashT, 2) * s.power;
      s.rings.forEach((ring, k) => {
        const after = (age - s.time - k * 0.11) / 0.55;
        ring.visible = after > 0 && after < 1;
        if (!ring.visible) return;
        ring.scale.setScalar((0.3 + after * 1.9) * (0.7 + 0.3 * s.power));
        ring.material.uniforms.uReveal.value = after;
        ring.material.uniforms.uOpacity.value = (1 - after) * (k ? 0.6 : 1);
      });
    }
    this.shine(p, 34 * alive, 9, dt);
  }
}

/* ---------------------------------------------------------------- Whirlwind */
class Whirlwind extends Form {
  life = 3.4;
  lightColor = 0x9ff0e0;

  build() {
    this.node = new Group();
    this.group.add(this.node);
    // three sleeves of torn wind, turning at different speeds, the outer ones thinner
    this.sleeves = [
      { mat: this.energy(0xffffff, 0x8fe6d6, { scale: [3, 2.2], scroll: [1.5, -1.4], cut: 0.42, softBottom: 0.1, softTop: 0.35, bend: 0.045, boost: 0.5, opacity: 0.55 }), width: 1, height: 1 },
      { mat: this.energy(0xdffaf4, 0x4fbfae, { scale: [2, 1.4], scroll: [-1.1, -0.9], cut: 0.5, softBottom: 0.1, softTop: 0.4, bend: 0.045, boost: 0.3, opacity: 0.32 }), width: 1.35, height: 0.86 },
      { mat: this.energy(0xffffff, 0xbdf5ea, { scale: [5, 3.5], scroll: [2.6, -2.2], cut: 0.55, softBottom: 0.15, softTop: 0.3, bend: 0.045, boost: 0.8, opacity: 0.5 }), width: 0.6, height: 1.12 },
    ];
    for (const s of this.sleeves) s.mesh = this.mesh(GEO.funnel, s.mat, this.node);
    this.debris = [];
    const leaf = this.solid(0x6f9a43);
    const grit = this.solid(0x6b5a40);
    for (let i = 0; i < 40; i++) {
      const chip = this.mesh(GEO.chip, i % 3 ? leaf : grit, this.node);
      chip.scale.set(0.5 + rnd(i, 6), 0.25, 1 + rnd(i, 7));
      this.debris.push({ chip, offset: rnd(i, 3), speed: 4 + rnd(i, 4) * 3.5, lift: 0.25 + rnd(i, 5) * 0.3 });
    }
    this.foot = this.glyph(2, 0xdffaf4, 0x4fbfae, 2.2, this.node);
    this.scour = this.glyph(4, 0x2a2318, 0x2a2318, 1.9, this.node, true);
    this.dust = this.sparks(380, 0x9a8a6a, 0x4a3f2c, 0.22, -1.5);
    this.node.remove(this.dust.points);
  }

  tick(dt, age) {
    const travel = ease(age / 2.1);
    const centre = this.origin.clone().addScaledVector(this.dir, travel * this.distance);
    centre.addScaledVector(this.side, Math.sin(age * 2.2) * 0.5);   // it wanders as it goes
    const size = envelope(age, this.life, 0.5, 0.6);
    this.node.position.copy(centre);
    for (const s of this.sleeves) {
      s.mesh.scale.set(Math.max(0.001, 1.9 * s.width * size), Math.max(0.001, 5.2 * s.height * size), Math.max(0.001, 1.9 * s.width * size));
      s.mesh.rotation.y = age * (3 + s.width);
      s.mat.uniforms.uOpacity.value = size * (s.width > 1 ? 0.32 : 0.52);
    }
    for (const d of this.debris) {
      const climb = (age * d.lift + d.offset) % 1;
      const a = age * d.speed + d.offset * TAU;
      const radius = (0.3 + climb * climb * 2.1) * size;
      d.chip.position.set(Math.cos(a) * radius + Math.sin(climb * 6.8 + age * 2.4) * 0.22 * climb * 5, 0.2 + climb * 5 * size, Math.sin(a) * radius);
      d.chip.rotation.set(a * 2.3, a, a * 1.7);
      d.chip.visible = size > 0.15;
    }
    this.foot.material.uniforms.uOpacity.value = 0.55 * size;
    this.scour.material.uniforms.uOpacity.value = 0.7 * size;
    if (size > 0.3) {
      const a = Math.random() * TAU;
      this.dust.emit(4, new Vector3(centre.x + Math.cos(a) * 1.1 * size, 0.15, centre.z + Math.sin(a) * 1.1 * size), 2.2, 1.6, 0.9, age, 0.3);
    }
    if (!this.shook && age > 0.4) { this.shook = true; this.ctx.shake.add(0.28); }
    this.shine(centre.clone().setY(2.2), 13 * size, 11, dt);
  }
}

/* ---------------------------------------------------------------- Sigil Pillars */
class SigilPillars extends Form {
  life = 3.5;
  lightColor = 0xffd27a;

  build() {
    this.radius = 3.3;
    this.sigil = this.glyph(0, 0xfff6d8, 0xffa63a, this.radius);
    this.pool = this.glyph(2, 0xffe2a6, 0xff9a2a, this.radius * 1.4);
    // a beam is two sleeves: a streaked gold body with soft sides, and a thin white-hot core
    const body = (o = {}) => this.energy(0xfff1c8, 0xff9a2a, { scale: [7, 0.7], scroll: [0.4, -3.4], cut: 0.18, core: 1.3, softBottom: 0.02, softTop: 0.55, boost: 0.5, opacity: 0.5, ...o });
    const heart = () => this.energy(0xffffff, 0xffe9b8, { scale: [3, 0.5], scroll: [0, -5], core: 2.2, softBottom: 0.02, softTop: 0.5, boost: 0.8, opacity: 0.6 });
    this.pillars = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + Math.PI / 6;
      const node = new Group();
      node.position.set(Math.cos(a) * this.radius * 0.88, 0, Math.sin(a) * this.radius * 0.88);
      this.group.add(node);
      this.mesh(GEO.pillar, body(), node).scale.set(1.5, 1, 1.5);
      this.mesh(GEO.pillar, heart(), node).scale.set(0.5, 1, 0.5);
      const ring = this.glyph(3, 0xffffff, 0xffb347, 0.3, node);
      this.pillars.push({ node, ring, at: 0.95 + i * 0.075, height: 7, hold: 0.9, fired: false });
    }
    const centre = new Group();
    this.group.add(centre);
    this.mesh(GEO.pillar, body({ scale: [9, 0.6], opacity: 0.36 }), centre).scale.set(4.6, 1, 4.6);
    this.mesh(GEO.pillar, body({ scale: [4, 0.9], scroll: [-1.2, -2.2], cut: 0.4, opacity: 0.3 }), centre).scale.set(6.4, 0.8, 6.4);
    this.mesh(GEO.pillar, heart(), centre).scale.set(1.7, 1, 1.7);
    const ring = this.glyph(3, 0xffffff, 0xffb347, 0.3, centre);
    this.pillars.push({ node: centre, ring, at: 1.6, height: 13, hold: 1.15, big: true, fired: false });
    this.motes = this.sparks(520, 0xffffff, 0xff9a2a, 0.15, -2.2);
    this.group.position.copy(this.target);
  }

  tick(dt, age) {
    const fade = ease((this.life - age) / 0.7);
    this.sigil.material.uniforms.uReveal.value = ease(age / 0.75) * 1.2;
    this.sigil.material.uniforms.uOpacity.value = fade * (1 + 0.25 * Math.sin(age * 9));
    this.pool.material.uniforms.uOpacity.value = 0.32 * fade * ease(age / 0.6);
    if (age < 0.9 && Math.random() < 0.7) {
      const a = Math.random() * TAU;
      this.motes.emit(2, new Vector3(Math.cos(a) * this.radius * Math.random(), 0.1, Math.sin(a) * this.radius * Math.random()), 0.3, 0.8, 0.9, age);
    }
    let fired = 0;
    for (const k of this.pillars) {
      const t = age - k.at;
      const up = ease(t / 0.13);
      const hold = ease((k.at + k.hold - age) / 0.5);
      k.node.children.forEach((c) => { if (c !== k.ring) c.visible = t > 0 && hold > 0; });
      const width = Math.max(0.001, hold * (0.55 + 0.45 * up)) * (1 + Math.sin(age * 37 + k.at * 9) * 0.07);
      k.node.children.forEach((c) => { if (c !== k.ring) c.scale.y = Math.max(0.001, k.height * up * (c.scale.x > 6 ? 0.8 : 1)); });
      k.node.scale.set(width, 1, width);
      if (t > 0 && hold > 0) {
        fired += hold * (k.big ? 3.5 : 1);
        if (Math.random() < (k.big ? 0.9 : 0.4)) this.motes.emit(k.big ? 4 : 1, new Vector3(k.node.position.x, 0.2, k.node.position.z), k.big ? 1.6 : 0.5, k.big ? 5 : 3.2, 1.1, age, k.big ? 1 : 0.3);
      }
      if (t > 0 && !k.fired) {
        k.fired = true;
        this.motes.emit(k.big ? 60 : 12, new Vector3(k.node.position.x, 0.2, k.node.position.z), k.big ? 6 : 2.6, k.big ? 4 : 2.4, 0.8, age);
        this.ctx.shake.add(k.big ? 0.75 : 0.12);
      }
      const after = t / (k.big ? 0.7 : 0.45);
      k.ring.visible = after > 0 && after < 1;
      if (k.ring.visible) {
        k.ring.scale.setScalar(((k.big ? 1.2 : 0.4) + after * (k.big ? 5.5 : 1.6)) / Math.max(width, 0.2));
        k.ring.material.uniforms.uReveal.value = after;
        k.ring.material.uniforms.uOpacity.value = 1 - after;
      }
    }
    this.shine(new Vector3(this.target.x, 2.4, this.target.z), 9 * fade * ease(age / 0.6) + fired * 10, 16, dt);
  }
}

/**
 * Fire, painted on flat cards that turn to face the camera: black gaps, deep red edges, orange body, a
 * yellow-white heart. The flames are noise that has been pulled along by other noise and sharpened into
 * ridges, so they read as streaming filaments rather than a soft glow.
 *   mode 0  a comet: rounded head at the front, torn tongues of flame streaming back, thinning to wisps
 *   mode 1  the head seen end-on: a boiling disc
 *   mode 2  a burst: flame thrown outward from a point, eaten away as `uAge` runs 0 → 1
 */
/**
 * A shockwave made of sparks, lying on the ground. It starts as a small bright disc of glitter, opens into a
 * ring with a raised, scalloped rim, empties from the middle and dies down to dull red embers.
 * Every spark is moved in the vertex shader from one number, uAge (0 to 1).
 */
class SparkWave {
  constructor(count = 9000) {
    const g = new BufferGeometry();
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      seed[i * 4] = Math.random() * TAU;
      // most of the sparks crowd toward the rim
      seed[i * 4 + 1] = Math.pow(Math.random(), 0.42);
      seed[i * 4 + 2] = Math.random();
      seed[i * 4 + 3] = Math.random();
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('aSeed', new BufferAttribute(seed, 4));
    this.material = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending,
      uniforms: { uTime: { value: 0 }, uAge: { value: 0 }, uRadius: { value: 1 }, uSize: { value: 0.09 }, uOpacity: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime, uAge, uRadius, uSize;
        varying float vHeat;
        void main() {
          float a = aSeed.x, u = aSeed.y;
          float grow = 1.0 - pow(1.0 - uAge, 3.0);
          float R = uRadius * (0.28 + 1.72 * grow);
          // the rim breaks into uneven lobes as it runs out
          float lobes = sin(a * 17.0 + sin(a * 5.0) * 2.0) * 0.6 + sin(a * 29.0 + 1.7) * 0.4;
          float rad = R * u * (1.0 + lobes * 0.085 * grow * u * u);
          // sparks behind the front fall back from it, so the ring gets a ragged inner edge
          rad *= 1.0 - uAge * 0.22 * aSeed.z * (1.0 - u * u);
          rad += (aSeed.w - 0.5) * 0.06 * uRadius;
          // the rim stands up like the lip of a crater, then settles
          float lip = pow(u, 7.0) * uRadius * 0.2 * sin(min(uAge * 2.4, 1.0) * 3.14159) * (0.5 + aSeed.w);
          vec3 p = vec3(cos(a) * rad, 0.05 + lip + aSeed.z * 0.05, sin(a) * rad);
          // the middle empties first
          float hollow = smoothstep(uAge * 1.3 - 0.4, uAge * 1.3 + 0.05, u);
          float rim = 0.3 + 0.7 * pow(u, 5.0);
          float twinkle = 0.7 + 0.3 * sin(uTime * (20.0 + aSeed.z * 30.0) + aSeed.w * 40.0);
          vHeat = hollow * rim * twinkle * (1.0 - smoothstep(0.1, 1.0, uAge) * 0.72) * (1.0 - smoothstep(0.82, 1.0, uAge));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = step(0.01, vHeat) * uSize * (0.6 + 0.8 * aSeed.z) * 600.0 / max(0.1, -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity; varying float vHeat;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.1, d);
          vec3 c = mix(vec3(0.5, 0.03, 0.0), vec3(1.0, 0.22, 0.03), smoothstep(0.1, 0.5, vHeat));
          c = mix(c, vec3(1.0, 0.85, 0.66), smoothstep(0.55, 0.95, vHeat));
          gl_FragColor = vec4(c * (1.0 + vHeat * 0.6), a * min(1.0, vHeat * 5.0) * uOpacity);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }
}

const FIRE_FRAG = /* glsl */ `
  uniform float uTime, uOpacity, uMode, uAge, uSeed;
  varying vec2 vUv;
  ${NOISE}
  vec3 ramp(float i) {
    vec3 c = mix(vec3(0.16, 0.0, 0.0), vec3(0.78, 0.05, 0.0), smoothstep(0.0, 0.34, i));
    c = mix(c, vec3(1.0, 0.36, 0.01), smoothstep(0.3, 0.66, i));
    c = mix(c, vec3(1.0, 0.76, 0.2), smoothstep(0.62, 0.95, i));
    return mix(c, vec3(1.0, 0.97, 0.86), smoothstep(1.0, 1.3, i));
  }
  float flames(vec2 q, float t) {
    q += 0.5 * vec2(fbm(q * 1.1 + vec2(uSeed, t * 0.6)), fbm(q * 1.1 + vec2(5.2 + uSeed, -t * 0.5))) - 0.25;
    float body = fbm(q);
    // two sets of ridges at different sizes: the broad tongues, and the fine threads inside them
    float broad = 1.0 - abs(2.0 * fbm(q * 1.5 + 3.1) - 1.0);
    float fine = 1.0 - abs(2.0 * fbm(q * 3.4 + 9.7) - 1.0);
    return mix(body, pow(broad, 3.0) * 0.75 + pow(fine, 4.0) * 0.45, 0.78);
  }
  void main() {
    float i = 0.0;
    if (uMode < 0.5) {
      float x = vUv.x, y = (vUv.y - 0.5) * 2.0;
      float hx = 0.15;
      float tail = clamp((x - hx) / (1.0 - hx), 0.0, 1.0);
      // the flame swells just behind the head, then narrows; it also snakes a little
      y += sin(x * 7.0 - uTime * 5.0 + uSeed) * 0.07 * tail;
      float w = mix(0.6, 0.82, smoothstep(0.0, 0.25, tail)) * (1.0 - 0.72 * tail);
      float d = x < hx ? length(vec2((hx - x) / hx, y / 0.6)) : abs(y) / w;
      // the outline is licked into separate tongues, more so toward the tail
      d += (fbm(vec2(x * 6.0 - uTime * 4.2, y * 2.2 + uSeed)) - 0.45) * 1.3 * tail;
      float f = flames(vec2(x * 5.5 - uTime * 3.4, y * 3.8), uTime);
      // only the head is white hot; behind it the fire is threads of flame with dark gaps between
      float core = exp(-length(vec2((x - hx) * 4.2, y * 2.4)) * 2.6);
      float heat = pow(1.0 - tail, 1.3) * 0.5 * (1.0 - 0.6 * min(d, 1.0)) + core * 0.95;
      i = heat + f * 0.75 * (1.0 - 0.35 * tail) - (0.55 - f) * (0.35 + 2.5 * tail + 0.6 * max(d, 0.0));
      i -= pow(max(d, 0.0), 2.2) * 0.85;
      i *= smoothstep(1.0, 0.8, tail);
      i *= smoothstep(0.0, 0.04, x) * smoothstep(1.0, 0.9, x);
    } else if (uMode < 1.5) {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      float f = flames(p * 3.0 + vec2(uSeed, uTime * 1.3), uTime);
      i = (1.0 - r) * 0.8 + exp(-r * 3.4) * 0.7 + f * 0.5 - (0.55 - f) * (0.4 + r * 1.6);
      i *= smoothstep(1.0, 0.75, r);
    } else {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      float front = 0.3 + 0.7 * (1.0 - pow(1.0 - uAge, 3.0));
      float rr = r / front;
      // the pattern is stretched outward as the blast grows, rather than swirled about its centre
      float f = flames(p * 3.4 / (0.55 + 0.6 * uAge) + uSeed, uTime * 0.6);
      i = (1.0 - rr * rr) * 0.7 * (1.0 - uAge * 0.6) + exp(-r * 6.0) * (1.0 - uAge) * 0.8;
      i += f * 0.7 * (1.0 - uAge * 0.4) - (0.55 - f) * (0.4 + uAge * 2.4 + rr * 0.8);
      i *= smoothstep(1.2, 0.85, rr) * smoothstep(1.0, 0.8, r);
    }
    float a = smoothstep(0.02, 0.2, i);
    gl_FragColor = vec4(ramp(i), a * uOpacity);
    #include <colorspace_fragment>
  }
`;

/* ---------------------------------------------------------------- Fireball (driven by the game's own projectile) */

/**
 * The look of the game's Fireball. Unlike the forms above it does not run on its own clock: the game moves its
 * projectile and calls `moveTo` every frame, then `explode` when it hits something or burns out.
 *
 * In flight it is a comet: a blazing head with torn tongues of flame streaming back from it, red at the edges
 * and yellow-white at the heart, shedding embers. On impact the same fire is thrown outward and eaten away,
 * over a shockwave of sparks along the ground, a pool of light, a scorch and rising smoke.
 */
class FireballFx extends Form {
  life = 30;            // until it is told to explode
  lightColor = 0xff7a2a;

  /** A card painted with fire (see FIRE_FRAG). */
  fire(mode, seed = 0) {
    const m = new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: NormalBlending, vertexShader: GLYPH_VERT, fragmentShader: FIRE_FRAG,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 }, uMode: { value: mode }, uAge: { value: 0 }, uSeed: { value: seed } },
    });
    this.materials.push(m);
    const mesh = new Mesh(GEO.card, m);
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    this.group.add(mesh);
    return mesh;
  }

  begin(scale) {
    this.size = scale;
    this.root = this.ctx.scene;
    this.at = new Vector3(0, -50, 0);
    this.heading = new Vector3(0, 0, 1);
    this.color = new Color(this.lightColor);
    this.light = this.ctx.lights.acquire();
    this.build();
  }

  build() {
    // two comet cards, the second a little longer, slower and turned a quarter round the flight line,
    // so the flame has depth and never thins to an edge-on line
    this.comets = [
      { mesh: this.fire(0, 1.7), long: 6.4, wide: 2.5, roll: 0 },
      { mesh: this.fire(0, 8.3), long: 7.4, wide: 2.1, roll: Math.PI / 2 },
    ];
    this.head = this.fire(1, 3.1);
    this.glow = this.mesh(GEO.ball, this.energy(0xff8a2a, 0xff3a00, { core: 2.4, opacity: 0.4 }));
    this.embers = this.sparks(520, 0xffe2a0, 0xff3a00, 0.1 + 0.04 * this.size, 2.4);
    // the explosion, built now and kept dark until it is needed
    this.blasts = [this.fire(2, 4.4), this.fire(2, 9.9)];
    for (const b of this.blasts) {
      b.visible = false;
      // seen from above the card leans into the ground, which would cut it off along a straight line
      b.material.depthTest = false;
    }
    this.burst = new Group();
    this.burst.visible = false;
    this.group.add(this.burst);
    this.smoke = this.mesh(GEO.ball, this.energy(0x3a2a22, 0x1a1210, { scale: [3, 3], scroll: [0.1, -0.35], cut: 0.34, opacity: 0.6, solid: true, boost: 0 }), this.burst);
    // a shockwave of sparks runs out along the ground
    this.wave = new SparkWave(this.size > 1 ? 26000 : 14000);
    this.materials.push(this.wave.material);
    this.geometries.push(this.wave.points.geometry);
    this.burst.add(this.wave.points);
    this.pool = this.glyph(2, 0xffe2a0, 0xff5a12, 1, this.burst);
    this.scorch = this.glyph(4, 0x140c08, 0x140c08, 1, this.burst, true);
  }

  /** World position and velocity of the game's projectile this frame. */
  moveTo(position, velocity) {
    if (this.boom) return;
    this.at.set(position.x, position.y - this.root.position.y, position.z);
    if (velocity.lengthSq() > 1e-6) this.heading.copy(velocity).normalize();
  }

  /**
   * It has hit. The effect finishes by itself afterwards. `style`:
   *   'none' — the flame just goes out, with a puff of embers (how the game's fireballs end);
   *   'ring' — the circle of fire only: sparks racing out along the ground, the glow and the scorch (the Fire
   *            Ring skill), without the ball of flame or the smoke;
   *   'full' — the whole explosion, `radius` across.
   */
  explode(position, radius, style = 'full') {
    if (this.boom) return;
    this.at.set(position.x, position.y - this.root.position.y, position.z);
    for (const c of this.comets) c.mesh.visible = false;
    this.head.visible = this.glow.visible = false;
    if (style === 'none') {
      this.boom = { t0: this.age, radius: 0, style };
      this.life = this.age + 1.0;
      this.embers.emit(14, this.at, 2.2, 1.6, 0.7, this.age, 0.2);
      return;
    }
    this.boom = { t0: this.age, radius: Math.max(0.9, radius), style };
    this.life = this.age + 2.0;
    for (const b of this.blasts) b.visible = style === 'full';
    this.burst.visible = true;
    this.burst.position.set(this.at.x, 0, this.at.z);
    const r = this.boom.radius;
    this.embers.emit(Math.round(40 + r * 30), this.at, 3.5 + r * 2.4, 2.8 + r * 1.5, 1.0, this.age, 0.3);
    this.ctx.shake.add(style === 'ring' ? 0.15 : 0.2 + r * 0.14);
  }

  /** Where the camera is, in this effect's own space. */
  eye(out) {
    this.ctx.camera.getWorldPosition(out);
    out.y -= this.root.position.y;
    return out;
  }

  /** Stand a card at `at`, its own x along `along`, turned about that line to face the eye (plus `roll`). */
  card(mesh, at, along, long, wide, eye, roll, pivot) {
    const x = _a.copy(along).normalize();
    const y = _b.copy(eye).sub(at).cross(x);
    if (y.lengthSq() < 1e-6) y.set(0, 1, 0);
    y.normalize();
    if (roll) y.applyAxisAngle(x, roll);
    const z = _c.crossVectors(x, y);
    mesh.matrix.makeBasis(x.multiplyScalar(long), y.multiplyScalar(wide), z);
    // the head of the comet (15% along the card) sits on the projectile
    mesh.matrix.setPosition(at.x + x.x * pivot, at.y + x.y * pivot, at.z + x.z * pivot);
    mesh.matrixWorldNeedsUpdate = true;
  }

  /** Turn a card flat-on to the eye, `size` across. */
  face(mesh, at, size, eye, spin = 0) {
    mesh.matrix.lookAt(eye, at, _up);
    if (spin) mesh.matrix.multiply(_m.makeRotationZ(spin));
    mesh.matrix.scale(_a.set(size, size, size));
    mesh.matrix.setPosition(at);
    mesh.matrixWorldNeedsUpdate = true;
  }

  tick(dt, age) {
    const s = this.size;
    const eye = this.eye(_eye);
    if (!this.boom) {
      const grow = ease(age / 0.14);
      const back = _d.copy(this.heading).multiplyScalar(-1);
      for (const c of this.comets) {
        const long = c.long * s * grow * (0.9 + 0.1 * Math.sin(age * 13 + c.roll));
        this.card(c.mesh, this.at, back, long, c.wide * s * (0.6 + 0.4 * grow), eye, c.roll, 0.35);
      }
      this.face(this.head, this.at, 1.35 * s * grow, eye, age * 1.3);
      this.glow.position.copy(this.at);
      this.glow.scale.setScalar(Math.max(0.001, 1.7 * s * grow * (1 + Math.sin(age * 37) * 0.06)));
      if (this.at.y > -40) {
        // embers peel off all along the flame, not just at the head
        const from = this.at.clone().addScaledVector(back, Math.random() * 3.2 * s);
        this.embers.emit(s > 1 ? 5 : 3, from, 1.4, 0.9, 0.9, age, 0.5 * s);
      }
      this.shine(this.at, 30 * s * (1 + Math.sin(age * 31) * 0.1), 8 + 4 * s, dt);
      return;
    }
    const t = age - this.boom.t0;
    const r = this.boom.radius;
    if (this.boom.style === 'none') {
      // gone out: the light dies with it and the last embers drift
      this.shine(this.at, 0, 8, dt);
      return;
    }
    const ringOnly = this.boom.style === 'ring';
    // lifted clear of the ground, so the card of fire is not cut off along its lower edge
    const centre = _d.set(this.at.x, Math.max(r * 0.75, this.at.y), this.at.z);
    const burn = clamp01(t / 0.6);
    this.blasts.forEach((b, k) => {
      b.material.uniforms.uAge.value = clamp01(burn * (k ? 0.85 : 1));
      b.material.uniforms.uOpacity.value = 1 - clamp01((t - 0.4) / 0.25);
      this.face(b, centre, r * (k ? 2.0 : 1.7), eye, k ? 1.9 : 0);
    });
    // smoke follows, rising and thinning
    this.smoke.visible = !ringOnly && t > 0.22;
    this.smoke.scale.setScalar(Math.max(0.001, r * (0.55 + 0.6 * clamp01((t - 0.22) / 1.2))));
    this.smoke.position.y = centre.y + Math.max(0, t - 0.22) * 1.3;
    this.smoke.material.uniforms.uCut.value = 0.3 + clamp01((t - 0.3) / 1.3) * 0.5;
    this.smoke.material.uniforms.uOpacity.value = 0.7 * ease((t - 0.22) / 0.2) * (1 - clamp01((t - 0.75) / 1.0));
    const wave = this.wave.material.uniforms;
    wave.uAge.value = clamp01(t / 1.5);
    wave.uRadius.value = 0.6 + r * 0.72;
    wave.uSize.value = 0.05 + 0.005 * r;
    this.pool.scale.setScalar(r * 1.6);
    this.pool.material.uniforms.uOpacity.value = 0.8 * Math.pow(1 - clamp01(t / 0.7), 2);
    this.scorch.scale.setScalar(r * 0.95);
    this.scorch.material.uniforms.uOpacity.value = 0.85 * ease(t / 0.15) * (1 - clamp01((t - 1.2) / 0.7));
    this.shine(centre, 70 * r * Math.pow(1 - clamp01(t / 0.6), 2), 8 + r * 4, dt);
  }
}
/* ================================================================== six more, in forms none of the others take */

/**
 * A ribbon whose points are moved every frame: u (uv.x) runs along it, v (uv.y) across, so the energy shader's
 * soft top and bottom are its soft edges and its tail power fades it along its length.
 */
function strip(n) {
  const g = new BufferGeometry();
  const uv = new Float32Array((n + 1) * 4), nor = new Float32Array((n + 1) * 6), idx = [];
  for (let i = 0; i <= n; i++) {
    uv.set([i / n, 0, i / n, 1], i * 4);
    nor.set([0, 1, 0, 0, 1, 0], i * 6);
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array((n + 1) * 6), 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.userData.n = n;
  return g;
}

/** Lay a strip through `point(i, out)`, `width(i)` wide either side along `across` (a vector, or `across(i, out)`). */
function layStrip(g, point, acrossOf, width) {
  const pos = g.attributes.position;
  for (let i = 0; i <= g.userData.n; i++) {
    point(i, _p);
    // the width's direction: one vector for the whole strip, or worked out point by point
    const across = typeof acrossOf === 'function' ? acrossOf(i, _ax) : acrossOf;
    const w = width(i);
    pos.setXYZ(i * 2, _p.x - across.x * w, _p.y - across.y * w, _p.z - across.z * w);
    pos.setXYZ(i * 2 + 1, _p.x + across.x * w, _p.y + across.y * w, _p.z + across.z * w);
  }
  pos.needsUpdate = true;
}
const _p = new Vector3(), _q = new Vector3(), _w = new Vector3(), _ax = new Vector3();

/** Where the camera is, in a form's own space (the effects' root sits at ground height). */
function eyeIn(form, out) {
  form.ctx.camera.getWorldPosition(out);
  out.y -= form.ctx.scene.position.y;
  return out;
}

/* ---------------------------------------------------------------- Chain Arc */
/** Lightning that does not fly straight: it leaps from point to point down the line, each leap a fresh jagged arc. */
class ChainArc extends Form {
  life = 2.0;
  lightColor = 0x9fd0ff;

  build() {
    const hops = 5;
    this.nodes = [this.origin.clone().setY(1.25)];
    for (let i = 1; i <= hops; i++) {
      const p = this.origin.clone().addScaledVector(this.dir, (i / hops) * this.distance);
      p.addScaledVector(this.side, (i % 2 ? 1 : -1) * (0.9 + rnd(i, 3) * 1.1));
      p.y = 0.8 + rnd(i, 5) * 0.9;
      this.nodes.push(p);
    }
    this.links = [];
    for (let i = 0; i < hops; i++) {
      const strands = [0, 1, 2].map((k) => {
        const g = this.own(strip(14));
        const m = this.mesh(g, this.energy(k ? 0xcfe6ff : 0xffffff, k ? 0x2f6cff : 0x7fc0ff, { softBottom: 0.5, softTop: 0.5, softU: 0.35, boost: 1.6 }));
        m.frustumCulled = false;
        return { g, m, k };
      });
      const at = this.nodes[i + 1];
      const ball = this.mesh(GEO.ball, this.energy(0xffffff, 0x6ab4ff, { core: 1.5, boost: 2.5 }));
      ball.position.copy(at);
      const ring = this.glyph(3, 0xffffff, 0x6ab4ff, 0.3);
      ring.position.x = at.x;
      ring.position.z = at.z;
      const burn = this.glyph(4, 0x0c1220, 0x0c1220, 0.9, this.group, true);
      burn.position.x = at.x;
      burn.position.z = at.z;
      this.links.push({ strands, ball, ring, burn, at: 0.1 + i * 0.15, hit: false });
    }
    this.bits = this.sparks(520, 0xffffff, 0x3a7cff, 0.13, 6);
    this.redraw = 0;
  }

  tick(dt, age) {
    this.redraw -= dt;
    const fresh = this.redraw <= 0;
    if (fresh) this.redraw = 0.04;
    const eye = eyeIn(this, _eye);
    let power = 0;
    let where = this.nodes[0];
    this.links.forEach((link, i) => {
      const a = this.nodes[i], b = this.nodes[i + 1];
      const t = age - link.at;
      const hold = ease((link.at + 1.15 - age) / 0.4);
      const live = t > 0 && hold > 0;
      const reach = ease(t / 0.07);
      _w.subVectors(b, a).cross(_q.subVectors(eye, a)).normalize();
      for (const s of link.strands) {
        s.m.visible = live;
        if (!live) continue;
        s.m.material.uniforms.uOpacity.value = hold * (s.k ? 0.55 : 1) * (0.65 + 0.35 * Math.random());
        if (!fresh) continue;
        const wild = s.k ? 0.55 : 0.26;
        layStrip(s.g, (j, out) => {
          const u = (j / 14) * reach;
          const bow = Math.sin(u * Math.PI) * wild;
          out.lerpVectors(a, b, u);
          out.x += (Math.random() - 0.5) * bow;
          out.y += (Math.random() - 0.5) * bow;
          out.z += (Math.random() - 0.5) * bow;
        }, _w, () => (s.k ? 0.035 : 0.075) * (0.6 + 0.4 * hold));
      }
      const pulse = live ? hold * (0.75 + 0.25 * Math.sin(age * 60 + i)) : 0;
      link.ball.visible = live;
      link.ball.scale.setScalar(Math.max(0.001, 0.26 * pulse));
      if (t > 0 && !link.hit) {
        link.hit = true;
        this.bits.emit(26, b, 3.4, 2.4, 0.6, age);
        this.ctx.shake.add(0.12);
      }
      if (live && Math.random() < 0.5) this.bits.emit(1, _p.lerpVectors(a, b, Math.random()), 1.2, 0.6, 0.4, age);
      const after = t / 0.5;
      link.ring.visible = after > 0 && after < 1;
      if (link.ring.visible) {
        link.ring.scale.setScalar(0.3 + after * 1.5);
        link.ring.material.uniforms.uReveal.value = after;
        link.ring.material.uniforms.uOpacity.value = 1 - after;
      }
      link.burn.material.uniforms.uOpacity.value = t > 0 ? 0.7 * ease(t / 0.1) * ease((this.life - age) / 0.6) : 0;
      if (live) {
        power += hold;
        where = b;
      }
    });
    this.shine(where, 26 * Math.min(2, power) * (0.7 + 0.3 * Math.random()), 9, dt);
  }
}

/* ---------------------------------------------------------------- Crescent Wave */
/**
 * A crescent of light standing upright — its foot on the ground, its horns curving back — thrown down the line.
 * It is small when it leaves her and grows taller all the way to the target, cutting a line in the ground under it.
 *
 * The crescent is an arc in the upright plane of the cast (forward and up). It is drawn twice over: once as a
 * blade lying in that plane, fat in the middle and tapering to the horns, which is what is seen from the side;
 * and once as a sheet across it, which is what is seen from behind or in front. Two fainter copies follow.
 */
class CrescentWave extends Form {
  life = 1.7;
  lightColor = 0x7dffd6;

  build() {
    this.travel = 0.85;
    this.half = 1.15;                // the arc runs this many radians above and below level
    this.sizes = [0.55, 2.7];        // its radius as it leaves her, and at the target: height is about 1.8 × this
    const blade = (core, edge, o) => this.energy(core, edge, { scale: [5, 1.2], scroll: [-2.5, 0.6], softBottom: 0.5, softTop: 0.5, softU: 0.55, boost: 1.3, ...o });
    this.layers = [
      { lag: 0, size: 1, mats: [blade(0xffffff, 0x9dffe4, { cut: 0.02 }), blade(0xeafff8, 0x4fe6c0, { cut: 0.1, opacity: 0.7 })] },
      { lag: 0.45, size: 0.9, mats: [blade(0xbffff0, 0x1fd6a8, { cut: 0.2, opacity: 0.55 }), blade(0x9dffe4, 0x1fd6a8, { cut: 0.25, opacity: 0.4 })] },
      { lag: 0.95, size: 0.78, mats: [blade(0x8af5d8, 0x0fa888, { cut: 0.3, opacity: 0.35 }), blade(0x8af5d8, 0x0fa888, { cut: 0.34, opacity: 0.25 })] },
    ];
    for (const layer of this.layers) {
      layer.inPlane = this.own(strip(22));
      layer.across = this.own(strip(22));
      layer.meshes = [this.mesh(layer.inPlane, layer.mats[0]), this.mesh(layer.across, layer.mats[1])];
      for (const m of layer.meshes) m.frustumCulled = false;
      layer.base = layer.mats.map((m) => m.uniforms.uOpacity.value);
    }
    // the line it cuts along the ground
    this.scar = this.own(strip(20));
    this.scarMesh = this.mesh(this.scar, this.energy(0xe6fff8, 0x1fd6a8, { softBottom: 0.5, softTop: 0.5, softU: 0.5, scale: [10, 1], scroll: [-1.5, 0], cut: 0.1, boost: 0.8 }));
    this.scarMesh.frustumCulled = false;
    this.burn = this.own(strip(20));
    this.burnMesh = this.mesh(this.burn, this.energy(0x06100c, 0x06100c, { solid: true, softBottom: 0.5, softTop: 0.5, softU: 0.4, boost: 0, opacity: 0.6 }));
    this.burnMesh.frustumCulled = false;
    this.burnMesh.renderOrder = 1;
    this.spray = this.sparks(620, 0xffffff, 0x1fd6a8, 0.14, 4);
    this.up = new Vector3(0, 1, 0);
  }

  /** Lay one crescent: its leading point `along` the line, `radius` in size. */
  lay(layer, along, radius) {
    const A = this.half;
    const cx = this.origin.x + this.dir.x * (along - radius), cz = this.origin.z + this.dir.z * (along - radius);
    const cy = radius * Math.sin(A) + 0.04;   // so the lower horn just touches the ground
    const point = (j, out) => {
      const a = -A + (j / 22) * 2 * A;
      const f = Math.cos(a) * radius;
      return out.set(cx + this.dir.x * f, cy + Math.sin(a) * radius, cz + this.dir.z * f);
    };
    const fat = (j) => Math.pow(Math.sin((j / 22) * Math.PI), 0.75);
    // the blade: its width runs outward from the arc's centre, so it lies in the upright plane
    layStrip(layer.inPlane, point, (j, out) => {
      const a = -A + (j / 22) * 2 * A;
      return out.set(this.dir.x * Math.cos(a), Math.sin(a), this.dir.z * Math.cos(a));
    }, (j) => 0.05 + radius * 0.2 * fat(j));
    // the sheet: its width runs sideways, so the same arc is seen from behind
    layStrip(layer.across, point, this.side, (j) => 0.04 + radius * 0.13 * fat(j));
  }

  tick(dt, age) {
    const go = ease(age / this.travel);
    const fade = ease((this.life - age) / 0.45);
    const arrived = age >= this.travel;
    const dying = arrived ? ease((age - this.travel) / 0.3) : 0;
    this.layers.forEach((layer) => {
      const g = ease((age - layer.lag * 0.12) / this.travel);
      const radius = (this.sizes[0] + (this.sizes[1] - this.sizes[0]) * g) * layer.size;
      const along = Math.max(radius * 0.6, 0.5 + g * (this.distance - 0.5) - layer.lag * (1 - dying));
      this.lay(layer, along, radius * (1 + Math.sin(age * 34 + layer.lag * 7) * 0.02));
      layer.mats.forEach((m, k) => { m.uniforms.uOpacity.value = layer.base[k] * ease(age / 0.07) * (1 - dying) * fade; });
    });
    const along = 0.5 + go * (this.distance - 0.5);
    const radius = this.sizes[0] + (this.sizes[1] - this.sizes[0]) * go;
    const foot = _q.copy(this.origin).addScaledVector(this.dir, along).setY(0.1);
    const line = (j, out) => out.copy(this.origin).addScaledVector(this.dir, 0.5 + (j / 20) * (along - 0.5)).setY(0.07);
    layStrip(this.scar, line, this.side, (j) => 0.06 + 0.2 * (j / 20) * go);
    layStrip(this.burn, (j, out) => line(j, out).setY(0.05), this.side, (j) => 0.12 + 0.34 * (j / 20) * go);
    this.scarMesh.material.uniforms.uOpacity.value = 0.8 * fade;
    this.burnMesh.material.uniforms.uOpacity.value = 0.6 * ease(age / 0.2) * fade;
    if (!arrived) {
      // grit off the ground where the lower horn drags, and light shed from the upper one
      this.spray.emit(4, _p.copy(foot), 2.4, 2.8 + radius, 0.5, age, 0.25);
      this.spray.emit(2, _p.copy(foot).setY(radius * 1.75), 1.2, 0.4, 0.5, age, 0.3);
    } else if (!this.done) {
      this.done = true;
      for (let k = 0; k < 6; k++) this.spray.emit(22, _p.copy(foot).setY(0.3 + k * radius * 0.32), 4.5, 2.5, 0.8, age, 0.4);
      this.ctx.shake.add(0.4);
    }
    // It ends by thinning out where it arrived: no column of light, no ring on the ground.
    this.shine(foot.setY(radius), (26 + 14 * go) * fade * (1 - dying), 11, dt);
  }
}

/* ---------------------------------------------------------------- Gravity Well */
/** The only one that pulls: a dark sphere opens over the target, drags everything round it inward, and collapses. */
class GravityWell extends Form {
  life = 3.2;
  lightColor = 0xb07cff;

  build() {
    this.radius = 3.4;
    this.centre = new Group();
    this.centre.position.copy(this.target).setY(1.6);
    this.group.add(this.centre);
    this.core = this.mesh(GEO.ball, this.energy(0x05030a, 0x05030a, { solid: true, boost: 0, opacity: 1 }), this.centre);
    this.rim = this.mesh(GEO.ball, this.energy(0xffffff, 0x9a5cff, { rim: 2.2, boost: 2 }), this.centre);
    this.haze = this.mesh(GEO.ball, this.energy(0xc79bff, 0x3a1a8a, { scale: [3, 5], scroll: [1.4, 0.3], cut: 0.3, rim: 0.6, opacity: 0.5 }), this.centre);
    // the disc of matter circling it: flat crescents on a tilted ring
    this.disc = new Group();
    this.disc.rotation.set(0.42, 0, 0.18);
    this.centre.add(this.disc);
    const band = this.energy(0xffffff, 0xa46bff, { scale: [8, 1.2], scroll: [-4, 0], tail: 1.2, softBottom: 0.45, softTop: 0.45, cut: 0.1, boost: 1.6 });
    for (let i = 0; i < 5; i++) {
      const one = new Group();
      one.rotation.y = (i / 5) * TAU;
      one.scale.setScalar(0.75 + rnd(i, 2) * 0.5);
      this.disc.add(one);
      this.mesh(GEO.bladeFlat, band, one);
    }
    this.band = band;
    this.mark = this.glyph(1, 0xe6d2ff, 0x7a3cff, this.radius);
    this.mark.position.x = this.target.x;
    this.mark.position.z = this.target.z;
    this.ring = this.glyph(3, 0xffffff, 0xa46bff, 0.3);
    this.ring.position.x = this.target.x;
    this.ring.position.z = this.target.z;
    this.dust = this.sparks(700, 0xffffff, 0x7a3cff, 0.13, 0);
    this.out = this.sparks(300, 0xffffff, 0xa46bff, 0.16, 5);
    this.collapse = 2.35;
  }

  tick(dt, age) {
    const c = this.centre.position;
    const open = ease(age / 0.5);
    const closing = ease((age - this.collapse) / 0.22);
    const size = (0.25 + 0.7 * open + 0.12 * Math.sin(age * 5)) * (1 - closing);
    this.core.scale.setScalar(Math.max(0.001, size));
    this.rim.scale.setScalar(Math.max(0.001, size * 1.12));
    this.haze.scale.setScalar(Math.max(0.001, size * 1.9));
    this.disc.rotation.y = -(age * 3 + age * age * 1.6);
    this.disc.scale.setScalar(Math.max(0.001, (0.6 + 1.7 * open) * (1 - closing)));
    this.band.uniforms.uOpacity.value = open * (1 - closing);
    this.mark.material.uniforms.uOpacity.value = 0.8 * open * (1 - closing);
    this.mark.scale.setScalar(Math.max(0.001, this.radius * (1 - 0.25 * ease((age - 1) / 1.3)) * (1 - closing)));
    // everything near is drawn in: sparks are born out on a ring and thrown at the centre, curling as they go
    if (age < this.collapse) {
      const n = 3 + Math.floor(open * 5);
      for (let k = 0; k < n; k++) {
        const a = Math.random() * TAU;
        const r = this.radius * (0.7 + Math.random() * 0.6);
        _p.set(c.x + Math.cos(a) * r, 0.15 + Math.random() * 2.6, c.z + Math.sin(a) * r);
        const pull = 2.2 + open * 2.2;
        _q.subVectors(c, _p).normalize().multiplyScalar(pull);
        _q.x += -Math.sin(a) * pull * 0.55;   // sideways, so it spirals in rather than falling straight
        _q.z += Math.cos(a) * pull * 0.55;
        this.dust.put(_p, _q, 0.75, age);
      }
    } else if (!this.burst) {
      this.burst = true;
      this.out.emit(160, c, 8, 3, 0.9, age, 0.2);
      this.ctx.shake.add(0.7);
    }
    const after = (age - this.collapse - 0.1) / 0.6;
    this.ring.visible = after > 0 && after < 1;
    if (this.ring.visible) {
      this.ring.scale.setScalar(0.5 + after * this.radius * 1.5);
      this.ring.material.uniforms.uReveal.value = after;
      this.ring.material.uniforms.uOpacity.value = 1 - after;
    }
    const flash = Math.max(0, 1 - Math.abs(age - this.collapse - 0.2) / 0.25);
    this.shine(c, 14 * open * (1 - closing) + 120 * flash, 14, dt);
  }
}

/* ---------------------------------------------------------------- Twin Helix */
/** Two lights wind round each other down the line, drawing a double helix behind them, and burst where they meet. */
class TwinHelix extends Form {
  life = 2.0;
  lightColor = 0xffa0d0;

  build() {
    this.flight = 0.95;
    this.turns = 3;
    const colours = [[0xffffff, 0xff5aa8], [0xffffff, 0x4ad8ff]];
    this.strands = colours.map(([core, edge], k) => {
      const g = this.own(strip(40));
      const trail = this.mesh(g, this.energy(core, edge, { softBottom: 0.5, softTop: 0.5, tail: 1.1, scale: [8, 1], scroll: [-3, 0], cut: 0.05, boost: 1.5 }));
      trail.frustumCulled = false;
      const head = this.mesh(GEO.ball, this.energy(0xffffff, edge, { core: 1.4, boost: 3 }));
      const halo = this.mesh(GEO.ball, this.energy(edge, edge, { core: 2.4, opacity: 0.5 }));
      return { g, trail, head, halo, phase: k * Math.PI, bits: this.sparks(260, 0xffffff, edge, 0.13, 2) };
    });
    this.column = this.mesh(GEO.pillar, this.energy(0xffffff, 0xd9a0ff, { scale: [6, 0.6], scroll: [0.5, -4], cut: 0.15, core: 1.2, softBottom: 0.02, softTop: 0.6, opacity: 0.7 }));
    this.column.position.copy(this.target).setY(0);
    this.ring = this.glyph(3, 0xffffff, 0xd9a0ff, 0.3);
    this.ring.position.x = this.target.x;
    this.ring.position.z = this.target.z;
    this.pool = this.glyph(2, 0xffffff, 0xd9a0ff, 2.4);
    this.pool.position.x = this.target.x;
    this.pool.position.z = this.target.z;
  }

  /** Where a strand is `u` (0..1) of the way down the line. */
  at(u, phase, out) {
    const a = u * this.turns * TAU + phase;
    const r = 0.75 * Math.sin(Math.min(1, u * 5) * Math.PI / 2) * (1 - Math.pow(u, 6));
    return out.copy(this.origin).addScaledVector(this.dir, u * this.distance).addScaledVector(this.side, Math.cos(a) * r).setY(1.25 + Math.sin(a) * r);
  }

  tick(dt, age) {
    const u = Math.min(1, age / this.flight);
    const eye = eyeIn(this, _eye);
    const gone = ease((age - this.flight) / 0.45);
    for (const s of this.strands) {
      this.at(u, s.phase, s.head.position);
      s.halo.position.copy(s.head.position);
      s.head.scale.setScalar(Math.max(0.001, 0.2 * (1 - gone)));
      s.halo.scale.setScalar(Math.max(0.001, 0.5 * (1 - gone) * (1 + Math.sin(age * 40 + s.phase) * 0.1)));
      // the ribbon faces the eye: its width lies across both the flight line and the line of sight
      _w.copy(this.dir).cross(_q.subVectors(eye, s.head.position)).normalize();
      const tail = Math.max(0, u - 0.55);
      layStrip(s.g, (j, out) => this.at(u - (j / 40) * (u - tail), s.phase, out), _w, (j) => 0.13 * (1 - j / 40) + 0.02);
      s.trail.material.uniforms.uOpacity.value = 1 - gone;
      if (u < 1) s.bits.emit(2, s.head.position, 0.8, 0.3, 0.5, age, 0.1);
    }
    const t = age - this.flight;
    if (t > 0 && !this.met) {
      this.met = true;
      for (const s of this.strands) s.bits.emit(90, _p.copy(this.target).setY(1.2), 5.5, 4, 0.8, age, 0.3);
      this.ctx.shake.add(0.45);
    }
    const up = ease(t / 0.12), hold = ease((this.flight + 0.75 - age) / 0.4);
    this.column.visible = t > 0 && hold > 0;
    this.column.scale.set(Math.max(0.001, 2.4 * hold), Math.max(0.001, 7 * up), Math.max(0.001, 2.4 * hold));
    this.pool.material.uniforms.uOpacity.value = t > 0 ? 0.8 * hold : 0;
    const after = t / 0.55;
    this.ring.visible = after > 0 && after < 1;
    if (this.ring.visible) {
      this.ring.scale.setScalar(0.4 + after * 3.4);
      this.ring.material.uniforms.uReveal.value = after;
      this.ring.material.uniforms.uOpacity.value = 1 - after;
    }
    this.shine(t > 0 ? _p.copy(this.target).setY(1.5) : this.strands[0].head.position, t > 0 ? 80 * hold : 24, 11, dt);
  }
}

/* ---------------------------------------------------------------- Lotus Bloom */
/** A bud of light stands up out of the ground and opens, ring of petals after ring, then lets its petals go. */
class LotusBloom extends Form {
  life = 3.4;
  lightColor = 0xff9ad0;

  build() {
    this.group.position.copy(this.target).setY(0);
    const leaf = this.own(new PlaneGeometry(0.9, 1.9, 1, 8));
    leaf.translate(0, 0.95, 0);   // hinged at its foot
    const petal = (core, edge, o = {}) => this.energy(core, edge, { softU: 0.9, softTop: 0.35, softBottom: 0.05, scale: [2, 3], scroll: [0, -0.5], cut: 0.0, boost: 0.45, bend: 0.03, opacity: 0.8, ...o });
    this.rings = [
      { count: 5, open: 0.5, length: 0.8, delay: 0.75, mat: petal(0xffffff, 0xffd0ec) },
      { count: 7, open: 0.95, length: 1.15, delay: 0.5, mat: petal(0xffe6f4, 0xff6ab8) },
      { count: 9, open: 1.32, length: 1.5, delay: 0.25, mat: petal(0xffc0e0, 0xc02a8a, { opacity: 0.85 }) },
    ];
    this.rings.forEach((ring, r) => {
      ring.hinges = [];
      for (let i = 0; i < ring.count; i++) {
        const turn = new Group();
        turn.rotation.y = (i / ring.count) * TAU + r * 0.4;
        this.group.add(turn);
        const hinge = new Group();
        hinge.position.z = 0.12 + r * 0.1;
        turn.add(hinge);
        this.mesh(leaf, ring.mat, hinge).scale.set(ring.length * 0.75, ring.length, 1);
        ring.hinges.push(hinge);
      }
    });
    this.heart = this.mesh(GEO.ball, this.energy(0xffffff, 0xffe08a, { core: 1.3, boost: 2.5 }));
    this.glow = this.mesh(GEO.pillar, this.energy(0xfff1c8, 0xff9ad0, { scale: [5, 0.5], scroll: [0.3, -2.5], cut: 0.2, core: 1.2, softBottom: 0.02, softTop: 0.7, opacity: 0.2 }));
    this.pad = this.glyph(1, 0xffe6f4, 0xff6ab8, 2.2);
    this.pool = this.glyph(2, 0xffd0ec, 0xff6ab8, 3.2);
    this.pollen = this.sparks(520, 0xffffff, 0xff6ab8, 0.13, -1.6);
    this.letGo = 2.3;
  }

  tick(dt, age) {
    const fade = ease((this.life - age) / 0.6);
    const rise = outBack(age / 0.45);
    const drift = ease((age - this.letGo) / 0.9);
    this.rings.forEach((ring, r) => {
      const open = outBack((age - ring.delay) / 0.75);
      const sway = Math.sin(age * 2.2 + r) * 0.05;
      ring.hinges.forEach((hinge, i) => {
        hinge.rotation.x = 0.06 + ring.open * open + sway + drift * 0.5;
        hinge.position.y = drift * (1.2 + r * 0.9 + rnd(i, r) * 1.2);   // let go: they lift away
        hinge.scale.setScalar(Math.max(0.001, rise * (1 - drift * 0.6)));
      });
      ring.mat.uniforms.uOpacity.value = 0.8 * fade * (1 - drift);
    });
    this.heart.position.y = 0.5 + drift * 1.5;
    this.heart.scale.setScalar(Math.max(0.001, (0.22 + 0.05 * Math.sin(age * 7)) * rise * fade));
    this.glow.scale.set(1.6, Math.max(0.001, 5 * ease((age - 0.9) / 0.6) * fade), 1.6);
    this.pad.material.uniforms.uOpacity.value = 0.8 * fade * ease(age / 0.4);
    this.pool.material.uniforms.uOpacity.value = 0.45 * fade * ease(age / 0.6);
    if (age > 0.8 && age < this.letGo && Math.random() < 0.7) this.pollen.emit(2, _p.set(0, 0.6, 0), 0.9, 1.2, 1.1, age, 0.5);
    if (age >= this.letGo && !this.shed) {
      this.shed = true;
      this.pollen.emit(120, _p.set(0, 0.9, 0), 2.6, 2.2, 1.3, age, 1.2);
    }
    this.shine(_p.set(this.target.x, 1.2, this.target.z), 14 * fade * rise, 9, dt);
  }
}

/* ---------------------------------------------------------------- Prism Fan */
/** Not one line but a hand of them: rays of every colour snap open from her like a fan and each one lands its own hit. */
class PrismFan extends Form {
  life = 1.8;
  lightColor = 0xffffff;

  build() {
    const hues = [0xff4a6a, 0xff9a3a, 0xffe14a, 0x6aff7a, 0x4ad8ff, 0x6a7cff, 0xc86aff];
    this.spread = 0.62;   // half the fan's angle, radians
    this.rays = hues.map((hue, i) => {
      const g = this.own(strip(10));
      const beam = this.mesh(g, this.energy(0xffffff, hue, { softBottom: 0.5, softTop: 0.5, softU: 0.25, scale: [9, 1], scroll: [-6, 0], cut: 0.02, boost: 1.3 }));
      beam.frustumCulled = false;
      const flat = this.own(strip(10));
      const ground = this.mesh(flat, this.energy(hue, hue, { softBottom: 0.5, softTop: 0.5, softU: 0.4, opacity: 0.35 }));
      ground.frustumCulled = false;
      const tip = this.glyph(3, 0xffffff, hue, 0.3);
      const k = i / (hues.length - 1) * 2 - 1;   // -1 .. 1 across the fan
      return { g, beam, flat, ground, tip, k, hit: false, bits: this.sparks(120, 0xffffff, hue, 0.13, 5) };
    });
    this.hand = this.origin.clone().setY(1.25);
    this.core = this.mesh(GEO.ball, this.energy(0xffffff, 0xffffff, { core: 1.3, boost: 3 }));
    this.core.position.copy(this.hand);
  }

  tick(dt, age) {
    const open = outBack(age / 0.28);          // the fan snapping open
    const grow = ease((age - 0.05) / 0.22);    // the rays reaching out
    const hold = ease((this.life - 0.55 - age) / 0.5);
    const eye = eyeIn(this, _eye);
    const base = Math.atan2(this.dir.x, this.dir.z);
    this.core.scale.setScalar(Math.max(0.001, 0.2 * hold * (1 + Math.sin(age * 50) * 0.1)));
    for (const r of this.rays) {
      const a = base + r.k * this.spread * open;
      const heading = _q.set(Math.sin(a), 0, Math.cos(a));
      const length = this.distance * grow * (1 - 0.12 * Math.abs(r.k));
      const end = _p.copy(this.hand).addScaledVector(heading, length);
      end.y = 1.25 - 0.9 * grow;   // each ray comes down to strike the ground
      const endX = end.x, endY = end.y, endZ = end.z;
      _w.copy(heading).cross(_c.subVectors(eye, this.hand)).normalize();
      const hx = heading.x, hz = heading.z;
      layStrip(r.g, (j, out) => out.set(this.hand.x + (endX - this.hand.x) * (j / 10), this.hand.y + (endY - this.hand.y) * (j / 10), this.hand.z + (endZ - this.hand.z) * (j / 10)), _w, (j) => (0.03 + 0.09 * (j / 10)) * hold);
      _w.set(hz, 0, -hx);
      layStrip(r.flat, (j, out) => out.set(this.hand.x + hx * length * (j / 10), 0.06, this.hand.z + hz * length * (j / 10)), _w, (j) => 0.05 + 0.2 * (j / 10));
      r.beam.material.uniforms.uOpacity.value = hold * (0.8 + 0.2 * Math.random());
      r.ground.material.uniforms.uOpacity.value = 0.35 * hold * grow;
      r.tip.position.set(endX, r.tip.position.y, endZ);
      if (grow >= 1 && !r.hit) {
        r.hit = true;
        r.hitAt = age;
        r.bits.emit(24, _p.set(endX, 0.3, endZ), 3, 3, 0.6, age);
        this.ctx.shake.add(0.05);
      }
      const after = r.hit ? ((age - r.hitAt) % 0.5) / 0.5 : -1;
      r.tip.visible = after >= 0 && hold > 0;
      if (r.tip.visible) {
        r.tip.scale.setScalar(0.25 + after * 1.1);
        r.tip.material.uniforms.uReveal.value = after;
        r.tip.material.uniforms.uOpacity.value = (1 - after) * hold;
      }
      if (r.hit && hold > 0.3 && Math.random() < 0.3) r.bits.emit(1, _p.set(endX, 0.3, endZ), 1.4, 1.8, 0.5, age);
    }
    this.shine(this.hand, 12 * hold, 12, dt);
  }
}

/* ================================================================== Thornmaw's attacks */
/**
 * The five things Thornmaw does, drawn in the same manner as the casts above: scrolling-noise energy, ground
 * glyphs, GPU sparks, a pooled light. Each is shown on the ground before it lands (the fight's rule), then lands.
 *
 *   sweep    a ring fills in round it, then thorned vines whip round at that reach
 *   breath   a wedge is lit on the ground, then sheets of flame and sparks pour down it
 *   puddle   a pool opens and spreads, rippling, with a bright rim
 *   charge   a strip of light shows the line, then it is torn along by a crackling trail
 *   strike   a ring marks the spot, then a bolt comes down into it
 *
 * Unlike the casts these are placed at an absolute ground height (`y`) and take their timings from the fight,
 * so what is drawn lands on the same frame the damage does. `cancel()` fades one out early.
 */
class BossFx extends Form {
  constructor(ctx, p) {
    super(ctx);
    this.p = p;
  }

  begin() {
    this.group.position.set(this.p.x, this.p.y ?? 0, this.p.z);
    this.color = new Color(this.p.tint ?? 0xffffff);
    // ground marks are drawn in the attack's own colour, a little lightened, not in white
    this.pale = new Color(this.p.tint ?? 0xffffff).lerp(new Color(0xffffff), 0.35).getHex();
    this.light = this.ctx.lights.acquire();
    this.build();
    this.update(0);
  }

  /** The camera, in this effect's own space (it stands at the attack's own spot on the ground). */
  eye(out) {
    this.ctx.camera.getWorldPosition(out);
    return out.sub(this.group.position);
  }

  /** The pooled light, given a point in this effect's own space. (The pool hangs under the casts' root.) */
  glow(x, y, z, intensity, reach, dt) {
    if (!this.light) return;
    const root = this.ctx.scene.position;
    this.ctx.lights.set(this.light, _lp.set(this.group.position.x + x - root.x, this.group.position.y + y - root.y, this.group.position.z + z - root.z), this.color, intensity, reach, dt);
  }

  cancel() {
    this.life = Math.min(this.life, this.age + 0.25);
  }

  /** 1, falling to 0 over the last quarter second. */
  get out() {
    return ease((this.life - this.age) / 0.25);
  }
}
const _lp = new Vector3();

/** A flat sector of a unit disc, from its point outward: u (uv.x) runs out along it, v (uv.y) across it. */
function wedge(halfAngle, across = 18, along = 10) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= along; j++) {
    for (let i = 0; i <= across; i++) {
      const a = -halfAngle + (i / across) * 2 * halfAngle;
      const r = j / along;
      pos.push(Math.sin(a) * r, 0, Math.cos(a) * r);
      uv.push(r, i / across);
    }
  }
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < across; i++) {
      const a = j * (across + 1) + i, b = a + across + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ---------------------------------------------------------------- vine sweep / lash */
class ThornSweep extends BossFx {
  build() {
    const { radius, windup, tint } = this.p;
    this.life = windup + 1.0;
    this.mark = this.glyph(1, this.pale, tint, radius);
    this.pool = this.glyph(2, this.pale, tint, radius * 1.05);
    this.scorch = this.glyph(4, 0x120c08, 0x120c08, radius, this.group, true);
    this.ring = this.glyph(3, this.pale, tint, 0.3);
    const lash = { scale: [9, 1.5], scroll: [-5, 0], tail: 1.2, softBottom: 0.45, softTop: 0.45, boost: 1.3, cut: 0.1 };
    this.mats = [this.energy(0xe2ffb8, 0x2f8a2a, lash), this.energy(0xffffff, tint, { ...lash, tail: 1.7 })];
    this.whips = new Group();
    this.whips.position.y = 0.9;
    this.group.add(this.whips);
    for (let i = 0; i < 6; i++) {
      const one = new Group();
      one.rotation.y = (i / 6) * TAU;
      one.position.y = (i % 3) * 0.35 - 0.3;
      this.whips.add(one);
      this.mesh(GEO.bladeFlat, this.mats[i % 2], one);
      this.mesh(GEO.bladeEdge, this.mats[i % 2], one);
    }
    this.bits = this.sparks(420, 0xffffff, tint, 0.15, 5);
  }

  tick(dt, age) {
    const { radius, windup } = this.p;
    const k = clamp01(age / windup);
    const t = age - windup;
    const out = this.out;
    const gone = t > 0 ? 1 - clamp01(t / 0.3) : 1;
    this.mark.material.uniforms.uOpacity.value = (0.2 + 0.8 * k) * gone * out;
    this.pool.material.uniforms.uOpacity.value = 0.55 * k * k * gone * out;
    // the vines come round: out to the marked reach, one fast turn, and gone
    this.whips.visible = t > 0 && t < 0.5;
    if (this.whips.visible) {
      const r = radius * (0.35 + 0.65 * ease(t / 0.1));
      this.whips.scale.set(r, 1, r);
      this.whips.rotation.y = -t * 17;
      for (const m of this.mats) m.uniforms.uOpacity.value = 1 - clamp01((t - 0.28) / 0.22);
    }
    if (t > 0 && !this.hit) {
      this.hit = true;
      for (let i = 0; i < 44; i++) {
        const a = (i / 44) * TAU;
        this.bits.emit(1, _p.set(Math.cos(a) * radius, 0.5, Math.sin(a) * radius), 2.6, 2.6, 0.6, age);
      }
    }
    const after = t / 0.5;
    this.ring.visible = after > 0 && after < 1;
    if (this.ring.visible) {
      this.ring.scale.setScalar(0.4 + after * radius * 1.15);
      this.ring.material.uniforms.uReveal.value = after;
      this.ring.material.uniforms.uOpacity.value = 1 - after;
    }
    this.scorch.material.uniforms.uOpacity.value = t > 0 ? 0.65 * ease(t / 0.1) * out : 0;
    this.glow(0, 1.2, 0, 10 * k * gone + (t > 0 ? 60 * Math.max(0, 1 - t / 0.35) : 0), radius * 2.2, dt);
  }
}

/* ---------------------------------------------------------------- spark breath */
class SparkBreath extends BossFx {
  build() {
    const { yaw, range, halfAngle, windup, seconds, tint } = this.p;
    this.life = windup + seconds + 0.5;
    this.fan = new Group();
    this.fan.rotation.y = yaw;
    this.fan.scale.set(range, 1, range);
    this.group.add(this.fan);
    const geo = this.own(wedge(halfAngle));
    // the warning: a lit wedge, and its two edges drawn hard
    this.warn = this.mesh(geo, this.energy(0xffe2a6, tint, { scale: [5, 3], scroll: [-0.6, 0], softU: 0.25, softBottom: 0.06, softTop: 0.06, cut: -1, boost: 0.4 }), this.fan);
    this.warn.position.y = 0.08;
    this.edges = [-1, 1].map((sgn) => {
      const g = this.own(strip(6));
      const m = this.mesh(g, this.energy(0xffffff, tint, { softBottom: 0.5, softTop: 0.5, softU: 0.3, boost: 1.2 }), this.fan);
      m.frustumCulled = false;
      const a = sgn * halfAngle;
      _w.set(Math.cos(a), 0, -Math.sin(a));
      layStrip(g, (j, out) => out.set(Math.sin(a) * (j / 6), 0.1, Math.cos(a) * (j / 6)), _w, () => 0.012);
      return m;
    });
    // the breath: sheets of flame stacked up the wedge, each scrolling outward at its own pace
    this.sheets = [0.35, 0.9, 1.5, 2.1].map((y, i) => {
      const m = this.mesh(geo, this.energy(i % 2 ? 0xfff1c8 : 0xffffff, i > 1 ? 0xff3a00 : tint, { scale: [4 + i, 5], scroll: [-(3.2 + i * 0.9), (i % 2 ? 0.4 : -0.4)], softU: 0.35, softBottom: 0.2, softTop: 0.2, cut: 0.22 + i * 0.05, boost: 1.4, opacity: 0.85 - i * 0.12 }), this.fan);
      m.position.y = y;
      m.scale.setScalar(1 - i * 0.07);
      return m;
    });
    this.mouth = this.mesh(GEO.ball, this.energy(0xffffff, tint, { core: 1.4, boost: 2.5 }));
    this.mouth.position.set(Math.sin(yaw) * 1.6, 1.6, Math.cos(yaw) * 1.6);
    this.scorch = this.mesh(geo, this.energy(0x140c08, 0x140c08, { solid: true, softU: 0.4, softBottom: 0.2, softTop: 0.2, boost: 0, opacity: 0.5 }), this.fan);
    this.scorch.position.y = 0.05;
    // dark first, light over it: drawn the other way round the scorch greys the flame out
    this.scorch.renderOrder = 1;
    for (const m of [this.warn, ...this.edges, ...this.sheets, this.mouth]) m.renderOrder = 2;
    this.bits = this.sparks(700, 0xfff1c8, 0xff3a00, 0.15, 3);
  }

  tick(dt, age) {
    const { yaw, range, halfAngle, windup, seconds } = this.p;
    const k = clamp01(age / windup);
    const t = age - windup;
    const firing = t > 0 && t < seconds;
    const out = this.out;
    const flame = t > 0 ? ease(t / 0.15) * ease((seconds + 0.25 - t) / 0.3) : 0;
    this.warn.material.uniforms.uOpacity.value = (firing ? 0.18 : 0.12 + 0.4 * k) * out * (t > seconds ? 1 - clamp01((t - seconds) / 0.3) : 1);
    for (const e of this.edges) e.material.uniforms.uOpacity.value = (0.3 + 0.7 * k) * out * (t > seconds ? 0 : 1);
    this.sheets.forEach((s, i) => {
      s.visible = flame > 0.01;
      s.material.uniforms.uOpacity.value = flame * (0.85 - i * 0.12) * (0.85 + 0.15 * Math.sin(age * 30 + i * 2));
    });
    this.mouth.scale.setScalar(Math.max(0.001, (0.25 + 0.5 * k) * (firing ? 1 + Math.sin(age * 40) * 0.15 : 1) * (t > seconds ? 1 - clamp01((t - seconds) / 0.2) : 1) * out));
    this.scorch.material.uniforms.uOpacity.value = t > 0.2 ? 0.5 * ease((t - 0.2) / 0.5) * out : 0;
    if (firing) {
      // sparks are thrown down the wedge, each along its own ray
      for (let n = 0; n < 5; n++) {
        const a = yaw + (Math.random() * 2 - 1) * halfAngle;
        const speed = range * (1.2 + Math.random() * 1.1);
        _p.set(Math.sin(yaw) * 1.4, 0.9 + Math.random() * 1.2, Math.cos(yaw) * 1.4);
        _q.set(Math.sin(a) * speed, 1.2 + Math.random() * 2, Math.cos(a) * speed);
        this.bits.put(_p, _q, 0.7, age);
      }
    } else if (t < 0 && Math.random() < 0.5) {
      // drawn in toward its mouth while it winds up
      const a = yaw + (Math.random() * 2 - 1) * halfAngle;
      const r = 1.5 + Math.random() * 3;
      _p.set(Math.sin(a) * r, 0.4 + Math.random() * 1.6, Math.cos(a) * r);
      _q.set(-Math.sin(a) * 3, 0.6, -Math.cos(a) * 3);
      this.bits.put(_p, _q, 0.4, age);
    }
    this.glow(Math.sin(yaw) * range * 0.4, 1.4, Math.cos(yaw) * range * 0.4, 12 * k * (t < 0 ? 1 : 0) + 70 * flame, range * 1.5, dt);
  }
}

/* ---------------------------------------------------------------- spreading puddle */
class Puddle extends BossFx {
  build() {
    const { life, tint } = this.p;
    this.life = life;
    this.spread = new Group();
    this.group.add(this.spread);
    this.wet = this.glyph(4, 0x04101c, 0x04101c, 1.05, this.spread, true);
    this.pool = this.glyph(2, this.pale, tint, 1.25, this.spread);
    this.rim = this.glyph(1, this.pale, tint, 1, this.spread);
    this.ripples = [0, 1, 2].map(() => this.glyph(3, this.pale, tint, 0.3, this.spread));
    this.drops = this.sparks(260, 0xffffff, tint, 0.12, -1.4);
  }

  tick(dt, age) {
    const { startRadius, maxRadius, growSeconds, life } = this.p;
    const radius = startRadius + (maxRadius - startRadius) * clamp01(age / growSeconds);
    const fade = clamp01((life - age) / 1.2) * ease(age / 0.35) * this.out;
    this.spread.scale.set(radius, 1, radius);
    this.wet.material.uniforms.uOpacity.value = 0.75 * fade;
    this.pool.material.uniforms.uOpacity.value = (0.6 + 0.12 * Math.sin(age * 3.1)) * fade;
    this.rim.material.uniforms.uOpacity.value = 0.9 * fade;
    this.ripples.forEach((ring, i) => {
      const u = (age / 1.5 + i / 3) % 1;
      ring.scale.setScalar(0.15 + u * 0.85);
      ring.material.uniforms.uReveal.value = u;
      ring.material.uniforms.uOpacity.value = (1 - u) * 0.6 * fade;
    });
    if (fade > 0.4 && Math.random() < 0.35) {
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * radius;
      this.drops.emit(1, _p.set(Math.cos(a) * r, 0.1, Math.sin(a) * r), 0.3, 1.1, 0.9, age);
    }
    this.glow(0, 0.8, 0, 9 * fade, radius * 2.4, dt);
  }
}

/* ---------------------------------------------------------------- charge line */
class ChargeLine extends BossFx {
  build() {
    const { dx, dz, length, width, windup, dashTime, tint } = this.p;
    this.life = windup + dashTime + 0.55;
    this.dir = new Vector3(dx, 0, dz);
    this.side = new Vector3(dz, 0, -dx);
    // the warning: a strip of light along the line it will take, running the way it will go, and its two edges
    this.lane = this.own(strip(12));
    this.laneMesh = this.mesh(this.lane, this.energy(0xffffff, tint, { scale: [10, 1.5], scroll: [-4, 0], softBottom: 0.2, softTop: 0.2, softU: 0.3, cut: 0.05, boost: 0.6 }));
    this.rails = [-1, 1].map((sgn) => {
      const g = this.own(strip(6));
      return { g, sgn, m: this.mesh(g, this.energy(0xffffff, tint, { softBottom: 0.5, softTop: 0.5, softU: 0.3, boost: 1.4 })) };
    });
    // the charge itself: a torn, crackling trail drawn in behind it
    this.trail = [0, 1, 2].map((k) => {
      const g = this.own(strip(18));
      const m = this.mesh(g, this.energy(k ? 0xe6d8ff : 0xffffff, tint, { softBottom: 0.5, softTop: 0.5, softU: 0.3, boost: 1.6 }));
      return { g, m, k };
    });
    this.burn = this.own(strip(12));
    this.burnMesh = this.mesh(this.burn, this.energy(0x0c0a14, 0x0c0a14, { solid: true, softBottom: 0.4, softTop: 0.4, softU: 0.3, boost: 0, opacity: 0.55 }));
    this.burnMesh.renderOrder = 1;
    for (const m of [this.laneMesh, this.burnMesh, ...this.rails.map((r) => r.m), ...this.trail.map((t) => t.m)]) m.frustumCulled = false;
    for (const m of [this.laneMesh, ...this.rails.map((r) => r.m), ...this.trail.map((t) => t.m)]) m.renderOrder = 2;
    this.bits = this.sparks(520, 0xffffff, tint, 0.14, 5);
    this.redraw = 0;
    this.aim(dx, dz);
  }

  /** Turn the marked line (it follows its target until just before it goes). */
  aim(dx, dz) {
    const { length, width } = this.p;
    this.dir.set(dx, 0, dz);
    this.side.set(dz, 0, -dx);
    const line = (j, n, y, out) => out.copy(this.dir).multiplyScalar((j / n) * length).setY(y);
    layStrip(this.lane, (j, out) => line(j, 12, 0.09, out), this.side, () => width / 2);
    for (const r of this.rails) layStrip(r.g, (j, out) => line(j, 6, 0.11, out).addScaledVector(this.side, (r.sgn * width) / 2), this.side, () => 0.06);
    layStrip(this.burn, (j, out) => line(j, 12, 0.06, out), this.side, () => width * 0.42);
  }

  tick(dt, age) {
    const { length, width, windup, dashTime } = this.p;
    const k = clamp01(age / windup);
    const t = age - windup;
    const out = this.out;
    const run = clamp01(t / dashTime);
    const after = t > dashTime ? 1 - clamp01((t - dashTime) / 0.45) : 1;
    this.laneMesh.material.uniforms.uOpacity.value = (0.15 + 0.5 * k) * (t > 0 ? Math.max(0, 1 - run * 1.5) : 1) * out;
    for (const r of this.rails) r.m.material.uniforms.uOpacity.value = (0.3 + 0.7 * k) * (t > 0 ? Math.max(0, 1 - run * 1.5) : 1) * out;
    this.redraw -= dt;
    const fresh = this.redraw <= 0;
    if (fresh) this.redraw = 0.04;
    for (const s of this.trail) {
      s.m.visible = t > 0 && after > 0;
      if (!s.m.visible) continue;
      s.m.material.uniforms.uOpacity.value = after * (s.k ? 0.6 : 1) * (0.65 + 0.35 * Math.random());
      if (!fresh) continue;
      const wild = s.k ? 0.7 : 0.3;
      layStrip(s.g, (j, o) => o.copy(this.dir).multiplyScalar((j / 18) * length * run).setY(0.7 + (s.k ? 0.5 : 0)).add(_q.set((Math.random() - 0.5) * wild * width * 0.6, (Math.random() - 0.5) * wild, (Math.random() - 0.5) * wild * width * 0.6)), this.side, () => (s.k ? 0.05 : 0.12));
    }
    this.burnMesh.material.uniforms.uOpacity.value = t > 0 ? 0.55 * run * out : 0;
    if (t > 0 && run < 1) {
      _p.copy(this.dir).multiplyScalar(length * run).setY(0.5);
      this.bits.emit(6, _p, 4, 3, 0.6, age, width * 0.5);
    }
    const at = length * (t > 0 ? run : 0.5);
    this.glow(this.dir.x * at, 1.2, this.dir.z * at, 10 * k * (t > 0 ? 0 : 1) + (t > 0 ? 55 * after : 0), 10, dt);
  }
}

/* ---------------------------------------------------------------- lightning strike */
class SkyStrike extends BossFx {
  build() {
    const { radius, warn, tint } = this.p;
    this.life = warn + 1.3;
    this.mark = this.glyph(1, this.pale, tint, radius);
    this.pool = this.glyph(2, this.pale, tint, radius * 0.4);
    this.scorch = this.glyph(4, 0x0c0a14, 0x0c0a14, radius, this.group, true);
    this.ring = this.glyph(3, this.pale, tint, 0.3);
    this.height = 18;
    this.bolts = [0, 1, 2].map((k) => {
      const g = this.own(strip(16));
      const m = this.mesh(g, this.energy(k ? 0xe6d8ff : 0xffffff, tint, { softBottom: 0.5, softTop: 0.5, boost: 1.8 }));
      m.frustumCulled = false;
      return { g, m, k, lean: [(rnd(k, 3) - 0.5) * 3, (rnd(k, 7) - 0.5) * 3] };
    });
    this.flash = this.mesh(GEO.ball, this.energy(0xffffff, tint, { core: 1.3, boost: 3 }));
    this.column = this.mesh(GEO.pillar, this.energy(0xffffff, tint, { scale: [5, 0.5], scroll: [0.6, -6], cut: 0.18, core: 1.2, softBottom: 0.02, softTop: 0.5, opacity: 0.6 }));
    this.bits = this.sparks(420, 0xffffff, tint, 0.15, 6);
    this.redraw = 0;
  }

  tick(dt, age) {
    const { radius, warn } = this.p;
    const k = clamp01(age / warn);
    const t = age - warn;
    const out = this.out;
    // the warning quickens as the second runs out
    const blink = 0.55 + 0.45 * Math.abs(Math.sin(age * (8 + 14 * k)));
    this.mark.material.uniforms.uOpacity.value = (t > 0 ? 1 - clamp01(t / 0.3) : blink) * out;
    this.pool.scale.setScalar(Math.max(0.001, radius * (0.25 + 0.95 * k)));
    this.pool.material.uniforms.uOpacity.value = (t > 0 ? 1 - clamp01(t / 0.35) : 0.25 + 0.5 * k * k) * out;
    if (t < 0 && Math.random() < 0.3 + k * 0.5) {
      const a = Math.random() * TAU;
      this.bits.emit(1, _p.set(Math.cos(a) * radius * Math.random(), 0.1, Math.sin(a) * radius * Math.random()), 0.3, 2.2, 0.5, age);
    }
    const live = t > 0 && t < 0.3;
    this.redraw -= dt;
    const fresh = this.redraw <= 0;
    if (fresh) this.redraw = 0.035;
    const eye = this.eye(_eye);
    _w.set(eye.z, 0, -eye.x).normalize();   // across the line of sight, flat: the bolt's width faces the camera
    for (const b of this.bolts) {
      b.m.visible = live;
      if (!live) continue;
      b.m.material.uniforms.uOpacity.value = (1 - t / 0.3) * (b.k ? 0.6 : 1) * (0.6 + 0.4 * Math.random());
      if (!fresh) continue;
      const wild = b.k ? 1.5 : 0.7;
      layStrip(b.g, (j, o) => {
        const u = j / 16;   // 0 at the ground, 1 at the sky
        const bow = Math.sin(u * Math.PI) * wild;
        return o.set(b.lean[0] * u + (Math.random() - 0.5) * bow, u * this.height, b.lean[1] * u + (Math.random() - 0.5) * bow);
      }, _w, () => (b.k ? 0.06 : 0.16));
    }
    this.flash.position.y = 0.6;
    this.flash.scale.setScalar(Math.max(0.001, live ? radius * 0.55 * (1 - t / 0.3) : 0));
    this.column.visible = t > 0 && t < 0.4;
    this.column.scale.set(radius * 1.2 * Math.max(0, 1 - t / 0.4), 9 * ease(t / 0.06), radius * 1.2 * Math.max(0, 1 - t / 0.4));
    if (t > 0 && !this.hit) {
      this.hit = true;
      this.bits.emit(70, _p.set(0, 0.3, 0), 6, 5, 0.8, age, radius * 0.4);
    }
    const after = t / 0.5;
    this.ring.visible = after > 0 && after < 1;
    if (this.ring.visible) {
      this.ring.scale.setScalar(0.4 + after * radius * 1.6);
      this.ring.material.uniforms.uReveal.value = after;
      this.ring.material.uniforms.uOpacity.value = 1 - after;
    }
    this.scorch.material.uniforms.uOpacity.value = t > 0 ? 0.75 * ease(t / 0.08) * out : 0;
    this.glow(0, 1.5, 0, 8 * k * (t > 0 ? 0 : 1) + (t > 0 ? 140 * Math.max(0, 1 - t / 0.3) : 0), 14, dt);
  }
}

const BOSS_FX = { sweep: ThornSweep, breath: SparkBreath, puddle: Puddle, charge: ChargeLine, strike: SkyStrike };

const _m = new Matrix4();
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3(), _eye = new Vector3(), _up = new Vector3(0, 1, 0);

export const FORMS = {
  blades: { label: 'Orbit Blades', range: 6, Type: OrbitBlades },
  rain: { label: 'Star Rain', range: 14, Type: StarRain },
  wall: { label: 'Root Wall', range: 10, Type: RootWall },
  orb: { label: 'Skipping Orb', range: 16, Type: SkippingOrb },
  vortex: { label: 'Whirlwind', range: 14, Type: Whirlwind },
  sigil: { label: 'Sigil Pillars', range: 13, Type: SigilPillars },
  chain: { label: 'Chain Arc', range: 15, Type: ChainArc },
  wave: { label: 'Crescent Wave', range: 13, Type: CrescentWave },
  well: { label: 'Gravity Well', range: 12, Type: GravityWell },
  helix: { label: 'Twin Helix', range: 14, Type: TwinHelix },
  lotus: { label: 'Lotus Bloom', range: 10, Type: LotusBloom },
  fan: { label: 'Prism Fan', range: 11, Type: PrismFan },
};
export const FORM_NAMES = Object.keys(FORMS);
const MAX_CONCURRENT = 5;

export class FormManager {
  constructor(context) {
    this.ctx = context;
    this.active = [];
    this.bossFx = [];
  }

  has(name) {
    return name in FORMS;
  }

  range(name) {
    return FORMS[name]?.range ?? 12;
  }

  cast(name, origin, direction, distance) {
    if (!this.has(name)) return null;
    if (this.active.length >= MAX_CONCURRENT) this.active.shift().destroy();
    const form = new FORMS[name].Type(this.ctx);
    form.name = name;
    this.ctx.scene.add(form.group);
    form.spawn(origin, direction, distance);
    this.active.push(form);
    return form;
  }

  update(dt) {
    for (let i = this.bossFx.length - 1; i >= 0; i--) {
      const fx = this.bossFx[i];
      fx.update(dt);
      if (fx.isFinished) {
        fx.destroy();
        this.bossFx.splice(i, 1);
      }
    }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const form = this.active[i];
      form.update(dt);
      if (form.isFinished) {
        form.destroy();
        this.active.splice(i, 1);
      }
    }
  }

  /** The look for one of the game's own Fireballs: returns the thing to `moveTo` each frame and `explode` at the end. */
  fireball(scale = 1) {
    if (this.active.length >= MAX_CONCURRENT + 3) this.active.shift().destroy();
    const fx = new FireballFx(this.ctx);
    fx.name = 'fireball';
    this.ctx.scene.add(fx.group);
    fx.begin(scale);
    this.active.push(fx);
    return fx;
  }

  /**
   * One of Thornmaw's attacks (see BOSS_FX): `kind` and what the fight knows about it — where (x, z and the
   * ground's height y), its colour, and its timings in seconds. Returns it; `cancel()` fades it out early.
   * These are not counted against the casts' limit: a fight has several puddles and strikes out at once.
   */
  boss(kind, params) {
    const Type = BOSS_FX[kind];
    if (!Type) return null;
    const fx = new Type(this.ctx, params);
    fx.name = `boss:${kind}`;
    (this.ctx.scene.parent ?? this.ctx.scene).add(fx.group);
    fx.begin();
    this.bossFx.push(fx);
    return fx;
  }

  /** The Fire Ring skill: the explosion's circle of fire by itself, `radius` across, centred on `position`. */
  fireRing(position, radius) {
    const fx = this.fireball(radius > 5 ? 1.2 : 1);
    fx.moveTo(position, new Vector3(0, 0, 1));
    fx.explode(position, radius, 'ring');
    return fx;
  }

  clear() {
    for (const fx of this.bossFx) fx.destroy();
    this.bossFx.length = 0;
    for (const form of this.active) form.destroy();
    this.active.length = 0;
  }
}
