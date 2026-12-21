import { mulberry32 } from './sceneUtil';

/**
 * Worn footpaths. No two bend alike. Between a path's two ends stand control points, and a smooth curve (cubic
 * Bezier pieces, one between each pair of points) runs through them. Where the points stand is thrown afresh for
 * every path from that path's own style: how far apart its bends come (never evenly), how far each swings off
 * the line (a hand's breadth here, four metres there), and whether the next bend goes the same way as the last
 * or the other. Nothing makes them go left, right, left, right.
 *
 * Nothing here knows the map. The map says where a path starts and ends, what kind of path it is, and answers
 * questions about any spot (`TrailWorld`); this file throws many paths between the two ends and keeps the one that
 * stays out of everything, off the steep ground, and climbs least: so which way each bend goes is settled by the
 * ground it has to cross.
 */

export type P = [number, number];

/** What kind of path this is: every path has its own. */
export interface TrailStyle {
  /** Metres from one bend to the next (least, most). Drawn afresh each time, short gaps and long ones mixed. */
  gap: readonly [number, number];
  /** How far a bend swings off the straight line (least, most). Most are small; a few are large. */
  offset: readonly [number, number];
  /** Chance that a bend goes the same way as the one before it (0 = always the other way, 1 = always the same). */
  sameSide: number;
  /** How sharply it may turn: the most the swing may change per metre travelled between two bends. */
  sharp: number;
  /** A short path can be told exactly how many bends it has, instead of as many as its gaps allow. */
  bends?: number;
}

export interface TrailSpec {
  name: string;
  from: P;
  to: P;
  seed: number;
  style: TrailStyle;
  /** The way the path is heading as it leaves `from` / arrives at `to` (unit vectors), when that matters. */
  fromDir?: P;
  toDir?: P;
  /**
   * The lie of the route: places the path makes for in turn before its end (round a wood, past a tree). These are
   * what make it more than a wiggle on a straight line; the bends are thrown on each leg between them.
   */
  route?: P[];
  /** How many bends each leg has, leg by leg, where that is decided (null or missing: as many as the style's gaps allow). */
  legBends?: (number | null)[];
  /**
   * Points the path then passes through exactly, in order, on its way to `to`: a bank to follow, say. No bends are
   * thrown among them: there the path is the shape these points give it.
   */
  via?: P[];
}

export interface TrailRules {
  /** The finished path is a chain of points this far apart. */
  step: number;
  /** How many differently-bent paths are tried for each. */
  tries: number;
  /** Ground steeper than this is gone round, not crossed. */
  maxSlopeDeg: number;
}

export interface TrailWorld {
  height(x: number, z: number): number;
  /** 0 where a path may run; more the deeper it is inside something it must go round. `name` is the path asking. */
  blocked(x: number, z: number, name: string): number;
  /** Half the path's width and the depth of its bed at a point `s` metres along a path `length` long. */
  /** ...and how worn it is there: 1 bare trodden earth, 0 nothing to see. */
  profile(x: number, z: number, s: number, length: number, name: string): { half: number; depth: number; wear: number };
}

export interface Trail {
  name: string;
  /** The centre line, a point every `step`. */
  pts: P[];
  /** Half the width, and the depth of the bed, at each point. */
  half: Float32Array;
  depth: Float32Array;
  /** How worn it is at each point: 1 bare earth, 0 gone. */
  wear: Float32Array;
  length: number;
  /** How it came out, for the log and for checking: how many bends, the shortest and longest gap between them,
   *  the smallest and largest swing, which way each went (L/R), the steepest ground crossed, and how many of
   *  its points are inside something. */
  report: { bends: number; gaps: [number, number]; swings: [number, number]; sides: string; maxSlopeDeg: number; blocked: number; blockedAt: P | null; climb: number };
}

/** A smooth curve through `pts`: a cubic Bezier between each pair, its handles set from the neighbours either side. */
function through(pts: P[], step: number, fromDir?: P, toDir?: P): P[] {
  const n = pts.length;
  const gap = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  // a point before the first and after the last, so the ends leave and arrive the way they are asked to
  const first: P = fromDir ? [pts[0][0] - fromDir[0] * gap(pts[0], pts[1]), pts[0][1] - fromDir[1] * gap(pts[0], pts[1])] : [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]];
  const last: P = toDir ? [pts[n - 1][0] + toDir[0] * gap(pts[n - 2], pts[n - 1]), pts[n - 1][1] + toDir[1] * gap(pts[n - 2], pts[n - 1])] : [2 * pts[n - 1][0] - pts[n - 2][0], 2 * pts[n - 1][1] - pts[n - 2][1]];
  const all = [first, ...pts, last];
  const fine: P[] = [];
  for (let i = 1; i < all.length - 2; i++) {
    const [p0, p1, p2, p3] = [all[i - 1], all[i], all[i + 1], all[i + 2]];
    // Bezier handles: a sixth of the way along the line joining the neighbours
    const b1: P = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const b2: P = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    const pieces = Math.max(8, Math.ceil(gap(p1, p2) / (step * 0.2)));
    for (let k = 0; k < pieces; k++) {
      const t = k / pieces;
      const u = 1 - t;
      fine.push([u * u * u * p1[0] + 3 * u * u * t * b1[0] + 3 * u * t * t * b2[0] + t * t * t * p2[0], u * u * u * p1[1] + 3 * u * u * t * b1[1] + 3 * u * t * t * b2[1] + t * t * t * p2[1]]);
    }
  }
  fine.push(pts[n - 1]);
  // the same curve again as points an even `step` apart
  const even: P[] = [fine[0]];
  let carried = 0;
  for (let i = 1; i < fine.length; i++) {
    let [ax, az] = fine[i - 1];
    const [bx, bz] = fine[i];
    let seg = Math.hypot(bx - ax, bz - az);
    while (carried + seg >= step) {
      const t = (step - carried) / seg;
      ax += (bx - ax) * t;
      az += (bz - az) * t;
      even.push([ax, az]);
      seg = Math.hypot(bx - ax, bz - az);
      carried = 0;
    }
    carried += seg;
  }
  if (Math.hypot(even[even.length - 1][0] - pts[n - 1][0], even[even.length - 1][1] - pts[n - 1][1]) > step * 0.3) even.push(pts[n - 1]);
  else even[even.length - 1] = pts[n - 1];
  return even;
}

/** One path between the ends of `spec`: the best of `rules.tries` differently-bent ones. */
export function layTrail(spec: TrailSpec, rules: TrailRules, world: TrailWorld): Trail {
  const rand = mulberry32(spec.seed * 7919 + 13);
  const S = spec.style;
  // the legs: from the start, by way of each place on the route, to the first fixed point (or the end)
  const anchors: P[] = [spec.from, ...(spec.route ?? []), spec.via?.[0] ?? spec.to];
  let best: { pts: P[]; score: number; report: Trail['report'] } | null = null;
  for (let attempt = 0; attempt < rules.tries; attempt++) {
    const control: P[] = [spec.from];
    const gaps: number[] = [];
    const sizes: number[] = [];
    let sides = '';
    let way = rand() < 0.5 ? 1 : -1;
    for (let leg = 0; leg < anchors.length - 1; leg++) {
      const [x0, z0] = anchors[leg];
      const [x1, z1] = anchors[leg + 1];
      const run = Math.hypot(x1 - x0, z1 - z0);
      const along: P = [(x1 - x0) / run, (z1 - z0) / run];
      const side: P = [-along[1], along[0]];
      const set = spec.legBends?.[leg] ?? (anchors.length === 2 ? S.bends : undefined);
      // where the bends come: never evenly
      const at: number[] = [];
      if (set !== undefined && set !== null) {
        // a set number of bends, at uneven shares of the way
        const shares = Array.from({ length: set + 1 }, () => 0.35 + rand() * rand() * 2);
        const total = shares.reduce((a, b) => a + b, 0);
        let s = 0;
        for (let i = 0; i < set; i++) at.push((s += (shares[i] / total) * run));
      } else {
        // as many as fit: four gaps in ten are short ones, the rest anything up to the longest
        let s = 0;
        for (;;) {
          const gap = S.gap[0] + (S.gap[1] - S.gap[0]) * (rand() < 0.4 ? rand() * 0.3 : rand());
          if (s + gap > run - S.gap[0] * 0.7) break;
          at.push((s += gap));
        }
      }
      // how far each swings, and which way: the same way as the last or the other, by the path's own odds
      const swing: number[] = [];
      for (let i = 0; i < at.length; i++) {
        if (rand() >= S.sameSide) way = -way;
        // mostly small swings, now and then a large one
        swing.push(way * (S.offset[0] + (S.offset[1] - S.offset[0]) * rand() ** 1.7));
      }
      // no sharper than this path may turn: a swing cannot change faster than the ground between two bends allows
      for (let i = 0; i < at.length; i++) {
        const before = i === 0 ? 0 : swing[i - 1];
        const room = S.sharp * (at[i] - (i === 0 ? 0 : at[i - 1]));
        swing[i] = Math.min(before + room, Math.max(before - room, swing[i]));
      }
      for (let i = at.length - 1; i >= 0; i--) {
        const after = i === at.length - 1 ? 0 : swing[i + 1];
        const room = S.sharp * ((i === at.length - 1 ? run : at[i + 1]) - at[i]);
        swing[i] = Math.min(after + room, Math.max(after - room, swing[i]));
      }
      at.forEach((s, i) => control.push([x0 + along[0] * s + side[0] * swing[i], z0 + along[1] * s + side[1] * swing[i]]));
      // the place this leg makes for (the last leg's is added below, with whatever follows it)
      if (leg < anchors.length - 2) control.push(anchors[leg + 1]);
      at.forEach((s, i) => gaps.push(s - (i === 0 ? 0 : at[i - 1])));
      gaps.push(run - (at[at.length - 1] ?? 0));
      swing.forEach((v) => {
        sizes.push(Math.abs(v));
        sides += v < 0 ? 'L' : 'R';
      });
      if (leg < anchors.length - 2) sides += '·';
    }
    if (spec.via) control.push(...spec.via);
    control.push(spec.to);
    const pts = through(control, rules.step, spec.fromDir, spec.toDir);
    // how good is it: inside nothing, off the steep ground, and climbing as little as it can
    let blocked = 0;
    let steep = 0;
    let climb = 0;
    let maxSlope = 0;
    let depthInside = 0;
    let blockedAt: P | null = null;
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      const inside = world.blocked(x, z, spec.name);
      if (inside > 0) {
        blocked++;
        blockedAt ??= [x, z];
        depthInside += inside;
      }
      if (i > 0) {
        const rise = Math.abs(world.height(x, z) - world.height(pts[i - 1][0], pts[i - 1][1]));
        climb += rise;
        // the ground's own steepness there, whichever way it faces
        const e = 0.6;
        const slope = (Math.atan(Math.hypot(world.height(x + e, z) - world.height(x - e, z), world.height(x, z + e) - world.height(x, z - e)) / (2 * e)) * 180) / Math.PI;
        maxSlope = Math.max(maxSlope, slope);
        if (slope > rules.maxSlopeDeg) steep++;
      }
    }
    const score = blocked * 1000 + depthInside * 200 + steep * 1000 + climb;
    if (!best || score < best.score) {
      best = {
        pts,
        score,
        report: { bends: sizes.length, gaps: [Math.min(...gaps), Math.max(...gaps)], swings: sizes.length ? [Math.min(...sizes), Math.max(...sizes)] : [0, 0], sides, maxSlopeDeg: maxSlope, blocked, blockedAt, climb },
      };
    }
  }
  const pts = best!.pts;
  const length = (pts.length - 1) * rules.step;
  const half = new Float32Array(pts.length);
  const depth = new Float32Array(pts.length);
  const wear = new Float32Array(pts.length);
  pts.forEach(([x, z], i) => {
    const p = world.profile(x, z, i * rules.step, length, spec.name);
    half[i] = p.half;
    depth[i] = p.depth;
    wear[i] = p.wear;
  });
  return { name: spec.name, pts, half, depth, wear, length, report: best!.report };
}

/** Where a spot stands against the nearest path. */
export interface Near {
  /** Distance to the nearest centre line, and that path's half-width and bed depth there. */
  d: number;
  half: number;
  depth: number;
  wear: number;
  trail: number;
}

/**
 * Every path, sorted into a grid so "how far is the nearest path from here" is quick: the ground asks it for every
 * point it draws.
 */
export class TrailMap {
  private readonly cells = new Map<number, number[]>();
  private readonly segs: { t: number; i: number }[] = [];
  private readonly cell: number;

  constructor(
    readonly trails: Trail[],
    /** Nothing further from a path than this ever asks about it. */
    readonly reach: number,
  ) {
    this.cell = Math.max(2, reach);
    trails.forEach((trail, t) => {
      for (let i = 0; i < trail.pts.length - 1; i++) {
        const id = this.segs.push({ t, i }) - 1;
        const [ax, az] = trail.pts[i];
        const [bx, bz] = trail.pts[i + 1];
        const c0 = Math.floor((Math.min(ax, bx) - reach) / this.cell);
        const c1 = Math.floor((Math.max(ax, bx) + reach) / this.cell);
        const r0 = Math.floor((Math.min(az, bz) - reach) / this.cell);
        const r1 = Math.floor((Math.max(az, bz) + reach) / this.cell);
        for (let c = c0; c <= c1; c++) {
          for (let r = r0; r <= r1; r++) {
            const key = c * 100003 + r;
            const list = this.cells.get(key);
            if (list) list.push(id);
            else this.cells.set(key, [id]);
          }
        }
      }
    });
  }

  /** The nearest path to (x, z), or null when none is within `reach`. `only` asks about one path alone. */
  near(x: number, z: number, only = -1): Near | null {
    const list = this.cells.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell));
    if (!list) return null;
    let best: Near | null = null;
    for (const id of list) {
      const { t, i } = this.segs[id];
      if (only >= 0 && t !== only) continue;
      const trail = this.trails[t];
      const [ax, az] = trail.pts[i];
      const [bx, bz] = trail.pts[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const k = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(x - (ax + dx * k), z - (az + dz * k));
      if (d > this.reach || (best && d >= best.d)) continue;
      best = { d, half: trail.half[i] + (trail.half[i + 1] - trail.half[i]) * k, depth: trail.depth[i] + (trail.depth[i + 1] - trail.depth[i]) * k, wear: trail.wear[i] + (trail.wear[i + 1] - trail.wear[i]) * k, trail: t };
    }
    return best;
  }
}
