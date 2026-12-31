// Team-skin support for Player. Adds setKit(kit), which swaps the kit colours on
// a built player without rebuilding the rig. Materials are cached per colour, so
// a skin only creates each material once for all 22 players.
import * as THREE from 'three';
import { Player } from './player.js';

const KIT_ROLES = ['shirt', 'shirtDark', 'shorts', 'socks', 'accent'];
const MAT_CACHE = new Map();

function cached(key, make) {
  let m = MAT_CACHE.get(key);
  if (!m) { m = make(); MAT_CACHE.set(key, m); }
  return m;
}

// Remember which meshes wear kit colours so a skin change can swap them.
const baseBuildRig = Player.prototype._buildRig;
Player.prototype._buildRig = function (opts = {}) {
  baseBuildRig.call(this, opts);
  this._fabricNormal = opts.fabricNormal || null;
  this._kitMeshes = [];
  if (!this.root || !this.mats) return;
  this.root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const role = KIT_ROLES.find((r) => this.mats[r] === o.material);
    if (role) this._kitMeshes.push({ mesh: o, role });
  });
};

Player.prototype.setKit = function (kit) {
  if (!kit || !this._kitMeshes) return;
  this.kit = kit;
  const cloth = (name, hex, extra = {}) => {
    const color = new THREE.Color(hex).convertSRGBToLinear();
    return cached(`cloth:${name}:${color.getHexString()}:${extra.roughness || 0.74}`, () => new THREE.MeshStandardMaterial({
      color, roughness: 0.74, metalness: 0.02, envMapIntensity: 0.48,
      normalMap: this._fabricNormal, normalScale: new THREE.Vector2(0.35, 0.35), ...extra,
    }));
  };
  this.mats.shirt = cloth('shirt', kit.shirt);
  this.mats.shirtDark = cloth('shirtDark', kit.shirtDark);
  this.mats.shorts = cloth('shorts', kit.shorts, { roughness: 0.8 });
  this.mats.socks = cloth('socks', kit.socks, { roughness: 0.82 });
  const accentColor = new THREE.Color(kit.accent).convertSRGBToLinear();
  this.mats.accent = cached(`accent:${accentColor.getHexString()}`, () => new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.55, metalness: 0.05, envMapIntensity: 0.5 }));
  for (const { mesh, role } of this._kitMeshes) mesh.material = this.mats[role];
};
