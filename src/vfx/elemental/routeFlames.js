import { Group, Matrix3 } from 'three';
import { UnityFxEffect } from './unityfx/UnityFxEffect.js';
import { LAYER } from './core/Layers.js';
import { HandFlameAbility } from './abilities/FireRowAbilities.js';
import { settings } from './config/settings.js';

/**
 * THE ROUTES' HAND FLAMES (game side). The sandbox's Hand Flame (红焰·施法手部附着, `firehand` in
 * abilities/FireRowAbilities.js), played by the game itself rather than cast: five burn on the stone stage by the
 * house to choose a route from, and the chosen one burns on her casting hand for as long as the route lasts.
 *
 * The prefab, its materials and the player are the sandbox's, as they are. Two things are the game's own:
 *   colour   each layer's colour is turned to the route's (a hue rotation and a saturation, applied to what the
 *            layer has drawn, so the flame keeps its shape, brightness and glow); fire keeps the sandbox's colours;
 *   burning  the prefab's layers each run once for 5 s; these copies run theirs on a loop, so the flame never
 *            goes out (a copy's own settings, the prefab's data shared with the sandbox's Hand Flame untouched).
 */
export const ROUTE_FLAME_LOOK = {
  // hue: degrees turned from the sandbox's red-orange; saturation: 1 keeps it, under 1 pales it toward white;
  // tint (optional): red, green, blue multipliers after that, the only thing that colours the flame's white-hot
  // core (a hue turn leaves white white). Water and frost were both pale cyan with a white core, hard to tell apart:
  // water is now cyan through and through (between thunder's violet-blue and poison's yellow-green), frost a bright
  // icy white with a cool edge.
  thunder: { hue: 215, saturation: 1.3 },
  water: { hue: 169, saturation: 1.6, tint: [0.05, 0.8, 1.0] },
  poison: { hue: 66, saturation: 1.15 },
  fire: { hue: 0, saturation: 1.0 },
  frost: { hue: 180, saturation: 0.04, tint: [1.25, 1.35, 1.5] },
};

/** Linear-light colour turn: tint × saturation × hue rotation, about the luminance axis (Rec. 709 weights). */
function recolorMatrix(hueDegrees, saturation, tint = [1, 1, 1]) {
  const a = (hueDegrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const hue = new Matrix3().set(
    0.2126 + 0.7874 * c - 0.2126 * s, 0.7152 - 0.7152 * c - 0.7152 * s, 0.0722 - 0.0722 * c + 0.9278 * s,
    0.2126 - 0.2126 * c + 0.143 * s, 0.7152 + 0.2848 * c + 0.14 * s, 0.0722 - 0.0722 * c - 0.283 * s,
    0.2126 - 0.2126 * c - 0.7874 * s, 0.7152 - 0.7152 * c + 0.7152 * s, 0.0722 + 0.9278 * c + 0.0722 * s,
  );
  const k = saturation;
  const sat = new Matrix3().set(
    0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k,
    0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k,
    0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k,
  );
  return new Matrix3().set(tint[0], 0, 0, 0, tint[1], 0, 0, 0, tint[2]).multiply(sat.multiply(hue));
}

/**
 * Turn every colour layer of one effect copy (its materials are its own) by `matrix`, after the layer's own
 * shading. Refraction layers (they draw screen offsets, not colour: `uReferenceScale`) are left alone.
 */
function recolor(effect, matrix) {
  for (const m of effect.materials) {
    if (!m.uniforms || m.uniforms.uReferenceScale) continue;
    if (!m.userData.recolor) {
      m.userData.recolor = true;
      m.uniforms.uRecolor = { value: new Matrix3() };
      const fs = m.fragmentShader;
      const end = fs.lastIndexOf('}');
      m.fragmentShader =
        'uniform mat3 uRecolor;\n' + fs.slice(0, end) + '  gl_FragColor.rgb = max(uRecolor * gl_FragColor.rgb, vec3(0.0));\n' + fs.slice(end);
      m.needsUpdate = true;
    }
    m.uniforms.uRecolor.value.copy(matrix);
  }
}

/** One hand flame in a route's colour: `root` is placed by its owner, in the world. */
export class RouteFlame {
  /**
   * @param {import('three').Object3D} parent where it is drawn (the scene)
   * @param {keyof typeof ROUTE_FLAME_LOOK} route
   * @param {number} [scale] the prefab's size (the sandbox holds it in the hand at `settings.firehand.scale`)
   */
  constructor(parent, route, scale = settings.firehand.scale) {
    this.route = route;
    this.root = new Group();
    this.root.name = `vfx:routeFlame:${route}`;
    parent.add(this.root);
    this.scale = scale;
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    this.disposed = false;
    if (HandFlameAbility.assets) this._build();
    else HandFlameAbility.preload().then(() => this._build());
  }

  _build() {
    const assets = HandFlameAbility.assets;
    if (!assets || this.disposed || this.effect) return;
    const effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX, distortionLayer: LAYER.DISTORTION });
    // burning: this copy's layers loop (a shallow copy of each layer's settings, so the shared prefab is not changed)
    for (const e of effect.emitters) e.system = { ...e.system, looping: true };
    effect.root.scale.setScalar(this.scale);
    this.root.add(effect.root);
    const c = settings.firehand;
    effect.setIntensity(c.intensity);
    effect.setSoftScale(c.softParticles);
    effect.setColorClip(c.colorClip);
    this.effect = effect;
    this.setRoute(this.route);
    effect.play();
  }

  /** Turn it to another route's colour (in place: what is burning changes colour at once). */
  setRoute(route) {
    this.route = route;
    const look = ROUTE_FLAME_LOOK[route] ?? ROUTE_FLAME_LOOK.fire;
    if (this.effect) recolor(this.effect, recolorMatrix(look.hue, look.saturation, look.tint));
  }

  set visible(v) {
    this.root.visible = v;
  }

  get visible() {
    return this.root.visible;
  }

  update(dt) {
    if (this.effect && this.root.visible) this.effect.update(dt * Math.max(0.05, settings.firehand.playbackSpeed));
  }

  dispose() {
    this.disposed = true;
    this.effect?.dispose();
    this.effect = null;
    this.root.removeFromParent();
  }
}
