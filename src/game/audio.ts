/**
 * Tiny WebAudio sound — oscillator beeps and the title theme, no audio files.
 * The context is created lazily on the first user gesture.
 *
 * Everything runs through two channels under one volume (the Settings panel, settings.ts):
 *   effects (every sound of play, and the waterfall) and music (the title theme).
 */
import { STEP_SOUND } from './data';
import { onSettings, settings } from './settings';

let ctx: AudioContext | null = null;
/** Master volume; `master` is the effects channel's name in the code below (they share the volume). */
let volume: GainNode | null = null;
let master: GainNode | null = null;
let musicBus: GainNode | null = null;
const lastPlayed = new Map<string, number>();

function ac(): AudioContext | null {
  if (!ctx) {
    try {
      ctx = new AudioContext();
      volume = ctx.createGain();
      volume.gain.value = settings.volume / 100;
      volume.connect(ctx.destination);
      master = ctx.createGain();
      master.gain.value = settings.sfx ? 1 : 0;
      master.connect(volume);
      musicBus = ctx.createGain();
      musicBus.gain.value = settings.music ? 1 : 0;
      musicBus.connect(volume);
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume().then(() => { titleMusicCheck(); mapMusicCheck(); });
  return ctx;
}

// Settings apply at once, eased over a few hundredths of a second so nothing clicks.
onSettings((s) => {
  if (!ctx || !volume || !master || !musicBus) return;
  const t = ctx.currentTime;
  volume.gain.setTargetAtTime(s.volume / 100, t, 0.03);
  master.gain.setTargetAtTime(s.sfx ? 1 : 0, t, 0.03);
  musicBus.gain.setTargetAtTime(s.music ? 1 : 0, t, 0.08);
  titleMusicCheck();
  mapMusicCheck();
});

/** Call from any user gesture so browsers allow sound. */
export function unlockAudio(): void {
  ac();
  titleMusicCheck();
}

function beep(freq: number, duration = 0.08, type: OscillatorType = 'sine', volume = 0.06, delay = 0): void {
  const a = ac();
  if (!a || !master) return;
  const t0 = a.currentTime + delay;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(volume, t0);
  gain.gain.exponentialRampToValueAtTime(0.0008, t0 + duration);
  osc.connect(gain);
  gain.connect(master);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

/** Drops repeats of the same sound inside `minGapMs` so busy fights do not turn into noise. */
function throttled(key: string, minGapMs: number, play: () => void): void {
  const now = performance.now();
  if (now - (lastPlayed.get(key) ?? -1e9) < minGapMs) return;
  lastPlayed.set(key, now);
  play();
}

let noise: AudioBuffer | null = null;

/** A short, soft burst of filtered noise: feet through grass. Louder and brighter at a run. */
function rustle(running: boolean): void {
  const a = ac();
  if (!a || !master) return;
  if (!noise) {
    noise = a.createBuffer(1, Math.floor(a.sampleRate * 0.25), a.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = a.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.5;
  const band = a.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = (running ? 4200 : 3000) + Math.random() * 900;
  band.Q.value = 0.8;
  const gain = a.createGain();
  const now = a.currentTime;
  const peak = running ? 0.03 : 0.016;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(peak, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0005, now + (running ? 0.14 : 0.18));
  src.connect(band).connect(gain).connect(master);
  src.start(now);
  src.stop(now + 0.22);
}

// ---- footsteps on grass (STEP_SOUND): a soft thud as the foot lands, and one of several rustles over it

export interface Step {
  /** -1 her left foot, 1 her right. */
  foot: number;
  /** 0 a walk to 1 a full run. */
  pace: number;
  /** The ground: on grass at all, how tall it is (0 short to 1 tall), how wet and how dry (0 to 1). */
  grass: boolean;
  tall: number;
  wet: number;
  dry: number;
  /** Someone else's step: how much of it reaches her (0 to 1; hers are 1). */
  heard?: number;
}

/**
 * The rustles and the thud are made here, not played from files (reworked 2026-12-17: the generated half-second
 * clips, brought up from very low levels, sounded bad, and the thud was a falling tone that rang like a drum).
 *
 * A rustle is hiss shaped the way pressed grass sounds: not one smooth puff but a scatter of very short grains, many
 * at once as the foot comes down and fewer as the blades settle, over a soft swish. Several are made, each with its
 * own scatter, and one is drawn a step. The thud is a short puff of low rumble with no pitch to it.
 */
let stepRustles: AudioBuffer[] | null = null;
let stepRumble: AudioBuffer | null = null;
let stepLast = -1;

function makeSteps(a: AudioContext): void {
  const S = STEP_SOUND;
  const sr = a.sampleRate;
  stepRustles = [];
  for (let v = 0; v < S.takes; v++) {
    const n = Math.floor(sr * S.grain.seconds);
    const buffer = a.createBuffer(1, n, sr);
    const d = buffer.getChannelData(0);
    // the loudness along it: a soft swish, quick up and slower down...
    const env = new Float32Array(n);
    const up = S.grain.swishUp * sr;
    const down = S.grain.swishDown * sr;
    for (let i = 0; i < n; i++) env[i] = S.grain.swish * (i < up ? i / up : Math.exp(-(i - up) / down));
    // ...and over it the grains: each a few thousandths of a second, crowded at the start and thinning out
    const grains = S.grain.count[0] + Math.floor(Math.random() * (S.grain.count[1] - S.grain.count[0] + 1));
    for (let g = 0; g < grains; g++) {
      const at = Math.pow(Math.random(), S.grain.early) * S.grain.spread * sr;
      const width = (S.grain.width[0] + Math.random() * (S.grain.width[1] - S.grain.width[0])) * sr;
      const peak = (0.35 + Math.random() * 0.65) * Math.exp(-at / (S.grain.fade * sr));
      for (let k = 0; k < width; k++) {
        const i = Math.floor(at + k);
        if (i >= n) break;
        // (a rounded hump, so a grain does not click)
        env[i] += peak * Math.sin((Math.PI * k) / width) ** 2;
      }
    }
    let most = 0;
    for (let i = 0; i < n; i++) {
      // faded out at the very end, whatever fell there
      const tail = Math.min(1, (n - i) / (0.01 * sr));
      d[i] = (Math.random() * 2 - 1) * env[i] * tail;
      most = Math.max(most, Math.abs(d[i]));
    }
    // every take as loud as the next
    for (let i = 0; i < n; i++) d[i] /= Math.max(0.001, most);
    stepRustles.push(buffer);
  }
  // the rumble for the thud: noise with most of its hiss taken out as it is made
  const m = Math.floor(sr * 0.2);
  stepRumble = a.createBuffer(1, m, sr);
  const r = stepRumble.getChannelData(0);
  let last = 0;
  let top = 0;
  for (let i = 0; i < m; i++) {
    last = last * 0.985 + (Math.random() * 2 - 1) * 0.015;
    r[i] = last;
    top = Math.max(top, Math.abs(last));
  }
  // (brought to full scale, so STEP_SOUND.thud is its real loudness: it was several times too loud at first)
  for (let i = 0; i < m; i++) r[i] /= Math.max(0.0001, top);
}

/** One footstep (STEP_SOUND): a soft thud as the foot lands, and a rustle as the grass is pressed. */
export function grassStep(s: Step): void {
  const a = ac();
  if (!a || !master) return;
  if (!stepRustles || !stepRumble) makeSteps(a);
  const S = STEP_SOUND;
  const heard = Math.max(0, Math.min(1, s.heard ?? 1));
  if (heard <= 0.01) return;
  const mix = (r: [number, number] | { walk: number; run: number }, t: number) => (Array.isArray(r) ? r[0] + (r[1] - r[0]) * t : r.walk + (r.run - r.walk) * t);
  const vary = () => 1 + (Math.random() * 2 - 1) * S.vary;
  const now = a.currentTime;
  const out = a.createStereoPanner();
  out.pan.value = s.foot * S.pan;
  out.connect(master);

  // the thud: a short puff of low rumble, heavier at a run and where there is no grass to soften it
  const thud = a.createBufferSource();
  thud.buffer = stepRumble!;
  thud.playbackRate.value = vary();
  const low = a.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = S.thud.below;
  const tg = a.createGain();
  const loud = mix(S.thud, s.pace) * (s.grass ? 1 : S.bare.thud) * heard * vary();
  tg.gain.setValueAtTime(0, now);
  tg.gain.linearRampToValueAtTime(loud, now + 0.012);
  tg.gain.exponentialRampToValueAtTime(0.0004, now + S.thud.seconds);
  thud.connect(low).connect(tg).connect(out);
  thud.start(now, Math.random() * 0.05);
  thud.stop(now + S.thud.seconds + 0.02);

  // the rustle: one of the takes, never the one before, a moment after the foot has touched
  const takes = stepRustles!;
  let i = Math.floor(Math.random() * takes.length);
  if (takes.length > 1 && i === stepLast) i = (i + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length;
  if (heard >= 1) stepLast = i;
  const src = a.createBufferSource();
  src.buffer = takes[i];
  const pitch = vary() * mix(S.tall.pitch, s.tall) * (1 + (S.dry.pitch - 1) * s.dry) * (1 + (S.wet.pitch - 1) * s.wet);
  src.playbackRate.value = pitch;
  // grass is a band of hiss, neither rumble nor whistle: kept between `from` and `to`
  const band = a.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = Math.sqrt(S.grain.from * S.grain.to);
  band.Q.value = Math.sqrt(S.grain.from * S.grain.to) / (S.grain.to - S.grain.from);
  // dry ground is crisp (its treble lifted), wet ground muffled (its treble cut)
  const crisp = a.createBiquadFilter();
  crisp.type = 'highshelf';
  crisp.frequency.value = S.dry.from;
  crisp.gain.value = S.dry.lift * s.dry;
  const muffle = a.createBiquadFilter();
  muffle.type = 'lowpass';
  // (and nothing much above the band on any ground: a quarter of the first take's energy was hiss over 7 kHz)
  const ceiling = S.grain.to * 1.15;
  muffle.frequency.value = ceiling * Math.pow(S.wet.cut / ceiling, Math.max(0, Math.min(1, s.wet)));
  const g = a.createGain();
  g.gain.value = mix(S.rustle, s.pace) * (s.grass ? mix(S.tall.loud, s.tall) : S.bare.rustle) * (1 + (S.wet.loud - 1) * s.wet) * heard * vary();
  src.connect(band).connect(crisp).connect(muffle).connect(g).connect(out);
  src.start(now + S.grain.after);
}

// ---- the map's sounds: recorded loops (public/audio/map/, made by tools/audio/elevenlabs_map_sounds.py), each as
// loud as the forest says for where Meshy stands (Forest.updateSounds, MAP_SOUND)

const loops = new Map<string, { gain: GainNode | null; state: 'loading' | 'ready' | 'missing' }>();

/**
 * Skill sounds come first (asked 2026-12-17): while one is heard, the map's sounds and its music drop to `to` of
 * their level, quickly (`attack` seconds), and come back slowly after it (`release`). The skill sounds themselves
 * (the casting effects' own engine, public/sfx/) are not changed.
 */
const MAP_DUCK = { to: 0.28, attack: 0.05, release: 0.7 };
let duckSounds: GainNode | null = null;
let duckMusic: GainNode | null = null;
let ducked = false;

/** Where the map's sounds (`music` false) or its music are sent: through the gain that drops them under a skill's sound. */
function mapOut(music: boolean): GainNode | null {
  if (!ctx || !master || !musicBus) return null;
  if (!duckSounds || !duckMusic) {
    duckSounds = ctx.createGain();
    duckSounds.connect(master);
    duckMusic = ctx.createGain();
    duckMusic.connect(musicBus);
  }
  return music ? duckMusic : duckSounds;
}

/** Called every frame of play: is a skill's sound being heard? */
export function duckMapSound(skillHeard: boolean): void {
  if (!ctx || skillHeard === ducked || !duckSounds || !duckMusic) return;
  ducked = skillHeard;
  for (const g of [duckSounds, duckMusic]) g.gain.setTargetAtTime(skillHeard ? MAP_DUCK.to : 1, ctx.currentTime, skillHeard ? MAP_DUCK.attack : MAP_DUCK.release);
}
let mapSoundOn = false;

/** The map's sounds are heard only in play: not on the title screen, a pause or the end of a run (Game.setState). */
export function setMapSound(on: boolean): void {
  mapSoundOn = on;
  if (on || !ctx) return;
  for (const l of loops.values()) l.gain?.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
}

/**
 * How loud one of the map's loops is, 0 (out of earshot) to 1. Called every frame. The file is fetched the first
 * time its sound is wanted; one that is not there (not made yet) stays silent and is not asked for again. `boost`
 * multiplies the recording's own level (MAP_SOUND).
 */
export function loopVolume(id: string, file: string, volume: number, boost = 1): void {
  if (!ctx || !master || ctx.state !== 'running') return;
  const want = mapSoundOn ? Math.max(0, Math.min(1, volume)) : 0;
  let l = loops.get(id);
  if (!l) {
    if (want <= 0) return;
    const made = (l = { gain: null as GainNode | null, state: 'loading' as 'loading' | 'ready' | 'missing' });
    loops.set(id, made);
    const audio = ctx;
    const out = mapOut(false) ?? master;
    void fetch(file)
      .then((r) => (r.ok && (r.headers.get('content-type') ?? '').startsWith('audio') ? r.arrayBuffer() : Promise.reject(new Error('missing'))))
      .then((data) => audio.decodeAudioData(data))
      .then((buffer) => {
        const src = audio.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        made.gain = audio.createGain();
        made.gain.gain.value = 0;
        src.connect(made.gain).connect(out);
        // (each loop starts at a different place in itself, so two of a kind never beat together)
        src.start(0, Math.random() * buffer.duration);
        made.state = 'ready';
      })
      .catch(() => (made.state = 'missing'));
    return;
  }
  // eased, so it swells and dies away as she walks instead of stepping
  // (`boost` evens the recordings out: some came back much quieter or louder than others)
  l.gain?.gain.setTargetAtTime(want * boost, ctx.currentTime, 0.35);
}

// ---- the waterfall: one loop of filtered noise, its loudness set by how near Meshy stands

let fallGain: GainNode | null = null;

/**
 * How loud the waterfall is, 0 (out of earshot) to 1. Called every frame with the loudness for where Meshy
 * stands; the loop itself is made the first time it is wanted after the player has let sound start.
 */
export function waterfallVolume(volume: number): void {
  // (no sound before the first click or key: browsers do not allow it, and `ctx` is only made then)
  if (!ctx || !master || ctx.state !== 'running') return;
  if (!fallGain) {
    if (volume <= 0) return;
    // two seconds of noise, looped: rushing water is all frequencies at once
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      // a little of each sample carried into the next: less hiss, more roar
      last = last * 0.55 + (Math.random() * 2 - 1) * 0.45;
      data[i] = last;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 1900;
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 140;
    fallGain = ctx.createGain();
    fallGain.gain.value = 0;
    src.connect(low).connect(high).connect(fallGain).connect(master);
    src.start();
  }
  // eased, so it swells and dies away as she walks instead of stepping
  fallGain.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), ctx.currentTime, 0.25);
}

export const sfx = {
  /** Footsteps in grass. Swap this for an audio file later without touching the callers. */
  rustle: (running: boolean) => throttled('rustle', 120, () => rustle(running)),
  shoot: () => throttled('shoot', 45, () => beep(620 + Math.random() * 80, 0.05, 'square', 0.022)),
  hit: () => throttled('hit', 40, () => beep(300 + Math.random() * 60, 0.04, 'triangle', 0.025)),
  kill: () => throttled('kill', 35, () => beep(240, 0.06, 'triangle', 0.04)),
  gem: () => throttled('gem', 30, () => beep(980 + Math.random() * 120, 0.05, 'sine', 0.03)),
  hurt: () => throttled('hurt', 90, () => beep(160, 0.08, 'square', 0.05)),
  dash: () => beep(340, 0.07, 'sine', 0.05),
  shockwave: () => beep(200, 0.16, 'sawtooth', 0.05),
  seeker: () => beep(880, 0.08, 'sine', 0.045),
  ultimate: () => {
    beep(180, 0.4, 'sawtooth', 0.1);
    beep(880, 0.25, 'sine', 0.08, 0.09);
  },
  levelUp: () => {
    beep(523, 0.09, 'sine', 0.06);
    beep(659, 0.09, 'sine', 0.06, 0.08);
    beep(784, 0.14, 'sine', 0.06, 0.16);
  },
  evolve: () => {
    beep(523, 0.12, 'sine', 0.07);
    beep(784, 0.18, 'sine', 0.07, 0.12);
    beep(1046, 0.25, 'sine', 0.06, 0.26);
  },
  boss: () => beep(110, 0.45, 'sawtooth', 0.09),
  bossDown: () => {
    beep(392, 0.12, 'square', 0.05);
    beep(523, 0.12, 'square', 0.05, 0.1);
    beep(784, 0.3, 'square', 0.05, 0.2);
  },
  pick: () => beep(740, 0.08, 'sine', 0.06),
  refresh: () => beep(520, 0.06, 'sine', 0.05),
  banish: () => beep(220, 0.09, 'square', 0.05),
  pause: () => beep(330, 0.09, 'sine', 0.05),
  resume: () => beep(660, 0.07, 'sine', 0.05),
  select: () => beep(520, 0.07, 'sine', 0.05),
  gameOver: () => beep(140, 0.45, 'sawtooth', 0.08),
};

// ---- the title theme: a slow pad in F with a few soft bell notes over it, made as it plays

/** Chords of four bars, four seconds each: Fmaj7, Dm9, B♭maj7, C(add9). Frequencies in Hz. */
const CHORDS = [
  [87.31, 174.61, 220.0, 261.63, 329.63],
  [73.42, 146.83, 174.61, 220.0, 329.63],
  [116.54, 146.83, 174.61, 220.0, 293.66],
  [65.41, 130.81, 196.0, 261.63, 293.66],
];
/** The bell line over each chord: (beat in the bar, note in Hz); a quiet, unhurried figure. */
const BELLS = [
  [[0, 698.46], [1.5, 659.25], [3, 523.25]],
  [[0.5, 587.33], [2, 698.46]],
  [[0, 587.33], [1.5, 523.25], [2.5, 466.16], [3.25, 440.0]],
  [[1, 392.0], [2.5, 523.25]],
];
const BAR = 4;

let titleWanted = false;
let music: { fade: GainNode; timer: number; next: number; bar: number } | null = null;

/** The title theme plays while this is on (the title screen), music is on in Settings, and sound is allowed. */
export function setTitleMusic(on: boolean): void {
  titleWanted = on;
  titleMusicCheck();
}

function titleMusicCheck(): void {
  const play = titleWanted && settings.music && !!ctx && ctx.state === 'running';
  if (play && !music) startMusic();
  else if (!play && music) stopMusic();
}

function startMusic(): void {
  if (!ctx || !musicBus) return;
  const fade = ctx.createGain();
  fade.gain.setValueAtTime(0, ctx.currentTime);
  fade.gain.linearRampToValueAtTime(1, ctx.currentTime + 2.5);
  // a dark, soft top: the pad is felt more than heard
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 1400;
  fade.connect(tone).connect(musicBus);
  music = { fade, timer: 0, next: ctx.currentTime + 0.1, bar: 0 };
  const plan = () => {
    if (!ctx || !music) return;
    // bars are written a little ahead of time, so a busy frame never leaves a gap
    while (music.next < ctx.currentTime + 1.5) {
      writeBar(music.fade, music.next, music.bar % CHORDS.length);
      music.next += BAR;
      music.bar++;
    }
  };
  plan();
  music.timer = window.setInterval(plan, 400);
}

function stopMusic(): void {
  if (!ctx || !music) return;
  const m = music;
  music = null;
  window.clearInterval(m.timer);
  const t = ctx.currentTime;
  m.fade.gain.cancelScheduledValues(t);
  m.fade.gain.setValueAtTime(m.fade.gain.value, t);
  m.fade.gain.linearRampToValueAtTime(0, t + 1.2);
  window.setTimeout(() => m.fade.disconnect(), 6000);
}

// ---- the map's music: a slow piece in D minor for the forest (a pad, a plucked harp figure, a few flute notes),
// made as it plays like the title theme. If a recorded track is there (public/audio/map/music.mp3, made by
// tools/audio/elevenlabs_map_music.py), that is played instead, looped.

/** Eight bars of five seconds: Dm7, B♭maj7, Gm9, Am7, Dm7, Fmaj7, C(add9), A(sus4). Frequencies in Hz. */
const MAP_CHORDS = [
  [73.42, 146.83, 174.61, 220.0, 261.63],
  [58.27, 116.54, 174.61, 220.0, 293.66],
  [98.0, 146.83, 196.0, 233.08, 293.66],
  [110.0, 164.81, 196.0, 261.63, 329.63],
  [73.42, 146.83, 174.61, 220.0, 261.63],
  [87.31, 174.61, 220.0, 261.63, 329.63],
  [65.41, 130.81, 196.0, 261.63, 293.66],
  [110.0, 164.81, 220.0, 293.66, 329.63],
];
/** The harp: which notes of the bar's chord are plucked (an octave up), eight to a bar. */
const MAP_HARP = [1, 2, 3, 4, 3, 2, 4, 3];
/** The flute over each bar: (second in the bar, note in Hz, how long). Some bars are left to the harp. */
const MAP_FLUTE: [number, number, number][][] = [
  [[0.6, 587.33, 1.8], [2.6, 698.46, 1.9]],
  [[0.3, 659.25, 1.2], [1.7, 587.33, 2.6]],
  [],
  [[1.2, 523.25, 1.3], [2.7, 659.25, 2.0]],
  [[0.6, 698.46, 1.4], [2.2, 880.0, 2.2]],
  [[0.4, 783.99, 1.2], [1.8, 698.46, 1.2], [3.2, 659.25, 1.6]],
  [],
  [[1.0, 554.37, 1.4], [2.6, 659.25, 2.2]],
];
const MAP_BAR = 5;
/** How loud the map's music is against the title theme's (it plays under the map's sounds and the fighting). */
// (lowered 2026-12-17: it was 0.8 and 0.42)
const MAP_MUSIC_LEVEL = { made: 0.4, track: 0.21 };

let mapWanted = false;
let mapMusic: { fade: GainNode; timer: number; next: number; bar: number; src: AudioBufferSourceNode | null } | null = null;
/** The recorded track, once looked for: there (decoded), or not (the made music plays). */
let mapTrack: AudioBuffer | 'none' | 'looking' | null = null;

/** The map's music plays while this is on (in the forest), music is on in Settings, and sound is allowed. */
export function setMapMusic(on: boolean): void {
  mapWanted = on;
  mapMusicCheck();
}

function mapMusicCheck(): void {
  const play = mapWanted && settings.music && !!ctx && ctx.state === 'running';
  if (play && !mapMusic) startMapMusic();
  else if (!play && mapMusic) stopMapMusic();
}

function startMapMusic(): void {
  if (!ctx || !musicBus) return;
  // a recorded track, if there is one: looked for once
  if (mapTrack === null) {
    mapTrack = 'looking';
    const audio = ctx;
    void fetch('./audio/map/music.mp3')
      .then((r) => (r.ok && (r.headers.get('content-type') ?? '').startsWith('audio') ? r.arrayBuffer() : Promise.reject(new Error('none'))))
      .then((data) => audio.decodeAudioData(data))
      .then((buffer) => (mapTrack = buffer))
      .catch(() => (mapTrack = 'none'))
      .then(() => mapMusicCheck());
    return;
  }
  if (mapTrack === 'looking') return;
  const fade = ctx.createGain();
  fade.gain.setValueAtTime(0, ctx.currentTime);
  if (mapTrack !== 'none') {
    fade.gain.linearRampToValueAtTime(MAP_MUSIC_LEVEL.track, ctx.currentTime + 3);
    fade.connect(mapOut(true) ?? musicBus);
    const src = ctx.createBufferSource();
    src.buffer = mapTrack;
    src.loop = true;
    src.connect(fade);
    src.start();
    mapMusic = { fade, timer: 0, next: 0, bar: 0, src };
    return;
  }
  fade.gain.linearRampToValueAtTime(MAP_MUSIC_LEVEL.made, ctx.currentTime + 3);
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 2200;
  fade.connect(tone).connect(mapOut(true) ?? musicBus);
  mapMusic = { fade, timer: 0, next: ctx.currentTime + 0.1, bar: 0, src: null };
  const plan = () => {
    if (!ctx || !mapMusic) return;
    while (mapMusic.next < ctx.currentTime + 1.5) {
      writeMapBar(mapMusic.fade, mapMusic.next, mapMusic.bar % MAP_CHORDS.length);
      mapMusic.next += MAP_BAR;
      mapMusic.bar++;
    }
  };
  plan();
  mapMusic.timer = window.setInterval(plan, 400);
}

function stopMapMusic(): void {
  if (!ctx || !mapMusic) return;
  const m = mapMusic;
  mapMusic = null;
  window.clearInterval(m.timer);
  const t = ctx.currentTime;
  m.fade.gain.cancelScheduledValues(t);
  m.fade.gain.setValueAtTime(m.fade.gain.value, t);
  m.fade.gain.linearRampToValueAtTime(0, t + 1.5);
  window.setTimeout(() => {
    m.src?.stop();
    m.fade.disconnect();
  }, 7000);
}

function writeMapBar(out: GainNode, t0: number, i: number): void {
  const a = ctx!;
  const chord = MAP_CHORDS[i];
  // the pad: each note two voices a little apart, swelling in and out across the bar
  for (const f of chord) {
    for (const detune of [-7, 6]) {
      const osc = a.createOscillator();
      const g = a.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      osc.detune.value = detune;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.011, t0 + 2);
      g.gain.setValueAtTime(0.011, t0 + MAP_BAR - 0.5);
      g.gain.linearRampToValueAtTime(0, t0 + MAP_BAR + 2);
      osc.connect(g).connect(out);
      osc.start(t0);
      osc.stop(t0 + MAP_BAR + 2.2);
    }
  }
  // the harp: plucked notes of the chord, an octave up, each ringing on past the next
  MAP_HARP.forEach((n, k) => {
    const t = t0 + (k * MAP_BAR) / MAP_HARP.length;
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = 'triangle';
    osc.frequency.value = chord[n] * 2;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(k === 0 ? 0.03 : 0.02, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0004, t + 1.9);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 2);
  });
  // the flute: a soft sine with a slow waver that comes in after the note has begun
  for (const [at, f, len] of MAP_FLUTE[i]) {
    const t = t0 + at;
    const osc = a.createOscillator();
    const g = a.createGain();
    const waver = a.createOscillator();
    const depth = a.createGain();
    osc.type = 'sine';
    osc.frequency.value = f;
    waver.frequency.value = 5;
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.9, len * 0.6));
    waver.connect(depth).connect(osc.frequency);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.02, t + 0.18);
    g.gain.setValueAtTime(0.02, t + len * 0.6);
    g.gain.linearRampToValueAtTime(0, t + len);
    osc.connect(g).connect(out);
    osc.start(t);
    waver.start(t);
    osc.stop(t + len + 0.05);
    waver.stop(t + len + 0.05);
  }
}

function writeBar(out: GainNode, t0: number, i: number): void {
  const a = ctx!;
  for (const f of CHORDS[i]) {
    // two slightly detuned voices per note: a slow shimmer instead of a flat organ tone
    for (const detune of [-6, 5]) {
      const osc = a.createOscillator();
      const g = a.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      osc.detune.value = detune;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.016, t0 + 1.6);
      g.gain.setValueAtTime(0.016, t0 + BAR - 0.4);
      g.gain.linearRampToValueAtTime(0, t0 + BAR + 1.8);
      osc.connect(g).connect(out);
      osc.start(t0);
      osc.stop(t0 + BAR + 2);
    }
  }
  for (const [beat, f] of BELLS[i]) {
    const t = t0 + beat;
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = 'sine';
    osc.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.028, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 2.2);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 2.3);
  }
}
