import * as THREE from "three";

// 整圈路面只有一个包围球，镜子只看身后 200 米也会提交整圈。
// 地形开挖、顶点着色和世界变换完成后，仅给绘制重排索引。接地和胎印仍查原网格。
function tileSurface(mesh) {
  const source = mesh.geometry;
  if (!source?.index || source.index.count < 60000) return;
  source.computeBoundingBox();
  const { min, max } = source.boundingBox;
  const divisions = 8;
  const scale = divisions / Math.max(max.x - min.x, max.z - min.z);
  const { position } = source.attributes;
  const indices = source.index.array;
  const tiles = new Map();
  const keys = new Uint8Array(indices.length / 3);
  const point = new THREE.Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const x = Math.min(divisions - 1, Math.floor((position.getX(a) - min.x) * scale));
    const z = Math.min(divisions - 1, Math.floor((position.getZ(a) - min.z) * scale));
    const key = keys[i / 3] = z * divisions + x;
    let tile = tiles.get(key);
    if (!tile) {
      tile = { count: 0, box: new THREE.Box3() };
      tiles.set(key, tile);
    }
    tile.count += 3;
    // 跨格的面只归属一格，包围盒必须包含三个顶点。
    for (let j = i; j < i + 3; j++) tile.box.expandByPoint(point.fromBufferAttribute(position, indices[j]));
  }

  let offset = 0;
  const ranges = Array.from(tiles.values());
  for (const tile of ranges) {
    tile.box.applyMatrix4(mesh.matrixWorld);
    tile.group = { start: offset, count: tile.count, materialIndex: 0 };
    tile.cursor = offset;
    offset += tile.count;
  }
  const sorted = new indices.constructor(indices.length);
  for (let i = 0; i < indices.length; i += 3) {
    const tile = tiles.get(keys[i / 3]);
    sorted[tile.cursor++] = indices[i];
    sorted[tile.cursor++] = indices[i + 1];
    sorted[tile.cursor++] = indices[i + 2];
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(source.attributes)) geometry.setAttribute(name, attr);
  geometry.setIndex(new THREE.BufferAttribute(sorted, 1));
  mesh.geometry = geometry;
  mesh.material = [mesh.material]; // Three 按 groups 分段提交，所有段共用同一个材质。
  return { ranges, groups: geometry.groups };
}

// 主画面和后视镜各自按视锥筛选。合并连续区间，整片可见时仍只需一次绘制。
export function createSurfaceCuller(meshes) {
  const surfaces = meshes.map(tileSurface).filter(Boolean);
  const frustum = new THREE.Frustum(), projection = new THREE.Matrix4();
  return (_renderer, _scene, camera) => {
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { ranges, groups } of surfaces) {
      groups.length = 0;
      let run = null;
      for (const tile of ranges) {
        if (!frustum.intersectsBox(tile.box)) {
          run = null;
        } else if (run) {
          run.count += tile.count;
        } else {
          run = tile.group;
          run.count = tile.count;
          groups.push(run);
        }
      }
    }
  };
}
