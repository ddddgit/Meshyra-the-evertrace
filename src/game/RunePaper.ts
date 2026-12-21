import * as THREE from 'three';
import { RUNE_MAP } from './data';

/**
 * The map lying on the rune stone table (RUNE_MAP): the torn sheet with its three places, flat on the table top. Every
 * two seconds it flashes white, with a soft glow round it on the stone, so it catches the eye from across the lawn;
 * once she has looked at it, it rests. Standing by the table she can look at it full screen ([E]: StoryUi.openMap).
 */
export class RunePaper {
  readonly group = new THREE.Group();
  private readonly paper: THREE.MeshStandardMaterial;
  private readonly glow: THREE.MeshBasicMaterial;
  private read = false;
  /** The table's middle (level), for who is in reach. */
  private readonly x: number;
  private readonly z: number;

  /** On `table` (a yard model, placed): its top is found by looking straight down at it. */
  constructor(table: THREE.Object3D) {
    this.group.name = 'runeMap';
    table.updateMatrixWorld(true);
    const at = new THREE.Vector3().setFromMatrixPosition(table.matrixWorld);
    this.x = at.x;
    this.z = at.z;
    const down = new THREE.Raycaster(new THREE.Vector3(at.x, at.y + 10, at.z), new THREE.Vector3(0, -1, 0));
    const hit = down.intersectObject(table, true)[0];
    const top = hit ? hit.point.y : at.y + 0.9;
    const map = new THREE.TextureLoader().load(RUNE_MAP.image);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const w = RUNE_MAP.width;
    const h = (w * 767) / 1347;
    // the sheet: its own picture, cut out at its torn edge; its light rises white when it flashes
    this.paper = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.95, metalness: 0, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: RUNE_MAP.flash.rest });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), this.paper);
    sheet.name = 'runeMap:paper';
    sheet.receiveShadow = true;
    // a soft white glow on the stone round it, only while it flashes
    const H = RUNE_MAP.flash.halo;
    this.glow = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(w * H, h * H + (w - h) * (H - 1) * 0.5).rotateX(-Math.PI / 2), this.glow);
    halo.name = 'runeMap:glow';
    halo.position.y = -0.002;
    halo.renderOrder = 3;
    this.group.add(halo, sheet);
    this.group.position.set(at.x, top + 0.006, at.z);
    this.group.rotation.y = table.rotation.y + RUNE_MAP.turn;
  }

  /** Is (x, z) close enough to the table to look at the map? `more` reaches further (for closing it as she leaves). */
  inReach(x: number, z: number, more = 0): boolean {
    return Math.hypot(x - this.x, z - this.z) <= RUNE_MAP.reach + more;
  }

  /** She has looked at it: it stops calling for her (RUNE_MAP.flash.untilRead). */
  markRead(): void {
    this.read = true;
  }

  /** Each frame: the flash, every few seconds. */
  update(time: number): void {
    const F = RUNE_MAP.flash;
    let k = 0;
    if (!(F.untilRead && this.read)) {
      const t = time % F.every;
      k = t < F.rise ? t / F.rise : Math.exp((-(t - F.rise) / F.fall) * 3);
    }
    this.paper.emissiveIntensity = F.rest + (F.peak - F.rest) * k;
    this.glow.opacity = 0.6 * k;
  }
}

/** A soft white round, bright in the middle and gone at its edge. */
function glowTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}
