import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { CHAPTER1, ELEMENT_ALTAR, PATHS, PATH_ORDER, YARD, type PathId } from './data';
import { AltarFx } from './AltarFx';

/**
 * The five-element altar in the courtyard (ELEMENT_ALTAR): a round wooden deck with the five elements standing round
 * its edge, one per route, each route's flame burning in front of its element (RouteChoice).
 *
 * The deck is a yard model like the others (YARD.items 'altar-deck'); here its own small pieces are cut away
 * (`cutDeck`), the five elements are stood where those were, and what she walks on and bumps into is worked out.
 * Where everything stands comes from the settings alone, so the walls, the floor and the flames are there before
 * any model has loaded.
 */

export interface AltarElement {
  path: PathId;
  model: string;
  /** Where it stands (world), and its turn (its front toward the deck's middle). */
  x: number;
  z: number;
  face: number;
  /** Its flame (world, level): in front of it, toward the middle. */
  flameX: number;
  flameZ: number;
}

/** The deck's middle on the map, and its turn. */
export function altarMiddle(): { x: number; z: number; turn: number } {
  const a = YARD.items.find((i) => i.model === ELEMENT_ALTAR.deck)!;
  return { x: CHAPTER1.cabin.x + a.dx, z: CHAPTER1.cabin.z - YARD.court.north + a.dz, turn: a.turn };
}

/** A point of the deck model (its own units, x and z) on the map. */
function onMap(mx: number, mz: number): [number, number] {
  const A = altarMiddle();
  const c = Math.cos(A.turn);
  const s = Math.sin(A.turn);
  const S = ELEMENT_ALTAR.scale;
  return [A.x + (mx * c + mz * s) * S, A.z + (-mx * s + mz * c) * S];
}

/**
 * How far the bare ground at an element's foot reaches toward (x, z): `clear`, more one way and less another (a few
 * waves round, each element its own), so its edge with the grass is not a circle.
 */
function footReach(e: AltarElement, x: number, z: number): number {
  const a = Math.atan2(z - e.z, x - e.x);
  const k = PATH_ORDER.indexOf(e.path) * 1.9;
  const wave = 0.16 * Math.sin(2 * a + k) + 0.11 * Math.sin(3 * a + k * 2.3) + 0.07 * Math.sin(5 * a + k * 0.7);
  return ELEMENT_ALTAR.elements[e.path].clear * (0.92 + wave);
}

/** Is (x, z) within `pad` metres of the bare ground at an element's foot, where no grass grows (no deck only)? */
export function nearElementFoot(x: number, z: number, pad = 0): boolean {
  if (ELEMENT_ALTAR.stage) return false;
  return altarElements().some((e) => Math.hypot(x - e.x, z - e.z) < footReach(e, x, z) + pad);
}

/** How far (x, z) is from the nearest element's bare ground (negative inside); a long way off with the deck there. */
export function elementFootOut(x: number, z: number): number {
  if (ELEMENT_ALTAR.stage) return Infinity;
  let d = Infinity;
  for (const e of altarElements()) d = Math.min(d, Math.hypot(x - e.x, z - e.z) - footReach(e, x, z));
  return d;
}

/** How far out the boards reach (m): the floor. */
export function deckRadius(): number {
  return ELEMENT_ALTAR.radius * ELEMENT_ALTAR.scale;
}

let elements: AltarElement[] | null = null;

/** The five elements, in the order of PATH_ORDER (worked out once: the ground and the grass ask about them a lot). */
export function altarElements(): AltarElement[] {
  if (elements) return elements;
  const A = altarMiddle();
  // (further out without the deck: ELEMENT_ALTAR.spread)
  const k = ELEMENT_ALTAR.stage ? 1 : ELEMENT_ALTAR.spread;
  elements = PATH_ORDER.map((path) => {
    const e = ELEMENT_ALTAR.elements[path];
    const [x, z] = onMap(e.at[0] * k, e.at[1] * k);
    const dx = A.x - x;
    const dz = A.z - z;
    const d = Math.hypot(dx, dz) || 1;
    return { path, model: e.model, x, z, face: Math.atan2(dx, dz) + e.turn, flameX: x + (dx / d) * e.flame, flameZ: z + (dz / d) * e.flame };
  });
  return elements;
}

/**
 * Boards for the holes the cut leaves (some of the deck's own pieces stood on raised bases, with no boards under
 * them): for each element's place, the triangles of the deck at board height round the same distance from the
 * middle in the clear part of the deck (`donor`, its entrance), turned round the middle into that place. The boards
 * run out from the middle, so a turned copy lines up with the boards round it. Laid a hair under the boards, so
 * where boards are left the deck's own show.
 */
function boardPatch(geo: THREE.BufferGeometry, index: ArrayLike<number>): THREE.BufferGeometry | null {
  const E = ELEMENT_ALTAR;
  const pos = geo.attributes.position;
  const donor = (E.donor * Math.PI) / 180;
  const flat = E.boards + 0.012;
  const names = Object.keys(geo.attributes);
  const out: Record<string, number[]> = Object.fromEntries(names.map((n) => [n, []]));
  const v = new THREE.Vector3();
  for (const s of Object.values(E.elements)) {
    const r = Math.hypot(s.at[0], s.at[1]);
    const a = Math.atan2(s.at[1], s.at[0]);
    const dx = r * Math.cos(donor);
    const dz = r * Math.sin(donor);
    // turning by `turn` about the vertical takes the donor's angle to the element's
    const turn = donor - a;
    const c = Math.cos(turn);
    const sn = Math.sin(turn);
    for (let t = 0; t < index.length; t += 3) {
      let take = true;
      for (let k = 0; k < 3 && take; k++) {
        const i = index[t + k];
        if (pos.getY(i) > flat || Math.hypot(pos.getX(i) - dx, pos.getZ(i) - dz) > s.cut) take = false;
      }
      if (!take) continue;
      for (let k = 0; k < 3; k++) {
        const i = index[t + k];
        for (const n of names) {
          const attr = geo.attributes[n] as THREE.BufferAttribute;
          if (n === 'position' || n === 'normal' || n === 'tangent') {
            v.fromBufferAttribute(attr, i);
            const x = v.x * c + v.z * sn;
            const z = -v.x * sn + v.z * c;
            out[n].push(x, n === 'position' ? v.y - 0.003 : v.y, z);
            if (n === 'tangent') out[n].push(attr.getW(i));
          } else for (let q = 0; q < attr.itemSize; q++) out[n].push(attr.array[i * attr.itemSize + q] as number);
        }
      }
    }
  }
  if (!out.position.length) return null;
  const patch = new THREE.BufferGeometry();
  for (const n of names) {
    const attr = geo.attributes[n] as THREE.BufferAttribute;
    patch.setAttribute(n, new THREE.Float32BufferAttribute(out[n], attr.itemSize, attr.normalized));
  }
  return patch;
}

/**
 * Cut the deck model's own five small pieces away: every triangle with a corner higher than `cutAbove` over the
 * boards, within `cut` of where an element stands (the model's own units: the deck as loaded, before it is placed;
 * its parts are not moved within it). Where they stood on raised bases, boards from elsewhere on the deck fill the
 * hole (`boardPatch`).
 */
export function cutDeck(deck: THREE.Object3D): number {
  const E = ELEMENT_ALTAR;
  const spots = Object.values(E.elements);
  const top = E.boards + E.cutAbove;
  let cut = 0;
  const meshes: THREE.Mesh[] = [];
  deck.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const index = geo.index ? Array.from(geo.index.array as ArrayLike<number>) : Array.from({ length: pos.count }, (_, i) => i);
    const patch = boardPatch(geo, index);
    const high = new Uint8Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) <= top) continue;
      for (const s of spots) {
        if (Math.hypot(pos.getX(i) - s.at[0], pos.getZ(i) - s.at[1]) < s.cut) {
          high[i] = 1;
          break;
        }
      }
    }
    const kept: number[] = [];
    for (let t = 0; t < index.length; t += 3) {
      if (high[index[t]] || high[index[t + 1]] || high[index[t + 2]]) {
        cut++;
        continue;
      }
      kept.push(index[t], index[t + 1], index[t + 2]);
    }
    geo.setIndex(kept);
    if (patch) {
      const boards = new THREE.Mesh(patch, mesh.material);
      boards.name = 'altar:boards';
      boards.castShadow = mesh.castShadow;
      boards.receiveShadow = true;
      mesh.add(boards);
    }
  }
  return cut;
}

/** A soft round of light: bright in the middle, gone at the edge. */
function glowTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export class ElementAltar {
  readonly group = new THREE.Group();
  /** The boards' height (world), when the deck is there. */
  readonly deckTop: number;
  private readonly glows: THREE.MeshBasicMaterial[] = [];
  /** The elements alive: water, flame, lightning, bubbles. */
  private readonly fx: AltarFx;

  constructor(private readonly heightAt: (x: number, z: number) => number) {
    this.group.name = 'elementAltar';
    const A = altarMiddle();
    this.deckTop = heightAt(A.x, A.z) + ELEMENT_ALTAR.lift;
    // each element's colour lies round it on the boards (added light: it never darkens them)
    const G = ELEMENT_ALTAR.glow;
    const map = glowTexture();
    const disc = new THREE.PlaneGeometry(G.radius * 2, G.radius * 2).rotateX(-Math.PI / 2);
    for (const e of G.show ? altarElements() : []) {
      const mat = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(PATHS[e.path].color), transparent: true, opacity: G.strength, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      mat.userData.strength = G.strength * (ELEMENT_ALTAR.elements[e.path].glow ?? 1);
      const glow = new THREE.Mesh(disc, mat);
      glow.name = `glow:${e.path}`;
      const toward = Math.hypot(e.flameX - e.x, e.flameZ - e.z) || 1;
      const gx = e.x + ((e.flameX - e.x) / toward) * G.inward;
      const gz = e.z + ((e.flameZ - e.z) / toward) * G.inward;
      glow.position.set(gx, this.footAt(gx, gz) + 0.03, gz);
      glow.renderOrder = 2;
      this.group.add(glow);
      this.glows.push(mat);
    }
    this.fx = new AltarFx(altarElements(), (x, z) => this.footAt(x, z));
    this.group.add(this.fx.group);
  }

  /** Each frame: the pools of colour breathe, each in its own time, and the elements move. */
  update(time: number, dt: number): void {
    this.fx.update(time, dt);
    const G = ELEMENT_ALTAR.glow;
    this.glows.forEach((m, i) => {
      m.opacity = (m.userData.strength as number) * (1 - G.pulse + G.pulse * (0.5 + 0.5 * Math.sin((time / G.period) * Math.PI * 2 + i * 1.3)));
    });
  }

  /** What the elements stand on at (x, z): the boards, or (no deck) the ground. */
  footAt(x: number, z: number): number {
    return ELEMENT_ALTAR.stage ? this.deckTop : this.heightAt(x, z);
  }

  /** The floor she walks on: inside the boards' round, their height; elsewhere nothing. Null with no deck. */
  floor(): { x0: number; x1: number; z0: number; z1: number; height: (x: number, z: number) => number } | null {
    if (!ELEMENT_ALTAR.stage) return null;
    const A = altarMiddle();
    const R = deckRadius();
    return { x0: A.x - R, x1: A.x + R, z0: A.z - R, z1: A.z + R, height: (x, z) => (Math.hypot(x - A.x, z - A.z) <= R ? this.deckTop : -Infinity) };
  }

  /** What she bumps into: each element, a circle. */
  walls(): { x: number; z: number; r: number }[] {
    return altarElements().map((e) => ({ x: e.x, z: e.z, r: ELEMENT_ALTAR.elements[e.path].r }));
  }

  /** The five elements, each stood on the boards at its place, `height` tall, its front to the middle. */
  async load(): Promise<void> {
    const draco = new DRACOLoader().setDecoderPath('./draco/');
    const loader = new GLTFLoader().setDRACOLoader(draco);
    try {
      const list = altarElements();
      const gltfs = await Promise.all(list.map((e) => loader.loadAsync(`${YARD.files}${e.model}.glb`)));
      const box = new THREE.Box3();
      list.forEach((e, i) => {
        const model = gltfs[i].scene;
        model.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          // matte, like the rest of the yard: no sky is reflected here
          if (mat.isMeshStandardMaterial) {
            mat.metalness = 0;
            mat.metalnessMap = null;
          }
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        });
        box.setFromObject(model);
        const k = ELEMENT_ALTAR.elements[e.path].height / Math.max(0.01, box.max.y - box.min.y);
        const holder = new THREE.Group();
        holder.name = `element:${e.path}`;
        model.scale.setScalar(k);
        // its foot on the boards, its middle on its place
        model.position.set(-((box.min.x + box.max.x) / 2) * k, -box.min.y * k, -((box.min.z + box.max.z) / 2) * k);
        holder.add(model);
        holder.position.set(e.x, this.footAt(e.x, e.z) - (ELEMENT_ALTAR.stage ? 0.02 : 0.06), e.z);
        holder.rotation.y = e.face;
        this.group.add(holder);
      });
    } finally {
      draco.dispose();
    }
  }
}
