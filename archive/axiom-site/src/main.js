import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import "./style.css";

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ------------------------------------------------------------------ */
/* renderer / scene                                                     */
/* ------------------------------------------------------------------ */

const mount = document.getElementById("scene");
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
mount.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05070b);
scene.fog = new THREE.Fog(0x05070b, 14, 32);

const camera = new THREE.PerspectiveCamera(
  38,
  window.innerWidth / window.innerHeight,
  0.1,
  120
);
camera.position.set(5.6, 1.95, 7.6);
camera.lookAt(0, 0.6, 0);

const pmrem = new THREE.PMREMGenerator(renderer);
const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
scene.environment = envRT.texture;
scene.environmentIntensity = 0.72;

/* ------------------------------------------------------------------ */
/* lighting                                                             */
/* ------------------------------------------------------------------ */

scene.add(new THREE.HemisphereLight(0xa6dcff, 0x080c12, 0.55));

const key = new THREE.DirectionalLight(0xffffff, 2.7);
key.position.set(7, 10, 6);
scene.add(key);

const fill = new THREE.DirectionalLight(0x4b8cb0, 0.9);
fill.position.set(-8, 3, 4);
scene.add(fill);

const rimA = new THREE.PointLight(0x5fe3ff, 18, 26, 2);
rimA.position.set(-6.5, 3.2, -5);
scene.add(rimA);

const rimB = new THREE.PointLight(0xff8b4a, 10, 20, 2);
rimB.position.set(6, 2, -6.5);
scene.add(rimB);

/* ------------------------------------------------------------------ */
/* ground                                                               */
/* ------------------------------------------------------------------ */

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(18, 72),
  new THREE.MeshStandardMaterial({
    color: 0x070b11,
    metalness: 0.92,
    roughness: 0.34,
  })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.52;
scene.add(floor);

const grid = new THREE.GridHelper(38, 38, 0x2b6275, 0x112330);
grid.position.y = -0.505;
grid.material.transparent = true;
grid.material.opacity = 0.42;
grid.material.depthWrite = false;
scene.add(grid);

/* ------------------------------------------------------------------ */
/* vehicle                                                              */
/* ------------------------------------------------------------------ */

const ACCENT = new THREE.Color("#5fe3ff");

function makeHullGeometry() {
  const profile = new THREE.Shape();
  // top-view silhouette, +x points forward
  profile.moveTo(-2.55, 0);
  profile.bezierCurveTo(-2.62, 0.56, -2.18, 0.99, -1.28, 1.06);
  profile.bezierCurveTo(-0.36, 1.13, 0.62, 1.02, 1.48, 0.74);
  profile.bezierCurveTo(2.18, 0.5, 2.64, 0.25, 2.76, 0);
  profile.bezierCurveTo(2.64, -0.25, 2.18, -0.5, 1.48, -0.74);
  profile.bezierCurveTo(0.62, -1.02, -0.36, -1.13, -1.28, -1.06);
  profile.bezierCurveTo(-2.18, -0.99, -2.62, -0.56, -2.55, 0);

  const geo = new THREE.ExtrudeGeometry(profile, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.11,
    bevelSegments: 5,
    curveSegments: 36,
    steps: 1,
  });
  geo.rotateX(Math.PI / 2);
  geo.center();

  // taper the slab into a body: narrower and shorter toward the roof
  const box = new THREE.Box3().setFromBufferAttribute(geo.attributes.position);
  const height = box.max.y - box.min.y;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = (y - box.min.y) / height;
    const widthScale = (1 - 0.5 * Math.pow(t, 1.85)) * 0.92;
    const lengthScale = 1 - 0.13 * Math.pow(t, 2.6);
    // flatten the very top into a shoulder
    pos.setXYZ(i, x * lengthScale, y - 0.16 * Math.pow(t, 6), z * widthScale);
  }
  geo.computeVertexNormals();
  geo.translate(0, -box.min.y, 0);
  return geo;
}

function glowTexture() {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,0.95)");
  g.addColorStop(0.32, "rgba(255,255,255,0.42)");
  g.addColorStop(0.68, "rgba(255,255,255,0.1)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const accentMats = [];
const accentLights = [];

function createVehicle() {
  const group = new THREE.Group();

  const hullMat = new THREE.MeshPhysicalMaterial({
    color: 0x16222e,
    metalness: 0.9,
    roughness: 0.28,
    clearcoat: 1,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.4,
  });

  const hull = new THREE.Mesh(makeHullGeometry(), hullMat);
  group.add(hull);

  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x090e13,
    metalness: 0.55,
    roughness: 0.62,
  });

  // canopy
  const canopyGeo = new THREE.SphereGeometry(1, 44, 26, 0, Math.PI * 2, 0, Math.PI / 2);
  canopyGeo.scale(1.5, 0.5, 0.74);
  const canopy = new THREE.Mesh(
    canopyGeo,
    new THREE.MeshPhysicalMaterial({
      color: 0x0a1c26,
      metalness: 0.2,
      roughness: 0.07,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      iridescence: 0.75,
      iridescenceIOR: 1.7,
      transparent: true,
      opacity: 0.82,
      envMapIntensity: 2.2,
    })
  );
  canopy.position.set(-0.16, 0.36, 0);
  group.add(canopy);

  // engine deck behind the cockpit
  const deckGeo = new THREE.SphereGeometry(1, 36, 22);
  deckGeo.scale(1.25, 0.26, 0.66);
  const deck = new THREE.Mesh(deckGeo, hullMat);
  deck.position.set(-1.42, 0.36, 0);
  group.add(deck);

  // canopy frame
  const frame = new THREE.Mesh(
    new THREE.TorusGeometry(0.86, 0.022, 8, 64, Math.PI * 2),
    darkMat
  );
  frame.scale.set(1.55, 1, 0.8);
  frame.rotation.x = Math.PI / 2;
  frame.position.set(-0.16, 0.4, 0);
  group.add(frame);

  /* glowing seam under the body */
  const seamMat = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: ACCENT.clone(),
    emissiveIntensity: 2.2,
    roughness: 0.4,
  });
  const seam = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.022, 0.055), seamMat);
  seam.position.set(0.05, 0.055, 0);
  group.add(seam);
  accentMats.push(seamMat);

  /* side light blades */
  for (const side of [-1, 1]) {
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: ACCENT.clone(),
      emissiveIntensity: 1.8,
    });
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.02, 0.035), bladeMat);
    blade.position.set(-1.62, 0.2, side * 0.95);
    blade.rotation.y = side * 0.14;
    group.add(blade);
    accentMats.push(bladeMat);

    // rear fin
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.24, 0.035), hullMat);
    fin.position.set(-2.16, 0.3, side * 0.86);
    fin.rotation.z = -0.12;
    fin.rotation.y = side * -0.16;
    group.add(fin);

    // front winglet
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.3), darkMat);
    wing.position.set(1.9, 0.12, side * 0.9);
    wing.rotation.z = side * 0.12;
    wing.rotation.y = side * 0.22;
    group.add(wing);

    // thruster housing
    const housing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.27, 0.31, 0.44, 28, 1, true),
      darkMat
    );
    housing.rotation.z = Math.PI / 2;
    housing.position.set(-2.34, 0.33, side * 0.52);
    group.add(housing);

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: ACCENT.clone(),
      emissiveIntensity: 3.2,
      side: THREE.DoubleSide,
    });
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.2, 32), coreMat);
    core.rotation.y = -Math.PI / 2;
    core.position.set(-2.555, 0.33, side * 0.52);
    group.add(core);
    accentMats.push(coreMat);

    const light = new THREE.PointLight(ACCENT.clone(), 6, 6, 2);
    light.position.set(-2.9, 0.34, side * 0.52);
    group.add(light);
    accentLights.push(light);
  }

  /* front light bar */
  const barMat = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: new THREE.Color(0xd8f7ff),
    emissiveIntensity: 3.0,
  });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.055, 0.92), barMat);
  bar.position.set(2.62, 0.3, 0);
  group.add(bar);

  /* dashboard slit */
  const dashMat = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: ACCENT.clone(),
    emissiveIntensity: 1.6,
  });
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.6), dashMat);
  dash.position.set(0.42, 0.42, 0);
  group.add(dash);
  accentMats.push(dashMat);

  /* maglev field rings */
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: ACCENT.clone(),
    emissiveIntensity: 1.6,
    transparent: true,
    opacity: 0.8,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.012, 8, 140), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.3;
  group.add(ring);
  accentMats.push(ringMat);

  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.006, 6, 100), ringMat);
  ring2.rotation.x = Math.PI / 2;
  ring2.position.y = -0.26;
  group.add(ring2);

  /* underglow */
  const glowMat = new THREE.MeshBasicMaterial({
    map: glowTexture(),
    color: ACCENT.clone(),
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 3.8), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = -0.5;
  group.add(glow);
  accentMats.push(glowMat);

  group.position.y = 0.62;

  return { group, ring, ring2 };
}

const vehicle = createVehicle();
scene.add(vehicle.group);

/* ------------------------------------------------------------------ */
/* dust motes                                                           */
/* ------------------------------------------------------------------ */

const moteCount = 420;
const motePositions = new Float32Array(moteCount * 3);
for (let i = 0; i < moteCount; i++) {
  const r = 3 + Math.random() * 9;
  const a = Math.random() * Math.PI * 2;
  motePositions[i * 3] = Math.cos(a) * r;
  motePositions[i * 3 + 1] = -0.2 + Math.random() * 5.2;
  motePositions[i * 3 + 2] = Math.sin(a) * r;
}
const moteGeo = new THREE.BufferGeometry();
moteGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
const motes = new THREE.Points(
  moteGeo,
  new THREE.PointsMaterial({
    color: 0x9fd6ff,
    size: 0.035,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  })
);
scene.add(motes);

/* ------------------------------------------------------------------ */
/* post processing                                                      */
/* ------------------------------------------------------------------ */

const composer = new EffectComposer(renderer);
composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));

const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.42,
  0.55,
  0.82
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ------------------------------------------------------------------ */
/* interaction                                                          */
/* ------------------------------------------------------------------ */

const pointer = { x: 0, y: 0 };
const smooth = { x: 0, y: 0 };
let dragging = false;
let lastX = 0;
let userSpin = 0;
let scrollProgress = 0;

window.addEventListener("pointermove", (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = (e.clientY / window.innerHeight) * 2 - 1;

  if (dragging) {
    userSpin += (e.clientX - lastX) * 0.008;
    lastX = e.clientX;
  }
});

const canvas = renderer.domElement;
canvas.addEventListener("pointerdown", (e) => {
  dragging = true;
  lastX = e.clientX;
  canvas.setPointerCapture?.(e.pointerId);
});
window.addEventListener("pointerup", () => {
  dragging = false;
});
window.addEventListener("pointercancel", () => {
  dragging = false;
});

window.addEventListener(
  "scroll",
  () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    scrollProgress = max > 0 ? Math.min(window.scrollY / max, 1) : 0;
    const bar = document.getElementById("progress-bar");
    if (bar) bar.style.transform = `scaleX(${scrollProgress})`;
    document.getElementById("nav")?.classList.toggle("is-stuck", window.scrollY > 32);
  },
  { passive: true }
);

/* accent switching */
const accentTarget = ACCENT.clone();
const accentCurrent = ACCENT.clone();
const exhibitName = document.getElementById("exhibit-name");

const conceptButtons = Array.from(document.querySelectorAll(".concept"));
conceptButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    conceptButtons.forEach((b) => b.classList.remove("is-active"));
    btn.classList.add("is-active");
    accentTarget.set(btn.dataset.accent);
    if (exhibitName) exhibitName.textContent = btn.dataset.name;
    document.documentElement.style.setProperty("--accent", btn.dataset.accent);
  });
});

/* reveal on scroll */
const revealObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-in");
        revealObserver.unobserve(entry.target);
      }
    });
  },
  { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
);

document.querySelectorAll(".reveal").forEach((el, i) => {
  el.style.transitionDelay = `${Math.min(i % 4, 3) * 70}ms`;
  revealObserver.observe(el);
});

/* ------------------------------------------------------------------ */
/* resize                                                               */
/* ------------------------------------------------------------------ */

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloom.resolution.set(w, h);
  updateCameraFit();
}
window.addEventListener("resize", resize);

/* ------------------------------------------------------------------ */
/* loop                                                                 */
/* ------------------------------------------------------------------ */

const baseCamera = new THREE.Vector3(5.6, 1.95, 7.6);
const lookAt = new THREE.Vector3(0, 0.62, 0);
let cameraFit = 1;
let screenShift = 0;
let lookHeight = 0.5;

function updateCameraFit() {
  const aspect = window.innerWidth / window.innerHeight;
  // 0 = portrait / narrow, 1 = landscape
  const wide = THREE.MathUtils.clamp((aspect - 1) / 0.7, 0, 1);
  cameraFit = THREE.MathUtils.lerp(1.5, 1.06, wide);
  screenShift = wide;
  // on landscape screens push the exhibit clear of the copy column,
  // on portrait screens lift it above the headline
  lookHeight = THREE.MathUtils.lerp(-1.4, 0.5, wide);
}
let lastTime = performance.now() * 0.001;
let elapsed = 0;

function animate(now) {
  const t = now * 0.001;
  const dt = Math.min(Math.max(t - lastTime, 0), 0.05);
  lastTime = t;
  elapsed += dt;

  smooth.x += (pointer.x - smooth.x) * 0.045;
  smooth.y += (pointer.y - smooth.y) * 0.045;

  const sweep = reduceMotion ? 0 : Math.sin(elapsed * 0.22) * 0.42;
  vehicle.group.rotation.y = -0.75 + sweep + userSpin;
  vehicle.group.rotation.x = THREE.MathUtils.lerp(
    vehicle.group.rotation.x,
    smooth.y * 0.06,
    0.06
  );
  vehicle.group.rotation.z = THREE.MathUtils.lerp(
    vehicle.group.rotation.z,
    -smooth.x * 0.03,
    0.06
  );
  vehicle.group.position.x = 1.7 * screenShift;
  vehicle.group.position.z = -1.5 * screenShift;
  vehicle.group.position.y = 0.62 + Math.sin(elapsed * 0.9) * (reduceMotion ? 0 : 0.035);

  vehicle.ring.rotation.z += dt * 0.35;
  vehicle.ring2.rotation.z -= dt * 0.5;

  motes.rotation.y += dt * 0.02;

  accentCurrent.lerp(accentTarget, 0.055);
  for (const mat of accentMats) {
    if (mat.emissive) mat.emissive.copy(accentCurrent);
    if (mat.color) mat.color.copy(accentCurrent);
  }
  for (const light of accentLights) light.color.copy(accentCurrent);

  camera.position.x = (baseCamera.x + smooth.x * 0.85) * cameraFit;
  camera.position.y = (baseCamera.y - smooth.y * 0.55 + scrollProgress * 0.7) * cameraFit;
  camera.position.z = (baseCamera.z + scrollProgress * 1.6) * cameraFit;
  lookAt.y = lookHeight;
  camera.lookAt(lookAt);

  composer.render();
}

updateCameraFit();
renderer.setAnimationLoop(animate);

/* keep the first hero reveal in view immediately */
requestAnimationFrame(() => {
  document.querySelectorAll(".hero .reveal").forEach((el, i) => {
    setTimeout(() => el.classList.add("is-in"), 120 + i * 110);
  });
});
