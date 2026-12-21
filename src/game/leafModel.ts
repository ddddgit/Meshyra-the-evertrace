import * as THREE from 'three';
import { LIGHTNING_LEAF } from './data';

/**
 * The Green Leaf's blade (LIGHTNING_LEAF): a leaf shape folded up along its midrib, its tip curled down a little, on a
 * short stalk, green and lit a little from within. The forest hangs it on the Lightning-Split Tree (Forest.buildLeaf);
 * the screen that shows it when she picks it up turns the same one (src/ui/ItemView.ts). Its stalk is at the origin,
 * the blade along +x.
 */
export function leafBlade(): THREE.Group {
  const F = LIGHTNING_LEAF;
  const half = F.width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(F.length * 0.22, half * 1.15, F.length * 0.68, half * 0.95, F.length, 0);
  shape.bezierCurveTo(F.length * 0.68, -half * 0.95, F.length * 0.22, -half * 1.15, 0, 0);
  const geo = new THREE.ShapeGeometry(shape, 14);
  // fold the two halves up along the midrib, and curl the tip down a little: a leaf, not a card
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    pos.setZ(i, Math.abs(y) * F.fold * 2 - (x / F.length) ** 2 * F.length * 0.18);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: F.colour, emissive: F.emissive, emissiveIntensity: F.emissiveIntensity, roughness: 0.5, side: THREE.DoubleSide });
  const leaf = new THREE.Mesh(geo, mat);
  leaf.position.x = F.stalk;
  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, F.stalk, 5), mat);
  stalk.rotation.z = Math.PI / 2;
  stalk.position.x = F.stalk / 2;
  const blade = new THREE.Group();
  blade.add(stalk, leaf);
  return blade;
}
