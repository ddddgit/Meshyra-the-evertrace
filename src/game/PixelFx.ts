import * as THREE from 'three';
import { PAL, clearFrame, composite, createFrame, createFx } from '../vendor/pixelfx/core/index.js';
import * as starFall from '../vendor/pixelfx/fx/arcane/star-fall.js';
import * as healAoe from '../vendor/pixelfx/fx/holy/heal-aoe.js';
import * as snowflakeBurst from '../vendor/pixelfx/fx/ice/snowflake-burst.js';
import * as bluntHit from '../vendor/pixelfx/fx/impacts/blunt-hit.js';
import * as lightningStrike from '../vendor/pixelfx/fx/lightning/lightning-strike.js';
import * as zapHit from '../vendor/pixelfx/fx/lightning/zap-hit.js';
import * as earthSpike from '../vendor/pixelfx/fx/nature/earth-spike.js';
import * as toxicPuddle from '../vendor/pixelfx/fx/nature/toxic-puddle.js';
import * as fireball from '../vendor/pixelfx/fx/fire/fireball.js';
import * as iceLance from '../vendor/pixelfx/fx/ice/ice-lance.js';
import * as bulletTracer from '../vendor/pixelfx/fx/projectiles/bullet-tracer.js';
import * as energyDisc from '../vendor/pixelfx/fx/projectiles/energy-disc.js';
import * as laserBolt from '../vendor/pixelfx/fx/projectiles/laser-bolt.js';
import * as plasmaShot from '../vendor/pixelfx/fx/projectiles/plasma-shot.js';
import * as manaBurst from '../vendor/pixelfx/fx/arcane/mana-burst.js';
import * as implosion from '../vendor/pixelfx/fx/explosions/implosion.js';
import * as plasmaExplosion from '../vendor/pixelfx/fx/explosions/plasma-explosion.js';
import * as holyPillar from '../vendor/pixelfx/fx/holy/holy-pillar.js';
import * as critHit from '../vendor/pixelfx/fx/impacts/crit-hit.js';
import * as hitSpark from '../vendor/pixelfx/fx/impacts/hit-spark.js';
import * as collectBurst from '../vendor/pixelfx/fx/pickups/collect-burst.js';
import * as poof from '../vendor/pixelfx/fx/spawn/poof.js';
import * as spawnPortal from '../vendor/pixelfx/fx/spawn/spawn-portal.js';
import type { BulletFx, ElementType, StarterDef } from './data';

/**
 * Pixel art VFX from the pixelfx library (src/vendor/pixelfx), played live on a
 * pixelated 2D overlay canvas above the 3D scene. Each effect is anchored to a
 * world position and re-projected every frame, so it stays put as the camera
 * turns. Effects only advance while the run simulates, so they freeze on pause.
 */

type Frame = ReturnType<typeof createFrame>;

interface FxInstance {
  options: Record<string, unknown>;
  update(dt: number): void;
  draw(frame: Frame, layer?: 'back' | 'front'): void;
  done(): boolean;
  stop(): void;
}

type FxModule = Parameters<typeof createFx>[0];

export type FxKind = 'hit' | 'crit' | 'poof' | 'collect' | 'collectBig' | 'shockwave' | 'ultimate' | 'evolve' | 'bossSpawn' | 'bossDeath'
  | 'spike' | 'frost' | 'starfall' | 'bloom' | 'mist' | 'thunder' | 'zap' | 'hurt';

interface FxDef {
  mod: FxModule;
  options?: Record<string, unknown>;
  /** Max live at once; extra spawns are dropped so a busy fight stays readable and cheap. */
  cap: number;
  /** Skip a new one this close (world units) to a live one of the same kind, so clouds don't stack into a blob. */
  spacing?: number;
}

const EFFECTS: Record<FxKind, FxDef> = {
  hit: { mod: hitSpark, cap: 16 },
  crit: { mod: critHit, cap: 6 },
  poof: { mod: poof, cap: 4, spacing: 4 },
  collect: { mod: collectBurst, options: { palette: PAL.ice }, cap: 6 },
  collectBig: { mod: collectBurst, options: { palette: PAL.gold }, cap: 6 },
  shockwave: { mod: plasmaExplosion, options: { palette: PAL.fire, accent: PAL.ember }, cap: 2 },
  ultimate: { mod: manaBurst, options: { palette: PAL.gold }, cap: 2 },
  evolve: { mod: holyPillar, cap: 1 },
  bossSpawn: { mod: spawnPortal, cap: 2 },
  bossDeath: { mod: implosion, options: { palette: PAL.poison }, cap: 2 },
  spike: { mod: earthSpike, cap: 3 },
  frost: { mod: snowflakeBurst, cap: 2 },
  starfall: { mod: starFall, cap: 2 },
  bloom: { mod: healAoe, cap: 1 },
  mist: { mod: toxicPuddle, cap: 2 },
  thunder: { mod: lightningStrike, cap: 2 },
  zap: { mod: zapHit, cap: 6 },
  hurt: { mod: bluntHit, cap: 1 },
};

/** Flying-right projectile loops used as bullet sprites. */
const BULLETS: Record<BulletFx, FxModule> = {
  fireball,
  plasma: plasmaShot,
  disc: energyDisc,
  laser: laserBolt,
  lance: iceLance,
  tracer: bulletTracer,
};

/** A basic-attack shot drawn with the bullet sprite. `pos` and `vel` are live vectors owned by Combat. */
export interface Bullet {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
}

/** Hit sparks take the starter's element. */
const HIT_PALETTE: Record<ElementType, string[] | undefined> = {
  ARCANE: PAL.gold,
  FIRE: undefined, // hit-spark's own ramp is already fire
  WATER: PAL.water,
  GRASS: PAL.leaf,
  ELECTRIC: PAL.electric,
  ROCK: PAL.earth,
  SHADOW: PAL.arcane,
};

interface Live {
  kind: FxKind;
  fx: FxInstance;
  /** World point the effect's origin sits on. Pass a live vector (e.g. player.pos) to follow it. */
  anchor: THREE.Vector3;
  /** Looping effects fade out after this many seconds. */
  life: number;
}

export interface SpawnOptions {
  /** Follow this vector instead of staying where it started. */
  follow?: THREE.Vector3;
  /** Seconds before a looping effect fades out. */
  life?: number;
  /** Face left (directional effects face right by default). */
  flip?: boolean;
  /** Override effect options (palette, seed, ...). */
  options?: Record<string, unknown>;
}

export class PixelFx {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private frame!: Frame;
  private image!: ImageData;
  /** Screen pixels per art pixel. */
  private scale = 2;
  private readonly live: Live[] = [];
  private readonly counts = new Map<FxKind, number>();
  private readonly ndc = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private dirty = false;
  private readonly bullets: Bullet[] = [];
  private bulletFx: FxInstance | null = null;
  private bulletFrame: Frame | null = null;
  private bulletImage: ImageData | null = null;
  private bulletCanvas: HTMLCanvasElement | null = null;
  private bulletOrigin: [number, number] = [0, 0];
  private readonly ahead = new THREE.Vector3();
  private seed = 1;
  element: ElementType = 'FIRE';

  constructor(root: HTMLElement, private readonly camera: THREE.Camera) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'pixelFx';
    root.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Choose the bullet look for this run (the starter's own effect and colours). */
  setBullet(def: StarterDef): void {
    const mod = BULLETS[def.basic.bullet.fx];
    const meta = (mod as { meta: { size: [number, number]; origin: [number, number] } }).meta;
    const pal = def.basic.bullet.palette;
    this.bulletOrigin = meta.origin;
    this.bulletFx = createFx(mod, { x: meta.origin[0], y: meta.origin[1], ...(pal ? { palette: PAL[pal] } : {}) }) as FxInstance;
    this.bulletFrame = createFrame(meta.size[0], meta.size[1]);
    this.bulletImage = new ImageData(meta.size[0], meta.size[1]);
    this.bulletCanvas = document.createElement('canvas');
    this.bulletCanvas.width = meta.size[0];
    this.bulletCanvas.height = meta.size[1];
    this.bullets.length = 0;
  }

  addBullet(pos: THREE.Vector3, vel: THREE.Vector3, scale: number): Bullet {
    const b = { pos, vel, scale };
    this.bullets.push(b);
    return b;
  }

  removeBullet(b: Bullet): void {
    const i = this.bullets.indexOf(b);
    if (i >= 0) this.bullets.splice(i, 1);
  }

  /** Animate the bullet effect once into its sprite, then stamp it, turned along its flight, for every shot. */
  private drawBullets(): void {
    const fx = this.bulletFx!;
    const frame = this.bulletFrame!;
    const sprite = this.bulletCanvas!;
    clearFrame(frame);
    fx.draw(frame);
    composite(frame, this.bulletImage!.data, null);
    sprite.getContext('2d')!.putImageData(this.bulletImage!, 0, 0);

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.imageSmoothingEnabled = false;
    for (const b of this.bullets) {
      this.ndc.copy(b.pos).project(this.camera);
      if (this.ndc.z > 1 || this.ndc.z < -1) continue;
      const x = (this.ndc.x * 0.5 + 0.5) * w;
      const y = (-this.ndc.y * 0.5 + 0.5) * h;
      this.ahead.copy(b.pos).addScaledVector(b.vel, 0.05).project(this.camera);
      const ax = (this.ahead.x * 0.5 + 0.5) * w;
      const ay = (-this.ahead.y * 0.5 + 0.5) * h;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(ay - y, ax - x));
      ctx.scale(b.scale, b.scale);
      ctx.drawImage(sprite, -this.bulletOrigin[0], -this.bulletOrigin[1]);
      ctx.restore();
    }
  }

  /** Spawn an effect whose origin (usually its ground point) sits on `at`. */
  spawn(kind: FxKind, at: THREE.Vector3, o: SpawnOptions = {}): void {
    const def = EFFECTS[kind];
    if ((this.counts.get(kind) ?? 0) >= def.cap) return;
    if (def.spacing && this.live.some((l) => l.kind === kind && l.anchor.distanceToSquared(at) < def.spacing! ** 2)) return;
    const options: Record<string, unknown> = { ...def.options, ...o.options, flip: !!o.flip, seed: this.nextSeed() };
    if (kind === 'hit' && HIT_PALETTE[this.element]) options.palette = HIT_PALETTE[this.element];
    const fx = createFx(def.mod, options) as FxInstance;
    this.live.push({ kind, fx, anchor: o.follow ?? at.clone(), life: o.life ?? Infinity });
    this.counts.set(kind, (this.counts.get(kind) ?? 0) + 1);
  }

  /** A hit spark facing the way the shot travelled (screen-left shots flip). */
  hit(at: THREE.Vector3, travel: THREE.Vector3, crit: boolean): void {
    this.right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.spawn(crit ? 'crit' : 'hit', at, { flip: travel.dot(this.right) < 0 });
  }

  /** Advance effects by simulated time. */
  update(dt: number): void {
    this.bulletFx?.update(dt);
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i];
      l.fx.update(dt);
      l.life -= dt;
      if (l.life <= 0) l.fx.stop();
      if (l.fx.done()) {
        this.live.splice(i, 1);
        this.counts.set(l.kind, (this.counts.get(l.kind) ?? 1) - 1);
      }
    }
  }

  /** Project, draw and composite every live effect onto the overlay. Call once per rendered frame. */
  render(): void {
    const hasBullets = this.bullets.length > 0 && !!this.bulletFx;
    if (!this.live.length) {
      if (this.dirty || hasBullets) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.dirty = hasBullets;
      if (hasBullets) this.drawBullets();
      return;
    }
    const f = this.frame;
    clearFrame(f);
    for (const l of this.live) {
      this.ndc.copy(l.anchor).project(this.camera);
      if (this.ndc.z > 1 || this.ndc.z < -1) continue; // behind the camera
      l.fx.options.x = Math.round((this.ndc.x * 0.5 + 0.5) * f.w);
      l.fx.options.y = Math.round((-this.ndc.y * 0.5 + 0.5) * f.h);
      l.fx.draw(f);
    }
    composite(f, this.image.data, null);
    this.ctx.putImageData(this.image, 0, 0);
    if (hasBullets) this.drawBullets();
    this.dirty = true;
  }

  clear(): void {
    this.bullets.length = 0;
    this.live.length = 0;
    this.counts.clear();
    this.render();
  }

  get activeCount(): number {
    return this.live.length;
  }

  private resize(): void {
    // Art pixels match the library's authoring scale to the 3D creatures (2 px at laptop size, 3 on big screens).
    this.scale = window.innerHeight > 1100 ? 3 : 2;
    const w = Math.ceil(window.innerWidth / this.scale);
    const h = Math.ceil(window.innerHeight / this.scale);
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.style.width = `${w * this.scale}px`;
    this.canvas.style.height = `${h * this.scale}px`;
    this.frame = createFrame(w, h);
    this.image = new ImageData(w, h);
    this.dirty = true;
  }

  private nextSeed(): number {
    this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff;
    return this.seed;
  }
}
