import * as THREE from 'three';
import { BUTTERFLIES } from './data';

/**
 * Butterflies over the flower patches. Nothing is modelled: a butterfly is two small flat wings, hinged along its
 * body, beating eight to twelve times a second.
 *
 * Each belongs to one flower patch and flies a small circle or figure of eight over it, never leaving it. Where a
 * butterfly is, which way it faces and how its wings stand are all worked out in the vertex shader from the clock,
 * so one that is not on screen costs nothing: each patch's few butterflies are one small mesh that the renderer
 * drops when it is out of view, and a patch far from Meshy is switched off and not looked at again until she
 * comes back.
 *
 * The one thing done here each frame, for patches near Meshy only: when she comes within two metres of a
 * butterfly it lifts and draws away from her, and drifts back when she has gone. They never touch her.
 */

/** BUTTERFLIES, or a swarm's own (the herb garden's: more of them, closer together, over every flowering bed). */
export type ButterflySettings = typeof BUTTERFLIES;

export interface FlowerPatch {
  x: number;
  z: number;
  /** How many flowers stand in it. */
  flowers: number;
}

interface Host {
  mesh: THREE.InstancedMesh;
  x: number;
  y: number;
  z: number;
  /** Per butterfly: radius, height over the ground, phase, speed, turn of its path, 1 for a figure of eight. */
  flight: Float32Array;
  /** Per butterfly: how far it has drawn away (x, up, z), eased. */
  away: Float32Array;
  awayAttr: THREE.InstancedBufferAttribute;
  /** False once it has settled back, so nothing is written while nothing moves. */
  stirred: boolean;
}

const VERTEX = /* glsl */ `
  attribute float aSide;      // -1 the left wing, +1 the right
  attribute vec4 aFlight;     // radius, height, phase, speed
  attribute vec3 aShape;      // turn of the path, 1 = figure of eight, beats a second
  attribute vec3 aAway;       // drawn away from Meshy: x, up, z
  attribute vec3 aTint;
  uniform float uTime;
  uniform float uSize;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vLit;

  // where on its path at time t: a circle, or a figure of eight laid across it
  vec2 path(float t, float radius, float eight) {
    vec2 p = vec2(sin(t), mix(cos(t), sin(t) * cos(t), eight)) * radius;
    return p;
  }

  void main() {
    vUv = uv;
    vTint = aTint;
    float t = uTime * aFlight.w + aFlight.z;
    vec2 here = path(t, aFlight.x, aShape.y);
    vec2 next = path(t + 0.08, aFlight.x, aShape.y);
    float c = cos(aShape.x), s = sin(aShape.x);
    here = vec2(here.x * c - here.y * s, here.x * s + here.y * c);
    next = vec2(next.x * c - next.y * s, next.x * s + next.y * c);
    vec2 ahead = normalize(next - here + vec2(1e-5, 0.0));
    vec2 across = vec2(-ahead.y, ahead.x);

    // the wing: hinged along the body, beating up and down; each beat lifts the body a little
    float beat = sin(uTime * aShape.z * 6.2832 + aFlight.z * 7.0);
    float lift = 0.2 + 0.95 * beat;
    float span = position.x * uSize;            // out from the body
    float along = position.z * uSize;           // along the body
    vec3 wing = vec3(across.x, 0.0, across.y) * (aSide * span * cos(lift)) + vec3(0.0, span * sin(lift), 0.0) + vec3(ahead.x, 0.0, ahead.y) * along;

    // it also rises and falls a little as it goes, out of step with its wings
    float bob = sin(t * 1.7 + aFlight.z) * 0.12 - beat * 0.015;
    vec3 body = vec3(here.x, aFlight.y + bob, here.y) + aAway;
    vec4 world = modelMatrix * instanceMatrix * vec4(body + wing, 1.0);
    // light on the wing: brightest when it stands toward the sun
    vec3 normal = normalize(vec3(across.x, 0.0, across.y) * (-aSide * sin(lift)) + vec3(0.0, cos(lift), 0.0));
    vLit = abs(dot(normal, normalize(vec3(-0.6, 0.55, 0.35))));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uGlow;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vLit;
  void main() {
    // a wing: a larger lobe before and a smaller one behind, cut out of the square
    vec2 p = vUv;
    float fore = length((p - vec2(0.52, 0.66)) / vec2(0.5, 0.36));
    float hind = length((p - vec2(0.42, 0.27)) / vec2(0.4, 0.29));
    float shape = min(fore, hind);
    if (shape > 1.0) discard;
    // paler toward the edge, a darker vein of colour near the body
    vec3 col = mix(vTint * 0.82, vTint, smoothstep(0.0, 0.35, p.x)) * mix(1.0, 1.12, smoothstep(0.6, 1.0, shape));
    col *= 0.78 + vLit * (0.32 + uGlow);
    gl_FragColor = vec4(col, uOpacity * (0.85 + 0.15 * (1.0 - shape)));
  }
`;

export class Butterflies {
  readonly group = new THREE.Group();
  private readonly hosts: Host[] = [];
  private readonly time = { value: 0 };
  private readonly B: ButterflySettings;

  /**
   * @param patches every flower patch on the map
   * @param near places worth having butterflies by: the patches chosen are the fullest ones close to these
   * @param ground height of the ground at (x, z)
   * @param settings what differs from BUTTERFLIES for these
   */
  constructor(patches: FlowerPatch[], near: { x: number; z: number }[], ground: (x: number, z: number) => number, rand: () => number, settings: Partial<ButterflySettings> = {}) {
    const B = (this.B = { ...BUTTERFLIES, ...settings });
    this.group.name = 'butterflies';
    // which patches: for each place in turn, the fullest patch within reach that is not too close to one already taken
    const taken: FlowerPatch[] = [];
    for (const place of near) {
      if (taken.length >= B.patches) break;
      const best = patches
        .filter((p) => p.flowers >= B.minFlowers && Math.hypot(p.x - place.x, p.z - place.z) < B.within && taken.every((t) => Math.hypot(t.x - p.x, t.z - p.z) > B.apart))
        .sort((a, b) => b.flowers - a.flowers || Math.hypot(a.x - place.x, a.z - place.z) - Math.hypot(b.x - place.x, b.z - place.z))[0];
      if (best) taken.push(best);
    }
    // two small squares, one each side of the body
    const wings = new THREE.BufferGeometry();
    wings.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 1, 0, -0.5, 1, 0, 0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, -0.5, 1, 0, 0.5, 0, 0, 0.5], 3));
    wings.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
    wings.setAttribute('aSide', new THREE.Float32BufferAttribute([-1, -1, -1, -1, 1, 1, 1, 1], 1));
    wings.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: this.time, uSize: { value: B.wing }, uGlow: { value: B.glow }, uOpacity: { value: B.opacity } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    let left = B.most;
    const tint = new THREE.Color();
    for (const patch of taken) {
      const count = Math.min(left, B.perPatch[0] + Math.floor(rand() * (B.perPatch[1] - B.perPatch[0] + 1)));
      if (count <= 0) break;
      left -= count;
      const geo = wings.clone();
      const flight = new Float32Array(count * 4);
      const shape = new Float32Array(count * 3);
      const tints = new Float32Array(count * 3);
      const away = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        flight.set([B.radius[0] + rand() * (B.radius[1] - B.radius[0]), B.height[0] + rand() * (B.height[1] - B.height[0]), rand() * 6.2832, (B.speed[0] + rand() * (B.speed[1] - B.speed[0])) * (rand() < 0.5 ? 1 : -1)], i * 4);
        shape.set([rand() * 6.2832, rand() < 0.5 ? 1 : 0, B.beats[0] + rand() * (B.beats[1] - B.beats[0])], i * 3);
        tint.setHex(B.colours[Math.floor(rand() * B.colours.length)]);
        tints.set([tint.r, tint.g, tint.b], i * 3);
      }
      geo.setAttribute('aFlight', new THREE.InstancedBufferAttribute(flight, 4));
      geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 3));
      geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints, 3));
      const awayAttr = new THREE.InstancedBufferAttribute(away, 3);
      awayAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aAway', awayAttr);
      const mesh = new THREE.InstancedMesh(geo, material, count);
      const y = ground(patch.x, patch.z);
      const m = new THREE.Matrix4().makeTranslation(patch.x, y, patch.z);
      for (let i = 0; i < count; i++) mesh.setMatrixAt(i, m);
      // everything a butterfly of this patch can reach, drawn away or not: the renderer drops the whole patch when this is off screen
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(patch.x, y + 1.5, patch.z), B.radius[1] + B.flee.away + 2.5);
      mesh.frustumCulled = true;
      mesh.renderOrder = 7;
      mesh.name = 'butterflies:patch';
      this.group.add(mesh);
      this.hosts.push({ mesh, x: patch.x, y, z: patch.z, flight, away, awayAttr, stirred: false });
    }
    this.group.userData.count = B.most - left;
    this.group.userData.patches = this.hosts.map((h) => [h.x, h.z, h.mesh.count]);
  }

  /** `who` is where Meshy stands. */
  update(time: number, dt: number, who: THREE.Vector3): void {
    this.time.value = time;
    const B = this.B;
    for (const h of this.hosts) {
      const far = Math.hypot(who.x - h.x, who.z - h.z);
      // out of sight in the distance: off, and nothing more is done for it
      h.mesh.visible = far < B.seen;
      if (!h.mesh.visible) continue;
      // nobody near and all settled: nothing to work out
      const close = far < B.radius[1] + B.flee.near + B.flee.away + 1;
      if (!close && !h.stirred) continue;
      let moving = false;
      for (let i = 0; i < h.mesh.count; i++) {
        let wantX = 0;
        let wantY = 0;
        let wantZ = 0;
        if (close) {
          // where this one is on its path now (as the shader has it, near enough: its turn is left out, the path is small)
          const t = time * h.flight[i * 4 + 3] + h.flight[i * 4 + 2];
          const bx = h.x + Math.sin(t) * h.flight[i * 4] + h.away[i * 3];
          const bz = h.z + Math.cos(t) * h.flight[i * 4] + h.away[i * 3 + 2];
          const dx = bx - who.x;
          const dz = bz - who.z;
          const d = Math.hypot(dx, dz);
          // within two metres of her (measured from where it would be had it not drawn away, so it does not flutter back and forth at the edge)
          const home = Math.hypot(bx - h.away[i * 3] - who.x, bz - h.away[i * 3 + 2] - who.z);
          if (home < B.flee.near) {
            const k = 1 - home / B.flee.near;
            wantX = (dx / (d || 1)) * B.flee.away * (0.5 + 0.5 * k);
            wantZ = (dz / (d || 1)) * B.flee.away * (0.5 + 0.5 * k);
            wantY = B.flee.up * (0.6 + 0.4 * k);
          }
        }
        // away quickly, back slowly
        const rate = Math.min(1, dt * (wantY > h.away[i * 3 + 1] ? B.flee.quick : B.flee.slow));
        h.away[i * 3] += (wantX - h.away[i * 3]) * rate;
        h.away[i * 3 + 1] += (wantY - h.away[i * 3 + 1]) * rate;
        h.away[i * 3 + 2] += (wantZ - h.away[i * 3 + 2]) * rate;
        if (Math.abs(h.away[i * 3]) + Math.abs(h.away[i * 3 + 1]) + Math.abs(h.away[i * 3 + 2]) > 0.002) moving = true;
      }
      h.awayAttr.needsUpdate = true;
      h.stirred = moving;
    }
  }
}
