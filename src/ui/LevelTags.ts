import * as THREE from 'three';
import { ENEMIES, LEVEL_TAGS, type EnemyDef } from '../game/data';
import { MODEL_MANIFEST } from '../game/models';
import type { Enemy } from '../game/Enemies';

/**
 * "Lv 5" over each monster's head (asked 2026-12-19), so how strong it is can be read before she walks in. Its colour
 * says how it stands against her own level (LEVEL_TAGS): grey well below her, ivory about even, amber a few levels
 * above, red far above. An elite has a ◆ before it. Only monsters that have a level show one (Chapter 1's groups,
 * whose level is their way's, and Endless's); not Thornmaw (he has his own bar) nor the practice dummies. Tags fade
 * out with distance, and none is drawn behind the camera.
 *
 * One small element per monster, in a layer over the 3D picture under the HUD; it is moved each frame to the point
 * above the monster's head (its model's height at its size), projected onto the screen.
 */
export class LevelTags {
  private readonly layer: HTMLDivElement;
  private readonly tags = new Map<Enemy, { el: HTMLDivElement; text: string; tone: string }>();
  private readonly v = new THREE.Vector3();

  constructor(root: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.id = 'lvTags';
    this.layer.setAttribute('aria-hidden', 'true');
    root.appendChild(this.layer);
  }

  /** How it stands against her: easy, even, tough or deadly (LEVEL_TAGS' steps). */
  static tone(level: number, hers: number): 'easy' | 'even' | 'tough' | 'deadly' {
    const d = level - hers;
    return d <= LEVEL_TAGS.easy ? 'easy' : d >= LEVEL_TAGS.deadly ? 'deadly' : d >= LEVEL_TAGS.tough ? 'tough' : 'even';
  }

  update(enemies: readonly Enemy[], camera: THREE.Camera, hers: number, show: boolean): void {
    const seen = new Set<Enemy>();
    if (show && LEVEL_TAGS.show) {
      const w = this.layer.clientWidth;
      const h = this.layer.clientHeight;
      const L = LEVEL_TAGS;
      for (const e of enemies) {
        if (e.dead || e.isBoss || e.level <= 0 || e.kind === 'target' || e.scripted) continue;
        const spec = MODEL_MANIFEST[e.kind as keyof typeof MODEL_MANIFEST];
        // (its size now: a Blast Jelly swells before it bursts)
        const top = ((spec?.targetHeight ?? 1) + (spec?.groundOffset ?? 0)) * e.model.scale;
        this.v.set(e.pos.x, e.pos.y + top + L.lift, e.pos.z);
        const far = this.v.distanceTo(camera.position);
        if (far > L.distance) continue;
        this.v.project(camera);
        if (this.v.z > 1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) continue;
        seen.add(e);
        let t = this.tags.get(e);
        if (!t) {
          const el = document.createElement('div');
          el.className = 'lvTag';
          this.layer.appendChild(el);
          t = { el, text: '', tone: '' };
          this.tags.set(e, t);
        }
        // (a kind whose level is not told, the Storm Lizard: "Lv ???" in a colour of its own)
        const hidden = !!(ENEMIES as Record<string, EnemyDef>)[e.kind]?.levelHidden;
        const text = `${e.elite ? '◆ ' : ''}Lv ${hidden ? '???' : e.level}`;
        if (t.text !== text) t.el.textContent = t.text = text;
        const tone = hidden ? 'unknown' : LevelTags.tone(e.level, hers);
        if (t.tone !== tone) {
          t.el.dataset.tone = t.tone = tone;
        }
        const x = (this.v.x * 0.5 + 0.5) * w;
        const y = (-this.v.y * 0.5 + 0.5) * h;
        // (fading in with it as it appears, and out toward the far edge of the range)
        const fade = Math.min(1, (L.distance - far) / L.fadeOver) * (e.spawnIn > 0 ? 0.35 : 1);
        t.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
        t.el.style.opacity = fade.toFixed(2);
      }
    }
    for (const [e, t] of this.tags) {
      if (seen.has(e)) continue;
      t.el.remove();
      this.tags.delete(e);
    }
  }
}
