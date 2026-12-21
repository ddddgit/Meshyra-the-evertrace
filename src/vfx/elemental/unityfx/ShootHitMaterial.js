import {
  AddEquation,
  CustomBlending,
  DoubleSide,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector3
} from 'three';
import { commonGLSL } from '../shaders/lib/common.glsl.js';
import { sharedUniforms } from '../core/FrameUniforms.js';
import { PARTICLE_VERTEX } from './UberFxMaterial.js';

/**
 * "Shader Graphs/Fx_Shoot&Hit_Particle_add" and "..._apb", from the stylised
 * Shoot & Hit Vol.2 pack (Energy Ball), ported from the GLES3 programs compiled
 * into the pack's bundle. Both read one packed atlas through TEXCOORD0.xy (the
 * flipbook tile) and the renderer's custom data, packed as Unity packs the
 * streams Position, Normal, Color, UV, UV2, Custom1.xyzw, Custom2.xyzw:
 *
 *   TEXCOORD1.x  dissolve, 0 whole .. 1 gone          (custom1.x)
 *   TEXCOORD1.y  dissolve edge softness, 0..0.5       (custom1.y)
 *   TEXCOORD1.z  horizontal UV distortion amount      (custom1.z)
 *   TEXCOORD1.w  intensity                            (custom1.w)
 *   TEXCOORD2.x  soft-particle factor, 1/metres       (custom2.x)
 *
 * The atlas's blue channel is the distortion noise, red the shape (times the
 * vertex colour), green the dissolve noise and alpha the mask.
 *
 *   _add: rgb = mask × shape × colour × intensity × colour.a, alpha 1,
 *         Blend SrcAlpha One (so plain additive)
 *   _apb: rgb = saturate(shape × colour) × intensity, alpha = mask × colour.a,
 *         Blend SrcAlpha OneMinusSrcAlpha
 *
 * Both cull nothing and write no depth (from the compiled pass state; the
 * material's _Surface/_SrcBlend floats are URP leftovers the graph ignores).
 * Soft particles are a material toggle: Boolean_2FAC1FE4 (_add) and
 * Boolean_BB495B7B (_apb), read from the sandbox's depth prepass.
 */

const KINDS = {
  add: { dst: OneFactor, softToggle: 'Boolean_2FAC1FE4' },
  apb: { dst: OneMinusSrcAlphaFactor, softToggle: 'Boolean_BB495B7B' }
};

const FRAGMENT = /* glsl */ `
  uniform sampler2D _MainTex;
  uniform float uIntensity;
  uniform float uColorClip;
  uniform float uGlobalGlow;
  uniform float uSoftScale;
  uniform vec2 uResolution;
  uniform sampler2D uSceneDepth;
  uniform float uCameraNear;
  uniform float uCameraFar;

  varying vec4 vT0;   // uv.xy (atlas tile), uv2
  varying vec3 vT1;   // TEXCOORD1.xyz: dissolve, softness, distortion
  varying vec2 vT2;   // TEXCOORD1.w intensity, TEXCOORD2.x soft factor
  varying vec4 vColor;
  varying float vViewZ;

  ${commonGLSL}

  void main() {
    vec2 uv = vT0.xy;
    float warp = texture2D(_MainTex, uv).b;
    vec4 tex = texture2D(_MainTex, uv + vec2(uv.x * vT1.z * warp, 0.0));

    vec3 col = tex.r * vColor.rgb;
    #ifdef ALPHA_BLEND
      col = clamp(col, 0.0, 1.0);
    #endif

    // dissolve: the mask minus a smoothstep of the dissolve noise, its edge
    // as soft as TEXCOORD1.y; at 0.5 (every layer of the pack) the graph
    // divides by zero, which the GPU turns into a hard step
    float s = clamp(vT1.y, 0.0, 0.5);
    float v = (1.0 - tex.g) + vT1.x * (2.0 - 2.0 * s) + (s - 1.0) - s;
    float span = 1.0 - 2.0 * s;
    float x = span > 1e-5 ? clamp(v / span, 0.0, 1.0) : (v > 0.0 ? 1.0 : 0.0);
    float mask = clamp(tex.a - x * x * (3.0 - 2.0 * x), 0.0, 1.0);

    #ifdef USE_SOFT
      float sceneViewZ = perspectiveDepthToViewZ(
        unpackRGBAToDepth(texture2D(uSceneDepth, gl_FragCoord.xy / uResolution)), uCameraNear, uCameraFar);
      mask *= clamp((vViewZ - sceneViewZ) * vT2.y / max(uSoftScale, 1e-4), 0.0, 1.0);
    #endif

    #ifdef ALPHA_BLEND
      vec3 rgb = col * vT2.x;
      float alpha = mask * vColor.a;
      if (alpha <= 0.0005) discard;
    #else
      vec3 rgb = mask * col * vT2.x * vColor.a;
      float alpha = 1.0;
      if (dot(rgb, vec3(1.0)) <= 0.0005) discard;
    #endif

    rgb *= uIntensity;
    if (uColorClip > 0.0) rgb = min(rgb, vec3(uColorClip));
    gl_FragColor = vec4(rgb * uGlobalGlow, alpha);
  }
`;

/**
 * A factory for one of the two graphs, with createUberFxMaterial's arguments,
 * for UnityFxEffect's shader table.
 * @param {'add'|'apb'} kind
 */
export function shootHitMaterial(kind) {
  const blend = KINDS[kind];
  return function createShootHitMaterial(json, textures, options, white) {
    const floats = json.floats || {};
    const s = json.textures?.Texture2D_F593E37E;
    const texture = (s?.texture && textures.get(s.texture)) || white;
    const pivot = options.pivot || { x: 0, y: 0, z: 0 };
    const defines = { RENDER_MODE: options.renderMode, ALIGN: options.alignment };
    if (kind === 'apb') defines.ALPHA_BLEND = '';
    if (floats[blend.softToggle] && options.soft) defines.USE_SOFT = '';

    const material = new ShaderMaterial({
      name: `ShootHit_${kind}:${json.name}`,
      defines,
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: SrcAlphaFactor,
      blendDst: blend.dst,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: blend.dst,
      toneMapped: false,
      uniforms: sharedUniforms({
        uPivot: { value: new Vector3(pivot.x, pivot.y, pivot.z) },
        uLengthScale: { value: options.lengthScale ?? 2 },
        uVelocityScale: { value: options.velocityScale ?? 0 },
        uIntensity: { value: 1 },
        uSoftScale: { value: 1 },
        uColorClip: { value: 1 },
        _MainTex: { value: texture }
      })
    });
    material.userData.renderQueue = json.renderQueue > 0 ? json.renderQueue : 3000;
    material.userData.additive = blend.dst === OneFactor;
    material.userData.cull = 0;
    return material;
  };
}

/**
 * "Shader Graphs/Fx_Shoot&HitVol2_Modeling", the same pack's lit mesh shader
 * for solid debris (Frost Bolt's ice crystal, shards and chunks). From its
 * compiled programs: an opaque surface (depth written, both sides drawn)
 * whose albedo is _MainTex × Vector1_AEB98875 × the vertex colour, and whose
 * packed _MainTex_Sub gives metalness (r × Vector1_AAF00C2E), smoothness
 * (r × Vector1_7033DCAE) and, in g, a blend of its emission from the albedo
 * to the custom colour (TEXCOORD1.rgb × TEXCOORD1.w; zero while the Custom
 * Data module is off, as on every Frost Bolt layer). So it glows its own
 * colour and the lights shade on top. Unity lit it with the studio's lights;
 * here a fixed key light from above and an ambient stand in for them
 * (MODEL_KEY, MODEL_AMBIENT). Vector1_748A98F, Vector1_A2086425 and
 * Color_2941F138 are declared and never read.
 */
const MODEL_FRAGMENT = /* glsl */ `
  uniform sampler2D _MainTex;
  uniform sampler2D _MainTex_Sub;
  uniform float uAlbedoScale;
  uniform float uMetalScale;
  uniform float uSmoothScale;
  uniform float uIntensity;
  uniform float uColorClip;
  uniform float uGlobalGlow;

  varying vec4 vT0;   // uv.xy
  varying vec3 vT1;   // TEXCOORD1.xyz: the custom colour
  varying vec2 vT2;   // TEXCOORD1.w: its intensity
  varying vec4 vColor;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  const vec3 MODEL_KEY_DIR = vec3(0.35, 1.0, 0.25);
  const vec3 MODEL_KEY = vec3(0.8);
  const vec3 MODEL_AMBIENT = vec3(0.25);

  void main() {
    vec2 uv = vT0.xy;
    vec3 base = texture2D(_MainTex, uv).rgb * uAlbedoScale;
    vec3 albedo = base * vColor.rgb;
    vec2 sub = texture2D(_MainTex_Sub, uv).xy;
    vec3 emission = mix(albedo, vT1 * vT2.x, sub.y);

    float metal = clamp(sub.x * uMetalScale, 0.0, 1.0);
    float smoothness = clamp(sub.x * uSmoothScale, 0.0, 1.0);
    vec3 diffuse = albedo * (0.96 - 0.96 * metal);
    vec3 specColor = metal * base + 0.04;

    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;
    vec3 v = normalize(cameraPosition - vWorldPos);
    vec3 l = normalize(MODEL_KEY_DIR);
    float ndl = max(dot(n, l), 0.0);
    float shininess = exp2(10.0 * smoothness + 1.0);
    float spec = pow(max(dot(n, normalize(l + v)), 0.0), shininess) * (shininess + 8.0) / 25.13 * ndl;

    vec3 rgb = emission + diffuse * (MODEL_AMBIENT + MODEL_KEY * ndl) + specColor * spec * MODEL_KEY;
    rgb *= uIntensity;
    if (uColorClip > 0.0) rgb = min(rgb, vec3(uColorClip));
    gl_FragColor = vec4(rgb * uGlobalGlow, 1.0);
  }
`;

/** The lit mesh graph, with createUberFxMaterial's arguments. */
export function createShootHitModelingMaterial(json, textures, options, white) {
  const floats = json.floats || {};
  const tex = (slot) => {
    const s = json.textures?.[slot];
    return (s?.texture && textures.get(s.texture)) || white;
  };
  const pivot = options.pivot || { x: 0, y: 0, z: 0 };
  const material = new ShaderMaterial({
    name: `ShootHit_model:${json.name}`,
    defines: { RENDER_MODE: options.renderMode, ALIGN: options.alignment },
    vertexShader: PARTICLE_VERTEX,
    fragmentShader: MODEL_FRAGMENT,
    transparent: false,
    depthWrite: true,
    side: DoubleSide,
    toneMapped: false,
    uniforms: sharedUniforms({
      uPivot: { value: new Vector3(pivot.x, pivot.y, pivot.z) },
      uLengthScale: { value: options.lengthScale ?? 2 },
      uVelocityScale: { value: options.velocityScale ?? 0 },
      uIntensity: { value: 1 },
      uSoftScale: { value: 1 },
      uColorClip: { value: 1 },
      uAlbedoScale: { value: floats.Vector1_AEB98875 ?? 1 },
      uMetalScale: { value: floats.Vector1_AAF00C2E ?? 0 },
      uSmoothScale: { value: floats.Vector1_7033DCAE ?? 0 },
      _MainTex: { value: tex('_MainTex') },
      _MainTex_Sub: { value: tex('_MainTex_Sub') }
    })
  });
  material.userData.renderQueue = json.renderQueue > 0 ? json.renderQueue : 2000;
  material.userData.additive = false;
  material.userData.cull = 0;
  return material;
}
