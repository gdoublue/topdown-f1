// node --test scripts/surface-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import * as G from "../src/track/geometry.js";
import { TRACKS } from "../src/track/tracks.js";
import { kerbAt, surfaceAt, RUNOFF, KERB_WIDTH } from "../src/track/surface.js";
import { pitOpening } from "../src/track/pitLane.js";
import { nearestIndex } from "../src/car/physics.js";
import { addSkid, clearEffects, skids } from "../src/game/effects.js";
import { projectSkid } from "../src/render3d/skidProjection.js";
import { asphaltGeometry, buildKerbs, kerbLiftAt, prepareGroundSampler } from "../src/render3d/track/props.js";
import { kerbGeometry } from "../src/render3d/track/kerbs.js";
import { createSurfaceCuller } from "../src/render3d/track/surfaceTiles.js";
import { asphaltTextures, ASPHALT_TILE, WEAR_SPAN } from "../src/render3d/track/shared.js";
import { astraPlan, sample } from "../src/game/astraLine.js";

const circuits = ["shanghai", "spa", "silverstone", "monza", "redbullring"];
const close = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) < tolerance, a + " ≠ " + b);

test("地面分区不丢面、不重复，镜面裁剪后主视角仍能绘制完整路面", () => {
  const source = new THREE.PlaneGeometry(160, 160, 128, 128).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(source, new THREE.MeshBasicMaterial());
  mesh.position.set(200, 0, 300);
  mesh.updateMatrixWorld();
  const cull = createSurfaceCuller([mesh, new THREE.Group()]);
  const { groups, index, attributes } = mesh.geometry;
  assert.equal(attributes.position, source.attributes.position);
  assert.equal(attributes.uv, source.attributes.uv);
  const faces = (array, start, count, dest) => {
    for (let i = start; i < start + count; i += 3) dest.add(array[i] + "," + array[i + 1] + "," + array[i + 2]);
  };
  const expected = new Set();
  faces(source.index.array, 0, source.index.count, expected);
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 200);
  camera.rotation.x = -Math.PI / 2;
  function view(x, zoom) {
    camera.position.set(x, 100, 300);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    cull(null, null, camera);
    const visible = new Set();
    for (const group of groups) faces(index.array, group.start, group.count, visible);
    assert.equal(visible.size * 3, groups.reduce((n, g) => n + g.count, 0));
    return visible;
  }
  assert.deepEqual(view(200, 1), expected);
  assert.equal(groups.length, 1);
  const partial = view(200, 4);
  assert.ok(partial.size > 0 && partial.size < expected.size);
  // 视野内所有顶点所在的三角形都必须保留，包括跨分区边界的面。
  const pos = attributes.position, ids = source.index.array;
  for (let i = 0; i < ids.length; i++) {
    if (Math.abs(pos.getX(ids[i])) > 25 || Math.abs(pos.getZ(ids[i])) > 25) continue;
    const a = i - i % 3;
    assert.ok(partial.has(ids[a] + "," + ids[a + 1] + "," + ids[a + 2]));
  }
  assert.equal(view(500, 1).size, 0);
  assert.deepEqual(view(200, 1), expected);
  assert.equal(groups.length, 1);
});

function edge(i, side, beyond, along = 0) {
  const off = (G.hw[i] + beyond) * side;
  return {
    x: G.pts[i].x + G.nor[i].x * off + G.tan[i].x * along,
    y: G.pts[i].y + G.nor[i].y * off + G.tan[i].y * along,
  };
}

test("实景赛道按里程变坡，过起点也连续，路面两侧高差与物理采样一致", () => {
  for (const id of circuits) {
    G.switchTrack(id);
    let steepLength = 0;
    for (let i = 0; i < G.N; i++) {
      const s = G.cumDist[i], ds = G.cumDist[i + 1] - s;
      const slope = (G.roadElev(i, G.hw[i]) - G.roadElev(i, -G.hw[i])) / (2 * G.hw[i]);
      close(slope, G.roadAt(s).bank);
      assert.ok(Math.abs(slope - G.bank[(i + 1) % G.N]) < 0.001 * ds, id);
      if (Math.abs(slope) > 0.10) steepLength += ds;
      assert.ok(Math.abs(slope) <= (id === "shanghai" ? 0.12 : 0.03), id);
    }
    if (id === "shanghai") {
      for (const m of [1610, 4837]) close(G.roadAt(m).bank, -0.025);
      close(G.roadAt(3500).bank, -0.12, 0.0001);
      assert.ok(steepLength > 0 && steepLength < 150);
    } else assert.equal(steepLength, 0);
  }
  G.switchTrack("stadiumring");
  assert.ok(G.bank.some(b => Math.abs(b) > 0.16));
  G.switchTrack("dragstrip");
  assert.ok(G.bank.every(b => !b));
});

test("路肩分侧、区分出口与弯心，避开维修区开口", () => {
  for (const id of circuits) {
    G.switchTrack(id);
    const { side } = G.pitLane;
    for (let i = 0; i < G.N; i++) {
      if (pitOpening(G.pitLane, G.cumDist[i])) assert.ok(!kerbAt(i, side));
    }
    const geo = kerbGeometry();
    assert.ok(geo.index.count > 0);
    for (const attr of Object.values(geo.attributes)) assert.ok(attr.array.every(Number.isFinite), id);
    const n = geo.attributes.normal;
    for (let i = 0; i < n.count; i++) assert.ok(n.getY(i) > 0, id);
  }
  G.switchTrack("shanghai");
  const i = G.indexAtDistance(1610);
  const at = ({ x, y }) => surfaceAt(nearestIndex(x, y, i), x, y);
  assert.deepEqual(kerbAt(i, 1), { kind: "combo", line: "blue" });
  assert.equal(kerbAt(G.indexAtDistance(918), -1).kind, "low");
  assert.equal(kerbAt(G.indexAtDistance(1680), -1).kind, "flat");
  assert.equal(at(edge(i, 1, -0.2)), 0);
  assert.equal(at(edge(i, 1, 0.7)), 1);
  assert.equal(at(edge(i, -1, 0.7)), RUNOFF);
  assert.equal(at(edge(i, 1, KERB_WIDTH + 0.2)), RUNOFF);
});

test("同一路肩肋面的车轮接地点与胎印顶点均落在可见三角形上", () => {
  G.switchTrack("shanghai");
  prepareGroundSampler();
  const mesh = buildKerbs();
  const i = G.indexAtDistance(1610);
  const road = G.roadElev(i, G.hw[i] + 1.29);
  const p = edge(i, 1, 1.29);
  const ray = new THREE.Raycaster();
  ray.ray.direction.set(0, -1, 0);
  function height(x, z) {
    ray.ray.origin.set(x, 50, z);
    return ray.intersectObject(mesh)[0].point.y;
  }
  const lift = kerbLiftAt(p.x, p.y, road);
  assert.ok(lift > 0.04 && lift < 0.075);
  close(road + 0.05 + lift, height(p.x, p.y));
  clearEffects();
  addSkid(edge(i, 1, 1.29, -0.8), edge(i, 1, 1.29, 0.8), 0.9, 0.25, road);
  let count = 0;
  projectSkid(skids[0], (x, y, z) => {
    close(y, height(x, z), 0.0001);
    count++;
  });
  assert.ok(count > 6);
  prepareGroundSampler();
  assert.equal(kerbLiftAt(p.x, p.y, road), 0);
});

test("沥青没有平铺的纵向黑缝，静态积胶没有固定轮距的双线", () => {
  const { map, roughnessMap } = asphaltTextures();
  function mean(texture, dx) {
    const { data, width, height } = texture.image;
    const col = Math.round(width / 2 + dx);
    let sum = 0;
    for (let y = 0; y < height; y++) sum += data[4 * (y * width + col)];
    return sum / height;
  }
  close(mean(map, 0), (mean(map, -16) + mean(map, 16)) / 2, 2);
  for (const side of [-1, 1]) {
    const wheel = side * 0.81 * roughnessMap.image.width / WEAR_SPAN;
    close(mean(roughnessMap, wheel), mean(roughnessMap, 0), 7);
  }
});

test("所有赛道的沥青顶点颜色有效，保留积胶和路肩扬尘的明暗变化", () => {
  for (const { id } of TRACKS) {
    G.switchTrack(id);
    const geo = asphaltGeometry();
    const { color, position } = geo.attributes;
    assert.equal(color.count, position.count, id);
    assert.ok(color.array.every(v => Number.isFinite(v) && v > 0), id);
    assert.ok(color.array.some(v => v < 1) && color.array.some(v => v > 1), id);
    geo.dispose();
  }
});

test("铺装按米平铺，积胶独立跟随赛车线，两组纹理过线闭合", () => {
  G.switchTrack("shanghai");
  const { uv, uv1 } = asphaltGeometry().attributes;
  const plan = astraPlan(G.pts[0]), stride = uv.count / (G.N + 1);
  for (const i of [0, G.indexAtDistance(1610), G.indexAtDistance(3500), G.indexAtDistance(4837)]) {
    close(uv.getX(i * stride) * ASPHALT_TILE, -G.hw[i]);
    close((uv1.getX(i * stride) - 0.5) * WEAR_SPAN, G.hw[i] - sample(plan, G.cumDist[i]).lat);
  }
  for (const attr of [uv, uv1]) {
    const turns = attr.getY(G.N * stride) - attr.getY(0);
    close(turns, Math.round(turns));
    close(attr.getX(0), attr.getX(G.N * stride));
  }
});
