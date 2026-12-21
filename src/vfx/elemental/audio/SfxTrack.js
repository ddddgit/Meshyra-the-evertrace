import { Vector3 } from 'three';
import { settings } from '../config/settings.js';
import { SFX_CUES } from './cues.js';

const _at = new Vector3();

/**
 * Runs one cast's sound cues (see cues.js) against its effect.
 *
 * A cue fires on one of:
 *   - `at`: seconds of the effect's own time (the prefab's clock for the
 *     original effects, so cues stay on their beats at any playback speed;
 *     an ability can give its own as `sfxTime`, else its age is used);
 *   - `on: 'cast' | 'impact' | 'fade' | 'end'`: the ability's phases;
 *   - `on: 'burst', layer`: each burst of a prefab layer, by node name, as
 *     the particles appear (one chime per rune);
 *   - `on: 'trigger', layer`: each time a sub-emitter layer is set off (an
 *     icicle landing sets off its impact layers), played where it happened.
 * `sound` is a file under public/sfx, or a list to pick from at random.
 * `gap` keeps that many effect seconds between plays of a repeating cue.
 * A `loop` cue holds until `until` (effect seconds), until the phase named
 * by `stopOn`, or the end of the cast, then fades over `fadeOut`. `from`
 * starts a sound that many seconds into its file (a loop then loops from
 * there), to skip an uneven opening. Sounds play
 * where the effect is and follow it; trigger sounds stay where they began.
 */
export class SfxTrack {
  /**
   * @param {import('../abilities/Ability.js').Ability} ability
   * @param {import('./SfxEngine.js').SfxEngine} engine
   */
  constructor(ability, engine) {
    this.ability = ability;
    this.engine = engine;
    this.cues = SFX_CUES[ability.element] || [];
    this.voices = [];
    this.fired = new Set();
    this.counts = new Map();
    this.lastAt = new Map();
    this._unhook = [];
    this._lastPhase = null;
  }

  /** Every file the element's cues use. */
  static filesFor(element) {
    return [...new Set((SFX_CUES[element] || []).flatMap((c) => [c.sound].flat()))];
  }

  get _time() {
    const a = this.ability;
    if (a.sfxTime !== undefined) return a.sfxTime;
    return a.effect ? a.effect.time : a.age;
  }

  get _rate() {
    const speed = this.ability.config.playbackSpeed ?? 1;
    return Math.min(2, Math.max(0.5, speed));
  }

  /** Where sounds come from: the effect's root if it has one. */
  _where(out) {
    const root = this.ability.effect?.root;
    if (root?.parent) return root.getWorldPosition(out);
    return out.copy(this.ability.position);
  }

  start() {
    this.fired.clear();
    this.counts.clear();
    this.lastAt.clear();
    this._lastPhase = null;
    const effect = this.ability.effect;
    this.cues.forEach((cue, i) => {
      if ((cue.on !== 'burst' && cue.on !== 'trigger') || !effect) return;
      const emitters = effect.emitters.filter((e) => e.layerName === cue.layer);
      if (!emitters.length) console.warn(`Sound cue ${cue.sound}: no layer named "${cue.layer}" in ${this.ability.element}.`);
      for (const emitter of emitters) {
        const fn = (type, count, where) => {
          if (type === cue.on) this._fire(cue, i, where);
        };
        (emitter.sfxListeners ||= new Set()).add(fn);
        this._unhook.push(() => emitter.sfxListeners.delete(fn));
      }
    });
    this._phase('cast');
  }

  update() {
    const a = this.ability;
    if (a.phase !== this._lastPhase) {
      if (a.phase === 'impact') this._phase('impact');
      if (a.phase === 'fade') this._phase('fade');
      this._lastPhase = a.phase;
    }
    const t = this._time;
    this.cues.forEach((cue, i) => {
      if (cue.at === undefined || this.fired.has(i)) return;
      if (t >= cue.at) this._fire(cue, i);
    });
    // loops that end at a time
    for (const v of this.voices) {
      if (v.cue.until !== undefined && t >= v.cue.until) v.voice.stop(v.cue.fadeOut ?? 0.5);
    }
    this.voices = this.voices.filter((v) => !v.voice._stopping);
    this._where(_at);
    const rate = this._rate;
    for (const v of this.voices) {
      v.voice.setPosition(_at);
      v.voice.setRate(rate * (v.pitch ?? 1));
    }
  }

  stop() {
    this._phase('end');
    for (const off of this._unhook) off();
    this._unhook = [];
    for (const v of this.voices) v.voice.stop(v.cue.fadeOut ?? 0.4);
    this.voices = [];
  }

  _phase(name) {
    for (const v of this.voices) if (v.cue.stopOn === name) v.voice.stop(v.cue.fadeOut ?? 0.2);
    this.cues.forEach((cue, i) => {
      if (cue.on === name && !this.fired.has(i)) this._fire(cue, i);
    });
  }

  _fire(cue, i, where = null) {
    const repeats = cue.on === 'burst' || cue.on === 'trigger';
    if (!repeats) this.fired.add(i);
    if (cue.gap) {
      const t = this._time;
      if (t - (this.lastAt.get(i) ?? -Infinity) < cue.gap) return;
      this.lastAt.set(i, t);
    }
    const n = this.counts.get(i) || 0;
    this.counts.set(i, n + 1);
    if (cue.every && n % cue.every !== 0) return;
    // pitch: a step per repeat (rising chimes) and a little randomness
    let pitch = 1 + (cue.pitchStep || 0) * n;
    if (cue.vary) pitch *= 1 + (Math.random() * 2 - 1) * cue.vary;
    const files = [cue.sound].flat();
    const file = files[Math.floor(Math.random() * files.length)];
    const volume = (cue.volume ?? 1) * (settings.audio.skills?.[this.ability.element] ?? 1);
    const voice = this.engine.play(file, where ?? this._where(_at), {
      volume,
      rate: this._rate * pitch,
      loop: !!cue.loop,
      fadeIn: cue.fadeIn ?? 0,
      from: cue.from ?? 0
    });
    if (voice && cue.loop) this.voices.push({ cue, voice, pitch });
  }
}
