import {
  CATEGORY_STRIPES,
  DEFENSE,
  LEVEL_UP,
  MOVES,
  MOVE_ORDER,
  ORBIT,
  PATHS,
  UPGRADES,
  UPGRADE_EFFECTS,
  ULTIMATE,
  type MoveId,
  type UpgradeDef,
  type UpgradeId,
} from '../game/data';
import type { Game } from '../game/Game';
import type { RouteOffer } from '../game/RouteSkills';
import type { Player } from '../game/Player';
import { ICONS, routeOrb, skillIcon } from './Hud';
import { el } from './Menus';

export type Choice =
  | { kind: 'move'; key: string; id: MoveId; card: CardView }
  | { kind: 'route'; key: string; offer: RouteOffer; card: CardView }
  | { kind: 'upgrade'; key: string; id: UpgradeId; card: CardView };

interface CardView {
  icon: string;
  name: string;
  tag: string;
  isNew: boolean;
  sub: string;
  classText: string;
  desc: string;
  stripes: [string, string];
  /** Already-escaped HTML: "Damage 39 → <b>78</b>" lines. */
  stats: string[];
}

export interface LevelUpCallbacks {
  onPick(choice: Choice): void;
  onSkip(): void;
  onViewBuild(): void;
  onToast(message: string): void;
  onSound(kind: 'refresh' | 'banish'): void;
}

/**
 * The level-up screen: an "Ascension — Level N" heading, three blessing cards, and the
 * run-limited Refresh (F) / Skip (X) / Banish (Z) buttons, build pills and
 * the "View my build" (Tab) button.
 */
export class LevelUp {
  refreshes: number = LEVEL_UP.refreshes;
  skips: number = LEVEL_UP.skips;
  banishes: number = LEVEL_UP.banishes;
  readonly banished = new Set<string>();
  banishArmed = false;
  choices: Choice[] = [];
  private readonly overlay: HTMLElement;
  private readonly grid: HTMLElement;

  constructor(root: HTMLElement, private readonly game: Game, private readonly cb: LevelUpCallbacks) {
    this.overlay = el(`
      <div class="overlay hidden" id="levelOverlay">
        <div class="lvlWrap">
          <div class="lvlHead">
            <div class="lvlEyebrow">Ascension</div>
            <div class="lvlTitle"><i></i><span id="levelBanner">Level II</span><i></i></div>
            <div class="lvlLead">Choose one blessing to continue.</div>
            <div class="lvlDivider"><i></i><b></b><i></i></div>
          </div>
          <div class="choiceGrid" id="choiceGrid"></div>
          <div class="lvlActions">
            <button id="refreshBtn"><span class="kKey">F</span>Reroll · <span data-n="refresh">2</span></button>
            <button id="skipBtn" title="Skip for +${LEVEL_UP.skipXp} XP"><span class="kKey">X</span>Skip · <span data-n="skip">2</span></button>
            <button id="banishBtn" title="Then pick a card to remove it for this run"><span class="kKey">Z</span>Banish · <span data-n="banish">1</span></button>
          </div>
          <div class="buildRow">
            <span class="buildLabel">Current build</span><i class="vr"></i>
            <div id="buildPill"></div><i class="vr"></i>
            <button id="viewBuildBtn"><span class="kKey">Tab</span>View build</button>
          </div>
          <p class="lvlHelp"><i></i><span data-n="help">Choose with 1 / 2 / 3.</span><i></i></p>
        </div>
      </div>`);
    root.append(this.overlay);
    this.grid = this.overlay.querySelector('#choiceGrid')!;
    this.overlay.querySelector('#refreshBtn')!.addEventListener('click', () => this.refresh());
    this.overlay.querySelector('#skipBtn')!.addEventListener('click', () => this.skip());
    this.overlay.querySelector('#banishBtn')!.addEventListener('click', () => this.toggleBanish());
    this.overlay.querySelector('#viewBuildBtn')!.addEventListener('click', () => cb.onViewBuild());
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  /** New run: restore Refresh / Skip / Banish uses and clear the banish list. */
  resetRun(): void {
    this.refreshes = LEVEL_UP.refreshes;
    this.skips = LEVEL_UP.skips;
    this.banishes = LEVEL_UP.banishes;
    this.banished.clear();
    this.banishArmed = false;
    this.close();
  }

  open(level: number): void {
    this.overlay.querySelector('#levelBanner')!.textContent = `Level ${roman(level)}`;
    this.banishArmed = false;
    this.choices = this.roll();
    this.render();
    this.overlay.classList.remove('hidden');
  }

  close(): void {
    this.overlay.classList.add('hidden');
    this.banishArmed = false;
  }

  /** Click or 1/2/3. While Banish is armed, the picked card is banished instead. */
  pick(index: number): void {
    const c = this.choices[index];
    if (!c) return;
    if (this.banishArmed) {
      this.banished.add(c.key);
      this.banishes--;
      this.banishArmed = false;
      const shown = new Set(this.choices.map((x) => x.key));
      const replacement = this.pool().find((x) => !shown.has(x.key));
      if (replacement) this.choices[index] = replacement;
      else this.choices.splice(index, 1);
      this.cb.onToast(`Banished ${c.card.name} for this run`);
      this.cb.onSound('banish');
      this.render();
      return;
    }
    this.cb.onPick(c);
  }

  refresh(): void {
    if (this.refreshes <= 0) return;
    this.refreshes--;
    this.banishArmed = false;
    this.choices = this.roll();
    this.cb.onSound('refresh');
    this.render();
  }

  skip(): void {
    if (this.skips <= 0) return;
    this.skips--;
    this.cb.onSkip();
  }

  toggleBanish(): void {
    if (this.banishes <= 0) return;
    this.banishArmed = !this.banishArmed;
    if (this.banishArmed) this.cb.onToast('Click a card (or press 1/2/3) to banish it for this run');
    this.render();
  }

  // ------------------------------------------------------------ choice pool

  /** Every offer currently allowed, shuffled. */
  private pool(): Choice[] {
    const p = this.game.player!;
    const out: Choice[] = [];
    // Chapter 1: her route's skills (RouteSkills) in place of the moves, which are not hers there
    // (and Endless, played with one of the five routes)
    const chapter = this.game.pathKit;
    for (const offer of chapter ? this.game.routeSkills.offers() : []) {
      const key = `route:${offer.id}`;
      if (!this.banished.has(key)) out.push({ kind: 'route', key, offer, card: this.routeCard(offer) });
    }
    for (const id of chapter ? [] : MOVE_ORDER) {
      const m = MOVES[id];
      const key = `move:${id}`;
      const lvl = p.moves[id];
      if (this.banished.has(key) || lvl >= m.maxLevel) continue;
      // Route skills only appear once that route is hers: unlocked by the story, or picked for an Endless run.
      // (Fireball is the exception: it is Meshy's own from the start, on key 3, and can be levelled at once.)
      if (m.route && id !== 'fireball' && !this.game.routeUnlocked(m.route)) continue;
      if (!lvl && p.level < m.minPlayerLevel) continue;
      out.push({ kind: 'move', key, id, card: this.moveCard(id) });
    }
    for (const u of UPGRADES) {
      const key = `upg:${u.id}`;
      if (this.banished.has(key) || (p.passives.get(u.id) ?? 0) >= u.maxStacks) continue;
      out.push({ kind: 'upgrade', key, id: u.id, card: this.upgradeCard(u) });
    }
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  private roll(): Choice[] {
    const all = this.pool();
    const picks = all.slice(0, LEVEL_UP.choices);
    // Moves are few next to passives; give them a fair chance to show up.
    if (!picks.some((c) => c.kind === 'move' || c.kind === 'route') && Math.random() < 0.45) {
      const move = all.find((c) => c.kind === 'move' || c.kind === 'route');
      if (move && picks.length) picks[picks.length - 1] = move;
    }
    return picks;
  }

  // ------------------------------------------------------------ card content

  private moveCard(id: MoveId): CardView {
    const p = this.game.player!;
    const combat = this.game.combat;
    const m = MOVES[id];
    const lvl = p.moves[id];
    const next = lvl + 1;
    const dmgNow = lvl ? combat.moveDamage(id, lvl) : 0;
    const dmgNext = combat.moveDamage(id, next);
    const stats: string[] = [];
    const label = m.damageLabel ?? 'Damage';
    const note = m.damageNote ? ` ${m.damageNote}` : '';
    stats.push(lvl ? `${label} ${dmgNow.toFixed(1)} → <b>${dmgNext.toFixed(1)}</b>${note}` : `${label} <b>${dmgNext.toFixed(1)}</b>${note}`);
    if (m.cooldown) {
      const cdNow = combat.moveCooldown(id, lvl);
      const cdNext = combat.moveCooldown(id, next);
      stats.push(lvl ? `Cooldown ${cdNow.toFixed(1)}s → <b>${cdNext.toFixed(1)}s</b>` : `Cooldown <b>${cdNext.toFixed(1)}s</b>`);
    } else {
      const w = (n: number) => ORBIT.wispsBase + n;
      stats.push(lvl ? `Wisps ${w(lvl)} → <b>${w(next)}</b> · always on` : `Wisps <b>${w(next)}</b> · always on`);
    }
    return {
      icon: id === 'fireball' ? ICONS.fireball : m.icon,
      name: m.name,
      tag: lvl ? 'Move upgrade' : 'Move',
      isNew: !lvl,
      sub: lvl ? `Move Lv.${lvl} → Lv.${next}` : 'New move',
      classText: m.classText,
      desc: m.desc,
      stripes: m.stripes,
      stats,
    };
  }

  /** A card for one of her route's skills (Chapter 1): new, an upgrade, or a swap for one she holds. */
  private routeCard(offer: RouteOffer): CardView {
    const g = this.game;
    const rs = g.routeSkills;
    const path = g.path!;
    const route = PATHS[path];
    const c = rs.card(offer.id);
    const s = route.starter;
    const held = rs.level(offer.id);
    const next = offer.replace ? rs.level(offer.replace) : held + 1;
    const now = offer.replace ? 0 : held;
    const stats: string[] = [];
    // the starting skill's numbers are its own (Combat.releaseStarter); a card's are RouteSkills'
    const base = c ? c.damage : s.damage * (g.player!.basicDamage / g.player!.def.damage);
    const dmg = (lvl: number) => (c ? rs.scaled(base, lvl) : base * lvl);
    stats.push(now ? `Damage ${dmg(now).toFixed(0)} → <b>${dmg(next).toFixed(0)}</b>` : `Damage <b>${dmg(next).toFixed(0)}</b>`);
    const cd = (lvl: number) => (c ? rs.cooldown(c, lvl) : Math.max(0.5, s.cooldown - s.cdStep * (lvl - 1)));
    stats.push(now ? `Cooldown ${cd(now).toFixed(1)}s → <b>${cd(next).toFixed(1)}s</b>` : `Cooldown <b>${cd(next).toFixed(1)}s</b>`);
    if (next === 3) stats.push(`Lv 3: <b>${c ? c.lv3Text : s.lv3Text}</b>`);
    const orb = routeOrb(route.color);
    return {
      icon: skillIcon(offer.id, orb),
      name: rs.nameOf(offer.id),
      tag: offer.replace ? 'Swap' : held ? 'Skill upgrade' : 'Route skill',
      isNew: !held && !offer.replace,
      sub: offer.replace ? `Takes ${rs.nameOf(offer.replace)}'s place — Lv.${next}` : held ? `Lv.${held} → Lv.${next}` : 'New skill',
      classText: `${route.name} route`,
      desc: c ? c.desc : `Her first attack. ${s.name} flies at the nearest foe on its own.`,
      stripes: [route.color, route.color],
      stats,
    };
  }

  private upgradeCard(u: UpgradeDef): CardView {
    const p = this.game.player!;
    const stacks = p.passives.get(u.id) ?? 0;
    return {
      icon: skillIcon(u.id, u.icon),
      name: u.name,
      tag: u.category,
      isNew: !stacks,
      sub: stacks ? `Stack ×${stacks} → ×${stacks + 1}` : u.newSub,
      classText: u.category === 'Vitamin' ? 'Vitamin · Passive' : `Passive · ${u.category}`,
      desc: u.desc,
      stripes: CATEGORY_STRIPES[u.category],
      stats: this.game.path ? routeUpgradeStats(u.id, p, this.game) : upgradeStats(u.id, p),
    };
  }

  // ------------------------------------------------------------ render

  private render(): void {
    const p = this.game.player!;
    this.grid.innerHTML = '';
    this.choices.forEach((c, i) => {
      const v = c.card;
      // "Damage 39 → <b>78</b>" becomes a label on the left and its numbers on the right
      const rows = v.stats.map((line) => {
        const at = line.search(/[\d×+]|<b>/);
        return `<div><span>${line.slice(0, at).trim()}</span><em>${line.slice(at).replace('→', '<i>→</i>')}</em></div>`;
      });
      const b = el<HTMLButtonElement>(`
        <button class="choice${this.banishArmed ? ' banishTarget' : ''}" style="--tint:${v.stripes[0]}">
          <span class="ctag">${v.tag}</span>
          ${v.isNew ? '<span class="newBadge">New</span>' : `<span class="stepBadge">${v.sub.replace(/^Move /, '').replace(/Lv\./g, 'Lv ')}</span>`}
          <div class="cart"><span class="bigIc">${v.icon}</span></div>
          <h4>${v.name}</h4>
          <div class="cline"><i></i><span>${v.classText}</span><i></i></div>
          <p>${v.desc}</p>
          ${rows.length ? `<div class="cstats">${rows.join('')}</div>` : ''}
          <div class="cpick"><span class="kKey">${i + 1}</span>${this.banishArmed ? 'Banish this' : 'Select blessing'}</div>
        </button>`);
      b.addEventListener('click', () => this.pick(i));
      this.grid.append(b);
    });

    const n = (k: string) => this.overlay.querySelector<HTMLElement>(`[data-n="${k}"]`)!;
    n('refresh').textContent = String(this.refreshes);
    n('skip').textContent = String(this.skips);
    n('banish').textContent = String(this.banishes);
    this.overlay.querySelector<HTMLButtonElement>('#refreshBtn')!.disabled = this.refreshes <= 0;
    this.overlay.querySelector<HTMLButtonElement>('#skipBtn')!.disabled = this.skips <= 0;
    const banish = this.overlay.querySelector<HTMLButtonElement>('#banishBtn')!;
    banish.disabled = this.banishes <= 0;
    banish.classList.toggle('armed', this.banishArmed);

    n('help').textContent = this.banishArmed ? 'Pick a card to banish it for this run.' : 'Choose with 1 / 2 / 3.';

    const pills: string[] = [];
    // her first attack and skills: in Chapter 1 her route's (RouteSkills), elsewhere Fire Bolt and the moves
    const path = this.game.path;
    if (path) {
      const rs = this.game.routeSkills;
      for (const held of p.routeSkills) pills.push(`<span><i class="bIc">${skillIcon(held.id)}</i>${rs.nameOf(held.id)} ${roman(held.level)}</span>`);
    } else if (this.game.mode !== 'chapter1') pills.push(`<span><i class="bIc">${ICONS.basic}</i>${p.def.basic.name} ${roman(p.basicLevel)}</span>`);
    for (const id of MOVE_ORDER) {
      if (p.moves[id]) pills.push(`<span><i class="bIc">${id === 'fireball' ? ICONS.fireball : MOVES[id].icon}</i>${MOVES[id].name} ${roman(p.moves[id])}</span>`);
    }
    for (const [id, count] of p.passives) {
      const u = UPGRADES.find((x) => x.id === id)!;
      pills.push(`<span title="${u.name}"><i class="bIc">${skillIcon(u.id, u.icon)}</i>${u.name} ${roman(count)}</span>`);
    }
    this.overlay.querySelector('#buildPill')!.innerHTML = pills.join('<i class="dotSep">·</i>');
  }
}

/** 1 → I, 4 → IV … for levels and stacks. */
function roman(n: number): string {
  const parts: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  let left = Math.max(1, Math.floor(n));
  for (const [value, mark] of parts) {
    while (left >= value) {
      out += mark;
      left -= value;
    }
  }
  return out;
}

/** Before → after lines for a passive / vitamin. */
/**
 * Chapter 1, a route taken: the shared passives as they work on her route's skills (RouteSkills, Combat.releaseStarter).
 * Power Fang raises every skill's damage, Rapid Bond quickens every cooldown, Split Shot adds a bolt to the starting
 * skill, Star Charge charges the route's Ultimate faster and makes it bigger. The rest are as anywhere.
 */
function routeUpgradeStats(id: UpgradeId, p: Player, game: Game): string[] {
  const fx = UPGRADE_EFFECTS;
  const dmg = p.damage / p.def.damage;
  const pace = p.fireRate / p.def.fireRate;
  const starter = PATHS[game.path!].starter;
  switch (id) {
    case 'dmg':
      return [`Every route skill ×${dmg.toFixed(2)} → <b>×${(dmg * fx.dmgMult).toFixed(2)}</b>`];
    case 'rate':
      return [`Cooldowns ×${pace.toFixed(2)} → <b>×${(pace * fx.rateMult).toFixed(2)}</b>`];
    case 'proj': {
      const bolts = starter.bolts + Math.max(0, p.projectiles - p.def.projectiles);
      return [`${starter.name} bolts ${bolts} → <b>${bolts + fx.projBonus}</b>`];
    }
    case 'ult':
      return [
        `Charge rate ×${p.ultRate.toFixed(2)} → <b>×${(p.ultRate * fx.ultRateMult).toFixed(2)}</b>`,
        `Ultimate size ×${p.ultSize.toFixed(2)} → <b>×${(p.ultSize * fx.ultSizeMult).toFixed(2)}</b>`,
      ];
    default:
      return upgradeStats(id, p);
  }
}

function upgradeStats(id: UpgradeId, p: Player): string[] {
  const fx = UPGRADE_EFFECTS;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  switch (id) {
    case 'dmg':
      return [`Basic damage ${p.basicDamage.toFixed(1)} → <b>${(p.basicDamage * fx.dmgMult).toFixed(1)}</b>`];
    case 'rate':
      return [`Attack every ${p.fireRate.toFixed(2)}s → <b>${(p.fireRate * fx.rateMult).toFixed(2)}s</b>`];
    case 'speed':
      return [`Move speed ${p.speed.toFixed(1)} → <b>${(p.speed * fx.speedMult).toFixed(1)}</b>`];
    case 'hp':
      return [`Max HP ${Math.round(p.maxHp)} → <b>${Math.round(p.maxHp + fx.hpBonus)}</b>`, `Heal <b>+${fx.hpHeal}</b> now`];
    case 'proj':
      return [`Projectiles ${p.projectiles} → <b>${p.projectiles + fx.projBonus}</b>`];
    case 'magnet':
      return [`Pickup radius ${p.magnet.toFixed(1)} → <b>${(p.magnet * fx.magnetMult).toFixed(1)}</b>`];
    case 'regen':
      return [`Regen ${p.regen.toFixed(1)} → <b>${(p.regen + fx.regenBonus).toFixed(1)} HP/s</b>`];
    case 'ult':
      return [
        `Charge rate ×${p.ultRate.toFixed(2)} → <b>×${(p.ultRate * fx.ultRateMult).toFixed(2)}</b>`,
        `Blast radius ${(ULTIMATE.radius * p.ultSize).toFixed(1)} → <b>${(ULTIMATE.radius * p.ultSize * fx.ultSizeMult).toFixed(1)}</b>`,
      ];
    case 'armor': {
      const next = Math.min(DEFENSE.armorCap, p.armor + fx.armorBonus);
      return [`Damage taken ${pct(1 - p.armor)} → <b>${pct(1 - next)}</b>`];
    }
    case 'crit': {
      const next = Math.min(DEFENSE.critCap, p.crit + fx.critBonus);
      return [`Status chance ${pct(p.crit)} → <b>${pct(next)}</b>`, `Crits deal <b>×${DEFENSE.critMultiplier}</b> damage`];
    }
    case 'overheal':
      return [`Overheal ${pct(p.overheal)} → <b>${pct(p.overheal + fx.overhealBonus)}</b>`, `Shield max <b>${DEFENSE.shieldMax}</b>`];
  }
}
