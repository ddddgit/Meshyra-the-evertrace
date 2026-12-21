import * as THREE from 'three';
import { PICKUP,
  ARENA,
  BASIC_ATTACK,
  CHAPTER1,
  DASH,
  FOOTWORK,
  PACE,
  DEFENSE,
  FEEL,
  GROUNDING,
  TERRAIN,
  EVOLUTION,
  MESHY,
  MOVE_ORDER,
  STARTERS,
  ULTIMATE,
  UPGRADE_EFFECTS,
  XP,
  type CreatureId,
  type MoveId,
  type StarterDef,
  type UpgradeId,
} from './data';
import { createCreature, type CreatureModel, type Gait } from './models';
import type { World } from './Forest';

/** Meshy: stats, movement, dash, ultimate charge, evolution. */
export class Player {
  readonly def: StarterDef;
  /** Her body. Replaced (not changed) when the player switches heroine mid-run: see swapModel. */
  model: CreatureModel;
  readonly pos = new THREE.Vector3();
  /** Current ground velocity. It eases toward what the input asks for. */
  readonly vel = new THREE.Vector3();
  /** The height she is drawn at: it follows `pos.y` smoothly. */
  private shownY = 0;
  /** Steepness of the ground under her, in degrees (for the slowdown and the debug readout). */
  slopeDeg = 0;
  private readonly normal = new THREE.Vector3();
  facing = Math.PI;
  moving = false;
  /** Set on maps with walls and height (Chapter 1). Null = the open round arena. */
  world: World | null = null;

  maxHp: number;
  hp: number;
  damage: number;
  fireRate: number;
  speed: number;
  projectiles: number;
  magnet: number;
  regen = 0;
  armor = 0;
  crit = 0;
  overheal = 0;
  shield = 0;
  /** Water Shield (her move): how much more it soaks up, and the seconds its dome still stands. */
  ward = 0;
  wardTime = 0;

  ult = 0;
  ultRate = 1;
  ultSize = 1;

  level = 1;
  xp = 0;
  xpNext = XP.firstLevel;
  stage = 0;

  invuln = 0;
  /** Seconds of the current dash still to run, and until the next one is allowed. */
  dashLeft = 0;
  dashCooldown = 0;
  private readonly dashDir = new THREE.Vector3();
  /** Movement multiplier from the ground she stands on (Thornmaw's puddles). 1 = full speed. */
  slow = 1;
  /** Set while a cutscene or a channel holds her still. */
  rooted = false;
  /** A pick-up under way: seconds left, the time left at which her hand closes, and what happens then. */
  private picking: { left: number; at: number; grab: (() => void) | null } | null = null;
  skillDamageMult = 1;
  revives = 0;
  /** Enemies each basic shot passes through. */
  pierce = 0;

  readonly moves = Object.fromEntries(MOVE_ORDER.map((id) => [id, 0])) as Record<MoveId, number>;
  /**
   * Chapter 1: the skills of her route she holds, in their slots on the bar (the starting skill first), each with its
   * level (RouteSkills). At most PATH_SLOTS.
   */
  readonly routeSkills: { id: string; level: number }[] = [];
  /** Passive upgrade stacks, in the order they were first picked. */
  readonly passives = new Map<UpgradeId, number>();

  constructor(id: CreatureId, scene: THREE.Scene) {
    this.def = STARTERS[id];
    this.maxHp = this.hp = this.def.hp;
    this.damage = this.def.damage;
    this.fireRate = this.def.fireRate;
    this.speed = this.def.speed;
    this.projectiles = this.def.projectiles;
    this.magnet = this.def.magnet;
    this.crit = this.def.crit ?? 0;
    this.armor = this.def.armor ?? 0;
    this.pierce = this.def.pierce ?? 0;
    this.model = createCreature(id, 0);
    this.model.root.rotation.y = this.facing;
    scene.add(this.model.root);
  }

  get id(): CreatureId {
    return this.def.id;
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  /** The basic attack levels up on its own as the player levels. */
  get basicLevel(): number {
    return 1 + Math.floor(this.level / BASIC_ATTACK.everyLevels);
  }

  get basicDamage(): number {
    return this.damage * (1 + (this.basicLevel - 1) * BASIC_ATTACK.damagePerLevel);
  }

  get ultReady(): boolean {
    return this.ult >= 100;
  }

  get ultRadius(): number {
    return ULTIMATE.radius * this.ultSize;
  }

  get ultDamage(): number {
    return ULTIMATE.damageBase + ULTIMATE.damagePerLevel * this.level;
  }

  /**
   * Start a dash along `move` (world space), or the way she faces when no key is held.
   * False when it is still cooling down, something holds her still, or this model has no dash clip.
   */
  tryDash(move: THREE.Vector3): boolean {
    if (this.dashCooldown > 0 || this.rooted || !this.alive) return false;
    if (move.lengthSq() > 0.0064) this.dashDir.set(move.x, 0, move.z).normalize();
    else this.dashDir.set(Math.sin(this.facing), 0, Math.cos(this.facing));
    if (!this.model.dash(DASH.seconds)) return false;
    this.facing = Math.atan2(this.dashDir.x, this.dashDir.z);
    this.dashLeft = DASH.seconds;
    this.dashCooldown = DASH.cooldown;
    this.invuln = Math.max(this.invuln, DASH.invulnerable);
    return true;
  }

  /**
   * She picks something up at (x, z) (PICKUP): turns to it, stands still for the clip, and `grab` is called when her
   * hand closes on it. False when she is busy.
   */
  pickUp(x: number, z: number, grab: () => void): boolean {
    if (this.rooted || !this.alive || this.dashLeft > 0 || this.model.jumping || this.picking) return false;
    this.facing = Math.atan2(x - this.pos.x, z - this.pos.z);
    const seconds = this.model.pickUp();
    this.picking = { left: seconds || PICKUP.noClip, at: seconds ? seconds * (1 - PICKUP.grab) : 0, grab };
    return true;
  }

  /** A hop (FOOTWORK.jump). False when something holds her still, she is dashing, or this model has no jump. */
  tryJump(): boolean {
    if (this.rooted || !this.alive || this.dashLeft > 0) return false;
    return this.model.jump();
  }

  /** The idle and footwork list: turn `deg` degrees (+ to her left) from where she faces, standing. */
  testTurn(deg: number): boolean {
    if (this.moving || this.dashLeft > 0 || this.rooted || this.model.jumping) return false;
    this.facing = this.model.root.rotation.y + THREE.MathUtils.degToRad(deg);
    return true;
  }

  /**
   * A cast is aimed at (x, z). Standing still, if that is further round than her upper body should twist
   * (FOOTWORK.turn.fromDeg), she turns to face it: her feet step her round (see update).
   */
  faceToward(x: number, z: number): void {
    if (this.moving || this.dashLeft > 0 || this.rooted || this.model.jumping) return;
    const yaw = Math.atan2(x - this.pos.x, z - this.pos.z);
    const d = Math.atan2(Math.sin(yaw - this.model.root.rotation.y), Math.cos(yaw - this.model.root.rotation.y));
    if (Math.abs(d) > THREE.MathUtils.degToRad(FOOTWORK.turn.fromDeg)) this.facing = yaw;
  }

  /**
   * `move` is a world-space direction with length 0..1 (already camera-relative). `side` is set when the keys ask
   * for a sidestep: which way (+1 her right, as the camera sees it) and the way the camera looks (`yaw`).
   */
  update(dt: number, time: number, move: THREE.Vector3, gear: 'stroll' | 'walk' | 'run' | 'lead' = 'lead', side: { way: number; yaw: number } | null = null): void {
    // 'lead' is a cutscene moving her: the run clip at her plain stat speed.
    // Picking something up she stands where she is; the thing is hers when her hand closes on it.
    if (this.picking) {
      const P = this.picking;
      P.left -= dt;
      if (P.grab && P.left <= P.at) {
        P.grab();
        P.grab = null;
      }
      if (P.left <= 0) this.picking = null;
      else move = move.clone().set(0, 0, 0);
    }
    const running = gear === 'run' || gear === 'lead';
    const share = gear === 'stroll' ? PACE.strollShare : gear === 'walk' ? PACE.walkShare : gear === 'run' ? PACE.runBoost : 1;
    this.invuln = Math.max(0, this.invuln - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    const dashing = this.dashLeft > 0 && !this.rooted;
    this.dashLeft = dashing ? this.dashLeft - dt : 0;

    // She does not start or stop dead: her speed eases up to what the keys ask for and eases back down,
    // which is most of what makes walking feel soft rather than stiff.
    const len = move.length();
    const pushing = len > 0.08;
    // A sidestep (FOOTWORK.strafe): she keeps facing the way the camera looks and steps sideways, if she has the clip.
    let gait: Exclude<Gait, 'idle'> = gear === 'stroll' ? 'stroll' : running ? 'run' : 'walk';
    let strafing = false;
    if (side && pushing && !dashing && !running) {
      const want: Gait = gear === 'stroll' ? (side.way > 0 ? 'strafeRWalk' : 'strafeLWalk') : side.way > 0 ? 'strafeR' : 'strafeL';
      if (this.model.hasGait(want)) {
        gait = want;
        strafing = true;
      }
    }
    if (pushing && !dashing) {
      this.facing = strafing ? side!.yaw : Math.atan2(move.x, move.z);
    }
    // Steeper ground is slower going: full speed up to a gentle slope, about 70% on a steep walkable one.
    const slope = this.world ? this.world.slopeAt(this.pos.x, this.pos.z, this.pos.y) : 0;
    this.slopeDeg = slope;
    const grade = 1 - (1 - TERRAIN.slowFactor) * Math.min(1, Math.max(0, (slope - TERRAIN.slowFromDeg) / (TERRAIN.slowToDeg - TERRAIN.slowFromDeg)));
    const top = this.speed * share * this.slow * grade;
    const ease = 1 - Math.exp(-dt / (pushing ? FEEL.accelSeconds : FEEL.stopSeconds));
    if (dashing) {
      // The dash sets its own pace and heading; the keys take over again when it ends. Puddles and hills still slow it.
      const pace = (DASH.distance / DASH.seconds) * this.slow * grade;
      this.vel.x = this.dashDir.x * pace;
      this.vel.z = this.dashDir.z * pace;
    } else {
      this.vel.x += (move.x * top - this.vel.x) * ease;
      this.vel.z += (move.z * top - this.vel.z) * ease;
    }
    const pace = Math.hypot(this.vel.x, this.vel.z);
    this.moving = pushing || pace > FEEL.movingAbove;
    const prevX = this.pos.x;
    const prevZ = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    if (this.world) {
      this.world.constrain(prevX, prevZ, this.pos);
      // Step up onto ledges at once; drop off them quickly but not instantly.
      const ground = this.world.heightAt(this.pos.x, this.pos.z, this.pos.y);
      this.pos.y = ground >= this.pos.y ? ground : Math.max(ground, this.pos.y - CHAPTER1.fallSpeed * dt);
    } else {
      const r = Math.hypot(this.pos.x, this.pos.z);
      if (r > ARENA.playerBound) this.pos.multiplyScalar(ARENA.playerBound / r);
    }

    if (this.regen > 0) this.heal(this.regen * dt);
    if (this.shield > 0) this.shield = Math.max(0, this.shield - DEFENSE.shieldDecayPerSecond * dt);
    // (the water shield is gone when its dome falls)
    this.wardTime = Math.max(0, this.wardTime - dt);
    if (this.wardTime <= 0) this.ward = 0;
    this.chargeUlt(ULTIMATE.passivePerSecond * dt);

    const root = this.model.root;
    // Her height eases after the ground rather than snapping to it, so small bumps do not pop.
    const follow = 1 - Math.exp(-dt * GROUNDING.followRate);
    this.shownY += (this.pos.y - this.shownY) * (Math.abs(this.pos.y - this.shownY) > 1.5 ? 1 : follow);
    root.position.set(this.pos.x, this.shownY, this.pos.z);
    // Turn smoothly toward the facing direction.
    let diff = this.facing - root.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    // Standing still and facing far from where she should: her feet step her round (a turn clip, if she has one).
    if (this.moving || dashing || this.model.jumping) this.model.cancelTurn();
    else if (Math.abs(diff) > THREE.MathUtils.degToRad(FOOTWORK.turn.fromDeg)) this.model.turn(diff, root.rotation.y);
    const stepped = this.model.turnYaw;
    if (stepped !== null) root.rotation.y = stepped;
    // Otherwise her body swings round to a new heading over a moment instead of snapping to it.
    else root.rotation.y += diff * (1 - Math.exp(-dt * FEEL.turnRate * (dashing ? 3 : 1)));
    // The legs follow her real pace: a walk as she sets off or slows, a run at full speed.
    const fraction = this.speed > 0 ? Math.min(1, pace / this.speed) : 0;
    // Order matters: put the root on the ground and lean it, pose the body from the clip, then correct the legs.
    const w = this.world;
    this.model.setGround(w ? w.normalAt(this.pos.x, this.pos.z, this.pos.y, this.normal) : null, dt);
    if (strafing) {
      // the sidestep clip is played to fit the ground she is covering
      const natural = gear === 'stroll' ? FOOTWORK.strafe.naturalWalk : FOOTWORK.strafe.natural;
      const [lo, hi] = FOOTWORK.strafe.rateRange;
      this.model.setGaitRate(gait, Math.min(hi, Math.max(lo, top / natural)));
    }
    this.model.update(dt, time, this.moving, fraction, gait, gear === 'run' ? PACE.runClipRate : 1);
    // Mid-roll or mid-jump her feet are in the air: nothing to plant.
    if (w && !this.model.dashing && !this.model.jumping) {
      const y = this.pos.y;
      // Her feet stay planted while she stands, walks, runs or casts.
      this.model.solveFeet(dt, (x, z) => w.heightAt(x, z, y) + (this.shownY - y), (x, z, out) => w.normalAt(x, z, y, out), true);
    }
    // Last of all: skirt, hair and tassels hang from the pose the steps above have settled on.
    this.model.updateSprings(dt);
  }

  get invulnerable(): boolean {
    return this.invuln > 0;
  }

  /** Contact damage after armour and shield. Returns HP actually lost. */
  takeDamage(amount: number): number {
    if (this.invulnerable || !this.alive) return 0;
    let dmg = amount * (1 - this.armor);
    // the water shield first (Water Shield), then the golden one
    if (this.ward > 0) {
      const soaked = Math.min(this.ward, dmg);
      this.ward -= soaked;
      dmg -= soaked;
    }
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, dmg);
      this.shield -= absorbed;
      dmg -= absorbed;
    }
    this.hp = Math.max(0, this.hp - dmg);
    return dmg;
  }

  /** Heal; with Glimmer Berry, healing past full HP becomes a golden shield. */
  heal(amount: number): void {
    const used = Math.min(this.maxHp - this.hp, amount);
    this.hp += used;
    const extra = amount - used;
    if (extra > 0 && this.overheal > 0) {
      this.shield = Math.min(DEFENSE.shieldMax, this.shield + extra * (1 + this.overheal * DEFENSE.overhealFactor));
    }
  }

  chargeUlt(amount: number): void {
    this.ult = Math.min(100, this.ult + amount * this.ultRate);
  }

  /** Adds XP. Returns every new level reached (may be several). */
  addXp(amount: number): number[] {
    const reached: number[] = [];
    this.xp += amount;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.xpNext = XP.next(this.level);
      reached.push(this.level);
    }
    return reached;
  }

  /** Stage 0 → 1 → 2. Applies the stat boosts and swaps the model look. */
  evolve(): number {
    if (this.stage >= 2) return this.stage;
    this.stage++;
    this.maxHp += EVOLUTION.maxHpBonus;
    this.heal(EVOLUTION.heal);
    this.damage *= EVOLUTION.damageMult;
    this.speed *= EVOLUTION.speedMult;
    this.model.setStage(this.stage);
    this.model.setScale(MESHY.evolutionScales[this.stage]);
    return this.stage;
  }

  applyUpgrade(id: UpgradeId): void {
    const fx = UPGRADE_EFFECTS;
    switch (id) {
      case 'dmg':
        this.damage *= fx.dmgMult;
        break;
      case 'rate':
        this.fireRate *= fx.rateMult;
        break;
      case 'speed':
        this.speed *= fx.speedMult;
        break;
      case 'hp':
        this.maxHp += fx.hpBonus;
        this.heal(fx.hpHeal);
        break;
      case 'proj':
        this.projectiles += fx.projBonus;
        break;
      case 'magnet':
        this.magnet *= fx.magnetMult;
        break;
      case 'regen':
        this.regen += fx.regenBonus;
        break;
      case 'ult':
        this.ultRate *= fx.ultRateMult;
        this.ultSize *= fx.ultSizeMult;
        break;
      case 'armor':
        this.armor = Math.min(DEFENSE.armorCap, this.armor + fx.armorBonus);
        break;
      case 'crit':
        this.crit = Math.min(DEFENSE.critCap, this.crit + fx.critBonus);
        break;
      case 'overheal':
        this.overheal += fx.overhealBonus;
        this.heal(fx.overhealSeedHeal);
        break;
    }
    this.passives.set(id, (this.passives.get(id) ?? 0) + 1);
  }

  /**
   * An upgrade for a while (a dumpling's: DUMPLING.lasts), then taken back as exactly as it was given: what it added
   * to armour and crit is kept (both have caps), max HP goes down again (and her HP with it, if it is now over).
   */
  private readonly timed: { id: UpgradeId; left: number; armor: number; crit: number }[] = [];

  applyTimedUpgrade(id: UpgradeId, seconds: number): void {
    const armor = this.armor;
    const crit = this.crit;
    this.applyUpgrade(id);
    this.timed.push({ id, left: seconds, armor: this.armor - armor, crit: this.crit - crit });
  }

  /** Count the timed upgrades down; true when one ran out (the skill bar shows the passives, so it is drawn again). */
  tickTimedUpgrades(dt: number): boolean {
    let ended = false;
    for (let i = this.timed.length - 1; i >= 0; i--) {
      const t = this.timed[i];
      t.left -= dt;
      if (t.left > 0) continue;
      this.timed.splice(i, 1);
      this.takeBackUpgrade(t);
      ended = true;
    }
    return ended;
  }

  private takeBackUpgrade(t: { id: UpgradeId; armor: number; crit: number }): void {
    const fx = UPGRADE_EFFECTS;
    switch (t.id) {
      case 'dmg':
        this.damage /= fx.dmgMult;
        break;
      case 'rate':
        this.fireRate /= fx.rateMult;
        break;
      case 'speed':
        this.speed /= fx.speedMult;
        break;
      case 'hp':
        this.maxHp -= fx.hpBonus;
        this.hp = Math.min(this.hp, this.maxHp);
        break;
      case 'proj':
        this.projectiles -= fx.projBonus;
        break;
      case 'magnet':
        this.magnet /= fx.magnetMult;
        break;
      case 'regen':
        this.regen -= fx.regenBonus;
        break;
      case 'ult':
        this.ultRate /= fx.ultRateMult;
        this.ultSize /= fx.ultSizeMult;
        break;
      case 'armor':
        this.armor -= t.armor;
        break;
      case 'crit':
        this.crit -= t.crit;
        break;
      case 'overheal':
        this.overheal -= fx.overhealBonus;
        break;
    }
    const n = (this.passives.get(t.id) ?? 0) - 1;
    if (n > 0) this.passives.set(t.id, n);
    else this.passives.delete(t.id);
  }

  /** Put her back on her feet somewhere safe: full HP, a moment of invulnerability, nothing else lost. */
  respawnAt(x: number, z: number, facing: number, invulnerability: number): void {
    this.pos.set(x, this.world ? this.world.heightAt(x, z, 0) : 0, z);
    this.facing = facing;
    this.hp = this.maxHp;
    this.invuln = invulnerability;
    this.dashLeft = 0;
    this.vel.set(0, 0, 0);
    this.shownY = this.pos.y;
    this.slow = 1;
    this.model.root.position.copy(this.pos);
    this.model.root.rotation.y = facing;
  }

  /**
   * Rebuild her body from the heroine now in use (after useHeroine), where she stands and facing the same way, at
   * her evolution stage and size. Everything else about her (level, skills, HP) is the player's, not the model's.
   */
  swapModel(scene: THREE.Scene): void {
    const old = this.model;
    const next = createCreature(this.def.id, 0);
    next.setStage(this.stage);
    next.setScale(MESHY.evolutionScales[this.stage]);
    next.root.position.copy(old.root.position);
    next.root.rotation.y = old.root.rotation.y;
    next.ikEnabled = old.ikEnabled;
    next.wristSpring = old.wristSpring;
    next.twistEnabled = old.twistEnabled;
    scene.add(next.root);
    old.dispose();
    this.model = next;
  }

  dispose(): void {
    this.model.dispose();
  }
}
