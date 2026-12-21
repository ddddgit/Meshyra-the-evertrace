import { MOVES, MOVE_ORDER, PATHS, PATH_CARDS, PATH_SLOTS, PATH_ULTS, PATH_ULT_SCALE, UPGRADES, type PathCardShape } from '../game/data';
import type { Game } from '../game/Game';
import { ICONS, routeOrb, skillIcon } from './Hud';
import { el, oHead } from './Menus';

/**
 * "View my build" (Tab): basic attack, learned moves, passive stacks and current stats, as the level-up's cards. In
 * Chapter 1 the skills are her route's (RouteSkills): its starting skill, the skills she holds, its Ultimate and the
 * ones still to come.
 */
export class BuildPanel {
  private readonly overlay: HTMLElement;
  private readonly list: HTMLElement;

  constructor(root: HTMLElement, private readonly game: Game, onClose: () => void) {
    this.overlay = el(`
      <div class="overlay o-screen hidden" id="buildOverlay">
        <div class="o-wrap" style="--o-w:1100px">
          ${oHead('My build', 'Skills &amp; Passives', 'Everything Meshyra has picked up so far.')}
          <div class="o-grid buildList"></div>
          <div class="o-actions">
            <button class="o-btn primary" id="buildCloseBtn"><span class="o-key">Tab</span>Back</button>
          </div>
        </div>
      </div>`);
    root.append(this.overlay);
    this.list = this.overlay.querySelector('.buildList')!;
    this.overlay.querySelector('#buildCloseBtn')!.addEventListener('click', onClose);
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  open(): void {
    this.render();
    this.overlay.classList.remove('hidden');
  }

  close(): void {
    this.overlay.classList.add('hidden');
  }

  private render(): void {
    const p = this.game.player!;
    const kv = (rows: [string, string][]) => `<div class="o-kv">${rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
    const card = (icon: string, name: string, level: number, kind: string, desc: string, stats: [string, string][]) =>
      `<div class="o-card"><div class="o-top"><span class="o-ic">${icon}</span><h4>${name}</h4><span class="o-badge">Lv ${level}</span></div>` +
      `<div class="o-cline"><span>${kind}</span><i></i></div><p>${desc}</p>${kv(stats)}</div>`;
    const items: string[] = [];
    const chip = (icon: string, text: string) => `<span><i class="o-ic">${icon}</i>${text}</span>`;
    if (this.game.mode === 'chapter1') items.push(...this.routeCards(card, chip));
    else items.push(...this.moveCards(card, chip));
    const passives = [...p.passives].map(([id, n]) => {
      const u = UPGRADES.find((x) => x.id === id)!;
      return chip(skillIcon(id, u.icon), `${u.name} ×${n}`);
    });
    items.push(
      `<div class="o-card wide"><h4>Passives &amp; vitamins</h4>${passives.length ? `<div class="o-chips">${passives.join('')}</div>` : '<p class="o-note">None yet: pick some on level-up.</p>'}</div>`,
    );
    const stats: [string, string][] = [
      ['HP', `${Math.ceil(p.hp)} / ${Math.round(p.maxHp)}`],
      ...(p.shield >= 0.5 ? [['Shield', String(Math.ceil(p.shield))] as [string, string]] : []),
      ['Speed', p.speed.toFixed(1)],
      ['Crit', `${Math.round(p.crit * 100)}%`],
      ['Armor', `${Math.round(p.armor * 100)}%`],
      ['Regen', `${p.regen.toFixed(1)}/s`],
      ['Magnet', p.magnet.toFixed(1)],
      ['Ult charge', `×${p.ultRate.toFixed(2)}`],
      ['Overheal', `${Math.round(p.overheal * 100)}%`],
    ];
    items.push(`<div class="o-card wide"><h4>Stats</h4>${kv(stats)}</div>`);
    this.list.innerHTML = items.join('');
  }

  /** Chapter 1: her route's starting skill, the skills she holds, its Ultimate, and those still to come. */
  private routeCards(card: CardFn, chip: (icon: string, text: string) => string): string[] {
    const g = this.game;
    const p = g.player!;
    const path = g.path;
    if (!path) return ['<div class="o-card wide off"><h4>No route yet</h4><p class="o-note">Take one of the five flames from the altar by the courtyard\'s fountain: its route\'s starting skill becomes her first attack.</p></div>'];
    const rs = g.routeSkills;
    const route = PATHS[path];
    const orb = routeOrb(route.color);
    const s = route.starter;
    const out: string[] = [];
    const lvl = rs.starterLevel;
    out.push(
      card(skillIcon(s.element, orb), s.name, lvl, `${route.name} route · first attack`, 'Flies at the nearest foe on its own, in Fire Bolt\'s place.', [
        ['Damage', (s.damage * lvl * (p.basicDamage / p.def.damage)).toFixed(1)],
        ['Every', `${g.combat.basicInterval().toFixed(2)}s`],
        ['Bolts', `×${s.bolts + Math.max(0, p.projectiles - p.def.projectiles)}`],
      ]),
    );
    for (const held of p.routeSkills) {
      const c = rs.card(held.id);
      if (!c) continue;
      out.push(
        card(skillIcon(c.id, orb), c.name, held.level, `${route.name} route · ${SHAPE[c.shape]}`, c.desc, [
          [c.shape === 'shield' ? 'Absorbs' : 'Damage', (c.shape === 'shield' ? (c.absorb ?? 0) * held.level * rs.size(c, held.level) : rs.scaled(c.damage, held.level)).toFixed(1)],
          ['Every', `${rs.cooldown(c, held.level).toFixed(1)}s`],
        ]),
      );
    }
    const u = PATH_ULTS[path];
    out.push(
      card(skillIcon(u.id, ICONS.ult), u.name, 1, `${route.name} route · Ultimate (R)`, u.desc, [
        ['Damage', `${(p.ultDamage * PATH_ULT_SCALE).toFixed(0)} a foe`],
        ['Charged', `${Math.floor(p.ult)}%`],
      ]).replace('<span class="o-badge">Lv 1</span>', '<span class="o-badge">R</span>'),
    );
    const held = new Set(p.routeSkills.map((x) => x.id));
    const rest = PATH_CARDS[path].filter((c) => !held.has(c.id));
    if (rest.length) {
      const full = p.routeSkills.length >= PATH_SLOTS;
      out.push(
        `<div class="o-card wide off"><h4>Not learned yet${full ? ' <em>— her five slots are full: these come as swaps</em>' : ''}</h4><div class="o-chips">${rest
          .map((c) => chip(skillIcon(c.id, orb), `${c.name}${p.level < c.unlock ? ` (Lv ${c.unlock})` : ''}`))
          .join('')}</div></div>`,
      );
    }
    return out;
  }

  /** Endless: Fire Bolt, the learned moves, and the moves of her route still to come. */
  private moveCards(card: CardFn, chip: (icon: string, text: string) => string): string[] {
    const p = this.game.player!;
    const combat = this.game.combat;
    const b = p.def.basic;
    const items: string[] = [];
    items.push(
      card(ICONS.basic, b.name, p.basicLevel, 'Basic attack', 'Levels up on its own every 4 player levels.', [
        ['Damage', p.basicDamage.toFixed(1)],
        ['Every', `${p.fireRate.toFixed(2)}s`],
        ['Projectiles', `×${p.projectiles}`],
      ]),
    );
    for (const id of MOVE_ORDER) {
      const m = MOVES[id];
      const lvl = p.moves[id];
      if (!lvl) continue;
      items.push(
        card(id === 'fireball' ? ICONS.fireball : m.icon, m.name, lvl, m.classText, m.desc, [
          [m.damageLabel ?? 'Damage', combat.moveDamage(id).toFixed(1)],
          ['Every', m.cooldown ? `${combat.moveCooldown(id).toFixed(1)}s` : 'always on'],
        ]),
      );
    }
    const unlearned = MOVE_ORDER.filter((id) => !p.moves[id] && (!MOVES[id].route || this.game.routeUnlocked(MOVES[id].route!)));
    if (unlearned.length) {
      items.push(
        `<div class="o-card wide off"><h4>Not learned yet</h4><div class="o-chips">${unlearned
          .map((id) => chip(MOVES[id].icon, `${MOVES[id].name}${p.level < MOVES[id].minPlayerLevel ? ` (Lv ${MOVES[id].minPlayerLevel})` : ''}`))
          .join('')}</div></div>`,
      );
    }
    return items;
  }
}

type CardFn = (icon: string, name: string, level: number, kind: string, desc: string, stats: [string, string][]) => string;

/** A route card's kind, as the build panel names it. */
const SHAPE: Record<PathCardShape, string> = {
  burst: 'Area burst',
  zone: 'Zone',
  nova: 'Burst round her',
  front: 'Ahead of her',
  beam: 'Beam',
  darts: 'Darts',
  shield: 'Shield',
};
