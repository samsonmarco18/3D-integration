/**
 * Inspect GLB files: node names, triangle counts and world-space bounds.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";

const dir = "LowPolyOfficeTechPack_v1.0/GLB";

function parseGLB(buf) {
  const dv = new DataView(buf);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  return json;
}

function nodeMatrix(n) {
  // column-major 4x4 from TRS (ignoring rotation for a size estimate)
  const s = n.scale || [1, 1, 1];
  const t = n.translation || [0, 0, 0];
  return { sx: s[0], sy: s[1], sz: s[2], tx: t[0], ty: t[1], tz: t[2] };
}

for (const file of readdirSync(dir).filter((f) => f.endsWith(".glb")).sort()) {
  const buf = await Bun.file(join(dir, file)).arrayBuffer();
  const g = parseGLB(buf);
  const boxes = [];

  const meshBounds = (meshIndex) => {
    const mesh = g.meshes[meshIndex];
    let min = [Infinity, Infinity, Infinity];
    let max = [-Infinity, -Infinity, -Infinity];
    for (const prim of mesh.primitives) {
      const acc = g.accessors[prim.attributes.POSITION];
      if (!acc?.min) continue;
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], acc.min[i]);
        max[i] = Math.max(max[i], acc.max[i]);
      }
    }
    return { min, max };
  };

  const walk = (idx, parent) => {
    const n = g.nodes[idx];
    const m = nodeMatrix(n);
    const scale = [
      parent.sx * m.sx,
      parent.sy * m.sy,
      parent.sz * m.sz,
    ];
    const offset = [
      parent.tx + m.tx * parent.sx,
      parent.ty + m.ty * parent.sy,
      parent.tz + m.tz * parent.sz,
    ];
    if (n.mesh != null) {
      const b = meshBounds(n.mesh);
      boxes.push({
        min: b.min.map((v, i) => v * scale[i] + offset[i]),
        max: b.max.map((v, i) => v * scale[i] + offset[i]),
      });
    }
    for (const c of n.children || []) walk(c, { sx: scale[0], sy: scale[1], sz: scale[2], tx: offset[0], ty: offset[1], tz: offset[2] });
  };

  for (const scene of g.scenes || []) {
    for (const idx of scene.nodes || []) walk(idx, { sx: 1, sy: 1, sz: 1, tx: 0, ty: 0, tz: 0 });
  }

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], b.min[i]);
      max[i] = Math.max(max[i], b.max[i]);
    }
  }
  const tris = (g.meshes || []).reduce(
    (sum, m) => sum + m.primitives.reduce((s, p) => s + (p.indices != null ? g.accessors[p.indices].count / 3 : 0), 0),
    0
  );
  const size = min[0] === Infinity ? [0, 0, 0] : max.map((v, i) => +(v - min[i]).toFixed(3));
  console.log(
    file.padEnd(24),
    "nodes:", String(g.nodes?.length || 0).padStart(3),
    "tris:", String(Math.round(tris)).padStart(5),
    "size(xyz):", size,
    "min:", min.map((v) => +v.toFixed(2)),
    "names:", (g.nodes || []).map((n) => n.name).filter(Boolean).slice(0, 3).join(" | ")
  );
}
