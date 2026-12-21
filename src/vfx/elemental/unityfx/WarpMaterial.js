import { DoubleSide, FrontSide, NormalBlending, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three';
import { sharedUniforms } from '../core/FrameUniforms.js';
import { PARTICLE_VERTEX } from './UberFxMaterial.js';

/**
 * "Piloto Studio/Piloto Warp", ported onto the sandbox's distortion buffer.
 *
 * In Unity the shader re-samples the opaque scene at an offset screen position
 * and alpha-blends that over the frame: a refraction ripple. The sandbox does
 * refraction in one post pass instead (DistortionShader), fed by meshes on
 * LAYER.DISTORTION that write
 *
 *   RG  the offset's direction around 0.5,  B  its strength,  A  coverage,
 *
 * and scales the result by `settings.post.distortion`. So this material
 * computes the offset exactly as the original does and writes it in that
 * encoding. The effect puts these layers on the distortion layer instead of
 * the VFX layer (UnityFxEffect, option `distortionLayer`).
 *
 * The original, from its compiled program:
 *   - UV, optionally in polar form: (2·|uv − ½|, atan2(x, y) / 2π)
 *   - offset = distortion texture (unpacked like a normal map, (x·w, y)·2 − 1,
 *     when _Unpack_Normals is set) × _Distortion_Strength × vertex alpha,
 *     in screen-UV units
 *   - mask = alpha texture · _Alpha_Channel_Picker, clamped
 *   - both textures pan with time
 * Unity blends the shifted picture in by the mask; the post pass here scales
 * the offset by it instead, which looks the same for a ripple.
 */

/**
 * The value of `settings.post.distortion` at which an offset matches Unity's:
 * strengths are written relative to it, so the editor's master gain still
 * scales these layers along with every other distortion.
 */
const REFERENCE_SCALE = 0.045;

const FRAGMENT = /* glsl */ `
  uniform sampler2D _Distortion_Texture;
  uniform vec4 _Distortion_Texture_ST;
  uniform vec2 _Distortion_Panning;
  uniform float _Distortion_Strength;
  uniform sampler2D _Alpha_Texture;
  uniform vec4 _Alpha_Texture_ST;
  uniform vec2 _Alpha_Panning;
  uniform vec4 _Alpha_Channel_Picker;
  uniform float _Polar_Coordinates;
  uniform float _Unpack_Normals;
  uniform float uTime;
  uniform float uReferenceScale;

  varying vec4 vT0;
  varying vec4 vColor;

  void main() {
    vec2 uv = vT0.xy;
    vec2 c = uv - 0.5;
    vec2 polar = vec2(length(c) * 2.0, atan(c.x, c.y) * 0.159154943);
    vec2 base = _Polar_Coordinates != 0.0 ? polar : uv;

    vec2 alphaUv = (base + _Alpha_Panning * uTime) * _Alpha_Texture_ST.xy + _Alpha_Texture_ST.zw;
    float mask = clamp(dot(texture2D(_Alpha_Texture, alphaUv), _Alpha_Channel_Picker), 0.0, 1.0);

    vec2 distortUv = (base + _Distortion_Panning * uTime) * _Distortion_Texture_ST.xy + _Distortion_Texture_ST.zw;
    vec4 d = texture2D(_Distortion_Texture, distortUv);
    vec2 offset = _Unpack_Normals != 0.0 ? vec2(d.x * d.w, d.y) * 2.0 - 1.0 : d.xy;
    offset *= clamp(vColor.a, 0.0, 1.0) * _Distortion_Strength;

    float size = max(max(abs(offset.x), abs(offset.y)), 1e-5);
    gl_FragColor = vec4(offset / size * 0.5 + 0.5, size / uReferenceScale, mask);
  }
`;

const panning = (c) => (c ? new Vector2(c.r, c.g) : new Vector2(0, 0));

/**
 * A distortion material for one Piloto Warp renderer. Same arguments as
 * createUberFxMaterial, so UnityFxEffect can pick either by shader name.
 */
export function createWarpMaterial(json, textures, options, white) {
  const floats = json.floats || {};
  const colors = json.colors || {};
  const slot = (name) => {
    const s = json.textures?.[name];
    const texture = (s?.texture && textures.get(s.texture)) || white;
    const st = s ? new Vector4(s.scale.x, s.scale.y, s.offset.x, s.offset.y) : new Vector4(1, 1, 0, 0);
    return { texture, st };
  };
  const distortion = slot('_Distortion_Texture');
  const alpha = slot('_Alpha_Texture');
  const picker = colors._Alpha_Channel_Picker;
  const pivot = options.pivot || { x: 0, y: 0, z: 0 };

  const material = new ShaderMaterial({
    name: `Warp:${json.name}`,
    defines: { RENDER_MODE: options.renderMode, ALIGN: options.alignment },
    vertexShader: PARTICLE_VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    // The distortion pass draws nothing but distortion meshes, so there is no
    // depth to test against; overlapping ripples blend by coverage.
    depthTest: false,
    // only meshes keep a front side: see UberFxMaterial on quad winding
    side: options.renderMode !== 4 ? DoubleSide : FrontSide,
    blending: NormalBlending,
    toneMapped: false,
    uniforms: sharedUniforms({
      uPivot: { value: new Vector3(pivot.x, pivot.y, pivot.z) },
      uLengthScale: { value: options.lengthScale ?? 2 },
      uVelocityScale: { value: options.velocityScale ?? 0 },
      uReferenceScale: { value: REFERENCE_SCALE },
      // Not used here; present so the effect's setters can treat every layer alike.
      uIntensity: { value: 1 },
      uSoftScale: { value: 1 },
      uColorClip: { value: 1 },

      _Distortion_Texture: { value: distortion.texture },
      _Distortion_Texture_ST: { value: distortion.st },
      _Distortion_Panning: { value: panning(colors._Distortion_Panning) },
      _Distortion_Strength: { value: floats._Distortion_Strength ?? 0.1 },
      _Alpha_Texture: { value: alpha.texture },
      _Alpha_Texture_ST: { value: alpha.st },
      _Alpha_Panning: { value: panning(colors._Alpha_Panning) },
      _Alpha_Channel_Picker: { value: picker ? new Vector4(picker.r, picker.g, picker.b, picker.a) : new Vector4(1, 0, 0, 0) },
      _Polar_Coordinates: { value: floats._Polar_Coordinates ?? 0 },
      _Unpack_Normals: { value: floats._Unpack_Normals ?? 0 }
    })
  });
  material.userData.renderQueue = json.renderQueue > 0 ? json.renderQueue : 3000;
  material.userData.additive = false;
  material.userData.distortion = true;
  return material;
}
