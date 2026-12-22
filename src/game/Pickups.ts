import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { DEATH, DUMPLING, STREAK, XP } from './data';
import type { Game } from './Game';

interface Gem {
  mesh: THREE.Object3D;
  value: number;
  spin: number;
  pulled: boolean;
  /** Popping out of where a monster died: from there, how far into the pop (seconds); not taken until it lands. */
  pop?: { x: number; z: number; t: number };
}

/**
 * The XP gem (2026-12-20, "after monster dead, make the exp gem smaller, and looks better"; it was a flat-shaded
 * octahedron 0.64 m tall, at 0.65 m): a slim six-sided crystal about 0.3 m tall, longer below than above, of a clear
 * tinted shell with a bright core glowing through it and a soft halo, hovering low and bobbing a little. By its worth:
 * aqua, emerald, amber (and a little bigger).
 */
const GEM = { radius: 0.085, top: 0.11, bottom: 0.19, sides: 6, core: 0.55, halo: 0.55, hover: 0.42, bob: 0.05, tilt: 0.22 };
const gemGeo = new THREE.LatheGeometry([new THREE.Vector2(0, -GEM.bottom), new THREE.Vector2(GEM.radius, 0), new THREE.Vector2(0, GEM.top)], GEM.sides);
const gemHaloMap = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.7)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const gemLook = (shell: number, glow: number, core: number, size: number) => ({
  size,
  shell: new THREE.MeshStandardMaterial({ color: shell, emissive: glow, emissiveIntensity: 0.3, roughness: 0.14, metalness: 0.35, transparent: true, opacity: 0.84, flatShading: true }),
  core: new THREE.MeshBasicMaterial({ color: core }),
  halo: new THREE.SpriteMaterial({ map: gemHaloMap, color: glow, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
});
// (shell, glow, core: the core a lighter tint of the stone's colour, not white, so the colour holds)
const gemLooks = {
  small: gemLook(0x48d6ff, 0x1fb8ff, 0x9cefff, 1),
  mid: gemLook(0x4fe89a, 0x18c26a, 0xa8ffd0, 1.15),
  big: gemLook(0xffc44d, 0xff9a12, 0xffe08a, 1.35),
};

/** One gem: its shell, the core inside it, and its halo. */
function makeGem(look: (typeof gemLooks)[keyof typeof gemLooks]): THREE.Group {
  const group = new THREE.Group();
  const core = new THREE.Mesh(gemGeo, look.core);
  core.scale.setScalar(GEM.core);
  core.castShadow = true;
  const shell = new THREE.Mesh(gemGeo, look.shell);
  shell.renderOrder = 1;
  const halo = new THREE.Sprite(look.halo);
  halo.scale.setScalar(GEM.halo);
  // (the crystal leans a little, so as it turns its facets catch the light one after another)
  const lean = new THREE.Group();
  lean.rotation.z = GEM.tilt;
  lean.add(core, shell);
  group.add(lean, halo);
  return group;
}

/** One of the dumpling collection lying in wait: touch it for a buff at random (DUMPLING; `kind` indexes DUMPLING.kinds). */
interface Dumpling {
  holder: THREE.Group;
  base: number;
  phase: number;
  kind: number;
}

/** Each kind's model, loaded once. Until it is (or if it cannot be), a plain ball of its colour stands in. */
const dumplingModels = new Map<number, THREE.Object3D>();
const dumplingAsked = new Set<number>();
const standIns = DUMPLING.kinds.map((k) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 12), new THREE.MeshStandardMaterial({ color: k.standIn, emissive: k.glow, emissiveIntensity: 0.5, roughness: 0.35 }));
  m.position.y = 0.5;
  return m;
});

/** A soft round glow, drawn behind each dumpling so it is seen in the evening wood (no light: lights cost every surface); one per kind, in its colour. */
const haloMats = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(c);
  return DUMPLING.kinds.map((k) => new THREE.SpriteMaterial({ map, color: k.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
})();

/** Put `model` (and the halo) in a dumpling's holder, in place of whatever was there. */
function refill(holder: THREE.Group, model: THREE.Object3D, kind: number): void {
  holder.clear();
  const body = model.clone();
  body.scale.setScalar(DUMPLING.size);
  holder.add(body);
  const halo = new THREE.Sprite(haloMats[kind]);
  halo.scale.setScalar(DUMPLING.size * 2.6);
  halo.position.y = DUMPLING.size * 0.5;
  holder.add(halo);
}

/** XP gems, the rainbow dumplings, magnet pull and the kill-streak counter. */
export class Pickups {
  readonly gems: Gem[] = [];
  readonly dumplings: Dumpling[] = [];
  /** Total gem value collected this run. */
  collected = 0;
  streak = 0;
  bestStreak = 0;
  /** Seconds left before the streak resets. */
  streakTimer = 0;

  constructor(private readonly game: Game) {}

  reset(): void {
    for (const g of this.gems) g.mesh.removeFromParent();
    this.gems.length = 0;
    for (const d of this.dumplings) d.holder.removeFromParent();
    this.dumplings.length = 0;
    this.collected = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.streakTimer = 0;
  }

  /** A gem at (x, z); with `from`, it pops out of there (where a monster died) and lands at (x, z). */
  spawnGem(x: number, z: number, value: number, from?: { x: number; z: number }): void {
    if (this.gems.length >= XP.maxGems) {
      // Too many on the floor: fold this value into the oldest gem instead of adding another mesh.
      this.gems[0].value += value;
      return;
    }
    const look = value >= 3 ? gemLooks.big : value >= 2 ? gemLooks.mid : gemLooks.small;
    const mesh = makeGem(look);
    mesh.scale.setScalar(look.size);
    // Gems rest on the ground wherever it is, not at a fixed height.
    const base = this.game.groundAt(x, z);
    mesh.userData.base = base;
    mesh.position.set(x, base + GEM.hover, z);
    this.game.scene.add(mesh);
    const gem: Gem = { mesh, value, spin: Math.random() * 6, pulled: false };
    if (from) {
      gem.pop = { x: from.x, z: from.z, t: 0 };
      mesh.position.set(from.x, base + 0.4, from.z);
      mesh.scale.multiplyScalar(0.2);
      mesh.userData.size = look.size;
      mesh.userData.to = [x, z];
    }
    this.gems.push(gem);
  }

  /** Set one of the dumpling collection down at (x, z): `kind` indexes DUMPLING.kinds. */
  spawnDumpling(x: number, z: number, kind = 0): void {
    const K = DUMPLING.kinds[kind];
    const holder = new THREE.Group();
    holder.name = 'pickup:dumpling';
    refill(holder, dumplingModels.get(kind) ?? standIns[kind], kind);
    if (!dumplingModels.has(kind) && !dumplingAsked.has(kind)) {
      dumplingAsked.add(kind);
      const draco = new DRACOLoader().setDecoderPath('./draco/');
      new GLTFLoader()
        .setDRACOLoader(draco)
        .loadAsync(K.file)
        .then((gltf) => {
          gltf.scene.traverse((o) => {
            const mesh = o as THREE.Mesh;
            const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
            if (!mat?.isMeshStandardMaterial) return;
            // (no environment map in the scene: a metal reads black)
            mat.metalness = 0;
            mat.metalnessMap = null;
            mesh.castShadow = true;
          });
          dumplingModels.set(kind, gltf.scene);
          // (every one of its kind set down so far, this one among them)
          for (const d of this.dumplings) if (d.kind === kind) refill(d.holder, gltf.scene, kind);
        })
        .catch((err: Error) => console.warn(`[scene] the ${K.name} could not be loaded (${err.message}) — a plain ball stands in.`))
        .finally(() => draco.dispose());
    }
    const base = this.game.groundAt(x, z);
    holder.position.set(x, base + DUMPLING.hover, z);
    this.game.scene.add(holder);
    this.dumplings.push({ holder, base, phase: Math.random() * 6, kind });
  }

  /** Take away every dumpling lying on the ground. Returns how many there were. */
  clearDumplings(): number {
    const n = this.dumplings.length;
    for (const d of this.dumplings) d.holder.removeFromParent();
    this.dumplings.length = 0;
    return n;
  }

  /** A kill extends the streak; it decays once kills stop chaining. */
  registerKill(): void {
    this.streak++;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.streakTimer = STREAK.window;
  }

  update(dt: number, time: number): void {
    const player = this.game.player!;
    if (this.streakTimer > 0) {
      this.streakTimer -= dt;
      if (this.streakTimer <= 0) this.streak = 0;
    }

    for (let i = this.dumplings.length - 1; i >= 0; i--) {
      const d = this.dumplings[i];
      const h = d.holder;
      h.rotation.y += dt * DUMPLING.spin;
      h.position.y = d.base + DUMPLING.hover + Math.sin(time * 2.2 + d.phase) * DUMPLING.bob;
      if (Math.hypot(player.pos.x - h.position.x, player.pos.z - h.position.z) < DUMPLING.reach) {
        h.removeFromParent();
        this.dumplings.splice(i, 1);
        this.game.pixelFx.spawn('collectBig', h.position.clone().setY(d.base));
        this.game.onDumplingTaken(d.kind);
      }
    }

    for (let i = this.gems.length - 1; i >= 0; i--) {
      const g = this.gems[i];
      const m = g.mesh;
      m.rotation.y += dt * 3;
      if (g.pop) {
        // up and out of where the monster was, in an arc, growing to its size, down where it lands
        g.pop.t += dt;
        const u = Math.min(1, g.pop.t / DEATH.popSeconds);
        const [tx, tz] = m.userData.to as [number, number];
        const base = m.userData.base as number;
        m.position.set(g.pop.x + (tx - g.pop.x) * u, base + GEM.hover - 0.2 + 0.2 * u + DEATH.pop * 4 * u * (1 - u), g.pop.z + (tz - g.pop.z) * u);
        m.scale.setScalar((m.userData.size as number) * (0.2 + 0.8 * Math.min(1, u * 1.6)));
        if (u >= 1) g.pop = undefined;
        continue;
      }
      m.position.y = (m.userData.base as number) + GEM.hover + Math.sin(time * 4 + g.spin) * GEM.bob;
      const dx = player.pos.x - m.position.x;
      const dz = player.pos.z - m.position.z;
      const d = Math.hypot(dx, dz);
      if (d < player.magnet || g.pulled) {
        // Once caught by the magnet a gem keeps coming, and speeds up as it closes in.
        g.pulled = true;
        const speed = XP.magnetPullSpeed + Math.max(0, 6 - d) * 2;
        const step = Math.min(d, speed * dt);
        m.position.x += (dx / (d || 1)) * step;
        m.position.z += (dz / (d || 1)) * step;
      }
      if (d < XP.pickupRadius) {
        m.removeFromParent();
        this.gems.splice(i, 1);
        this.collected += g.value;
        this.game.pixelFx.spawn(g.value >= 3 ? 'collectBig' : 'collect', m.position.clone().setY(0));
        this.game.onGemCollected(g.value);
        if (this.game.state !== 'playing') return;
      }
    }
  }
}
