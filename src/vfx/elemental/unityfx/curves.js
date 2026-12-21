/**
 * Unity's animated values, evaluated the way Shuriken evaluates them.
 *
 * Everything here reads the JSON that kfang-fx exports for a prefab, which is
 * Unity's serialized data with its own field names:
 *
 *   AnimationCurve   { m_Curve: [{ time, value, inSlope, outSlope }] }
 *   MinMaxCurve      { minMaxState, scalar, minScalar, maxCurve, minCurve }
 *   Gradient         { key0..key7, ctime0..7, atime0..7, m_NumColorKeys, ... }
 *   MinMaxGradient   { minMaxState, minColor, maxColor, minGradient, maxGradient }
 */

/** MinMaxCurve.minMaxState */
export const CurveMode = {
  CONSTANT: 0,
  CURVE: 1,
  TWO_CURVES: 2,
  TWO_CONSTANTS: 3
};

/** MinMaxGradient.minMaxState */
export const GradientMode = {
  COLOR: 0,
  GRADIENT: 1,
  TWO_COLORS: 2,
  TWO_GRADIENTS: 3,
  RANDOM_COLOR: 4
};

/**
 * One AnimationCurve at `t`: cubic Hermite between keys, clamped outside them.
 * A key with an infinite tangent holds its value (a stepped curve).
 */
export function evalCurve(curve, t) {
  const keys = curve?.m_Curve;
  if (!keys || keys.length === 0) return 0;
  if (keys.length === 1 || t <= keys[0].time) return keys[0].value;
  const last = keys[keys.length - 1];
  if (t >= last.time) return last.value;

  let i = 1;
  while (i < keys.length - 1 && keys[i].time < t) i++;
  const a = keys[i - 1];
  const b = keys[i];
  const span = b.time - a.time;
  if (span <= 1e-6) return b.value;
  if (!Number.isFinite(a.outSlope) || !Number.isFinite(b.inSlope)) return a.value;

  const s = (t - a.time) / span;
  const s2 = s * s;
  const s3 = s2 * s;
  return (
    (2 * s3 - 3 * s2 + 1) * a.value +
    (s3 - 2 * s2 + s) * span * a.outSlope +
    (-2 * s3 + 3 * s2) * b.value +
    (s3 - s2) * span * b.inSlope
  );
}

/**
 * A MinMaxCurve at `t` (0..1 of a lifetime or of the system's duration).
 * `rand` is the particle's own 0..1 draw for this property, so a "random
 * between" value stays put for the particle's whole life, as in Unity.
 */
export function evalMinMax(mm, t = 0, rand = 0) {
  if (!mm) return 0;
  switch (mm.minMaxState) {
    case CurveMode.CURVE:
      return mm.scalar * evalCurve(mm.maxCurve, t);
    case CurveMode.TWO_CURVES: {
      const lo = evalCurve(mm.minCurve, t);
      const hi = evalCurve(mm.maxCurve, t);
      return mm.scalar * (lo + (hi - lo) * rand);
    }
    case CurveMode.TWO_CONSTANTS:
      return mm.minScalar + (mm.scalar - mm.minScalar) * rand;
    default:
      return mm.scalar;
  }
}

/** The largest value a MinMaxCurve can reach. Used to size buffers. */
export function maxOfMinMax(mm) {
  if (!mm) return 0;
  const peak = (curve) => {
    const keys = curve?.m_Curve || [];
    return keys.length ? Math.max(...keys.map((k) => Math.abs(k.value))) : 0;
  };
  switch (mm.minMaxState) {
    case CurveMode.CURVE:
      return Math.abs(mm.scalar) * peak(mm.maxCurve);
    case CurveMode.TWO_CURVES:
      return Math.abs(mm.scalar) * Math.max(peak(mm.maxCurve), peak(mm.minCurve));
    case CurveMode.TWO_CONSTANTS:
      return Math.max(Math.abs(mm.scalar), Math.abs(mm.minScalar));
    default:
      return Math.abs(mm.scalar);
  }
}

const KEY_TIME = 1 / 65535;

function sampleKeys(g, count, timePrefix, t, pick) {
  if (count <= 0) return null;
  const time = (i) => g[timePrefix + i] * KEY_TIME;
  if (count === 1 || t <= time(0)) return pick(g.key0, g.key0, 0);
  const lastIndex = count - 1;
  if (t >= time(lastIndex)) return pick(g['key' + lastIndex], g['key' + lastIndex], 0);
  let i = 1;
  while (i < lastIndex && time(i) < t) i++;
  const t0 = time(i - 1);
  const t1 = time(i);
  const fixed = g.m_Mode === 1;
  if (fixed) return pick(g['key' + i], g['key' + i], 0);
  const f = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
  return pick(g['key' + (i - 1)], g['key' + i], f);
}

/**
 * A Gradient at `t` into `out` ({ r, g, b, a }), in the colour space Unity
 * stored it in (gamma). Colour and alpha keys are separate tracks.
 */
export function evalGradient(g, t, out) {
  if (!g) {
    out.r = out.g = out.b = out.a = 1;
    return out;
  }
  sampleKeys(g, g.m_NumColorKeys, 'ctime', t, (a, b, f) => {
    out.r = a.r + (b.r - a.r) * f;
    out.g = a.g + (b.g - a.g) * f;
    out.b = a.b + (b.b - a.b) * f;
  });
  sampleKeys(g, g.m_NumAlphaKeys, 'atime', t, (a, b, f) => {
    out.a = a.a + (b.a - a.a) * f;
  });
  return out;
}

const _lo = { r: 1, g: 1, b: 1, a: 1 };
const _hi = { r: 1, g: 1, b: 1, a: 1 };

function copyColor(c, out) {
  out.r = c?.r ?? 1;
  out.g = c?.g ?? 1;
  out.b = c?.b ?? 1;
  out.a = c?.a ?? 1;
  return out;
}

function mixColor(a, b, f, out) {
  out.r = a.r + (b.r - a.r) * f;
  out.g = a.g + (b.g - a.g) * f;
  out.b = a.b + (b.b - a.b) * f;
  out.a = a.a + (b.a - a.a) * f;
  return out;
}

/** A MinMaxGradient at `t` into `out`. `rand` is the particle's own draw. */
export function evalMinMaxGradient(mmg, t, rand, out) {
  if (!mmg) return copyColor(null, out);
  switch (mmg.minMaxState) {
    case GradientMode.GRADIENT:
      return evalGradient(mmg.maxGradient, t, out);
    case GradientMode.TWO_COLORS:
      return mixColor(copyColor(mmg.minColor, _lo), copyColor(mmg.maxColor, _hi), rand, out);
    case GradientMode.TWO_GRADIENTS:
      evalGradient(mmg.minGradient, t, _lo);
      evalGradient(mmg.maxGradient, t, _hi);
      return mixColor(_lo, _hi, rand, out);
    case GradientMode.RANDOM_COLOR:
      return evalGradient(mmg.maxGradient, rand, out);
    default:
      return copyColor(mmg.maxColor, out);
  }
}

/**
 * Unity's GammaToLinearSpace, including its HDR branch: material colours and
 * particle colours are authored in gamma and converted when the project
 * renders in linear space, which these packs do.
 */
export function gammaToLinear(v) {
  if (v <= 0.04045) return v / 12.92;
  if (v < 1) return Math.pow((v + 0.055) / 1.055, 2.4);
  return Math.pow(v, 2.2);
}

/** Small, fast, seedable PRNG (mulberry32). Returns a function → [0, 1). */
export function createRandom(seed) {
  let a = seed >>> 0 || 0x9e3779b9;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
