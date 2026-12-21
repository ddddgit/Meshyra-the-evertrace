import * as THREE from 'three';
import { CANYON } from './data';
import { mulberry32 } from './sceneUtil';

/**
 * The canyon mountain as a snowy mountain (CANYON.snow). Nothing of the model is changed: its own shader is told
 * where the snow lies, and a few things are stood on it.
 *
 *   snow      white on the tops and ridges, from a snowline that wanders up and down the mountainside; steep faces
 *             shed it, level ones hold it lower; where it meets the rock it breaks into patches and chunks.
 *   rock      below the snowline the model's tan is taken down to dark grey and brown, with cracks, moss on what
 *             faces the sky, and pale loose stones.
 *   foot      small patches of snow on level ground at the water's edge, and snow piles with chunks beside them
 *             (some crossed by a line of footprints).
 *   air       the mountain is lit colder and whiter than the land, takes a cold haze, and its top is in drifting
 *             mist: in the shader, and as soft banks of cloud standing at its peaks.
 */

const S = CANYON.snow;

/** The mountain's own material, taught the snow. `water` is the lake's surface. Returns the clock its mist drifts by. */
export function snowMaterial(mat: THREE.MeshStandardMaterial, water: number): { value: number } {
  const clock = { value: 0 };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      fogShare: { value: CANYON.fog },
      drawnFrom: { value: water - CANYON.under },
      cWater: { value: water },
      cTime: clock,
      cSnow: { value: new THREE.Vector4(S.from, S.wander, S.band, S.glow) },
      cSteep: { value: new THREE.Vector2(S.steep[0], S.steep[1]) },
      cSnowColour: { value: new THREE.Color(S.colour) },
      cRock: { value: new THREE.Vector3(S.rock.dark, S.rock.grey, S.rock.moss) },
      cFoot: { value: new THREE.Vector2(S.foot.to, S.foot.share) },
      cMist: { value: new THREE.Vector3(S.mist.from, S.mist.depth, S.mist.strength) },
      cMistColour: { value: new THREE.Color(S.mist.colour) },
      cCool: { value: new THREE.Vector3(S.cool[0], S.cool[1], S.cool[2]) },
    });
    shader.vertexShader = `varying vec3 vCanyonP;\nvarying vec3 vCanyonN;\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vCanyonP = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vCanyonN = normalize(mat3(modelMatrix) * objectNormal);`,
    );
    shader.fragmentShader = `
      uniform float fogShare, drawnFrom, cWater, cTime;
      uniform vec4 cSnow;
      uniform vec2 cSteep, cFoot;
      uniform vec3 cSnowColour, cRock, cMist, cMistColour, cCool;
      varying vec3 vCanyonP;
      varying vec3 vCanyonN;
      float cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float cNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(cHash(i), cHash(i + vec2(1, 0)), f.x), mix(cHash(i + vec2(0, 1)), cHash(i + vec2(1, 1)), f.x), f.y);
      }
      float cSnowHere = 0.0;
      ${shader.fragmentShader}`
      .replace('#include <clipping_planes_fragment>', 'if (vCanyonP.y < drawnFrom) discard;\n#include <clipping_planes_fragment>')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float h = vCanyonP.y - cWater;
          // (the height goes into the pattern too, so a cliff is not streaked top to bottom)
          vec2 q = vCanyonP.xz + vCanyonP.y * vec2(0.37, 0.21);
          float up = clamp(vCanyonN.y, 0.0, 1.0);
          float wide = cNoise(q * 0.03) * 0.55 + cNoise(q * 0.09) * 0.3 + cNoise(q * 0.27) * 0.15;
          float fine = cNoise(q * 1.1) * 0.55 + cNoise(q * 3.3) * 0.45;
          // ---- the rock: the model's tan taken down to dark grey and brown
          vec3 tan_ = diffuseColor.rgb;
          float l = dot(tan_, vec3(0.3, 0.59, 0.11));
          vec3 grey = vec3(l) * vec3(0.9, 0.93, 1.0);
          vec3 brown = l * vec3(1.15, 0.9, 0.7);
          vec3 rock = mix(brown, grey, smoothstep(0.35, 0.65, wide + (fine - 0.5) * 0.3) * cRock.y) * cRock.x;
          // cracks: thin dark lines where a slow pattern crosses its middle
          float crack = 1.0 - smoothstep(0.0, 0.035, abs(cNoise(q * 0.42 + 11.0) - 0.5)) * smoothstep(0.0, 0.05, abs(cNoise(q * 0.9 + 3.0) - 0.5) + 0.03);
          rock *= 1.0 - 0.5 * crack;
          // loose stones: pale specks
          rock = mix(rock, rock * 1.9 + 0.03, step(0.83, cNoise(q * 2.7 + 5.0)) * 0.55);
          // ---- the snowline: wandering, lower on level ground, broken into patches and chunks where it meets the rock
          float line = cSnow.x + (wide - 0.5) * 2.0 * cSnow.y - (up - 0.7) * cSnow.y * 0.9;
          float s = smoothstep(-cSnow.z, cSnow.z, h - line);
          float cover = smoothstep(0.4, 0.6, s + (fine - 0.5) * 1.1 * (1.0 - abs(s * 2.0 - 1.0)) + (cNoise(q * 0.5) - 0.5) * 0.5 * (1.0 - abs(s * 2.0 - 1.0)));
          // steep faces shed it (less so high up)
          cover *= smoothstep(cSteep.x, cSteep.y, up + (fine - 0.5) * 0.12 + max(0.0, h - line) * 0.004);
          // ---- moss on what faces the sky, well below the snow
          float moss = smoothstep(0.5, 0.66, cNoise(q * 0.085 + 7.0) * 0.7 + fine * 0.3) * smoothstep(0.62, 0.85, up) * (1.0 - smoothstep(line - 16.0, line - 5.0, h));
          rock = mix(rock, vec3(0.12, 0.17, 0.07) * (0.7 + l), moss * cRock.z);
          // ---- small patches of snow on level ground at the mountain's foot
          float foot = (1.0 - smoothstep(cFoot.x * 0.5, cFoot.x, h)) * smoothstep(1.0 - cFoot.y, 1.06 - cFoot.y, cNoise(q * 0.21 + 2.0) * 0.7 + fine * 0.3) * smoothstep(0.74, 0.88, up);
          cover = max(cover, foot);
          cSnowHere = cover;
          // (snow's own small shadows: it is not one flat white)
          vec3 snow = cSnowColour * (0.9 + 0.1 * fine);
          diffuseColor.rgb = mix(rock, snow, cover);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // (snow throws back the sky's light: it stays bright in the shade)
        totalEmissiveRadiance += cSnowColour * cSnow.w * cSnowHere;`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.62, cSnowHere);')
      .replace(
        '#include <fog_fragment>',
        `// colder and whiter than the land
        gl_FragColor.rgb *= cCool;
        {
          // mist on the tops: thicker the higher, drifting
          float h = vCanyonP.y - cWater;
          vec2 d = vCanyonP.xz * 0.018 + vec2(cTime * 0.012, cTime * 0.005);
          float drift = cNoise(d) * 0.6 + cNoise(d * 2.7 + 4.0) * 0.4;
          float mist = smoothstep(cMist.x, cMist.x + cMist.y, h + (drift - 0.5) * 16.0) * (0.45 + 0.55 * drift) * cMist.z;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, cMistColour, mist);
        }
        #ifdef USE_FOG
        #ifdef FOG_EXP2
          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #else
          float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
        #endif
        // (a cold haze, not the meadow's warm one)
        gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, cMistColour, 0.6), fogFactor * fogShare);
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => 'canyon-snow';
  return clock;
}

/** A soft round puff for the cloud banks. */
function puff(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * What stands on the mountain: snow piles with chunks (and footprints) at its foot, and banks of cloud at its
 * peaks. `mesh` is the mountain's mesh, already in its place. `update(time)` drifts the cloud.
 */
export function snowDressing(mesh: THREE.Mesh, water: number): { group: THREE.Group; update: (time: number) => void } {
  const group = new THREE.Group();
  group.name = 'canyon:snow';
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.getAttribute('position');
  const nor = mesh.geometry.getAttribute('normal');
  const rand = mulberry32(977);
  const v = new THREE.Vector3();
  // level spots at the foot, and high spots at the peaks, taken from its own vertices
  const foot: THREE.Vector3[] = [];
  const high: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    const h = v.y - water;
    if (h > 0.5 && h < S.foot.to + 1.5 && nor.getY(i) > 0.82) foot.push(v.clone());
    else if (h > S.mist.from + 8) high.push(v.clone());
  }
  const pick = (from: THREE.Vector3[], count: number, apart: number): THREE.Vector3[] => {
    const out: THREE.Vector3[] = [];
    for (let tries = 0; out.length < count && tries < count * 40 && from.length; tries++) {
      const p = from[Math.floor(rand() * from.length)];
      if (out.every((o) => Math.hypot(o.x - p.x, o.z - p.z) >= apart)) out.push(p);
    }
    return out;
  };
  // ---- snow piles: low rounded heaps, a few hard chunks beside each
  const piles = pick(foot, S.foot.piles, 4.5);
  const snow = new THREE.MeshStandardMaterial({ color: S.colour, roughness: 0.7, metalness: 0, emissive: S.colour, emissiveIntensity: S.glow });
  const heap = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), snow, piles.length);
  const chunkGeo = new THREE.IcosahedronGeometry(1, 0);
  const chunks = new THREE.InstancedMesh(chunkGeo, snow, piles.length * 3);
  const prints = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8e9fb8, transparent: true, opacity: 0.7, depthWrite: false }), Math.ceil(piles.length / 4) * 7);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  let c = 0;
  let f = 0;
  piles.forEach((p, i) => {
    const s = S.foot.size[0] + (S.foot.size[1] - S.foot.size[0]) * rand() * rand();
    const flat = 0.45 + rand() * 0.2;
    const turn = rand() * 6.28;
    heap.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y - s * flat * 0.45, p.z), q.setFromEuler(e.set(0, turn, 0)), new THREE.Vector3(s, s * flat, s * (0.7 + rand() * 0.5))));
    for (let k = 0; k < 3; k++) {
      const a = rand() * 6.28;
      const d = s * (0.9 + rand() * 0.7);
      const cs = 0.12 + rand() * 0.3;
      chunks.setMatrixAt(c++, m.compose(new THREE.Vector3(p.x + Math.cos(a) * d, p.y + cs * 0.3, p.z + Math.sin(a) * d), q.setFromEuler(e.set(rand() * 3, rand() * 3, rand() * 3)), new THREE.Vector3(cs, cs * 0.7, cs * 0.85)));
    }
    // every fourth pile is crossed by a line of footprints, left and right in turn
    if (i % 4 === 0) {
      const dir = rand() * 6.28;
      for (let k = 0; k < 7; k++) {
        const t = ((k - 3) / 3) * 0.75;
        const side = (k % 2 ? 1 : -1) * 0.11;
        const x = Math.cos(dir) * t * s - Math.sin(dir) * side;
        const z = Math.sin(dir) * t * s + Math.cos(dir) * side;
        const y = s * flat * (Math.sqrt(Math.max(0, 1 - t * t)) - 0.45) + 0.03;
        prints.setMatrixAt(f++, m.compose(new THREE.Vector3(p.x + x, p.y + y, p.z + z), q.setFromEuler(e.set(0, -dir, 0)), new THREE.Vector3(0.16, 1, 0.09)));
      }
    }
  });
  chunks.count = c;
  prints.count = f;
  heap.name = 'canyon:snowPiles';
  chunks.name = 'canyon:snowChunks';
  prints.name = 'canyon:footprints';
  heap.receiveShadow = true;
  group.add(heap, chunks, prints);
  // ---- cloud at the peaks: soft banks, drifting a little
  const banks = pick(high, S.mist.banks, 16);
  const tex = puff();
  const sprites = banks.map((p) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: S.mist.colour, transparent: true, opacity: S.mist.opacity * (0.6 + rand() * 0.4), depthWrite: false, fog: false }));
    const w = 46 + rand() * 50;
    sprite.scale.set(w, w * (0.3 + rand() * 0.16), 1);
    sprite.position.set(p.x, p.y + 2 + rand() * 6, p.z);
    sprite.userData = { x: p.x, y: sprite.position.y, phase: rand() * 6.28, reach: 5 + rand() * 7 };
    sprite.renderOrder = 4;
    group.add(sprite);
    return sprite;
  });
  return {
    group,
    update: (time) => {
      for (const sprite of sprites) {
        const u = sprite.userData as { x: number; y: number; phase: number; reach: number };
        sprite.position.x = u.x + Math.sin(time * 0.05 + u.phase) * u.reach;
        sprite.position.y = u.y + Math.sin(time * 0.08 + u.phase * 1.7) * 1.2;
      }
    },
  };
}
