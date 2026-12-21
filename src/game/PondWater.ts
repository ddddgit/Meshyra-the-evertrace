import * as THREE from 'three';
import { POND } from './data';

/**
 * The surface of the small lake.
 *
 * It is one flat sheet cut to the lake's shore, and everything that makes it water is worked out for each point
 * of it as it is drawn:
 *
 *   depth      how deep the water is under that point (read from a small map made once from the lake's bed). The
 *              shallows are nearly clear, so the stones and sand of the bed show; the middle is deep blue and
 *              hides it. Opacity runs from POND.opacity[0] at the edge to POND.opacity[1] in the middle.
 *   ripples    two sizes of noise sliding slowly across each other tilt the surface (they are its normal). The
 *              wind rises and falls, and they are larger when it blows.
 *   mirror     the tilted surface reflects the sky, more the lower you look across it, and throws back the sun
 *              as a bright glint that moves as the eye does.
 *   foam       a broken white edge where the water is thinnest; it comes and goes.
 *   rings      `splash` starts a ring that spreads from a point and is gone in POND.ring.life seconds: Meshy
 *              wading, a spell landing, anything else that cares to call it.
 */

const MAX_RINGS = 8;

export class PondWater {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly rings: THREE.Vector4[] = Array.from({ length: MAX_RINGS }, () => new THREE.Vector4(0, 0, -100, 0));
  private next = 0;

  /**
   * @param shore the shoreline as points round the lake (x, z), in order
   * @param level height of the water
   * @param depthAt how deep the water is at (x, z); 0 or less on dry ground
   * @param sun the direction the sunlight comes from
   */
  constructor(shore: [number, number][], level: number, depthAt: (x: number, z: number) => number, sun: THREE.Vector3) {
    // the sheet: the shore's outline, a little wider all round so its edge is under the bank
    const cx = shore.reduce((s, p) => s + p[0], 0) / shore.length;
    const cz = shore.reduce((s, p) => s + p[1], 0) / shore.length;
    const shape = new THREE.Shape(shore.map(([x, z]) => new THREE.Vector2(x + ((x - cx) / Math.hypot(x - cx, z - cz)) * 0.7, z + ((z - cz) / Math.hypot(x - cx, z - cz)) * 0.7)));
    const geo = new THREE.ShapeGeometry(shape, 1);
    // drawn in x, y: lay it flat (y becomes z)
    const p = geo.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), 0, p.getY(i));
    geo.computeBoundingSphere();
    const index = Array.from(geo.getIndex()!.array);
    // ShapeGeometry faces +z; laid flat that is downward, so turn every triangle over
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    geo.setIndex(index);

    // the depth map: one reading every few hand's breadths over the lake's bounding square
    const xs = shore.map((q) => q[0]);
    const zs = shore.map((q) => q[1]);
    const min = new THREE.Vector2(Math.min(...xs) - 1.5, Math.min(...zs) - 1.5);
    const size = new THREE.Vector2(Math.max(...xs) + 1.5 - min.x, Math.max(...zs) + 1.5 - min.y);
    const N = 512;
    const data = new Uint8Array(N * N * 4);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const d = depthAt(min.x + ((i + 0.5) / N) * size.x, min.y + ((j + 0.5) / N) * size.y);
        data[(j * N + i) * 4] = Math.round(255 * Math.min(1, Math.max(0, d / POND.deepest)));
        data[(j * N + i) * 4 + 3] = 255;
      }
    }
    const depth = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    depth.magFilter = depth.minFilter = THREE.LinearFilter;
    depth.needsUpdate = true;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uWind: { value: 0.5 },
        uDepth: { value: depth },
        uMin: { value: min },
        uSize: { value: size },
        uMaxDepth: { value: POND.deepest },
        uShallow: { value: new THREE.Color(POND.shallow) },
        uDeep: { value: new THREE.Color(POND.deep) },
        uZenith: { value: new THREE.Color(POND.sky[0]) },
        uHorizon: { value: new THREE.Color(POND.sky[1]) },
        uSunColour: { value: new THREE.Color(POND.sun) },
        uSun: { value: sun.clone().normalize() },
        uOpacity: { value: new THREE.Vector2(POND.opacity[0], POND.opacity[1]) },
        uRipple: { value: new THREE.Vector2(POND.ripple.calm, POND.ripple.windy) },
        uRings: { value: this.rings },
        uRing: { value: new THREE.Vector3(POND.ring.speed, POND.ring.life, POND.ring.height) },
        uFoam: { value: POND.foam },
        uFall: { value: new THREE.Vector3(0, 0, 0) },
      },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uWind, uMaxDepth, uFoam;
        uniform vec3 uFall;
        uniform sampler2D uDepth;
        uniform vec2 uMin, uSize, uOpacity, uRipple;
        uniform vec3 uShallow, uDeep, uZenith, uHorizon, uSunColour, uSun, uRing;
        uniform vec4 uRings[${MAX_RINGS}];
        varying vec3 vWorld;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }

        // how high the surface stands at p: the wind's ripples, and any rings spreading across it
        float surface(vec2 p) {
          float ripple = mix(uRipple.x, uRipple.y, uWind);
          float h = (noise(p * 1.6 + vec2(uTime * 0.16, uTime * 0.07)) * 0.6 + noise(p * 4.1 - vec2(uTime * 0.11, -uTime * 0.21)) * 0.3 + noise(p * 9.0 + vec2(-uTime * 0.3, uTime * 0.18)) * 0.1) * ripple;
          for (int i = 0; i < ${MAX_RINGS}; i++) {
            float age = uTime - uRings[i].z;
            if (age < 0.0 || age > uRing.y) continue;
            float d = distance(p, uRings[i].xy);
            float reach = age * uRing.x;
            // two or three crests riding the front of the ring, dying as it grows old
            float front = exp(-pow((d - reach) / 0.42, 2.0));
            h += sin((d - reach) * 11.0) * front * (1.0 - age / uRing.y) * uRings[i].w * uRing.z;
          }
          return h;
        }

        void main() {
          vec2 p = vWorld.xz;
          float depth = texture2D(uDepth, (p - uMin) / uSize).r * uMaxDepth;
          // the tilt of the surface, from its height just either side
          float e = 0.07;
          float here = surface(p);
          vec3 n = normalize(vec3(here - surface(p + vec2(e, 0.0)), e * 2.2, here - surface(p + vec2(0.0, e))));
          vec3 eye = normalize(cameraPosition - vWorld);
          // the body of the water: clear in the shallows, deep blue where the bed is far down
          float deepness = smoothstep(0.0, uMaxDepth * 0.5, depth);
          vec3 col = mix(uShallow, uDeep, deepness);
          float alpha = mix(uOpacity.x, uOpacity.y, deepness);
          // the mirror: more sky the lower the eye looks across it
          float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(n, eye), 0.0), 4.0);
          vec3 back = reflect(-eye, n);
          vec3 sky = mix(uHorizon, uZenith, clamp(back.y * 1.5, 0.0, 1.0));
          col = mix(col, sky, fresnel * 0.85);
          alpha = max(alpha, fresnel * 0.9);
          // the sun on the water: a hard bright point with a soft glow round it, where the tilt throws it at the eye
          float toSun = max(dot(back, uSun), 0.0);
          float glint = pow(toSun, 260.0) * 5.0 + pow(toSun, 24.0) * 0.22;
          col += uSunColour * glint;
          alpha = min(1.0, alpha + glint);
          // foam where the water is thinnest: broken by noise, breathing in and out, never a fixed line
          float band = 1.0 - smoothstep(0.0, 0.16, depth);
          float broken = noise(p * 3.1 + vec2(uTime * 0.5, 0.0)) * 0.6 + noise(p * 7.3 - vec2(0.0, uTime * 0.8)) * 0.4;
          float breath = 0.5 + 0.5 * sin(uTime * 1.3 + noise(p * 0.7) * 6.2832);
          float foam = band * smoothstep(0.42, 0.68, broken + (breath - 0.5) * 0.5) * uFoam;
          // where the fall lands: the water boils white, thickest in the middle, never the same twice
          if (uFall.z > 0.0) {
            float churn = exp(-pow(distance(p, uFall.xy) / uFall.z, 2.0));
            float boil = noise(p * 4.5 + vec2(0.0, uTime * 2.3)) * 0.55 + noise(p * 10.0 - vec2(uTime * 1.7, uTime * 0.6)) * 0.45;
            foam = max(foam, smoothstep(0.52, 0.2, boil - churn * 0.75) * smoothstep(0.02, 0.35, churn));
          }
          col = mix(col, vec3(0.95, 0.97, 1.0), foam);
          alpha = max(alpha, foam * 0.92);
          // nothing is drawn over dry ground
          if (depth <= 0.0 && foam < 0.02) alpha *= 0.0;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = level;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'water:pond';
  }

  /** Where a fall lands on the water, and how wide it churns: foam boils there. */
  fallAt(x: number, z: number, radius: number): void {
    (this.material.uniforms.uFall.value as THREE.Vector3).set(x, z, radius);
  }

  /** A ring spreading from (x, z); `strength` 1 is a spell landing, less for a footstep. */
  splash(x: number, z: number, strength = 1): void {
    this.rings[this.next].set(x, z, this.material.uniforms.uTime.value as number, strength);
    this.next = (this.next + 1) % MAX_RINGS;
  }

  update(time: number): void {
    this.material.uniforms.uTime.value = time;
    // the wind comes and goes: long lulls, a blow now and then
    const W = POND.ripple;
    this.material.uniforms.uWind.value = Math.min(1, Math.max(0, 0.45 + 0.35 * Math.sin(time * W.gustEvery) + 0.2 * Math.sin(time * W.gustEvery * 2.7 + 1.3)));
  }
}
