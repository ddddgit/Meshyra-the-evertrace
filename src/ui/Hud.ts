import { EFFECT_LABELS, ELEMENTS, GAVE_WAY } from '../vfx/elemental/index.js';
import { ARENA, BODY_TEST, CAST_TEST, MONSTER_SKILLS, SANDBOX_ROWS, CHAPTER1, CHAPTER2, ELEMENT_COLORS, DEFENSE, MONSTER_TEST, DUMPLING, castClips, ENEMIES, MOVES, MOVE_ORDER, ROUTES, ROUTE_ORDER, PATHS, PATH_CARDS, PATH_ORDER, PATH_SLOTS, PATH_ULTS, SKILL_ICONS, STORY, SKILL_TEST, STREAK, UPGRADES, ZONES, zoneIndexAt, type PathId, type RouteId, type StarterDef } from '../game/data';
import type { Game } from '../game/Game';
import { mapPaths, zoneAt } from '../game/Forest';
import { el } from './Menus';

export interface HudCallbacks {
  onUltimate(): void;
  onResetCamera(): void;
}

/** Visible radius of the minimap, in world units. */
const MAP_RANGE = 46;
const MAP_PX = 150;

/**
 * In-run HUD:
 *  top-left     title block (place, chapter line, name and level, HP/XP, shield, evo pips, route slots)
 *  top-centre   mode, run timer, BOSS in M:SS, boss bar
 *  top-right    square minimap, kills, gems, kill streak
 *  bottom-left  the current goal, then passives and the controls
 *  bottom-right skill bar (basic, learned moves, Ultimate R)
 */
export class Hud {
  private readonly rootEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly debugEl: HTMLElement;
  private readonly testEl: HTMLElement;
  private readonly monsterEl: HTMLElement;
  private readonly dumplingEl: HTMLElement;
  private readonly castEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly monsterSkillsEl: HTMLElement;
  private readonly sandboxRowsEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly mapCtx: CanvasRenderingContext2D;
  private readonly refs: Record<string, HTMLElement> = {};
  private readonly last = new Map<string, string>();
  private toastTimer = 0;
  private hintTimer = 0;
  private mapTimer = 0;
  private lastStreak = 0;

  constructor(root: HTMLElement, private readonly game: Game, private readonly cb: HudCallbacks) {
    this.rootEl = el(`
      <div id="hud" class="hidden">
        <div class="hudShade"></div>

        <div id="titleBlock">
          <div class="brand">Meshyra: The Evertrace</div>
          <div class="place" data-r="zoneName"></div>
          <div class="chapterLine"><span data-r="zoneIdx"></span><span class="ztag" data-r="zoneDiff"></span></div>
          <div class="rule"></div>
          <div class="who">
            <span data-r="name"></span><i>/</i><span>LV <b data-r="level">01</b></span>
            <span class="evoPips"><span class="on"></span><span data-r="pip2"></span><span data-r="pip3"></span></span>
            <span class="routeSlots" data-r="slots" title="Route slots: Fire, Water, Electric"></span>
            <span class="evoTxt" data-r="evoTxt"></span>
          </div>
          <div class="barRow"><span class="barLabel">HP</span>
            <div class="track"><div class="fill hp" data-r="hpFill"></div><div class="fill shield" data-r="shieldFill"></div></div>
            <span class="barVal" data-r="hpTxt"></span></div>
          <div class="barRow"><span class="barLabel">XP</span>
            <div class="track"><div class="fill xp" data-r="xpFill"></div></div>
            <span class="barVal" data-r="xpTxt"></span></div>
        </div>

        <div id="zoneBar">
          <div class="modeLine"><i></i><span data-r="modeTxt">Story</span><i></i></div>
          <div class="clock" data-r="time">00:00</div>
          <div class="bossIn" data-r="bossIn">Boss in <b data-r="bossInTxt">1:15</b></div>
          <div id="bossBar" class="hidden" data-r="bossBar">
            <div class="bossHead"><span><span data-r="bossName">Thornmaw</span> <em data-r="bossTag"></em></span><span data-r="bossHp"></span></div>
            <div class="track"><div class="fill" data-r="bossFill"></div></div>
          </div>
        </div>

        <div id="rightHud">
          <div id="minimapWrap"><canvas id="minimap" width="${MAP_PX * 2}" height="${MAP_PX * 2}"></canvas></div>
          <div class="tally"><span title="Defeated"><i class="skull">✕</i><b data-r="kills">0</b></span><span title="Gems"><i class="dia"></i><b data-r="gems">0</b></span></div>
          <div id="streakBox" data-r="streakBox">
            <div class="slabel">Streak</div>
            <div class="sval" data-r="streak">×0</div>
            <div class="sdecay"><i data-r="streakDecay"></i></div>
          </div>
        </div>

        <div id="questBlock">
          <i class="dia big"></i>
          <div class="qText"><div class="qLabel" data-r="qLabel"></div><div class="qTitle" data-r="qTitle"></div></div>
          <div class="qCount" data-r="qCount"></div>
        </div>
        <div id="footRow">
          <div class="passiveRow" data-r="passives"></div>
          <span class="footSep"></span>
          <span class="keys"><b>W A S D</b> <em>Move</em><i>•</i><b>Shift</b> <em>Walk / Run</em><i>•</i><b>Z</b> <em>Stroll</em><i>•</i><b>Space</b> <em>Dash</em><i>•</i><b>F</b> <em>Jump</em>${import.meta.env.DEV ? '<i>•</i><b>T</b> <em>Skills</em>' : ''}</span>
          <span id="viewHint" class="keys"><i>•</i><b>E</b> <em>Interact</em><i>•</i><b>Scroll</b> <em>Zoom</em><i>•</i><b>C</b> <em>Reset view</em><i>•</i><b>Tab</b> <em>Build</em><i>•</i><b>Esc</b> <em>Pause</em></span>
        </div>

        <div id="skillBar">
          <div class="skillRow" data-r="skills"></div>
        </div>
      </div>`);
    this.toastEl = el(`<div id="toast"></div>`);
    this.routeIntroEl = el(`<div id="routeIntro" aria-live="polite"></div>`);
    root.append(this.routeIntroEl);
    // Debug readout: slope under Meshy and her speed as a share of flat speed. Shown with ?debug in the URL or the ` key.
    this.debugEl = el(`<div id="debugReadout" class="${import.meta.env.DEV && new URLSearchParams(location.search).has('debug') ? '' : 'hidden'}"></div>`);
    root.append(this.debugEl);
    this.testEl = el(`<div id="skillTest" class="testPanel shut">${skillTestList()}</div>`);
    root.append(this.testEl);
    this.monsterEl = el(`<div id="monsterTest" class="testPanel shut">${monsterTestList()}</div>`);
    root.append(this.monsterEl);
    this.dumplingEl = el(`<div id="dumplingTest" class="testPanel shut">${dumplingTestList()}</div>`);
    root.append(this.dumplingEl);
    this.castEl = el(`<div id="castTest" class="testPanel shut">${castTestList()}</div>`);
    root.append(this.castEl);
    this.bodyEl = el(`<div id="bodyTest" class="testPanel shut">${bodyTestList()}</div>`);
    root.append(this.bodyEl);
    this.monsterSkillsEl = el(`<div id="monsterSkills" class="testPanel shut">${monsterSkillsList()}</div>`);
    root.append(this.monsterSkillsEl);
    this.sandboxRowsEl = el(`<div id="sandboxRows" class="testPanel shut">${sandboxRowsList()}</div>`);
    root.append(this.sandboxRowsEl);
    // The seven test lists above are developer tools: on the dev server only. In the built game players get they are
    // taken off the page again, and their keys do nothing (Game.ts, 2026-12-21).
    if (!import.meta.env.DEV) for (const list of [this.testEl, this.monsterEl, this.dumplingEl, this.castEl, this.bodyEl, this.monsterSkillsEl, this.sandboxRowsEl]) list.remove();
    root.append(this.rootEl, this.toastEl);
    this.rootEl.querySelectorAll<HTMLElement>('[data-r]').forEach((n) => (this.refs[n.dataset.r!] = n));
    this.hintEl = this.rootEl.querySelector('#viewHint')!;
    const canvas = this.rootEl.querySelector<HTMLCanvasElement>('#minimap')!;
    this.mapCtx = canvas.getContext('2d')!;
    this.mapCtx.scale(2, 2);
  }

  show(): void {
    this.rootEl.classList.remove('hidden');
  }

  hide(): void {
    this.rootEl.classList.add('hidden');
    this.toastEl.classList.remove('show');
  }

  /** Out of sight at once (under the opening video), or fading back in (as the game comes up after it). */
  veil(on: boolean): void {
    this.rootEl.classList.toggle('veiled', on);
  }

  /** New run: portrait, name, type badge, pips, empty skill bar, show the hint again. */
  startRun(def: StarterDef): void {
    this.last.clear();
    this.refs.name.textContent = def.name;
    this.setEvolution(0);
    this.renderSkillBar();
    this.hintEl.classList.remove('fade');
    this.hintTimer = 9;
    this.lastStreak = 0;
  }

  /**
   * The route slots by her name. Endless: the three routes (Fire, Water, Electric). Chapter 1: its five routes
   * (PATHS), the one she took on the altar lit in its colour (with the Fire Shard's gold once she carries it).
   */
  private renderSlots(): void {
    const g = this.game;
    if (g.pathKit) {
      const path = g.path;
      const shard = g.chapter.data.shardTaken;
      const key = `path:${path ?? '-'}:${shard ? 1 : 0}`;
      if (this.last.get('slots') === key) return;
      this.last.set('slots', key);
      this.refs.slots.title = path ? `Her route: ${PATHS[path].name}` : 'Routes: Thunder, Water, Poison, Fire, Frost — take a flame from the altar in the courtyard';
      this.refs.slots.innerHTML = PATH_ORDER.map((id) => {
        const r = PATHS[id];
        const lit = id === path;
        return `<span class="slot${lit ? ' lit' : ''}${lit && shard ? ' shard' : ''}" data-route="${id}" style="--c:${r.color}" title="${r.name} route${lit ? ' — hers' : path ? '' : ' — not taken yet'}">${skillIcon(`hand:${id}`, lit ? '<i class="pathDot"></i>' : '')}</span>`;
      }).join('');
      return;
    }
    const key = ROUTE_ORDER.map((id) => (g.routeUnlocked(id) ? (id === 'fire' && g.mode === 'chapter1' && g.chapter.data.shardTaken ? 2 : 1) : 0)).join('');
    if (this.last.get('slots') === key) return;
    this.last.set('slots', key);
    this.refs.slots.innerHTML = ROUTE_ORDER.map((id, i) => {
      const state = key[i];
      const r = ROUTES[id];
      return `<span class="slot${state !== '0' ? ' lit' : ''}${state === '2' ? ' shard' : ''}" data-route="${id}" style="--c:${r.color}" title="${r.name} route${state === '0' ? ' — empty' : ' — lit'}">${state === '0' ? '' : r.icon}</span>`;
    }).join('');
  }

  /** Play the slot-lighting flare (Fire unlocking, and again when the Fire Shard sets its gold pattern). */
  lightSlot(route: RouteId): void {
    this.renderSlots();
    // (Chapter 1: the flare is on her own route's slot, whichever it is)
    const which = this.game.pathKit ? (this.game.path ?? route) : route;
    const slot = this.refs.slots.querySelector<HTMLElement>(`[data-route="${which}"]`);
    if (!slot) return;
    slot.classList.remove('flare');
    void slot.offsetWidth;
    slot.classList.add('flare');
  }

  /** The skill test list (key T): shut, it is a small tab at the screen's edge. */
  toggleSkillTest(): void {
    this.onlyList(this.testEl);
  }

  /** Open `list` (or shut it if it is open), and shut the others: they share their place, and some of their keys. */
  private onlyList(list: HTMLElement): void {
    list.classList.toggle('shut');
    for (const other of [this.testEl, this.monsterEl, this.dumplingEl, this.castEl, this.bodyEl, this.monsterSkillsEl, this.sandboxRowsEl]) if (other !== list) other.classList.add('shut');
  }

  /** The rainbow dumpling list (key U): shut, it is a small tab under the other two. */
  toggleDumplingTest(): void {
    this.onlyList(this.dumplingEl);
  }

  /** The cast animation list (key I): shut, it is a small tab under the dumpling list's. */
  toggleCastTest(): void {
    this.onlyList(this.castEl);
  }

  /** The idle and footwork list (key O): shut, it is a small tab under the cast list's. */
  toggleBodyTest(): void {
    this.onlyList(this.bodyEl);
  }

  /** The monster skill list (key H): shut, it is a small tab under the idle list's. */
  toggleMonsterSkills(): void {
    this.onlyList(this.monsterSkillsEl);
  }

  /** The sandbox skill list (key G): shut, it is a small tab under the monster skill list's. */
  toggleSandboxRows(): void {
    this.onlyList(this.sandboxRowsEl);
  }

  get sandboxRowsOpen(): boolean {
    return !this.sandboxRowsEl.classList.contains('shut');
  }

  get monsterSkillsOpen(): boolean {
    return !this.monsterSkillsEl.classList.contains('shut');
  }

  get bodyTestOpen(): boolean {
    return !this.bodyEl.classList.contains('shut');
  }

  /** The idle and footwork list: which row (an index into BODY_TEST.rows, or -1) she is doing. */
  setBodyTest(playing: number): void {
    this.bodyEl.querySelectorAll<HTMLElement>('li[data-row]').forEach((li, i) => li.classList.toggle('on', i === playing));
  }

  get castTestOpen(): boolean {
    return !this.castEl.classList.contains('shut');
  }

  /** The cast list: which way the clips play, and which row (an index into castClips(), or -1) is playing. */
  setCastTest(whole: boolean, playing: number, sequence: boolean): void {
    const mode = this.castEl.querySelector('[data-mode]');
    if (mode) mode.textContent = whole ? 'whole clip, its own speed' : 'as in the game';
    const all = this.castEl.querySelector('[data-all]');
    if (all) all.textContent = sequence ? 'Stop playing them all' : 'Play all 15, one after another';
    this.castEl.querySelectorAll<HTMLElement>('li[data-clip]').forEach((li, i) => li.classList.toggle('on', i === playing));
  }

  get dumplingTestOpen(): boolean {
    return !this.dumplingEl.classList.contains('shut');
  }

  /** The monster list (key Y): shut, it is a small tab under the skill test's. */
  toggleMonsterTest(): void {
    this.onlyList(this.monsterEl);
  }

  get monsterTestOpen(): boolean {
    return !this.monsterEl.classList.contains('shut');
  }

  /** Show how many a key brings, in the monster list. */
  setMonsterCount(n: number): void {
    const at = this.monsterEl.querySelector('[data-count]');
    if (at) at.textContent = `× ${n}`;
  }

  /** The skill test list's auto-attack switch, as it stands. */
  setAutoAttack(on: boolean): void {
    const el = this.testEl.querySelector('[data-auto]');
    if (el) el.textContent = on ? 'on' : 'off';
    this.testEl.querySelector('[data-auto]')?.closest('li')?.classList.toggle('off', !on);
  }

  get skillTestOpen(): boolean {
    return !this.testEl.classList.contains('shut');
  }

  toggleDebug(): void {
    this.debugEl.classList.toggle('hidden');
  }

  setEvolution(stage: number): void {
    this.refs.pip2.classList.toggle('on', stage >= 1);
    this.refs.pip3.classList.toggle('on', stage >= 2);
    this.refs.evoTxt.textContent = stage === 1 ? 'Evolved' : stage === 2 ? 'Final form' : '';
  }

  /**
   * The card about a route that shows while she stands near its flame on the altar (Story, RouteChoice.near): what
   * the route is about, the skill it starts her with, the skills it teaches as she levels and its Ultimate. `ready`:
   * she is close enough to take the flame. null hides it.
   */
  private routeIntroEl: HTMLElement;
  private routeIntroShown: { path: PathId | null; ready: boolean } = { path: null, ready: false };
  routeIntro(path: PathId | null, ready = false): void {
    const now = this.routeIntroShown;
    if (now.path === path && now.ready === ready) return;
    const card = this.routeIntroEl;
    if (path && path !== now.path) {
      const r = PATHS[path];
      const cards = PATH_CARDS[path];
      const ult = PATH_ULTS[path];
      card.style.setProperty('--c', r.color);
      card.innerHTML = `
        <div class="ri-top"><span class="ri-flame">${skillIcon(`hand:${path}`)}</span><div class="ri-title"><div class="ri-kicker">Route</div><h3>${r.name}</h3></div><p class="ri-intro">${r.intro}</p><div class="ri-hint"><span class="far">Step up to<br>its element</span><span class="near"><kbd>E</kbd> Take</span></div></div>
        <div class="ri-cols">
          <div class="ri-col ri-skill"><span class="ri-ic">${skillIcon(r.starter.element)}</span><div><span class="ri-tag">Starts with</span><b>${r.starter.name}</b><p>${r.starter.desc}</p></div></div>
          <div class="ri-col"><span class="ri-tag">Learns as she levels</span><div class="ri-icons">${cards.map((c) => `<span class="ri-ic small">${skillIcon(c.id)}</span>`).join('')}</div><p class="ri-names">${cards.map((c) => c.name).join(' · ')}</p></div>
          <div class="ri-col ri-skill"><span class="ri-ic">${skillIcon(ult.id)}</span><div><span class="ri-tag">Ultimate · R</span><b>${ult.name}</b></div></div>
        </div>`;
    }
    card.classList.toggle('on', path !== null);
    card.classList.toggle('ready', ready);
    this.routeIntroShown = { path: path ?? now.path, ready };
    if (!path) this.routeIntroShown = { path: null, ready: false };
  }

  /** A note at the top: `true` large and gold (the big moments), 'buff' a dumpling's buff (gold, at an ordinary size). */
  toast(message: string, big: boolean | 'buff' = false): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.toggle('big', big === true);
    this.toastEl.classList.toggle('buff', big === 'buff');
    this.toastEl.classList.add('show');
    this.toastTimer = big === true ? 2.6 : big === 'buff' ? 3 : 2.2;
  }

  /** Rebuild skill-bar slots. Call when a move or passive is picked. */
  renderSkillBar(): void {
    const p = this.game.player;
    if (!p) return;

    const passives = this.refs.passives;
    passives.innerHTML = '';
    for (const [id, count] of p.passives) {
      const u = UPGRADES.find((x) => x.id === id)!;
      passives.append(el(`<div class="pSlot${SKILL_ICONS[id] ? ' pic' : ''}" title="${u.name} ×${count}">${skillIcon(id, u.icon)}<span class="cnt">${count}</span></div>`));
    }

    // One column per skill: a small tag above, the square slot, and its key (or name) below.
    const row = this.refs.skills;
    row.innerHTML = '';
    const column = (slot: string, top: string, body: string, foot: string, title: string, cls = '') =>
      el(`<div class="sCol ${cls}" data-slot="${slot}" title="${title}">
        <span class="topTag">${top}</span><div class="sSlot">${body}</div><span class="keyLbl">${foot}</span></div>`);
    // Her first attack: Fire Bolt; in Chapter 1 her route's starting skill, in its colour (none before she takes a
    // flame on the courtyard altar).
    const path = this.game.path;
    if (path) {
      // her route's skills, the starting one first, then empty slots up to PATH_SLOTS (RouteSkills)
      const r = PATHS[path];
      const rs = this.game.routeSkills;
      const orb = routeOrb(r.color);
      row.append(column('basic', 'Auto', `<span class="ic pic">${skillIcon(r.starter.element, orb)}</span><div class="cdSweep"></div><span class="lvlTag">${rs.starterLevel}</span>`, r.starter.short, `${r.starter.name} Lv.${rs.starterLevel} — ${r.name} route, her first attack`));
      for (const held of p.routeSkills) {
        const c = rs.card(held.id);
        if (!c) continue;
        row.append(column(`route:${held.id}`, 'Auto', `<span class="ic pic">${skillIcon(held.id, orb)}</span><div class="cdSweep"></div><span class="lvlTag">${held.level}</span>`, c.short, `${c.name} Lv.${held.level}`));
      }
      for (let i = p.routeSkills.length; i < PATH_SLOTS; i++) row.append(column('', '', '', '', 'Empty skill slot — her route\'s skills come on level-up', 'dim'));
    } else if (this.game.mode === 'chapter1') row.append(column('', '', '', '', 'No attack yet — take a flame from the altar in the courtyard', 'dim'));
    else row.append(column('basic', 'Auto', `<span class="ic">${ICONS.basic}</span><div class="cdSweep"></div><span class="lvlTag" data-lvl>${p.basicLevel}</span>`, 'Bolt', `${p.def.basic.name} — basic attack`));
    // Learned moves, then dimmed empty slots (always at least 3 move slots on show).
    const learned = MOVE_ORDER.filter((id) => p.moves[id]);
    for (const id of learned) {
      const m = MOVES[id];
      const icon = id === 'fireball' ? ICONS.fireball : m.icon;
      row.append(column(id, id === 'fireball' ? 'Cast' : 'Auto',
        `<span class="ic">${icon}</span><div class="cdSweep"></div><span class="cdNum"></span><span class="lvlTag">${p.moves[id]}</span>`,
        id === 'fireball' ? '3' : m.shortName, `${m.name} Lv.${p.moves[id]}`));
    }
    // Torrent Beam is hers from the start, on key 4 (in Fire Ring's place); not in Chapter 1, where her skills
    // come from her route.
    if (!this.game.pathKit) row.append(column('ring', 'Cast', `<span class="ic">${ICONS.torrent}</span><div class="cdSweep"></div><span class="cdNum"></span>`, '4', 'Torrent Beam — key 4'));
    const open = MOVE_ORDER.some((id) => !p.moves[id] && (!MOVES[id].route || this.game.routeUnlocked(MOVES[id].route!)));
    const empty = this.game.pathKit ? 0 : open ? Math.max(1, 3 - learned.length) : 0;
    for (let i = 0; i < empty; i++) row.append(column('', '', '', '', 'Empty skill slot — learn moves on level-up', 'dim'));
    const ultName = path ? PATH_ULTS[path].name : 'Ultimate';
    const ultIcon = path && SKILL_ICONS[PATH_ULTS[path].id] ? `<span class="ic pic">${skillIcon(PATH_ULTS[path].id)}</span>` : `<span class="ic">${ICONS.ult}</span>`;
    const ult = column('ult', '0%', `${ultIcon}<div class="charge"></div>`, 'R', `${ultName} — R`, 'ult');
    ult.querySelector('.topTag')!.classList.add('pct');
    ult.style.pointerEvents = 'auto';
    ult.addEventListener('click', () => this.cb.onUltimate());
    row.append(ult);
    this.last.delete('basicLvl');
  }

  /** Per-frame refresh. Only touches the DOM when a value actually changed. */
  update(dt: number): void {
    const g = this.game;
    const p = g.player;
    if (!p) return;

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }
    if (this.hintTimer > 0 && g.state === 'playing') {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hintEl.classList.add('fade');
    }

    if (!this.debugEl.classList.contains('hidden')) {
      const pace = Math.hypot(p.vel.x, p.vel.z);
      this.debugEl.textContent = `slope ${p.slopeDeg.toFixed(1)}°   speed ${pace.toFixed(2)} = ${(pace / p.speed).toFixed(2)} × flat   height ${p.pos.y.toFixed(2)}   ground hits ${g.combat.groundHits}   foot IK ${p.model.ikEnabled ? 'on' : 'off'}   wrist spring ${p.model.wristSpring ? `on ${p.model.wristLagDeg.toFixed(1)}°` : 'off'}   cast turn ${p.model.twistEnabled ? `${p.model.twistDeg.toFixed(0)}°` : 'off'}`;
    }

    // ---- creature panel
    this.text('level', String(p.level).padStart(2, '0'));
    this.width('hpFill', (p.hp / p.maxHp) * 100);
    // (the golden shield and the water one, Water Shield's, shown together)
    const shield = p.shield + p.ward;
    this.width('shieldFill', Math.min(1, shield / DEFENSE.shieldMax) * 100);
    const sh = shield >= 0.5 ? ` <span class="sh">+${Math.ceil(shield)}</span>` : '';
    this.html('hpTxt', `${Math.ceil(p.hp)} / ${Math.round(p.maxHp)}${sh}`);
    this.width('xpFill', (p.xp / p.xpNext) * 100);
    this.text('xpTxt', `${p.xp} / ${p.xpNext}`);
    this.text('kills', String(g.kills));
    this.renderSlots();
    this.renderQuest();

    // (with no real boss about, a little boss near her shows in the bar)
    const boss = g.enemies.boss ?? (g.player ? g.enemies.nearestMiniBoss(g.player.pos, 32) : null);
    this.toggle('bossBar', !!boss);
    if (boss) {
      this.text('bossName', boss.isBoss ? 'Thornmaw' : boss.name);
      this.width('bossFill', (Math.max(0, boss.hp) / boss.maxHp) * 100);
      this.text('bossHp', `${Math.max(0, Math.ceil(boss.hp))} HP`);
      this.text('bossTag', boss.shell > 0 ? '— vine shell, needs fire' : boss.scripted ? `— phase ${g.story.boss.phase}` : '');
    }

    // ---- title block and clock
    if (g.mode === 'chapter1') {
      // Story map: the title is the chapter, the line under it names where you stand. No boss countdown here.
      const here = CHAPTER1.zones[zoneAt(p.pos.x, p.pos.z)].name;
      this.text('zoneName', 'Wildbond Forest');
      this.text('zoneIdx', `Chapter I — ${here === 'Wildbond Forest' ? 'The Awakening' : here}`);
      this.text('zoneDiff', '');
      this.text('modeTxt', 'Story');
      this.text('time', formatClock(g.elapsed, true));
      this.refs.bossIn.style.display = 'none';
    } else if (g.mode === 'chapter2') {
      this.text('zoneName', CHAPTER2.title);
      this.text('zoneIdx', CHAPTER2.subtitle);
      this.text('zoneDiff', '');
      this.text('modeTxt', 'Story');
      this.text('time', formatClock(g.elapsed, true));
      this.refs.bossIn.style.display = 'none';
    } else if (g.mode === 'endless') {
      // Endless: the monster level, and how dangerous that is (the arena's colours follow it, ENDLESS.zoneFrom)
      const zone = ZONES[g.endless.zone];
      this.text('zoneName', 'Endless');
      this.text('zoneIdx', `Monster Lv ${g.endless.level} — `);
      this.text('zoneDiff', zone.difficulty);
      this.cls('zoneDiff', `ztag ${zone.difficulty}`);
      this.text('modeTxt', 'Endless');
      this.text('time', formatClock(g.elapsed, true));
      this.refs.bossIn.style.display = 'none';
    } else {
      const zi = zoneIndexAt(g.elapsed);
      const zone = ZONES[zi];
      this.text('zoneName', zone.name);
      this.text('zoneIdx', `Zone ${zi + 1} of ${ZONES.length} — `);
      this.text('zoneDiff', zone.difficulty);
      this.cls('zoneDiff', `ztag ${zone.difficulty}`);
      this.text('modeTxt', 'Survival');
      this.text('time', formatClock(g.elapsed, true));
      this.text('bossInTxt', formatClock(g.enemies.bossCountdown, false));
      this.refs.bossIn.style.display = boss ? 'none' : '';
    }
    this.cls('bossIn', boss ? 'bossIn live' : 'bossIn');

    // ---- right column
    this.text('gems', String(g.pickups.collected));
    const streak = g.pickups.streak;
    this.toggle('streakBox', streak > 0);
    this.text('streak', `×${streak}`);
    this.cls('streak', streak >= 10 ? 'sval hot' : 'sval');
    if (streak > this.lastStreak) {
      this.refs.streak.classList.add('bump');
      setTimeout(() => this.refs.streak.classList.remove('bump'), 90);
    }
    this.lastStreak = streak;
    this.width('streakDecay', streak ? (g.pickups.streakTimer / STREAK.window) * 100 : 0);

    // ---- skill bar sweeps
    this.updateSkills();

    this.mapTimer -= dt;
    if (this.mapTimer <= 0) {
      this.mapTimer = 1 / 20;
      this.drawMinimap();
    }
  }

  /**
   * The line at the bottom left: what the chapter is asking for now. It names the goal and never the
   * answer to the puzzle. In survival it counts the wave.
   */
  private renderQuest(): void {
    const g = this.game;
    if (g.mode === 'chapter2') {
      this.text('qLabel', CHAPTER2.title);
      this.text('qTitle', 'Walk the valley');
      this.html('qCount', '');
      return;
    }
    if (g.mode === 'endless') {
      const next = g.endless.nextKind;
      // (named as on the title screen's Endless page, where the element was picked)
      this.text('qLabel', `Endless · ${PATHS[g.endlessPath].name} route`);
      this.text('qTitle', next ? `Next to join: ${next.plural}, monster Lv ${next.from}` : 'Every kind is hunting her now');
      this.html('qCount', `<span class="num">Lv ${g.endless.level}</span>`);
      return;
    }
    if (g.mode !== 'chapter1') {
      this.text('qLabel', 'Survival');
      this.text('qTitle', 'Hold the clearing');
      this.html('qCount', `Wave ${g.wave}`);
      return;
    }
    // the story is off for now (STORY): no signs to find, only the forest
    if (!STORY.on) {
      this.text('qLabel', 'Wildbond Forest');
      this.text('qTitle', g.path ? 'Explore the forest' : 'Take a flame from the altar');
      this.html('qCount', '');
      return;
    }
    const c = g.chapter.data.clues;
    const found = Number(c.fire) + Number(c.water) + Number(c.electric);
    const dot = (on: boolean, color: number) => `<i class="dot${on ? ' on' : ''}" style="--c:#${color.toString(16).padStart(6, '0')}"></i>`;
    const dots = `${dot(c.fire, ELEMENT_COLORS.fire)}${dot(c.water, ELEMENT_COLORS.water)}${dot(c.electric, ELEMENT_COLORS.electric)}`;
    const diary = `<span class="diary">Diary ${g.chapter.diariesFound} / ${CHAPTER1.diaryCount}</span>`;
    if (g.chapter.data.bossDefeated) {
      this.text('qLabel', 'Chapter complete');
      this.text('qTitle', 'The forest is quiet again');
    } else if (!g.chapter.allClues) {
      this.text('qLabel', 'The forest signs');
      this.text('qTitle', 'Find the three lost signs');
    } else if (g.story.puzzle.state !== 'Solved') {
      this.text('qLabel', 'The rune circle');
      this.text('qTitle', 'Return to the rune circle');
    } else {
      this.text('qLabel', 'The guardian');
      this.text('qTitle', 'Face Thornmaw in the north');
    }
    this.html('qCount', `<span class="num">${found} / 3</span>${dots}${diary}`);
  }

  private updateSkills(): void {
    const g = this.game;
    const p = g.player!;
    const row = this.refs.skills;
    const slot = (name: string) => row.querySelector<HTMLElement>(`[data-slot="${name}"]`);

    const basic = slot('basic');
    if (basic) {
      sweep(basic, g.combat.basicCooldownFraction());
      const lv = String(p.basicLevel);
      if (this.last.get('basicLvl') !== lv) {
        this.last.set('basicLvl', lv);
        const tag = basic.querySelector('[data-lvl]');
        if (tag) tag.textContent = lv;
      }
    }
    for (const held of p.routeSkills) {
      const s = slot(`route:${held.id}`);
      if (s) sweep(s, g.routeSkills.cooldownFraction(held.id));
    }
    for (const id of MOVE_ORDER) {
      const s = slot(id);
      if (!s || !p.moves[id]) continue;
      const frac = g.combat.moveCooldownFraction(id);
      sweep(s, frac);
      countdown(s, frac * g.combat.moveCooldown(id));
    }
    const ring = slot('ring');
    if (ring) {
      const cd = g.combat.beamCooldown();
      sweep(ring, cd.fraction);
      countdown(ring, cd.seconds);
    }
    const ult = slot('ult');
    if (ult) {
      const pct = Math.floor(p.ult);
      ult.style.setProperty('--charge', `${p.ult}%`);
      const label = p.ultReady ? 'Ready' : `${pct}%`;
      const pctEl = ult.querySelector('.pct')!;
      if (pctEl.textContent !== label) pctEl.textContent = label;
      ult.classList.toggle('ready', p.ultReady);
    }
  }

  /**
   * Chapter 1 map marks. Places not reached yet are all the same "?", so main clues and hidden spots
   * look alike. Reached clue sites turn into a dot in their element colour. The rune circle is not marked.
   */
  private drawChapterMarks(x: CanvasRenderingContext2D, toScreen: (wx: number, wz: number) => [number, number]): void {
    for (const l of CHAPTER1.landmarks) {
      if (l.kind === 'rune') continue;
      const [sx, sy] = toScreen(l.x, l.z);
      const seen = l.kind === 'clue' ? this.game.chapter.data.clues[l.element!] : this.game.chapter.hasVisited(l.id);
      const beckon = l.kind === 'clue' && !seen && this.game.story.markClues;
      if (l.kind === 'home') {
        // the cabin: a small square
        x.strokeStyle = MAP.ink;
        x.lineWidth = 1.2;
        x.strokeRect(sx - 3, sy - 3, 6, 6);
      } else if (!seen) {
        // not reached yet: an empty gold diamond, filled once the game starts pointing at it
        diamond(x, sx, sy, beckon ? 5.5 : 4.5);
        if (beckon) {
          x.fillStyle = MAP.gold;
          x.fill();
        }
        x.strokeStyle = MAP.gold;
        x.lineWidth = 1.4;
        x.stroke();
      } else {
        diamond(x, sx, sy, l.element ? 4 : 3);
        x.fillStyle = l.element ? `#${ELEMENT_COLORS[l.element].toString(16).padStart(6, '0')}` : MAP.ink;
        x.fill();
      }
    }
  }

  /** Player-centred minimap in a square frame, rotated so "up" is the direction the camera faces (W). */
  private drawMinimap(): void {
    const g = this.game;
    const p = g.player!;
    const x = this.mapCtx;
    const C = MAP_PX / 2;
    const S = (C - 4) / MAP_RANGE;
    const yaw = g.rig.yaw;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    // world offset → screen: right = (cos, -sin), forward = (-sin, -cos)
    const toScreen = (wx: number, wz: number): [number, number] => {
      const rx = wx - p.pos.x;
      const rz = wz - p.pos.z;
      const right = rx * cos - rz * sin;
      const fwd = -rx * sin - rz * cos;
      return [C + right * S, C - fwd * S];
    };
    // a point on the square frame in screen direction `a` (0 = up), `inset` pixels in from the edge
    const onFrame = (a: number, inset: number): [number, number] => {
      const dx = Math.sin(a);
      const dy = -Math.cos(a);
      const k = (C - inset) / Math.max(Math.abs(dx), Math.abs(dy));
      return [C + dx * k, C + dy * k];
    };

    x.clearRect(0, 0, MAP_PX, MAP_PX);
    x.save();
    x.fillStyle = MAP.ground;
    x.fillRect(0, 0, MAP_PX, MAP_PX);

    // the playable ground, a little lighter than what lies beyond it
    const [ax, ay] = toScreen(0, 0);
    x.fillStyle = MAP.field;
    x.beginPath();
    x.arc(ax, ay, ARENA.radius * S, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = MAP.edge;
    x.lineWidth = 1;
    x.stroke();

    if (g.onForest) {
      // the dirt paths
      x.strokeStyle = MAP.path;
      x.lineWidth = 2;
      x.lineJoin = x.lineCap = 'round';
      for (const path of mapPaths()) {
        x.beginPath();
        path.forEach(([wx, wz], i) => {
          const [sx, sy] = toScreen(wx, wz);
          if (i) x.lineTo(sx, sy);
          else x.moveTo(sx, sy);
        });
        x.stroke();
      }
      if (g.mode === 'chapter1') this.drawChapterMarks(x, toScreen);
    }

    // gems
    for (const gem of g.pickups.gems) {
      const [sx, sy] = toScreen(gem.mesh.position.x, gem.mesh.position.z);
      x.fillStyle = gem.value >= 3 ? MAP.gold : 'rgba(150,200,210,0.8)';
      x.fillRect(sx - 1, sy - 1, 2, 2);
    }
    // enemies — boss drawn larger
    for (const e of g.enemies.list) {
      // (not the practice target in the courtyard: it is not a monster)
      if (e.still) continue;
      const [sx, sy] = toScreen(e.pos.x, e.pos.z);
      x.beginPath();
      if (e.isBoss) {
        x.fillStyle = MAP.foe;
        x.arc(sx, sy, 6, 0, Math.PI * 2);
        x.fill();
        x.strokeStyle = MAP.ink;
        x.lineWidth = 1;
        x.stroke();
      } else {
        x.fillStyle = e.elite ? '#d9843f' : MAP.foe;
        x.arc(sx, sy, e.elite ? 2.8 : 2, 0, Math.PI * 2);
        x.fill();
      }
    }

    // An arrow on the frame points to where the story leads next (the rune circle, then Thornmaw's ring). Neither is drawn as an icon.
    const goal = g.mode === 'chapter1' ? g.story.arrowTarget : null;
    if (goal) {
      const rx = goal.x - p.pos.x;
      const rz = goal.z - p.pos.z;
      const a = Math.atan2(rx * cos - rz * sin, -rx * sin - rz * cos);
      const [gx, gy] = onFrame(a, 12);
      x.save();
      x.translate(gx, gy);
      x.rotate(a);
      x.fillStyle = MAP.gold;
      x.beginPath();
      x.moveTo(0, -7);
      x.lineTo(5.5, 4.5);
      x.lineTo(0, 1.5);
      x.lineTo(-5.5, 4.5);
      x.closePath();
      x.fill();
      x.restore();
    }

    // North, lettered on the frame. North = world −Z, i.e. (rx, rz) = (0, −1):
    // right = rx·cos − rz·sin = sin,  forward = −rx·sin − rz·cos = cos.
    const [mx, my] = onFrame(Math.atan2(sin, cos), 9);
    x.fillStyle = MAP.ink;
    x.font = '600 10px Georgia, serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('N', mx, my + 0.5);

    // player arrow, always centred, pointing the way Meshy faces
    const face = p.facing; // world yaw of the creature
    const fx = Math.sin(face);
    const fz = Math.cos(face);
    const ar = fx * cos - fz * sin;
    const af = -fx * sin - fz * cos;
    const ang = Math.atan2(ar, af);
    x.translate(C, C);
    x.rotate(ang);
    x.fillStyle = MAP.ink;
    x.strokeStyle = 'rgba(0,0,0,0.6)';
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(0, -7);
    x.lineTo(5.5, 5.5);
    x.lineTo(0, 3);
    x.lineTo(-5.5, 5.5);
    x.closePath();
    x.fill();
    x.stroke();
    x.restore();
  }

  // ------------------------------------------------------------ cached DOM writes

  private text(ref: string, value: string): void {
    if (this.last.get(ref) === value) return;
    this.last.set(ref, value);
    this.refs[ref].textContent = value;
  }

  private html(ref: string, value: string): void {
    if (this.last.get(ref) === value) return;
    this.last.set(ref, value);
    this.refs[ref].innerHTML = value;
  }

  private width(ref: string, pct: number): void {
    const v = `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`;
    if (this.last.get(`w:${ref}`) === v) return;
    this.last.set(`w:${ref}`, v);
    this.refs[ref].style.width = v;
  }

  private cls(ref: string, value: string): void {
    if (this.last.get(`c:${ref}`) === value) return;
    this.last.set(`c:${ref}`, value);
    this.refs[ref].className = value;
  }

  private toggle(ref: string, visible: boolean): void {
    const v = visible ? '1' : '0';
    if (this.last.get(`t:${ref}`) === v) return;
    this.last.set(`t:${ref}`, v);
    this.refs[ref].classList.toggle('hidden', !visible);
  }
}

/** Minimap inks. */
const MAP = {
  ground: 'rgba(9, 15, 14, 0.82)',
  field: 'rgba(120, 140, 118, 0.16)',
  edge: 'rgba(217, 179, 106, 0.3)',
  path: 'rgba(196, 180, 140, 0.34)',
  gold: '#d9b36a',
  ink: '#efe6d0',
  foe: '#c8463c',
};

function diamond(x: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  x.beginPath();
  x.moveTo(cx, cy - r);
  x.lineTo(cx + r, cy);
  x.lineTo(cx, cy + r);
  x.lineTo(cx - r, cy);
  x.closePath();
}

/** Drawn skill icons, in the HUD's own palette. Other moves keep the symbol from their data. */
export const ICONS = {
  basic: `<svg viewBox="0 0 48 48"><path d="M24 5c1.6 10 5 13.400 15 15-10 1.600-13.400 5-15 15-1.600-10-5-13.400-15-15 10-1.600 13.400-5 15-15z" fill="#f3e2ae"/><circle cx="24" cy="20" r="3.200" fill="#fffaf0"/><path d="M36 30c.7 4 2 5.300 6 6-4 .7-5.300 2-6 6-.7-4-2-5.300-6-6 4-.7 5.300-2 6-6z" fill="#d9b36a"/></svg>`,
  fireball: `<svg viewBox="0 0 48 48"><defs><radialGradient id="hudFire" cx=".64" cy=".66" r=".62"><stop offset="0" stop-color="#fff6d8"/><stop offset=".34" stop-color="#ffc24a"/><stop offset=".7" stop-color="#f0641a"/><stop offset="1" stop-color="#9c1c06"/></radialGradient></defs><path d="M5 7c9 1 16 5 20 11-1-5 0-9 3-12 0 6 3 9 8 13 6 5 8 12 4 18.500-4 6-13 8-19.500 3.500-6-4-7-11-3.500-15.500C12 24 7 18 5 7z" fill="url(#hudFire)"/><path d="M9 28c3 0 6 1 8 3M4 20c3 0 5 1 7 2" stroke="#f0641a" stroke-width="1.600" stroke-linecap="round" fill="none"/></svg>`,
  // Torrent Beam (key 4): a beam of water leaving a gathered swirl, spray along it
  torrent: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round"><defs><linearGradient id="hudTorrent" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e6f7ff"/><stop offset=".45" stop-color="#5ab8ff"/><stop offset="1" stop-color="#1f5fa8" stop-opacity=".2"/></linearGradient></defs><circle cx="11" cy="30" r="7" stroke="#5ab8ff" stroke-width="2.4"/><circle cx="11" cy="30" r="3.2" fill="#e6f7ff"/><path d="M16 28L45 16" stroke="url(#hudTorrent)" stroke-width="6"/><path d="M17 29L44 18" stroke="#ffffff" stroke-width="1.6" stroke-opacity=".9"/><path d="M24 33l3-1M31 30l4-1.6M22 22l2.6-1.2M36 20l3-1.3" stroke="#8fd3ff" stroke-width="1.6"/></svg>`,
  ring: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round"><ellipse cx="24" cy="28" rx="18" ry="8" stroke="#f0641a" stroke-width="3"/><ellipse cx="24" cy="28" rx="18" ry="8" stroke="#ffc24a" stroke-width="1.2"/><ellipse cx="24" cy="28" rx="9" ry="3.6" stroke="#9c1c06" stroke-width="1.4"/><path d="M8 24c1-4 0-6 2-9 1 3 3 4 3 7M21 19c0-5-1-7 2-11 1 4 4 5 3 10M36 22c2-3 1-6 3-8 1 3 2 5 1 8" stroke="#ffc24a" stroke-width="1.6"/></svg>`,
  ult: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round"><ellipse cx="24" cy="36" rx="17" ry="5.500" stroke="#d9b36a" stroke-width="1.400"/><ellipse cx="24" cy="36" rx="10" ry="3.200" stroke="#ffd98a" stroke-width="1.400"/><path d="M24 4v30" stroke="#fff3cf" stroke-width="2.600"/><path d="M19 10v22M29 10v22" stroke="#e9a94a" stroke-width="1.200" opacity=".8"/><path d="M14 18v12M34 18v12" stroke="#c9782a" stroke-width="1" opacity=".6"/></svg>`,
};

/** The dumpling list: set one of the collection down, or take any of their buffs at once. */
function dumplingTestList(): string {
  const L = DUMPLING.list;
  const key = (code: string) => code.replace(/^Key|^Digit/, '').replace('Backspace', '⌫').replace('Minus', '−').replace('Equal', '=')
    .replace('BracketRight', ']').replace('BracketLeft', '[').replace('Backslash', '\\');
  const row = (k: string, name: string, note = '') => `<li><b>${k}</b><span>${name}</span>${note ? `<i>${note}</i>` : ''}</li>`;
  const buffs = UPGRADES.slice(0, L.buffKeys.length).map((u, i) => row(key(L.buffKeys[i]), `${u.icon} ${u.name}`, u.desc));
  return `<div class="tab"><b>U</b> Dumpling</div>
    <div class="list">
      <h4>Dumpling collection</h4><ul>
        ${DUMPLING.kinds.map((k, i) => (L.setKeys[i] ? row(key(L.setKeys[i]), `Set a ${k.name} down`, 'in front of her') : '')).join('')}${row(key(L.randomKey), 'A buff at random, now', 'as touching one')}
      </ul>
      <h4>Its buffs <em>take this one now</em></h4><ul>${buffs.join('')}</ul>
      <h4>Tools</h4><ul>
        ${row(key(L.clearKey), 'Take away the dumplings on the ground')}${row('U', 'Close this list')}
      </ul>
    </div>`;
}

/** The cast animation list: her 15 cast gestures, with the key that plays each and what the game uses it for. */
function castTestList(): string {
  const C = CAST_TEST;
  const key = (code: string) => code.replace(/^Key|^Digit/, '').replace('Minus', '−').replace('Equal', '=')
    .replace('BracketLeft', '[').replace('BracketRight', ']').replace('Backslash', '\\');
  const row = (k: string, name: string, note = '', attrs = '') => `<li${attrs}><b>${k}</b><span>${name}</span>${note ? `<i>${note}</i>` : ''}</li>`;
  const clips = castClips();
  const rows = (hands: 1 | 2) =>
    clips.map((c, i) => (c.hands === hands ? row(key(C.keys[i]), C.names[c.clip] ?? c.clip, (C.names[c.clip] ? `${c.clip} · ` : '') + c.uses.join(', '), ` data-clip="${c.clip}"`) : '')).join('');
  return `<div class="tab"><b>I</b> Casts</div>
    <div class="list">
      <h4>One hand <em>play it on her</em></h4><ul>${rows(1)}</ul>
      <h4>Two hands</h4><ul>${rows(2)}</ul>
      <h4>Tools</h4><ul>
        ${row(key(C.modeKey), 'Play: <span data-mode>as in the game</span>')}${row(key(C.allKey), '<span data-all>Play all 15, one after another</span>')}${row('I', 'Close this list')}
      </ul>
    </div>`;
}

/** The idle and footwork list: her idles, strides, turns and jump, each with the key that plays it on her. */
function bodyTestList(): string {
  const B = BODY_TEST;
  const key = (code: string) => code.replace(/^Key|^Digit/, '').replace('Minus', '−').replace('Equal', '=')
    .replace('BracketLeft', '[').replace('BracketRight', ']').replace('Backslash', '\\').replace('Quote', "'");
  const row = (k: string, name: string, note = '', attrs = '') => `<li${attrs}><b>${k}</b><span>${name}</span>${note ? `<i>${note}</i>` : ''}</li>`;
  const rows = (kinds: string[]) => B.rows.map((r, i) => (kinds.includes(r.kind) ? row(key(B.keys[i]), r.name, r.from, ` data-row="${i}"`) : '')).join('');
  return `<div class="tab"><b>O</b> Idles</div>
    <div class="list">
      <h4>Idles <em>she stands in it until she moves</em></h4><ul>${rows(['idle'])}</ul>
      <h4>Strides <em>on the spot</em></h4><ul>${rows(['gait'])}</ul>
      <h4>Turns and jump</h4><ul>${rows(['turn', 'jump'])}</ul>
      <h4>Tools</h4><ul>
        ${row(key(B.standKey), 'Stand: stop the stride')}${row('O', 'Close this list')}
      </ul>
    </div>`;
}

/**
 * The monster skill list's rows, in key order: the casting effects her test list gave up to the sandbox's (GAVE_WAY),
 * then her level-up moves that gave way (MONSTER_SKILLS.moves).
 */
export function monsterSkillRows(): { kind: 'form' | 'move'; id: string; label: string; to: string; reach: number }[] {
  return [
    ...GAVE_WAY.map((s) => ({ kind: 'form' as const, id: s.form, label: s.label, to: s.to, reach: 0 })),
    ...MONSTER_SKILLS.moves.map((m) => ({ kind: 'move' as const, id: m.id, label: m.label, to: m.to, reach: m.reach })),
  ];
}

/** A skill's or passive's picture (SKILL_ICONS, public/icons/), or `fallback` when it has none (Fire Bolt and the old moves). */
export function skillIcon(key: string, fallback = ''): string {
  const path = SKILL_ICONS[key];
  return path ? `<img class="skillIcon" src="${import.meta.env.BASE_URL}${path}.jpg" alt="" draggable="false">` : fallback;
}

/** A route's icon: an orb of its colour (Chapter 1's skill bar, level-up cards and build panel). */
export function routeOrb(color: string): string {
  return `<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="15" fill="none" stroke="${color}" stroke-opacity=".55" stroke-width="3"/><circle cx="24" cy="24" r="9" fill="${color}"/><circle cx="21" cy="21" r="3" fill="#fffaf0"/></svg>`;
}

/** The sandbox skill list: its five rows, each skill with the key that casts it from her. */
function sandboxRowsList(): string {
  const key = (code: string) =>
    code
      .replace('Alt+', '⌥').replace('Shift+', '⇧').replace(/Key|Digit/, '')
      .replace('Minus', '−').replace('Equal', '=').replace('BracketLeft', '[').replace('BracketRight', ']')
      .replace('Semicolon', ';').replace('Quote', "'").replace('Backslash', '\\').replace('Backquote', '`');
  const row = (k: string, name: string) => `<li><b>${k}</b><span>${name}</span></li>`;
  const rows = SANDBOX_ROWS.rows.map((r) => `<h4>${r.name}</h4><ul>${r.skills.map(([k, , name]) => row(key(k), name)).join('')}</ul>`);
  return `<div class="tab"><b>G</b> Sandbox skills</div>
    <div class="list">
      <h4>Cast from her <em>the sandbox's five rows, with their sounds; look only, no damage</em></h4>
      ${rows.join('')}
      <h4>Tools</h4><ul>${row('G', 'Close this list')}</ul>
    </div>`;
}

/** The monster skill list: the skills she gave up to the sandbox's, with the key a monster casts each on. */
function monsterSkillsList(): string {
  const M = MONSTER_SKILLS;
  const key = (code: string) =>
    code.replace(/^Key|^Digit/, '').replace('Minus', '−').replace('Equal', '=').replace('BracketLeft', '[').replace('BracketRight', ']').replace('Semicolon', ';').replace('Quote', "'");
  const row = (k: string, name: string, note = '') => `<li><b>${k}</b><span>${name}</span>${note ? `<i>${note}</i>` : ''}</li>`;
  const skills = monsterSkillRows().map((s, i) => row(key(M.keys[i]), s.label, `was hers; now ${s.to}`));
  return `<div class="tab"><b>H</b> Monster skills</div>
    <div class="list">
      <h4>Cast at her <em>by the nearest monster; look only, no damage</em></h4><ul>${skills.join('')}</ul>
      <h4>Tools</h4><ul>
        ${row('Y', 'Bring monsters', 'the monster list')}${row('H', 'Close this list')}
      </ul>
    </div>`;
}

/** The monster list: every kind of monster, with the key that brings it. */
function monsterTestList(): string {
  const key = (code: string) => code.replace(/^Key|^Digit/, '').replace('Backspace', '⌫').replace('Minus', '−').replace('Equal', '=').replace('BracketRight', ']').replace('BracketLeft', '[');
  const row = (k: string, name: string, note = '') => `<li><b>${k}</b><span>${name}</span>${note ? `<i>${note}</i>` : ''}</li>`;
  const kinds = Object.entries(MONSTER_TEST.kinds).map(([code, kind]) => row(key(code), ENEMIES[kind].name, `${ENEMIES[kind].hp} HP`));
  // Thornmaw: the forest's guardian (its own fight, one at a time)
  kinds.push(row(key(MONSTER_TEST.thornmawKey), 'Thornmaw', `${CHAPTER1.boss.hp} HP · shell, 3 phases`));
  return `<div class="tab"><b>Y</b> Monsters</div>
    <div class="list">
      <h4>Bring a monster <em>in front of her</em> <em data-count>× ${MONSTER_TEST.counts[0]}</em></h4><ul>${kinds.join('')}</ul>
      <h4>Tools</h4><ul>
        ${row(key(MONSTER_TEST.countKey), `How many: ${MONSTER_TEST.counts.join(' → ')}`)}${row(key(MONSTER_TEST.clearKey), 'Take them all away')}${row('Y', 'Close this list')}
      </ul>
    </div>`;
}

/** The skill test list: every skill and effect, with the key that fires it. */
function skillTestList(): string {
  const key = (code: string) => code.replace(/^Key|^Digit/, '').replace('BracketLeft', '[').replace('BracketRight', ']').replace('Minus', '−').replace('Equal', '=').replace('Backspace', '⌫');
  const row = (k: string, name: string, note = '') => `<li><b>${k}</b><span>${name}</span>${note ? `<i>${note}</i>` : ''}</li>`;
  const moves = Object.entries(SKILL_TEST.moves).map(([code, id]) => {
    const m = MOVES[id];
    return row(key(code), m.name, id === 'orbit' || !m.cooldown ? 'on / off' : m.classText);
  });
  const effectKeys = ['1', '2', '[', ']', '5', '6', '7', '8', '9', '0', '−', '=', ';', "'", ',', '.', '/', '\\', 'J'];
  const effects = ELEMENTS.map((e, i) => row(effectKeys[i] ?? '', EFFECT_LABELS[e]));
  return `<div class="tab"><b>T</b> Skill test</div>
    <div class="list">
      <h4>Her skills</h4><ul>
        ${row('auto', 'Fire Bolt', 'basic attack')}${row('3', 'Fireball')}${row('4', 'Torrent Beam')}${row('R', 'Ultimate', 'needs 100%')}${row('Space', 'Dash')}${row('Shift', 'Walk / run')}
      </ul>
      <h4>Level-up moves <em>cast now</em></h4><ul>${moves.join('')}</ul>
      <h4>Casting effects <em>look only, no damage</em></h4><ul>${effects.join('')}</ul>
      <h4>Tools</h4><ul>
        ${row(key(SKILL_TEST.spawnKey), `Bring ${SKILL_TEST.spawnCount} enemies`)}${row(key(SKILL_TEST.levelKey), 'Skill level 1 → 2 → 3')}${row(key(SKILL_TEST.chargeKey), 'Charge the Ultimate')}${row(key(SKILL_TEST.resetRouteKey).replace('Enter', '↵'), 'Reset the route', 'pick a flame again')}${row(key(SKILL_TEST.autoKey), 'Auto attacks: <span data-auto>on</span>', 'Fire Bolt and learned moves')}${row('T', 'Close this list')}
      </ul>
    </div>`;
}

function sweep(slot: HTMLElement, frac: number): void {
  const v = `${(Math.max(0, Math.min(1, frac)) * 100).toFixed(1)}%`;
  if (slot.dataset.cd === v) return;
  slot.dataset.cd = v;
  slot.style.setProperty('--cd', v);
}

function countdown(slot: HTMLElement, seconds: number): void {
  const n = slot.querySelector<HTMLElement>('.cdNum');
  if (!n) return;
  const v = seconds > 0.25 ? (seconds >= 1 ? Math.ceil(seconds).toString() : seconds.toFixed(1)) : '';
  if (n.textContent !== v) n.textContent = v;
}

/** M:SS (or MM:SS with `pad`). */
export function formatClock(seconds: number, pad: boolean): string {
  const s = Math.max(0, Math.ceil(pad ? Math.floor(seconds) : seconds));
  const m = Math.floor(s / 60);
  return `${pad ? String(m).padStart(2, '0') : m}:${String(s % 60).padStart(2, '0')}`;
}
