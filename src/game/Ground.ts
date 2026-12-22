import * as THREE from 'three';
import { GROUND } from './data';

/** How much of each ground material lies at a spot (each 0..1), and how damp it is. */
export interface GroundMix {
  grass: number;
  dirt: number;
  stone: number;
  leaves: number;
  wet: number;
}

const SETS = ['grass', 'dirt', 'stone', 'leaves'] as const;
type SetName = (typeof SETS)[number];

/** A 1×1 stand-in shown for the moment before a real map has loaded, so the ground is never black. */
function swatch(r: number, g: number, b: number, srgb: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * The ground of Wildbond Forest: four scanned PBR materials (public/assets/textures/ground, all CC0 from
 * Poly Haven) laid out by one splat map —
 *
 *   R  grass    the default
 *   G  dirt     paths, trodden and bare ground, round the rune circle and the tree roots
 *   B  stone    gravel: the stream bed, ruins, slopes too steep for grass
 *   A  leaves   leaf litter under trees and along walls
 *
 * The map is not painted by hand: it is worked out from the level itself (where the paths, the circle, the
 * water, the walls, the trees and the steep ground really are), so it can never show a path that is not there.
 * A second small map carries dampness, which darkens dirt and stone near water and lets them shine a little.
 *
 * In the shader the four materials are blended by their height maps as well as by the splat weights, so stones
 * stand proud of the dirt between them and grass creeps into the low places — the border is never a straight line.
 */
export class Ground {
  readonly material: THREE.MeshStandardMaterial;
  readonly size = GROUND.splatSize;
  /** Layout only: what the level asks for at each texel, before any tree is known. grass, dirt, stone, leaves, wet. */
  private readonly base: Float32Array;
  private readonly splat: THREE.DataTexture;
  private readonly aux: THREE.DataTexture;
  private readonly uniforms: Record<string, THREE.IUniform>;

  /** `half` = half the side of the square of world the map covers, centred on the origin. */
  constructor(private readonly half: number, layout: (x: number, z: number) => GroundMix) {
    const n = this.size;
    this.base = new Float32Array(n * n * 5);
    for (let j = 0; j < n; j++) {
      const z = ((j + 0.5) / n) * 2 * half - half;
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n) * 2 * half - half;
        const m = layout(x, z);
        this.base.set([m.grass, m.dirt, m.stone, m.leaves, m.wet], (j * n + i) * 5);
      }
    }
    this.splat = new THREE.DataTexture(new Uint8Array(n * n * 4), n, n, THREE.RGBAFormat);
    this.aux = new THREE.DataTexture(new Uint8Array(n * n * 4), n, n, THREE.RGBAFormat);
    for (const t of [this.splat, this.aux]) {
      t.magFilter = t.minFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    }

    const u: Record<string, THREE.IUniform> = {
      uSplat: { value: this.splat },
      uAux: { value: this.aux },
      uHalf: { value: half },
      uNormalK: { value: GROUND.normalStrength },
      uTile: { value: new THREE.Vector4(GROUND.tile.grass, GROUND.tile.dirt, GROUND.tile.stone, GROUND.tile.leaves) },
    };
    const mean: Record<SetName, [number, number, number]> = { grass: [151, 131, 89], dirt: [106, 90, 68], stone: [135, 125, 110], leaves: [114, 77, 52] };
    const loader = new THREE.TextureLoader();
    SETS.forEach((name, k) => {
      const K = 'GDSL'[k];
      u[`uCol${K}`] = { value: swatch(...mean[name], true) };
      u[`uNor${K}`] = { value: swatch(128, 128, 255, false) };
      u[`uRh${K}`] = { value: swatch(230, 100, 0, false) };
      u[`uTint${K}`] = { value: new THREE.Color(GROUND.tint[name]) };
      const load = (file: string, key: string, srgb: boolean) =>
        loader.load(
          `./assets/textures/ground/${name}/${name}_${file}.jpg`,
          (t) => {
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.anisotropy = 8;
            if (srgb) t.colorSpace = THREE.SRGBColorSpace;
            (u[key].value as THREE.Texture).dispose();
            u[key].value = t;
          },
          undefined,
          () => console.warn(`[ground] ${name}_${file}.jpg is missing from public/assets/textures/ground/${name}/`),
        );
      load('color', `uCol${K}`, true);
      load('normal', `uNor${K}`, false);
      load('rough_height', `uRh${K}`, false);
    });
    this.uniforms = u;

    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGPos;\nvarying vec3 vGNrm;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvGNrm = normalize(mat3(modelMatrix) * objectNormal);')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
        .replace('#include <map_fragment>', FRAG_MIX)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mat3(viewMatrix) * gNormal);');
    };
    // One program for every ground mesh, whatever else changes on the material.
    mat.customProgramCacheKey = () => 'wildbond-ground';
    this.material = mat;
    this.compose([]);
  }

  /** What the layout alone asks for at a spot (no trees): the grass and the scatter read this. */
  at(x: number, z: number): GroundMix {
    const n = this.size;
    const i = Math.min(n - 1, Math.max(0, Math.floor(((x + this.half) / (2 * this.half)) * n)));
    const j = Math.min(n - 1, Math.max(0, Math.floor(((z + this.half) / (2 * this.half)) * n)));
    const o = (j * n + i) * 5;
    const b = this.base;
    return { grass: b[o], dirt: b[o + 1], stone: b[o + 2], leaves: b[o + 3], wet: b[o + 4] };
  }

  /**
   * Write the splat map: the layout, plus bare earth and fallen leaves round every tree trunk given.
   * Called again when the trees change (the Blender scene brings its own).
   */
  compose(trunks: { x: number; z: number; r: number }[]): void {
    const n = this.size;
    const b = this.base;
    const extra = new Float32Array(n * n * 2); // dirt, leaves added by trees
    const perMetre = n / (2 * this.half);
    // a number from 0 to 1 that is always the same for the same place
    const hash = (x: number, z: number, k: number) => {
      const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
      return v - Math.floor(v);
    };
    for (const t of trunks) {
      // the bare earth among the roots: none under some trees, a hand's breadth under others, a wide worn round under a few
      const bare = hash(t.x, t.z, 1) < GROUND.rootBare ? GROUND.treeDirt * (GROUND.rootSpread[0] + (GROUND.rootSpread[1] - GROUND.rootSpread[0]) * hash(t.x, t.z, 2) ** 1.8) : 0;
      const reach = t.r + Math.max(GROUND.treeLeaves, bare * 1.5);
      const i0 = Math.max(0, Math.floor((t.x - reach + this.half) * perMetre));
      const i1 = Math.min(n - 1, Math.ceil((t.x + reach + this.half) * perMetre));
      const j0 = Math.max(0, Math.floor((t.z - reach + this.half) * perMetre));
      const j1 = Math.min(n - 1, Math.ceil((t.z + reach + this.half) * perMetre));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const x = ((i + 0.5) / n) * 2 * this.half - this.half;
          const z = ((j + 0.5) / n) * 2 * this.half - this.half;
          // Leaves lie a little downwind of the trunk, not in a neat ring round it.
          const d = Math.hypot(x - t.x, z - t.z) - t.r;
          const dl = Math.hypot(x - t.x - GROUND.wind[0] * 0.9, z - t.z - GROUND.wind[1] * 0.9) - t.r;
          const o = (j * n + i) * 2;
          if (bare > 0) {
            // ragged: the edge runs in and out round the trunk, differently for each tree
            const a = Math.atan2(z - t.z, x - t.x);
            const ragged = 1 + 0.3 * Math.sin(a * 3 + hash(t.x, t.z, 3) * 6.28) + 0.18 * Math.sin(a * 7 + hash(t.x, t.z, 4) * 6.28);
            extra[o] = Math.max(extra[o], 1 - smooth(bare * 0.25 * ragged, bare * ragged, d));
          }
          extra[o + 1] = Math.max(extra[o + 1], 0.85 * (1 - smooth(0.4, GROUND.treeLeaves, dl)));
        }
      }
    }
    const s = this.splat.image.data as Uint8Array;
    const a = this.aux.image.data as Uint8Array;
    for (let k = 0; k < n * n; k++) {
      const o = k * 5;
      const dirt = Math.max(b[o + 1], extra[k * 2] * 0.9);
      const leaves = Math.max(b[o + 3], extra[k * 2 + 1] * (1 - b[o + 1]) * (1 - b[o + 2]));
      const stone = b[o + 2];
      // Whatever is not dirt, stone or leaves is grass.
      const grass = Math.max(0, Math.min(b[o], 1 - Math.max(dirt, stone) - leaves * 0.6));
      const sum = grass + dirt + stone + leaves || 1;
      s[k * 4] = Math.round((grass / sum) * 255);
      s[k * 4 + 1] = Math.round((dirt / sum) * 255);
      s[k * 4 + 2] = Math.round((stone / sum) * 255);
      s[k * 4 + 3] = Math.round((leaves / sum) * 255);
      a[k * 4] = Math.round(b[o + 4] * 255);
      a[k * 4 + 3] = 255;
    }
    this.splat.needsUpdate = true;
    this.aux.needsUpdate = true;
  }

  /** For the report and the debug readout. */
  get textureCount(): number {
    return Object.values(this.uniforms).filter((x) => (x.value as THREE.Texture)?.isTexture).length;
  }
}

function smooth(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const FRAG_HEAD = /* glsl */ `
varying vec3 vGPos;
varying vec3 vGNrm;
uniform sampler2D uSplat, uAux;
uniform sampler2D uColG, uColD, uColS, uColL;
uniform sampler2D uNorG, uNorD, uNorS, uNorL;
uniform sampler2D uRhG, uRhD, uRhS, uRhL;
uniform vec3 uTintG, uTintD, uTintS, uTintL;
uniform vec4 uTile;
uniform float uHalf, uNormalK;
vec3 gNormal;
float gRough;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// One material at this spot. It is read at two sizes and the two are mixed by a slow noise, so the same
// stone or tuft never lines up in a visible grid however far the texture is repeated.
// It is only read where the splat map puts some of it (most of the meadow is grass alone), so the slopes of the
// texture coordinates are worked out beforehand and handed in: inside a branch the GPU cannot find them itself.
void gLayer(sampler2D colT, sampler2D norT, sampler2D rhT, vec2 wp, vec2 dx, vec2 dy, float tile, float m, out vec3 col, out vec3 nor, out vec2 rh) {
  vec2 a = wp / tile;
  vec2 b = wp / (tile * 1.73) + vec2(0.37, 0.61);
  col = mix(textureGrad(colT, a, dx / tile, dy / tile).rgb, textureGrad(colT, b, dx / (tile * 1.73), dy / (tile * 1.73)).rgb, m);
  // Only the colour needs the second reading; relief and roughness repeat far less visibly, and each reading costs.
  nor = textureGrad(norT, a, dx / tile, dy / tile).rgb * 2.0 - 1.0;
  rh = textureGrad(rhT, a, dx / tile, dy / tile).rg;
}
`;

const FRAG_MIX = /* glsl */ `
{
  vec2 wp = vGPos.xz;
  vec2 suv = wp / (2.0 * uHalf) + 0.5;
  // The map is read a few centimetres off, differently everywhere, so a border follows no straight texel edge.
  vec2 wob = (vec2(gNoise(wp * 1.9), gNoise(wp * 1.9 + 31.7)) - 0.5) * 0.5 / (2.0 * uHalf);
  vec4 w = texture2D(uSplat, suv + wob);
  // Where two kinds of ground meet, noise at two sizes pushes the border about: tongues and flecks, never a clean line.
  float edge = 4.0 * max(max(w.x * w.y, w.x * w.z), max(w.x * w.w, w.y * w.w));
  float fray = (gNoise(wp * 0.9 + 11.0) - 0.5) * 0.65 + (gNoise(wp * 3.3 + 4.0) - 0.5) * 0.35;
  w.x = clamp(w.x + fray * edge * ${GROUND.edgeNoise.toFixed(2)}, 0.0, 1.0);
  w /= max(1e-4, w.x + w.y + w.z + w.w);
  float wet = texture2D(uAux, suv + wob).r;
  float m = smoothstep(0.3, 0.7, gNoise(wp * 0.09 + 3.1));

  vec2 dx = dFdx(wp);
  vec2 dy = dFdy(wp);
  vec3 cG = vec3(0.0), cD = vec3(0.0), cS = vec3(0.0), cL = vec3(0.0);
  vec3 nG = vec3(0.0, 0.0, 1.0), nD = nG, nS = nG, nL = nG;
  vec2 rG = vec2(1.0, 0.5), rD = rG, rS = rG, rL = rG;
  if (w.x > 0.012) gLayer(uColG, uNorG, uRhG, wp, dx, dy, uTile.x, m, cG, nG, rG);
  if (w.y > 0.012) gLayer(uColD, uNorD, uRhD, wp, dx, dy, uTile.y, m, cD, nD, rD);
  if (w.z > 0.012) gLayer(uColS, uNorS, uRhS, wp, dx, dy, uTile.z, m, cS, nS, rS);
  if (w.w > 0.012) gLayer(uColL, uNorL, uRhL, wp, dx, dy, uTile.w, m, cL, nL, rL);

  // Height blend. Dirt sits lowest, grass a little above it, stones stand out of the ground, leaves lie on top.
  vec4 h = vec4(rG.y + 0.10, rD.y - 0.06, rS.y + 0.22, rL.y + 0.16);
  vec4 a = mix(vec4(-4.0), h * 0.55 + w * 1.6, step(0.012, w));
  float top = max(max(a.x, a.y), max(a.z, a.w)) - ${GROUND.blendSoft.toFixed(2)};
  vec4 k = max(a - top, 0.0);
  k /= k.x + k.y + k.z + k.w;

  vec3 col = cG * uTintG * k.x + cD * uTintD * k.y + cS * uTintS * k.z + cL * uTintL * k.w;
  // Big soft patches of lighter and darker ground, and grass that yellows here and there.
  float big = gNoise(wp * 0.045 + 7.3);
  col *= mix(0.80, 1.14, big);
  col = mix(col, col * vec3(1.16, 1.02, 0.72), k.x * smoothstep(0.55, 0.9, gNoise(wp * 0.11 + 19.0)) * 0.6);
  // The grass itself is never one flat green: lighter and darker at the size of a few strides, and again at the size of a tussock.
  col *= 1.0 + k.x * ((gNoise(wp * 0.31 + 52.0) - 0.5) * 2.0 * ${GROUND.grassDetail[0].toFixed(2)} + (gNoise(wp * 1.37 + 9.0) - 0.5) * 2.0 * ${GROUND.grassDetail[1].toFixed(2)});
  // Damp ground by the water: a shade darker, and it catches a little light.
  float damp = wet * (k.y + k.z * 0.8 + k.w * 0.5);
  col *= mix(1.0, 0.56, damp);

  diffuseColor.rgb *= col;
  gRough = mix(mix(0.86, 1.0, rG.x) * k.x + mix(0.88, 1.0, rD.x) * k.y + mix(0.85, 0.98, rS.x) * k.z + mix(0.86, 1.0, rL.x) * k.w, 0.64, damp);
  vec3 nt = nG * k.x + nD * k.y + nS * k.z + nL * k.w;
  // Tangent space lies flat on the world here: texture u runs along world x, v along world z.
  gNormal = normalize(vec3(vGNrm.x + nt.x * uNormalK, vGNrm.y, vGNrm.z + nt.y * uNormalK));
}
`;
