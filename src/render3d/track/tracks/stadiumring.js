import * as T from "three";
import { buildCircuitPitComplex, buildTrackOverpassBridge } from "../sceneryKit.js";
import { buildingParts } from "../buildingParts.js";
import { emptySeats } from "../grandstands.js";
import { sampleGroundMeshY } from "../props.js";
import { buildBarriers } from "../barriers.js";
import { plantCircuit } from "../forest.js";
import { canvas, randomStream } from "../vegetation.js";

function instances(group, geometry, mat, transforms) {
  const mesh = new T.InstancedMesh(geometry,mat,transforms.length);
  transforms.forEach((m,i)=>mesh.setMatrixAt(i,m));
  group.add(mesh);
}

// 弯道看台的每排座基和椅背都沿法线展开，使用实际排长确定座宽。
// 按约 160 米一段裁剪，避免赛道另一侧看不见的排椅也提交绘制。
function bowl(ctx, heights, open) {
  const seatMat = new T.MeshLambertMaterial({
    map:emptySeats(), vertexColors:true, side:T.DoubleSide, emissive:0x0b0c11,
  });
  const concrete = new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  const palette = [0x1f4d7a,0x2b638b,0x9c4926,0x772e22,0x284e76,0x26647b].map(x=>new T.Color(x));
  const stair = new T.Color(0xabb2bc), base = new T.Color(0x515d68), edge = new T.Color(0xdcdddb);
  const frame = buildingParts(ctx.group);
  const { pts, nor, N } = ctx;
  for (let start=0;start<N;start+=32) {
    const surfaces = new Map();
    for (let i=start;i<Math.min(N,start+32);i++) {
      if (!open[i]) continue;
      const j=(i+1)%N;
      const point = (k,z,h)=>[pts[k].x-nor[k].x*z,heights[k]+h,pts[k].y-nor[k].y*z];
      function quad(mat,col,a,b,c,d,repeat=1) {
        if (!surfaces.has(mat)) surfaces.set(mat,{pos:[],uv:[],colors:[],indices:[]});
        const data=surfaces.get(mat), n=data.pos.length/3;
        data.pos.push(...a,...b,...c,...d);
        data.uv.push(0,0,repeat,0,repeat,1,0,1);
        for (let k=0;k<4;k++) data.colors.push(col.r,col.g,col.b);
        data.indices.push(n,n+1,n+3,n+1,n+2,n+3);
      }
      for (const [depth,y,width,rise,rows] of [[23,2.2,11,7.1,14],[34,11.2,14,8.9,18]]) {
        const dz=width/rows, dy=rise/rows;
        const aisle = i%4===0;
        for (let k=0;k<rows;k++) {
          const z=depth+k*dz, h=y+k*dy;
          const left=point(i,z,h),right=point(j,z,h);
          const endL=point(i,z+dz,h),endR=point(j,z+dz,h);
          const u=aisle ? 0.34 : 0;
          const mix = (a,b)=>a.map((v,l)=>v+(b[l]-v)*u);
          quad(concrete,base,mix(left,right),right,endR,mix(endL,endR));
          quad(concrete,base,endL,endR,point(j,z+dz,h+dy),point(i,z+dz,h+dy));
          const col=k===2 || k===rows-3 ? edge : palette[Math.floor(i/4)%6];
          const front=point(i,z+0.21,h+0.08),back=point(i,z+0.61,h+0.63);
          const other=point(j,z+0.21,h+0.08);
          const seats=Math.round((1-u)*Math.hypot(front[0]-other[0],front[2]-other[2])/0.51);
          quad(seatMat,col,mix(front,other),other,point(j,z+0.61,h+0.63),mix(back,point(j,z+0.61,h+0.63)),seats);
          if (aisle) {
            quad(concrete,stair,left,mix(left,right),mix(endL,endR),endL);
            if (k%3===0 && k>0) frame.beam(0xa9b4bd,left,point(i,z,h+0.96),0.075);
          }
        }
        if (aisle) {
          frame.beam(0xc3d1d3,point(i,depth,y+0.94),point(i,depth+width,y+rise+0.94),0.072);
          frame.beam(0x9fadb1,point(i,depth,y),point(i,depth,y+0.93),0.095);
        }
      }
    }
    for (const [mat,data] of surfaces) {
      const g=new T.BufferGeometry();
      g.setAttribute("position",new T.Float32BufferAttribute(data.pos,3));
      g.setAttribute("color",new T.Float32BufferAttribute(data.colors,3));
      g.setAttribute("uv",new T.Float32BufferAttribute(data.uv,2));
      g.setIndex(data.indices);
      g.computeVertexNormals();
      const mesh=new T.Mesh(g,mat);
      mesh.receiveShadow=true;
      ctx.group.add(mesh);
    }
  }
  frame.finish();
}

// 两层弧形看台沿实际赛道法线扫掠，按入口和两端空隙分段。
function arena(ctx) {
  const { pts, nor, cumDist, N, group, indexAtDistance } = ctx;
  const open = new Uint8Array(N);
  const shell = new T.MeshLambertMaterial({color:0x788399,side:T.DoubleSide});
  const led = new T.MeshBasicMaterial({color:0x66e7ff,side:T.DoubleSide,toneMapped:false});
  const trim = new T.MeshBasicMaterial({color:0xff7348,side:T.DoubleSide,toneMapped:false});
  const strips = new Map();
  const roofs = [];
  const rows = pts.map((p,i)=>{
    const x = p.x - nor[i].x*34, z = p.y - nor[i].y*34;
    return sampleGroundMeshY(x,z);
  });
  for (let i = 0; i < N; i++) {
    const s = cumDist[i];
    if ((s>560 && s<1060) || (s>1640 && s<2270) || (s>3030 && s<3460) || (s>4050 && s<4380)) continue;
    open[i]=1;
    if (i%4===0) roofs.push(i);
    function band(mat,d1,y1,d2,y2) {
      if (!strips.has(mat)) strips.set(mat,{pos:[],uv:[]});
      const data = strips.get(mat);
      for (const k of [0,1,2,2,1,3]) {
        const j = k<2 ? i : (i+1)%N, d = k%2 ? d2 : d1;
        data.pos.push(pts[j].x-nor[j].x*d, rows[j]+(k%2 ? y2 : y1), pts[j].y-nor[j].y*d);
        data.uv.push(cumDist[k<2 ? i : i+1]/44,k%2);
      }
    }
    band(shell,23,-4,23,2.2);
    band(trim,22.95,1.65,22.95,2.24);

    band(shell,34,9.3,34,11.2);
    band(led,33.96,10.25,33.96,10.73);

    band(shell,48,-3,48,23.2);
    band(shell,49,23,28,24.7);
    band(shell,28,24.7,28,25.7);
    band(led,27.94,24.55,27.94,25.02);
  }
  bowl(ctx,rows,open);
  for (const [mat,data] of strips) {
    const geo = new T.BufferGeometry();
    geo.setAttribute("position",new T.Float32BufferAttribute(data.pos,3));
    geo.setAttribute("uv",new T.Float32BufferAttribute(data.uv,2));
    geo.computeVertexNormals();
    group.add(new T.Mesh(geo,mat));
  }

  const metal = new T.MeshLambertMaterial({color:0x596580});
  const heads = [], poles = [], lamps = [], halos = [], beams = [];
  const t = new T.Object3D();
  const framing = buildingParts(group);
  for (const i of roofs) {
    const n = nor[i];
    t.position.set(pts[i].x-n.x*38,rows[i]+23.4,pts[i].y-n.y*38);
    t.rotation.set(0,Math.atan2(n.x,n.y),0);
    t.rotateX(-0.08);
    t.updateMatrix();
    beams.push(t.matrix.clone());
    const anchor = (d,h)=>[pts[i].x-n.x*d,rows[i]+h,pts[i].y-n.y*d];
    framing.beam(0x56657b,anchor(48,0),anchor(48,23.1),0.56);
    framing.beam(0x394860,anchor(48,20.8),anchor(28.2,24),0.22);
    for (let k=0;k<6;k++) {
      const d=28.2+k*3.3;
      const apex=anchor(d+1.65,24.32-k*0.26);
      framing.beam(0x626f82,anchor(d,24-k*0.53),apex,0.13);
      framing.beam(0x626f82,apex,anchor(d+3.3,24-(k+1)*0.53),0.13);
    }
    const j=(i+2)%N;
    if (open[j]) {
      const n2=nor[j];
      framing.beam(0xfff3de,anchor(29.6,23.92),[pts[j].x-n2.x*29.6,rows[j]+23.92,pts[j].y-n2.y*29.6],0.13);
    }
  }
  framing.finish();
  instances(group,new T.BoxGeometry(0.32,0.93,21),metal,beams);
  t.rotation.set(0,0,0);
  for (let s = 25; s < ctx.LAP_LENGTH; s += 75) {
    const i = indexAtDistance(s), n = nor[i];
    t.position.set(pts[i].x-n.x*20, rows[i]+13, pts[i].y-n.y*20);
    t.rotation.y = Math.atan2(n.x,n.y);
    t.updateMatrix();
    poles.push(t.matrix.clone());
    t.position.y += 13;
    t.updateMatrix();
    heads.push(t.matrix.clone());
    t.translateZ(0.5);
    t.updateMatrix();
    halos.push(t.matrix.clone());
    for (const y of [-0.62,0,0.62]) for (let j = -4; j<=4; j++) {
      const m = new T.Matrix4().makeTranslation(j*0.62,y,0);
      lamps.push(m.premultiply(t.matrix));
    }
  }
  const glow = canvas(128);
  const falloff = glow.createRadialGradient(64,64,0,64,64,64);
  falloff.addColorStop(0,"#fcfdffdc");
  falloff.addColorStop(0.28,"#b8ddff55");
  falloff.addColorStop(1,"#72a2ef00");
  glow.fillStyle = falloff;
  glow.fillRect(0,0,128,128);
  instances(group,new T.CylinderGeometry(0.16,0.35,27,7),metal,poles);
  instances(group,new T.BoxGeometry(6,2.2,0.88),metal,heads);
  instances(group,new T.BoxGeometry(0.5,0.44,0.28),new T.MeshBasicMaterial({color:0xfffaff,toneMapped:false}),lamps);
  instances(group,new T.PlaneGeometry(18,11),new T.MeshBasicMaterial({
    map:new T.CanvasTexture(glow.canvas), transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  }),halos);
}

// 远处楼群使用一张固定种子的窗灯贴图，独立楼顶保留错落的天际线。
function district(ctx) {
  const rand = randomStream(421);
  const c = canvas(512);
  c.fillStyle = "#323e5c";
  c.fillRect(0,0,512,512);
  for (let i = 0; i < 18; i++) for (let j = 0; j < 32; j++) {
    c.fillStyle = rand()<0.24 ? (rand()<0.65 ? "#ffc281" : "#a2c3dd") : "#1c283c";
    c.fillRect(4+28*i,16*j+4,21,9);
  }
  const map = new T.CanvasTexture(c.canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const transforms = [], t = new T.Object3D();
  for (let s = 0; s < ctx.LAP_LENGTH; s += 360) {
    for (let j = 0; j < 5; j++) {
      const i = ctx.indexAtDistance(s+j*43), d = 354 + 216*rand();
      const h = 30 + 66*rand();
      t.position.set(ctx.pts[i].x-ctx.nor[i].x*d,h/2-2,ctx.pts[i].y-ctx.nor[i].y*d);
      t.scale.set(37,h,29);
      t.updateMatrix();
      transforms.push(t.matrix.clone());
    }
  }
  instances(ctx.group,new T.BoxGeometry(),new T.MeshBasicMaterial({map}),transforms);
}

export default {
  id: "stadiumring",
  options: {
    cloudCover: 0.45, sunElevation: 5, sunAzimuth: 74, fogRange: [46, 960], oval: true,
    weather: { scale: 0.93, gray: 0.09, dusk: 1, wind: 0.7, zenith: 0x263567, horizon: 0x9e92b2, glow: 0xff9053, sun: 0xff8143 },
    customTrees:true, customGrandstands:true, customPit:true, customBoards:true, customGuardrails:true,
  },
  decorate(ctx) {
    const { group } = ctx;
    group.add(buildCircuitPitComplex(ctx,{gpTitle:"YUNQI",accentColor:0x306799}));
    group.add(buildBarriers(ctx,[0x1c4679,0xe2e6f1,0x1c4679,0xe2e6f1]));
    for (const s of [380,2580]) group.add(buildTrackOverpassBridge(ctx,s,{
      title:"YUNQI   /   SPEEDWAY",subtitle:"云栖体育场环道",bg:"#172655",accent:"#63eaff",
    }));
    arena(ctx);
    district(ctx);
    plantCircuit(ctx, {
      seed: 567, grass: [62,82,65], tint: 0xaca2cc, oval: true,
      spacing: 65, min: 43, spread: 92, count: 7, height: 9,
    });
  },
};
