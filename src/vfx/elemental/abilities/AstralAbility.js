import { Mesh, PlaneGeometry, Vector3 } from 'three';
import { Ability, AbilityPhase } from './Ability.js';
import {
  AstralSprite,
  createAstralSpriteMaterial,
  createAstralTailMaterial,
  createAstralTailGeometry
} from '../materials/AstralMaterial.js';
import { ParticleShape } from '../particles/ParticleSystem.js';
import { RateEmitter } from '../particles/ParticleEngine.js';
import { LAYER } from '../core/Layers.js';
import { frame } from '../core/FrameUniforms.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate, lerp, Easing, randRange } from '../utils/math.js';

const _emit = {};
const _pos = new Vector3();
const _dir = new Vector3();
const _hand = new Vector3();
const _target = new Vector3();
const _flight = new Vector3();
const _va = new Vector3();
const _vb = new Vector3();

/** One quad, shared by every sprite of every instance. */
const SPRITE_GEOMETRY = new PlaneGeometry(1, 1);

/**
 * ASTRAL BOLT — 星辰弹道. A star-bolt thrown from the hand along the aimed line.
 *
 * Three beats, timed the way the reference effect is:
 *
 *   1. **Muzzle** — a four-pointed star flashes at the hand with a ring and a
 *      spray of sparks. The bolt waits `launchDelay` inside it before leaving.
 *   2. **Flight** — a white-hot head with a spinning shell and a violet halo
 *      races out at `speed`, dragging a tapered comet tail that sheds sparkles
 *      and throws rings off behind it.
 *   3. **Impact** — a blue starburst with a horizontal flare over a dark disc,
 *      shards blown outward, then a churning violet nebula full of stars that
 *      disperses from the inside out and leaves dust hanging in the air.
 *
 * Like the rest of the sandbox, a cast captures only dice rolls (`_seed`) and
 * timestamps; every size, colour and duration is resolved against
 * `settings.astral` each frame, so the editor reshapes a bolt mid-flight and a
 * paused burst in place.
 */
export class AstralAbility extends Ability {
  constructor(context) {
    super('astral', context);
  }

  /* ------------------------------------------------------------------ */
  /* Construction                                                        */
  /* ------------------------------------------------------------------ */

  createShaders() {
    const sprite = (mode, renderOrder, additive = true) => {
      const material = createAstralSpriteMaterial(mode, { additive });
      const mesh = new Mesh(SPRITE_GEOMETRY, material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = renderOrder;
      mesh.visible = false;
      this.group.add(mesh);
      this.sprites.push(mesh);
      return material;
    };

    this.sprites = [];

    // Dark layers first so the glow adds over them.
    this.impactDark = sprite(AstralSprite.GLOW, 9, false);
    this.impactNebula = sprite(AstralSprite.NEBULA, 10, false);

    this.muzzleGlow = sprite(AstralSprite.GLOW, 13);
    this.muzzleRing = sprite(AstralSprite.RING, 14);
    this.muzzleStar = sprite(AstralSprite.FLARE, 15);

    this.headHalo = sprite(AstralSprite.GLOW, 13);
    this.headShell = sprite(AstralSprite.RING, 14);
    this.headFlare = sprite(AstralSprite.FLARE, 15);
    this.headCore = sprite(AstralSprite.GLOW, 16);

    this.impactBurst = sprite(AstralSprite.STARBURST, 15);
    this.impactFlare = sprite(AstralSprite.FLARE, 16);

    this.tailGeometry = createAstralTailGeometry(40);
    this.tailDark = createAstralTailMaterial({ dark: true });
    this.tailLight = createAstralTailMaterial();
    this.tailMaterials = [this.tailDark, this.tailLight];
    this.tailMeshes = this.tailMaterials.map((material, index) => {
      const mesh = new Mesh(this.tailGeometry, material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = index === 0 ? 10 : 12;
      mesh.visible = false;
      this.group.add(mesh);
      return mesh;
    });

    this._seed = 0;
    this._sinceImpact = 0;
    this._tailAtImpact = 0;
    this._smokeFired = false;
    this._flightAngle = 0;
  }

  createParticles() {
    const particles = this.ctx.particles;

    // Muzzle sparks and impact shards: velocity-stretched streaks.
    this.sparks = particles.get('astral.sparks', {
      capacity: 2400,
      shape: ParticleShape.STREAK,
      additive: true,
      stretch: true,
      softFade: 0.25
    });
    this.sparks.uniforms.uDrag.value = 4.5;
    this.sparks.uniforms.uEndSize.value = 0.2;
    this.sparks.uniforms.uSizeIn.value = 0.02;
    this.sparks.uniforms.uFadeIn.value = 0.02;
    this.sparks.uniforms.uFadeOut.value = 0.4;

    // Star dust: sparkles shed off the tail, and what hangs after the burst.
    this.dust = particles.get('astral.dust', {
      capacity: 3000,
      shape: ParticleShape.SOFT,
      additive: true,
      curl: true,
      softFade: 0.3
    });
    this.dust.uniforms.uDrag.value = 2.2;
    this.dust.uniforms.uEndSize.value = 0.3;
    this.dust.uniforms.uSizeIn.value = 0.05;
    this.dust.uniforms.uFadeIn.value = 0.05;
    this.dust.uniforms.uFadeOut.value = 0.35;

    // The rings the head throws off behind it.
    this.rings = particles.get('astral.rings', {
      capacity: 400,
      shape: ParticleShape.RING,
      additive: true,
      softFade: 0.3
    });
    this.rings.uniforms.uDrag.value = 3.0;
    this.rings.uniforms.uSizeIn.value = 0.05;
    this.rings.uniforms.uFadeIn.value = 0.04;
    this.rings.uniforms.uFadeOut.value = 0.2;
    this.rings.uniforms.uGravity.value.set(0, 0, 0);

    // Violet gas: the body of the nebula. Non-additive so it reads dark.
    this.smoke = particles.get('astral.smoke', {
      capacity: 1200,
      shape: ParticleShape.SMOKE,
      additive: false,
      curl: true,
      softFade: 0.8
    });
    this.smoke.uniforms.uDrag.value = 3.0;
    this.smoke.uniforms.uEndSize.value = 2.2;
    this.smoke.uniforms.uSizeIn.value = 0.1;
    this.smoke.uniforms.uFadeIn.value = 0.1;
    this.smoke.uniforms.uFadeOut.value = 0.35;

    this.sparkleEmitter = new RateEmitter();
    this.ringEmitter = new RateEmitter();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get instanceCount() {
    let count = 0;
    for (const mesh of this.sprites) if (mesh.visible) count++;
    for (const mesh of this.tailMeshes) if (mesh.visible) count++;
    return count;
  }

  get impactDuration() {
    return Math.max(0.05, settings.astral.impactTime * settings.global.lifetime);
  }

  get fadeDuration() {
    return Math.max(0.05, settings.astral.fadeTime * settings.global.lifetime);
  }

  /** Has the bolt left the hand yet? */
  get launched() {
    return this.age >= settings.astral.launchDelay;
  }

  /** The bolt sits in the muzzle flash for `launchDelay` before it leaves. */
  advance(dt) {
    if (!this.launched) return false;
    return super.advance(dt);
  }

  /* ------------------------------------------------------------------ */
  /* Geometry — resolved from live settings every frame                  */
  /* ------------------------------------------------------------------ */

  _handPoint(out) {
    const c = settings.astral;
    out
      .copy(this.origin)
      .addScaledVector(this.direction, c.handForward)
      .addScaledVector(this.side, c.handSide);
    out.y = c.handHeight;
    return out;
  }

  _impactPoint(out) {
    this.pointAt(1, out);
    out.y = settings.astral.endHeight;
    return out;
  }

  /** A point on the flight line, `s` 0..1 from the hand to the target. */
  _axisPoint(s, out) {
    this._handPoint(_hand);
    this._impactPoint(_target);
    return out.lerpVectors(_hand, _target, saturate(s));
  }

  _axisLength() {
    this._handPoint(_hand);
    this._impactPoint(_target);
    return Math.max(0.1, _hand.distanceTo(_target));
  }

  /** Screen-space angle of the flight direction, so flares lie along it. */
  _updateFlightAngle() {
    this._handPoint(_hand);
    this._impactPoint(_target);
    _flight.subVectors(_target, _hand).normalize();
    const view = this.ctx.camera.matrixWorldInverse;
    _va.copy(_target).applyMatrix4(view);
    _vb.copy(_target).add(_flight).applyMatrix4(view);
    this._flightAngle = Math.atan2(_vb.y - _va.y, _vb.x - _va.x);
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  onSpawn() {
    this.sparkleEmitter.reset();
    this.ringEmitter.reset();
    this._seed = Math.random() * 100;
    this._sinceImpact = 0;
    this._tailAtImpact = 0;
    this._smokeFired = false;

    for (const mesh of this.sprites) mesh.visible = false;
    for (const mesh of this.tailMeshes) mesh.visible = false;

    this._syncParticles();
    this._muzzleFx();
    this._updateVisuals(0);
  }

  _muzzleFx() {
    const c = settings.astral;
    const g = settings.global;
    this._handPoint(_pos);

    _emit.position = _pos;
    _emit.radius = 0.08;
    _emit.direction = _dir.copy(this.direction);
    _emit.speed = c.muzzleSparkSpeed;
    _emit.speedVariance = 0.8;
    _emit.spread = 1.0;
    _emit.inherit = null;
    _emit.anchor = null;
    _emit.size = 0.04;
    _emit.sizeVariance = 0.6;
    _emit.life = 0.3;
    _emit.lifeVariance = 0.5;
    _emit.spin = 0;
    _emit.tint = null;
    _emit.time = frame.uTime.value;
    this.sparks.emit(Math.round(c.muzzleSparks * g.particleCount), _emit);

    this.ctx.flash.trigger(getColor(c.colorFlash), c.castFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 0.6 * g.explosionIntensity;
  }

  _syncParticles() {
    const c = settings.astral;
    const g = settings.global;

    this.sparks.setGradient(
      getColor(c.colorSparkA),
      getColor(c.colorSparkB),
      getColor(c.colorSparkC),
      getColor(c.colorSparkD)
    );
    this.sparks.uniforms.uGravity.value.set(0, -2, 0);
    this.sparks.uniforms.uSizeScale.value = g.particleSize * 2.5;
    this.sparks.uniforms.uLifeScale.value = g.particleLifetime;
    this.sparks.uniforms.uSpeedScale.value = g.particleSpeed;
    this.sparks.uniforms.uOpacity.value = g.opacity;
    this.sparks.uniforms.uGlow.value = c.glow * 2.2 * g.glow;
    this.sparks.uniforms.uStretch.value = c.shardStretch;
    this.sparks.uniforms.uTurbulence.value = 0.2 * g.turbulence;

    this.dust.setGradient(
      getColor(c.colorDustA),
      getColor(c.colorDustB),
      getColor(c.colorDustC),
      getColor(c.colorDustD)
    );
    this.dust.uniforms.uGravity.value.set(0, 0.15, 0);
    this.dust.uniforms.uSizeScale.value = g.particleSize * 1.4;
    this.dust.uniforms.uLifeScale.value = g.particleLifetime;
    this.dust.uniforms.uSpeedScale.value = g.particleSpeed;
    this.dust.uniforms.uOpacity.value = g.opacity;
    this.dust.uniforms.uGlow.value = c.glow * 2.5 * g.glow;
    this.dust.uniforms.uTurbulence.value = 0.6 * g.turbulence;

    const ring = getColor(c.colorShell);
    this.rings.setGradient(ring, ring, getColor(c.colorTail), getColor(c.colorTailEnd));
    this.rings.uniforms.uSizeScale.value = g.particleSize;
    this.rings.uniforms.uEndSize.value = c.ringGrow;
    this.rings.uniforms.uLifeScale.value = g.particleLifetime;
    this.rings.uniforms.uSpeedScale.value = g.particleSpeed;
    this.rings.uniforms.uOpacity.value = c.ringOpacity * g.opacity;
    this.rings.uniforms.uGlow.value = c.glow * 1.6 * g.glow;

    this.smoke.setGradient(
      getColor(c.colorSmokeA),
      getColor(c.colorSmokeB),
      getColor(c.colorSmokeC),
      getColor(c.colorSmokeD)
    );
    this.smoke.uniforms.uGravity.value.set(0, 0.2, 0);
    this.smoke.uniforms.uSizeScale.value = c.smokeSize * g.particleSize;
    this.smoke.uniforms.uLifeScale.value = g.particleLifetime;
    this.smoke.uniforms.uSpeedScale.value = g.particleSpeed;
    this.smoke.uniforms.uOpacity.value = c.smokeOpacity * g.opacity;
    this.smoke.uniforms.uTurbulence.value = 0.5 * g.turbulence;
  }

  /* ------------------------------------------------------------------ */
  /* Sprite posing                                                       */
  /* ------------------------------------------------------------------ */

  /** Pose one sprite. `opacity` 0 hides the mesh outright. */
  _pose(material, position, width, height, rotation, opacity) {
    const mesh = this._meshOf(material);
    if (opacity <= 0.002 || width <= 0 || height <= 0) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    const u = material.uniforms;
    u.uCenter.value.copy(position);
    u.uSize.value.set(width, height);
    u.uRotation.value = rotation;
    u.uOpacity.value = opacity * settings.global.opacity;
  }

  _meshOf(material) {
    if (!this._meshByMaterial) {
      this._meshByMaterial = new Map(this.sprites.map((mesh) => [mesh.material, mesh]));
    }
    return this._meshByMaterial.get(material);
  }

  _colors(material, a, b, cColor, intensity, sharp) {
    const u = material.uniforms;
    u.uColorA.value.copy(getColor(a));
    u.uColorB.value.copy(getColor(b));
    u.uColorC.value.copy(getColor(cColor));
    u.uIntensity.value = intensity;
    u.uSharp.value = sharp;
  }

  /**
   * Re-pose every layer from live settings and the cast's clocks.
   * @param {number} dt
   */
  _updateVisuals(dt) {
    const c = settings.astral;
    const g = settings.global;
    const glow = c.glow;
    this._updateFlightAngle();
    const angle = this._flightAngle;

    /* --- muzzle: lives on the cast's own clock --- */
    this._handPoint(_hand);
    const mAge = this.age;

    const starK = saturate(mAge / Math.max(0.01, c.muzzleStarLife));
    this._colors(this.muzzleStar, c.colorCore, c.colorStar, c.colorGlow, c.muzzleIntensity * glow, 70);
    this.muzzleStar.uniforms.uVertical.value = 1;
    const starSize = c.muzzleStarSize * (1 - 0.55 * starK) * g.explosionIntensity;
    this._pose(this.muzzleStar, _hand, starSize, starSize, 0.3 * starK, Math.pow(1 - starK, 1.4));

    const ringK = saturate(mAge / Math.max(0.01, c.muzzleRingLife));
    this._colors(this.muzzleRing, c.colorCore, c.colorShell, c.colorGlow, 1.6 * glow, 1.0);
    this.muzzleRing.uniforms.uSeed.value = this._seed + mAge * 6;
    const ringSize = c.muzzleRingSize * (0.25 + 0.75 * Easing.outCubic(ringK)) * g.explosionIntensity;
    this._pose(this.muzzleRing, _hand, ringSize, ringSize, mAge * 3, Math.pow(1 - ringK, 2.5) * 0.7);

    const mGlowK = saturate(mAge / Math.max(0.01, c.muzzleStarLife * 2));
    this._colors(this.muzzleGlow, c.colorStar, c.colorGlow, c.colorGlow, 0.8 * glow, 5);
    const mGlowSize = c.muzzleStarSize * 0.9 * (0.6 + 0.4 * mGlowK);
    this._pose(this.muzzleGlow, _hand, mGlowSize, mGlowSize, 0, Math.pow(1 - mGlowK, 2) * 0.3);

    /* --- head: in flight only, gone a beat after it lands --- */
    const inFlight = this.phase === AbilityPhase.TRAVEL && this.launched;
    const afterImpact = this.phase !== AbilityPhase.TRAVEL;
    const headFade = inFlight ? 1 : afterImpact ? 1 - saturate(this._sinceImpact / 0.05) : 0;
    const popIn = Easing.outQuad(saturate((this.age - c.launchDelay) / 0.05));
    const headU = afterImpact ? 1 : this.u;
    this._axisPoint(headU, _pos);

    const flicker = 0.9 + 0.1 * Math.sin(this.age * 47.0 + this._seed);
    const hs = c.headSize * popIn;
    this._colors(this.headFlare, c.colorCore, c.colorStar, c.colorGlow, c.headIntensity * glow * flicker, 55);
    this.headFlare.uniforms.uVertical.value = c.headVertical;
    this._pose(this.headFlare, _pos, hs * c.headStretch, hs, angle, headFade);

    this._colors(this.headCore, c.colorCore, c.colorCore, c.colorStar, c.headIntensity * 1.4 * glow, 7);
    this._pose(this.headCore, _pos, hs * 0.55, hs * 0.55, 0, headFade);

    this._colors(this.headHalo, c.colorShell, c.colorGlow, c.colorGlow, 1.0 * glow, 3.2);
    const halo = c.haloSize * popIn;
    this._pose(this.headHalo, _pos, halo, halo, 0, headFade * c.haloOpacity);

    this._colors(this.headShell, c.colorCore, c.colorShell, c.colorGlow, 1.8 * glow, 0.9);
    this.headShell.uniforms.uSeed.value = this._seed + this.age * c.shellSpin;
    const shell = c.shellSize * popIn;
    // Squashed along the flight line so it reads as a ring around the bolt.
    this._pose(this.headShell, _pos, shell * 0.42, shell, angle, headFade * c.shellOpacity);

    /* --- tail --- */
    const axisLen = this._axisLength();
    const tailSpan = c.tailLength / axisLen;
    let tailU;
    let tailFade;
    if (!afterImpact) {
      tailU = Math.max(0, headU - tailSpan);
      tailFade = inFlight ? popIn : 0;
    } else {
      const k = saturate(this._sinceImpact / Math.max(0.01, c.tailCollapse));
      tailU = lerp(this._tailAtImpact, 1, Easing.outQuad(k));
      tailFade = 1 - k;
    }
    const tailVisible = tailFade > 0.002 && headU - tailU > 1e-3;
    for (const mesh of this.tailMeshes) mesh.visible = tailVisible;
    if (tailVisible) {
      this._axisPoint(tailU, _va);
      for (const material of this.tailMaterials) {
        const u = material.uniforms;
        u.uHead.value.copy(_pos);
        u.uTail.value.copy(_va);
        u.uWidthEnd.value = c.tailWidthEnd;
        u.uWidthCurve.value = c.tailCurve;
        u.uSway.value = c.tailSway;
        u.uScroll.value = c.tailScroll;
        u.uSeed.value = this._seed;
        u.uWisp.value = c.tailWisp;
        u.uColorHead.value.copy(getColor(c.colorTailHead));
        u.uColorMid.value.copy(getColor(c.colorTail));
      }
      this.tailLight.uniforms.uWidth.value = c.tailWidth;
      this.tailLight.uniforms.uSharp.value = c.tailSharp;
      this.tailLight.uniforms.uIntensity.value = c.tailIntensity * glow;
      this.tailLight.uniforms.uOpacity.value = c.tailOpacity * tailFade * g.opacity;
      this.tailLight.uniforms.uColorEnd.value.copy(getColor(c.colorTailEnd));

      this.tailDark.uniforms.uWidth.value = c.tailWidth * c.darkTrailWidth;
      this.tailDark.uniforms.uOpacity.value = c.darkTrailOpacity * tailFade * g.opacity;
      this.tailDark.uniforms.uColorEnd.value.copy(getColor(c.colorDarkTrail));
    }

    /* --- impact: on the clock that starts when it lands --- */
    const s = this._sinceImpact;
    this._impactPoint(_target);
    if (!afterImpact) {
      this._pose(this.impactBurst, _target, 0, 0, 0, 0);
      this._pose(this.impactFlare, _target, 0, 0, 0, 0);
      this._pose(this.impactDark, _target, 0, 0, 0, 0);
      this._pose(this.impactNebula, _target, 0, 0, 0, 0);
    } else {
      const burstK = saturate(s / Math.max(0.01, c.burstLife));
      this._colors(this.impactBurst, c.colorCore, c.colorBurst, c.colorBurstEdge, c.burstIntensity * glow, 9);
      this.impactBurst.uniforms.uRays.value = c.burstRays;
      this.impactBurst.uniforms.uSeed.value = this._seed;
      const burst = c.burstSize * (0.5 + 0.5 * Easing.outQuad(burstK)) * g.explosionIntensity;
      this._pose(this.impactBurst, _target, burst, burst, this._seed + 0.35 * burstK, Math.pow(1 - burstK, 1.5));

      const flareK = saturate(s / Math.max(0.01, c.burstLife * 1.2));
      this._colors(this.impactFlare, c.colorCore, c.colorBurst, c.colorBurstEdge, c.burstIntensity * 0.7 * glow, 40);
      this.impactFlare.uniforms.uVertical.value = 0.15;
      const flareW = c.flareWidth * (0.6 + 0.4 * flareK) * g.explosionIntensity;
      this._pose(this.impactFlare, _target, flareW, flareW * 0.22, 0, Math.pow(1 - flareK, 2) * 0.85);

      const darkK = saturate(s / Math.max(0.01, c.burstLife * 2.2));
      this._colors(this.impactDark, c.colorNebulaDark, c.colorNebulaDark, c.colorNebulaDark, 1, 2.2);
      const dark = c.darkSize * (0.7 + 0.3 * darkK);
      this._pose(this.impactDark, _target, dark, dark, 0, c.darkOpacity * (1 - darkK) * saturate(s / 0.04));

      const total = this.impactDuration + this.fadeDuration;
      const nebK = saturate(s / total);
      this._colors(this.impactNebula, c.colorStarSpeck, c.colorNebula, c.colorNebulaDark, 1, 1);
      this.impactNebula.uniforms.uAge.value = Math.pow(nebK, 1.15);
      this.impactNebula.uniforms.uRays.value = c.starDensity;
      this.impactNebula.uniforms.uSeed.value = this._seed;
      const neb = c.nebulaSize * (0.55 + 0.55 * Easing.outCubic(nebK)) * g.explosionIntensity;
      this._pose(this.impactNebula, _target, neb, neb, s * c.nebulaSwirl, c.nebulaOpacity * saturate((s - 0.04) / 0.08));
    }

    /* --- the light follows the head, then sits on the burst --- */
    this.position.copy(afterImpact ? _target : inFlight ? _pos : _hand);

    if (dt > 0) this._trailFx(dt, inFlight, headU, tailU);
  }

  /** Sparkles shed off the tail and rings thrown off the head, in flight. */
  _trailFx(dt, inFlight, headU, tailU) {
    if (!inFlight) return;
    const c = settings.astral;
    const g = settings.global;
    const time = frame.uTime.value;

    let sparkles = Math.round(this.sparkleEmitter.tick(dt, c.sparkleRate * g.emissionRate) * g.particleCount);
    while (sparkles > 0) {
      const batch = Math.min(sparkles, 4);
      this._axisPoint(randRange(tailU, headU), _pos);
      _emit.position = _pos;
      _emit.radius = c.tailWidth * 0.8;
      _emit.direction = _dir.set(0, 1, 0);
      _emit.speed = c.sparkleDrift;
      _emit.speedVariance = 0.8;
      _emit.spread = 1.0;
      _emit.inherit = null;
      _emit.anchor = null;
      _emit.size = c.sparkleSize;
      _emit.sizeVariance = 0.7;
      _emit.life = c.sparkleLife;
      _emit.lifeVariance = 0.5;
      _emit.spin = 0;
      _emit.tint = null;
      _emit.time = time;
      this.dust.emit(batch, _emit);
      sparkles -= batch;
    }

    const rings = Math.round(this.ringEmitter.tick(dt, c.ringRate * g.emissionRate));
    if (rings > 0) {
      this._axisPoint(headU, _pos);
      this._handPoint(_hand);
      this._impactPoint(_target);
      _emit.position = _pos;
      _emit.radius = 0;
      _emit.direction = _dir.subVectors(_hand, _target).normalize();
      _emit.speed = c.speed * 0.08;
      _emit.speedVariance = 0.3;
      _emit.spread = 0.05;
      _emit.inherit = null;
      _emit.anchor = null;
      _emit.size = c.ringSize;
      _emit.sizeVariance = 0.2;
      _emit.life = c.ringLife;
      _emit.lifeVariance = 0.2;
      _emit.spin = 4;
      _emit.tint = null;
      _emit.time = time;
      this.rings.emit(rings, _emit);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Phases                                                              */
  /* ------------------------------------------------------------------ */

  onTravel(dt) {
    this._syncParticles();
    this._updateVisuals(dt);
  }

  onImpact() {
    const c = settings.astral;
    const g = settings.global;
    const time = frame.uTime.value;

    this._sinceImpact = 0;
    const axisLen = this._axisLength();
    this._tailAtImpact = Math.max(0, 1 - c.tailLength / axisLen);

    this._impactPoint(_pos);

    /* shards blown out of the burst */
    _emit.position = _pos;
    _emit.radius = 0.1;
    _emit.direction = _dir.set(0, 1, 0);
    _emit.speed = c.shardSpeed;
    _emit.speedVariance = 0.6;
    _emit.spread = 1.0;
    _emit.inherit = null;
    _emit.anchor = null;
    _emit.size = c.shardSize;
    _emit.sizeVariance = 0.6;
    _emit.life = c.shardLife;
    _emit.lifeVariance = 0.4;
    _emit.spin = 0;
    _emit.tint = null;
    _emit.time = time;
    this.sparks.emit(Math.round(c.shardCount * g.particleCount), _emit);

    /* star dust that hangs in the air after it */
    _emit.radius = c.nebulaSize * 0.3;
    _emit.speed = 1.2;
    _emit.speedVariance = 0.8;
    _emit.size = c.sparkleSize * 1.2;
    _emit.life = c.dustLife;
    _emit.lifeVariance = 0.5;
    this.dust.emit(Math.round(c.dustCount * g.particleCount), _emit);

    this.ctx.shake.add(
      c.impactShake * g.explosionIntensity * g.cameraShake,
      1 / Math.max(0.1, c.shakeDuration),
      24
    );
    this.ctx.flash.trigger(getColor(c.colorFlash), c.impactFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 1.4 * g.explosionIntensity;

    this._updateVisuals(0);
  }

  onFade(dt, _t) {
    this._sinceImpact += dt;

    // The gas rolls out a beat after the flash, as in the reference.
    if (!this._smokeFired && this._sinceImpact >= settings.astral.smokeDelay) {
      this._smokeFired = true;
      this._nebulaSmoke();
    }

    this._syncParticles();
    this._updateVisuals(dt);
  }

  _nebulaSmoke() {
    const c = settings.astral;
    const g = settings.global;
    this._impactPoint(_pos);
    _emit.position = _pos;
    _emit.radius = c.nebulaSize * 0.15;
    _emit.direction = _dir.set(0, 1, 0);
    _emit.speed = c.smokeSpeed;
    _emit.speedVariance = 0.6;
    _emit.spread = 1.0;
    _emit.inherit = null;
    _emit.anchor = null;
    _emit.size = 0.6;
    _emit.sizeVariance = 0.5;
    _emit.life = c.smokeLife;
    _emit.lifeVariance = 0.35;
    _emit.spin = 0.8;
    _emit.tint = null;
    _emit.time = frame.uTime.value;
    this.smoke.emit(Math.round(c.smokeCount * g.particleCount), _emit);
  }

  onDestroy() {
    for (const mesh of this.sprites) mesh.visible = false;
    for (const mesh of this.tailMeshes) mesh.visible = false;
  }

  dispose() {
    this.tailGeometry.dispose();
    this.tailDark.dispose();
    this.tailLight.dispose();
    for (const mesh of this.sprites) mesh.material.dispose();
    super.dispose();
  }
}
