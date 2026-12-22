// The texture array with the fine relief of the cabin's surfaces (cockpit-relief.js).
import * as THREE from 'three';
import { aside } from '../props/aside.js';
import { N } from './cockpit-relief.js';
export { DETAIL_TILE } from './cockpit-relief.js';

/** Another thread fills it. ready: when it is safe to draw with */
export function createDetailTexture(renderer) {
  const t = new THREE.DataArrayTexture(null, N, N, 4); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return { texture: t, ready: aside(new URL('./cockpit-relief.js', import.meta.url).href, 'relief').then(data => { t.image.data = data; t.needsUpdate = true; }) };
}
