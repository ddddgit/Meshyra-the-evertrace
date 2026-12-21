import {
  AddEquation,
  CustomBlending,
  DoubleSide,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector3,
  Vector4
} from 'three';
import { sharedUniforms } from '../core/FrameUniforms.js';
import { PARTICLE_VERTEX } from './UberFxMaterial.js';

/**
 * Unity's built-in particle shaders, the ones older and stylised packs use:
 *
 *   Mobile/Particles/Additive                          tex × colour, Blend SrcAlpha One
 *   Mobile/Particles/Alpha Blended                     tex × colour, Blend SrcAlpha OneMinusSrcAlpha
 *   Legacy Shaders/Particles/Alpha Blended Premultiply tex × colour × colour.a, Blend One OneMinusSrcAlpha
 *
 * Read from their compiled programs; the blend modes are fixed in the shaders'
 * pass state, not in the material. All three cull nothing and write no depth.
 * The Premultiply shader's soft-particle variant is not ported.
 */

const KINDS = {
  additive: { src: SrcAlphaFactor, dst: OneFactor, premultiply: false },
  alpha: { src: SrcAlphaFactor, dst: OneMinusSrcAlphaFactor, premultiply: false },
  premultiply: { src: OneFactor, dst: OneMinusSrcAlphaFactor, premultiply: true }
};

const FRAGMENT = /* glsl */ `
  uniform sampler2D _MainTex;
  uniform vec4 _MainTex_ST;
  uniform float uIntensity;
  uniform float uColorClip;
  uniform float uGlobalGlow;

  varying vec4 vT0;
  varying vec4 vColor;

  void main() {
    vec4 c = texture2D(_MainTex, vT0.xy * _MainTex_ST.xy + _MainTex_ST.zw) * vColor;
    #ifdef PREMULTIPLY
      c *= vColor.a;
    #endif
    if (c.a <= 0.0005 && dot(c.rgb, vec3(1.0)) <= 0.0005) discard;
    vec3 rgb = c.rgb * uIntensity;
    if (uColorClip > 0.0) rgb = min(rgb, vec3(uColorClip));
    gl_FragColor = vec4(rgb * uGlobalGlow, c.a);
  }
`;

/**
 * A factory for one of the shaders above, with createUberFxMaterial's
 * arguments, for UnityFxEffect's shader table.
 * @param {'additive'|'alpha'|'premultiply'} kind
 */
export function legacyParticleMaterial(kind) {
  const blend = KINDS[kind];
  return function createLegacyParticleMaterial(json, textures, options, white) {
    const s = json.textures?._MainTex;
    const texture = (s?.texture && textures.get(s.texture)) || white;
    const st = s ? new Vector4(s.scale.x, s.scale.y, s.offset.x, s.offset.y) : new Vector4(1, 1, 0, 0);
    const pivot = options.pivot || { x: 0, y: 0, z: 0 };
    const defines = { RENDER_MODE: options.renderMode, ALIGN: options.alignment };
    if (blend.premultiply) defines.PREMULTIPLY = '';

    const material = new ShaderMaterial({
      name: `${kind}:${json.name}`,
      defines,
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: blend.src,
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
        _MainTex: { value: texture },
        _MainTex_ST: { value: st }
      })
    });
    material.userData.renderQueue = json.renderQueue > 0 ? json.renderQueue : 3000;
    material.userData.additive = blend.dst === OneFactor;
    return material;
  };
}
