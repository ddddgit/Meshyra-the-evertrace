import {
  AddEquation,
  BackSide,
  CustomBlending,
  DoubleSide,
  DstAlphaFactor,
  DstColorFactor,
  FrontSide,
  OneFactor,
  OneMinusDstAlphaFactor,
  OneMinusDstColorFactor,
  OneMinusSrcAlphaFactor,
  OneMinusSrcColorFactor,
  ShaderMaterial,
  SrcAlphaFactor,
  SrcAlphaSaturateFactor,
  SrcColorFactor,
  Vector2,
  Vector3,
  Vector4,
  ZeroFactor
} from 'three';
import { commonGLSL } from '../shaders/lib/common.glsl.js';
import { sharedUniforms } from '../core/FrameUniforms.js';
import { gammaToLinear } from './curves.js';

/**
 * "Piloto Studio/UberFXSG", ported.
 *
 * The fragment stage is a line-by-line port of the GLES3 programs compiled
 * into the pack's shader (exported from the effect's own bundle), so the
 * maths, channel masks, ramps, erosion and soft fade match the original. What
 * changes is only the plumbing around it:
 *
 *   - Unity builds particle quads on the CPU; here the vertex stage builds
 *     them from per-particle instance attributes (see ShurikenEmitter).
 *   - Unity's custom vertex streams are packed into TEXCOORD0.zw and
 *     TEXCOORD1.xyz; the emitter packs the same values into `iCustom` and
 *     `iCustomZ`, in the same order, so the shader reads them where the
 *     original does.
 *   - Soft particles read the sandbox's depth prepass.
 */

/** ParticleSystemRenderer.m_RenderMode */
export const RenderMode = {
  BILLBOARD: 0,
  STRETCHED: 1,
  HORIZONTAL: 2,
  VERTICAL: 3,
  MESH: 4,
  NONE: 5,
  /** Not Unity's: a Trails-module ribbon (ShurikenTrails), drawn with the trail material. */
  TRAIL: 6
};

/** ParticleSystemRenderer.m_RenderAlignment */
export const RenderAlignment = {
  VIEW: 0,
  WORLD: 1,
  LOCAL: 2,
  FACING: 3,
  VELOCITY: 4
};

/** UnityEngine.Rendering.BlendMode → three blend factor. */
export const BLEND = [
  ZeroFactor,
  OneFactor,
  DstColorFactor,
  SrcColorFactor,
  OneMinusDstColorFactor,
  SrcAlphaFactor,
  OneMinusSrcColorFactor,
  DstAlphaFactor,
  OneMinusDstAlphaFactor,
  SrcAlphaSaturateFactor,
  OneMinusSrcAlphaFactor
];

/** Shader properties of type Color: converted to linear like Unity does. */
const COLOR_PROPERTIES = ['_WhiteColor', '_MidColor', '_LastColor', '_FresnelColor'];

/**
 * The particle vertex stage, shared with the other ported shaders
 * (WarpMaterial): billboards, stretched quads, horizontal quads and meshes,
 * driven by ShurikenEmitter's instance attributes.
 */
export const PARTICLE_VERTEX = /* glsl */ `
  attribute vec3 iPosition;  // system-local, Unity's numbers
  attribute vec3 iSize;
  attribute vec3 iRotation;  // radians
  attribute vec4 iColor;     // linear rgb, alpha
  attribute vec4 iCustom;    // TEXCOORD0.zw, TEXCOORD1.xy of the original
  attribute float iCustomZ;  // TEXCOORD1.z
  attribute vec2 iCustomW;   // TEXCOORD1.w, TEXCOORD2.x (ShootHitMaterial)
  attribute vec4 iFrame;     // flipbook tile: offset.xy, scale.xy
  attribute vec3 iVelocity;  // system-local

  uniform vec3 uPivot;
  uniform float uLengthScale;
  uniform float uVelocityScale;
  uniform float uTime;
  uniform float uMaxSize; // the renderer's Max Particle Size; 0 = none

  #ifdef USE_VERTEX_OFFSET
    uniform sampler2D _DetailNoise;
    uniform vec4 _DetailNoise_ST;
    uniform vec2 _DetailNoisePanning;
    uniform vec4 _DetailVertexOffsetChannel;
  #endif

  varying vec4 vT0;       // INTERP0: uv.xy, custom.xy
  varying vec3 vT1;       // INTERP1: custom.zw, custom2.x
  varying vec2 vT2;       // TEXCOORD1.w, TEXCOORD2.x
  varying vec4 vColor;    // INTERP2
  varying vec3 vWorldPos; // INTERP3
  varying vec3 vNormal;   // INTERP4
  varying float vViewZ;

  #if RENDER_MODE == 6
    attribute vec4 trailColor; // linear rgb, alpha
    attribute float trailWidth; // world units
  #endif

  vec2 rotate2d(vec2 p, float a) {
    float c = cos(a), s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  }

  // Unity applies Z, then X, then Y.
  mat3 eulerZXY(vec3 e) {
    float cx = cos(e.x), sx = sin(e.x);
    float cy = cos(e.y), sy = sin(e.y);
    float cz = cos(e.z), sz = sin(e.z);
    mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
    mat3 ry = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
    mat3 rz = mat3(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);
    return ry * rx * rz;
  }

  void main() {
    #if RENDER_MODE == 6
      // A trail (ShurikenTrails): the strip's points come built, each with
      // the direction along the trail (normal) and its width; the two sides
      // (uv.y 0 and 1) are turned to the camera here. Trails carry no custom
      // vertex streams.
      vec3 point = (modelMatrix * vec4(position, 1.0)).xyz;
      vec3 view = normalize(cameraPosition - point);
      vec3 along = mat3(modelMatrix) * normal;
      vec3 across = cross(along, view);
      float acrossLength = length(across);
      across = acrossLength > 1e-5 ? across / acrossLength : vec3(0.0, 1.0, 0.0);
      vec3 trailPos = point + across * ((uv.y - 0.5) * trailWidth);
      vT0 = vec4(uv, 0.0, 0.0);
      vT1 = vec3(0.0);
      vT2 = vec2(0.0);
      vColor = trailColor;
      vWorldPos = trailPos;
      vNormal = view;
      vec4 trailView = viewMatrix * vec4(trailPos, 1.0);
      vViewZ = trailView.z;
      gl_Position = projectionMatrix * trailView;
      return;
    #endif
    vec3 center = (modelMatrix * vec4(iPosition, 1.0)).xyz;
    float worldScale = length(modelMatrix[0].xyz);
    vec3 toCamera = normalize(cameraPosition - center);
    vec3 worldPos;
    vec3 worldNormal;

    // Unity's Max Particle Size: a billboard is drawn no larger than that
    // fraction of the viewport's width at its depth (each axis of a 3D
    // size on its own). 宝箱开启's beams are 4-6 m vertical billboards
    // capped at 0.5: about 3 m at the preview's distance, as the video
    // shows them. Stretched quads and meshes are left as they were.
    vec3 size = iSize;
    #if RENDER_MODE == 0 || RENDER_MODE == 2 || RENDER_MODE == 3
      if (uMaxSize > 0.0) {
        float depth = projectionMatrix[3][3] > 0.5 ? 1.0 : max(-(viewMatrix * vec4(center, 1.0)).z, 0.0);
        float cap = uMaxSize * 2.0 * depth / projectionMatrix[0][0] / max(worldScale, 1e-6);
        size.xy = sign(iSize.xy) * min(abs(iSize.xy), vec2(cap));
      }
    #endif

    #if RENDER_MODE == 4
      mat3 spin = eulerZXY(iRotation);
      vec3 local = spin * ((position + uPivot) * iSize);
      vec3 n = spin * (normal / max(abs(iSize), vec3(1e-4)));
      #if ALIGN == 4
        // Velocity alignment: the mesh's +Z (after the particle's own
        // rotation) points along the world velocity, like a LookRotation
        // with world up. Icicle Rain turns its upright cylinder -90 deg
        // about X so that it lies along its fall.
        vec3 velocity = mat3(modelMatrix) * iVelocity;
        mat3 face = mat3(modelMatrix) / worldScale;
        if (dot(velocity, velocity) > 1e-12) {
          vec3 fz = normalize(velocity);
          vec3 refUp = abs(fz.y) > 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
          vec3 fx = normalize(cross(refUp, fz));
          face = mat3(fx, cross(fz, fx), fz);
        }
        worldPos = center + face * local * worldScale;
        worldNormal = normalize(face * n);
      #else
        worldPos = center + mat3(modelMatrix) * local;
        worldNormal = normalize(mat3(modelMatrix) * n);
      #endif
    #elif RENDER_MODE == 1
      // Stretched: the texture's u runs along the velocity, head at u = 1.
      // Unity stretches the quad back from the particle (only the two tail
      // vertices move), so the head sits on the particle, not the middle.
      vec3 velocity = mat3(modelMatrix) * iVelocity;
      float speed = length(velocity);
      // A particle that never moved lies along its emitter's +Z, so it turns
      // with the effect (a beam's glows follow the aim); world +Z did not.
      vec3 restDir = mat3(modelMatrix) * vec3(0.0, 0.0, 1.0);
      restDir = dot(restDir, restDir) > 1e-12 ? normalize(restDir) : vec3(0.0, 0.0, 1.0);
      vec3 dir = speed > 1e-6 ? velocity / speed : restDir;
      vec3 side = cross(dir, toCamera);
      float sideLength = length(side);
      side = sideLength > 1e-5 ? side / sideLength : vec3(1.0, 0.0, 0.0);
      float len = iSize.y * worldScale * uLengthScale + speed * uVelocityScale;
      float width = iSize.x * worldScale;
      // The pivot is a multiplier of the particle's size (Unity's manual),
      // not of the stretched length: Ice Beam's and Torrent Beam's 30 m haze
      // (sizeY 10, length scale 3, pivot 0.5) sat centred on the hand, half
      // of it behind the caster, where the video has nothing; and the runes'
      // rays (sizeY 2, length scale 4, pivot 1) stood 6-10 m tall instead of
      // straddling the ring. With length scale 1 and no speed term it is the
      // same either way.
      worldPos = center
        + dir * ((position.x - 0.5) * len + uPivot.y * iSize.y * worldScale)
        + side * ((position.y + uPivot.x) * width)
        + toCamera * (uPivot.z * width);
      worldNormal = toCamera;
    #elif RENDER_MODE == 2
      // Horizontal: flat on the ground plane, spun about up.
      vec2 c = rotate2d((position.xy + uPivot.xy) * size.xy, -iRotation.z) * worldScale;
      worldPos = center + vec3(c.x, 0.0, c.y);
      worldNormal = vec3(0.0, 1.0, 0.0);
    #elif RENDER_MODE == 0 && (ALIGN == 1 || ALIGN == 2)
      // World- and Local-aligned billboards turn by the particle's whole 3D
      // rotation, not only its spin: Flame Cone's scorch decals lie flat by a
      // 90 deg turn about X. Billboard angles run the other way from a mesh's
      // (the 2D spin below is -z too), so all three are negated; with 3D
      // rotation off this is exactly the old spin.
      mat3 spin = eulerZXY(-iRotation);
      vec3 corner = spin * vec3((position.xy + uPivot.xy) * size.xy, 0.0);
      vec3 face = spin * vec3(0.0, 0.0, 1.0);
      #if ALIGN == 2
        worldPos = center + mat3(modelMatrix) * corner;
        worldNormal = normalize(mat3(modelMatrix) * face);
      #else
        worldPos = center + corner * worldScale;
        worldNormal = face;
      #endif
      worldPos += toCamera * (uPivot.z * size.x * worldScale);
    #else
      vec3 right;
      vec3 up;
      #if RENDER_MODE == 3
        vec3 level = normalize(vec3(toCamera.x, 0.0, toCamera.z) + vec3(1e-5, 0.0, 0.0));
        up = vec3(0.0, 1.0, 0.0);
        right = normalize(cross(up, level)); // ("flat" is a reserved word in GLSL ES 3)
      #elif ALIGN == 3
        right = normalize(cross(vec3(0.0, 1.0, 0.0), toCamera) + vec3(1e-5, 0.0, 0.0));
        up = cross(toCamera, right);
      #else
        right = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x);
        up = vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y);
      #endif
      vec2 c = rotate2d((position.xy + uPivot.xy) * size.xy, -iRotation.z) * worldScale;
      worldPos = center + right * c.x + up * c.y + toCamera * (uPivot.z * size.x * worldScale);
      worldNormal = toCamera;
    #endif

    vec2 tileUV = iFrame.xy + uv * iFrame.zw;

    #ifdef USE_VERTEX_OFFSET
      vec4 offsetNoise = textureLod(_DetailNoise, (tileUV + _DetailNoisePanning * uTime) * _DetailNoise_ST.xy + _DetailNoise_ST.zw, 0.0);
      float offset = min(dot(clamp(offsetNoise * _DetailVertexOffsetChannel, 0.0, 1.0), vec4(1.0)), 1.0) * iCustomZ;
      worldPos += worldNormal * offset * worldScale;
    #endif

    vT0 = vec4(tileUV, iCustom.xy);
    vT1 = vec3(iCustom.zw, iCustomZ);
    vT2 = iCustomW;
    vColor = iColor;
    vWorldPos = worldPos;
    vNormal = worldNormal;

    vec4 mv = viewMatrix * vec4(worldPos, 1.0);
    vViewZ = mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec2 uResolution;
  uniform sampler2D uSceneDepth;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uGlobalGlow;
  uniform float uIntensity;
  uniform float uFade; // 1, falling to 0 as a held effect fades out (UnityFxEffect#setFade)
  uniform float uAlphaClip;
  uniform float uSoftScale;
  uniform float uColorClip;

  uniform sampler2D _MainTex;
  uniform vec4 _MainTex_ST;
  uniform vec4 _MainTextureChannel;
  uniform vec4 _MainAlphaChannel;
  uniform vec2 _MainTexturePanning;
  uniform float _Desaturate;

  uniform sampler2D _DetailNoise;
  uniform vec4 _DetailNoise_ST;
  uniform vec2 _DetailNoisePanning;
  uniform vec4 _DetailDistortionChannel;
  uniform float _DistortionIntensity;
  uniform vec4 _DetailMultiplyChannel;
  uniform float _MultiplyNoiseDesaturation;
  uniform vec4 _DetailAdditiveChannel;
  uniform vec4 _DetailDisolveChannel;
  uniform vec2 _Disolve_Fade_Range;

  uniform sampler2D _AlphaOverride;
  uniform vec4 _AlphaOverride_ST;
  uniform vec4 _AlphaOverrideChannel;
  uniform vec2 _AlphaOverridePanning;

  uniform float _SoftFadeFactor;

  uniform vec3 _WhiteColor;
  uniform vec3 _MidColor;
  uniform vec3 _LastColor;
  uniform float _MiddlePointPos;
  uniform float _MiddlePointPos1;

  uniform vec3 _FresnelColor;
  uniform float _FresnelPower;
  uniform float _FresnelScale;
  uniform float _Invert_Fresnel;
  uniform float _Tint_Fresnel;

  varying vec4 vT0;
  varying vec3 vT1;
  varying vec4 vColor;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vViewZ;

  ${commonGLSL}

  const vec3 LUMA = vec3(0.212672904, 0.715152204, 0.0721750036);

  // clamp each masked channel, add them, cap at 1 (distortion, dissolve)
  float maskedSum(vec4 v, vec4 mask) {
    return min(dot(clamp(v * mask, 0.0, 1.0), vec4(1.0)), 1.0);
  }

  void main() {
    vec2 uv = vT0.xy;

    vec4 noise = texture2D(_DetailNoise, (uv + _DetailNoisePanning * uTime) * _DetailNoise_ST.xy + _DetailNoise_ST.zw);
    float distortion = maskedSum(noise, _DetailDistortionChannel);

    vec2 mainUV = distortion * _DistortionIntensity + uv + _MainTexturePanning * uTime;
    #ifdef USE_UV_OFFSET
      mainUV += vT1.xy;
    #endif
    vec4 mainTex = texture2D(_MainTex, mainUV * _MainTex_ST.xy + _MainTex_ST.zw);

    vec3 masked = mainTex.rgb * _MainTextureChannel.rgb;
    float luma = dot(masked, LUMA);
    vec3 col = mix(vec3(luma), masked, 1.0 - _Desaturate);

    #ifdef USE_RAMP
      float span = 1.0 - _MiddlePointPos;
      vec3 highs = clamp(col - _MiddlePointPos, 0.0, 1.0) / span;
      vec3 lows = col * (highs - _MiddlePointPos1) / span;
      vec3 lowColor = lows * (_MidColor - _LastColor) + _LastColor;
      vec3 highColor = highs * (_WhiteColor - _MidColor) + _MidColor;
      col = col * (highColor - lowColor) + lowColor;
    #else
      bool multiply = dot(_DetailMultiplyChannel, vec4(1.0)) > 0.0;
      vec3 multiplyNoise = noise.rgb * _DetailMultiplyChannel.rgb;
      vec3 multiplier = multiply
        ? mix(vec3(dot(multiplyNoise, LUMA)), multiplyNoise, 1.0 - _MultiplyNoiseDesaturation)
        : vec3(1.0);
      col = multiplier * col + dot(noise.rgb * _DetailAdditiveChannel.rgb, LUMA);
    #endif

    // custom1.x is an emission multiplier, offset by one
    col *= vColor.rgb * (vT0.z + 1.0);

    #ifdef USE_FRESNEL
      vec3 unlit = col;
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float fresnel = pow(1.0 - clamp(dot(normalize(vNormal), viewDir), 0.0, 1.0), _FresnelPower);
      if (_Invert_Fresnel != 0.0) fresnel = 1.0 - fresnel;
      fresnel = clamp(fresnel, 0.0, 1.0) * _FresnelScale;
      vec3 fresnelColor = (_Tint_Fresnel != 0.0 ? vColor.rgb : vec3(1.0)) * _FresnelColor;
      col = fresnel * (fresnelColor - col) + col;
    #endif

    // custom1.y erodes it: 1 is whole, 2 is gone
    float erosion = 1.0;
    #ifndef DISABLE_EROSION
      float threshold = (vT0.w - 1.0) * (_Disolve_Fade_Range.y - _Disolve_Fade_Range.x) + _Disolve_Fade_Range.x;
      float e = clamp((maskedSum(noise, _DetailDisolveChannel) - threshold) / (-_Disolve_Fade_Range.x), 0.0, 1.0);
      erosion = min(e * e * (3.0 - 2.0 * e), 1.0);
    #endif

    float soft = 1.0;
    #ifdef USE_SOFT_ALPHA
      vec2 screenUV = gl_FragCoord.xy / uResolution;
      soft = softFade(uSceneDepth, screenUV, vViewZ, uCameraNear, uCameraFar, max(_SoftFadeFactor, 0.0) * uSoftScale);
    #endif

    float alphaOverride = 1.0;
    #ifdef USE_ALPHA_OVERRIDE
      vec4 overrideTex = texture2D(_AlphaOverride, (uv + _AlphaOverridePanning * uTime) * _AlphaOverride_ST.xy + _AlphaOverride_ST.zw);
      alphaOverride = clamp(dot(overrideTex, _AlphaOverrideChannel), 0.0, 1.0);
    #endif

    float mainAlpha = clamp(dot(mainTex, _MainAlphaChannel), 0.0, 1.0);
    float alpha = soft * alphaOverride * mainAlpha * erosion * vColor.a;
    if (alpha <= 0.0005) discard;
    #ifdef USE_ALPHA_CLIP
      // the material's Alpha Clipping (_BUILTIN_ALPHATEST_ON): Shader Graph
      // discards below the graph's Alpha Clip Threshold. "Dot_Clip" layers
      // rely on it, and Icicle Rain's trail (alpha 0.2, threshold 0.5) never
      // draws in Unity because of it.
      if (alpha < uAlphaClip) discard;
    #endif

    // Unity draws these into an 8-bit target, where every fragment's colour
    // stops at 1 per channel: very bright blues clip to cyan-white there.
    // Through an HDR target and a filmic tone map they would drift to violet
    // instead, so the same clip is applied here (0 turns it off).
    vec3 outColor = col * uIntensity;
    #ifdef USE_FRESNEL
      // Unity's fresnel variants output the colour times alpha on front faces
      // (and blend by alpha again: alpha squared), and on back faces the
      // colour without the fresnel. From the compiled shader, not the graph.
      // three.js draws a BackSide material by flipping which winding counts
      // as front, so gl_FrontFacing is true on the back faces it draws; it
      // defines FLIP_SIDED to say so. Read raw, every Front-culled fresnel
      // mesh (Ice Lance's crystal, Frost Orb's) took the front-face branch
      // with its normals facing away, and its fresnel went to full: solid white.
      bool frontFacing = gl_FrontFacing;
      #ifdef FLIP_SIDED
        frontFacing = !frontFacing;
      #endif
      outColor = frontFacing ? outColor * alpha : unlit * uIntensity;
    #endif
    if (uColorClip > 0.0) outColor = min(outColor, vec3(uColorClip));
    // The ramp (_USERAMP) goes below zero in the dark part of the texture
    // whenever _MidColor is far above _LastColor (the compiled shader does the
    // same). Unity's targets can't hold a negative colour, but the sandbox's
    // half-float buffer can, and an additive layer then subtracts: 雷暴·环形电弹's
    // bolts drew dark brown fringes the preview doesn't have.
    // uFade scales colour and alpha both: an additive or premultiplied layer
    // fades as it falls, an alpha-blended one a little faster (its colour by
    // the square)
    gl_FragColor = vec4(max(outColor, vec3(0.0)) * uGlobalGlow * uFade, alpha * uFade);
  }
`;

function vec4From(c, fallback) {
  return c ? new Vector4(c.r, c.g, c.b, c.a) : fallback.clone();
}

function vec2From(c, fallback) {
  return c ? new Vector2(c.r, c.g) : fallback.clone();
}

function linearColor(c, fallback) {
  if (!c) return fallback.clone();
  return new Vector3(gammaToLinear(c.r), gammaToLinear(c.g), gammaToLinear(c.b));
}

const ZERO4 = new Vector4(0, 0, 0, 0);
const ZERO2 = new Vector2(0, 0);

/**
 * A material for one renderer of the effect.
 *
 * @param {object} json      the material JSON (keywords, textures, floats, colors)
 * @param {Map} textures     loaded textures by library path
 * @param {object} options
 * @param {number} options.renderMode     RenderMode
 * @param {number} options.alignment      RenderAlignment
 * @param {object} options.pivot          renderer m_Pivot
 * @param {number} options.lengthScale
 * @param {number} options.velocityScale
 * @param {boolean} options.vertexOffset  the layer streams custom2.x (TEXCOORD1.z)
 * @param {boolean} options.soft          allow depth-soft fade (false for flat layers)
 * @param {object} white                  fallback texture for empty slots
 */
export function createUberFxMaterial(json, textures, options, white) {
  const keywords = new Set(json.keywords || []);
  const floats = json.floats || {};
  const colors = json.colors || {};
  const slot = (name) => {
    const s = json.textures?.[name];
    const texture = (s?.texture && textures.get(s.texture)) || white;
    const st = s ? new Vector4(s.scale.x, s.scale.y, s.offset.x, s.offset.y) : new Vector4(1, 1, 0, 0);
    return { texture, st };
  };

  const main = slot('_MainTex');
  const noise = slot('_DetailNoise');
  const override = slot('_AlphaOverride');

  const defines = {
    RENDER_MODE: options.renderMode,
    ALIGN: options.alignment
  };
  if (keywords.has('_USERAMP')) defines.USE_RAMP = '';
  if (keywords.has('_USEUVOFFSET')) defines.USE_UV_OFFSET = '';
  if (keywords.has('_USEALPHAOVERRIDE')) defines.USE_ALPHA_OVERRIDE = '';
  if (keywords.has('_FRESNEL')) defines.USE_FRESNEL = '';
  if (keywords.has('_DISABLEEROSION')) defines.DISABLE_EROSION = '';
  if (keywords.has('_BUILTIN_ALPHATEST_ON')) defines.USE_ALPHA_CLIP = '';
  if (keywords.has('_USESOFTALPHA') && options.soft) defines.USE_SOFT_ALPHA = '';
  if (options.vertexOffset) defines.USE_VERTEX_OFFSET = '';

  const src = BLEND[floats._BUILTIN_SrcBlend ?? 5] ?? SrcAlphaFactor;
  const dst = BLEND[floats._BUILTIN_DstBlend ?? 10] ?? OneMinusSrcAlphaFactor;
  const cull = floats._BUILTIN_CullMode ?? 0;

  const pivot = options.pivot || { x: 0, y: 0, z: 0 };

  const material = new ShaderMaterial({
    name: `UberFX:${json.name}`,
    defines,
    vertexShader: PARTICLE_VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: (floats._BUILTIN_ZTest ?? 4) !== 0,
    // Unity's numbers are used as three.js numbers (see UnityFxEffect), which
    // mirrors the picture and with it the winding: Unity's back-face culling
    // keeps three's front faces.
    // Only meshes keep their cull mode. A stretched quad is built from its
    // velocity and the view (see the vertex shader) and its winding comes out
    // facing away from the camera; culled, every Back-culled streak (flecks,
    // splashes, lightning pans) vanished from every port. A World- or
    // Local-aligned quad is mirrored like the whole scene (Unity's numbers in
    // a right-handed world), so its winding is reversed: Flame Cone's
    // Back-culled scorch decals faced the floor. Unity turns camera-facing
    // quads to the camera, so drawing both sides changes nothing for them.
    side: options.renderMode !== 4 ? DoubleSide : cull === 2 ? FrontSide : cull === 1 ? BackSide : DoubleSide,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: src,
    blendDst: dst,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: dst,
    toneMapped: false,
    uniforms: sharedUniforms({
      uIntensity: { value: 1 },
      uFade: { value: 1 },
      uAlphaClip: { value: floats._Alpha_Clip_Threshold ?? 0.5 },
      uSoftScale: { value: 1 },
      uColorClip: { value: 1 },
      uPivot: { value: new Vector3(pivot.x, pivot.y, pivot.z) },
      uLengthScale: { value: options.lengthScale ?? 2 },
      uVelocityScale: { value: options.velocityScale ?? 0 },

      _MainTex: { value: main.texture },
      _MainTex_ST: { value: main.st },
      _MainTextureChannel: { value: vec4From(colors._MainTextureChannel, new Vector4(1, 1, 1, 0)) },
      _MainAlphaChannel: { value: vec4From(colors._MainAlphaChannel, new Vector4(0, 0, 0, 1)) },
      _MainTexturePanning: { value: vec2From(colors._MainTexturePanning, ZERO2) },
      _Desaturate: { value: floats._Desaturate ?? 0 },

      _DetailNoise: { value: noise.texture },
      _DetailNoise_ST: { value: noise.st },
      _DetailNoisePanning: { value: vec2From(colors._DetailNoisePanning, ZERO2) },
      _DetailDistortionChannel: { value: vec4From(colors._DetailDistortionChannel, ZERO4) },
      _DistortionIntensity: { value: floats._DistortionIntensity ?? 0 },
      _DetailMultiplyChannel: { value: vec4From(colors._DetailMultiplyChannel, ZERO4) },
      _MultiplyNoiseDesaturation: { value: floats._MultiplyNoiseDesaturation ?? 1 },
      _DetailAdditiveChannel: { value: vec4From(colors._DetailAdditiveChannel, ZERO4) },
      _DetailDisolveChannel: { value: vec4From(colors._DetailDisolveChannel, new Vector4(1, 0, 0, 0)) },
      _Disolve_Fade_Range: { value: vec2From(colors._Disolve_Fade_Range, new Vector2(-0.25, 1)) },
      _DetailVertexOffsetChannel: { value: vec4From(colors._DetailVertexOffsetChannel, ZERO4) },

      _AlphaOverride: { value: override.texture },
      _AlphaOverride_ST: { value: override.st },
      _AlphaOverrideChannel: { value: vec4From(colors._AlphaOverrideChannel, new Vector4(0, 0, 0, 1)) },
      _AlphaOverridePanning: { value: vec2From(colors._AlphaOverridePanning, ZERO2) },

      _SoftFadeFactor: { value: floats._SoftFadeFactor ?? 1 },

      _WhiteColor: { value: linearColor(colors._WhiteColor, new Vector3(1, 1, 1)) },
      _MidColor: { value: linearColor(colors._MidColor, new Vector3(0.5, 0.5, 0.5)) },
      _LastColor: { value: linearColor(colors._LastColor, new Vector3(0, 0, 0)) },
      _MiddlePointPos: { value: floats._MiddlePointPos ?? 0.5 },
      _MiddlePointPos1: { value: floats._MiddlePointPos1 ?? 0.5 },

      _FresnelColor: { value: linearColor(colors._FresnelColor, new Vector3(1, 1, 1)) },
      _FresnelPower: { value: floats._FresnelPower ?? 1 },
      _FresnelScale: { value: floats._FresnelScale ?? 1 },
      _Invert_Fresnel: { value: floats._Invert_Fresnel ?? 0 },
      _Tint_Fresnel: { value: floats._Tint_Fresnel ?? 0 }
    })
  });

  material.userData.renderQueue = json.renderQueue > 0 ? json.renderQueue : 3000;
  material.userData.additive = dst === OneFactor;
  /** Unity's _BUILTIN_CullMode as authored: 0 off, 1 front, 2 back. */
  material.userData.cull = cull;
  return material;
}

