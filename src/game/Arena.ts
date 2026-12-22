import * as THREE from 'three';
import { waterfallVolume } from './audio';
import { HORIZON, CHAPTER2, ARENA, CHAPTER1, LOOK, ZONES, type GameMode } from './data';
import { Forest, zoneAt } from './Forest';
import { ROCK_NAMES, SCENERY, instanceMatrices, instanceTrees, type TreePlacement } from './scenery';
import { blenderScenery } from './terrainData';
import { applyPbr, mulberry32, roughen } from './sceneUtil';

/** Ground, glowing boundary ring, trees, rocks, fog and lights. */
export class Arena {
  readonly sun: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private dusk!: THREE.Mesh;
  private readonly wallMat: THREE.MeshBasicMaterial;
  private readonly groundMat: THREE.MeshStandardMaterial;
  private readonly sky = new THREE.Color();
  private readonly skyTarget = new THREE.Color();
  private readonly groundTint = new THREE.Color();
  private readonly groundTarget = new THREE.Color();
  private readonly ringColor = new THREE.Color();
  private readonly ringTarget = new THREE.Color();
  private time = 0;
  /** Scattered trees, rocks, grass and flat ground of the survival arena. */
  private readonly survival = new THREE.Group();
  /** Chapter 1 map, built the first time it is needed. */
  forest: Forest | null = null;
  layout: GameMode = 'survival';
  private readonly sunColor = new THREE.Color(SURVIVAL_LIGHT.sun);
  private readonly sunTarget = new THREE.Color();
  private grassMat: THREE.MeshLambertMaterial | null = null;
  private tufts: THREE.InstancedMesh | null = null;
  /** Simple cone trees, shown until the Blender trees have loaded. */
  private readonly coneTrees = new THREE.Group();
  private readonly plainRocks: THREE.Mesh[] = [];
  private readonly treeSpots: (TreePlacement & { outer: boolean })[] = [];

  /** Chapter 1's far country (HORIZON): five pictures hung on a box round the camera. Shown once all five have loaded. */
  private readonly panorama = new THREE.Group();
  private panoramaReady = false;

  private buildPanorama(): void {
    const H = HORIZON;
    const d = H.distance;
    const loader = new THREE.TextureLoader();
    const views: [string, [number, number, number]][] = [['px', [1, 0, 0]], ['nx', [-1, 0, 0]], ['pz', [0, 0, 1]], ['nz', [0, 0, -1]], ['py', [0, 1, 0]]];
    let loaded = 0;
    for (const [name, [x, y, z]] of views) {
      const map = loader.load(
        `${H.files}${name}.jpg`,
        () => {
          if (++loaded < views.length) return;
          this.panoramaReady = true;
          this.setLayout(this.layout);
        },
        undefined,
        () => console.warn(`[sky] ${H.files}${name}.jpg did not load — Chapter 1 keeps its plain dusk sky.`),
      );
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
      map.generateMipmaps = false;
      map.minFilter = THREE.LinearFilter;
      // Finished pictures: shown as they are, not lit, not hazed, not toned again.
      const face = new THREE.Mesh(new THREE.PlaneGeometry(2 * d, 2 * d), new THREE.MeshBasicMaterial({ map, fog: false, depthWrite: false, toneMapped: false }));
      face.position.set(x * d, y * d, z * d);
      // Each was taken by a camera looking this way with this side up; a plane turned to look back at the middle
      // from the same side shows it the same way round.
      face.up.set(0, y ? 0 : 1, y ? -1 : 0);
      face.lookAt(0, 0, 0);
      face.renderOrder = -10;
      face.frustumCulled = false;
      this.panorama.add(face);
    }
    // Turned so the valley's sun stands where Chapter 1's does.
    this.panorama.rotation.y = Math.atan2(LOOK.sunOffset.x, LOOK.sunOffset.z) - Math.atan2(H.sun[0], H.sun[2]);
    this.panorama.visible = false;
    this.scene.add(this.panorama);
  }

  /** Chapter 2: the way to the valley's sun, so our own light on her comes from the same side. */
  valleySun: THREE.Vector3 | null = null;

  constructor(private readonly scene: THREE.Scene) {
    const z0 = ZONES[0];
    this.sky.setHex(z0.sky);
    this.groundTint.setHex(z0.ground);
    this.ringColor.setHex(z0.ring);
    scene.background = this.sky.clone();
    scene.fog = new THREE.Fog(this.sky.getHex(), 42, 82);

    this.hemi = new THREE.HemisphereLight(0xd6f0ff, 0x2f4a22, 0.95);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff2c5, 1.6);
    this.sun.position.set(18, 30, 12);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -42;
    sc.right = 42;
    sc.top = 42;
    sc.bottom = -42;
    sc.near = 1;
    sc.far = 90;
    // Enough to keep thin, two-layered cloth (the heroine's skirt) from shadowing itself in a moiré.
    this.sun.shadow.bias = -0.0025;
    scene.add(this.sun, this.sun.target);

    // Ground
    // Photo textures (CC0, Poly Haven) load in the background; the painted canvas shows until they arrive.
    this.groundMat = new THREE.MeshStandardMaterial({ map: makeGroundTexture(), roughness: 0.95, metalness: 0 });
    applyPbr(this.groundMat, 'grass', 22);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(ARENA.groundRadius, 64), this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.survival.add(ground);
    scene.add(this.survival);

    // Outer darker skirt so the arena edge reads clearly
    const skirt = new THREE.Mesh(
      new THREE.RingGeometry(ARENA.groundRadius - 0.5, ARENA.groundRadius + 90, 64),
      applyPbr(new THREE.MeshStandardMaterial({ color: 0x8a9a70, roughness: 1 }), 'leaves', 40),
    );
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.y = -0.02;
    skirt.receiveShadow = true;
    // (with the survival ground: in the forest it lay just under the far ground's swell, out of sight, until the lake
    // ran up into the canyon mountain over ground dug below it)
    this.survival.add(skirt);

    // Glowing boundary ring + soft light wall
    this.ringMat = new THREE.MeshBasicMaterial({
      color: this.ringColor,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(ARENA.radius - 0.6, ARENA.radius + 0.6, 96), this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    // The glowing boundary belongs to the free-mode arena only. The forest's edge is trees fading into haze.
    this.survival.add(ring);

    this.wallMat = new THREE.MeshBasicMaterial({
      color: this.ringColor,
      map: makeWallGradient(),
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(ARENA.radius, ARENA.radius, 2.4, 96, 1, true), this.wallMat);
    wall.position.y = 1.2;
    this.survival.add(wall);

    // Chapter 1 sky: a sunset dome, pink-purple overhead running down to warm orange at the horizon.
    this.dusk = new THREE.Mesh(new THREE.SphereGeometry(230, 32, 16), new THREE.MeshBasicMaterial({ map: makeSunsetTexture(), side: THREE.BackSide, fog: false, depthWrite: false }));
    this.dusk.renderOrder = -10;
    this.dusk.visible = false;
    scene.add(this.dusk);
    this.buildPanorama();

    this.scatterProps();
  }

  /** Called every frame: keeps the shadow camera on the action, pulses the ring, blends zone colours. */
  update(dt: number, focus: THREE.Vector3, zoneIndex: number): void {
    this.time += dt;
    // Chapter 1: a low, warm sun from the west, so everything throws a long shadow. Free mode keeps its high sun.
    const story = this.layout === 'chapter1';
    const so = LOOK.sunOffset;
    if (story) this.sun.position.set(focus.x + so.x, focus.y + so.y, focus.z + so.z);
    else this.sun.position.set(focus.x + 18, 30, focus.z + 12);
    this.sun.target.position.set(focus.x, story ? focus.y : 0, focus.z);
    this.dusk.position.set(focus.x, 0, focus.z);
    // The far country is a picture: it stays the same distance off however far she walks, its horizon at her eye.
    this.panorama.position.set(focus.x, focus.y + 2.2, focus.z);
    this.sun.target.updateMatrixWorld();

    const k = 1 - Math.pow(0.35, dt);
    const fog = this.scene.fog as THREE.Fog;
    let fogNear = SURVIVAL_LIGHT.fogNear;
    let fogFar = SURVIVAL_LIGHT.fogFar;
    let sunIntensity = SURVIVAL_LIGHT.sunIntensity;
    if (this.layout === 'chapter2') {
      // The valley lights and hazes itself. These lights are only for what is ours in it (her, enemies), and the
      // fog is pushed out of sight.
      if (this.valleySun) this.sun.position.copy(focus).addScaledVector(this.valleySun, 40);
      this.sun.target.position.copy(focus);
      this.sun.target.updateMatrixWorld();
      fogNear = 20000;
      fogFar = 40000;
      sunIntensity = CHAPTER2.sunIntensity;
      this.sunTarget.setHex(CHAPTER2.sun);
      this.skyTarget.setHex(0x9cc4ea);
    } else if (this.layout === 'chapter1' && this.forest) {
      // Chapter 1 keeps one daylight rig; each zone only shifts fog depth and how warm the sun is.
      const z = CHAPTER1.zones[zoneAt(focus.x, focus.z)];
      this.skyTarget.setHex(CHAPTER1.sky);
      this.groundTarget.setHex(0xb7b08c);
      this.ringTarget.setHex(0x8f9a5a);
      this.sunTarget.setHex(z.sun);
      fogNear = z.fogNear;
      fogFar = z.fogFar;
      sunIntensity = z.sunIntensity;
      // Scenery further off than the mist lets her see (and a good way past it) is not drawn.
      this.forest.viewReach = Math.max(fog.far, fogFar) + LOOK.regionBeyond;
      this.forest.update(dt, focus);
    } else {
      // (out of the forest, its waterfall is out of earshot)
      waterfallVolume(0);
      const zone = ZONES[Math.min(zoneIndex, ZONES.length - 1)];
      this.skyTarget.setHex(zone.sky);
      this.groundTarget.setHex(zone.ground);
      this.ringTarget.setHex(zone.ring);
      this.sunTarget.setHex(SURVIVAL_LIGHT.sun);
    }
    if (this.layout === 'chapter2') {
      fog.near = fogNear;
      fog.far = fogFar;
    }
    fog.near += (fogNear - fog.near) * k;
    fog.far += (fogFar - fog.far) * k;
    this.sunColor.lerp(this.sunTarget, k);
    this.sun.color.copy(this.sunColor);
    this.sun.intensity += (sunIntensity - this.sun.intensity) * k;
    this.sky.lerp(this.skyTarget, k);
    this.groundTint.lerp(this.groundTarget, k);
    this.ringColor.lerp(this.ringTarget, k);
    (this.scene.background as THREE.Color).copy(this.sky);
    // In the forest the mist is its own blue-grey, cooler than the sunset sky behind it.
    if (story) (this.scene.fog as THREE.Fog).color.setHex(LOOK.fog);
    else (this.scene.fog as THREE.Fog).color.copy(this.sky);
    this.groundMat.color.copy(this.groundTint);
    this.grassMat?.color.copy(this.groundTint);
    this.ringMat.color.copy(this.ringColor);
    this.wallMat.color.copy(this.ringColor);

    const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.2);
    this.ringMat.opacity = 0.55 + pulse * 0.3;
    this.wallMat.opacity = 0.3 + pulse * 0.2;
  }

  /**
   * Build the Chapter 1 forest now if it is not built yet (a few seconds, all at once), without showing it. The title
   * screen asks for this while its card is up, so the click that starts a run does not wait for it.
   */
  prepareForest(): void {
    if (this.forest) return;
    this.forest = new Forest(this.groundMat);
    this.forest.group.visible = this.layout === 'chapter1';
    this.applyBlenderScenery();
    this.scene.add(this.forest.group);
    // Meshy-made flowers or mushrooms in public/assets/ replace the placeholders; nothing waits for them.
    const forest = this.forest;
    void fetch('./asset-list.json', { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<string[]>) : null))
      .catch(() => null)
      .then((list) => forest.decor.forEach((d) => void d.useGlbIfPresent(Array.isArray(list) ? new Set(list) : null)));
  }

  /** Swap between the open survival arena and the Chapter 1 forest. Endless is played in the forest. */
  setLayout(next: GameMode): void {
    const mode: GameMode = next === 'endless' ? 'chapter1' : next;
    this.layout = mode;
    if (mode === 'chapter1') this.prepareForest();
    this.survival.visible = mode === 'survival';
    this.dusk.visible = mode === 'chapter1' && !this.panoramaReady;
    this.panorama.visible = mode === 'chapter1' && this.panoramaReady;
    if (mode === 'chapter2') {
      this.hemi.color.setHex(CHAPTER2.hemiSky);
      this.hemi.groundColor.setHex(CHAPTER2.hemiGround);
      this.hemi.intensity = CHAPTER2.hemiIntensity;
      if (this.forest) this.forest.group.visible = false;
      return;
    }
    // Warm sky light and soft, close-fitted shadows for the forest; the old white rig for free mode.
    const story = mode === 'chapter1';
    this.hemi.color.setHex(story ? LOOK.hemiSky : 0xd6f0ff);
    this.hemi.groundColor.setHex(story ? LOOK.hemiGround : 0x2f4a22);
    this.hemi.intensity = story ? LOOK.hemiIntensity : 0.95;
    const sc = this.sun.shadow.camera;
    const half = story ? 30 : 42;
    sc.left = sc.bottom = -half;
    sc.right = sc.top = half;
    sc.updateProjectionMatrix();
    this.sun.shadow.radius = story ? LOOK.shadowRadius : 1;
    this.sun.shadow.normalBias = story ? 0.05 : 0;
    if (this.sun.shadow.mapSize.x !== LOOK.shadowMap) {
      this.sun.shadow.mapSize.set(LOOK.shadowMap, LOOK.shadowMap);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    if (this.forest) this.forest.group.visible = mode === 'chapter1';
  }

  /** Put the scenery authored in Blender on screen, once it has loaded and the forest exists. Safe to call again. */
  applyBlenderScenery(): void {
    const f = this.forest;
    if (!f || f.blenderScenery) return;
    const b = blenderScenery();
    if (!b) return;
    f.showBlenderScenery(b.scene, b.trunks);
    if (f.blenderScenery) console.info(`[scene] showing the Blender scenery (${b.trunks.length} tree trunks from the colliders file)`);
  }

  /** Swap the cone trees and painted grass for the Blender-made ones once they have loaded. */
  applyScenery(): void {
    if (!SCENERY.ready) return;
    const rand = mulberry32(19);
    this.survival.remove(this.coneTrees);
    const inner = this.treeSpots.filter((t) => !t.outer);
    const pick = (i: number) => (['spruce_a', 'spruce_b', 'oak_a'] as const)[i % 3];
    for (let k = 0; k < 3; k++) {
      const spots = inner.filter((_, i) => i % 3 === k).map((t) => ({ ...t, scale: t.scale * 0.9 }));
      for (const mesh of instanceTrees(pick(k), spots, rand)) this.survival.add(mesh);
    }
    const outer = this.treeSpots.filter((t) => t.outer).map((t) => ({ ...t, scale: t.scale * 0.9 }));
    for (const mesh of instanceTrees('spruce_a', outer, rand)) this.survival.add(mesh);
    // Boulders keep their old spots and sizes.
    ROCK_NAMES.forEach((name, k) => {
      const mine = this.plainRocks.filter((_, i) => i % ROCK_NAMES.length === k);
      const matrices = mine.map((r) => {
        r.updateMatrix();
        return r.matrix.clone();
      });
      for (const mesh of instanceMatrices(name, matrices)) this.survival.add(mesh);
    });
    for (const r of this.plainRocks) this.survival.remove(r);
    // A light scatter of ferns and bushes; the arena stays open for fighting.
    const ferns: TreePlacement[] = [];
    const bushes: TreePlacement[] = [];
    for (let i = 0; i < 260; i++) {
      const a = rand() * Math.PI * 2;
      const r = 8 + Math.sqrt(rand()) * (ARENA.groundRadius - 9);
      (i % 6 === 0 ? bushes : ferns).push({ x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r, scale: 0.7 + rand() * 0.7 });
    }
    for (const mesh of instanceTrees('fern', ferns, rand, false)) this.survival.add(mesh);
    for (const mesh of instanceTrees('bush', bushes, rand)) this.survival.add(mesh);
    if (this.grassMat && this.tufts && SCENERY.grass) {
      this.grassMat.map = SCENERY.grass;
      this.grassMat.alphaTest = 0.35;
      this.grassMat.needsUpdate = true;
      const c = new THREE.Color();
      for (let i = 0; i < this.tufts.count; i++) this.tufts.setColorAt(i, c.setHSL(0.2 + rand() * 0.12, 0.3, 0.72 + rand() * 0.26));
      this.tufts.instanceColor!.needsUpdate = true;
    }
  }

  private scatterProps(): void {
    const rand = mulberry32(7);
    const trunkGeo = new THREE.CylinderGeometry(0.26, 0.42, 1.8, 10);
    const trunkMat = applyPbr(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), 'bark', 2, 1);
    // Pine tiers: wide skirts of foliage, textured and tinted in a few greens.
    const tierGeos = [0, 1, 2, 3].map((i) => new THREE.ConeGeometry(1.75 - i * 0.38, 1.7, 14, 3));
    const leafMats = [0xb9d8a8, 0x9cc48e, 0xcfe6b4].map((c) =>
      applyPbr(new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }), 'foliage', 3, 2),
    );
    const rockGeo = new THREE.IcosahedronGeometry(1, 1);
    roughen(rockGeo, rand, 0.16);
    const rockMat = applyPbr(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), 'rock', 1.4);

    const makeTree = (x: number, z: number, scale: number, shadows: boolean) => {
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 0.9;
      trunk.castShadow = shadows;
      tree.add(trunk);
      const leaf = leafMats[Math.floor(rand() * leafMats.length)];
      tierGeos.forEach((g, k) => {
        const tier = new THREE.Mesh(g, leaf);
        tier.position.y = 1.9 + k * 0.85;
        tier.rotation.y = rand() * Math.PI;
        tier.castShadow = true;
        tier.receiveShadow = true;
        tree.add(tier);
      });
      tree.scale.set(scale, scale * (0.9 + rand() * 0.35), scale);
      tree.rotation.y = rand() * Math.PI;
      tree.position.set(x, 0, z);
      this.coneTrees.add(tree);
      this.treeSpots.push({ x, y: 0, z, scale, outer: !shadows });
    };

    for (let i = 0; i < ARENA.trees; i++) {
      const a = rand() * Math.PI * 2;
      const r = 18 + rand() * 38;
      makeTree(Math.cos(a) * r, Math.sin(a) * r, 0.9 + rand() * 0.7, true);
    }
    for (let j = 0; j < ARENA.rocks; j++) {
      const a = rand() * Math.PI * 2;
      const r = 10 + rand() * 44;
      const s = 0.5 + rand() * 0.9;
      const rock = new THREE.Mesh(rockGeo, rockMat);
      rock.scale.set(s, s * (0.6 + rand() * 0.4), s * (0.8 + rand() * 0.4));
      rock.rotation.y = rand() * 6;
      rock.position.set(Math.cos(a) * r, s * 0.3, Math.sin(a) * r);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.survival.add(rock);
      this.plainRocks.push(rock);
    }
    // A ring of bigger trees just outside the boundary frames the arena.
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2 + rand() * 0.12;
      makeTree(Math.cos(a) * (ARENA.radius + 4 + rand() * 9), Math.sin(a) * (ARENA.radius + 4 + rand() * 9), 1.3 + rand() * 0.9, false);
    }

    this.survival.add(this.coneTrees);
    this.scatterGrass(rand);
  }

  /** Thousands of small grass tufts (one instanced draw call) so the ground has depth, not just a picture. */
  private scatterGrass(rand: () => number): void {
    const blade = new THREE.PlaneGeometry(1.1, 0.55);
    blade.translate(0, 0.27, 0);
    const crossed = blade.clone().rotateY(Math.PI / 2);
    const pos = [...blade.attributes.position.array, ...crossed.attributes.position.array];
    const uv = [...blade.attributes.uv.array, ...crossed.attributes.uv.array];
    // Each quad is drawn twice (front and back winding) so both sides share the same up-facing normal.
    const front = [...blade.index!.array, ...Array.from(crossed.index!.array, (v) => v + 4)];
    const back: number[] = [];
    for (let i = 0; i < front.length; i += 3) back.push(front[i], front[i + 2], front[i + 1]);
    const idx = [...front, ...back];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    // Normals point up so tufts take the same light as the ground they stand on.
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(8).fill([0, 1, 0]).flat(), 3));
    geo.setIndex(idx);
    const mat = new THREE.MeshLambertMaterial({ map: makeTuftTexture(), alphaTest: 0.5 });
    this.grassMat = mat;
    const count = 5200;
    const tufts = new THREE.InstancedMesh(geo, mat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const r = Math.sqrt(rand()) * (ARENA.groundRadius - 1);
      const a = rand() * Math.PI * 2;
      const s = 0.6 + rand() * 0.9;
      q.setFromAxisAngle(up, rand() * Math.PI);
      m.compose(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r), q, new THREE.Vector3(s, s * (0.7 + rand() * 0.6), s));
      tufts.setMatrixAt(i, m);
      tufts.setColorAt(i, c.setHSL(0.23 + rand() * 0.06, 0.5 + rand() * 0.2, 0.36 + rand() * 0.14));
    }
    tufts.receiveShadow = true;
    this.tufts = tufts;
    this.survival.add(tufts);
  }
}

const SURVIVAL_LIGHT = { sun: 0xfff2c5, sunIntensity: 1.6, fogNear: 42, fogFar: 82 };

/** A clump of grass blades painted on a transparent canvas. */
function makeTuftTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const x = c.getContext('2d')!;
  const rand = mulberry32(11);
  for (let i = 0; i < 26; i++) {
    const bx = 8 + rand() * 112;
    const h = 22 + rand() * 40;
    const lean = (rand() - 0.5) * 22;
    const shade = 150 + Math.floor(rand() * 90);
    x.strokeStyle = `rgb(${shade - 40},${shade},${shade - 70})`;
    x.lineWidth = 2 + rand() * 2.5;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(bx, 64);
    x.quadraticCurveTo(bx + lean * 0.3, 64 - h * 0.6, bx + lean, 64 - h);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeGroundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d')!;
  x.fillStyle = '#4a7a3a';
  x.fillRect(0, 0, 512, 512);
  const rand = mulberry32(3);
  for (let i = 0; i < 9000; i++) {
    const r = (40 + rand() * 40) | 0;
    const g = (100 + rand() * 50) | 0;
    const b = (30 + rand() * 30) | 0;
    x.fillStyle = `rgba(${r},${g},${b},0.35)`;
    x.fillRect(rand() * 512, rand() * 512, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(12, 12);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function makeWallGradient(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,255,255,1)');
  x.fillStyle = g;
  x.fillRect(0, 0, 4, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}


/** Sunset from top of the sky to the horizon: pink-purple, through rose, to warm orange haze. */
function makeSunsetTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const x = c.getContext('2d')!;
  const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#8f7fb0');
  g.addColorStop(0.22, hex(LOOK.skyTop));
  g.addColorStop(0.4, '#e6b3a6');
  g.addColorStop(0.5, hex(LOOK.skyHorizon));
  // Below the horizon the dome is the haze colour, so the map's edge melts into it like a sea of cloud.
  g.addColorStop(0.56, hex(LOOK.haze));
  g.addColorStop(1, hex(LOOK.haze));
  x.fillStyle = g;
  x.fillRect(0, 0, 8, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
