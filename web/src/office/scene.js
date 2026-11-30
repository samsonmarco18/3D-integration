/**
 * Interactive 3D office blueprint.
 * Floor plan, desks and equipment come from the inventory API; furniture and
 * props are instanced from the low-poly office GLB pack (web/public/models).
 *
 * Look: dark plate, glass partitions with aluminium mullions, cyan LED skirting,
 * bloom on screens and light strips, seated staff at occupied desks.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { spawnModel } from "./models.js";

const HEALTH = {
  ok: 0x2dd4a7,
  warning: 0xf5a524,
  critical: 0xf05252,
  offline: 0x64748b,
  pending: 0x4cc9f0,
};

const ROOM_TINT = {
  workspace: 0x2b3b47,
  it: 0x2c3b45,
  server: 0x2c313d,
  meeting: 0x2c3a45,
  lounge: 0x2b3931,
};

const DEPT_COLOR = {
  Design: 0x4cc9f0,
  Engineering: 0xa78bfa,
  Finance: 0xf5a524,
  "IT Operations": 0x2dd4a7,
  "IT Support": 0x2dd4a7,
};

const LOOSE_MODEL = {
  Server: "rack",
  Printer: "printer",
  Laptop: "laptop",
  Monitor: "monitor",
  Tablet: "tablet",
  Network: "router",
  Desktop: "tower",
  Peripheral: "headset",
};

const WALL_H = 2.05;
const LED = 0x3fc7ff;

export function createOfficeScene({
  container,
  models,
  onSelect,
  onDropAsset,
  onRejectDrop,
  onCancelPending,
}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x04070c);
  scene.fog = new THREE.Fog(0x04070c, 44, 96);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 220);
  const cameraDir = new THREE.Vector3(10.2, 13.2, 13.6);
  let cameraFitted = false;
  camera.position.copy(cameraDir);

  const planCenter = new THREE.Vector3(0, 0.85, 0.6);
  const planBox = new THREE.Box3(new THREE.Vector3(-9, 0, -8), new THREE.Vector3(9, WALL_H + 0.9, 8));
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(planCenter);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.minDistance = 9;
  controls.maxDistance = 50;
  controls.minPolarAngle = Math.PI * 0.1;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.update();

  /* ---------------- post processing ---------------- */
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.5, 1.05);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ---------------- lights ---------------- */
  scene.add(new THREE.AmbientLight(0x9fc4dc, 0.32));
  scene.add(new THREE.HemisphereLight(0xa8d2ea, 0x0b131b, 1.3));

  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(12, 20, 10);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -19;
  key.shadow.camera.right = 19;
  key.shadow.camera.top = 19;
  key.shadow.camera.bottom = -19;
  key.shadow.bias = -0.0012;
  key.shadow.normalBias = 0.02;
  scene.add(key);

  // broad top light so room interiors stay readable from above (replaces the
  // separate blue fill that used to sit behind the plate)
  const sky = new THREE.DirectionalLight(0xbfe3f5, 1.15);
  sky.position.set(-3, 30, 9);
  scene.add(sky);

  // cyan accents on the two back corners; warmth is supplied by the
  // per-workspace lamps built with the rooms
  const rimA = new THREE.PointLight(0x39c6ff, 34, 26, 2);
  rimA.position.set(-9.5, 2.6, -6.5);
  scene.add(rimA);

  const rimB = new THREE.PointLight(0x39c6ff, 20, 24, 2);
  rimB.position.set(8.5, 2.2, 7);
  scene.add(rimB);

  /* ---------------- groups ---------------- */
  const staticGroup = new THREE.Group();
  const dynamicGroup = new THREE.Group();
  scene.add(staticGroup, dynamicGroup);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 120),
    new THREE.MeshStandardMaterial({ color: 0x080c12, roughness: 0.45, metalness: 0.5 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new THREE.GridHelper(80, 80, 0x1b3c4e, 0x0e1b24);
  grid.position.y = -0.015;
  grid.material.transparent = true;
  grid.material.opacity = 0.35;
  scene.add(grid);

  /* ---------------- shared materials ---------------- */
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xa9dcf2,
    metalness: 0.05,
    roughness: 0.06,
    transparent: true,
    opacity: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
    envMapIntensity: 1.4,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x26333f, metalness: 0.55, roughness: 0.48 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x1d2833, metalness: 0.5, roughness: 0.55 });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: new THREE.Color(LED),
    emissiveIntensity: 1.15,
  });

  /* ---------------- helpers ---------------- */
  const pickables = [];
  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(0.72, 0.82, 48),
    new THREE.MeshBasicMaterial({ color: 0x4cc9f0, transparent: true, opacity: 0.95, side: THREE.DoubleSide })
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.06;
  selectionRing.visible = false;
  scene.add(selectionRing);

  const hoverRing = new THREE.Mesh(
    new THREE.RingGeometry(0.86, 0.95, 48),
    new THREE.MeshBasicMaterial({ color: 0x8fe4ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
  );
  hoverRing.rotation.x = -Math.PI / 2;
  hoverRing.position.y = 0.055;
  hoverRing.visible = false;
  scene.add(hoverRing);

  const M = (key, opts) => spawnModel(models, key, opts);

  /** mark procedural resources for disposal (GLB clones are shared and cached) */
  function own(obj, { geo = true, mat = true } = {}) {
    obj.traverse((o) => {
      if (geo) o.userData.ownedGeo = true;
      if (mat) o.userData.ownedMat = true;
    });
    return obj;
  }

  function disposeGroup(group) {
    group.traverse((obj) => {
      if (obj.userData.ownedGeo && obj.geometry) obj.geometry.dispose();
      if (obj.userData.ownedMat && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          if (m.map) m.map.dispose();
          m.dispose();
        });
      }
    });
    group.clear();
  }

  function place(obj, x, y, z, ry = 0) {
    obj.position.set(x, y, z);
    obj.rotation.y = ry;
    return obj;
  }

  function labelSprite(text, { color = "#dff2ff", border = "rgba(90,200,255,0.55)", bg = "rgba(6,12,18,0.9)", size = 44 } = {}) {
    const canvas = document.createElement("canvas");
    const measure = canvas.getContext("2d");
    const padX = 22;
    const font = `600 ${size}px Inter, system-ui, sans-serif`;
    measure.font = font;
    const textW = measure.measureText(text).width;
    canvas.width = Math.ceil(textW + padX * 2);
    canvas.height = Math.round(size + 22);
    const c = canvas.getContext("2d");
    const r = 12;
    c.font = font;
    c.fillStyle = bg;
    c.beginPath();
    c.roundRect(1, 1, canvas.width - 2, canvas.height - 2, r);
    c.fill();
    c.strokeStyle = border;
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = color;
    c.textBaseline = "middle";
    c.fillText(text, padX, canvas.height / 2 + 2);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sprite.scale.set((canvas.width / canvas.height) * 0.58, 0.58, 1);
    own(sprite);
    return sprite;
  }

  /* ---------------- people ---------------- */
  const HAIR_COLORS = [0x2a2320, 0x4a3527, 0x15151a, 0x6b4f33, 0x3a3a46, 0x8d6a45];
  const SKIN_TONES = [0xe8c9a8, 0xd7b08c, 0xb98a63, 0x8d5f3f, 0xf0d3b6];

  function personMaterials(color, seed = 0) {
    return {
      body: new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.04 }),
      skin: new THREE.MeshStandardMaterial({ color: SKIN_TONES[seed % SKIN_TONES.length], roughness: 0.8 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x1b2430, roughness: 0.8 }),
      hair: new THREE.MeshStandardMaterial({ color: HAIR_COLORS[(seed * 3 + 1) % HAIR_COLORS.length], roughness: 0.72 }),
    };
  }

  /** hair cap and eyes; people face -Z, which is also the way they sit at a desk */
  function dressHead(g, mats, y, z, r) {
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(r * 1.05, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      mats.hair
    );
    hair.position.set(0, y + 0.012, z - 0.006);
    hair.castShadow = true;
    g.add(hair);

    const eyeGeo = new THREE.SphereGeometry(0.0135, 8, 8);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, mats.dark);
      eye.position.set(side * 0.037, y + 0.012, z - r * 0.92);
      g.add(eye);
    }
  }

  function buildStandingPerson(color, facing = 0, seed = 0) {
    const g = new THREE.Group();
    const mats = personMaterials(color, seed);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.165, 0.36, 6, 12), mats.body);
    body.position.y = 0.72;
    body.castShadow = true;
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 12), mats.skin);
    head.position.y = 1.09;
    head.castShadow = true;
    g.add(head);
    dressHead(g, mats, 1.09, 0, 0.112);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.36, 4, 8), mats.dark);
      leg.position.set(side * 0.08, 0.26, 0);
      leg.castShadow = true;
      g.add(leg);
    }
    g.rotation.y = facing;
    return own(g);
  }

  function buildSeatedPerson(color, seed = 0) {
    const g = new THREE.Group();
    const mats = personMaterials(color, seed);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.3, 6, 12), mats.body);
    torso.position.set(0, 0.79, 0.06);
    torso.rotation.x = 0.16;
    torso.castShadow = true;
    g.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.108, 16, 12), mats.skin);
    head.position.set(0, 1.13, 0.02);
    head.castShadow = true;
    g.add(head);
    dressHead(g, mats, 1.13, 0.02, 0.108);

    for (const side of [-1, 1]) {
      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.13, 0.36), mats.dark);
      thigh.position.set(side * 0.085, 0.5, -0.16);
      g.add(thigh);

      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.1), mats.dark);
      shin.position.set(side * 0.085, 0.27, -0.32);
      g.add(shin);

      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.26, 4, 8), mats.body);
      arm.position.set(side * 0.19, 0.78, -0.09);
      arm.rotation.x = 0.9;
      arm.castShadow = true;
      g.add(arm);
    }
    return own(g);
  }

  /* ---------------- room shell ---------------- */
  let builtRooms = "";
  function buildRooms(rooms) {
    const signature = rooms.map((r) => `${r.id}:${r.x},${r.z},${r.w},${r.d}`).join("|");
    if (signature === builtRooms) return;
    builtRooms = signature;
    disposeGroup(staticGroup);

    const planBounds = rooms.reduce(
      (acc, r) => ({
        minX: Math.min(acc.minX, r.x - r.w / 2),
        maxX: Math.max(acc.maxX, r.x + r.w / 2),
        minZ: Math.min(acc.minZ, r.z - r.d / 2),
        maxZ: Math.max(acc.maxZ, r.z + r.d / 2),
      }),
      { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity }
    );

    rooms.forEach((room) => {
      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(room.w - 0.08, 0.1, room.d - 0.08),
        new THREE.MeshStandardMaterial({
          color: ROOM_TINT[room.kind] || 0x101a24,
          roughness: 0.55,
          metalness: 0.25,
        })
      );
      floor.position.set(room.x, 0, room.z);
      floor.receiveShadow = true;
      own(floor);
      staticGroup.add(floor);

      // glass partitions
      const sides = [
        { len: room.w, x: 0, z: -(room.d / 2) + 0.05, ry: 0 },
        { len: room.w, x: 0, z: room.d / 2 - 0.05, ry: 0 },
        { len: room.d, x: -(room.w / 2) + 0.05, z: 0, ry: Math.PI / 2 },
        { len: room.d, x: room.w / 2 - 0.05, z: 0, ry: Math.PI / 2 },
      ];

      sides.forEach((side) => {
        const wall = new THREE.Group();
        wall.position.set(room.x + side.x, 0, room.z + side.z);
        wall.rotation.y = side.ry;

        // the viewer-facing side is a glazed parapet, so the room stays open from above
        if (side.ry === 0 && side.z < 0) {
          const base = new THREE.Mesh(new THREE.BoxGeometry(side.len, 0.12, 0.1), railMat);
          base.position.y = 0.06;
          base.receiveShadow = true;
          base.userData.ownedGeo = true;
          wall.add(base);

          const rail = new THREE.Mesh(new THREE.BoxGeometry(side.len, 0.42, 0.03), glassMat);
          rail.position.y = 0.34;
          rail.userData.ownedGeo = true;
          wall.add(rail);

          const cap = new THREE.Mesh(new THREE.BoxGeometry(side.len, 0.05, 0.08), frameMat);
          cap.position.y = 0.56;
          cap.userData.ownedGeo = true;
          wall.add(cap);

          const led = new THREE.Mesh(new THREE.BoxGeometry(side.len - 0.06, 0.025, 0.06), ledMat);
          led.position.set(0, 0.135, 0.02);
          led.userData.ownedGeo = true;
          wall.add(led);

          staticGroup.add(wall);
          return;
        }

        const base = new THREE.Mesh(new THREE.BoxGeometry(side.len, 0.12, 0.1), railMat);
        base.position.y = 0.06;
        base.receiveShadow = true;
        base.userData.ownedGeo = true;
        wall.add(base);

        const glass = new THREE.Mesh(new THREE.PlaneGeometry(side.len, WALL_H - 0.2), glassMat);
        glass.position.y = 0.12 + (WALL_H - 0.2) / 2;
        glass.userData.ownedGeo = true;
        wall.add(glass);

        const top = new THREE.Mesh(new THREE.BoxGeometry(side.len, 0.05, 0.1), frameMat);
        top.position.y = WALL_H;
        top.userData.ownedGeo = true;
        wall.add(top);

        // mullions every ~1.5 m
        const posts = Math.max(2, Math.round(side.len / 2.4));
        for (let i = 0; i <= posts; i++) {
          const x = -side.len / 2 + (side.len / posts) * i;
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, WALL_H, 0.1), frameMat);
          post.position.set(x, WALL_H / 2, 0);
          post.userData.ownedGeo = true;
          wall.add(post);
        }

        // cyan LED skirting
        const led = new THREE.Mesh(new THREE.BoxGeometry(side.len - 0.06, 0.025, 0.07), ledMat);
        led.position.set(0, 0.135, 0.02);
        led.userData.ownedGeo = true;
        wall.add(led);

        staticGroup.add(wall);
      });

      // corner accents
      const corners = [
        [-room.w / 2, -room.d / 2],
        [room.w / 2, -room.d / 2],
        [-room.w / 2, room.d / 2],
        [room.w / 2, room.d / 2],
      ];
      corners.forEach(([cx, cz]) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, WALL_H + 0.04, 10), frameMat);
        post.position.set(room.x + cx, (WALL_H + 0.04) / 2, room.z + cz);
        post.userData.ownedGeo = true;
        staticGroup.add(post);
      });

      const sprite = labelSprite(room.name.toUpperCase(), { size: 42 });
      sprite.position.set(room.x, WALL_H + 0.55, room.z);
      staticGroup.add(sprite);

      // light pool on the floor near the front glass
      const pool = new THREE.Mesh(
        new THREE.PlaneGeometry(room.w * 0.8, 0.9),
        new THREE.MeshBasicMaterial({
          color: 0x1d90b8,
          transparent: true,
          opacity: 0.045,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(room.x, 0.055, room.z - room.d / 2 + 0.6);
      own(pool);
      staticGroup.add(pool);
    });

    // frame the camera on the real plan bounds
    planCenter.set(
      (planBounds.minX + planBounds.maxX) / 2,
      0.85,
      (planBounds.minZ + planBounds.maxZ) / 2 + 0.4
    );
    planBox.min.set(planBounds.minX, 0, planBounds.minZ);
    planBox.max.set(planBounds.maxX, WALL_H + 0.9, planBounds.maxZ);

    // warm desk lighting inside workspaces
    rooms
      .filter((r) => r.kind === "workspace")
      .forEach((r) => {
        const lamp = new THREE.PointLight(0xffc48a, 9, 9, 2);
        lamp.position.set(r.x, 1.75, r.z);
        staticGroup.add(lamp);
      });

    // glowing plate outline around the whole floor
    const pad = 0.22;
    const w = planBounds.maxX - planBounds.minX + pad * 2;
    const d = planBounds.maxZ - planBounds.minZ + pad * 2;
    const cx = (planBounds.minX + planBounds.maxX) / 2;
    const cz = (planBounds.minZ + planBounds.maxZ) / 2;
    const strips = [
      [w, 0.07, 0, -d / 2],
      [w, 0.07, 0, d / 2],
      [0.07, d, -w / 2, 0],
      [0.07, d, w / 2, 0],
    ];
    strips.forEach(([sw, sd, sx, sz]) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(sw, 0.05, sd), ledMat);
      strip.position.set(cx + sx, 0.045, cz + sz);
      strip.userData.ownedGeo = true;
      staticGroup.add(strip);
    });

    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.06, d),
      new THREE.MeshStandardMaterial({ color: 0x0a121a, roughness: 0.4, metalness: 0.5 })
    );
    slab.position.set(cx, 0.005, cz);
    slab.receiveShadow = true;
    own(slab);
    staticGroup.add(slab);

    // the plan bounds are only known now: re-frame on them at the next layout
    // pass instead of resizing synchronously inside the build
    cameraFitted = false;
    controls.target.copy(planCenter);
    resize();
  }

  /* ---------------- set dressing ---------------- */
  function buildMeetingSet(room) {
    const g = new THREE.Group();
    const topMat = new THREE.MeshStandardMaterial({ color: 0x4d5b6b, roughness: 0.4, metalness: 0.4 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1f2935, roughness: 0.6, metalness: 0.4 });

    const top = new THREE.Mesh(new THREE.BoxGeometry(3, 0.08, 1.1), topMat);
    top.position.set(0, 0.73, 0);
    top.castShadow = true;
    top.receiveShadow = true;
    g.add(top);

    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.7, 0.8), legMat);
      leg.position.set(sx * 1.2, 0.35, 0);
      leg.castShadow = true;
      g.add(leg);
    }
    own(g);

    for (let i = 0; i < 3; i++) {
      for (const side of [-1, 1]) {
        const chair = M("chair");
        chair.position.set(-1 + i, 0, side * 1.0);
        chair.rotation.y = side > 0 ? Math.PI : 0;
        g.add(chair);

        if (i !== 1) {
          const seated = buildSeatedPerson(side > 0 ? 0x4cc9f0 : 0x8b7bd8, i + 2);
          seated.position.set(-1 + i, 0, side * 1.0);
          // people face -Z, so they turn the opposite way to the chair's back
          seated.rotation.y = side > 0 ? 0 : Math.PI;
          g.add(seated);
        }
      }
    }

    const projector = M("projector");
    place(projector, 0, 0.77, -0.3);
    g.add(projector);

    for (const [mx, mz] of [[-0.6, 0.32], [0.7, -0.28]]) {
      const mug = M("mug");
      place(mug, mx, 0.77, mz);
      g.add(mug);
    }

    g.position.set(room.x, 0, room.z);

    // wall display
    const tvGroup = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 0.98, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x10161d, roughness: 0.5, metalness: 0.5 })
    );
    frame.position.y = 1.45;
    tvGroup.add(frame);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 0.88),
      new THREE.MeshStandardMaterial({
        color: 0x061019,
        emissive: new THREE.Color(0x1f6f96),
        emissiveIntensity: 0.9,
      })
    );
    screen.position.set(0, 1.45, 0.035);
    tvGroup.add(screen);
    own(tvGroup);

    // the set group is already translated to the room, so this is a local offset
    const tv = new THREE.Group();
    tv.add(tvGroup);
    tv.position.set(0, 0, room.d / 2 - 0.24);
    tv.rotation.y = Math.PI;
    g.add(tv);

    return g;
  }

  function buildLoungeSet(room) {
    const g = new THREE.Group();
    const sofaMat = new THREE.MeshStandardMaterial({ color: 0x2f3b48, roughness: 0.92 });
    const sofa = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.42, 0.85), sofaMat);
    sofa.position.set(0, 0.24, 0);
    sofa.castShadow = true;
    g.add(sofa);
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.52, 0.16), sofaMat);
    back.position.set(0, 0.64, -0.36);
    back.castShadow = true;
    g.add(back);
    const table = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.5, 0.05, 24),
      new THREE.MeshStandardMaterial({ color: 0x46525f, roughness: 0.45, metalness: 0.4 })
    );
    table.position.set(0, 0.4, 1.15);
    table.castShadow = true;
    g.add(table);
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.4, 10),
      new THREE.MeshStandardMaterial({ color: 0x222c38 })
    );
    leg.position.set(0, 0.2, 1.15);
    g.add(leg);
    own(g);

    for (const side of [-0.6, 0.6]) {
      const seated = buildSeatedPerson(side < 0 ? 0x4cc9f0 : 0xf5a524);
      seated.position.set(side, 0.02, 0.12);
      seated.rotation.y = Math.PI;
      g.add(seated);
    }

    const mug = M("mug");
    place(mug, 0.2, 0.43, 1.05);
    g.add(mug);

    g.position.set(room.x, 0, room.z - 1.1);
    return g;
  }

  function buildDecor(rooms, stations = []) {
    const g = new THREE.Group();
    const nearDesk = (x, z) => stations.some((s) => Math.hypot(s.x - x, s.z - z) < 1.15);
    const add = (key, x, z, ry = 0, scale = 1) => {
      // nudge props off workstations instead of leaving them standing on a desk
      const spot = [
        [0, 0],
        [0.7, 0],
        [-0.7, 0],
        [0, 0.7],
        [0, -0.7],
      ]
        .map(([dx, dz]) => [x + dx, z + dz])
        .find(([px, pz]) => !nearDesk(px, pz));
      if (!spot) return;
      const o = M(key);
      o.position.set(spot[0], 0, spot[1]);
      o.rotation.y = ry;
      o.scale.setScalar(scale);
      g.add(o);
    };

    rooms.forEach((room) => {
      const left = room.x - room.w / 2;
      const right = room.x + room.w / 2;
      const front = room.z - room.d / 2;
      const back = room.z + room.d / 2;

      if (room.kind === "workspace") {
        add("plant", left + 0.6, front + 0.7, 0, 1.9);
        add("plant", right - 0.6, back - 0.7, 0, 1.6);
        add("cabinet", right - 0.34, back - 1.7, -Math.PI / 2);
        add("bin", left + 0.55, back - 0.5);
        add("cooler", right - 0.5, front + 0.65, -0.4);
        add("bookshelf", left + 0.3, room.z + 1.2, Math.PI / 2);
        add("whiteboard", left + 0.3, room.z - 1.6, Math.PI / 2);
      }

      if (room.kind === "meeting") {
        g.add(buildMeetingSet(room));
        add("whiteboard", left + 0.32, room.z + 1.7, Math.PI / 2);
        add("plant", right - 0.6, back - 0.7, 0, 1.7);
        add("bin", left + 0.55, back - 0.5);
        add("cooler", right - 0.5, front + 0.6, -0.4);
      }

      if (room.kind === "lounge") {
        g.add(buildLoungeSet(room));
        add("bookshelf", left + 0.3, room.z + 1.0, Math.PI / 2);
        add("plant", right - 0.6, front + 0.7, 0, 2);
        add("cooler", right - 0.5, back - 0.6, 2.2);
        add("bin", left + 0.5, back - 0.5);
      }

      if (room.kind === "it") {
        add("cabinet", right - 0.34, front + 1.7, -Math.PI / 2);
        add("copier", left + 0.7, back - 0.8, Math.PI);
        add("plant", right - 0.6, back - 0.7, 0, 1.5);
        add("cooler", left + 1.5, back - 0.6, 2.6);
        add("bin", left + 0.5, front + 0.5);
      }

      if (room.kind === "server") {
        add("cooler", left + 0.5, back - 0.7, 2.4);
        add("bin", right - 0.5, back - 0.5);
      }
    });

    // a technician standing by the racks, inside the server room
    const serverRoom = rooms.find((r) => r.kind === "server");
    const tech = buildStandingPerson(0x2dd4a7, -2.2, 3);
    if (serverRoom) tech.position.set(serverRoom.x - 1.15, 0.02, serverRoom.z + 1.35);
    else tech.position.set(5.4, 0.02, -3.4);
    g.add(tech);

    return g;
  }

  /* ---------------- data-driven build ---------------- */
  let lastSignature = "";
  const stationIndex = new Map();
  let currentData = null;
  let selection = null;

  function signatureOf(data) {
    return (
      JSON.stringify(data.assets.map((a) => [a.id, a.workstation_id, a.map_x, a.map_y, a.health, a.user_id, a.status])) +
      data.stations.map((s) => s.id + ":" + s.x + "," + s.z).join(",")
    );
  }

  function buildStation(station, assets, occupant, showName = false) {
    const g = new THREE.Group();
    g.position.set(station.x, 0, station.z);
    g.rotation.y = station.rotation || 0;

    g.add(M("desk"));

    const primary =
      assets.find((a) => a.category === "Monitor") ||
      assets.find((a) => a.category === "Laptop") ||
      assets.find((a) => a.category === "Desktop");
    const health = primary?.health || null;
    const tint = health ? HEALTH[health] : null;

    const hasMonitor = assets.some((a) => a.category === "Monitor");
    const hasLaptop = assets.some((a) => a.category === "Laptop");
    const hasDesktop = assets.some((a) => a.category === "Desktop");

    if (hasMonitor) g.add(place(M("monitor", { tint, tintIntensity: 0.85 }), 0, 0.75, -0.22));
    if (hasLaptop) g.add(place(M("laptop", { tint, tintIntensity: 0.75 }), -0.38, 0.75, 0.05, 0.28));
    if (hasDesktop) g.add(place(M("tower"), 0.62, 0, 0.04, -0.18));
    if (!hasLaptop) {
      g.add(place(M("keyboard"), 0, 0.75, 0.2));
      g.add(place(M("mouse"), 0.32, 0.75, 0.18));
    }
    if (assets.some((a) => a.category === "Peripheral")) {
      g.add(place(M("headset"), 0.44, 0.75, -0.06, -0.5));
    }

    g.add(place(M("chair"), 0, 0, 0.74, Math.PI));

    if (station.id % 2 === 0) g.add(place(M("mug"), 0.55, 0.75, -0.22, 0.5));
    if (station.id % 3 === 0) g.add(place(M("paper"), -0.55, 0.75, 0.1, 0.18));
    if (station.id % 4 === 0) g.add(place(M("pen"), 0.5, 0.75, 0.02));
    if (station.id % 5 === 0) g.add(place(M("lamp"), -0.63, 0.75, -0.18, 0.7));
    if (station.id % 7 === 0) g.add(place(M("speaker"), 0.6, 0.75, -0.05));

    if (occupant) {
      const seated = buildSeatedPerson(DEPT_COLOR[occupant.department] || 0x8d9bab, occupant.id || 0);
      seated.position.set(0, 0, 0.74);
      // face the desk (people look down -Z), not away from it
      seated.rotation.y = 0;
      g.add(seated);

      // name plate floats above the partition line so it never sits on a monitor
      // or a whiteboard; one plate per person, at their first occupied desk
      if (showName) {
        const nameTag = labelSprite(occupant.name, { size: 32, color: "#eaf6ff" });
        nameTag.position.set(0, 2.3, 0.74);
        nameTag.scale.multiplyScalar(0.66);
        g.add(nameTag);
      }
    }

    const beaconColor = health ? HEALTH[health] : assets.length ? 0x4cc9f0 : 0x394653;
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x02080c, emissive: beaconColor, emissiveIntensity: 1.6 })
    );
    beacon.position.set(0.74, 0.8, -0.34);
    own(beacon);
    g.add(beacon);

    // subtle desk-edge light so occupied desks read from above
    const deskGlow = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.012, 0.02),
      new THREE.MeshStandardMaterial({
        color: 0x000000,
        emissive: beaconColor,
        emissiveIntensity: assets.length ? 0.35 : 0.06,
      })
    );
    deskGlow.position.set(0, 0.755, 0.38);
    own(deskGlow);
    g.add(deskGlow);

    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 1.9, 2.1),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.position.y = 0.8;
    hit.userData = { kind: "station", stationId: station.id, assets };
    own(hit);
    g.add(hit);
    pickables.push(hit);

    return g;
  }

  function buildLooseAsset(asset) {
    const g = new THREE.Group();
    g.position.set(asset.map_x, 0, asset.map_y);

    const key = LOOSE_MODEL[asset.category];
    let y = 0;

    if (["Laptop", "Tablet", "Monitor", "Peripheral", "Network", "Desktop"].includes(asset.category)) {
      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(0.34, 0.38, 0.12, 20),
        new THREE.MeshStandardMaterial({ color: 0x16212c, roughness: 0.5, metalness: 0.5 })
      );
      plinth.position.y = 0.06;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      own(plinth);
      g.add(plinth);
      y = 0.12;
    }

    const model = key ? M(key, { tint: asset.health ? HEALTH[asset.health] : null }) : null;
    if (model) {
      model.position.y = y;
      g.add(model);
    }

    if (asset.health) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 10, 8),
        new THREE.MeshStandardMaterial({
          color: 0x02080c,
          emissive: HEALTH[asset.health] || 0x4cc9f0,
          emissiveIntensity: 2.2,
        })
      );
      dot.position.set(0, y + (asset.category === "Server" ? 2.05 : 0.7), 0);
      own(dot);
      g.add(dot);
    }

    const tag = labelSprite(asset.asset_tag, { size: 30, color: "#cfeaff" });
    tag.position.set(0, y + (asset.category === "Server" ? 2.5 : 1.0), 0);
    tag.scale.multiplyScalar(0.82);
    g.add(tag);

    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 2.3, 1.5),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.position.y = 0.85;
    hit.userData = { kind: "asset", assetId: asset.id, asset };
    own(hit);
    g.add(hit);
    pickables.push(hit);

    return g;
  }

  function build(data) {
    currentData = data;
    const sig = signatureOf(data);
    if (sig === lastSignature) return;
    lastSignature = sig;

    disposeGroup(dynamicGroup);
    pickables.length = 0;
    stationIndex.clear();

    buildRooms(data.rooms);
    dynamicGroup.add(buildDecor(data.rooms, data.stations));

    const people = new Map(data.people.map((p) => [p.id, p]));
    const byStation = new Map();
    const loose = [];

    data.assets.forEach((a) => {
      if (a.workstation_id) {
        if (!byStation.has(a.workstation_id)) byStation.set(a.workstation_id, []);
        byStation.get(a.workstation_id).push(a);
      } else if (a.map_x != null && a.map_y != null) {
        loose.push(a);
      }
    });

    const namedPeople = new Set();
    data.stations.forEach((station) => {
      const assets = byStation.get(station.id) || [];
      const occupantId = assets.find((a) => a.user_id)?.user_id;
      const occupant = occupantId ? people.get(occupantId) : null;
      const showName = !!(occupant && !namedPeople.has(occupantId));
      if (occupant) namedPeople.add(occupantId);
      const g = buildStation(station, assets, occupant, showName);
      stationIndex.set(station.id, { group: g, assets, station });
      dynamicGroup.add(g);
    });

    loose.forEach((asset) => dynamicGroup.add(buildLooseAsset(asset)));

    if (selection) setSelected(selection);
  }

  /* ---------------- picking + placement ---------------- */
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let down = null;
  let pending = null;
  let hoverTick = 0;
  let hoverAt = null;

  function setPointer(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  function pickAt(clientX, clientY) {
    setPointer(clientX, clientY);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(pickables, false);
    return hits[0]?.object?.userData || null;
  }

  function groundAt(clientX, clientY) {
    setPointer(clientX, clientY);
    raycaster.setFromCamera(pointer, camera);
    const point = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(groundPlane, point)) return null;
    return { x: +point.x.toFixed(2), z: +point.z.toFixed(2) };
  }

  // a drop is only accepted on the plate, with a little slack for the kerb
  const PLAN_PAD = 0.4;
  function insidePlan(point) {
    return (
      !!point &&
      point.x >= planBox.min.x - PLAN_PAD &&
      point.x <= planBox.max.x + PLAN_PAD &&
      point.z >= planBox.min.z - PLAN_PAD &&
      point.z <= planBox.max.z + PLAN_PAD
    );
  }

  /* placement ghost */
  const ghostMat = new THREE.MeshBasicMaterial({
    color: 0x4cc9f0,
    transparent: true,
    opacity: 0.8,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ghost = new THREE.Group();
  const ghostRing = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.66, 40), ghostMat);
  ghostRing.rotation.x = -Math.PI / 2;
  const ghostDot = new THREE.Mesh(new THREE.CircleGeometry(0.11, 18), ghostMat);
  ghostDot.rotation.x = -Math.PI / 2;
  ghostDot.position.y = 0.002;
  ghost.add(ghostRing, ghostDot);
  ghost.position.y = 0.07;
  ghost.visible = false;
  own(ghost);
  scene.add(ghost);

  function moveGhost(point) {
    if (!point) {
      ghost.visible = false;
      return false;
    }
    const ok = insidePlan(point);
    ghost.visible = true;
    ghost.position.set(point.x, 0.07, point.z);
    ghostMat.color.set(ok ? 0x4cc9f0 : 0xf05252);
    return ok;
  }

  function hoverRingAt(sel) {
    const p = ringPosition(sel);
    if (!p) {
      hoverRing.visible = false;
      return;
    }
    hoverRing.position.set(p.x, 0.055, p.z);
    hoverRing.visible = true;
  }

  function applyHover() {
    hoverTick = 0;
    if (!hoverAt || down) return;
    if (pending) {
      moveGhost(groundAt(hoverAt.x, hoverAt.y));
      return;
    }
    const hit = pickAt(hoverAt.x, hoverAt.y);
    renderer.domElement.style.cursor = hit ? "pointer" : "grab";
    hoverRingAt(
      hit
        ? {
            stationId: hit.kind === "station" ? hit.stationId : null,
            assetId: hit.kind === "asset" ? hit.assetId : null,
          }
        : null
    );
  }

  const onPointerDown = (e) => {
    if (e.button > 0) return; // primary button or touch contact only
    down = { x: e.clientX, y: e.clientY, id: e.pointerId, t: performance.now() };
    try {
      renderer.domElement.setPointerCapture?.(e.pointerId);
    } catch {
      /* synthetic or already-released pointer: the threshold check still works */
    }
  };

  const onPointerUp = (e) => {
    const start = down;
    down = null;
    if (!start || start.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return; // that was an orbit
    if (performance.now() - start.t > 900) return; // long press, not a click

    if (pending) {
      const point = groundAt(e.clientX, e.clientY);
      if (!insidePlan(point)) {
        onRejectDrop?.("Place assets inside the floor plan");
        return;
      }
      onDropAsset?.(pending.id, point);
      return;
    }

    const hit = pickAt(e.clientX, e.clientY);
    if (hit?.kind === "station") {
      const station = stationIndex.get(hit.stationId)?.station;
      const sel = { kind: "station", station, assets: hit.assets, stationId: hit.stationId };
      onSelect?.(sel);
      setSelected(sel);
      return;
    }
    if (hit?.kind === "asset") {
      const sel = { kind: "asset", asset: hit.asset, assetId: hit.assetId };
      onSelect?.(sel);
      setSelected(sel);
      return;
    }
    onSelect?.(null);
    setSelected(null);
  };

  const onPointerCancel = () => {
    down = null;
  };

  const onPointerMove = (e) => {
    hoverAt = { x: e.clientX, y: e.clientY };
    if (hoverTick || down) return;
    hoverTick = requestAnimationFrame(applyHover);
  };

  const onPointerLeave = () => {
    hoverAt = null;
    hoverRing.visible = false;
    ghost.visible = false;
  };

  const onContextMenu = (e) => {
    if (!pending) return;
    e.preventDefault();
    onCancelPending?.();
  };

  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointerup", onPointerUp);
  renderer.domElement.addEventListener("pointercancel", onPointerCancel);
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerleave", onPointerLeave);
  renderer.domElement.addEventListener("contextmenu", onContextMenu);

  /* ---------------- selection ---------------- */
  function ringPosition(sel) {
    if (!sel) return null;
    if (sel.stationId) {
      const st = currentData?.stations.find((s) => s.id === sel.stationId);
      return st ? { x: st.x, z: st.z } : null;
    }
    const asset = sel.assetId ? currentData?.assets.find((a) => a.id === sel.assetId) : null;
    if (!asset) return null;
    if (asset.workstation_id) {
      const st = currentData?.stations.find((s) => s.id === asset.workstation_id);
      return st ? { x: st.x, z: st.z } : null;
    }
    if (asset.map_x != null) return { x: asset.map_x, z: asset.map_y };
    return null;
  }

  function setSelected(next) {
    selection = next;
    const p = ringPosition(next);
    if (!p) {
      selectionRing.visible = false;
      return;
    }
    selectionRing.position.set(p.x, 0.07, p.z);
    selectionRing.visible = true;
  }

  /* ---------------- resize + loop ---------------- */
  let lastW = 0;
  let lastH = 0;
  let resizeTick = 0;

  function applySize() {
    resizeTick = 0;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;

    // the observer fires on every sub-pixel change while a window or panel is
    // dragged; only reallocate render targets when the size really changed
    if (w !== lastW || h !== lastH) {
      lastW = w;
      lastH = h;
      renderer.setSize(w, h, false);
      composer.setSize(w, h); // resizes the bloom targets as part of the chain
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }

    if (!cameraFitted) {
      applyFit();
      cameraFitted = true;
    }
  }

  /** coalesce resize bursts into a single layout pass per frame */
  function resize() {
    if (resizeTick) return;
    // the very first layout runs synchronously: rAF is throttled in a hidden
    // tab, and waiting for it leaves the canvas at its 300x150 default
    if (!lastW) {
      applySize();
      return;
    }
    resizeTick = requestAnimationFrame(applySize);
  }

  // binary-search the orbit radius at which every plan corner (plus label height)
  // projects inside the viewport, so the plan fills the stage at any aspect ratio
  function computeFitRadius() {
    const points = [];
    for (const x of [planBox.min.x, planBox.max.x]) {
      for (const z of [planBox.min.z, planBox.max.z]) {
        // the floor corner (min.y), not the plan centre, is the lowest point on
        // screen — fitting to the centre let the near corner slip past the edge
        points.push(new THREE.Vector3(x, planBox.min.y, z), new THREE.Vector3(x, planBox.max.y, z));
      }
    }
    const dir = cameraDir.clone().normalize();
    const probe = new THREE.Vector3();
    const fitCam = camera.clone();
    let lo = 4;
    let hi = 160;

    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      fitCam.position.copy(dir).multiplyScalar(mid).add(planCenter);
      fitCam.lookAt(planCenter);
      fitCam.updateMatrixWorld();
      const fits = points.every((p) => {
        probe.copy(p).project(fitCam);
        return Math.abs(probe.x) < 0.96 && Math.abs(probe.y) < 0.93 && probe.z < 1;
      });
      if (fits) hi = mid;
      else lo = mid;
    }
    return Math.max(hi, 6);
  }

  let fitRadius = 30;

  function applyFit() {
    fitRadius = computeFitRadius();
    // the zoom range follows the fit, so neither limit crops or puts us in a wall
    controls.minDistance = fitRadius * 0.45;
    controls.maxDistance = fitRadius * 1.6;
    camera.position.copy(cameraDir).normalize().multiplyScalar(fitRadius).add(planCenter);
    controls.target.copy(planCenter);
    controls.update();
  }

  /* camera animation for reset / focus */
  let viewAnim = null;

  function animateView(target, radius, duration = 380) {
    const from = camera.position.clone().sub(controls.target);
    viewAnim = {
      fromT: controls.target.clone(),
      toT: target.clone(),
      fromDir: from.clone().normalize(),
      toDir: cameraDir.clone().normalize(),
      fromR: from.length(),
      toR: radius,
      start: performance.now(),
      duration,
    };
  }

  function stepViewAnim(now) {
    const t = Math.min(1, (now - viewAnim.start) / viewAnim.duration);
    const e = 1 - Math.pow(1 - t, 3);
    controls.target.lerpVectors(viewAnim.fromT, viewAnim.toT, e);
    const dir = viewAnim.fromDir.clone().lerp(viewAnim.toDir, e).normalize();
    const r = viewAnim.fromR + (viewAnim.toR - viewAnim.fromR) * e;
    camera.position.copy(dir).multiplyScalar(r).add(controls.target);
    if (t >= 1) viewAnim = null;
  }

  // any direct camera input wins over an in-flight reset/focus animation
  controls.addEventListener("start", () => {
    viewAnim = null;
  });

  // keep the orbit pivot over the plate so panning can't lose the scene
  function clampTarget() {
    if (viewAnim) return;
    const t = controls.target;
    const cx = THREE.MathUtils.clamp(t.x, planBox.min.x - 1, planBox.max.x + 1);
    const cy = THREE.MathUtils.clamp(t.y, 0.2, planBox.max.y + 1);
    const cz = THREE.MathUtils.clamp(t.z, planBox.min.z - 1, planBox.max.z + 1);
    if (cx === t.x && cy === t.y && cz === t.z) return;
    camera.position.x += cx - t.x;
    camera.position.y += cy - t.y;
    camera.position.z += cz - t.z;
    t.set(cx, cy, cz);
  }

  const ro = new ResizeObserver(() => resize());
  ro.observe(container);
  resize();

  let running = true;
  function frame(now) {
    if (!running) return;
    if (viewAnim) stepViewAnim(now ?? performance.now());
    controls.update();
    clampTarget();
    composer.render();
    requestAnimationFrame(frame);
  }
  frame();

  return {
    build,
    setSelected,
    resize,
    /** arm/disarm click-to-place: shows the ghost under the pointer */
    setPending(asset) {
      pending = asset || null;
      if (!pending) ghost.visible = false;
      renderer.domElement.style.cursor = pending ? "crosshair" : "grab";
    },
    /** follow an HTML5 drag with the ghost, so the drop point is visible */
    previewDrop(clientX, clientY) {
      moveGhost(groundAt(clientX, clientY));
    },
    clearPreview() {
      ghost.visible = false;
    },
    /** returns "ok" or "outside" so the caller can explain a refused drop */
    dropAt(assetId, clientX, clientY) {
      const point = groundAt(clientX, clientY);
      ghost.visible = false;
      if (!insidePlan(point)) return "outside";
      onDropAsset?.(assetId, point);
      return "ok";
    },
    resetView() {
      animateView(planCenter.clone(), computeFitRadius());
    },
    focus(stationId) {
      const st = currentData?.stations.find((s) => s.id === stationId);
      if (!st) return;
      animateView(new THREE.Vector3(st.x, 0.7, st.z), Math.max(fitRadius * 0.62, controls.minDistance + 0.5));
    },
    dispose() {
      running = false;
      if (resizeTick) cancelAnimationFrame(resizeTick);
      if (hoverTick) cancelAnimationFrame(hoverTick);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerCancel);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      renderer.domElement.removeEventListener("contextmenu", onContextMenu);
      controls.dispose();
      disposeGroup(dynamicGroup);
      disposeGroup(staticGroup);
      [glassMat, frameMat, railMat, ledMat].forEach((m) => m.dispose());
      selectionRing.geometry.dispose();
      selectionRing.material.dispose();
      hoverRing.geometry.dispose();
      hoverRing.material.dispose();
      scene.remove(ghost);
      disposeGroup(ghost);
      ground.geometry.dispose();
      ground.material.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
      composer.dispose();
      bloom.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
