import * as T from "three";
import { buildCircuitGrandstands, buildCircuitPitComplex, buildTrackOverpassBridge } from "../sceneryKit.js";
import { buildBarriers } from "../barriers.js";
import { plantCircuit } from "../forest.js";
import { canvas } from "../vegetation.js";

// 距离牌与风向袋沿计时区成对布置，冲线后的巡航缓冲区使用蓝色退场标记。
function markers(ctx) {
  const { group, pts, indexAtDistance, LAP_LENGTH, N, cumDist } = ctx;
  const pole = new T.CylinderGeometry(0.062,0.12,7.5,8);
  const metal = new T.MeshLambertMaterial({color:0x6e797e});
  const cloth = canvas(128);
  for (let j = 0; j < 5; j++) {
    cloth.fillStyle = j % 2 ? "#faf8ed" : "#e65019";
    cloth.fillRect(0,j*26,128,26);
  }
  const tex = new T.CanvasTexture(cloth.canvas);
  tex.colorSpace = T.SRGBColorSpace;
  const fabric = new T.MeshLambertMaterial({map:tex,side:T.DoubleSide});
  const cone = new T.CylinderGeometry(0.16,0.45,3.8,10,1,true);
  const board = new T.PlaneGeometry(3.6,2.45);
  for (let s = 500; s < cumDist[N-1]; s += 500) {
    const p = pts[indexAtDistance(s)];
    const side = (s%1000) ? 1 : -1;
    const mast = new T.Mesh(pole,metal);
    mast.position.set(p.x,3.74,p.y+side*30);
    group.add(mast);
    const sock = new T.Mesh(cone,fabric);
    sock.position.set(p.x+1.82,6.95,p.y+side*30);
    sock.rotation.z = -1.78;
    group.add(sock);

    const c = canvas(256);
    c.fillStyle = s <= LAP_LENGTH ? "#006659" : "#18436a";
    c.fillRect(0,0,256,256);
    c.strokeStyle = c.fillStyle = "white";
    c.lineWidth = 7;
    c.strokeRect(10,10,236,236);
    c.font = "bold 98px Arial";
    c.textAlign = "center";
    c.fillText((s/1000).toFixed(1),128,125);
    c.font = "bold 56px Arial";
    c.fillText("KM",128,205);
    const map = new T.CanvasTexture(c.canvas);
    map.colorSpace = T.SRGBColorSpace;
    const sign = new T.Mesh(board,new T.MeshBasicMaterial({map}));
    sign.position.set(p.x,1.32,p.y+side*23);
    sign.rotation.y = -Math.PI/2;
    group.add(sign);
  }
}

export default {
  id: "dragstrip",
  options: {
    cloudCover: 0.46, sunElevation: 63, sunAzimuth: 152, fogRange: [42, 940],
    weather: { scale: 1.12, gray: 0.04, wind: 1.7, zenith: 0x197fc5, horizon: 0xb7dfea, glow: 0xfff4d9, sun: 0xfff4db },
    customTrees:true, customGrandstands:true, customPit:true, customBoards:true, customGuardrails:true,
  },
  decorate(ctx) {
    const { group } = ctx;
    group.add(buildCircuitPitComplex(ctx, { gpTitle:"QIONGHAI", accentColor:0x16837d }));
    group.add(buildBarriers(ctx,[0x006659,0xf5e9cd]));
    group.add(buildCircuitGrandstands(ctx, [60,150,5900,6010].map(s=>({s,side:-1,len:84})),{
      seatPalette:["#287b7e","#e2ebdf","#f29343"], accentColor:0x157d77,
    }));
    for (const s of [1000,2000,3000,4000,5000,ctx.LAP_LENGTH]) {
      const finish = s === ctx.LAP_LENGTH;
      group.add(buildTrackOverpassBridge(ctx,s,{
        title:finish ? "FINISH" : (s/1000)+" KM",
        subtitle:"QIONGHAI   /   SPRINT CIRCUIT", bg:finish ? "#b43722" : "#07575d", accent:"#ffb547",
      }));
    }
    markers(ctx);

    // 两侧虚线标出高速测试走廊，留足中央多车发车空间。
    const lines = [];
    for (let s = 90; s < ctx.cumDist[ctx.N-1]-6; s += 16) {
      const p = ctx.pts[ctx.indexAtDistance(s)];
      for (const side of [-1,1]) lines.push(new T.Matrix4().makeTranslation(p.x,0.057,p.y+side*11.8));
    }
    const dashes = new T.InstancedMesh(new T.PlaneGeometry(6,0.19).rotateX(-Math.PI/2),
      new T.MeshLambertMaterial({color:0xe9e7de,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2}),lines.length);
    lines.forEach((m,i)=>dashes.setMatrixAt(i,m));
    group.add(dashes);
    plantCircuit(ctx, {
      seed: 572, grass: [103,119,60], tint: 0xf4ffdf, palm: true,
      spacing: 56, min: 40, spread: 61, count: 13, height: 13,
    });
  },
};
