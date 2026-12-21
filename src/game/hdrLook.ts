import * as THREE from 'three';

/**
 * The game draws through the casting sandbox's renderer (src/vfx/elemental/postprocessing, copied as it is there):
 * the scene into an HDR picture, then ACES tone mapping and sRGB at the very end (three's OutputPass). Built-in
 * materials are made for that already, and so is everything the sandbox draws.
 *
 * A few of the game's own materials are not. They write colour that was tuned to go straight to the screen: custom
 * shaders that leave out three's colour chunks (the pond, the falls, the butterflies, the yard's water, fire and
 * crystal halo) and materials with `toneMapped: false` (the arena's sky faces, the monsters' ground marks). Through
 * the HDR picture they would be tone-mapped and encoded a second time. `keepScreenLook` gives each of them, once, a
 * last line that turns what it writes into the HDR value the end of the pipeline turns back into that same colour:
 * inverse ACES (three's own fit, inverted exactly), over the exposure.
 *
 * Additive materials add colour x alpha to what is behind them, so for them it is that sum that is turned into its
 * HDR value (and divided by alpha again for the blend to multiply back): turned first and multiplied after, the
 * crystal halo's faint rays came out as a white bar, the inverse tone map being steep near white.
 *
 * Only blending differs a little: it now happens before the tone map, not after, so a half-clear edge or a glow over
 * a bright background comes out slightly different from before. Opaque colour is unchanged.
 */
const UNTONEMAP_GLSL = /* glsl */ `
// what three's ACESFilmicToneMapping (at exposure GAME_HDR_EXPOSURE) maps to the linear colour lin
float gameAcesFitInverse(float y) {
  y = clamp(y, 0.0, 1.0);
  float A = 1.0 - y * 0.983729;
  float B = 0.0245786 - y * 0.4329510;
  float C = -(0.000090537 + y * 0.238081);
  return (-B + sqrt(max(B * B - 4.0 * A * C, 0.0))) / (2.0 * A);
}
vec3 gameUntonemap(vec3 lin) {
  const mat3 ACESOutputInv = mat3(vec3(0.6430382, 0.0592687, 0.0059619), vec3(0.3111868, 0.9314365, 0.0639290), vec3(0.0457755, 0.0092949, 0.9301184));
  const mat3 ACESInputInv = mat3(vec3(1.7647410, -0.1470279, -0.0363368), vec3(-0.6757777, 1.1602515, -0.1624364), vec3(-0.0889633, -0.0132237, 1.1987733));
  vec3 v = ACESOutputInv * clamp(lin, 0.0, 1.0);
  v = vec3(gameAcesFitInverse(v.r), gameAcesFitInverse(v.g), gameAcesFitInverse(v.b));
  return max(ACESInputInv * v, 0.0) * 0.6 / GAME_HDR_EXPOSURE;
}
vec3 gameScreenToLinear(vec3 c) {
  c = max(c, 0.0);
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
`;

const MAIN = /void\s+main\s*\(\s*(void)?\s*\)/;

/** A material that writes screen-ready colour (see above)? */
function writesScreenColour(m: THREE.Material): boolean {
  const s = m as THREE.ShaderMaterial;
  if (s.isShaderMaterial || (m as THREE.RawShaderMaterial).isRawShaderMaterial) return !s.fragmentShader.includes('colorspace_fragment');
  return m.toneMapped === false;
}

/** Does it add to what is behind it (colour x alpha, plus the background)? */
function additive(m: THREE.Material): boolean {
  return m.blending === THREE.AdditiveBlending || (m.blending === THREE.CustomBlending && m.blendDst === THREE.OneFactor);
}

/** Give one such material its last line, once. `exposure` is the renderer's tone-mapping exposure. */
export function keepScreenLook(m: THREE.Material, exposure: number): void {
  if (m.userData.screenLook) return;
  m.userData.screenLook = true;
  const define = `#define GAME_HDR_EXPOSURE ${exposure.toFixed(4)}\n` + (additive(m) ? '#define GAME_ADDITIVE\n' : '');
  /** The last line: `toLinear` is how what it holds becomes linear colour. */
  const last = (toLinear: string) => `
  #ifdef GAME_ADDITIVE
    float gameAlpha = max(gl_FragColor.a, 0.0001);
    gl_FragColor.rgb = gameUntonemap(${toLinear.replace('$', 'gl_FragColor.rgb * gameAlpha')}) / gameAlpha;
  #else
    gl_FragColor.rgb = gameUntonemap(${toLinear.replace('$', 'gl_FragColor.rgb')});
  #endif
`;
  const s = m as THREE.ShaderMaterial;
  if (s.isShaderMaterial || (m as THREE.RawShaderMaterial).isRawShaderMaterial) {
    // the shader's own main becomes gameMain; the new main runs it, then turns its colour into the HDR value
    const match = MAIN.exec(s.fragmentShader);
    if (!match) return;
    const at = match.index;
    s.fragmentShader =
      s.fragmentShader.slice(0, at) +
      define + UNTONEMAP_GLSL +
      s.fragmentShader.slice(at).replace(MAIN, 'void gameMain()') +
      `\nvoid main() {\n  gameMain();${last('gameScreenToLinear($)')}}\n`;
    s.needsUpdate = true;
    return;
  }
  // a built-in material: after three's colour chunk its colour is linear (the HDR picture is a linear target)
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main()', `${define}${UNTONEMAP_GLSL}\nvoid main()`)
      .replace('#include <colorspace_fragment>', `#include <colorspace_fragment>${last('$')}`);
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|screenLook`;
  m.needsUpdate = true;
}

/**
 * Find and fix every such material in the scene, except under `skip` (the sandbox's effects, which are made for the
 * HDR picture). Cheap enough to run every frame: a material is looked at once.
 */
export function keepScreenLookIn(scene: THREE.Object3D, skip: THREE.Object3D, exposure: number, seen: WeakSet<THREE.Material>): void {
  for (const child of scene.children) {
    if (child === skip) continue;
    child.traverse((o) => {
      const mats = (o as THREE.Mesh).material;
      if (!mats) return;
      for (const m of Array.isArray(mats) ? mats : [mats]) {
        if (seen.has(m)) continue;
        seen.add(m);
        if (writesScreenColour(m)) keepScreenLook(m, exposure);
      }
    });
  }
}
