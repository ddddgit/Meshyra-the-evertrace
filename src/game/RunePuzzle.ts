import * as THREE from 'three';
import { CHAPTER1, ELEMENT_COLORS, LOOK, RUNE_GOLD, type ElementKey } from './data';
import type { RuneState } from './Chapter1';
import type { Forest } from './Forest';
import { terrainHeight } from './Forest';
import type { Game } from './Game';

/** What the puzzle asks of the story around it. The puzzle itself never spawns enemies or speaks. */
export interface PuzzleHost {
  /** A stone was activated out of order. `mistakes` is the running total, kept in the save. */
  onWrongOrder(element: ElementKey, mistakes: number): void;
  /** The 20-second window ran out. Not a mistake. */
  onTimeout(): void;
  /** Time for a wave: spawn up to `room` enemies from the tree line. */
  onWaveDue(room: number): void;
  /** All three stones lit in order and the cocoon has cracked. */
  onSolved(): void;
  /** Enemies of the puzzle's waves still alive. */
  waveAlive(): number;
}

const R = CHAPTER1.rune;
const RISE_SECONDS = 1.6;
const CRACK_SECONDS = 1.3;

/**
 * The three-stone rune circle, as a five-state machine:
 *
 *   Locked   clues missing — circle dark, stones underground
 *   Ready    stones risen, circle breathing pale gold, nothing pending
 *   Solving  at least one stone lit and its 20-second window running; waves come
 *   Solved   fire → water → electric done — the cocoon cracks
 *   Reset    one second after a wrong stone or a timeout, then back to Ready
 *
 * The order is fixed (fire, water, electric) and so are the stone positions. A stone lit in the
 * right order becomes permanent as soon as the next one follows it, or the moment a Reset ends —
 * so a wrong stone, a timeout, a broken channel or a death never costs the confirmed prefix.
 */
export class RunePuzzle {
  state: RuneState = 'Locked';
  /** Stones lit in the right order (0–3). */
  lit = 0;
  /** Of those, the ones that can no longer go out. */
  private confirmed = 0;
  /** The stone being channelled and the seconds done. */
  private channel: { element: ElementKey; t: number } | null = null;
  /** Seconds left to light the next stone. */
  private chain = 0;
  private waveTimer: number | null = null;
  private resetT = 0;
  private wrong: ElementKey | null = null;
  private rise = 0;
  private crackT = -1;
  private time = 0;
  private forest: Forest | null = null;
  private readonly bar: { bg: THREE.Sprite; fill: THREE.Sprite };
  private readonly right = new THREE.Vector3();

  constructor(private readonly game: Game, private readonly host: PuzzleHost) {
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x1b1a14, transparent: true, opacity: 0.8, depthTest: false }));
    const fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: RUNE_GOLD, depthTest: false }));
    fill.center.set(0, 0.5);
    bg.renderOrder = 30;
    fill.renderOrder = 31;
    bg.visible = fill.visible = false;
    game.scene.add(bg, fill);
    this.bar = { bg, fill };
  }

  /** Attach to the forest and take up the saved state. Called on every chapter start. */
  begin(forest: Forest): void {
    this.forest = forest;
    const save = this.game.chapter.data;
    this.state = save.runeState === 'Solved' ? 'Solved' : save.runeState === 'Locked' ? 'Locked' : 'Ready';
    this.lit = this.state === 'Solved' ? 3 : this.state === 'Locked' ? 0 : Math.min(2, save.prefix);
    this.confirmed = this.lit;
    this.channel = null;
    this.chain = 0;
    this.waveTimer = null;
    this.resetT = 0;
    this.wrong = null;
    this.crackT = -1;
    this.rise = this.state === 'Locked' ? 0 : 1;
    this.bar.bg.visible = this.bar.fill.visible = false;
    if (forest.rune.cocoon) forest.rune.cocoon.visible = this.state !== 'Solved';
    this.applyStones();
  }

  /** Locked → Ready: the stones rise. Only the story calls this, once all three clues are in. */
  unlock(): void {
    if (this.state !== 'Locked') return;
    this.setState('Ready');
  }

  get channelling(): boolean {
    return this.channel !== null;
  }

  /** 0..1 of the current channel, for the bar. */
  get channelFraction(): number {
    return this.channel ? this.channel.t / R.channelSeconds : 0;
  }

  private canActivate(): boolean {
    return (this.state === 'Ready' || this.state === 'Solving') && this.rise >= 1;
  }

  private stonePos(element: ElementKey, out: THREE.Vector3): THREE.Vector3 {
    const def = R.stones.find((s) => s.element === element)!;
    const a = (def.angleDeg * Math.PI) / 180;
    const x = R.x + Math.sin(a) * R.stoneDistance;
    const z = R.z - Math.cos(a) * R.stoneDistance;
    return out.set(x, terrainHeight(x, z), z);
  }

  /** The unlit stone the player is standing next to, if it can be activated now. */
  stoneInReach(pos: THREE.Vector3): ElementKey | null {
    if (!this.canActivate() || this.channel) return null;
    const p = new THREE.Vector3();
    for (const s of R.stones) {
      if (R.order.indexOf(s.element) < this.lit) continue;
      this.stonePos(s.element, p);
      if (Math.hypot(pos.x - p.x, pos.z - p.z) <= R.interactRange) return s.element;
    }
    return null;
  }

  /** Interact key: start channelling the stone in reach. Returns false when there is nothing to do. */
  interact(): boolean {
    const player = this.game.player;
    if (!player || !player.alive) return false;
    const element = this.stoneInReach(player.pos);
    if (!element) return false;
    this.channel = { element, t: 0 };
    const p = this.stonePos(element, new THREE.Vector3());
    player.facing = Math.atan2(p.x - player.pos.x, p.z - player.pos.z);
    this.game.combat.holdCast(R.channelSeconds);
    return true;
  }

  /**
   * Break the channel. A hit interrupts it and walking away cancels it; neither is a mistake and neither
   * touches what is already lit. The player may start again at once.
   */
  interrupt(): void {
    if (!this.channel) return;
    this.channel = null;
    this.game.combat.cancelCast();
  }

  /** Death mid-puzzle: respawn with every correct stone still lit and a full window. */
  onRespawn(): void {
    this.interrupt();
    if (this.state === 'Solving') this.chain = R.chainSeconds;
  }

  private setState(next: RuneState): void {
    this.state = next;
    const save = this.game.chapter.data;
    save.runeState = next;
    save.prefix = this.lit;
    this.game.chapter.save();
  }

  private complete(element: ElementKey): void {
    if (element === R.order[this.lit]) {
      this.lit++;
      // The stone before it can no longer go out: something followed it in time.
      this.confirmed = Math.max(this.confirmed, this.lit - 1);
      this.chain = R.chainSeconds;
      if (this.lit === R.order.length) {
        this.confirmed = this.lit;
        this.setState('Solved');
        this.crackT = 0;
        this.game.rig.addShake(0.3);
        return;
      }
      if (this.waveTimer === null) this.waveTimer = CHAPTER1.waves.firstAfter;
      this.setState('Solving');
      return;
    }
    // Wrong order: no HP lost, nothing rolled back. The stone flashes red and goes out.
    this.wrong = element;
    this.resetT = CHAPTER1.waves.resetSeconds;
    const save = this.game.chapter.data;
    save.mistakes++;
    this.setState('Reset');
    this.host.onWrongOrder(element, save.mistakes);
  }

  update(dt: number, cameraQuat: THREE.Quaternion): void {
    this.time += dt;
    const player = this.game.player;
    if (this.state !== 'Locked' && this.rise < 1) this.rise = Math.min(1, this.rise + dt / RISE_SECONDS);

    if (this.channel && player) {
      const p = this.stonePos(this.channel.element, new THREE.Vector3());
      if (!this.canActivate() || Math.hypot(player.pos.x - p.x, player.pos.z - p.z) > R.interactRange + 0.4) {
        this.interrupt();
      } else {
        this.channel.t += dt;
        if (this.channel.t >= R.channelSeconds) {
          const element = this.channel.element;
          this.channel = null;
          this.complete(element);
        }
      }
    }

    if (this.state === 'Solving') {
      this.chain -= dt;
      if (this.waveTimer !== null) {
        this.waveTimer -= dt;
        if (this.waveTimer <= 0) {
          this.waveTimer = R.waveInterval;
          const room = R.waveMax - this.host.waveAlive();
          if (room > 0) this.host.onWaveDue(room);
        }
      }
      if (this.chain <= 0) {
        // Out of time: only the last stone, the one nothing followed, goes out.
        this.lit = this.confirmed;
        this.wrong = null;
        this.resetT = CHAPTER1.waves.resetSeconds;
        this.interrupt();
        this.setState('Reset');
        this.host.onTimeout();
      }
    } else if (this.state === 'Reset') {
      this.resetT -= dt;
      if (this.resetT <= 0) {
        this.wrong = null;
        // Whatever is lit and correct is now permanent.
        this.confirmed = this.lit;
        this.setState('Ready');
      }
    } else if (this.state === 'Solved' && this.crackT >= 0) {
      this.crackT += dt;
      if (this.crackT >= CRACK_SECONDS) {
        this.crackT = -1;
        if (this.forest?.rune.cocoon) this.forest.rune.cocoon.visible = false;
        this.host.onSolved();
      }
    }

    this.applyStones();
    this.applyCircle();
    this.applyBar(cameraQuat);
  }

  // ------------------------------------------------------------ what it looks like

  private applyStones(): void {
    const rune = this.forest?.rune;
    if (!rune) return;
    const up = this.rise * this.rise * (3 - 2 * this.rise);
    const hintNext = this.game.chapter.data.mistakes >= 3 && this.canActivate() ? R.order[this.lit] : null;
    for (const s of R.stones) {
      const stone = rune.stones.get(s.element);
      if (!stone) continue;
      stone.visible = this.rise > 0;
      stone.position.y = (-R.stoneHeight - 0.4) * (1 - up);
      rune.stoneColliders.get(s.element)!.on = this.rise > 0.5;
      const glyph = stone.getObjectByName('glyph') as THREE.Mesh | undefined;
      if (!glyph) continue;
      const mat = glyph.material as THREE.MeshBasicMaterial;
      const isLit = R.order.indexOf(s.element) < this.lit;
      const channelled = this.channel?.element === s.element;
      if (this.wrong === s.element) {
        mat.color.setHex(0xff2a2a);
        mat.opacity = 0.5 + 0.5 * Math.abs(Math.sin(this.time * 18));
      } else {
        mat.color.setHex(ELEMENT_COLORS[s.element]);
        if (isLit) mat.opacity = 1;
        else if (channelled) mat.opacity = 0.5 + 0.5 * this.channelFraction;
        // After the third mistake the next stone in the order beckons, so the hints alone are enough.
        else if (hintNext === s.element) mat.opacity = 0.55 + 0.4 * Math.abs(Math.sin(this.time * 3.2));
        else mat.opacity = 0.42;
      }
      glyph.scale.setScalar(isLit ? 1.25 : 1);
    }
  }

  private applyCircle(): void {
    const rune = this.forest?.rune;
    if (!rune) return;
    const cluesIn = this.game.chapter.allClues;
    // Asleep: bare carving, no light at all. Awake: a faint blue in the grooves that grows with each stone lit.
    let glow = 0;
    if (this.state === 'Locked') glow = 0;
    else if (this.state === 'Ready') glow = 0.22 + 0.08 * Math.sin(this.time * 1.6) + this.lit * 0.14;
    else if (this.state === 'Solving') glow = 0.42 + this.lit * 0.18;
    else if (this.state === 'Reset') glow = 0.3;
    else glow = 0.95;
    if (rune.disc) {
      rune.disc.emissiveIntensity += (glow - rune.disc.emissiveIntensity) * 0.12;
      rune.disc.emissive.setHex(this.state === 'Reset' && this.wrong ? 0xff3b2a : LOOK.runeGlow);
    }
    if (rune.cocoon) {
      const mat = rune.cocoon.material as THREE.MeshStandardMaterial;
      const lit = this.state === 'Locked' ? (cluesIn ? 0.25 : 0.05) : 0.7 + 0.25 * Math.sin(this.time * 2.2);
      mat.emissiveIntensity = this.crackT >= 0 ? 0.9 + this.crackT * 3 : lit;
      if (this.crackT >= 0) {
        // Cracks, swells and bursts; the letter is left for Meshy's hands.
        const k = this.crackT / CRACK_SECONDS;
        rune.cocoon.scale.set(0.8 * (1 + k * 0.5), 1.2 * (1 + k * 0.5), 0.8 * (1 + k * 0.5));
        mat.opacity = 0.82 * (1 - k * k);
      } else if (rune.cocoon.visible) {
        rune.cocoon.scale.set(0.8, 1.2, 0.8);
        mat.opacity = 0.82;
      }
    }
    // The window to the next stone is a ring of light that flows faster as time runs out. No numbers.
    if (rune.timerRing && rune.timerMesh) {
      if (this.state === 'Solving') {
        const left = Math.max(0, this.chain) / R.chainSeconds;
        rune.timerMesh.rotation.z -= (0.5 + (1 - left) * 4.5) * 0.016;
        rune.timerRing.color.setHex(left < 0.25 ? 0xffb070 : 0xa9d4ff);
        rune.timerRing.opacity = 0.55 + 0.4 * Math.abs(Math.sin(this.time * (2 + (1 - left) * 9)));
      } else {
        // Not counting: the dashes are just part of the carving.
        rune.timerRing.color.setHex(0x3d3a30);
        rune.timerRing.opacity = 0.7;
      }
    }
  }

  /** The channel bar floats just above the stone, where it never covers Meshy. */
  private applyBar(cameraQuat: THREE.Quaternion): void {
    const { bg, fill } = this.bar;
    const on = this.channel !== null;
    bg.visible = fill.visible = on;
    if (!this.channel) return;
    const p = this.stonePos(this.channel.element, new THREE.Vector3());
    p.y += R.stoneHeight + 0.75;
    const w = 1.9;
    const h = 0.2;
    bg.position.copy(p);
    bg.scale.set(w + 0.1, h + 0.1, 1);
    this.right.set(1, 0, 0).applyQuaternion(cameraQuat);
    fill.position.copy(p).addScaledVector(this.right, -w / 2);
    fill.scale.set(Math.max(0.001, w * this.channelFraction), h, 1);
  }
}
