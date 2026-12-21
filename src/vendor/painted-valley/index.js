/**
 * Painted valley, as a place another game can stand in.
 *
 * Everything under `lib/` and `valley/` is Patch's "Painted valley" (https://git.patch.gg/blendi/painted-valley,
 * MIT, what it draws CC0 — see LICENSE and LICENCE-NOTES.md), copied as it came. Its own page (`main.js`), its
 * walker, its wanderer and its sounds are left out. (One change to the copies: `growTree` and `leafTexture` in
 * valley/trees.js and `stoneGeometry` in valley/dressing.js are exported, so Chapter 1 can borrow the shapes —
 * see src/game/Borrowed.ts.) This file is ours: it does what that page did to assemble
 * the land, sky, clouds, mountains, village, trees, stones, water and meadow, but hands them back as one group
 * to add to a scene, with the valley's own way of drawing a frame.
 *
 *   const valley = await createValley(renderer, { onStage: (share, label) => … });
 *   scene.add(valley.group);  await valley.compile(scene, camera);
 *   each frame:  valley.update(dt, camera, walker);  valley.render(scene, camera);   // in place of renderer.render
 */
import * as THREE from 'three';
import { bakeGround, createField, createFrame, loadGroundTextures } from './lib/index.js';
import { createFluff, createStones } from './valley/dressing.js';
import { createFarWoods } from './valley/farwoods.js';
import { createFloor, FLOOR, paintFloor } from './valley/floor.js';
import { createHorizon } from './valley/horizon.js';
import { createSky, createSkyParts, SUNSET } from './valley/sky.js';
import { createStrokes } from './valley/strokes.js';
import { createTrees } from './valley/trees.js';
import { createTarn } from './valley/water.js';
import { heightAt, HERO, paint, START, tarnDistance } from './valley/world.js';

/** Metres across the ground the meadow knows, and how far from the middle the walk goes. */
export const EXTENT = 1280;
export const REACH = EXTENT / 2 - 110;
export { HERO, START, SUNSET };

const turn = () => new Promise((done) => setTimeout(done));

/** Resolves once the GPU has done everything asked of it so far, without holding the page up while it does. */
function gpuDone(renderer) {
  const gl = renderer.getContext();
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  return new Promise((done) => {
    const check = () => {
      const state = gl.clientWaitSync(sync, 0, 0);
      if (state === gl.TIMEOUT_EXPIRED) return void setTimeout(check, 2);
      gl.deleteSync(sync);
      done();
    };
    check();
  });
}

/**
 * @param renderer a WebGL2 renderer
 * @param o.quality 'low' | 'medium' | 'high'
 * @param o.hour the time of day, 12 to about 20.3 (sunset)
 * @param o.textures folder holding the four Ground048 / Ground103 maps, with its trailing slash
 * @param o.paint the brush-mark finish, 0 (none) to 3
 * @param o.onStage (share 0..1, label) as it goes
 */
export async function createValley(renderer, { quality = 'high', hour = 15.5, textures = './textures/', paint: finish = quality === 'low' ? 0 : quality === 'medium' ? 2 : 3, wind: windSpeed = 4.5, onStage = () => {} } = {}) {
  const stage = async (share, label) => {
    onStage(share, label);
    await turn();
  };
  const GROUND = { extent: EXTENT, extentRes: EXTENT, centre: [0, 0] };
  const FLOOR_SIZE = quality === 'low' ? 1024 : 1536;

  await stage(0.03, 'Painting the sky');
  const groundTextures = loadGroundTextures(renderer, textures);
  // The sky's clouds and mountains need nothing from the land and are the graphics card's work: begun first.
  const skyParts = createSkyParts(renderer, {
    cloudSize: quality === 'low' ? 512 : quality === 'medium' ? 1024 : 2048,
    cloudSteps: quality === 'low' ? 150 : 240,
    liveClouds: quality !== 'low',
    backdropWidth: quality === 'high' ? 12288 : 4096,
  });
  const skyReady = (async () => {
    await skyParts.clouds.compile();
    await skyParts.backdrop.compile();
    skyParts.backdrop.paint();
    await gpuDone(renderer);
    skyParts.light(hour);
    await gpuDone(renderer);
  })();

  await stage(0.1, 'Laying out the valley');
  const baked = await bakeGround({ heightAt, paint, ...GROUND }, (done) => onStage(0.1 + 0.22 * done, 'Laying out the valley'));
  await stage(0.33, 'Painting the fields');
  const floorPixels = paintFloor(FLOOR_SIZE);
  await stage(0.4, 'Sowing the meadow');
  const field = createField({
    heightAt,
    paint,
    ...GROUND,
    size: 256,
    baked,
    textures: await groundTextures,
    density: quality === 'low' ? 0.45 : quality === 'medium' ? 0.7 : 1,
    height: 0.5,
    seed: 3,
  });
  field.uniforms.tFloor.value = createFloor(renderer, FLOOR_SIZE, floorPixels);
  field.uniforms.uFloor.value.set(HERO[0], HERO[1], FLOOR.u0, FLOOR.v0);
  field.uniforms.uFloorInv.value = 1 / FLOOR.size;
  field.uniforms.tStrokes.value = createStrokes(renderer);
  {
    // the ground's slope, for the light on the meadow: taken over a few metres, so it is the lie of the land
    const RES = 512;
    const data = new Uint8Array(RES * RES * 2);
    const step = EXTENT / RES;
    const byte = (slope) => Math.round(255 * Math.min(1, Math.max(0, 0.5 + slope * 2)));
    for (let j = 0, k = 0; j < RES; j++) {
      const z = -EXTENT / 2 + (j + 0.5) * step;
      for (let i = 0; i < RES; i++) {
        const x = -EXTENT / 2 + (i + 0.5) * step;
        data[k++] = byte((field.heightAt(x + 24, z) - field.heightAt(x - 24, z)) / 48);
        data[k++] = byte((field.heightAt(x, z + 24) - field.heightAt(x, z - 24)) / 48);
      }
    }
    const slope = new THREE.DataTexture(data, RES, RES, THREE.RGFormat, THREE.UnsignedByteType);
    slope.minFilter = slope.magFilter = THREE.LinearFilter;
    slope.unpackAlignment = 1;
    slope.needsUpdate = true;
    field.uniforms.tSlope.value = slope;
    field.uniforms.uHeroEye.value.set(START[0], field.heightAt(START[0], START[1]) + 1.68, START[1]);
  }

  await stage(0.5, 'Building the village');
  const frame = createFrame(renderer, field, { samples: quality === 'low' ? 0 : 4, bloom: 0.1 });
  frame.paint = finish;
  const sky = createSky(renderer, field, { parts: skyParts });
  await stage(0.58, 'Planting trees');
  const trees = createTrees(field, { cards: quality === 'low' ? 0.6 : quality === 'medium' ? 0.8 : 1 });
  await turn();
  const farWoods = createFarWoods(field);
  await turn();
  const stones = createStones(field);
  const group = new THREE.Group();
  group.name = 'paintedValley';
  const tarn = createTarn(field, sky);
  const fluff = quality !== 'low' ? createFluff(field, quality === 'medium' ? 200 : 320) : null;
  group.add(field.group, sky.mesh, createHorizon(field, EXTENT / 2), trees.group, farWoods.group, tarn, stones.group);
  if (fluff) group.add(fluff);
  // what stands near the walker; a panorama of the far country leaves these out
  const near = [field.blades.group, field.flowers?.group, field.clippings.mesh, trees.group, stones.group, tarn, fluff].filter(Boolean);

  await stage(0.7, 'Painting the mountains');
  await skyReady;
  const wind = { angle: Math.atan2(HERO[1], HERO[0]) + 0.9, speed: windSpeed };
  field.setWind(wind.angle, wind.speed);
  let castAt = 0;
  const setHour = (h) => {
    sky.setHour(Math.min(SUNSET, Math.max(12, h)));
    trees.cast(sky.sunDir);
    castAt = sky.hour;
  };
  setHour(hour);
  await gpuDone(renderer);

  // what cannot be walked through: [x, z, radius]
  const solids = [];
  for (const [sx, sz, gap] of stones.solid) solids.push([sx, sz, gap]);
  for (const [tx, tz, kind, scale] of trees.trees) {
    if (kind > 3) break;
    solids.push([tx, tz, (kind === 0 ? 1.25 : 0.6) * scale]);
  }

  const valley = {
    group,
    field,
    frame,
    sky,
    solids,
    /** Ground height at (x, z), exactly where the grass stands. */
    heightAt: field.heightAt,
    /** 0 in the middle of the tarn, 1 at its shore. */
    tarnDistance,
    get sunDir() {
      return sky.sunDir;
    },
    get hour() {
      return sky.hour;
    },
    setHour,
    /** Shaders and textures to the GPU, behind a loading screen, for the scene the valley has been added to. */
    async compile(scene, camera, onStep) {
      field.update(0, camera);
      sky.update(0, camera);
      await gpuDone(renderer);
      await frame.compile(scene, camera, onStep);
    },
    /**
     * Every frame, before render. `walker` is whoever is walking the meadow: { x, y, z } (her feet). The grass
     * parts round her and the meadow paints her shadow.
     */
    update(dt, camera, walker) {
      if (walker) {
        field.setPusher(0, walker.x, walker.y + 0.2, walker.z, 0.17);
        const flat = Math.hypot(sky.sunDir.x, sky.sunDir.z);
        field.uniforms.uWalker.value.set(walker.x, walker.z, 0.72, Math.min(9, (1.75 * flat) / Math.max(0.05, sky.sunDir.y)));
      } else field.uniforms.uWalker.value.w = 0;
      field.update(dt, camera);
      farWoods.update(dt, wind.speed);
      frame.update(dt, camera);
      sky.update(dt, camera);
      frame.exposure = sky.exposure;
    },
    /** A foot comes down at (x, z), moving (vx, vz): the grass there is pressed that way. */
    step(x, z, vx, vz, amount = 0.8) {
      field.bend(x, z, 0.27, vx, vz, amount);
    },
    /**
     * The far country seen from one spot, as five square pictures (the four ways round and straight up), each
     * `size` pixels: sky, clouds, mountains, the hills and the plain — nothing that stands near the walker. They
     * are finished pictures (the valley's own colour and tone), for another place to hang round itself as a
     * backdrop. With `buildings: false` the village, the farms and the mill are left out too. Each face is what a camera at `eye` sees looking that way with a 90 degree view, up being +Y
     * (for 'py': looking up, with -Z at the top of the picture).
     * @returns {{ faces: Record<'px'|'nx'|'pz'|'nz'|'py', HTMLCanvasElement>, sunDir: THREE.Vector3, haze: number[] }}
     *   `haze` is the average colour (0..1, sRGB) of the band just above the horizon, all the way round.
     */
    panorama(eye, size = 1024, { buildings = true } = {}) {
      const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
      const camera = new THREE.PerspectiveCamera(90, 1, 0.5, 40000);
      camera.position.copy(eye);
      const holder = new THREE.Scene();
      const home = group.parent;
      holder.add(group);
      // (the far woods' first child is its trees; the rest are the village, the farms and the mill)
      const hidden = buildings ? near : [...near, ...farWoods.group.children.slice(1)];
      const shown = hidden.map((o) => o.visible);
      hidden.forEach((o) => (o.visible = false));
      const was = { paint: frame.paint, vignette: frame.vignette, bloom: frame.bloom };
      frame.paint = 0;
      frame.vignette = 0;
      frame.bloom = 0;
      // the frame's last pass draws to the screen: for this, to our picture instead
      const set = renderer.setRenderTarget.bind(renderer);
      renderer.setRenderTarget = (t, ...rest) => set(t ?? target, ...rest);
      const views = { px: [1, 0, 0], nx: [-1, 0, 0], pz: [0, 0, 1], nz: [0, 0, -1], py: [0, 1, 0] };
      const faces = {};
      const haze = [0, 0, 0];
      let hazed = 0;
      const pixels = new Uint8Array(size * size * 4);
      try {
        for (const [name, [x, y, z]] of Object.entries(views)) {
          camera.up.set(0, name === 'py' ? 0 : 1, name === 'py' ? -1 : 0);
          camera.lookAt(eye.x + x, eye.y + y, eye.z + z);
          camera.updateMatrixWorld(true);
          field.update(0, camera);
          sky.update(0, camera);
          frame.render(holder, camera);
          renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = size;
          const g = canvas.getContext('2d');
          const img = g.createImageData(size, size);
          // (what is read back runs bottom row first)
          for (let row = 0; row < size; row++) img.data.set(pixels.subarray((size - 1 - row) * size * 4, (size - row) * size * 4), row * size * 4);
          for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
          g.putImageData(img, 0, 0);
          faces[name] = canvas;
          if (name !== 'py') {
            // a band a little above the middle of the picture: the far haze
            const from = Math.round(size * 0.455), to = Math.round(size * 0.485);
            for (let row = from; row < to; row++) {
              for (let col = 0; col < size; col += 4) {
                const k = (row * size + col) * 4;
                haze[0] += img.data[k];
                haze[1] += img.data[k + 1];
                haze[2] += img.data[k + 2];
                hazed++;
              }
            }
          }
        }
      } finally {
        renderer.setRenderTarget = set;
        set(null);
        frame.paint = was.paint;
        frame.vignette = was.vignette;
        frame.bloom = was.bloom;
        hidden.forEach((o, i) => (o.visible = shown[i]));
        if (home) home.add(group);
        target.dispose();
      }
      return { faces, sunDir: sky.sunDir.clone(), haze: haze.map((v) => v / hazed / 255) };
    },
    /** Draws the frame the valley's way: the scene, then its finish. Use in place of renderer.render. */
    render(scene, camera) {
      frame.render(scene, camera);
    },
  };
  await stage(1, 'Ready');
  return valley;
}
