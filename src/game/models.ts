import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOSS_MODEL, FOOTWORK, STEP_SOUND, PICKUP, CAST, DASH, GROUNDING, HANDS, HEROINE, MESHY, type CreatureId, type HeroineKey, type ModelId } from './data';
import { savedHeroine } from './settings';
import { SpringBones } from './springBones';
import { loadStrands, StrandHair, type StrandData } from './strandHair';

/**
 * The ONE module every character in the game is created through.
 *
 * Each id maps to an optional GLB in public/assets/. If the file is there it
 * is loaded, normalised (centred on X/Z, feet on y = 0, scaled to the target
 * height) and cloned per instance. If it is missing or fails to load, a simple
 * procedural placeholder is built instead and a warning is logged — the game
 * is fully playable with no GLB files at all.
 *
 * Meshy herself is `meshy.glb`. A later skin is a file swap here: no gameplay
 * code names a model file. Tuning a model never needs gameplay code either:
 * change its manifest entry.
 */

// ------------------------------------------------------------------ manifest

export interface ModelSpec {
  /** Served from public/assets/ — works in dev and in the production build. */
  url: string;
  /** Height in world units after normalising. Meshy is about 1.8 tall. */
  targetHeight: number;
  /** Extra lift after the feet are put on y = 0 (negative sinks it). */
  groundOffset: number;
  /** Turn the model so it faces +Z (its walking direction). Degrees. */
  rotationY: number;
  /**
   * Which clips it stands, walks, rushes and strikes with, by name (and, for a stretch of a longer clip, from and to
   * which second), when their names alone do not say: otherwise they are found by their names (idle, walk, attack…).
   * `impact`: the second into its blow at which the blow lands. `pace`: how fast its stand, walk and rush play.
   * `breathe`, `breathePeriod`: standing, its body swells that much, once every so many seconds.
   */
  clips?: { idle?: ClipCut; move?: ClipCut; rush?: ClipCut; attack?: string; impact?: number; pace?: number; breathe?: number; breathePeriod?: number };
}

/** A clip by name, or a stretch of it (seconds from and to). */
export interface ClipCut {
  clip: string;
  from?: number;
  to?: number;
}

/** Anisotropic filtering on the heroine's textures (the GPU clamps it to what it supports). */
const HEROINE_ANISOTROPY = 8;
const isHeroine = (k: string | null): k is HeroineKey => !!k && k in HEROINE.files;

/** One of the heroines offered in the game (HEROINE.choices). */
const offered = (k: string | null): k is HeroineKey => isHeroine(k) && HEROINE.choices.some((c) => c.key === k);

/**
 * Which heroine plays at the start: the address's `?model=` if it names one on offer, else the one picked in this
 * browser (Settings or the pause screen), else HEROINE.default. (Only those on offer since v1.0, 2026-12-20: the
 * others' files went to backups/unused-assets-v1.0-2026-12-20/, so an old pick or address plays Meshyra.)
 */
function startingHeroine(): HeroineKey {
  // (an old name, as `?model=inkwash` or a pick remembered from before 2026-12-20, is the heroine it became)
  const known = (k: string | null): string | null => (k && HEROINE.aliases[k]) || k;
  const asked = typeof location === 'undefined' ? null : known(new URLSearchParams(location.search).get('model'));
  if (offered(asked)) return asked;
  const saved = known(savedHeroine());
  return offered(saved) ? saved : HEROINE.default;
}

let heroineNow: HeroineKey = startingHeroine();

export const MODEL_MANIFEST: Record<ModelId, ModelSpec> = {
  meshy: { url: HEROINE.files[heroineNow], targetHeight: MESHY.targetHeight, groundOffset: 0, rotationY: 0 },
  // (the delivered slime is a wide, low dome: 0.75 m high makes it about 1.45 m across)
  slime: { url: './assets/slime.glb', targetHeight: 0.75, groundOffset: 0, rotationY: 0 },
  // (the leafwing beetle: 0.9 m from its feet to the tips of its raised wings, about 1.6 m long)
  beetle: { url: './assets/beetle.glb', targetHeight: 0.9, groundOffset: 0, rotationY: 0 },
  // (the crystal wasp: 1.2 m to the tips of its raised wings; how high each flies is its own, ENEMIES.wasp.hover)
  wasp: { url: './assets/wasp.glb', targetHeight: 1.2, groundOffset: 0, rotationY: 0 },
  // (Thornmaw: the thorn beast, BOSS_MODEL; its clips are named, as their own names would pick the wrong ones)
  boss: {
    url: './assets/boss.glb',
    targetHeight: BOSS_MODEL.height,
    groundOffset: 0,
    rotationY: 0,
    clips: { idle: BOSS_MODEL.stand, move: BOSS_MODEL.prowl, attack: BOSS_MODEL.slam.clip, impact: BOSS_MODEL.slam.impact, pace: BOSS_MODEL.prowlPace, breathe: BOSS_MODEL.breathe, breathePeriod: BOSS_MODEL.breathePeriod },
  },
  // (the blast jelly floats: its tentacle tips half a metre off the ground)
  jelly: { url: './assets/jelly.glb', targetHeight: 1.2, groundOffset: 0.5, rotationY: 0 },
  // (the storm lizard: 1.5 m to the tips of its antlers, about 2.6 m from snout to tail)
  spitter: { url: './assets/spitter.glb', targetHeight: 1.5, groundOffset: 0, rotationY: 0 },
  // (the crystal boar: 1.4 m to the top of its crystals, about 2.4 m from snout to tail)
  charger: { url: './assets/charger.glb', targetHeight: 1.4, groundOffset: 0, rotationY: 0 },
  golem: { url: './assets/golem.glb', targetHeight: 3.2, groundOffset: 0, rotationY: 0 },
  rockgolem: { url: './assets/rockgolem.glb', targetHeight: 3.0, groundOffset: 0, rotationY: 0 },
  rockthrower: { url: './assets/rockthrower.glb', targetHeight: 2.6, groundOffset: 0, rotationY: 0 },
  // (the mossback guardian, in the Vine Creeper's place: 0.6 m to the top of its shell, about 0.85 m from claws to tail)
  vine: { url: './assets/vine.glb', targetHeight: 0.6, groundOffset: 0, rotationY: 0 },
  // (the Spark Wisp is the sunwing sprite: 1 m from tail feathers to wingtips, about as wide; it flies, and floats a
  // further 0.3 m up so its head is about at Meshy's chest)
  spark: { url: './assets/spark.glb', targetHeight: 1.0, groundOffset: 0.3, rotationY: 0 },
  // (the practice target: the courtyard's training dummy, the same model and size as the one by the rune stones)
  target: { url: './assets/yard/dummy.glb', targetHeight: 2.0, groundOffset: 0, rotationY: 0 },
};

const MODEL_IDS = Object.keys(MODEL_MANIFEST) as ModelId[];

// ------------------------------------------------------------------ GLB loading

/** A clip cut in two, so the arms can cast while the legs keep running. */
interface SplitClip {
  upper: THREE.AnimationClip;
  /** Wrists and fingers, blended on their own so the hands never lag a clip behind the body. */
  hands: THREE.AnimationClip;
  lower: THREE.AnimationClip;
  duration: number;
}

/** One cast clip, with the moment a hand is thrust furthest forward — when the spell leaves. */
interface CastClip {
  clip: SplitClip;
  peak: number;
  /** 'Both' = a two-handed cast: the spell leaves from between the hands. */
  hand: 'Left' | 'Right' | 'Both';
}

/** Meshy's states, found by the clip names in data.ts. */
interface MageClips {
  idle: SplitClip;
  /** All her idles (`idle` among them): one is chosen at random each time she stops. */
  idles: SplitClip[];
  walk: SplitClip;
  run: SplitClip;
  /** True when no walk clip exists and the run clip stands in for it. */
  walkBorrowed: boolean;
  /** Basic-bolt casts, used in turn. */
  casts: CastClip[];
  /** The big cast for Fireball, rune activations and the Ultimate. */
  area: CastClip | null;
  /** Every cast gesture named in MESHY.gestures that this model has, by clip name. */
  gestures: Map<string, CastClip>;
  /** The dash roll, whole body, and the part of the clip that is played. */
  dash: { clip: THREE.AnimationClip; from: number; to: number } | null;
  /** The stroll and the sidesteps she has (FOOTWORK). */
  extra: Partial<Record<Gait, SplitClip>>;
  turns: Partial<Record<TurnKey, TurnClip>>;
  jump: THREE.AnimationClip | null;
  /** Bending down to pick something up (PICKUP), once, whole body. */
  pickup: THREE.AnimationClip | null;
  /** Her hair's clips (MESHY.hair), those the model has. */
  hair: Partial<Record<HairClip, THREE.AnimationClip>>;
}

type HairClip = keyof typeof MESHY.hair.clips;

interface LoadedGlb {
  /** Normalised scene, cloned for every instance. */
  template: THREE.Object3D;
  idleClip: THREE.AnimationClip | null;
  moveClip: THREE.AnimationClip | null;
  /** A blow, played once when the creature strikes (the golem has one). */
  attackClip: THREE.AnimationClip | null;
  /** Every clip it has, for moves played by name (the storm lizard's tail sweep). */
  clips: THREE.AnimationClip[];
  /** How it runs when it rushes (the rock golem), looped for as long as the rush lasts. */
  rushClip: THREE.AnimationClip | null;
  mage: MageClips | null;
  /** Hair that moves strand by strand (HEROINE.strands), if this heroine has it. */
  strands?: StrandData | null;
  /** From its manifest entry's `clips`: when its blow lands, how fast it moves, how it breathes standing. */
  impact?: number;
  pace?: number;
  breathe?: [number, number];
}

export interface ModelReport {
  loaded: ModelId[];
  missing: ModelId[];
  failed: ModelId[];
}

const glbCache = new Map<ModelId, LoadedGlb>();

const fileName = (url: string) => url.slice(url.lastIndexOf('/') + 1);

/**
 * Which .glb files exist in public/assets/ (served by the Vite plugin in
 * vite.config.ts). Null when the list is unavailable, e.g. on a plain static
 * host — then every model is simply attempted.
 */
async function availableFiles(): Promise<Set<string> | null> {
  try {
    const res = await fetch('./asset-list.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const list: unknown = await res.json();
    return Array.isArray(list) ? new Set(list.map(String)) : null;
  } catch {
    return null;
  }
}

let sharedLoader: GLTFLoader | null = null;
/** One loader for every GLB. Meshy's compressed exports use Draco geometry; the decoder lives in public/draco/. */
function gltfLoader(): GLTFLoader {
  return (sharedLoader ??= new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('./draco/')));
}

/** Every heroine loaded so far, so switching back to one is instant. */
const heroineGlbs = new Map<HeroineKey, LoadedGlb>();

/** The heroine playing now (HEROINE.files). */
export function activeHeroine(): HeroineKey {
  return heroineNow;
}

/** Load one heroine's GLB (once) and keep it. Null if it is missing or broken. */
async function loadHeroine(key: HeroineKey): Promise<LoadedGlb | null> {
  const have = heroineGlbs.get(key);
  if (have) return have;
  try {
    const url = HEROINE.files[key];
    const glb = normalise(await gltfLoader().loadAsync(url), { ...MODEL_MANIFEST.meshy, url }, 'meshy');
    const strands = HEROINE.strands[key];
    glb.strands = strands ? await loadStrands(strands) : null;
    heroineGlbs.set(key, glb);
    return glb;
  } catch (err) {
    console.warn(`[models] ${HEROINE.files[key]} failed to load — staying with ${heroineNow}.`, err);
    return null;
  }
}

/**
 * Make `key` the heroine: every Meshy created from now on (the player, the title screen's) is built from her file.
 * Loads it first if it has not been. False if it could not be loaded; nothing changes then.
 */
export async function useHeroine(key: HeroineKey): Promise<boolean> {
  const glb = await loadHeroine(key);
  if (!glb) return false;
  heroineNow = key;
  MODEL_MANIFEST.meshy.url = HEROINE.files[key];
  glbCache.set('meshy', glb);
  return true;
}

/** Load the other heroines on offer in the background, so the first switch to one does not wait on the network. */
export function preloadHeroines(): void {
  for (const c of HEROINE.choices) if (c.key !== heroineNow) void loadHeroine(c.key);
}

/** Load every GLB that is present. Never throws: anything missing or broken falls back to procedural. */
export async function loadModels(): Promise<ModelReport> {
  const report: ModelReport = { loaded: [], missing: [], failed: [] };
  const available = await availableFiles();
  const loader = gltfLoader();
  await Promise.all(
    MODEL_IDS.map(async (id) => {
      const spec = MODEL_MANIFEST[id];
      // (the list is of public/assets/ itself: a model in a folder of its own, as the practice target's yard dummy, is
      // simply loaded)
      const listed = /^\/assets\/[^/]+$/.test(spec.url);
      if (available && listed && !available.has(fileName(spec.url))) {
        report.missing.push(id);
        return;
      }
      try {
        const gltf = await loader.loadAsync(spec.url);
        const glb = normalise(gltf, spec, id);
        const strands = id === 'meshy' ? HEROINE.strands[heroineNow] : undefined;
        if (strands) glb.strands = await loadStrands(strands);
        glbCache.set(id, glb);
        if (id === 'meshy') heroineGlbs.set(heroineNow, glbCache.get(id)!);
        report.loaded.push(id);
      } catch (err) {
        report.failed.push(id);
        console.warn(`[models] ${spec.url} failed to load — using the procedural ${id} placeholder instead.`, err);
      }
    }),
  );
  if (report.missing.length) {
    console.warn(
      `[models] No GLB in public/assets/ for: ${report.missing.map((id) => fileName(MODEL_MANIFEST[id].url)).join(', ')} — using procedural placeholders.`,
    );
  }
  if (report.loaded.length) console.info(`[models] Loaded GLBs: ${report.loaded.join(', ')}`);
  return report;
}

export function hasGlb(id: ModelId): boolean {
  return glbCache.has(id);
}

/** Centre on X/Z, feet on y = 0, scale to the target height, shadows on. */
function normalise(gltf: GLTF, spec: ModelSpec, id: ModelId): LoadedGlb {
  const inner = gltf.scene;
  inner.rotation.y += THREE.MathUtils.degToRad(spec.rotationY);
  const holder = new THREE.Group();
  holder.add(inner);

  // Measure the body as it actually stands, not its rest pose: a rigged model is sized and put on the
  // ground in its idle pose (rest poses can sit far off the ground or be turned on their side).
  const clipsAll = gltf.animations ?? [];
  const standing = id === 'meshy' ? MESHY.clips.idle.map((n) => clipsAll.find((c) => c.name === n)).find((c) => !!c) : spec.clips?.idle ? clipsAll.find((c) => c.name === spec.clips!.idle!.clip) : undefined;
  const poser = standing ? new THREE.AnimationMixer(holder) : null;
  if (poser && standing) {
    poser.clipAction(standing).play();
    poser.setTime(id === 'meshy' ? 0 : spec.clips?.idle?.from ?? 0);
  }
  let box = bodyBox(holder);
  const height = box.max.y - box.min.y;
  if (height > 1e-6) inner.scale.multiplyScalar(spec.targetHeight / height);

  box = bodyBox(holder);
  const centre = box.getCenter(new THREE.Vector3());
  inner.position.x -= centre.x;
  inner.position.z -= centre.z;
  inner.position.y += -box.min.y + spec.groundOffset;
  if (poser) {
    poser.stopAllAction();
    poser.uncacheRoot(holder);
  }
  holder.updateMatrixWorld(true);

  holder.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      // The golems are stone (the jelly's crown is gold, the storm lizard's plates blue): the scene has no
      // environment map, so anything their textures call metal reads black.
      if (id === 'golem' || id === 'rockgolem' || id === 'rockthrower' || id === 'jelly' || id === 'spitter' || id === 'vine' || id === 'spark' || id === 'boss') {
        for (const mat of [(o as THREE.Mesh).material].flat() as THREE.MeshStandardMaterial[]) {
          if (!mat.isMeshStandardMaterial) continue;
          mat.metalness = 0;
          mat.metalnessMap = null;
        }
      }
      // The heroine is seen close and mostly at a slant (the camera sits behind and above her): without
      // anisotropic filtering her clothes' print and her face blur at those angles.
      if (id === 'meshy') {
        for (const mat of [(o as THREE.Mesh).material].flat() as THREE.MeshStandardMaterial[]) {
          for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.emissiveMap]) {
            if (!t) continue;
            t.anisotropy = HEROINE_ANISOTROPY;
            t.needsUpdate = true;
          }
        }
      }
      // Skinned meshes animate outside their bind-pose bounds; avoid popping.
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false;
      mendFrames((o as THREE.Mesh).geometry);
    }
  });

  const clips = gltf.animations ?? [];
  // Blender numbers frames from 1, so an exported clip's first key sits a frame after time 0 and a looping clip
  // would hold its first pose for that frame on every pass: a small hitch each stride. Start every clip at 0.
  // Tracks of one clip usually share a single array of key times, so each array is moved once.
  const moved = new Set<ArrayLike<number>>();
  for (const clip of clips) {
    const lead = Math.min(...clip.tracks.map((t) => t.times[0] ?? 0));
    if (!(lead > 0) || !isFinite(lead)) continue;
    for (const t of clip.tracks) {
      if (moved.has(t.times)) continue;
      moved.add(t.times);
      for (let i = 0; i < t.times.length; i++) t.times[i] -= lead;
    }
    clip.duration -= lead;
  }
  // Her hair has bones of its own, moved only by the Hair_ clips: every other clip leaves them alone (the file keys
  // every bone in every clip, so each side's tracks are taken out of the other's clips).
  if (id === 'meshy') {
    const hairNames = new Set(Object.values(MESHY.hair.clips));
    for (const c of clips) {
      const own = hairNames.has(c.name);
      c.tracks = c.tracks.filter((t) => HAIR_TRACK.test(t.name) === own);
    }
  }
  const mage = id === 'meshy' ? mageClips(holder, clips) : null;
  // Named in its manifest entry: those clips (or stretches of them), and no guessing by name.
  const C = spec.clips;
  if (C) {
    const cut = (c?: ClipCut): THREE.AnimationClip | null => {
      const src = c ? clips.find((k) => k.name === c.clip) : undefined;
      if (!c || !src) return null;
      if (c.from === undefined && c.to === undefined) return src;
      return THREE.AnimationUtils.subclip(src, `${c.clip}@${c.from ?? 0}`, Math.round((c.from ?? 0) * 1000), Math.round((c.to ?? src.duration) * 1000), 1000);
    };
    return {
      template: holder,
      idleClip: cut(C.idle),
      moveClip: cut(C.move),
      attackClip: (C.attack && clips.find((k) => k.name === C.attack)) || null,
      rushClip: cut(C.rush),
      clips,
      mage: null,
      impact: C.impact,
      pace: C.pace,
      breathe: C.breathe ? [C.breathe, C.breathePeriod ?? 3] : undefined,
    };
  }
  const idleClip = clips.find((c) => /idle|breath|stand/i.test(c.name)) ?? null;
  const moveClip = clips.find((c) => /walk|run|move|fly|hop/i.test(c.name)) ?? null;
  return {
    template: holder,
    idleClip: idleClip ?? (moveClip ? null : clips[0] ?? null),
    moveClip,
    attackClip: clips.find((c) => /attack|slam|strike|throw/i.test(c.name)) ?? null,
    rushClip: clips.find((c) => /dash|rush|charge/i.test(c.name)) ?? null,
    clips,
    mage,
  };
}

/**
 * Delivered models now and then carry a normal or a tangent of no length (the thorn beast has two such tangents). Lit,
 * a point there comes out as NaN, and the frame's after-effects spread that into a black slab over half the screen.
 * Each is made again: a normal straight up, a tangent at right angles to its normal.
 */
function mendFrames(geo: THREE.BufferGeometry): void {
  const normal = geo.getAttribute('normal');
  const tangent = geo.getAttribute('tangent');
  const n = new THREE.Vector3();
  const t = new THREE.Vector3();
  let mended = 0;
  if (normal) {
    for (let i = 0; i < normal.count; i++) {
      n.fromBufferAttribute(normal, i);
      if (n.lengthSq() > 1e-12 && Number.isFinite(n.x + n.y + n.z)) continue;
      normal.setXYZ(i, 0, 1, 0);
      mended++;
    }
    if (mended) normal.needsUpdate = true;
  }
  if (normal && tangent) {
    let fixed = 0;
    for (let i = 0; i < tangent.count; i++) {
      t.set(tangent.getX(i), tangent.getY(i), tangent.getZ(i));
      if (t.lengthSq() > 1e-12 && Number.isFinite(t.x + t.y + t.z)) continue;
      // any direction at right angles to the normal
      n.fromBufferAttribute(normal, i);
      t.set(1, 0, 0).cross(n);
      if (t.lengthSq() < 1e-6) t.set(0, 0, 1).cross(n);
      t.normalize();
      tangent.setXYZW(i, t.x, t.y, t.z, 1);
      fixed++;
    }
    if (fixed) tangent.needsUpdate = true;
    mended += fixed;
  }
  if (mended) console.info(`[models] mended ${mended} normals or tangents of no length.`);
}

/** Bounds of a model as currently posed: skinned meshes are measured with their bones applied. */
function bodyBox(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  let skinned = false;
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    mesh.computeBoundingBox();
    if (!mesh.boundingBox) return;
    box.union(part.copy(mesh.boundingBox).applyMatrix4(mesh.matrixWorld));
    skinned = true;
  });
  return skinned ? box : box.setFromObject(root, true);
}

/** Bones above the hips: these follow the cast clip while the rest keeps walking or running. */
const UPPER_BODY = /Spine|Neck|Head|Shoulder|Arm|Hand|headfront/i;
/** Her hair's bones (hair_backL_1, hair_sideR_3, …): keyed only by her Hair_ clips (MESHY.hair). */
const HAIR_TRACK = /^hair_/;

/** Wrist and finger bones: `…LeftHand`, `…LeftHandIndex1` and so on. */
const HAND_BONE = /(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)?\d?\./;
const PALM_BONE = /(Left|Right)Hand\./;
const FINGER_NAMES = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;
/** False when a finger bone is missing: the clips then drive the wrists only and the hand keeps its modelled shape. */
let fingersOk = true;
let handsReported = false;

/**
 * Finger bones are found by the END of their names (`LeftHandIndex1`), whatever prefix the file gives them.
 * Logs what was found, once. A missing bone is one error, once, and the game goes on with wrist motion only.
 */
function checkHands(template: THREE.Object3D): void {
  if (handsReported) return;
  handsReported = true;
  const names: string[] = [];
  template.traverse((o) => {
    if ((o as THREE.Bone).isBone) names.push(o.name);
  });
  const found: string[] = [];
  const missing: string[] = [];
  for (const side of ['Left', 'Right']) {
    // A finger the rig does not have at all (some rigs have no little finger) is not a fault: its part of the
    // hand follows the palm. A finger with only some of its joints is.
    const fingers = FINGER_NAMES.filter((f) => names.some((n) => n.includes(`${side}Hand${f}`)));
    const want = [`${side}Hand`, ...fingers.flatMap((f) => [1, 2, 3].map((n) => `${side}Hand${f}${n}`))];
    for (const w of want) {
      const hit = names.find((n) => n.endsWith(w));
      if (hit) found.push(hit);
      else missing.push(w);
    }
  }
  if (missing.length) {
    fingersOk = false;
    console.error(`[models] finger animation is off: hand bones not found (${missing.join(', ')}). The wrists still move; the hands keep their modelled shape.`);
  } else console.info(`[models] hand bones (${found.length}): ${found.join(', ')}`);
}

function split(clip: THREE.AnimationClip): SplitClip {
  const hand = (name: string) => (fingersOk ? HAND_BONE : PALM_BONE).test(name);
  const upper = clip.tracks.filter((t) => UPPER_BODY.test(t.name) && !HAND_BONE.test(t.name));
  const hands = clip.tracks.filter((t) => hand(t.name));
  const lower = clip.tracks.filter((t) => !UPPER_BODY.test(t.name));
  return {
    upper: new THREE.AnimationClip(`${clip.name}:upper`, clip.duration, upper),
    hands: new THREE.AnimationClip(`${clip.name}:hands`, clip.duration, hands),
    lower: new THREE.AnimationClip(`${clip.name}:lower`, clip.duration, lower),
    duration: clip.duration,
  };
}

/**
 * Map Meshy's clips by the names in MESHY.clips (first name present wins; the file is never renamed).
 * Returns null when idle or run is missing — the model then falls back to the generic idle / move pair.
 */
function mageClips(template: THREE.Object3D, clips: THREE.AnimationClip[]): MageClips | null {
  const find = (names: string[]) => names.map((n) => clips.find((c) => c.name === n)).find((c) => !!c) ?? null;
  checkHands(template);
  const idle = find(MESHY.clips.idle);
  const walk = find(MESHY.clips.walk);
  const run = find(MESHY.clips.run);
  if (!idle || !run) {
    console.warn(`[models] meshy.glb has no idle (${MESHY.clips.idle.join(' / ')}) or run (${MESHY.clips.run.join(' / ')}) clip — using its first clips instead.`);
    return null;
  }
  // Locomotion plays in place: the game moves her, so any forward travel baked into the clip is taken out.
  for (const c of [run, walk]) {
    if (!c) continue;
    inPlace(template, c);
    closeLoop(c);
  }
  const castClips = MESHY.clips.cast.map((n) => clips.find((c) => c.name === n)).filter((c): c is THREE.AnimationClip => !!c);
  if (!castClips.length) console.warn(`[models] meshy.glb has no cast clip (${MESHY.clips.cast.join(' / ')}) — spells will fire without a cast animation.`);
  const area = find(MESHY.clips.castArea);
  const dashClip = find(DASH.clips);
  let dash: MageClips['dash'] = null;
  if (dashClip) {
    const w = DASH.windows[dashClip.name];
    const from = w ? Math.min(w[0], dashClip.duration) : 0;
    const to = w ? Math.min(w[1], dashClip.duration) : dashClip.duration;
    // The game steers and carries her: the roll is turned to head straight forward, then played on the spot.
    faceTravel(template, dashClip, from, to);
    inPlace(template, dashClip);
    dash = { clip: dashClip, from, to };
  }
  // Each cast clip is analysed once, whichever lists name it.
  const analysed = new Map<string, CastClip>();
  const gesture = (c: THREE.AnimationClip): CastClip => {
    let g = analysed.get(c.name);
    if (!g) {
      const twoHanded = /2H|Area/i.test(c.name);
      g = analyseCast(template, c, !twoHanded ? 'one' : MESHY.spreadGestures.includes(c.name) ? 'spread' : 'both');
      analysed.set(c.name, g);
    }
    return g;
  };
  // Footwork: the stroll and the sidesteps loop in place like the other strides; the turns have their turning taken
  // out (the game turns her); the jump stays where it is.
  const extra: MageClips['extra'] = {};
  for (const [gait, names] of [['stroll', MESHY.clips.stroll], ['strafeL', MESHY.clips.strafeLeft], ['strafeR', MESHY.clips.strafeRight],
    ['strafeLWalk', MESHY.clips.strafeLeftWalk], ['strafeRWalk', MESHY.clips.strafeRightWalk]] as [Gait, string[]][]) {
    const c = find(names);
    if (!c) continue;
    inPlace(template, c);
    closeLoop(c);
    extra[gait] = split(c);
  }
  const turns: MageClips['turns'] = {};
  for (const [key, names] of [['L90', MESHY.clips.turnLeft90], ['R90', MESHY.clips.turnRight90], ['L180', MESHY.clips.turnLeft], ['R180', MESHY.clips.turnRight]] as [TurnKey, string[]][]) {
    const c = find(names);
    const t = c ? unturn(template, c) : null;
    if (t) turns[key] = t;
  }
  const jump = find(MESHY.clips.jump);
  if (jump) inPlace(template, jump);
  const pickup = find(MESHY.clips.pickup);
  if (pickup) inPlace(template, pickup);
  const idleSplit = split(idle);
  const gestures = new Map<string, CastClip>();
  for (const name of Object.values(MESHY.gestures).flat()) {
    const c = clips.find((x) => x.name === name);
    if (c) gestures.set(name, gesture(c));
  }
  return {
    idle: idleSplit,
    idles: [idleSplit, ...clips.filter((c) => c !== idle && MESHY.clips.idles.includes(c.name)).map(split)],
    walk: split(walk ?? run),
    run: split(run),
    walkBorrowed: !walk,
    casts: castClips.map(gesture),
    area: area ? gesture(area) : null,
    gestures,
    dash,
    extra,
    turns,
    jump,
    pickup,
    hair: Object.fromEntries(
      Object.entries(MESHY.hair.clips)
        .map(([k, n]) => [k, clips.find((c) => c.name === n)] as const)
        .filter(([, c]) => !!c),
    ) as MageClips['hair'],
  };
}

/**
 * Play a cast clip through once, off screen, and find the moment the spell should leave.
 * One-handed: when a hand reaches furthest forward (+Z is "ahead").
 * Two-handed area cast: when the hands fling furthest apart, after gathering in the first part of the clip.
 */
function analyseCast(template: THREE.Object3D, cast: THREE.AnimationClip, mode: 'one' | 'both' | 'spread' = 'one'): CastClip {
  const twoHanded = mode !== 'one';
  const left = findBone(template, 'Left');
  const right = findBone(template, 'Right');
  const mixer = new THREE.AnimationMixer(template);
  mixer.clipAction(cast).play();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  let best = -Infinity;
  let peak = cast.duration * 0.4;
  let hand: CastClip['hand'] = twoHanded ? 'Both' : 'Right';
  for (let i = 0; i <= 60; i++) {
    const t = (i / 60) * cast.duration * 0.98;
    mixer.setTime(t);
    template.updateMatrixWorld(true);
    left?.getWorldPosition(a);
    right?.getWorldPosition(b);
    if (twoHanded) {
      // 'spread': the hands flung widest apart, after gathering. 'both': the two hands thrust furthest forward together.
      const reach = mode === 'spread' ? a.distanceTo(b) : (a.z + b.z) / 2;
      if ((mode !== 'spread' || t > cast.duration * 0.3) && reach > best) {
        best = reach;
        peak = t;
      }
      continue;
    }
    for (const [side, reach] of [['Left', left ? a.z : -Infinity], ['Right', right ? b.z : -Infinity]] as const) {
      if (reach > best) {
        best = reach;
        peak = t;
        hand = side;
      }
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(template);
  template.updateMatrixWorld(true);
  return { clip: split(cast), peak, hand };
}

/** A track's own sampler (three.js gives every track one; its type declaration leaves it out). */
const interpolantOf = (t: THREE.KeyframeTrack) => (t as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant();

/**
 * Make a stride clip loop cleanly whatever length the file was cut to.
 *
 * A run downloaded with its trim handles moved often holds a stride and a bit (one and a half is common): its
 * last frame is then mid-stride, and looping the whole file snaps her back once a second. This finds the moment
 * later in the clip at which every bone is closest to where it was at the start — one whole stride on — ends the
 * clip there, and spreads what little difference is left over the stride so the last pose is the first exactly.
 * A clip that already ends as it began is left alone; so is one with no such moment (it is not a stride).
 */
function closeLoop(clip: THREE.AnimationClip): void {
  const rots = clip.tracks.filter((t) => t.getValueSize() === 4);
  const d = clip.duration;
  if (!rots.length || d <= 0) return;
  const probes = rots.map((t) => ({ interp: interpolantOf(t), first: new THREE.Quaternion().fromArray(t.values, 0) }));
  const q = new THREE.Quaternion();
  /** Largest angle, in degrees, any bone is off its starting rotation at time t. */
  const off = (t: number) => {
    let worst = 0;
    for (const p of probes) worst = Math.max(worst, q.fromArray(p.interp.evaluate(t) as ArrayLike<number>).angleTo(p.first));
    return THREE.MathUtils.radToDeg(worst);
  };
  const atEnd = off(d);
  if (atEnd < MESHY.loop.fineDeg) return;
  let end = d;
  let best = atEnd;
  const step = 1 / 240;
  for (let t = d * MESHY.loop.searchFrom; t <= d; t += step) {
    const e = off(t);
    if (e < best) {
      best = e;
      end = t;
    }
  }
  if (best > MESHY.loop.giveUpDeg || end >= d - step) {
    console.warn(`[models] ${clip.name} does not end as it starts (${atEnd.toFixed(0)}° off) and no later moment matches its start — it will jump when it loops.`);
    return;
  }
  for (const track of clip.tracks) {
    const size = track.getValueSize();
    const interp = interpolantOf(track);
    const last = Array.from(interp.evaluate(end) as ArrayLike<number>);
    const first = Array.from(track.values.slice(0, size));
    const times: number[] = [];
    const values: number[] = [];
    for (let i = 0; i < track.times.length && track.times[i] < end - 1e-4; i++) {
      times.push(track.times[i]);
      for (let k = 0; k < size; k++) values.push(track.values[i * size + k]);
    }
    times.push(end);
    values.push(...last);
    if (size === 4) {
      // what turns the last pose into the first, applied little by little along the stride
      const fix = new THREE.Quaternion().fromArray(last).invert().multiply(new THREE.Quaternion().fromArray(first));
      const part = new THREE.Quaternion();
      const none = new THREE.Quaternion();
      for (let i = 0; i < times.length; i++) {
        part.copy(none).slerp(fix, times[i] / end);
        q.fromArray(values, i * 4).multiply(part).normalize().toArray(values, i * 4);
      }
    } else {
      for (let i = 0; i < times.length; i++) for (let k = 0; k < size; k++) values[i * size + k] += (first[k] - last[k]) * (times[i] / end);
    }
    track.times = new Float32Array(times);
    track.values = new Float32Array(values);
  }
  console.info(`[models] ${clip.name}: the file ran ${d.toFixed(2)} s and ended ${atEnd.toFixed(0)}° off its first frame; looping one stride of ${end.toFixed(2)} s instead (${best.toFixed(1)}° smoothed out).`);
  clip.duration = end;
}

/**
 * Turn a travelling clip about the vertical so that the way the hips travel between `from` and `to` (clip
 * seconds) is the model's forward (+Z). A roll recorded heading off to one side then heads where she faces.
 */
function faceTravel(template: THREE.Object3D, clip: THREE.AnimationClip, from: number, to: number): void {
  const pos = clip.tracks.find((t) => /Hips\.position$/.test(t.name));
  const rot = clip.tracks.find((t) => /Hips\.quaternion$/.test(t.name));
  if (!pos || !rot) return;
  let hips: THREE.Object3D | null = null;
  template.traverse((o) => {
    if (!hips && /Hips$/.test(o.name)) hips = o;
  });
  const parent = (hips as THREE.Object3D | null)?.parent;
  if (!parent) return;
  template.updateMatrixWorld(true);
  const toWorld = new THREE.Matrix3().setFromMatrix4(parent.matrixWorld);
  const at = (time: number) => {
    let i = 0;
    while (i < pos.times.length - 1 && pos.times[i] < time) i++;
    return new THREE.Vector3().fromArray(pos.values, i * 3);
  };
  const d = at(to).sub(at(from)).applyMatrix3(toWorld);
  d.y = 0;
  if (d.lengthSq() < 1e-10) return;
  const yaw = -Math.atan2(d.x, d.z);
  // A turn about the world's vertical, written in the frame the hips' rotation is keyed in.
  const frame = parent.getWorldQuaternion(new THREE.Quaternion());
  const turn = frame.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)).multiply(frame);
  const q = new THREE.Quaternion();
  const v = rot.values;
  for (let i = 0; i < v.length; i += 4) q.fromArray(v, i).premultiply(turn).toArray(v, i);
}

/**
 * Take the turning out of a turn-on-the-spot clip: the game turns her itself, by as much as she needs, in step with
 * the clip's own turn. Returns the clip's legs and hips with the hips' turn about the vertical removed frame by frame,
 * and how far through the turn each key is (0 to 1).
 */
function unturn(template: THREE.Object3D, clip: THREE.AnimationClip): TurnClip | null {
  const rot = clip.tracks.find((t) => /Hips\.quaternion$/.test(t.name));
  if (!rot) return null;
  let hips: THREE.Object3D | null = null;
  template.traverse((o) => {
    if (!hips && /Hips$/.test(o.name)) hips = o;
  });
  const parent = (hips as THREE.Object3D | null)?.parent;
  if (!parent) return null;
  template.updateMatrixWorld(true);
  const frame = parent.getWorldQuaternion(new THREE.Quaternion());
  const back = frame.clone().invert();
  const v = rot.values;
  const n = rot.times.length;
  const yaw = new Float32Array(n);
  const first = frame.clone().multiply(new THREE.Quaternion().fromArray(v, 0)).invert();
  const q = new THREE.Quaternion();
  const ahead = new THREE.Vector3();
  let last = 0;
  for (let i = 0; i < n; i++) {
    // how far the hips have turned about the vertical since the first key, in the world
    q.copy(frame).multiply(new THREE.Quaternion().fromArray(v, i * 4)).multiply(first);
    ahead.set(0, 0, 1).applyQuaternion(q);
    let a = Math.atan2(ahead.x, ahead.z);
    while (a - last > Math.PI) a -= 2 * Math.PI;
    while (a - last < -Math.PI) a += 2 * Math.PI;
    yaw[i] = last = a;
  }
  const total = yaw[n - 1];
  if (Math.abs(total) < 0.5) return null;
  const turn = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    turn.copy(back).multiply(q.setFromAxisAngle(UP, -yaw[i])).multiply(frame);
    new THREE.Quaternion().fromArray(v, i * 4).premultiply(turn).toArray(v, i * 4);
  }
  inPlace(template, clip);
  const progress = yaw.map((a) => a / total);
  return { clip: split(clip).lower, times: Float32Array.from(rot.times), progress, total };
}

/** Cancel the hips' horizontal travel in a clip (root motion), whatever way the skeleton is turned or scaled. */
function inPlace(template: THREE.Object3D, clip: THREE.AnimationClip): void {
  const track = clip.tracks.find((t) => /Hips\.position$/.test(t.name));
  if (!track) return;
  let hips: THREE.Object3D | null = null;
  template.traverse((o) => {
    if (!hips && /Hips$/.test(o.name)) hips = o;
  });
  const parent = (hips as THREE.Object3D | null)?.parent;
  if (!parent) return;
  template.updateMatrixWorld(true);
  const toWorld = new THREE.Matrix3().setFromMatrix4(parent.matrixWorld);
  const toLocal = toWorld.clone().invert();
  const v = track.values;
  const first = new THREE.Vector3(v[0], v[1], v[2]);
  const d = new THREE.Vector3();
  for (let i = 0; i < v.length; i += 3) {
    d.set(v[i] - first.x, v[i + 1] - first.y, v[i + 2] - first.z).applyMatrix3(toWorld);
    d.x = 0;
    d.z = 0;
    d.applyMatrix3(toLocal);
    v[i] = first.x + d.x;
    v[i + 1] = first.y + d.y;
    v[i + 2] = first.z + d.z;
  }
}

function findBone(root: THREE.Object3D, side: 'Left' | 'Right'): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  const name = new RegExp(`${side}Hand$`);
  root.traverse((o) => {
    if (!found && name.test(o.name)) found = o;
  });
  return found;
}

// ------------------------------------------------------------------ instances

const isStarter = (id: ModelId): id is CreatureId => id === 'meshy';

/** What her legs are doing. The sidesteps and the stroll are there only if the model has their clips (MESHY.clips). */
export type Gait = 'idle' | 'stroll' | 'walk' | 'run' | 'strafeL' | 'strafeR' | 'strafeLWalk' | 'strafeRWalk';
type TurnKey = 'L90' | 'R90' | 'L180' | 'R180';
/** A turn on the spot: the clip with its turning taken out (legs and hips only), and how far through the turn it is at each key. */
interface TurnClip {
  clip: THREE.AnimationClip;
  times: Float32Array;
  progress: Float32Array;
  /** Radians the clip turned her, before that was taken out (+ is to her left). */
  total: number;
}

/**
 * One creature in the world.
 *  root  — gameplay transform (position + facing). Game code moves this.
 *  pivot — scale (evolution / elite size), hit pulse and idle bob live here.
 */
export class CreatureModel {
  readonly root = new THREE.Group();
  /** Leans the body toward the slope it stands on, without touching which way it faces. */
  private readonly lean = new THREE.Group();
  private readonly pivot = new THREE.Group();
  private visual: THREE.Object3D | null = null;
  private tail: THREE.Object3D | null = null;
  private wings: THREE.Object3D[] = [];
  private mixer: THREE.AnimationMixer | null = null;
  private idleAction: THREE.AnimationAction | null = null;
  private moveAction: THREE.AnimationAction | null = null;
  private attackAction: THREE.AnimationAction | null = null;
  private rushAction: THREE.AnimationAction | null = null;
  /** The move now playing once (its blow, or one played by name), and the clips it can play by name. */
  private onceAction: THREE.AnimationAction | null = null;
  private named = new Map<string, THREE.AnimationClip>();
  /** Rushing (set by the game each frame it does), and the looping action now playing. */
  private rushing = false;
  private current: THREE.AnimationAction | null = null;
  /** Seconds of the blow still to play. */
  private strikeLeft = 0;
  private wasMoving: boolean | null = null;
  private baseScale = 1;
  private pulse = 0;
  private readonly phase = Math.random() * 10;
  private stage = 0;
  /** True when built from a GLB rather than the procedural placeholder. */
  readonly fromGlb: boolean;

  // Meshy: split upper / lower body actions, so she can cast on the run.
  private mage: MageClips | null = null;
  private lower: Partial<Record<Gait, THREE.AnimationAction>> = {};
  private upper: Partial<Record<Gait, THREE.AnimationAction>> = {};
  private castActions = new Map<CastClip, THREE.AnimationAction>();
  private castAction: THREE.AnimationAction | null = null;
  // The same again for wrists and fingers, on their own blend time (HANDS.blend).
  private handActs: Partial<Record<Gait, THREE.AnimationAction>> = {};
  private castHandActs = new Map<CastClip, THREE.AnimationAction>();
  private castHandAct: THREE.AnimationAction | null = null;
  /** Seconds after the last cast began at which the casting hand has finished opening. */
  castOpenAt = 0;
  private castTurn = 0;
  private gait: Gait | null = null;
  /** Seconds she has been moving below walking pace without a break. */
  private slowFor = 0;
  /** Her idles as playable actions, and which one is in use. */
  private idleSets: { lower: THREE.AnimationAction; upper: THREE.AnimationAction; hands: THREE.AnimationAction }[] = [];
  private idleNow = 0;
  private runRate = 1;
  /** Seconds of the current cast still to play. */
  private castLeft = 0;
  private dashAction: THREE.AnimationAction | null = null;
  private dashLeft = 0;
  private dashTotal = 0;
  /** How fast each stride clip is played (the sidesteps' are set by her pace). */
  private gaitRates: Partial<Record<Gait, number>> = {};
  /** A turn on the spot in progress: its clip, where she faced when it began, how far she turns, and how far along it is. */
  private turnActs: Partial<Record<TurnKey, THREE.AnimationAction>> = {};
  private turning: { key: TurnKey; from: number; angle: number; t: number; seconds: number } | null = null;
  private jumpAction: THREE.AnimationAction | null = null;
  private pickAction: THREE.AnimationAction | null = null;
  private pickLeft = 0;
  private pickTotal = 0;
  private jumpLeft = 0;
  private jumpTotal = 0;
  private hands: Partial<Record<'Left' | 'Right', THREE.Object3D | null>> = {};
  private hand: THREE.Object3D | null = null;
  /** Her hair's clips (MESHY.hair) as actions, which one plays, and how long a once-only one (stop, jump) has left. */
  private hairActs: Partial<Record<HairClip, THREE.AnimationAction>> = {};
  private hairNow: HairClip | null = null;
  private hairLeft = 0;
  /** Set for a two-handed cast: the spell point is midway between the hands. */
  private otherHand: THREE.Object3D | null = null;
  private readonly handTmp = new THREE.Vector3();

  constructor(readonly id: ModelId, stage = 0) {
    this.root.add(this.lean);
    this.lean.add(this.pivot);
    this.fromGlb = glbCache.has(id);
    if (this.fromGlb) this.buildFromGlb(glbCache.get(id)!);
    this.setStage(stage);
  }

  private buildFromGlb(glb: LoadedGlb): void {
    this.visual = SkeletonUtils.clone(glb.template);
    this.pivot.add(this.visual);
    if (glb.mage) {
      const m = (this.mage = glb.mage);
      this.mixer = new THREE.AnimationMixer(this.visual);
      for (const g of ['idle', 'walk', 'run'] as const) {
        const c = m[g];
        this.lower[g] = this.mixer.clipAction(c.lower);
        this.upper[g] = this.mixer.clipAction(c.upper);
        this.handActs[g] = this.mixer.clipAction(c.hands);
      }
      for (const [g, c] of Object.entries(m.extra) as [Gait, SplitClip][]) {
        this.lower[g] = this.mixer.clipAction(c.lower);
        this.upper[g] = this.mixer.clipAction(c.upper);
        this.handActs[g] = this.mixer.clipAction(c.hands);
      }
      for (const [k, t] of Object.entries(m.turns) as [TurnKey, TurnClip][]) {
        const a = this.mixer.clipAction(t.clip);
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
        this.turnActs[k] = a;
      }
      this.idleSets = m.idles.map((c) => ({ lower: this.mixer!.clipAction(c.lower), upper: this.mixer!.clipAction(c.upper), hands: this.mixer!.clipAction(c.hands) }));
      if (m.walkBorrowed) for (const a of [this.lower.walk!, this.upper.walk!, this.handActs.walk!]) a.setEffectiveTimeScale(MESHY.borrowedWalkRate);
      for (const c of new Set([...m.casts, ...(m.area ? [m.area] : []), ...m.gestures.values()])) {
        for (const [clip, into] of [[c.clip.upper, this.castActions], [c.clip.hands, this.castHandActs]] as const) {
          const a = this.mixer.clipAction(clip);
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
          into.set(c, a);
        }
      }
      for (const [k, clip] of Object.entries(m.hair) as [HairClip, THREE.AnimationClip][]) {
        const a = this.mixer.clipAction(clip);
        if (k === 'stop' || k === 'jump') {
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
        }
        this.hairActs[k] = a;
      }
      this.findWrists();
      // Skirt, train, hair and tassels, if this model has spring bones.
      const springs = new SpringBones(this.visual);
      if (springs.count) this.springs = springs;
      this.hands = { Left: findBone(this.visual, 'Left'), Right: findBone(this.visual, 'Right') };
      this.findLegs();
      this.findTwist();
      this.findHairRoots();
      if (glb.strands) this.strandHair = StrandHair.on(glb.strands, this.visual, this.root);
      this.hand = this.hands.Right ?? null;
      this.setGait('idle');
      return;
    }
    if (glb.idleClip || glb.moveClip) {
      this.mixer = new THREE.AnimationMixer(this.visual);
      if (glb.idleClip) this.idleAction = this.mixer.clipAction(glb.idleClip);
      if (glb.moveClip) this.moveAction = this.mixer.clipAction(glb.moveClip);
      if (glb.rushClip) this.rushAction = this.mixer.clipAction(glb.rushClip);
      for (const c of glb.clips ?? []) this.named.set(c.name, c);
      if (glb.attackClip) {
        this.attackAction = this.mixer.clipAction(glb.attackClip);
        this.attackAction.setLoop(THREE.LoopOnce, 1);
        this.attackAction.clampWhenFinished = true;
      }
      const first = this.moveAction ?? this.idleAction;
      first?.play();
      this.current = first;
      // Desync identical enemies.
      if (first) first.time = Math.random() * first.getClip().duration;
      this.impact = glb.impact ?? null;
      this.breathe = glb.breathe ?? null;
      if (glb.pace) this.setPace(glb.pace);
    }
  }

  /** When its blow lands, seconds into it (from its manifest entry), if it says. */
  private impact: number | null = null;
  /** Standing, its body swells this much once every so many seconds (from its manifest entry). */
  private breathe: [number, number] | null = null;
  get strikeLands(): number | null {
    return this.impact;
  }

  /** Cross-fade legs (and arms, unless a cast holds them) to idle / walk / run. */
  private setGait(next: Gait): void {
    if (!this.lower[next]) next = next === 'stroll' || next === 'strafeLWalk' || next === 'strafeRWalk' ? 'walk' : 'run';
    if (!this.lower[next]) next = 'run';
    if (next === this.gait) return;
    // Coming to a stop: a different idle each time, picked at random from those she has (never the same twice running).
    // (in combat it is her fighting idle every time, and that one is never used out of combat: MESHY.combatIdle)
    if (next === 'idle' && this.gait && this.idleSets.length > 1) {
      const pick = this.pickIdle();
      this.idleNow = pick;
      const set = this.idleSets[pick];
      this.lower.idle = set.lower;
      this.upper.idle = set.upper;
      this.handActs.idle = set.hands;
    }
    const fade = MESHY.crossFade;
    const prev = this.gait;
    this.gait = next;
    // Her hair: coming to a stop it falls back first (once), then hangs; walking or running it flows.
    this.setHair(next === 'idle' ? (prev && prev !== 'idle' ? 'stop' : 'idle') : next === 'run' ? 'run' : 'walk');
    const rate = (g: Gait) => this.gaitRates[g] ?? (g === 'walk' && this.mage?.walkBorrowed ? MESHY.borrowedWalkRate : g === 'run' ? this.runRate : 1);
    const toLower = this.lower[next]!;
    toLower.reset().setEffectiveTimeScale(rate(next)).play();
    // Between the slow gait and the run she keeps her place in the stride: the same foot is forward before
    // and after, instead of the new clip starting again from its first frame.
    const inStep = !!prev && prev !== 'idle' && next !== 'idle';
    const phase = inStep ? this.lower[prev!]!.time / this.lower[prev!]!.getClip().duration : 0;
    if (inStep) toLower.time = phase * toLower.getClip().duration;
    if (prev) this.lower[prev]!.crossFadeTo(toLower, fade, false);
    if (this.castLeft > 0) return;
    const toUpper = this.upper[next]!;
    toUpper.reset().setEffectiveTimeScale(rate(next)).play();
    if (inStep) toUpper.time = phase * toUpper.getClip().duration;
    if (prev) this.upper[prev]!.crossFadeTo(toUpper, fade, false);
    // The hands change with the arms, over their own blend time.
    const toHands = this.handActs[next]!;
    toHands.reset().setEffectiveTimeScale(rate(next)).play();
    if (inStep) toHands.time = phase * toHands.getClip().duration;
    if (prev) this.handActs[prev]!.crossFadeTo(toHands, HANDS.blend, false);
  }

  /** Blend her hair to one of its clips (MESHY.hair). A model without hair clips ignores this. */
  private setHair(next: HairClip): void {
    const to = this.hairActs[next];
    if (!to || next === this.hairNow) return;
    const from = this.hairNow ? this.hairActs[this.hairNow] : undefined;
    to.reset().play();
    if (from) from.crossFadeTo(to, MESHY.hair.fade[next], false);
    this.hairNow = next;
    this.hairLeft = next === 'stop' || next === 'jump' ? to.getClip().duration : 0;
  }

  /** Each frame, before the mixer: a stop or jump that is over hands back to her pace; a walk or run keeps in step with her legs. */
  private updateHair(dt: number): void {
    if (!this.hairNow) return;
    if (this.hairLeft > 0) {
      this.hairLeft -= dt;
      if (this.hairLeft <= 0) this.setHair(!this.gait || this.gait === 'idle' ? 'idle' : this.gait === 'run' ? 'run' : 'walk');
      return;
    }
    if ((this.hairNow === 'walk' || this.hairNow === 'run') && this.gait === this.hairNow) {
      const legs = this.lower[this.gait];
      const hair = this.hairActs[this.hairNow]!;
      if (legs) hair.time = (legs.time / legs.getClip().duration) * hair.getClip().duration;
    }
  }

  /** Her hair's jump: flung down as she leaves the ground, floating up as she falls, dropping as she lands. Seconds it lasts (0: no such clip). */
  hairJump(): number {
    const a = this.hairActs.jump;
    if (!a) return 0;
    this.hairNow = null;
    for (const k of Object.keys(this.hairActs) as HairClip[]) if (k !== 'jump') this.hairActs[k]!.fadeOut(MESHY.hair.fade.jump);
    a.reset().fadeIn(MESHY.hair.fade.jump).play();
    this.hairNow = 'jump';
    this.hairLeft = a.getClip().duration;
    return this.hairLeft;
  }

  /** Which hair clip plays now (for checks). */
  get hairPlaying(): string | null {
    return this.hairNow;
  }

  /**
   * Play a cast on the upper body. `quick` is a basic bolt: the one-handed casts take turns, and only a
   * short window around the hand thrust is shown. A full cast uses the big area clip.
   * Returns the seconds until the hand is thrust out — when the spell should leave.
   */
  cast(quick: boolean, gesture?: string | string[], whole = false): number {
    const m = this.mage;
    if (!m) return CAST.release;
    // The skill's own gesture if this model has it (a list is taken in turn); otherwise the stock casts.
    const names = gesture === undefined ? [] : (Array.isArray(gesture) ? gesture : [gesture]).filter((n) => m.gestures.has(n));
    // Aimed at something (aimAt), a one-handed cast uses the hand nearer it: of its list, the ones cast with that hand;
    // if none is (Fire Bolt's three are all right-handed), it borrows a one-handed gesture of that hand.
    const near = this.nearHand();
    let pool = names;
    if (near && names.length && names.every((n) => m.gestures.get(n)!.hand !== 'Both')) {
      const same = names.filter((n) => m.gestures.get(n)!.hand === near);
      const borrowed = [...m.gestures].filter(([, c]) => c.hand === near).map(([n]) => n);
      pool = same.length ? same : borrowed.length ? borrowed : names;
    }
    const pick = pool.length ? pool[this.castTurn++ % pool.length] : null;
    const named = pick ? m.gestures.get(pick)! : null;
    // a gesture that is a whole-body move plays whole and at its own speed (MESHY.asAnimated)
    const asAnimated = !!pick && MESHY.asAnimated.includes(pick);
    whole ||= asAnimated;
    if (!named && !m.casts.length) return CAST.release;
    const c = named ?? (quick || !m.area ? m.casts[this.castTurn++ % m.casts.length] : m.area);
    this.castFull = !quick;
    const a = this.castActions.get(c)!;
    const d = c.clip.duration;
    const [lead, tail] = quick ? MESHY.castWindow : MESHY.fullCastWindow;
    // `whole` (the cast animation list): the clip from its first frame to its last, at its own speed
    const from = whole ? 0 : Math.max(0, c.peak - lead);
    const to = whole ? d : Math.min(d, c.peak + tail);
    const seconds = whole ? d : quick ? MESHY.castSeconds : MESHY.fullCastSeconds;
    const rate = (to - from) / seconds;
    const previous = this.castLeft > 0 ? this.castAction : this.gait ? this.upper[this.gait]! : null;
    a.reset();
    a.time = from;
    a.setEffectiveTimeScale(rate);
    a.setEffectiveWeight(1);
    a.play();
    if (previous && previous !== a) previous.crossFadeTo(a, MESHY.crossFade * 0.6, false);
    // Wrists and fingers start the same clip at the same moment, blending in over their own time.
    const h = this.castHandActs.get(c)!;
    const previousHands = this.castLeft > 0 ? this.castHandAct : this.gait ? this.handActs[this.gait]! : null;
    h.reset();
    h.time = from;
    h.setEffectiveTimeScale(rate);
    h.setEffectiveWeight(1);
    h.play();
    if (previousHands && previousHands !== h) previousHands.crossFadeTo(h, Math.min(HANDS.blend, Math.max(0.05, (c.peak + HANDS.castOpenFrom - from) / rate)), false);
    this.castHandAct = h;
    this.castOpenAt = Math.max(0, (c.peak + HANDS.castOpenDone - from) / rate);
    this.castAction = a;
    this.castLeft = seconds;
    // ...and on her legs and hips too, if she is standing still: the clip's lower half over her idle
    this.endCastLegs();
    if ((asAnimated || MESHY.castWholeBody) && this.gait === 'idle' && this.mixer) {
      let legs = this.castLegActs.get(c);
      if (!legs) {
        legs = this.mixer.clipAction(c.clip.lower);
        legs.setLoop(THREE.LoopOnce, 1);
        legs.clampWhenFinished = true;
        this.castLegActs.set(c, legs);
      }
      legs.reset();
      legs.time = from;
      legs.setEffectiveTimeScale(rate);
      legs.setEffectiveWeight(0);
      legs.play();
      this.castLegs = { action: legs, t: 0, seconds };
    }
    this.hand = this.hands[c.hand === 'Both' ? 'Right' : c.hand] ?? this.hand;
    this.castSide = c.hand === 'Left' ? 1 : c.hand === 'Right' ? -1 : 0;
    this.otherHand = c.hand === 'Both' ? this.hands.Left ?? null : null;
    return Math.max(0.05, (c.peak - from) / rate);
  }

  get casting(): boolean {
    return this.castLeft > 0;
  }

  /** Her legs' part of a whole-body cast (MESHY.asAnimated): the action, how long it has run, and how long it lasts. */
  private castLegActs = new Map<CastClip, THREE.AnimationAction>();
  private castLegs: { action: THREE.AnimationAction; t: number; seconds: number } | null = null;

  private endCastLegs(): void {
    if (!this.castLegs) return;
    this.castLegs.action.stop();
    this.castLegs = null;
  }

  // ------------------------------------------------------------ turning to cast (CAST.twist)

  /** Debug switch: false keeps her upper body square to her legs, whatever she casts at. */
  twistEnabled = true;
  /** What the cast now playing is aimed at (world x, z, followed as it moves); null for a cast aimed nowhere. */
  private aimTarget: { x: number; z: number } | null = null;
  /** How far her upper body is turned from her legs now, radians (+ is toward her left). */
  private twist = 0;
  /** Seconds the turn is still held after the cast ended (CAST.twist.holdSeconds). */
  private twistHold = 0;
  /** The side of the hand the cast now playing is cast with: +1 her left, −1 her right, 0 both hands. */
  private castSide = 0;
  /** Her waist-to-head bones and each one's share of the turn. */
  private twistBones: { bone: THREE.Object3D; share: number }[] = [];

  /** Aim the next cast at `target` (her upper body turns to it while the cast plays), or at nothing. */
  aimAt(target: { x: number; z: number } | null): void {
    this.aimTarget = target;
  }

  /** The way her chest faces: her heading plus the turn. Spells leave her hands this way. */
  get castYaw(): number {
    return this.root.rotation.y + this.twist;
  }

  /** How far her upper body is turned from her legs now, in degrees (for checks and the debug readout). */
  get twistDeg(): number {
    return THREE.MathUtils.radToDeg(this.twist);
  }

  /** Which of her hands is nearer what she is aiming at; null when she aims at nothing. */
  private nearHand(): 'Left' | 'Right' | null {
    const t = this.aimTarget;
    const l = this.hands.Left;
    const r = this.hands.Right;
    if (!t || !l || !r) return null;
    const dl = l.getWorldPosition(IK_TMP.v1);
    const ld = Math.hypot(dl.x - t.x, dl.z - t.z);
    const dr = r.getWorldPosition(IK_TMP.v1);
    return ld < Math.hypot(dr.x - t.x, dr.z - t.z) ? 'Left' : 'Right';
  }

  /** Her waist-to-head bones (found by the end of their names), each with its share of the turn. */
  private findTwist(): void {
    const share = CAST.twist.share;
    const found: { bone: THREE.Object3D; share: number }[] = [];
    this.visual?.traverse((o) => {
      if (!(o as THREE.Bone).isBone || o.name.startsWith('spring_')) return;
      const end = Object.keys(share).find((k) => o.name.endsWith(k));
      if (end) found.push({ bone: o, share: share[end] });
    });
    // a rig without one of them (no Spine1, say): the others share its part
    const sum = found.reduce((s, b) => s + b.share, 0);
    for (const b of found) b.share /= sum || 1;
    this.twistBones = found;
  }

  /**
   * Turn her upper body toward what the cast now playing is aimed at, about the vertical: her legs keep running her
   * way. Run each frame after the clips have posed her (and before the lean and the leg IK, which work on top of it).
   */
  private applyTwist(dt: number): void {
    const T = CAST.twist;
    if (this.castLeft > 0) this.twistHold = T.holdSeconds;
    else this.twistHold = Math.max(0, this.twistHold - dt);
    let want = 0;
    if (this.twistHold > 0 && this.aimTarget && this.twistEnabled) {
      const p = this.root.position;
      const raw = Math.atan2(this.aimTarget.x - p.x, this.aimTarget.z - p.z) - this.root.rotation.y;
      const d = Math.atan2(Math.sin(raw), Math.cos(raw));
      const max = THREE.MathUtils.degToRad(T.maxDeg);
      // Further round than she can turn (behind her): over the shoulder of the hand she casts with, or, two-handed,
      // the side she is already turned to. Directly behind, the angle flips between +180° and −180° from one step to
      // the next; without this she would swing from one shoulder to the other in the middle of a cast.
      if (Math.abs(d) > max) want = (this.castSide || Math.sign(this.twist) || Math.sign(d)) * max;
      else want = d;
    }
    if (this.twistHold <= 0) this.aimTarget = null;
    const seconds = want !== 0 ? T.inSeconds : T.outSeconds;
    this.twist += (want - this.twist) * (1 - Math.exp((-dt * 3) / seconds));
    if (Math.abs(this.twist) < 1e-4 || !this.twistBones.length) return;
    this.root.updateMatrixWorld(true);
    // Each bone turns by its share about the world's vertical through its own joint: L' = P⁻¹ · turn · P · L
    // (P its parent's world rotation). Turns about one axis add up, so a parent already turned changes nothing here.
    for (const { bone, share } of this.twistBones) {
      bone.parent!.getWorldQuaternion(IK_TMP.q1);
      IK_TMP.q2.setFromAxisAngle(UP, this.twist * share);
      bone.quaternion.premultiply(IK_TMP.q3.copy(IK_TMP.q1).invert().multiply(IK_TMP.q2).multiply(IK_TMP.q1));
    }
  }

  /** Does this model have the cast clip `name` (one of MESHY.gestures')? */
  hasGesture(name: string): boolean {
    return !!this.mage?.gestures.has(name);
  }

  /** How long the cast clip `name` runs: the whole clip, or the part the game plays of it (a full cast's). */
  gestureSeconds(name: string, whole: boolean): number {
    const c = this.mage?.gestures.get(name);
    return c ? (whole ? c.clip.duration : MESHY.fullCastSeconds) : 0;
  }

  /** True while a full (not a quick bolt's) gesture is still playing: a bolt should not cut it short. */
  get castingFull(): boolean {
    return this.castLeft > 0 && this.castFull;
  }
  private castFull = false;

  /**
   * Play the dash roll over the whole body for `seconds`. It is laid over whatever else is playing with a weight
   * that swamps it, so gait and casts carry on underneath and show through again as the roll blends out.
   * False when this model has no dash clip.
   */
  dash(seconds: number): boolean {
    const d = this.mage?.dash;
    if (!d || !this.mixer) return false;
    const a = (this.dashAction ??= this.mixer.clipAction(d.clip));
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.time = d.from;
    a.setEffectiveTimeScale((d.to - d.from) / seconds);
    a.setEffectiveWeight(0);
    a.play();
    this.dashLeft = this.dashTotal = seconds;
    return true;
  }

  get dashing(): boolean {
    return this.dashLeft > 0;
  }

  // ------------------------------------------------------------ footwork (FOOTWORK)

  /** A stride she plays on the spot while standing (the idle and footwork list); null for her idle. */
  private previewGait: Gait | null = null;

  /** Play `gait`'s clip on the spot until she moves or `preview(null)`. False when this model has no such clip. */
  preview(gait: Gait | null): boolean {
    if (gait && (gait === 'idle' || !this.lower[gait])) return false;
    this.previewGait = gait;
    if (gait && gait !== 'walk' && gait !== 'run') this.setGaitRate(gait, 1);
    return true;
  }

  /** Is she in combat? (Game says: MESHY.combatIdle.) */
  private combat = false;

  /** The idle to stand in now: the fighting idle in combat; otherwise one of the others, not the one she last had. */
  private pickIdle(): number {
    const fight = this.idleNames.indexOf(MESHY.combatIdle.clip);
    if (this.combat && fight >= 0) return fight;
    const peace = this.idleSets.map((_, i) => i).filter((i) => i !== fight);
    const fresh = peace.filter((i) => i !== this.idleNow);
    const from = fresh.length ? fresh : peace;
    return from[Math.floor(Math.random() * from.length)] ?? 0;
  }

  /** Combat begins or ends: standing, she changes to the idle for it now. */
  setCombat(on: boolean): void {
    if (on === this.combat) return;
    this.combat = on;
    const fight = this.idleNames.indexOf(MESHY.combatIdle.clip);
    if (fight < 0 || this.gait !== 'idle' || this.previewGait) return;
    if (on !== (this.idleNow === fight)) this.showIdle(this.idleNames[this.pickIdle()]);
  }

  /** Her idles' clip names, in the order she has them. */
  get idleNames(): string[] {
    return this.idleSets.map((s) => s.lower.getClip().name.split(':')[0]);
  }

  /** Stand in the idle named `clip` now (she otherwise takes one at random each time she stops). False if she has none of that name. */
  showIdle(clip: string): boolean {
    const i = this.idleNames.indexOf(clip);
    if (i < 0 || !this.mixer) return false;
    this.previewGait = null;
    const set = this.idleSets[i];
    const from = this.gait ? [this.lower[this.gait]!, this.upper[this.gait]!, this.handActs[this.gait]!] : [];
    const to = [set.lower, set.upper, set.hands];
    this.idleNow = i;
    this.lower.idle = set.lower;
    this.upper.idle = set.upper;
    this.handActs.idle = set.hands;
    this.gait = 'idle';
    to.forEach((a, k) => {
      // (her arms are a cast's while one plays; they come to the idle when it ends)
      if (k > 0 && this.castLeft > 0) return;
      const was = from[k];
      a.reset().setEffectiveTimeScale(1).play();
      if (was && was !== a) was.crossFadeTo(a, k === 2 ? HANDS.blend : MESHY.crossFade, false);
    });
    return true;
  }

  /** Does this model have the stride clip for `gait`? */
  hasGait(gait: Gait): boolean {
    return !!this.lower[gait];
  }

  /** Play `gait`'s clip at `rate` (a sidestep is played faster or slower to fit her pace). */
  setGaitRate(gait: Gait, rate: number): void {
    if (this.gaitRates[gait] === rate) return;
    this.gaitRates[gait] = rate;
    for (const a of [this.lower[gait], this.upper[gait], this.handActs[gait]]) a?.setEffectiveTimeScale(rate);
  }

  /**
   * Turn on the spot by `angle` radians (+ to her left) from facing `from`: her legs play the turn clip and
   * `turnYaw` says where she faces as it goes. False when this model has no clip for that turn.
   */
  turn(angle: number, from: number): boolean {
    if (!this.mixer || this.turning) return false;
    const left = angle > 0;
    const half = Math.abs(angle) > THREE.MathUtils.degToRad(FOOTWORK.turn.halfAboveDeg);
    const key = ([half ? (left ? 'L180' : 'R180') : null, left ? 'L90' : 'R90', left ? 'L180' : 'R180'] as (TurnKey | null)[]).find((k) => k && this.turnActs[k]);
    if (!key) return false;
    const a = this.turnActs[key]!;
    a.reset();
    a.setEffectiveTimeScale(FOOTWORK.turn.rate);
    a.setEffectiveWeight(0);
    a.play();
    this.turning = { key, from, angle, t: 0, seconds: a.getClip().duration / FOOTWORK.turn.rate };
    return true;
  }

  /** Where she faces now, part-way through a turn on the spot; null when she is not turning. */
  get turnYaw(): number | null {
    const T = this.turning;
    if (!T) return null;
    const c = this.mage!.turns[T.key]!;
    const at = T.t * FOOTWORK.turn.rate;
    let i = 0;
    while (i < c.times.length - 2 && c.times[i + 1] < at) i++;
    const span = c.times[i + 1] - c.times[i];
    const k = span > 0 ? Math.max(0, Math.min(1, (at - c.times[i]) / span)) : 1;
    return T.from + T.angle * (c.progress[i] + (c.progress[i + 1] - c.progress[i]) * k);
  }

  /** She set off or was moved mid-turn: the turn stops where it is. */
  cancelTurn(): void {
    if (!this.turning) return;
    this.turnActs[this.turning.key]!.stop();
    this.turning = null;
  }

  /** A jump: the clip over her whole body, once. False when this model has none or she is already in the air. */
  jump(): boolean {
    const clip = this.mage?.jump;
    if (!clip || !this.mixer || this.jumpLeft > 0 || this.dashLeft > 0) return false;
    const a = (this.jumpAction ??= this.mixer.clipAction(clip));
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.setEffectiveTimeScale(FOOTWORK.jump.rate);
    a.setEffectiveWeight(0);
    a.play();
    this.cancelTurn();
    this.jumpLeft = this.jumpTotal = clip.duration / FOOTWORK.jump.rate;
    return true;
  }

  get jumping(): boolean {
    return this.jumpLeft > 0;
  }

  /** She bends and picks something up (PICKUP): the clip over her whole body, once. Seconds it takes; 0 when this model has no such clip. */
  pickUp(): number {
    const clip = this.mage?.pickup;
    if (!clip || !this.mixer || this.pickLeft > 0 || this.jumpLeft > 0 || this.dashLeft > 0) return 0;
    const a = (this.pickAction ??= this.mixer.clipAction(clip));
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.setEffectiveTimeScale(PICKUP.rate);
    a.setEffectiveWeight(0);
    a.play();
    this.cancelTurn();
    this.pickLeft = this.pickTotal = clip.duration / PICKUP.rate;
    return this.pickTotal;
  }

  /** World position of the casting hand (or roughly where a hand would be on a placeholder). */
  handPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.hand) {
      this.hand.getWorldPosition(out);
      if (this.otherHand && this.castLeft > 0) out.add(this.otherHand.getWorldPosition(this.handTmp)).multiplyScalar(0.5);
      return out;
    }
    const yaw = this.root.rotation.y;
    return out.set(this.root.position.x + Math.sin(yaw) * 0.45, this.root.position.y + 1.15 * this.baseScale, this.root.position.z + Math.cos(yaw) * 0.45);
  }

  private readonly knuckles = new WeakMap<THREE.Object3D, THREE.Object3D | null>();
  private readonly palmTmp = new THREE.Vector3();

  /**
   * World position of her casting hand's palm: from the wrist (where `handPosition` is) toward the root of her
   * middle finger, `along` of the way (1 is the knuckle). The route's flame burns here (HAND_FLAME). On a model
   * without finger bones it is the hand's own place.
   */
  palmPosition(out: THREE.Vector3, along: number): THREE.Vector3 {
    const palm = (hand: THREE.Object3D, to: THREE.Vector3): THREE.Vector3 => {
      let knuckle = this.knuckles.get(hand);
      if (knuckle === undefined) {
        knuckle = null;
        hand.traverse((o) => {
          if (!knuckle && (o as THREE.Bone).isBone && /HandMiddle1$/.test(o.name)) knuckle = o;
        });
        this.knuckles.set(hand, knuckle);
      }
      hand.getWorldPosition(to);
      return knuckle ? to.lerp(knuckle.getWorldPosition(this.palmTmp), along) : to;
    };
    if (!this.hand) return this.handPosition(out);
    palm(this.hand, out);
    if (this.otherHand && this.castLeft > 0) out.add(palm(this.otherHand, this.handTmp)).multiplyScalar(0.5);
    return out;
  }

  // ------------------------------------------------------------ standing on real ground

  /**
   * Lean by the slope: GROUNDING.leanShare of the ground's tilt, never past maxLeanDeg, eased so it never jumps,
   * and never changing which way the body faces.
   *
   *  - Meshy (who has leg IK) leans INTO the hill from the waist up: forward going up, back going down, toward
   *    the slope when crossing it. Her legs are not tipped with her; the foot IK plants them on the ground.
   *  - Everything without leg IK (enemies, Thornmaw, the placeholder) tips its whole body WITH the ground,
   *    so its feet sit on the slope instead of cutting into it.
   */
  setGround(normal: THREE.Vector3 | null, dt: number): void {
    const torso = !!this.legs && !!this.spine;
    const q = IK_TMP.q1.identity();
    if (normal) {
      // The tilt as seen from the body's own frame, so it does not depend on which way it faces.
      const n = IK_TMP.v1.set(torso ? -normal.x : normal.x, normal.y, torso ? -normal.z : normal.z).applyAxisAngle(UP, -this.root.rotation.y);
      const angle = Math.acos(Math.min(1, Math.max(-1, n.y)));
      if (angle > 1e-4) {
        const axis = IK_TMP.v2.crossVectors(UP, n).normalize();
        q.setFromAxisAngle(axis, Math.min(angle * GROUNDING.leanShare, THREE.MathUtils.degToRad(GROUNDING.maxLeanDeg)));
      }
    }
    const k = 1 - Math.exp(-dt * GROUNDING.followRate);
    if (torso) this.torsoLean.slerp(q, k);
    else this.lean.quaternion.slerp(q, k);
  }

  // ------------------------------------------------------------ wrists

  /** Skirt, train, hair and tassels that follow the body. Null on a model without spring bones. */
  springs: SpringBones | null = null;

  /** Call last each frame, after update(), the lean and the leg IK: the loose parts hang from the finished pose. */
  updateSprings(dt: number): void {
    this.hangHair();
    this.strandHair?.update(dt);
    this.springs?.update(dt);
  }

  /** Her hair, strand by strand (HEROINE.strands), on a heroine that has it. */
  strandHair: StrandHair | null = null;

  /** Her hair's chains at their roots (hair_*_1, children of her head), with the clip's pose and the one hung last. */
  private hairRoots: { bone: THREE.Object3D; base: THREE.Quaternion; hung: THREE.Quaternion }[] = [];
  private hairHead: THREE.Object3D | null = null;
  /** Her head's own axis that points up as she stands at rest. */
  private readonly headUp = new THREE.Vector3();

  /** Found once, on her rest pose (before any clip has moved her). */
  private findHairRoots(): void {
    const roots: THREE.Object3D[] = [];
    this.visual?.traverse((o) => {
      if ((o as THREE.Bone).isBone && /^hair_.+_1$/.test(o.name) && o.parent) roots.push(o);
    });
    const head = roots[0]?.parent ?? null;
    this.hairHead = head;
    this.hairRoots = roots
      .filter((b) => b.parent === head)
      .map((bone) => ({ bone, base: bone.quaternion.clone(), hung: new THREE.Quaternion() }));
    if (head) this.headUp.copy(UP).applyQuaternion(head.getWorldQuaternion(HANG_TMP.q1).invert());
  }

  /**
   * Her hair's clips hold it as it hangs from her head held up (they were baked without gravity: see MESHY.hair), so
   * when she looks down it would swing up with her head and over her face. Each chain is turned at its root back
   * toward hanging, by MESHY.hair.hang of the head's tilt from upright (turning about the vertical is left alone).
   */
  private hangHair(): void {
    const k = MESHY.hair.hang;
    if (!this.hairHead || !this.hairRoots.length || k <= 0) return;
    // (a bone the clips did not pose this frame still holds last frame's hang: start again from its clip pose)
    for (const r of this.hairRoots) if (!r.bone.quaternion.equals(r.hung)) r.base.copy(r.bone.quaternion);
    const head = this.hairHead.getWorldQuaternion(HANG_TMP.q1);
    const now = HANG_TMP.v.copy(this.headUp).applyQuaternion(head);
    const fix = HANG_TMP.q2.identity().slerp(HANG_TMP.q3.setFromUnitVectors(now, UP), k);
    // in the head's frame (the roots' parent): L' = H⁻¹ · fix · H · L
    const local = HANG_TMP.q3.copy(head).invert().multiply(fix).multiply(head);
    for (const r of this.hairRoots) {
      r.bone.quaternion.copy(local).multiply(r.base);
      r.hung.copy(r.bone.quaternion);
    }
  }

  /** Debug switch: false leaves the hands exactly as the clips pose them. */
  wristSpring = HANDS.spring.enabled;
  /** How far the spring is holding each wrist off its clip pose right now, in degrees (for the debug readout). */
  wristLagDeg = 0;
  private wrists: { fore: THREE.Object3D; hand: THREE.Object3D; prev: THREE.Quaternion; primed: boolean; x: THREE.Vector3; v: THREE.Vector3 }[] = [];

  /** Forearm and hand bones, found once by the end of their names. */
  private findWrists(): void {
    const bones: THREE.Object3D[] = [];
    this.visual?.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones.push(o);
    });
    for (const side of ['Left', 'Right']) {
      const fore = bones.find((b) => b.name.endsWith(`${side}ForeArm`));
      const hand = bones.find((b) => b.name.endsWith(`${side}Hand`));
      if (fore && hand) this.wrists.push({ fore, hand, prev: new THREE.Quaternion(), primed: false, x: new THREE.Vector3(), v: new THREE.Vector3() });
    }
  }

  /**
   * Secondary motion: when the forearm swings fast or stops short, the hand arrives a moment late and overshoots
   * a little before settling. A damped spring per wrist, laid on top of the clip's own wrist pose and capped at
   * a few degrees. It only reads how fast the forearm is turning, so with the arm still it settles to nothing.
   */
  private springWrists(dt: number): void {
    const S = HANDS.spring;
    let most = 0;
    if (dt <= 0) return;
    const step = Math.min(dt, 1 / 30);
    const rootInv = IK_TMP.q3.copy(this.root.quaternion).invert();
    for (const w of this.wrists) {
      // The forearm's turn this frame, in her own frame (so turning the whole character does not count).
      const now = w.fore.getWorldQuaternion(IK_TMP.q1).premultiply(rootInv);
      if (!w.primed || !this.wristSpring) {
        w.prev.copy(now);
        w.primed = true;
        w.x.set(0, 0, 0);
        w.v.set(0, 0, 0);
        continue;
      }
      const d = IK_TMP.q2.copy(w.prev).invert().multiply(now);
      w.prev.copy(now);
      if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
      const sin = Math.hypot(d.x, d.y, d.z);
      const angle = 2 * Math.atan2(sin, d.w);
      // Radians a second, as a vector in the forearm's own frame. The part about the arm's long axis is dropped:
      // the hand lags by bending and tilting at the wrist, never by spinning round the arm.
      const rate = IK_TMP.v1.set(d.x, 0, d.z).multiplyScalar(sin > 1e-6 ? angle / sin / dt : 0);
      const speed = rate.length();
      const cap = THREE.MathUtils.degToRad(S.maxDeg);
      // Where the hand would trail to: behind the swing, more the faster the forearm turns, easing off toward the cap.
      const trail = cap * Math.tanh((speed * S.trailSeconds) / cap) * smoothstep01((speed - S.quietBelow) / (S.fullAbove - S.quietBelow));
      const target = speed > 1e-6 ? rate.multiplyScalar(-trail / speed) : rate.set(0, 0, 0);
      w.v.addScaledVector(IK_TMP.v2.subVectors(target, w.x), S.stiffness * step).multiplyScalar(Math.max(0, 1 - S.damping * step));
      w.x.addScaledVector(w.v, step);
      if (w.x.length() > cap) w.x.setLength(cap);
      const a = w.x.length();
      most = Math.max(most, a);
      if (a > 1e-5) w.hand.quaternion.multiply(IK_TMP.q2.setFromAxisAngle(IK_TMP.v2.copy(w.x).divideScalar(a), a));
    }
    this.wristLagDeg = THREE.MathUtils.radToDeg(most);
  }

  /** Meshy's lean, in her own frame (+z forward). Applied to her spine after the animation has posed her. */
  readonly torsoLean = new THREE.Quaternion();
  private spine: THREE.Object3D | null = null;

  /** Leg bones are found by the END of their names, so the "mixamorig:" prefix (or its absence) does not matter. */
  private findLegs(): void {
    if (!this.visual) return;
    const find = (suffix: string): THREE.Object3D | null => {
      let found: THREE.Object3D | null = null;
      const re = new RegExp(`${suffix}$`);
      this.visual!.traverse((o) => {
        if (!found && (o as THREE.Bone).isBone && re.test(o.name)) found = o;
      });
      return found;
    };
    const hips = find('Hips');
    this.spine = find('Spine');
    const legs = (['Left', 'Right'] as const).map((side) => ({ side, thigh: find(`${side}UpLeg`), shin: find(`${side}Leg`), foot: find(`${side}Foot`) }));
    const missing = [...(hips ? [] : ['Hips']), ...legs.flatMap((l) => [l.thigh ? null : `${l.side}UpLeg`, l.shin ? null : `${l.side}Leg`, l.foot ? null : `${l.side}Foot`].filter((n): n is string => !!n))];
    if (!legsReported) {
      legsReported = true;
      if (missing.length) console.error(`[models] foot IK is off: leg bones not found (${missing.join(', ')}). Meshyra still follows the ground and leans, without leg correction.`);
      else console.info(`[models] foot IK bones: ${[hips!.name, ...legs.flatMap((l) => [l.thigh!.name, l.shin!.name, l.foot!.name])].join(', ')}`);
    }
    if (missing.length) return;
    this.legs = { hips: hips!, list: legs.map((l) => ({ side: l.side === 'Left' ? -1 : 1, thigh: l.thigh!, shin: l.shin!, foot: l.foot! })) };
  }

  /** Where the foot that last landed came down (world), for the grass it presses. */
  readonly stepAt = new THREE.Vector3();
  private readonly stepState = [{ rest: Infinity, up: false }, { rest: Infinity, up: false }];
  private readonly stepTmp = new THREE.Vector3();

  /**
   * Which foot has come down this frame: -1 her left, 1 her right, 0 neither (STEP_SOUND). Read from the pose the
   * animation has just made, each foot on its own: it has left the ground once it is `lift` above where it rests,
   * and landed when it is back within `plant`. null for a model with no leg bones (the caller steps on a timer).
   */
  footfall(): number | null {
    const L = this.legs;
    if (!L) return null;
    let landed = 0;
    L.list.forEach((leg, i) => {
      const at = leg.foot.getWorldPosition(this.stepTmp);
      const h = at.y - this.root.position.y;
      const s = this.stepState[i];
      // (where it rests: the lowest it has been, let rise slowly so a change of gait or model is taken up)
      s.rest = Math.min(s.rest + 0.0004, h);
      if (!s.up && h > s.rest + STEP_SOUND.lift) s.up = true;
      else if (s.up && h < s.rest + STEP_SOUND.plant) {
        s.up = false;
        landed = leg.side;
        this.stepAt.copy(at);
      }
    });
    return landed;
  }

  /** Debug switch: false plays the raw animation, true puts the leg correction back at once. */
  ikEnabled = GROUNDING.ik.enabled;
  private legs: { hips: THREE.Object3D; list: { side: number; thigh: THREE.Object3D; shin: THREE.Object3D; foot: THREE.Object3D }[] } | null = null;
  private ikWeight = 0;
  private pelvisDrop = 0;

  /**
   * Foot IK, run AFTER the animation has posed the body and the root has been put on the ground and leaned.
   * The clips were recorded on flat ground; this bends each leg so its foot lands on the real ground under it:
   * the uphill knee bends more, the downhill leg straightens, and the pelvis sinks a little when a foot
   * cannot otherwise reach. A foot that the animation has lifted for a step is left to swing.
   */
  solveFeet(dt: number, heightAt: (x: number, z: number) => number, normalAt: (x: number, z: number, out: THREE.Vector3) => THREE.Vector3, on: boolean): void {
    const L = this.legs;
    if (!L) return;
    // Lean the upper body first: the hips and legs below it are left for the IK.
    if (this.spine) {
      const facing = IK_TMP.q2.setFromAxisAngle(UP, this.root.rotation.y);
      worldRotate(this.spine, new THREE.Quaternion().copy(facing).multiply(this.torsoLean).multiply(facing.clone().invert()));
    }
    const K = GROUNDING.ik;
    this.ikWeight += ((on && this.ikEnabled ? 1 : 0) - this.ikWeight) * (1 - Math.exp(-dt / (K.fade / 3)));
    if (this.ikWeight < 0.01) {
      this.pelvisDrop = 0;
      return;
    }
    this.root.updateMatrixWorld(true);
    const scale = this.baseScale;
    const yaw = this.root.rotation.y;
    const targets: { t: THREE.Vector3; w: number; dy: number }[] = [];
    for (const leg of L.list) {
      const f = leg.foot.getWorldPosition(new THREE.Vector3());
      // How high the animation holds this foot above flat ground, in world units.
      const lift = this.pivot.worldToLocal(IK_TMP.v1.copy(f)).y * scale;
      const w = this.ikWeight * (1 - smoothstep01((lift - K.ankleHeight - K.swingFrom) / (K.swingTo - K.swingFrom)));
      const t = new THREE.Vector3(f.x, heightAt(f.x, f.z) + Math.max(lift, K.ankleHeight), f.z).lerp(f, 1 - w);
      targets.push({ t, w, dy: t.y - f.y });
    }
    // The lower foot sets how far the pelvis must sink for both to reach; eased, and capped.
    const need = Math.min(K.pelvisMax, Math.max(0, -Math.min(targets[0].dy, targets[1].dy)));
    // It sinks at once when a foot would otherwise be left hanging, and rises back gently.
    this.pelvisDrop += (need - this.pelvisDrop) * (need > this.pelvisDrop ? 1 - Math.exp(-dt * GROUNDING.ik.pelvisSinkRate) : 1 - Math.exp(-dt * GROUNDING.followRate));
    if (this.pelvisDrop > 1e-4 && L.hips.parent) {
      const hw = L.hips.getWorldPosition(IK_TMP.v2);
      hw.y -= this.pelvisDrop;
      L.hips.position.copy(L.hips.parent.worldToLocal(hw));
      L.hips.updateMatrixWorld(true);
    }
    const forward = IK_TMP.v3.set(Math.sin(yaw), 0, Math.cos(yaw));
    L.list.forEach((leg, i) => {
      const { t, w } = targets[i];
      if (w < 0.01) return;
      const hip = leg.thigh.getWorldPosition(new THREE.Vector3());
      const knee = leg.shin.getWorldPosition(new THREE.Vector3());
      const foot = leg.foot.getWorldPosition(new THREE.Vector3());
      const l1 = hip.distanceTo(knee);
      const l2 = knee.distanceTo(foot);
      const toTarget = new THREE.Vector3().subVectors(t, hip);
      // Never stretch a leg dead straight: it stops just short and the pelvis has already taken up the rest.
      const d = Math.min(Math.max(toTarget.length(), 1e-3), (l1 + l2) * K.reach);
      const dir = toTarget.normalize();
      const goal = new THREE.Vector3().copy(hip).addScaledVector(dir, d);
      // The knee keeps bending the way the animation bends it: the IK changes how far the leg reaches, not which
      // way the knee points. (Aiming every knee straight ahead instead pulled the legs together under her and
      // made the knee jump sideways the moment a lifted foot was let go.) Only a leg the clip holds dead straight
      // has no bend to follow; that one bends forward, a touch outward.
      const pole = new THREE.Vector3().subVectors(knee, hip);
      pole.addScaledVector(dir, -pole.dot(dir));
      if (pole.length() < l1 * 0.03) {
        pole.set(forward.x + Math.cos(yaw) * 0.18 * leg.side, 0, forward.z - Math.sin(yaw) * 0.18 * leg.side);
        pole.addScaledVector(dir, -pole.dot(dir));
      }
      pole.normalize();
      const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
      const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
      const newKnee = new THREE.Vector3().copy(hip).addScaledVector(dir, along).addScaledVector(pole, out);
      turnBone(leg.thigh, IK_TMP.v1.subVectors(knee, hip), IK_TMP.v2.subVectors(newKnee, hip));
      const knee2 = leg.shin.getWorldPosition(new THREE.Vector3());
      const foot2 = leg.foot.getWorldPosition(new THREE.Vector3());
      turnBone(leg.shin, IK_TMP.v1.subVectors(foot2, knee2), IK_TMP.v2.subVectors(goal, knee2));
      // Lay the sole on the slope (up to footMaxDeg), keeping the toes pointing the way she faces.
      const up = IK_TMP.v1.set(0, 1, 0).applyQuaternion(this.lean.getWorldQuaternion(IK_TMP.q1));
      const n = normalAt(goal.x, goal.z, IK_TMP.v2);
      const angle = up.angleTo(n);
      if (angle > 1e-3) {
        const axis = new THREE.Vector3().crossVectors(up, n).normalize();
        worldRotate(leg.foot, IK_TMP.q2.setFromAxisAngle(axis, Math.min(angle, THREE.MathUtils.degToRad(K.footMaxDeg)) * w));
      }
    });
  }

  /** Show or hide a named part of a placeholder (Thornmaw's vine shell). No-op when the part does not exist. */
  setPart(name: string, visible: boolean): void {
    const part = this.visual?.getObjectByName(name);
    if (part) part.visible = visible;
  }

  /** Swap to the evolution stage's look. The placeholder gains a brighter aura per stage; a GLB only changes scale (setScale). */
  setStage(stage: number): void {
    this.stage = stage;
    if (this.fromGlb) return;
    if (this.visual) this.pivot.remove(this.visual);
    this.visual = proceduralTemplate(this.id, stage).clone();
    this.tail = this.visual.getObjectByName('tail') ?? null;
    this.wings = ['wingL', 'wingR'].map((n) => this.visual!.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o);
    this.pivot.add(this.visual);
  }

  getStage(): number {
    return this.stage;
  }

  setScale(scale: number): void {
    this.baseScale = scale;
  }

  /** Its size now (as setScale left it: a Blast Jelly swelling to burst grows), without the flinch of a hit. */
  get scale(): number {
    return this.baseScale;
  }

  /** How fast its clips play against their own pace (its wing beat, its stride): 1 is as made. */
  setPace(k: number): void {
    // (only what it does over and over: a blow or a move played by name keeps its own timing, which the game
    // counts on to know when it lands)
    for (const a of [this.idleAction, this.moveAction, this.rushAction]) a?.setEffectiveTimeScale(k);
    this.pace = k;
  }
  private pace = 1;

  /** Whether it has a clip of this name to play once. */
  canPlay(name: string): boolean {
    return !!this.mixer && this.named.has(name);
  }

  /** Play the clip of this name once, from the start, as a blow is played. Returns how long it lasts (0 if none). */
  playOnce(name: string): number {
    const clip = this.named.get(name);
    if (!clip || !this.mixer) return 0;
    const act = this.mixer.clipAction(clip);
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = true;
    return this.startOnce(act);
  }

  private startOnce(act: THREE.AnimationAction): number {
    const from = this.current;
    act.reset().setEffectiveTimeScale(1).play();
    if (from && from !== act) from.crossFadeTo(act, 0.12, false);
    this.onceAction = act;
    this.current = act;
    this.strikeLeft = act.getClip().duration;
    return this.strikeLeft;
  }

  /**
   * Play the clip of this name once, starting `from` seconds into it, at `rate` times its own speed: so that a
   * moment in it (a blow landing) comes when the game wants it. Returns how long it has left to play, seconds.
   */
  playOnceAt(name: string, from: number, rate: number): number {
    const clip = this.named.get(name);
    if (!clip || !this.mixer) return 0;
    const act = this.mixer.clipAction(clip);
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = true;
    const prev = this.current;
    act.reset().setEffectiveTimeScale(rate).play();
    act.time = Math.min(from, clip.duration);
    if (prev && prev !== act) prev.crossFadeTo(act, 0.12, false);
    this.onceAction = act;
    this.current = act;
    this.strikeLeft = Math.max(0, clip.duration - act.time) / rate;
    return this.strikeLeft;
  }

  /** Whether this creature has a blow of its own to play (otherwise it hurts by touch alone). */
  get canStrike(): boolean {
    return !!this.attackAction;
  }

  /** Rushing or not: while it is, the rush clip plays in place of the walk (creatures that have one). */
  setRushing(on: boolean): void {
    this.rushing = on;
  }

  /** Play the blow once, from the start. Returns how long it lasts, seconds (0 if it has none). */
  strike(): number {
    const blow = this.attackAction;
    if (!blow) return 0;
    return this.startOnce(blow);
  }

  /** Whether a hit makes it swell for a moment (a little boss does not: at its size the swell is a lurch). */
  hitSwell = true;

  /** Brief swell when hit. */
  pulseHit(): void {
    if (!this.hitSwell) return;
    this.pulse = 0.09;
  }

  /** `speedFraction` is how fast it moves compared with its full speed (Meshy walks below MESHY.walkBelow). */
  update(dt: number, time: number, moving: boolean, speedFraction = 1, stride?: Exclude<Gait, 'idle'>, runRate = 1): void {
    const t = time + this.phase;
    this.pulse = Math.max(0, this.pulse - dt);
    const swell = this.pulse > 0 ? 1.12 : 1;

    if (this.mage && this.mixer) {
      // The slow gait is for going slowly for a while (a puddle, a steep bank). Passing through low speed on
      // the way up to a run, or dipping while turning round, is not that: switching clips for a few frames and
      // back restarts her stride twice.
      this.slowFor = moving && speedFraction < MESHY.walkBelow ? this.slowFor + dt : 0;
      // `stride` is the player's own choice of pace (walk, or run with the run key held) and is taken as given.
      // (standing, the idle and footwork list may have her stride on the spot: `preview`)
      if (moving) this.previewGait = null;
      this.setGait(!moving ? this.previewGait ?? 'idle' : stride ?? (this.slowFor > MESHY.walkAfter ? 'walk' : 'run'));
      // A faster run is the same clip played faster (legs, and arms and hands unless a cast has them).
      if (runRate !== this.runRate) {
        this.runRate = runRate;
        for (const a of [this.lower.run, this.upper.run, this.handActs.run]) a?.setEffectiveTimeScale(runRate);
      }
      if (this.castLeft > 0) {
        this.castLeft -= dt;
        if (this.castLeft <= 0 && this.castAction && this.gait) {
          // Cast over: hand the arms back to the gait, in step with the legs.
          const back = this.upper[this.gait]!;
          back.reset().play();
          back.setEffectiveTimeScale(this.lower[this.gait]!.getEffectiveTimeScale());
          back.time = this.lower[this.gait]!.time;
          this.castAction.crossFadeTo(back, MESHY.crossFade, false);
          const hands = this.handActs[this.gait]!;
          hands.reset().play();
          hands.setEffectiveTimeScale(back.getEffectiveTimeScale());
          hands.time = back.time;
          this.castHandAct?.crossFadeTo(hands, HANDS.blend, false);
        }
      }
      if (this.castLegs) {
        // A whole-body cast: her legs and hips play it over her idle, eased in and out; she sets off and they let go.
        const L = this.castLegs;
        const B = MESHY.asAnimatedBlend;
        L.t += dt;
        if (this.gait !== 'idle') L.seconds = Math.min(L.seconds, L.t + B);
        // (a turn on the spot has her legs while it lasts: FOOTWORK.turn)
        const e = this.turning ? 0 : Math.max(0, Math.min(1, L.t / B, (L.seconds - L.t) / B));
        L.action.setEffectiveWeight(e / (1.001 - e));
        if (L.t >= L.seconds) this.endCastLegs();
      }
      if (this.turning) {
        // Her feet step her round: the clip's legs over whatever else her legs do, eased in and out.
        const T = this.turning;
        const a = this.turnActs[T.key]!;
        T.t += dt;
        const e = Math.max(0, Math.min(1, T.t / FOOTWORK.turn.blend, (T.seconds - T.t) / FOOTWORK.turn.blend));
        a.setEffectiveWeight(e / (1.001 - e));
        if (T.t >= T.seconds) {
          a.stop();
          this.turning = null;
        }
      }
      if (this.pickLeft > 0 && this.pickAction) {
        this.pickLeft -= dt;
        const e = Math.max(0, Math.min(1, (this.pickTotal - this.pickLeft) / PICKUP.blendIn, this.pickLeft / PICKUP.blendOut));
        this.pickAction.setEffectiveWeight(e / (1.001 - e));
        if (this.pickLeft <= 0) this.pickAction.stop();
      }
      if (this.jumpLeft > 0 && this.jumpAction) {
        this.jumpLeft -= dt;
        const e = Math.max(0, Math.min(1, (this.jumpTotal - this.jumpLeft) / FOOTWORK.jump.blendIn, this.jumpLeft / FOOTWORK.jump.blendOut));
        this.jumpAction.setEffectiveWeight(e / (1.001 - e));
        if (this.jumpLeft <= 0) this.jumpAction.stop();
      }
      if (this.dashLeft > 0 && this.dashAction) {
        this.dashLeft -= dt;
        // 0 → 1 → 0 over the roll; as a mixer weight against everything else (which totals 1) that is e / (1 − e).
        const e = Math.max(0, Math.min(1, (this.dashTotal - this.dashLeft) / DASH.blendIn, this.dashLeft / DASH.blendOut));
        this.dashAction.setEffectiveWeight(e / (1.001 - e));
        if (this.dashLeft <= 0) this.dashAction.stop();
      }
      // Order each frame: clips play and blend (body, then hands on their own blend) -> wrist spring on top.
      // Grounding, lean and leg IK come after, from Player (setGround / solveFeet).
      this.updateHair(dt);
      this.mixer.update(dt);
      this.springWrists(dt);
      this.applyTwist(dt);
      this.pivot.position.y = 0;
      this.pivot.rotation.z = 0;
      this.pivot.scale.setScalar(this.baseScale);
      return;
    }

    if (this.mixer) {
      if (this.strikeLeft > 0) {
        // In the middle of its blow: nothing else plays. When it is done, back to standing or walking.
        this.strikeLeft -= dt;
        if (this.strikeLeft <= 0) {
          const to = moving ? this.moveAction ?? this.idleAction : this.idleAction ?? this.moveAction;
          if (to && this.onceAction) {
            to.reset().setEffectiveTimeScale(this.pace).play();
            this.onceAction.crossFadeTo(to, 0.2, false);
          }
          this.current = to;
          this.wasMoving = moving;
        }
        this.mixer.update(dt);
        this.pivot.position.y = 0;
        this.pivot.rotation.z = 0;
        this.pivot.scale.setScalar(this.baseScale * swell);
        return;
      }
      // Animated GLB: cross-fade idle ↔ move when both clips exist.
      if (this.rushAction) {
        // one that can rush: standing, walking or rushing, whichever it is doing now
        const to = this.rushing ? this.rushAction : moving ? this.moveAction ?? this.idleAction : this.idleAction ?? this.moveAction;
        if (to && to !== this.current) {
          to.reset().play();
          if (this.current) this.current.crossFadeTo(to, this.rushing ? 0.1 : 0.2, false);
          this.current = to;
        }
      } else if (this.idleAction && this.moveAction && moving !== this.wasMoving) {
        const to = moving ? this.moveAction : this.idleAction;
        const from = moving ? this.idleAction : this.moveAction;
        to.reset().play();
        if (this.wasMoving !== null) from.crossFadeTo(to, 0.2, false);
        this.current = to;
      }
      this.wasMoving = moving;
      this.mixer.update(dt);
      this.pivot.position.y = 0;
      this.pivot.rotation.z = 0;
      this.pivot.scale.setScalar(this.baseScale * swell);
      // standing, it breathes (one whose stand is a held pose)
      if (this.breathe && this.current === this.idleAction) this.pivot.scale.y *= 1 + this.breathe[0] * Math.sin(((time + this.phase) * Math.PI * 2) / this.breathe[1]);
      return;
    }

    // No animation clips (procedural, or a static GLB): bob / wobble so nothing looks frozen.
    let sy = 1;
    let y = 0;
    let wobble = 0;
    if (this.id === 'slime' || this.id === 'jelly') {
      sy = 1 + Math.sin(t * 7) * 0.08;
    } else if (this.id === 'spark') {
      sy = 1 + Math.sin(t * 16) * 0.12;
    } else if (this.id === 'boss') {
      y = Math.abs(Math.sin(t * 3)) * 0.12;
      if (this.fromGlb) wobble = Math.sin(t * 3) * 0.04;
    } else if (moving) {
      y = Math.abs(Math.sin(t * 11)) * 0.12;
      if (this.fromGlb) wobble = Math.sin(t * 11) * 0.07;
    } else {
      sy = 1 + Math.sin(t * 2.2) * 0.025;
    }
    this.pivot.position.y = y;
    this.pivot.rotation.z = wobble;
    this.pivot.scale.set(this.baseScale * swell, this.baseScale * swell * sy, this.baseScale * swell);
    if (this.tail) this.tail.rotation.z = Math.sin(t * (moving ? 10 : 3)) * (moving ? 0.35 : 0.15);
    for (let i = 0; i < this.wings.length; i++) {
      this.wings[i].rotation.z = (i === 0 ? 1 : -1) * Math.sin(t * 38) * 0.5;
    }
  }

  dispose(): void {
    this.mixer?.stopAllAction();
    this.strandHair?.dispose();
    this.root.removeFromParent();
  }

  /** Put it back to its own size at once (as it dies: a hit's swell is not kept). */
  settle(): void {
    this.pulse = 0;
    this.pivot.scale.setScalar(this.baseScale);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const HANG_TMP = { v: new THREE.Vector3(), q1: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion() };
const IK_TMP = { v1: new THREE.Vector3(), v2: new THREE.Vector3(), v3: new THREE.Vector3(), q1: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion() };
let legsReported = false;

function smoothstep01(t: number): number {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
}

/** Rotate a bone in world space by `q`, whatever its parents are doing. */
function worldRotate(bone: THREE.Object3D, q: THREE.Quaternion): void {
  const world = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(q);
  const parent = bone.parent ? bone.parent.getWorldQuaternion(IK_TMP.q3).invert() : IK_TMP.q3.identity();
  bone.quaternion.copy(parent.multiply(world));
  bone.updateMatrixWorld(true);
}

/** Swing a bone so that the direction `from` (world) points along `to` (world). */
function turnBone(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
  worldRotate(bone, new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize()));
}

/** Create Meshy (at an evolution stage) or an enemy kind. GLB if loaded, procedural placeholder otherwise. */
export function createCreature(id: ModelId, stage = 0): CreatureModel {
  return new CreatureModel(id, stage);
}

// ------------------------------------------------------------------ procedural fallback

const templateCache = new Map<string, THREE.Object3D>();
const geoCache = new Map<string, THREE.BufferGeometry>();
const matCache = new Map<string, THREE.Material>();

function geo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g as T;
}

function mat(color: number, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${JSON.stringify(opts)}`;
  let m = matCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, flatShading: true, ...opts });
    matCache.set(key, m);
  }
  return m;
}

function basic(color: number, opts: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  const key = `basic|${color}|${JSON.stringify(opts)}`;
  let m = matCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, ...opts });
    matCache.set(key, m);
  }
  return m;
}

const sphere = (r: number, w = 14, h = 10) => geo(`s${r}|${w}|${h}`, () => new THREE.SphereGeometry(r, w, h));
const cone = (r: number, h: number, s = 6) => geo(`c${r}|${h}|${s}`, () => new THREE.ConeGeometry(r, h, s));
const cyl = (rt: number, rb: number, h: number, s = 6) => geo(`y${rt}|${rb}|${h}|${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));

function mesh(g: THREE.BufferGeometry, m: THREE.Material, shadow = true): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.castShadow = shadow;
  return o;
}

export function proceduralTemplate(id: ModelId, stage = 0): THREE.Object3D {
  const key = `${id}|${isStarter(id) ? stage : 0}`;
  let t = templateCache.get(key);
  if (!t) {
    t = mergeStatic(isStarter(id) ? buildStarter(id, stage) : buildEnemy(id));
    templateCache.set(key, t);
  }
  return t;
}

/**
 * Bake every non-animated mesh of a template into one mesh per material, so a
 * horde of procedural enemies costs a handful of draw calls each instead of a
 * dozen. Animated parts (named groups: tail, wings) are kept as they are.
 */
function mergeStatic(group: THREE.Group): THREE.Group {
  group.updateMatrixWorld(true);
  const animated = new Set<THREE.Object3D>();
  group.children.forEach((c) => {
    if (c.name) c.traverse((o) => animated.add(o));
  });
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; shadow: boolean }>();
  const remove: THREE.Object3D[] = [];
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || animated.has(m) || Array.isArray(m.material)) return;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    let b = buckets.get(m.material);
    if (!b) buckets.set(m.material, (b = { geos: [], shadow: false }));
    b.geos.push(g);
    b.shadow ||= m.castShadow;
    remove.push(m);
  });
  for (const m of remove) m.removeFromParent();
  for (const [material, b] of buckets) {
    const merged = mergeGeometries(b.geos, false);
    b.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = b.shadow;
    group.add(mesh);
  }
  return group;
}

/**
 * Stand-in for Meshy when meshy.glb is missing: white-and-gold dress, dark hair in two buns,
 * bare arms with gold bands, black stockings. Bare-handed — there is nothing in either hand.
 */
function buildStarter(_id: CreatureId, stage: number): THREE.Group {
  const g = new THREE.Group();
  const white = mat(0xf4efe2, { roughness: 0.6 });
  const gold = mat(0xe9c46a, { roughness: 0.35, metalness: 0.5, emissive: 0xe9c46a, emissiveIntensity: 0.12 + stage * 0.14 });
  const skin = mat(0xf2c9a8, { roughness: 0.7 });
  const hair = mat(0x1d1a22, { roughness: 0.5 });
  const black = mat(0x15141a, { roughness: 0.6 });

  for (const s of [-1, 1]) {
    const leg = mesh(cyl(0.085, 0.07, 0.8, 8), black);
    leg.position.set(s * 0.11, 0.42, 0);
    g.add(leg);
    const shoe = mesh(sphere(0.09, 8, 6), black);
    shoe.scale.set(0.9, 0.5, 1.6);
    shoe.position.set(s * 0.11, 0.045, 0.05);
    g.add(shoe);
    const arm = mesh(cyl(0.05, 0.045, 0.62, 8), skin);
    arm.position.set(s * 0.3, 1.13, 0);
    arm.rotation.z = s * 0.16;
    g.add(arm);
    const band = mesh(cyl(0.062, 0.062, 0.07, 10), gold, false);
    band.position.set(s * 0.275, 1.3, 0);
    band.rotation.z = s * 0.16;
    g.add(band);
    const bun = mesh(sphere(0.105, 10, 8), hair);
    bun.position.set(s * 0.15, 1.82, -0.03);
    g.add(bun);
    const pin = mesh(sphere(0.035, 6, 6), gold, false);
    pin.position.set(s * 0.2, 1.9, -0.03);
    g.add(pin);
  }
  const skirt = mesh(cyl(0.2, 0.4, 0.62, 12), white);
  skirt.position.y = 0.86;
  g.add(skirt);
  const hem = mesh(cyl(0.405, 0.41, 0.05, 12), gold, false);
  hem.position.y = 0.57;
  g.add(hem);
  const torso = mesh(cyl(0.17, 0.2, 0.42, 12), white);
  torso.position.y = 1.32;
  g.add(torso);
  const sash = mesh(cyl(0.205, 0.205, 0.07, 12), gold, false);
  sash.position.y = 1.14;
  g.add(sash);
  const collar = mesh(cyl(0.085, 0.11, 0.1, 10), gold, false);
  collar.position.y = 1.55;
  g.add(collar);
  const head = mesh(sphere(0.15, 14, 12), skin);
  head.position.y = 1.7;
  g.add(head);
  const cap = mesh(sphere(0.158, 14, 10), hair);
  cap.scale.set(1, 0.92, 1);
  cap.position.set(0, 1.725, -0.025);
  g.add(cap);
  const back = mesh(cyl(0.11, 0.06, 0.7, 8), hair);
  back.position.set(0, 1.33, -0.14);
  g.add(back);
  return g;
}

function buildEnemy(kind: Exclude<ModelId, CreatureId>): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'boss') {
    // Thornmaw: vines and roots wound into a beast about 5 tall. The glowing core sits in the chest;
    // the vine shell (a named part, so it can be taken off) covers it until fire breaks it.
    const bark = mat(0x4a3a26, { roughness: 1 });
    const vine = mat(0x3f6b2a, { roughness: 0.9 });
    const thorn = mat(0xd9c27a, { roughness: 0.6 });
    for (const s of [-1, 1]) {
      const leg = mesh(cyl(0.5, 0.75, 1.9, 7), bark);
      leg.position.set(s * 1.05, 0.95, -0.1);
      leg.rotation.z = s * -0.12;
      g.add(leg);
      const arm = mesh(cyl(0.3, 0.5, 2.6, 6), bark);
      arm.position.set(s * 2.0, 2.5, 0.35);
      arm.rotation.z = s * 0.5;
      g.add(arm);
      const claw = mesh(cone(0.42, 1.1, 5), thorn);
      claw.position.set(s * 2.65, 1.25, 0.5);
      claw.rotation.z = Math.PI;
      g.add(claw);
      const eye = mesh(sphere(0.2, 8, 8), basic(0xffe08a), false);
      eye.position.set(s * 0.42, 4.25, 0.92);
      g.add(eye);
      const horn = mesh(cone(0.22, 1.0, 5), thorn);
      horn.position.set(s * 0.62, 4.85, 0.1);
      horn.rotation.z = s * -0.45;
      g.add(horn);
    }
    const trunk = mesh(cyl(1.15, 1.45, 2.5, 9), bark);
    trunk.position.y = 2.75;
    g.add(trunk);
    const head = mesh(sphere(0.95, 10, 8), bark);
    head.scale.set(1, 0.85, 1.05);
    head.position.set(0, 4.2, 0.25);
    g.add(head);
    const jaw = mesh(sphere(0.7, 10, 6), mat(0x2a1d12, { roughness: 1 }));
    jaw.scale.set(1.05, 0.4, 0.9);
    jaw.position.set(0, 3.75, 0.75);
    g.add(jaw);
    for (let i = 0; i < 6; i++) {
      const t = mesh(cone(0.09, 0.3, 4), thorn, false);
      t.position.set(-0.5 + i * 0.2, 3.92, 1.28);
      t.rotation.x = Math.PI;
      g.add(t);
    }
    const core = new THREE.Group();
    core.name = 'core';
    const heart = mesh(sphere(0.62, 14, 12), mat(0xff7a3a, { emissive: 0xff5a1a, emissiveIntensity: 1.4, roughness: 0.3 }), false);
    heart.position.set(0, 2.85, 1.02);
    core.add(heart);
    g.add(core);
    const shell = new THREE.Group();
    shell.name = 'shell';
    for (let i = 0; i < 7; i++) {
      const hoop = mesh(new THREE.TorusGeometry(1.42 - Math.abs(i - 3) * 0.07, 0.17, 6, 16), vine);
      hoop.position.set(0, 1.75 + i * 0.36, 0.08);
      hoop.rotation.set(Math.PI / 2 + Math.sin(i * 1.7) * 0.24, 0, Math.cos(i * 2.3) * 0.24);
      shell.add(hoop);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const sp = mesh(cone(0.14, 0.6, 5), thorn);
      sp.position.set(Math.sin(a) * 1.55, 2.2 + (i % 3) * 0.7, Math.cos(a) * 1.55 + 0.08);
      sp.rotation.set(Math.cos(a) * 1.4, 0, -Math.sin(a) * 1.4);
      shell.add(sp);
    }
    const plate = mesh(sphere(0.86, 10, 8), vine);
    plate.scale.set(1, 1, 0.5);
    plate.position.set(0, 2.85, 1.1);
    shell.add(plate);
    g.add(shell);
  } else if (kind === 'vine') {
    // The Vine Creeper's stand-in (until the mossback guardian, vine.glb, is loaded): a knot of vines on a root bulb.
    const stem = mat(0x4f8a34, { roughness: 0.85 });
    const dark = mat(0x35602a, { roughness: 0.9 });
    const bulb = mesh(sphere(0.55, 10, 8), dark);
    bulb.scale.set(1, 0.7, 1);
    bulb.position.y = 0.4;
    g.add(bulb);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const whip = mesh(cyl(0.05, 0.12, 1.25, 5), stem);
      whip.position.set(Math.cos(a) * 0.32, 1.0, Math.sin(a) * 0.32);
      whip.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
      g.add(whip);
      const leaf = mesh(cone(0.13, 0.36, 4), mat(0x8fd45a, { roughness: 0.8 }), false);
      leaf.position.set(Math.cos(a) * 0.62, 1.58, Math.sin(a) * 0.62);
      leaf.rotation.set(Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1);
      g.add(leaf);
    }
    const bud = mesh(sphere(0.3, 10, 8), mat(0xb5462f, { roughness: 0.6 }));
    bud.position.set(0, 0.95, 0.2);
    g.add(bud);
    for (const s of [-1, 1]) {
      const eye = mesh(sphere(0.07, 6, 6), basic(0xfff3a0), false);
      eye.position.set(s * 0.13, 1.0, 0.47);
      g.add(eye);
    }
  } else if (kind === 'spark') {
    // The Spark Wisp's stand-in (until the sunwing sprite, spark.glb, is loaded): a small, quick knot of lightning.
    const glow = mat(0xe9dcff, { emissive: 0xc9a2ff, emissiveIntensity: 1.3, roughness: 0.3 });
    const body = mesh(new THREE.OctahedronGeometry(0.42, 0), glow, false);
    body.position.y = 0.75;
    g.add(body);
    const bolt = mat(0xffe36b, { emissive: 0xffd43b, emissiveIntensity: 1.2, roughness: 0.4 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const arc = mesh(cone(0.07, 0.5, 4), bolt, false);
      arc.position.set(Math.cos(a) * 0.5, 0.75 + (i % 2 ? 0.2 : -0.2), Math.sin(a) * 0.5);
      arc.rotation.set(Math.sin(a) * 1.5, 0, -Math.cos(a) * 1.5);
      g.add(arc);
    }
    for (const s of [-1, 1]) {
      const eye = mesh(sphere(0.06, 6, 6), basic(0x2a1d4a), false);
      eye.position.set(s * 0.13, 0.82, 0.3);
      g.add(eye);
    }
  } else if (kind === 'beetle') {
    const shell = mat(0x292524, { roughness: 0.6 });
    const bb = mesh(sphere(0.65, 12, 10), shell);
    bb.scale.set(1, 0.6, 1.25);
    bb.position.y = 0.55;
    g.add(bb);
    const stripe = mesh(cyl(0.02, 0.02, 1.5), mat(0x57534e), false);
    stripe.rotation.x = Math.PI / 2;
    stripe.position.set(0, 0.95, 0);
    g.add(stripe);
    const horn = mesh(cone(0.14, 0.55), mat(0xd6d3d1));
    horn.position.set(0, 0.75, 0.75);
    horn.rotation.x = 0.7;
    g.add(horn);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const leg = mesh(cyl(0.04, 0.04, 0.5), shell, false);
        leg.position.set(s * 0.6, 0.25, -0.35 + k * 0.35);
        leg.rotation.z = s * 0.9;
        g.add(leg);
      }
      const eye = mesh(sphere(0.07, 6, 6), basic(0xfacc15), false);
      eye.position.set(s * 0.2, 0.7, 0.72);
      g.add(eye);
    }
  } else if (kind === 'wasp') {
    const amber = mat(0xa16207, { roughness: 0.55 });
    const wb = mesh(sphere(0.5, 12, 10), amber);
    wb.scale.set(0.9, 0.9, 1.3);
    wb.position.y = 0.95;
    g.add(wb);
    const band = mesh(sphere(0.47, 12, 6), mat(0x1c1917));
    band.scale.set(0.92, 0.92, 0.35);
    band.position.set(0, 0.95, -0.2);
    g.add(band);
    const sting = mesh(cone(0.12, 0.45), mat(0x1c1917));
    sting.position.set(0, 0.85, -0.75);
    sting.rotation.x = -Math.PI / 2;
    g.add(sting);
    const wingMat = basic(0xffffff, { transparent: true, opacity: 0.65, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.name = s < 0 ? 'wingL' : 'wingR';
      pivot.position.set(s * 0.2, 1.3, 0);
      const w = mesh(sphere(0.38, 8, 6), wingMat, false);
      w.scale.set(1, 0.25, 0.6);
      w.position.x = s * 0.35;
      pivot.add(w);
      g.add(pivot);
      const eye = mesh(sphere(0.1, 6, 6), basic(0x111111), false);
      eye.position.set(s * 0.2, 1.05, 0.55);
      g.add(eye);
    }
  } else if (kind === 'jelly') {
    const goo = mat(0xf472b6, { roughness: 0.3, transparent: true, opacity: 0.9 });
    for (const s of [-1, 1]) {
      const lobe = mesh(sphere(0.6, 14, 10), goo);
      lobe.scale.set(1, 0.8, 1);
      lobe.position.set(s * 0.42, 0.5, 0);
      g.add(lobe);
      const eye = mesh(sphere(0.09, 8, 8), basic(0x111111), false);
      eye.position.set(s * 0.42, 0.66, 0.5);
      g.add(eye);
    }
    const top = mesh(sphere(0.42, 12, 8), goo);
    top.position.set(0, 0.95, 0);
    g.add(top);
  } else if (kind === 'spitter') {
    const bulb = mesh(sphere(0.6, 12, 10), mat(0x4d7c0f, { roughness: 0.6 }));
    bulb.scale.set(1, 1.1, 1);
    bulb.position.y = 0.65;
    g.add(bulb);
    const snout = mesh(cyl(0.2, 0.28, 0.7, 8), mat(0x7e22ce, { roughness: 0.5 }));
    snout.rotation.x = Math.PI / 2 - 0.3;
    snout.position.set(0, 0.95, 0.6);
    g.add(snout);
    const mouth = mesh(sphere(0.18, 8, 6), mat(0xc084fc, { emissive: 0x9333ea, emissiveIntensity: 0.9 }), false);
    mouth.position.set(0, 1.06, 0.92);
    g.add(mouth);
    const petal = mat(0xa21caf, { roughness: 0.6 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const p = mesh(cone(0.2, 0.6), petal);
      p.position.set(Math.cos(a) * 0.5, 1.25, Math.sin(a) * 0.5 - 0.1);
      p.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
      g.add(p);
    }
    for (const s of [-1, 1]) {
      const eye = mesh(sphere(0.08, 6, 6), basic(0xfde047), false);
      eye.position.set(s * 0.3, 0.8, 0.5);
      g.add(eye);
    }
  } else if (kind === 'charger') {
    const hide = mat(0x5b3a1e, { roughness: 0.8 });
    const body = mesh(sphere(0.7, 12, 10), hide);
    body.scale.set(0.95, 0.85, 1.4);
    body.position.y = 0.75;
    g.add(body);
    const head = mesh(sphere(0.45, 10, 8), hide);
    head.position.set(0, 0.7, 0.95);
    g.add(head);
    const snout = mesh(cyl(0.2, 0.24, 0.3, 8), mat(0xd6a57a));
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.62, 1.4);
    g.add(snout);
    const thorn = mat(0x166534);
    for (let i = 0; i < 4; i++) {
      const spine = mesh(cone(0.14, 0.5), thorn);
      spine.position.set(0, 1.4, 0.5 - i * 0.4);
      spine.rotation.x = -0.4;
      g.add(spine);
    }
    for (const s of [-1, 1]) {
      const tusk = mesh(cone(0.08, 0.45), mat(0xfef3c7));
      tusk.position.set(s * 0.26, 0.6, 1.38);
      tusk.rotation.set(-0.9, 0, -s * 0.3);
      g.add(tusk);
      const eye = mesh(sphere(0.07, 6, 6), basic(0xff3b3b), false);
      eye.position.set(s * 0.24, 0.9, 1.3);
      g.add(eye);
      for (const z of [-0.5, 0.5]) {
        const leg = mesh(cyl(0.12, 0.1, 0.5), hide, false);
        leg.position.set(s * 0.42, 0.25, z);
        g.add(leg);
      }
    }
  } else if (kind === 'golem' || kind === 'rockgolem' || kind === 'rockthrower') {
    const stone = mat(0x78716c, { roughness: 0.95 });
    const moss = mat(0x3f6212, { roughness: 0.9 });
    const torso = mesh(sphere(1.15, 6, 5), stone);
    torso.scale.set(1, 1.05, 0.9);
    torso.position.y = 1.5;
    g.add(torso);
    const head = mesh(sphere(0.55, 6, 5), stone);
    head.position.set(0, 2.85, 0.15);
    g.add(head);
    const cap = mesh(sphere(0.5, 8, 5), moss);
    cap.scale.set(1.1, 0.5, 1.1);
    cap.position.set(0, 3.2, 0.1);
    g.add(cap);
    const patch = mesh(sphere(0.6, 8, 5), moss);
    patch.scale.set(1.2, 0.4, 1);
    patch.position.set(0.3, 2.35, -0.2);
    g.add(patch);
    for (const s of [-1, 1]) {
      const arm = mesh(sphere(0.5, 6, 5), stone);
      arm.scale.set(0.8, 1.5, 0.8);
      arm.position.set(s * 1.35, 1.35, 0.1);
      g.add(arm);
      const leg = mesh(sphere(0.5, 6, 5), stone);
      leg.position.set(s * 0.55, 0.4, 0);
      g.add(leg);
      const eye = mesh(sphere(0.1, 6, 6), basic(0x86efac), false);
      eye.position.set(s * 0.2, 2.9, 0.62);
      g.add(eye);
    }
  } else if (kind === 'target') {
    // The practice target's stand-in (until yard/dummy.glb is loaded): a post with a round straw board.
    const wood = mat(0x7a5a38, { roughness: 1 });
    const post = mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.9, 8), wood);
    post.position.y = 0.95;
    g.add(post);
    const board = mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.12, 20), mat(0xd8c08a, { roughness: 1 }));
    board.rotation.x = Math.PI / 2;
    board.position.set(0, 1.45, 0.1);
    g.add(board);
    const eye = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.13, 16), mat(0xb3261e, { roughness: 0.9 }));
    eye.rotation.x = Math.PI / 2;
    eye.position.set(0, 1.45, 0.11);
    g.add(eye);
  } else {
    const goo = mat(0x65a30d, { roughness: 0.35, transparent: true, opacity: 0.92 });
    const sb = mesh(sphere(0.62, 14, 10), goo);
    sb.scale.set(1, 0.72, 1);
    sb.position.y = 0.48;
    g.add(sb);
    for (const s of [-1, 1]) {
      const eye = mesh(sphere(0.09, 8, 8), basic(0x111111), false);
      eye.position.set(s * 0.2, 0.62, 0.52);
      g.add(eye);
    }
  }
  return g;
}
