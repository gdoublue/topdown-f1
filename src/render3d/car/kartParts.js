// 卡丁车的彩绘零件。同一刚体上的颜色写入顶点，按表面材质合并绘制。
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeBucket, loftRings, _up } from "./shared.js";

export const blue = 0x0074e5, deep = 0x005cce, gold = 0xffdf00, ivory = 0xfffbf5;
export const ink = 0x121521, slate = 0x384052, silver = 0xa8b7c6;
export const sides = [-1, 1];
export const halfPi = Math.PI / 2;

export class Parts {
  pieces = [];

  add(color, geo, pos, rotation) {
    if (rotation) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    if (pos) geo.translate(...pos);
    const rgb = new THREE.Color(color);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.pieces.push(geo);
  }

  box(color, size, pos, radius = 0, rotation) {
    const g = radius ? new RoundedBoxGeometry(...size, 1, radius) : new THREE.BoxGeometry(...size);
    this.add(color, g, pos, rotation);
  }

  oval(color, radii, pos, rotation) {
    this.add(color, new THREE.SphereGeometry(1, 18, 12).scale(...radii), pos, rotation);
  }

  disc(color, r, depth, pos, rotation = [halfPi, 0, 0], segments = 32) {
    this.add(color, new THREE.CylinderGeometry(r, r, depth, segments), pos, rotation);
  }

  ring(color, r, tube, pos, rotation, arc = Math.PI * 2) {
    const segments = Math.ceil(36 * arc / (2 * Math.PI));
    this.add(color, new THREE.TorusGeometry(r, tube, 7, segments, arc), pos, rotation);
  }

  bar(color, a, b, radius, endRadius = radius) {
    const start = new THREE.Vector3(...a);
    const axis = new THREE.Vector3(...b).sub(start);
    const geo = new THREE.CylinderGeometry(endRadius, radius, axis.length(), 12);
    const mid = start.addScaledVector(axis, .5);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, axis.normalize()));
    this.add(color, geo, mid.toArray());
  }

  tube(color, path, radius, closed = false) {
    const curve = new THREE.CatmullRomCurve3(path.map(p => new THREE.Vector3(...p)), closed);
    this.add(color, new THREE.TubeGeometry(curve, path.length * (closed ? 2 : 4), radius, 8, closed));
  }

  // 各截面给出中心和三个轴上的半径，沿唯一的零半径轴放样。
  shell(color, rings, exponent = .62, segments = 24) {
    const pow = n => Math.sign(n) * Math.abs(n) ** exponent;
    const path = rings.map(([x, y, z, rx, ry, rz]) => Array.from({ length: segments }, (_, i) => {
      const a = i * 2 * Math.PI / segments, s = pow(Math.sin(a)), c = pow(Math.cos(a));
      return [x + rx * c, y + ry * (rx ? s : c), z + rz * s];
    }));
    this.add(color, loftRings(path, true, true, true));
  }

  // 在 XY 平面上勾勒轮廓并沿 Z 挤出，边缘留少量倒角。
  panel(color, path, z, depth, bevel = .005) {
    const shape = new THREE.Shape(path.map(p => new THREE.Vector2(...p)));
    this.add(color, new THREE.ExtrudeGeometry(shape, {
      depth, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
    }), [0, 0, z - depth / 2]);
  }

  finish() {
    return mergeBucket(this.pieces);
  }
}

// 以局部 UV 定义曲面，印花直接随车壳或帽檐的弧度弯曲。
export function surface(cols, rows, sample, flip = false) {
  const geo = new THREE.PlaneGeometry(1, 1, cols, rows);
  const { position, uv } = geo.attributes;
  for (let i = 0; i < position.count; i++) {
    position.setXYZ(i, ...sample(uv.getX(i), uv.getY(i)));
  }
  if (flip) {
    const ix = geo.index.array;
    for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 2]] = [ix[i + 2], ix[i]];
  }
  geo.computeVertexNormals();
  return geo;
}

export function printMap(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function mount(parent, geometry, material) {
  const part = new THREE.Mesh(geometry, material);
  part.castShadow = true;
  parent.add(part);
  return part;
}
