import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MOLTEN, POND } from '../game/data';
import { leafBlade } from '../game/leafModel';

/** What she has picked up: the First Ember (the Molten Stones' top piece), the Hanging Lotus, the Green Leaf. */
export type ItemKind = 'stone' | 'lotus' | 'leaf';

/**
 * The thing she has just picked up, turning, for the screen that shows it (StoryUi.openReveal): the game's own model of
 * it, alone, in a little picture of its own over the dark screen, lit warm from within and a little from above.
 *   the First Ember   the Molten Stones' top piece (MOLTEN.top: the clear crystal and the flame inside it, its
 *                     flicker playing), the crystal clearer than in the ring so the flame is what is seen;
 *   the Hanging Lotus the lotus model (POND.lotus), its heart (花心) glowing in its gold, a warm light at the bloom;
 *   the Green Leaf    the leaf's own blade (leafModel.ts), a little green light under it.
 *
 * It has its own small renderer (a canvas in the screen, the background clear), made when the screen opens and let go
 * when it closes, so nothing of it stays in the game's own picture.
 */
export class ItemView {
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
  private readonly turn = new THREE.Group();
  private readonly inner = new THREE.PointLight(0xffa04a, 9, 3, 1.6);
  private mixer: THREE.AnimationMixer | null = null;
  private raf = 0;
  private last = 0;
  private gone = false;

  constructor(private readonly canvas: HTMLCanvasElement, kind: ItemKind) {
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      this.renderer = null;
      return;
    }
    const r = this.renderer;
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    r.setClearColor(0x000000, 0);
    this.scene.add(this.turn);
    // mostly its own light, from within (a strong key washed the crystal out to a milky white), a soft key from above
    // in front, and a little of the dusk round it
    this.scene.add(this.inner);
    // (the leaf glows green of itself: lit as the lotus it washed out nearly white)
    const key = new THREE.DirectionalLight(0xfff0dc, kind === 'stone' ? 0.55 : kind === 'leaf' ? 0.35 : 1.1);
    key.position.set(0.6, 1.6, 1.2);
    this.scene.add(key);
    this.scene.add(new THREE.HemisphereLight(0xffe2c4, 0x2a1c14, kind === 'stone' ? 0.35 : kind === 'leaf' ? 0.25 : 0.6));
    if (kind === 'leaf') r.toneMappingExposure = 0.9;
    if (kind === 'stone') this.loadStone();
    else if (kind === 'lotus') this.loadLotus();
    else this.showLeaf();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  /** The First Ember: only the Molten Stones' top piece, drawn as it is in the ring (Forest.moltenStones). */
  private loadStone(): void {
    void new GLTFLoader().loadAsync(MOLTEN.file).then((gltf) => {
      if (this.gone) return;
      const model = gltf.scene;
      const keep = new Set<THREE.Object3D>();
      model.traverse((o) => {
        if (MOLTEN.top.includes(o.name)) o.traverse((c) => keep.add(c));
      });
      model.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && !keep.has(o)) o.visible = false;
      });
      model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const mat = mesh.material as THREE.MeshPhysicalMaterial | undefined;
        if (!mesh.isMesh || !mat?.isMeshStandardMaterial) return;
        mat.metalness = 0;
        mat.metalnessMap = null;
        if (mat.isMeshPhysicalMaterial && mat.transmission > 0) {
          mat.transmission = 0;
          mat.thickness = 0;
          mat.transparent = true;
          // (clearer than in the ring, so the flame in it is what is seen)
          mat.opacity = MOLTEN.crystalOpacity * 0.6;
          mat.depthWrite = false;
          mesh.renderOrder = 2;
        }
        mat.needsUpdate = true;
      });
      this.inner.color.set(0xffa04a);
      this.inner.intensity = 9;
      this.place(model, 0.16, -0.1);
      const clip = gltf.animations[0];
      if (clip) {
        this.mixer = new THREE.AnimationMixer(model);
        this.mixer.clipAction(clip).play();
      }
    });
  }

  /** The Hanging Lotus: its bloom lit from its heart. */
  private loadLotus(): void {
    const G = POND.lotus.glow;
    void new GLTFLoader().loadAsync(POND.lotus.file).then((gltf) => {
      if (this.gone) return;
      const model = gltf.scene;
      model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
        if (!mesh.isMesh || !mat?.isMeshStandardMaterial) return;
        mat.metalness = 0;
        mat.metalnessMap = null;
        if (/花心/.test(mat.name)) {
          mat.emissive = new THREE.Color(G.colour);
          mat.emissiveIntensity = G.heart * 0.5;
        }
        mat.needsUpdate = true;
      });
      this.inner.color.set(G.colour);
      this.inner.intensity = 5;
      this.place(model, 0.12, 0.15);
    });
  }

  /** The Green Leaf: its blade lying nearly flat, face up and tilted to the eye, so its face shows all the way round. */
  private showLeaf(): void {
    const blade = leafBlade();
    const holder = new THREE.Group();
    holder.add(blade);
    // (upright it went edge-on twice a turn, a green sliver)
    holder.rotation.set(-1.2, 0, 0.2);
    this.inner.color.set(0x8cff6a);
    this.inner.intensity = 1.2;
    this.place(holder, 0.6, 0.6);
  }

  /** Its middle at the turning point, the camera a little above (`lift` of the distance), far enough to fit it. */
  private place(model: THREE.Object3D, lift: number, lightAt: number): void {
    model.updateMatrixWorld(true);
    const box = new THREE.Box3();
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.visible) box.expandByObject(o);
    });
    if (box.isEmpty()) return;
    const mid = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const holder = new THREE.Group();
    model.position.sub(mid);
    holder.add(model);
    this.turn.add(holder);
    this.inner.position.set(0, size.y * lightAt, 0);
    const span = Math.max(size.x, size.y, size.z);
    const dist = ((span * 0.5) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) * 1.7;
    this.camera.position.set(0, dist * lift, dist);
    this.camera.lookAt(0, 0, 0);
  }

  private readonly frame = (now: number): void => {
    if (this.gone || !this.renderer) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const pr = this.renderer.getPixelRatio();
    if (w && h && (this.canvas.width !== Math.round(w * pr) || this.canvas.height !== Math.round(h * pr))) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.turn.rotation.y += dt * 0.45;
    this.mixer?.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.frame);
  };

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      for (const m of [mesh.material].flat()) {
        if (!m) continue;
        for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) (v as THREE.Texture).dispose();
        m.dispose();
      }
    });
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
  }
}
