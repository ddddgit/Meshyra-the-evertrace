import type * as THREE from 'three';

export interface TriggerDef {
  id: string;
  x: number;
  z: number;
  radius: number;
  /** Extra distance before "leave" fires, so standing on the edge does not flicker. */
  exitPadding?: number;
  /** Only counts while the player's height is inside this range. */
  minY?: number;
  maxY?: number;
  onEnter?(id: string): void;
  onExit?(id: string): void;
}

interface Entry {
  def: TriggerDef;
  inside: boolean;
  enabled: boolean;
}

/** Trigger volumes: story beats, gates and spawns all hang off the same enter / leave callbacks. */
export class Triggers {
  private readonly entries = new Map<string, Entry>();

  add(def: TriggerDef): void {
    this.entries.set(def.id, { def, inside: false, enabled: true });
  }

  remove(id: string): void {
    this.entries.delete(id);
  }

  setEnabled(id: string, enabled: boolean): void {
    const e = this.entries.get(id);
    if (!e) return;
    e.enabled = enabled;
    if (!enabled) e.inside = false;
  }

  isInside(id: string): boolean {
    return this.entries.get(id)?.inside ?? false;
  }

  /** Forget who is inside what (run restart). The next update fires "enter" again where it applies. */
  reset(): void {
    for (const e of this.entries.values()) e.inside = false;
  }

  clear(): void {
    this.entries.clear();
  }

  update(pos: THREE.Vector3): void {
    for (const e of this.entries.values()) {
      if (!e.enabled) continue;
      const d = e.def;
      const inY = (d.minY === undefined || pos.y >= d.minY) && (d.maxY === undefined || pos.y <= d.maxY);
      const dist = Math.hypot(pos.x - d.x, pos.z - d.z);
      if (!e.inside && inY && dist <= d.radius) {
        e.inside = true;
        d.onEnter?.(d.id);
      } else if (e.inside && (!inY || dist > d.radius + (d.exitPadding ?? 0.5))) {
        e.inside = false;
        d.onExit?.(d.id);
      }
    }
  }
}
