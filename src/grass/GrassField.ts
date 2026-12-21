import * as THREE from 'three';
import { GRASS, LOOK } from '../game/data';
import { mulberry32 } from '../game/sceneUtil';

export interface GrassSite {
  /** May grass grow at this spot? False on paths, the rune clearing, the creek bed, bare earth. */
  canGrow(x: number, z: number): boolean;
  /** Ground height there. */
  heightAt(x: number, z: number): number;
  /** Unit normal of the ground there: blades grow out of a slope, not straight up through it. */
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  /** How tall grass grows there, as a share of full height (short on worn ground). */
  vigour(x: number, z: number): number;
  /** Chance (0..1) a tuft is kept at this spot — lets the playable ground be denser than the far forest. */
  density(x: number, z: number): number;
  rand(): number;
}

/** Something that walks on the grass and pushes it aside: Meshy, an enemy, Thornmaw. */
export interface GrassActor {
  x: number;
  z: number;
  /** Grass bends within this distance. */
  radius: number;
  /**
   * The share of `radius` that is pressed flat all the way, from the middle out (0, the default, for a foot: the
   * press is deepest at the middle and eases off to nothing at `radius`). A spell lying on the ground in a circle
   * holds all of it flat, and the grass rises again only past its edge.
   */
  core?: number;
}

interface Chunk {
  /** Null for a chunk nothing grows in. */
  mesh: THREE.InstancedMesh | null;
  cx: number;
  cz: number;
}

/**
 * The grass of Wildbond Forest. No model files: every blade is a thin, curved, tapering strip made in code,
 * drawn as instances, and moved entirely in the vertex shader —
 *
 *   wind      roots stay put, tips sway most; a sine plus noise, gusting, with one slow wave
 *             crossing the whole field
 *   trampling up to four actors (Meshy, enemies, Thornmaw) push blades away from themselves and
 *             press them down; a trailing point per actor lets them spring back over about half a second
 *
 * Blades take shadows but cast none. The field is cut into square chunks so whatever is off screen
 * or far away is not drawn.
 */
/** Things pressing on the grass at once: the live actors, then the footprints Meshy has left behind her. */
const POINTS = GRASS.actors + GRASS.prints;

export class GrassField {
  readonly group = new THREE.Group();
  /** Tufts planted at the moment (the chunks round the camera's focus). */
  count = 0;
  private readonly chunks = new Map<string, Chunk>();
  private readonly tuft: THREE.BufferGeometry;
  private readonly mat: THREE.MeshLambertMaterial;
  private readonly uniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 1 },
    uActors: { value: Array.from({ length: POINTS }, () => new THREE.Vector4(0, 0, 1, 0)) },
    /** Each actor's `core`. */
    uActorCore: { value: new Float32Array(POINTS) },
    /** Where the camera is looking: grass thins out and sinks away with distance from here. */
    uFocus: { value: new THREE.Vector3() },
    /** Unit vector toward the sun, for the light that comes through the tips. */
    uSun: { value: new THREE.Vector3(LOOK.sunOffset.x, LOOK.sunOffset.y, LOOK.sunOffset.z).normalize() },
  };
  private readonly prints = Array.from({ length: GRASS.prints }, () => ({ x: 0, z: 0, radius: 1, age: 1e9, life: 0, strength: 0 }));
  private nextPrint = 0;
  private printed = false;
  private readonly lastPrint = new THREE.Vector2();
  private readonly seeds: THREE.Points;
  private readonly seedPhase: Float32Array;
  private time = 0;

  // Footstep flecks: a small pool of points.
  private readonly flecks: THREE.Points;
  private readonly fleckVel: Float32Array;
  private readonly fleckLife: Float32Array;
  private fleckNext = 0;
  private stepTimer = 0;

  constructor(private readonly site: GrassSite) {
    this.group.name = 'grass';
    this.tuft = tuftGeometry();
    this.mat = this.material();
    // Nothing is planted here: chunks are planted as the camera's focus comes near them (see `tend`), so the
    // field costs the same however big the map is.

    const P = GRASS.flecks;
    const pos = new Float32Array(P.pool * 3).fill(-999);
    const fleckGeo = new THREE.BufferGeometry();
    fleckGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.flecks = new THREE.Points(fleckGeo, new THREE.PointsMaterial({ color: GRASS.mid, size: P.size, sizeAttenuation: true }));
    this.flecks.frustumCulled = false;
    this.fleckVel = new Float32Array(P.pool * 3);
    this.fleckLife = new Float32Array(P.pool);
    this.group.add(this.flecks);

    // A few pale seeds and petals ride the wind across the field.
    const S = GRASS.seeds;
    const seedGeo = new THREE.BufferGeometry();
    seedGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(S.count * 3), 3));
    this.seedPhase = new Float32Array(S.count * 4);
    for (let i = 0; i < S.count * 4; i++) this.seedPhase[i] = Math.random();
    this.seeds = new THREE.Points(seedGeo, new THREE.PointsMaterial({ color: 0xf4efd2, size: S.size, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false }));
    this.seeds.frustumCulled = false;
    this.group.add(this.seeds);
  }

  /** A stock lit material with the grass maths spliced into its vertex shader, so fog and shadows just work. */
  private material(): THREE.MeshLambertMaterial {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform float uWindStrength;
          uniform vec4 uActors[${POINTS}];
          uniform float uActorCore[${POINTS}];
          uniform vec3 uFocus;
          uniform vec3 uSun;
          attribute vec4 aRand;  // phase, tint pick, brightness, vigour (how tall grass grows here)
          attribute vec4 aBlade; // this blade's number in the clump, cos and sin of the way it faces, 0
          attribute vec2 aRoot;  // where this blade is rooted in the clump
          varying vec3 vGrass;
          float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float gNoise(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
          }`,
        )
        // Lit as if every blade faced the sky: one even tone per blade instead of a flicker of dark backs.
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace(
          '#include <project_vertex>',
          `float hf = position.y; // 0 at the root, 1 at the tip
          // Every blade is its own: a number from 0 to 1 for each thing that varies, different for each blade of each clump.
          vec2 bSeed = vec2(aBlade.x * 7.31 + aRand.x * 91.7, aRand.y * 53.3 + aBlade.x * 1.93);
          float bH = gHash(bSeed);
          float bLean = gHash(bSeed + 17.1);
          float bSide = gHash(bSeed + 29.4);
          float bTone = gHash(bSeed + 41.9);
          float bHue = gHash(bSeed + 57.2);
          float bDry = step(gHash(bSeed + 73.5), ${GRASS.dryShare.toFixed(3)});
          // A clump has 5 to 9 blades; the rest of the nine are folded away.
          float blades = ${GRASS.bladesMin.toFixed(1)} + floor(aRand.y * ${(GRASS.bladesPerTuft - GRASS.bladesMin + 1).toFixed(1)} * 0.999);
          vec2 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
          // With distance from where the camera looks, blades shorten and go, each at its own distance: no edge to see.
          float away = length(root - uFocus.xz) + (gHash(bSeed + 3.3) - 0.5) * ${GRASS.fadeJitter.toFixed(1)};
          float keep = (1.0 - smoothstep(${GRASS.fadeFrom.toFixed(1)}, ${GRASS.drawDistance.toFixed(1)}, away)) * step(aBlade.x + 0.5, blades);
          // ${GRASS.heightMin} to ${GRASS.heightMax} m; dry blades stand a little shorter; worn ground grows it short.
          float bladeH = mix(${GRASS.heightMin.toFixed(3)}, ${GRASS.heightMax.toFixed(3)}, bH) * mix(1.0, 0.8, bDry) * aRand.w * keep;
          // Leaning up to ${GRASS.leanDeg} degrees any way, on top of the curve the blade already has.
          float lean = (bLean - 0.5) * 2.0 * ${Math.tan((GRASS.leanDeg * Math.PI) / 180).toFixed(4)};
          float side = (bSide - 0.5) * 2.0 * ${Math.tan((GRASS.leanDeg * Math.PI) / 180).toFixed(4)};
          // position = (across the blade, up it, out along its curve), in the blade's own frame
          float across = position.x * step(0.001, keep) + side * hf * bladeH;
          float out_ = (position.z + lean * hf) * bladeH;
          transformed = vec3(aRoot.x + aBlade.y * across - aBlade.z * out_, hf * (1.0 - 0.22 * hf * hf) * bladeH, aRoot.y + aBlade.z * across + aBlade.y * out_);
          vec4 gw = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          float bendK = hf * hf;

          // Wind: one slow wave crossing the field at ${GRASS.waveSpeed.toFixed(1)} m/s, gusting, plus each blade's own sway.
          float wave = 0.5 + 0.5 * sin(dot(root, vec2(${(GRASS.waveNumber * 0.83).toFixed(4)}, ${(GRASS.waveNumber * 0.55).toFixed(4)})) - uTime * ${(GRASS.waveNumber * GRASS.waveSpeed).toFixed(4)});
          float gust = gNoise(root * 0.11 + vec2(uTime * 0.21, uTime * 0.13));
          float own = sin(uTime * 2.4 + aRand.x * 6.2832 + root.x * 0.6) * 0.5 + (gNoise(root * 0.9 + uTime * 0.6) - 0.5);
          float sway = clamp((own * 0.55 + wave * 0.7 + gust * 0.5 - 0.35) * uWindStrength, -1.0, 1.0);
          gw.xz += vec2(0.83, 0.55) * sway * ${GRASS.swayMax.toFixed(3)} * bendK;
          gw.xz += vec2(-0.55, 0.83) * own * ${(GRASS.swayMax * 0.35).toFixed(3)} * bendK * uWindStrength;

          // Trampling: blades lean away from whoever stands on them and are pressed down.
          vec2 push = vec2(0.0);
          float press = 0.0;
          for (int i = 0; i < ${POINTS}; i++) {
            vec4 a = uActors[i];
            vec2 d = root - a.xy;
            float dist = length(d);
            float b = (1.0 - smoothstep(a.z * uActorCore[i], a.z, dist)) * a.w;
            push += (dist > 0.001 ? d / dist : vec2(1.0, 0.0)) * b;
            press = max(press, b);
          }
          float pl = length(push);
          if (pl > 1.0) push /= pl;
          // Laid over rather than nudged: the blade keeps its length, so what it loses in height it gains sideways.
          gw.xz += push * (${GRASS.pushMax.toFixed(3)} + press * bladeH * 0.45) * hf;
          gw.y -= press * ${GRASS.pressMax.toFixed(3)} * bladeH * hf;

          // Root → middle → tip gradient: dark green at the root, pale yellow-green at the tip. Each blade is lighter or
          // darker and greener or yellower than its neighbours by up to ${Math.round(GRASS.variation * 100)}%; one in ten is dry, straw to pale brown.
          vec3 grad = hf < 0.5 ? mix(vec3(${rgb(GRASS.root)}), vec3(${rgb(GRASS.mid)}), hf * 2.0) : mix(vec3(${rgb(GRASS.mid)}), vec3(${rgb(GRASS.tip)}), hf * 2.0 - 1.0);
          vec3 tint = mix(vec3(${rgb(GRASS.tints[0])}), vec3(${rgb(GRASS.tints[1])}), clamp(aRand.y * 0.5 + bHue * 0.6, 0.0, 1.0));
          vec3 green = mix(grad, tint * (0.55 + 0.75 * hf), 0.4);
          vec3 dry = mix(vec3(${rgb(GRASS.dry[1])}), vec3(${rgb(GRASS.dry[0])}), bHue) * (0.5 + 0.6 * hf);
          vGrass = mix(green, dry, bDry) * aRand.z * (1.0 + (bTone - 0.5) * 2.0 * ${GRASS.variation.toFixed(2)});
          // Light through the blade: looking toward the low sun the thin upper part glows warm; the root stays dark.
          vec3 toEye = normalize(cameraPosition - gw.xyz);
          float back = pow(max(dot(-toEye, uSun), 0.0), 2.0);
          vGrass += vec3(${rgb(GRASS.glow)}) * hf * hf * (${GRASS.glowBase.toFixed(3)} + ${GRASS.glowBack.toFixed(3)} * back) * (0.7 + 0.3 * wave);

          vec4 mvPosition = viewMatrix * gw;
          gl_Position = projectionMatrix * mvPosition;`,
        )
        .replace('#include <worldpos_vertex>', 'vec4 worldPosition = gw;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGrass;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vGrass;')
        // Both faces of a blade are lit as if they faced the sky; otherwise every back face would go black.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
    };
    return mat;
  }

  /**
   * Who is standing on the grass this step, most important first (Meshy, then Thornmaw, then the nearest enemies).
   * Only the first GRASS.actors are used.
   */
  setActors(dt: number, actors: GrassActor[]): void {
    const u = this.uniforms.uActors.value;
    const core = this.uniforms.uActorCore.value;
    for (let i = 0; i < GRASS.actors; i++) {
      const a = actors[i];
      if (a) u[i].set(a.x, a.z, a.radius, 1);
      else u[i].w = 0;
      core[i] = Math.min(Math.max(a?.core ?? 0, 0), 0.99);
    }
    // Meshy leaves a line of footprints. Each holds the grass down where she stepped and lets it rise
    // again over GRASS.springBack seconds, so a flattened trail follows her and slowly closes.
    const lead = actors[0];
    if (lead && (!this.printed || Math.hypot(lead.x - this.lastPrint.x, lead.z - this.lastPrint.y) > GRASS.printSpacing)) {
      const p = this.prints[this.nextPrint++ % this.prints.length];
      p.x = lead.x;
      p.z = lead.z;
      p.radius = lead.radius;
      p.age = 0;
      p.life = GRASS.springBack;
      p.strength = GRASS.trailStrength;
      this.lastPrint.set(lead.x, lead.z);
      this.printed = true;
    }
    this.prints.forEach((p, i) => {
      p.age += dt;
      const k = Math.max(0, 1 - p.age / Math.max(0.01, p.life));
      // Eased, so the grass rises gently at the end instead of popping up.
      u[GRASS.actors + i].set(p.x, p.z, p.radius, k * k * (3 - 2 * k) * p.strength);
    });
  }

  /**
   * One footfall: the grass under the foot is pressed flat and is up again in `seconds` (STEP_SOUND.press), in time
   * with the step's sound. It takes one of the footprints' places for that long.
   */
  press(x: number, z: number, radius: number, seconds: number): void {
    const p = this.prints[this.nextPrint++ % this.prints.length];
    p.x = x;
    p.z = z;
    p.radius = radius;
    p.age = 0;
    p.life = seconds;
    p.strength = 1;
  }

  /**
   * Footsteps: a few flecks of grass kick up under a moving actor — one or two at a walk, more and faster at a run,
   * none standing still. Returns true on the frames a step lands (for the rustle sound).
   */
  footsteps(dt: number, x: number, y: number, z: number, moving: boolean, running: boolean): boolean {
    const P = GRASS.flecks;
    const pos = this.flecks.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    let stepped = false;
    if (moving && this.site.canGrow(x, z)) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = running ? P.runEvery : P.walkEvery;
        stepped = true;
        const n = running ? P.runCount[0] + Math.floor(Math.random() * (P.runCount[1] - P.runCount[0] + 1)) : P.walkCount[0] + Math.floor(Math.random() * (P.walkCount[1] - P.walkCount[0] + 1));
        const speed = running ? P.runSpeed : P.walkSpeed;
        for (let k = 0; k < n; k++) {
          const i = this.fleckNext++ % P.pool;
          const a = Math.random() * Math.PI * 2;
          arr[i * 3] = x + Math.cos(a) * 0.25;
          arr[i * 3 + 1] = y + 0.12;
          arr[i * 3 + 2] = z + Math.sin(a) * 0.25;
          this.fleckVel[i * 3] = Math.cos(a) * speed * (0.5 + Math.random() * 0.6);
          this.fleckVel[i * 3 + 1] = speed * (0.9 + Math.random() * 0.8);
          this.fleckVel[i * 3 + 2] = Math.sin(a) * speed * (0.5 + Math.random() * 0.6);
          this.fleckLife[i] = P.life;
        }
      }
    } else this.stepTimer = 0;
    for (let i = 0; i < P.pool; i++) {
      if (this.fleckLife[i] <= 0) continue;
      this.fleckLife[i] -= dt;
      this.fleckVel[i * 3 + 1] -= 6.5 * dt;
      arr[i * 3] += this.fleckVel[i * 3] * dt;
      arr[i * 3 + 1] += this.fleckVel[i * 3 + 1] * dt;
      arr[i * 3 + 2] += this.fleckVel[i * 3 + 2] * dt;
      if (this.fleckLife[i] <= 0) arr[i * 3 + 1] = -999;
    }
    pos.needsUpdate = true;
    return stepped;
  }

  /** The wind's clock and how hard it blows now (the herb garden sways in the same wind: src/game/HerbGarden.ts). */
  get windTime(): number {
    return this.uniforms.uTime.value;
  }
  get windStrength(): number {
    return this.uniforms.uWindStrength.value;
  }

  /** Advance the wind, and stop drawing chunks that are far from where the camera is looking. */
  update(dt: number, focus: THREE.Vector3): void {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.uniforms.uFocus.value.copy(focus);
    // Wind strength drifts: it blows in spells, never at one steady rate.
    this.uniforms.uWindStrength.value = GRASS.windBase + GRASS.windSwing * (0.6 * Math.sin(this.time * 0.23) + 0.4 * Math.sin(this.time * 0.61 + 1.7));
    // Seeds drift downwind in a box that travels with the camera's focus, wrapping round its edges.
    const S = GRASS.seeds;
    const sp = this.seeds.geometry.attributes.position as THREE.BufferAttribute;
    const wind = this.uniforms.uWindStrength.value;
    for (let i = 0; i < S.count; i++) {
      const a = this.seedPhase[i * 4];
      const b = this.seedPhase[i * 4 + 1];
      const c = this.seedPhase[i * 4 + 2];
      const d = this.seedPhase[i * 4 + 3];
      const travel = this.time * S.speed * (0.6 + c * 0.8) * wind;
      const wrap = (v: number) => ((((v % S.range) + S.range) % S.range) - S.range / 2);
      sp.setXYZ(
        i,
        focus.x + wrap(a * S.range + travel * 0.83 - focus.x),
        focus.y + S.height[0] + (S.height[1] - S.height[0]) * (0.5 + 0.5 * Math.sin(this.time * (0.4 + d * 0.5) + c * 6.28)) * b,
        focus.z + wrap(b * S.range + travel * 0.55 + Math.sin(this.time * 0.7 + a * 9) * 0.6 - focus.z),
      );
    }
    sp.needsUpdate = true;
    this.tend(focus);
  }

  /**
   * Keep the chunks round the focus planted and let the far ones go. A chunk is a square of GRASS.chunk; each is
   * planted from its own seed, so the same ground always grows the same grass however often it comes and goes.
   * The first call plants everything in reach at once; after that at most `GRASS.plantPerFrame` chunks a frame,
   * nearest first, so walking never stalls on it.
   */
  private tend(focus: THREE.Vector3): void {
    const C = GRASS.chunk;
    const far = GRASS.drawDistance + C;
    const want: { ix: number; iz: number; d: number }[] = [];
    const span = Math.ceil(far / C);
    const fx = Math.floor(focus.x / C);
    const fz = Math.floor(focus.z / C);
    for (let ix = fx - span; ix <= fx + span; ix++) {
      for (let iz = fz - span; iz <= fz + span; iz++) {
        const cx = (ix + 0.5) * C;
        const cz = (iz + 0.5) * C;
        const d = Math.hypot(cx - focus.x, cz - focus.z);
        if (d >= far || Math.hypot(cx, cz) > GRASS.radius + C) continue;
        if (!this.chunks.has(`${ix}|${iz}`)) want.push({ ix, iz, d });
      }
    }
    if (want.length) {
      want.sort((a, b) => a.d - b.d);
      const budget = this.chunks.size ? GRASS.plantPerFrame : want.length;
      for (const w of want.slice(0, budget)) this.plant(w.ix, w.iz);
    }
    for (const [key, c] of this.chunks) {
      const d = Math.hypot(c.cx - focus.x, c.cz - focus.z);
      if (d > far + GRASS.keepBeyond) {
        if (c.mesh) {
          this.count -= c.mesh.count;
          this.group.remove(c.mesh);
          c.mesh.geometry.dispose();
        }
        this.chunks.delete(key);
      } else if (c.mesh) c.mesh.visible = d < far;
    }
  }

  /** Plant one chunk. An empty one (all path, water or rock) is remembered too, so it is not tried again every frame. */
  private plant(ix: number, iz: number): void {
    const site = this.site;
    const C = GRASS.chunk;
    const rand = mulberry32((Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ 0x9e3779b9) >>> 0);
    const m: number[] = [];
    const r: number[] = [];
    const obj = PLANT.obj;
    const normal = PLANT.normal;
    const tries = Math.round(GRASS.perSquareMetre * C * C);
    for (let t = 0; t < tries; t++) {
      const x = (ix + rand()) * C;
      const z = (iz + rand()) * C;
      if (Math.hypot(x, z) > GRASS.radius || !site.canGrow(x, z) || rand() > site.density(x, z)) continue;
      // Brightness differs clump to clump, by up to GRASS.variation either way; each blade then varies again in the shader.
      const vary = 1 + (rand() * 2 - 1) * GRASS.variation;
      // The clump stands on the slope: its up is the ground's normal, and its roots are sunk a little so none show.
      site.normalAt(x, z, normal);
      obj.position.set(x, site.heightAt(x, z), z).addScaledVector(normal, -GRASS.rootSink);
      obj.quaternion.setFromUnitVectors(PLANT.up, normal).multiply(PLANT.turn.setFromAxisAngle(PLANT.up, rand() * Math.PI * 2));
      const spread = 0.75 + rand() * 0.6;
      obj.scale.set(spread, 1, spread);
      obj.updateMatrix();
      for (let k = 0; k < 16; k++) m.push(obj.matrix.elements[k]);
      r.push(rand(), rand(), vary, site.vigour(x, z));
    }
    const chunk: Chunk = { mesh: null, cx: (ix + 0.5) * C, cz: (iz + 0.5) * C };
    const n = r.length / 4;
    if (n) {
      const g = this.tuft.clone();
      g.setAttribute('aRand', new THREE.InstancedBufferAttribute(new Float32Array(r), 4));
      const mesh = new THREE.InstancedMesh(g, this.mat, n);
      mesh.instanceMatrix.array.set(m);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.computeBoundingSphere();
      // Blades are shaped in the shader and lean out of their rest box when pushed: give the culling sphere some slack.
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 1.5;
      chunk.mesh = mesh;
      this.group.add(mesh);
      this.count += n;
    }
    this.chunks.set(`${ix}|${iz}`, chunk);
  }
}

/** Scratch objects for planting. */
const PLANT = { obj: new THREE.Object3D(), normal: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), turn: new THREE.Quaternion() };

function rgb(hex: number): string {
  const c = new THREE.Color(hex);
  return `${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)}`;
}

/**
 * One clump of up to nine blades, rooted on a small spiral, each facing its own way. A blade is a narrow strip of
 * several segments that tapers to a point and curves forward as it rises, its tip hanging a little — never a cone
 * or a flat spike. Each vertex is stored in its blade's own frame (x across the blade, y up it from 0 to 1,
 * z out along its curve, as shares of the blade's height); the shader gives every blade its height, lean and
 * place, so no two in a clump are alike.
 */
function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const blade: number[] = [];
  const rootAt: number[] = [];
  const idx: number[] = [];
  const blades = GRASS.bladesPerTuft;
  const rows = Math.max(3, GRASS.bladeSegments);
  for (let b = 0; b < blades; b++) {
    const turn = b * 2.39996;
    const rootR = blades > 1 ? GRASS.tuftSpread * Math.sqrt(b / (blades - 1)) : 0;
    const a = turn + 1.1 + (b % 2) * 0.7;
    // How far the tip ends up forward of the root, as a share of the blade's height.
    const curve = 0.26 + 0.14 * (b % 3);
    const base = pos.length / 3;
    const push = (x: number, y: number, z: number) => {
      pos.push(x, y, z);
      blade.push(b, Math.cos(a), Math.sin(a), 0);
      rootAt.push(Math.cos(turn) * rootR, Math.sin(turn) * rootR);
    };
    for (let r = 0; r < rows; r++) {
      const y = r / rows;
      // `bladeWidth` at the root, narrowing all the way up.
      const width = GRASS.bladeWidth * (1 - y * 0.6);
      for (const sideways of [-1, 1]) push(sideways * width * 0.5, y, curve * y * y);
      if (r > 0) {
        const o = base + (r - 1) * 2;
        idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    }
    const tip = pos.length / 3;
    push(0, 1, curve);
    const o = base + (rows - 1) * 2;
    idx.push(o, o + 1, tip);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aBlade', new THREE.Float32BufferAttribute(blade, 4));
  geo.setAttribute('aRoot', new THREE.Float32BufferAttribute(rootAt, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill([0, 1, 0]).flat(), 3));
  geo.setIndex(idx);
  // The blades are placed by the shader; say where they can reach so nothing is culled by mistake.
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, GRASS.heightMax / 2, 0), GRASS.tuftSpread * 1.4 + GRASS.heightMax);
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(-0.6, 0, -0.6), new THREE.Vector3(0.6, GRASS.heightMax, 0.6));
  return geo;
}
