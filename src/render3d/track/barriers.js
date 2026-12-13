import * as T from "three";
import { pitOpening } from "../../track/pitLane.js";
import { sampleGroundMeshY } from "./props.js";

export function fenceMap() {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 384;
  const c = cv.getContext("2d");
  c.strokeStyle = "#30353b";
  c.lineWidth = 1.18;
  for (let x = -384; x <= 896; x += 18) {
    c.moveTo(x, 0);
    c.lineTo(x + 384, 384);
    c.moveTo(x, 0);
    c.lineTo(x - 384, 384);
  }
  c.stroke();
  c.fillStyle = "#747c80";
  for (const y of [0, 48, 196, 376]) c.fillRect(0, y, 512, 4);
  const map = new T.CanvasTexture(cv);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = T.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

// 维修区自带指挥墙。同步留空常规护栏和广告板，避免横穿车库前通道。
export function inPitLane(ctx,side,s) {
  if (ctx.pit?.side !== side) return false;
  return pitOpening(ctx.pit,s);
}

// 用赛道边界连续拉伸钢梁与围网，UV 按真实弧长平铺，直线末端不回接。
export function buildBarriers(ctx, palette) {
  const { pts, nor, hw, N, isLinear, curvS, cumDist, kerbFlag, LAP_LENGTH } = ctx;
  const group = new T.Group();
  const cv = document.createElement("canvas");
  cv.width = 512; cv.height = 128;
  const c = cv.getContext("2d");
  const gradient = c.createLinearGradient(0,0,0,128);
  for (let j = 0; j < 3; j++) {
    for (const [t,col] of [[0,"#484e53"],[0.13,"#d5d8d7"],[0.52,"#9ca3a6"],[0.91,"#676f71"]]) {
      gradient.addColorStop((j+t)/3,col);
    }
  }
  c.fillStyle = gradient;
  c.fillRect(0,0,512,128);
  for (let i = 0; i < 512; i += 256) {
    c.fillStyle = "#4a5055";
    c.fillRect(i,0,2,128);
    for (let y = 17; y < 128; y += 42) c.fillRect(i+8,y,4,4);
  }
  const railMap = new T.CanvasTexture(cv);
  railMap.wrapS = T.RepeatWrapping;
  railMap.colorSpace = T.SRGBColorSpace;
  railMap.anisotropy = 4;
  const rail = new T.MeshLambertMaterial({ map:railMap, side:T.DoubleSide });
  const wall = new T.MeshLambertMaterial({ side:T.DoubleSide, vertexColors:true });
  const wire = new T.MeshBasicMaterial({ map:fenceMap(), transparent:true, depthWrite:false, side:T.DoubleSide });
  wire.forceSinglePass = true;
  const posts = [], transform = new T.Object3D();
  const colors = palette.map(hex => new T.Color(hex));
  const layers = new Map();
  for (const side of [-1,1]) {
    const line = pts.map((p,i) => {
      const off = side * (hw[i]+8);
      const x = p.x + nor[i].x*off, z = p.y + nor[i].y*off;
      return new T.Vector3(x,sampleGroundMeshY(x,z),z);
    });
    let len = 0, next = 0;
    for (let i = 0; i < (isLinear ? N-1 : N); i++) {
      const a = line[i], b = line[(i+1)%N], end = len + a.distanceTo(b);
      const s = cumDist[i];
      if (inPitLane(ctx,side,s)) {
        len=end;
        next=end;
        continue;
      }
      const corner = side*curvS[i] < -0.0032 && kerbFlag[i];
      const oval = ctx.opts.oval;
      const fenced = !isLinear || s < 400 || Math.abs(s-LAP_LENGTH)<200;
      function strip(mat, lo, hi, period, tint) {
        if (!layers.has(mat)) layers.set(mat,{pos:[],uv:[],colors:[]});
        const layer = layers.get(mat);
        for (const k of [0,1,2,2,1,3]) {
          const p = k<2 ? a : b;
          layer.pos.push(p.x,p.y+(k%2 ? hi : lo),p.z);
          layer.uv.push((k<2 ? len : end)/period,k%2);
          if (tint) {
            const light = k%2 ? 1 : 0.54;
            layer.colors.push(tint.r*light,tint.g*light,tint.b*light);
          }
        }
      }
      if (corner || oval) strip(wall,-0.42,1.08,6,colors[Math.floor(len/13)%colors.length]);
      else strip(rail,-0.18,1.08,7);
      if (fenced) strip(wire,1.08,3.85,4);
      for (; next < end; next += 5) {
        if (!fenced) continue;
        transform.position.lerpVectors(a,b,(next-len)/(end-len));
        transform.position.y += 2.42;
        transform.rotation.y = -Math.atan2(b.z-a.z,b.x-a.x);
        transform.updateMatrix();
        posts.push(transform.matrix.clone());
      }
      len = end;
    }
  }
  for (const [mat, data] of layers) {
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(data.pos,3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(data.uv,2));
    if (data.colors.length) geo.setAttribute("color", new T.Float32BufferAttribute(data.colors,3));
    geo.computeVertexNormals();
    const panel = new T.Mesh(geo, mat);
    panel.receiveShadow = mat !== wire;
    group.add(panel);
  }
  const mesh = new T.InstancedMesh(new T.BoxGeometry(0.095,2.9,0.095),
    new T.MeshLambertMaterial({color:0x687478}), posts.length);
  posts.forEach((m,i)=>mesh.setMatrixAt(i,m));
  group.add(mesh);
  return group;
}
