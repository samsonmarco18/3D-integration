/**
 * Low-poly office tech pack loader (GLB).
 * Models are authored in metres, Y-up, origin at the base of each prop, so they
 * can be placed directly against the floor plan.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const MANIFEST = {
  desk: "office_desk",
  chair: "office_chair",
  monitor: "monitor",
  laptop: "laptop",
  keyboard: "keyboard",
  mouse: "computer_mouse",
  tower: "desktop_tower",
  headset: "headset",
  printer: "printer",
  copier: "photocopier",
  rack: "server_rack",
  plant: "office_plant",
  whiteboard: "whiteboard",
  bookshelf: "bookshelf",
  cabinet: "filing_cabinet",
  cooler: "water_cooler",
  bin: "trash_bin",
  lamp: "desk_lamp",
  router: "wifi_router",
  tablet: "tablet",
  phone: "smartphone",
  projector: "projector",
  mug: "coffee_mug",
  speaker: "desk_speaker",
  paper: "paper_stack",
  pen: "pen_cup",
  stapler: "stapler",
  clock: "wall_clock",
};

let cache = null;

export function loadOfficeModels() {
  if (cache) return cache;
  const loader = new GLTFLoader();

  cache = Promise.all(
    Object.entries(MANIFEST).map(async ([key, file]) => {
      const gltf = await loader.loadAsync(`/models/${file}.glb`);
      const root = gltf.scene;
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          if (!m) return;
          if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
          m.envMapIntensity = 0.65;
          if (m.name === "screen") {
            m.emissive = new THREE.Color(0x123240);
            m.emissiveIntensity = 0.38;
          }
        });
      });
      return [key, root];
    })
  ).then((pairs) => new Map(pairs));

  return cache;
}

/**
 * Clone a loaded model. Screen materials are cloned per instance so a device's
 * health colour can be applied without leaking to every other screen.
 */
export function spawnModel(models, key, { tint = null, tintIntensity = 1.1 } = {}) {
  const src = models?.get(key);
  if (!src) return new THREE.Group();
  const obj = src.clone(true);
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (tint && o.material && o.material.name === "screen") {
      o.material = o.material.clone();
      o.material.color = new THREE.Color(0x05090d);
      o.material.emissive = new THREE.Color(tint);
      o.material.emissiveIntensity = tintIntensity;
      // per-instance clone: the scene disposes it when the plan is rebuilt
      o.userData.ownedMat = true;
    }
  });
  return obj;
}
