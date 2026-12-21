import { AudioListener, AudioLoader, Object3D, PositionalAudio } from 'three';
import { settings } from '../config/settings.js';

/**
 * Plays the abilities' sound effects, placed in the world: a sound comes from
 * where its effect is, so it pans and fades with the camera like the light
 * does. Files live in `public/sfx/<element>/` and are fetched once, on first
 * use or by `preload`. A missing file is reported once and then stays silent,
 * so an ability without its sounds still casts.
 *
 * Browsers start audio suspended until the page gets a key press or a click;
 * the first one resumes it (every cast starts with one).
 */
export class SfxEngine {
  /**
   * @param {THREE.Camera} camera  the listener rides on it
   * @param {THREE.Scene} scene    where the sound sources are placed
   */
  constructor(camera, scene) {
    this.listener = new AudioListener();
    camera.add(this.listener);
    this.scene = scene;
    this.loader = new AudioLoader();
    /** @type {Map<string, Promise<AudioBuffer|null>>} */
    this.buffers = new Map();
    /** @type {Map<string, AudioBuffer|null>} */
    this.ready = new Map();
    /** @type {Set<SfxVoice>} */
    this.voices = new Set();

    const resume = () => {
      if (this.listener.context.state !== 'running') this.listener.context.resume();
    };
    window.addEventListener('pointerdown', resume, { capture: true });
    window.addEventListener('keydown', resume, { capture: true });
  }

  /** Fetch and decode a file once. Resolves to null if it can't be had. */
  load(file) {
    if (!this.buffers.has(file)) {
      const url = `${import.meta.env.BASE_URL}sfx/${file}`;
      const promise = this.loader
        .loadAsync(url)
        .then((buffer) => {
          this.ready.set(file, buffer);
          return buffer;
        })
        .catch(() => {
          console.info(`Sound ${url} is missing; that cue stays silent.`);
          this.ready.set(file, null);
          return null;
        });
      this.buffers.set(file, promise);
    }
    return this.buffers.get(file);
  }

  preload(files) {
    return Promise.all(files.map((f) => this.load(f)));
  }

  /**
   * Start a sound at a point.
   * @param {string} file           path under public/sfx
   * @param {THREE.Vector3} position
   * @param {object} [o]
   * @param {number} [o.volume=1]
   * @param {number} [o.rate=1]      playback rate (pitch and speed together)
   * @param {boolean} [o.loop=false]
   * @param {number} [o.fadeIn=0]    seconds
   * @param {number} [o.from=0]      seconds into the file to start at; a loop
   *   then loops from there to the end (skips a take's uneven opening)
   * @returns {SfxVoice|null}
   */
  play(file, position, { volume = 1, rate = 1, loop = false, fadeIn = 0, from = 0 } = {}) {
    const a = settings.audio;
    if (a.muted || a.volume <= 0) return null;
    const buffer = this.ready.get(file);
    if (buffer === null) return null;
    if (buffer === undefined) {
      // not loaded yet: load it for next time; a cue this late would be off-beat
      this.load(file);
      return null;
    }
    const voice = new SfxVoice(this, buffer, position, { volume: volume * a.volume, rate, loop, fadeIn, from });
    this.voices.add(voice);
    return voice;
  }

  /** Master volume changes reach sounds already playing. */
  update() {
    const a = settings.audio;
    const master = a.muted ? 0 : a.volume;
    for (const v of this.voices) v.setMaster(master);
  }

  stopAll() {
    for (const v of [...this.voices]) v.stop(0);
  }
}

/** One playing sound. */
class SfxVoice {
  constructor(engine, buffer, position, { volume, rate, loop, fadeIn, from = 0 }) {
    this.engine = engine;
    this.base = volume / Math.max(1e-4, settings.audio.volume);
    this.holder = new Object3D();
    this.holder.position.copy(position);
    this.audio = new PositionalAudio(engine.listener);
    this.audio.setRefDistance(settings.audio.refDistance);
    this.audio.setRolloffFactor(settings.audio.rolloff);
    this.audio.setBuffer(buffer);
    this.audio.setLoop(loop);
    if (from > 0 && from < buffer.duration) {
      this.audio.offset = from;
      // Web Audio ignores loopStart while loopEnd is 0, so give both
      if (loop) this.audio.setLoopStart(from).setLoopEnd(buffer.duration);
    }
    this.audio.setPlaybackRate(rate);
    this.holder.add(this.audio);
    engine.scene.add(this.holder);

    const gain = this.audio.gain.gain;
    const now = this.audio.context.currentTime;
    gain.cancelScheduledValues(now);
    if (fadeIn > 0) {
      gain.setValueAtTime(0, now);
      gain.linearRampToValueAtTime(volume, now + fadeIn);
    } else gain.setValueAtTime(volume, now);
    this.volume = volume;

    this.audio.onEnded = () => this._dispose();
    this.audio.play();
  }

  setPosition(p) {
    this.holder.position.copy(p);
  }

  setRate(rate) {
    if (this.audio.isPlaying) this.audio.setPlaybackRate(rate);
  }

  setMaster(master) {
    if (this._stopping) return;
    const v = this.base * master;
    if (Math.abs(v - this.volume) < 1e-3) return;
    this.volume = v;
    this.audio.gain.gain.setTargetAtTime(v, this.audio.context.currentTime, 0.05);
  }

  /** Fade out over `fade` seconds, then end. */
  stop(fade = 0.3) {
    if (this._stopping) return;
    this._stopping = true;
    const gain = this.audio.gain.gain;
    const now = this.audio.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0, now + Math.max(0.01, fade));
    setTimeout(() => this._dispose(), Math.max(0.01, fade) * 1000 + 50);
  }

  _dispose() {
    if (this._gone) return;
    this._gone = true;
    if (this.audio.isPlaying) this.audio.stop();
    this.audio.disconnect();
    this.holder.removeFromParent();
    this.engine.voices.delete(this);
  }
}
