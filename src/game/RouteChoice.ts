import * as THREE from 'three';
import { ELEMENT_ALTAR, HAND_FLAME, PATHS, ROUTE_STAGE, type PathId } from './data';
import { altarElements, altarMiddle } from './ElementAltar';
import type { Game } from './Game';
import type { RouteFlameHandle } from '../vfx/elemental/index.js';
import { sfx } from './audio';

/**
 * Chapter 1's route choice (the Sandbox Skills Plan): she starts with no attack, and five hand flames burn on the
 * five-element altar in the courtyard (ELEMENT_ALTAR), one per route in its colour, each in front of its element. Walking up to one and pressing the interact key takes
 * it: that flame burns on her casting hand from then on, and the route's starting skill becomes her first attack
 * (Combat.fireBasic). The choice is kept in the chapter's save, so Continue brings her flame back.
 */
export class RouteChoice {
  /**
   * The routes still to be taken on the altar: each its place (in front of its element) and, when ROUTE_STAGE.orbs
   * says they are drawn, the flame burning there.
   */
  private stage: { path: PathId; flame: RouteFlameHandle | null; at: THREE.Vector3 }[] = [];
  /** The flame on her hand once she has taken one. */
  private hand: RouteFlameHandle | null = null;
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly game: Game) {}

  /** The flames the way the save says: on the altar to be taken, or (taken) on her hand. */
  begin(path: PathId | null): void {
    this.end();
    if (path) this.light(path);
    else this.setStage();
  }

  /** Put every flame out (leaving the chapter). */
  end(): void {
    for (const s of this.stage) s.flame?.dispose();
    this.stage = [];
    this.hand?.dispose();
    this.hand = null;
  }

  /**
   * Skill test (SKILL_TEST.resetRouteKey): she gives her flame back. Her route and its skills are forgotten (the
   * save too), and the five flames burn on the altar again. False when she had taken none.
   */
  reset(): boolean {
    const g = this.game;
    const player = g.player;
    if (!player || !g.chapter.data.path) return false;
    g.chapter.data.path = null;
    g.chapter.save();
    player.routeSkills.length = 0;
    g.routeSkills.reset();
    this.end();
    this.setStage();
    g.hud.renderSkillBar();
    return true;
  }

  /** Has she not yet taken a flame? */
  get open(): boolean {
    return this.stage.length > 0;
  }

  /** The route of the altar flame she can take from where she stands, if any (the nearest within reach). */
  inReach(pos: THREE.Vector3): PathId | null {
    let best: PathId | null = null;
    let bestD = ROUTE_STAGE.reach;
    for (const s of this.stage) {
      const d = Math.hypot(s.at.x - pos.x, s.at.z - pos.z);
      if (d < bestD) {
        bestD = d;
        best = s.path;
      }
    }
    return best;
  }

  /** The flame whose route card shows: the nearest within `approach`, kept until another is `stick` metres nearer. */
  private shown: PathId | null = null;
  near(pos: THREE.Vector3): PathId | null {
    let best: PathId | null = null;
    let bestD = ROUTE_STAGE.approach;
    let shownD = Infinity;
    for (const s of this.stage) {
      const d = Math.hypot(s.at.x - pos.x, s.at.z - pos.z);
      if (s.path === this.shown) shownD = d;
      if (d < bestD) {
        bestD = d;
        best = s.path;
      }
    }
    if (this.shown && shownD < ROUTE_STAGE.approach && shownD < bestD + ROUTE_STAGE.stick) best = this.shown;
    this.shown = best;
    return best;
  }

  /** Interact key: take the flame in reach. True when she took one. */
  interact(): boolean {
    const player = this.game.player;
    if (!player || !player.alive) return false;
    const path = this.inReach(player.pos);
    if (!path) return false;
    this.take(path);
    return true;
  }

  /** Keeps the flame on her hand (each frame, cutscenes included). */
  update(): void {
    const player = this.game.player;
    if (!this.hand || !player) return;
    // (in her palm, not at her wrist, where the hand bone itself is)
    player.model.palmPosition(this.tmp, HAND_FLAME.along);
    this.hand.root.position.copy(this.tmp);
    this.hand.root.rotation.set(0, player.facing, 0);
  }

  private take(path: PathId): void {
    const g = this.game;
    const def = PATHS[path];
    g.chapter.data.path = path;
    g.chapter.save();
    for (const s of this.stage) s.flame?.dispose();
    this.stage = [];
    this.light(path);
    const color = new THREE.Color(def.color).getHex();
    g.combat.castFrom(color, true);
    g.combat.onPathTaken();
    // the sandbox's Evolve round her (src/vfx/elemental/evolveAura.js), since 2026-12-19; it was the pixel burst
    // pixelFx 'evolve' before
    g.castFx.evolveAura();
    g.hud.renderSkillBar();
    g.hud.toast(`${def.name} route — ${def.starter.name}`, true);
    sfx.evolve();
  }

  /** Her hand catches the route's flame, and its starting skill takes her first slot. */
  private light(path: PathId): void {
    this.game.routeSkills.ensureStarter(path);
    this.hand?.dispose();
    this.hand = this.game.castFx.routeFlame(path);
    this.update();
  }

  /**
   * The five flames on the altar, each in front of its element (ELEMENT_ALTAR.elements: `flame` metres toward the
   * deck's middle), ROUTE_STAGE.lift over the boards.
   */
  private setStage(): void {
    const A = altarMiddle();
    for (const e of altarElements()) {
      // (over the boards, or with no deck over the ground there)
      const under = ELEMENT_ALTAR.stage ? this.game.groundAt(A.x, A.z) + ELEMENT_ALTAR.lift : this.game.groundAt(e.flameX, e.flameZ);
      const at = new THREE.Vector3(e.flameX, under + ROUTE_STAGE.lift, e.flameZ);
      // (taken from its element itself since 2026-12-19: the glowing flames over the altar are not drawn)
      const flame = ROUTE_STAGE.orbs ? this.game.castFx.routeFlame(e.path, ROUTE_STAGE.scale) : null;
      flame?.root.position.copy(at);
      this.stage.push({ path: e.path, flame, at });
    }
  }
}
