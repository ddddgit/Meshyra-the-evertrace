import {
  AddEquation,
  CustomBlending,
  DoubleSide,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector2,
  Vector3,
  Vector4
} from 'three';
import { sharedUniforms } from '../core/FrameUniforms.js';
import { BLEND, PARTICLE_VERTEX } from './UberFxMaterial.js';

/**
 * The Stormsurge pack's two lit Shader Graphs (雷暴·地面电裂), ported from the
 * GLES3 programs compiled into its bundle (the Deferred variants, which write
 * the surface terms with no lighting loop around them, read alongside the
 * transparent Forward one for the alpha):
 *
 * "CubeRift/Stormsurge/Piloto PBR Simple": an opaque lit mesh (the thrown
 * rocks). Albedo = _BaseColorMap × _BaseColorTint, with no vertex colour;
 * emission = _Emission × _EmissiveTint × _Intensity + albedo ×
 * _Self_Ilumination_Intensity. _OcclusionRoughtMetal packs occlusion (r ×
 * _OcclusionScale, ambient only), roughness (g: smoothness = (1 − g) ×
 * _SmoothnessScale) and metalness (b × _MetallicScale).
 *
 * "CubeRift/Stormsurge/PBR FX": the same surface for particles (the dark crack
 * decal), alpha blended and alpha clipped. The base, normal, emission and mask
 * maps each pan with time and can be pushed by a distortion sum of
 * _Detail_Map's channels. Base × _BaseColorTint × _Self_Ilumination_Intensity
 * is both an emission term and, times the vertex colour and (TEXCOORD0.z + 1),
 * the albedo. Alpha = base alpha × a dissolve × vertex alpha, discarded under
 * _AlphaClipping; the dissolve compares _Dissolve_Map (its channels summed,
 * offset by TEXCOORD1.xy) against a threshold that TEXCOORD0.w sweeps across
 * _Dissolve_Fade_Range, smoothstepped over −_Dissolve_Fade_Range.x.
 *
 * The same Simple graph ships in the 拾取与增益 pack as "Piloto Studio/Piloto PBR
 * Simple" (its compiled programs are byte for byte Stormsurge's): there it
 * draws 宝箱开启's treasure chest and coins, a MeshRenderer rather than a
 * particle layer, through STATIC_VERTEX (`options.staticMesh`).
 *
 * Simple's normal map is played (`_Normal`, `_NormalScale`, unpacked as the
 * compiled shader does: x = a × r, so both the DXT5nm and the two-channel
 * layouts read right), bent by a tangent frame taken from screen-space
 * derivatives of the position and UVs, since the meshes carry no tangents.
 * Left out: PBR FX's normal map (its panning and distortion are unread; the
 * one material seen is near black, where it barely shows), the vertex
 * offset (TEXCOORD1.z, zero in every material seen). The shading is Unity's
 * built-in BRDF1 under a fixed key light and one ambient/environment colour
 * (PBR_KEY, PBR_AMBIENT) standing in for the studio's lights, fitted to the
 * rocks' brightness in the preview video. The unset maps are white, as the
 * graphs declare them: the rocks' mask reads metallic 1, roughness 1.
 */
const FRAGMENT = /* glsl */ `
  uniform sampler2D _BaseColorMap;
  uniform vec4 _BaseColorMap_ST;
  uniform sampler2D _Emission;
  uniform vec4 _Emission_ST;
  uniform sampler2D _OcclusionRoughtMetal;
  uniform vec4 _OcclusionRoughtMetal_ST;
  uniform vec3 _BaseColorTint;
  uniform vec3 _EmissiveTint;
  uniform float _Intensity;
  uniform float _Self_Ilumination_Intensity;
  uniform float _MetallicScale;
  uniform float _SmoothnessScale;
  uniform float _OcclusionScale;
  #ifdef PBR_NORMALMAP
    uniform sampler2D _Normal;
    uniform vec4 _Normal_ST;
    uniform float _NormalScale;
  #endif
  #ifdef PBR_FX
    uniform sampler2D _Detail_Map;
    uniform vec4 _Detail_Map_ST;
    uniform vec2 _Detail_Map_Panning;
    uniform vec4 _Detail_Distortion_Channel;
    uniform float _Distortion_Base_Intensity;
    uniform float _Distortion_Dissolve_Intensity;
    uniform vec2 _Base_Map_Panning;
    uniform vec2 _Emission_Panning;
    uniform vec2 _PBR_Mask_Panning;
    uniform sampler2D _Dissolve_Map;
    uniform vec4 _Dissolve_Map_ST;
    uniform vec4 _Detail_Dissolve_Channel;
    uniform vec2 _Dissolve_Fade_Range;
    uniform float _AlphaClipping;
  #endif

  uniform float uTime;
  uniform float uIntensity;
  uniform float uColorClip;
  uniform float uGlobalGlow;
  uniform float uFade;
  uniform vec3 uPbrKey;
  uniform vec3 uPbrKeyDir;
  uniform vec3 uPbrAmbient;
  uniform vec3 uPbrReflect;

  varying vec4 vT0;   // uv.xy, TEXCOORD0.zw (custom1.xy)
  varying vec3 vT1;   // TEXCOORD1.xyz
  varying vec4 vColor;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  // The studio's lights (PBR_LIGHTS below): a key light, the ambient light
  // and the environment reflection, which Unity takes from the sky.
  const float PI = 3.14159265;

  vec4 sampleST(sampler2D map, vec2 uv, vec4 st) {
    return texture2D(map, uv * st.xy + st.zw);
  }

  #ifdef PBR_NORMALMAP
    // A tangent frame from derivatives (three's perturbNormal2Arb), and the
    // graph's unpack: UnpackNormalmapRGorAG, then the strength applied to xy
    // and z eased toward 1 by saturate(_NormalScale).
    vec3 bentNormal(vec3 n, vec2 uv) {
      vec3 packed = sampleST(_Normal, uv, _Normal_ST).xyw;
      vec2 xy = vec2(packed.z * packed.x, packed.y) * 2.0 - 1.0;
      float z = sqrt(1.0 - min(dot(xy, xy), 1.0));
      xy *= _NormalScale;
      z = mix(1.0, z, clamp(_NormalScale, 0.0, 1.0));
      vec3 q0 = dFdx(vWorldPos);
      vec3 q1 = dFdy(vWorldPos);
      vec2 st0 = dFdx(uv);
      vec2 st1 = dFdy(uv);
      vec3 q1perp = cross(q1, n);
      vec3 q0perp = cross(n, q0);
      vec3 T = q1perp * st0.x + q0perp * st1.x;
      vec3 B = q1perp * st0.y + q0perp * st1.y;
      float det = max(dot(T, T), dot(B, B));
      float scale = det == 0.0 ? 0.0 : inversesqrt(det);
      return normalize(T * (xy.x * scale) + B * (xy.y * scale) + n * z);
    }
  #endif

  void main() {
    vec2 uv = vT0.xy;
    float t = uTime;
    #ifdef PBR_FX
      vec4 detail = clamp(sampleST(_Detail_Map, uv + _Detail_Map_Panning * t, _Detail_Map_ST) * _Detail_Distortion_Channel, 0.0, 1.0);
      float distortion = min(detail.x + detail.y + detail.z + detail.w, 1.0);
      vec4 base = sampleST(_BaseColorMap, uv + distortion * _Distortion_Base_Intensity + _Base_Map_Panning * t, _BaseColorMap_ST);
      vec3 selfLit = base.rgb * _BaseColorTint * _Self_Ilumination_Intensity;
      vec3 albedo = selfLit * vColor.rgb * (vT0.z + 1.0);
      vec3 emission = _EmissiveTint * sampleST(_Emission, uv + _Emission_Panning * t, _Emission_ST).rgb + selfLit;
      vec3 orm = sampleST(_OcclusionRoughtMetal, uv + _PBR_Mask_Panning * t, _OcclusionRoughtMetal_ST).rgb;

      float threshold = (vT0.w - 1.0) * (_Dissolve_Fade_Range.y - _Dissolve_Fade_Range.x) + _Dissolve_Fade_Range.x;
      vec4 dissolveTex = clamp(sampleST(_Dissolve_Map, uv + vT1.xy + distortion * _Distortion_Dissolve_Intensity, _Dissolve_Map_ST) * _Detail_Dissolve_Channel, 0.0, 1.0);
      float dissolve = min(dissolveTex.x + dissolveTex.y + dissolveTex.z + dissolveTex.w, 1.0);
      float a = clamp((dissolve - threshold) / -_Dissolve_Fade_Range.x, 0.0, 1.0);
      a = min(a * a * (3.0 - 2.0 * a), 1.0);
      float alpha = base.a * a * vColor.a;
      if (alpha < _AlphaClipping) discard;
    #else
      vec3 albedo = sampleST(_BaseColorMap, uv, _BaseColorMap_ST).rgb * _BaseColorTint;
      vec3 emission = sampleST(_Emission, uv, _Emission_ST).rgb * _EmissiveTint * _Intensity + albedo * _Self_Ilumination_Intensity;
      vec3 orm = sampleST(_OcclusionRoughtMetal, uv, _OcclusionRoughtMetal_ST).rgb;
      float alpha = 1.0;
    #endif

    float smoothness = clamp(clamp(1.0 - orm.y, 0.0, 1.0) * _SmoothnessScale, 0.0, 1.0);
    float metal = clamp(orm.z * _MetallicScale, 0.0, 1.0);
    float occlusion = abs(orm.x * _OcclusionScale);
    float oneMinusReflectivity = 0.96 - 0.96 * metal;
    vec3 diffuse = albedo * oneMinusReflectivity;
    vec3 specColor = mix(vec3(0.04), albedo, metal);

    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;
    #ifdef PBR_NORMALMAP
      n = bentNormal(n, uv);
    #endif
    vec3 v = normalize(cameraPosition - vWorldPos);
    vec3 l = normalize(uPbrKeyDir);
    // Unity's built-in BRDF1 (UnityStandardBRDF.cginc): GGX with Smith-joint
    // visibility and Schlick Fresnel for the key light; the ambient and the
    // environment reflection both scaled by occlusion, the reflection
    // reduced by roughness and brightening to grazingTerm at the rim. A
    // rough metal (the rocks: no mask map, so metallic 1 and roughness 1)
    // has no diffuse at all and is lit by these two terms alone.
    vec3 h = normalize(l + v);
    float nl = clamp(dot(n, l), 0.0, 1.0);
    float nv = abs(dot(n, v));
    float nh = clamp(dot(n, h), 0.0, 1.0);
    float lh = clamp(dot(l, h), 0.0, 1.0);
    float roughness = max((1.0 - smoothness) * (1.0 - smoothness), 0.002);
    float lambdaV = nl * (nv * (1.0 - roughness) + roughness);
    float lambdaL = nv * (nl * (1.0 - roughness) + roughness);
    float visibility = 0.5 / (lambdaV + lambdaL + 1e-5);
    float a2 = roughness * roughness;
    float d = (nh * a2 - nh) * nh + 1.0;
    float ggx = a2 / (PI * (d * d + 1e-7));
    float specularTerm = max(0.0, visibility * ggx * PI * nl);
    vec3 fresnel = specColor + (1.0 - specColor) * pow(1.0 - lh, 5.0);
    float grazing = clamp(smoothness + 1.0 - oneMinusReflectivity, 0.0, 1.0);
    vec3 rim = mix(specColor, vec3(grazing), pow(1.0 - nv, 5.0));
    float surfaceReduction = 1.0 / (roughness * roughness + 1.0);

    vec3 rgb = emission
      + diffuse * (uPbrAmbient * occlusion + uPbrKey * nl)
      + specularTerm * uPbrKey * fresnel
      + surfaceReduction * uPbrReflect * occlusion * rim;
    rgb *= uIntensity;
    if (uColorClip > 0.0) rgb = min(rgb, vec3(uColorClip));
    // uFade fades a transparent layer out (UnityFxEffect#setFade); an opaque
    // mesh ignores it and is sunk instead
    gl_FragColor = vec4(rgb * uGlobalGlow * uFade, alpha * uFade);
  }
`;

/**
 * A MeshRenderer's mesh, drawn once where its node is (no particle): the
 * varyings PARTICLE_VERTEX gives the fragment, with the mesh's own UVs,
 * white vertex colour and no custom data.
 */
const STATIC_VERTEX = /* glsl */ `
  varying vec4 vT0;
  varying vec3 vT1;
  varying vec4 vColor;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vT0 = vec4(uv, 0.0, 0.0);
    vT1 = vec3(0.0);
    vColor = vec4(1.0);
    vWorldPos = world.xyz;
    // node scales are uniform (or mirror an axis), so the model matrix
    // carries normals as well as its inverse transpose would
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * The stand-in for the studio's lights, shared by every PBR material (linear
 * colours): `key` (the directional light, from `keyDir`), `ambient` (the
 * diffuse light from the sky) and `reflect` (the sky seen in a reflection).
 * Unity takes the last two from the skybox, separately; here they are fitted
 * to the previews' pixels. Uniforms, so a capture can sweep them in one load.
 */
// Fitted first to 雷暴·地面电裂's rough rocks (key 3, ambient and reflection
// 2), then to 宝箱开启's chest, whose smoother iron bands (roughness 0.35,
// metallic 0.7) are dark slate in its video and came out silver under a
// reflection of 2: a rough metal is lit mostly by the key's broad highlight,
// a smooth one by the reflection, so the key stays and the sky goes down.
export const PBR_LIGHTS = {
  key: { value: new Vector3(3, 3, 3) },
  // towards the light, high and to one side. Unity's default Directional
  // Light (rotation 50, −30, 0: 0.32, 0.77, −0.56) put a brown sheen on
  // Shock Rift's crack decal, which its video keeps dark.
  keyDir: { value: new Vector3(0.35, 1.0, 0.25) },
  ambient: { value: new Vector3(0.6, 0.6, 0.6) },
  reflect: { value: new Vector3(0.3, 0.3, 0.3) }
};

/**
 * One effect's own lights: `overrides` gives some of key, keyDir, ambient,
 * reflect as [r, g, b] / [x, y, z]; the rest stay the shared PBR_LIGHTS
 * uniforms. For a pack whose preview was evidently lit another way.
 */
export function pbrLightsWith(overrides = {}) {
  const lights = {};
  for (const name of Object.keys(PBR_LIGHTS)) {
    lights[name] = overrides[name] ? { value: new Vector3().fromArray(overrides[name]) } : PBR_LIGHTS[name];
  }
  return lights;
}

const gammaToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linear = (c, fallback) => (c ? new Vector3(gammaToLinear(c.r), gammaToLinear(c.g), gammaToLinear(c.b)) : fallback);
const vec2 = (c) => (c ? new Vector2(c.r, c.g) : new Vector2());
const vec4 = (c, fallback) => (c ? new Vector4(c.r, c.g, c.b, c.a) : fallback);

/** One factory per graph, with createUberFxMaterial's arguments. */
function pbrMaterial(fx) {
  return (json, textures, options, white) => {
    const floats = json.floats || {};
    const colors = json.colors || {};
    const keywords = new Set(json.keywords || []);
    const slot = (name) => {
      const s = json.textures?.[name];
      return {
        texture: (s?.texture && textures.get(s.texture)) || white,
        st: s ? new Vector4(s.scale.x, s.scale.y, s.offset.x, s.offset.y) : new Vector4(1, 1, 0, 0)
      };
    };
    const base = slot('_BaseColorMap');
    const emission = slot('_Emission');
    const orm = slot('_OcclusionRoughtMetal');
    const normalMap = !fx && json.textures?._Normal?.texture ? slot('_Normal') : null;
    const pivot = options.pivot || { x: 0, y: 0, z: 0 };
    const lights = options.lights || PBR_LIGHTS; // an effect's own (pbrLightsWith) or the shared ones
    const uniforms = {
      uPivot: { value: new Vector3(pivot.x, pivot.y, pivot.z) },
      uLengthScale: { value: options.lengthScale ?? 2 },
      uVelocityScale: { value: options.velocityScale ?? 0 },
      uIntensity: { value: 1 },
      uSoftScale: { value: 1 },
      uColorClip: { value: 1 },
      uFade: { value: 1 },
      uPbrKey: lights.key,
      uPbrKeyDir: lights.keyDir,
      uPbrAmbient: lights.ambient,
      uPbrReflect: lights.reflect,
      _BaseColorMap: { value: base.texture },
      _BaseColorMap_ST: { value: base.st },
      _Emission: { value: emission.texture },
      _Emission_ST: { value: emission.st },
      _OcclusionRoughtMetal: { value: orm.texture },
      _OcclusionRoughtMetal_ST: { value: orm.st },
      _BaseColorTint: { value: linear(colors._BaseColorTint, new Vector3(1, 1, 1)) },
      _EmissiveTint: { value: linear(colors._EmissiveTint, new Vector3()) },
      _Intensity: { value: floats._Intensity ?? 0 },
      _Self_Ilumination_Intensity: { value: floats._Self_Ilumination_Intensity ?? 0 },
      _MetallicScale: { value: floats._MetallicScale ?? 0 },
      _SmoothnessScale: { value: floats._SmoothnessScale ?? 0 },
      _OcclusionScale: { value: floats._OcclusionScale ?? 1 }
    };
    if (normalMap) {
      Object.assign(uniforms, {
        _Normal: { value: normalMap.texture },
        _Normal_ST: { value: normalMap.st },
        _NormalScale: { value: floats._NormalScale ?? 1 }
      });
    }
    if (fx) {
      const detail = slot('_Detail_Map');
      const dissolve = slot('_Dissolve_Map');
      Object.assign(uniforms, {
        _Detail_Map: { value: detail.texture },
        _Detail_Map_ST: { value: detail.st },
        _Detail_Map_Panning: { value: vec2(colors._Detail_Map_Panning) },
        _Detail_Distortion_Channel: { value: vec4(colors._Detail_Distortion_Channel, new Vector4()) },
        _Distortion_Base_Intensity: { value: floats._Distortion_Base_Intensity ?? 0 },
        _Distortion_Dissolve_Intensity: { value: floats._Distortion_Dissolve_Intensity ?? 0 },
        _Base_Map_Panning: { value: vec2(colors._Base_Map_Panning) },
        _Emission_Panning: { value: vec2(colors._Emission_Panning) },
        _PBR_Mask_Panning: { value: vec2(colors._PBR_Mask_Panning) },
        _Dissolve_Map: { value: dissolve.texture },
        _Dissolve_Map_ST: { value: dissolve.st },
        _Detail_Dissolve_Channel: { value: vec4(colors._Detail_Dissolve_Channel, new Vector4(1, 0, 0, 0)) },
        _Dissolve_Fade_Range: { value: vec2(colors._Dissolve_Fade_Range ?? { r: -0.25, g: 1 }) },
        // the clip is compiled in only with _BUILTIN_ALPHATEST_ON
        _AlphaClipping: { value: keywords.has('_BUILTIN_ALPHATEST_ON') ? floats._AlphaClipping ?? 0.5 : -1 }
      });
    }
    // Blend, depth write and cull come from the material's _BUILTIN_ floats,
    // which the graphs' Forward pass reads (pass_state.py): the rocks are
    // opaque and write depth, the decal is alpha blended and doesn't.
    const transparent = (floats._BUILTIN_Surface ?? 0) === 1;
    const src = BLEND[floats._BUILTIN_SrcBlend ?? 5] ?? SrcAlphaFactor;
    const dst = BLEND[floats._BUILTIN_DstBlend ?? 10] ?? OneMinusSrcAlphaFactor;
    const material = new ShaderMaterial({
      name: `${fx ? 'PBR_FX' : 'PBR_Simple'}:${json.name}`,
      defines: {
        RENDER_MODE: options.renderMode,
        ALIGN: options.alignment,
        ...(fx ? { PBR_FX: '' } : {}),
        ...(normalMap ? { PBR_NORMALMAP: '' } : {})
      },
      vertexShader: options.staticMesh ? STATIC_VERTEX : PARTICLE_VERTEX,
      fragmentShader: FRAGMENT,
      transparent,
      depthWrite: !transparent && (floats._BUILTIN_ZWrite ?? 1) !== 0,
      // both materials cull nothing (_BUILTIN_CullMode 0); see UberFxMaterial
      // for why a mirrored scene draws both sides anyway
      side: DoubleSide,
      ...(transparent
        ? { blending: CustomBlending, blendEquation: AddEquation, blendSrc: src, blendDst: dst, blendSrcAlpha: OneFactor, blendDstAlpha: dst }
        : {}),
      toneMapped: false,
      uniforms: sharedUniforms(uniforms)
    });
    material.userData.renderQueue = json.renderQueue > 0 ? json.renderQueue : transparent ? 3000 : 2000;
    material.userData.additive = transparent && dst === OneFactor;
    material.userData.cull = floats._BUILTIN_CullMode ?? 0;
    return material;
  };
}

export const createPbrSimpleMaterial = pbrMaterial(false);
export const createPbrFxMaterial = pbrMaterial(true);
// both can draw a MeshRenderer's mesh (options.staticMesh)
createPbrSimpleMaterial.staticMesh = true;
createPbrFxMaterial.staticMesh = true;
