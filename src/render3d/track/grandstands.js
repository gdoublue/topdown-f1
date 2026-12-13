import * as T from "three";
import { sampleGroundMeshY } from "./props.js";
import { buildingFrame, buildingParts, panelMap, standingSeam } from "./buildingParts.js";

// 一枚座椅的折边、坐垫、靠背和上唇。局部原点在本排踏步的前沿。
function seatShell() {
  const xyz = [], colors = [], indices = [];
  const profile = [
    [0.18,0.15,0.193,0.35], [0.28,0.14,0.215,0.75], [0.31,0.19,0.226,1.18],
    [0.27,0.49,0.22,0.60], [0.52,0.56,0.23,0.93], [0.61,0.58,0.21,1.15],
    [0.60,0.62,0.195,0.45],
  ];
  for (const [y,z,w,shade] of profile) {
    const i = xyz.length/3;
    xyz.push(-w,y,z,w,y,z);
    colors.push(shade,shade,shade,shade,shade,shade);
    if (i) indices.push(i-2,i,i+1, i-2,i+1,i-1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position",new T.Float32BufferAttribute(xyz,3));
  g.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// 远处一排座位合为一条带，保留逐座接缝、明暗和分区配色。
export function emptySeats() {
  return panelMap(128,128,c=>{
    c.fillStyle = "#313236";
    c.fillRect(0,0,128,128);
    const grad = c.createLinearGradient(0,0,0,128);
    for (const [t,shade] of [[0,"#fff"],[0.1,"#e6e6e6"],[0.55,"#999"],[0.64,"#fff"],[0.76,"#ccc"],[1,"#343434"]]) {
      grad.addColorStop(t,shade);
    }
    c.fillStyle = grad;
    c.beginPath();
    c.roundRect(6,3,116,99,13);
    c.fill();
  });
}

export function seatingKit(palette) {
  const colors = palette.map(v=>new T.Color(v).multiplyScalar(0.78));
  const shell = seatShell();
  const plastic = new T.MeshLambertMaterial({ vertexColors:true, side:T.DoubleSide, emissive:0x070808 });
  const strip = new T.MeshLambertMaterial({ map:emptySeats(),vertexColors:true,side:T.DoubleSide });
  const labels = new T.MeshBasicMaterial({map:panelMap(512,512,c=>{
    c.fillStyle="#15212f";
    c.fillRect(0,0,512,512);
    c.font="bold 58px Arial";
    c.fillStyle="#f4f5ee";
    c.textAlign="center";
    for (let i=0; i<16; i++) {
      c.fillText(String(i+1).padStart(2,"0"),64+(i%4)*128,80+128*Math.floor(i/4));
    }
  })});

  return function tier(group, parts, { width, y, z, depth, rise, section, rows, blocks, portal=true }) {
    const { box, beam, rail, front } = parts;
    const tread = depth/rows, step = rise/rows, span = width/blocks;
    const aisle = 1.65, seats = Math.floor((span-aisle)/0.51);
    const mesh = new T.InstancedMesh(shell,plastic,rows*seats*blocks);
    mesh.receiveShadow = true;
    const mat = new T.Matrix4(), paint = new T.Color();
    const pos = [], uv = [], rgb = [], idx = [];
    let count = 0;
    for (let i=0; i<rows; i++) {
      const h = y+step*i, d = z+tread*i;
      // 踏步由承重层和两级检修台阶组成，后排落在同一条连续梁上。
      box(0x66696a,0,h-step/2-0.04,d+tread/2,width,step+0.075,tread+0.01);
      box(0x353c41,0,h+0.13,d+tread*0.6,width-0.26,0.21,0.18);
      for (let j=0; j<blocks; j++) {
        const center = -width/2 + span*(j+0.5);
        const band = (section + j) % colors.length;
        const base = colors[(i===2 || i===rows-3) ? 1 : band].clone().multiplyScalar(1-i/rows*0.38);
        const k = pos.length/3, half = seats*0.255;
        pos.push(center-half,h+0.05,d+0.14, center+half,h+0.05,d+0.14,
          center+half,h+0.61,d+0.59, center-half,h+0.61,d+0.59);
        uv.push(0,0,seats,0,seats,1,0,1);
        idx.push(k,k+3,k+1,k+3,k+2,k+1);
        for (let l=0;l<4;l++) rgb.push(base.r,base.g,base.b);
        for (let l=0;l<seats;l++) {
          mat.makeTranslation(center+(l-(seats-1)/2)*0.51,h,d);
          mesh.setMatrixAt(count,mat);
          // 同批塑料的轻微色差，保持排布整齐。
          mesh.setColorAt(count++,paint.copy(base).multiplyScalar(0.87+((l*17+i*7)%11)*0.02));
        }
      }
      for (let j=1; j<blocks; j++) {
        const x = j*span-width/2;
        box(0xaaa9a0,x,h+step/4,d+0.75*tread,aisle-0.12,step/2,tread*0.5);
        box(0xbcbab2,x,h+0.015,d+0.25*tread,aisle-0.12,0.038,tread*0.5);
        if (i%3===0) box(0x475562,x,h+0.51,d+0.24,0.055,1.05,0.055);
      }
    }
    for (let j=0; j<=blocks; j++) {
      const x = (j/blocks-0.5)*(width-0.24);
      beam(0xc7ccce,[x,y+0.92,z],[x,y+rise+0.92,z+depth],0.065);
      if (j===0 || j===blocks) {
        box(0x969793,x,y+rise/2-0.11,z+depth/2,0.23,0.68,Math.hypot(depth,rise),-Math.atan2(rise,depth));
        for (let i=0;i<=rows;i+=2) box(0x475562,x,y+i*step+0.46,z+i*tread,0.05,1,0.05);
      }
    }
    rail(0,y,z-0.48,width-0.16,0.91);
    if (portal) {
      const id = section%16;
      const h = y+rise;
      box(0x141e24,0,h+0.94,z+depth+0.37,2.64,2.64,0.22);
      box(0x4e5961,0,h+2.25,z+depth,3.18,0.23,1.38);
      for (const x of [-1.38,1.38]) box(0x535a5f,x,h+1,z+depth+0.06,0.18,2.4,0.99);
      front(labels,0,h+1.71,z+depth-0.08,0.96,0.96,(id%4)/4,(3-Math.floor(id/4))/4,0.25,0.25);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position",new T.Float32BufferAttribute(pos,3));
    geo.setAttribute("color",new T.Float32BufferAttribute(rgb,3));
    geo.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const lod = new T.LOD();
    lod.name = "Empty seating";
    lod.addLevel(mesh,0);
    const far = new T.Mesh(geo,strip);
    far.receiveShadow = true;
    lod.addLevel(far,84,0.12);
    lod.userData.seatDetail = 84;
    group.add(lod);
  };
}

export function buildCircuitGrandstands(ctx, specs, theme={}) {
  const group = new T.Group();
  const { seatPalette=["#a92333","#deded8","#274870"], roofColor=0xebece7,
    accentColor=0xaa1a26, wallColor=0x9a9fa6 } = theme;
  const tier = seatingKit(seatPalette);
  const metal = 0x58636a, fascia = 0xd8d9d6;
  const roof = standingSeam(roofColor);
  for (const [section,sp] of specs.entries()) {
    const i = ctx.indexAtDistance(sp.s);
    const off = ctx.hw[i]+(sp.off ?? 24);
    const L = sp.len ?? 56;
    const stand = buildingFrame(ctx,sp.s,sp.side,off);
    stand.name = "Grandstand " + (section+1);
    const { x,z } = stand.position;
    (ctx.clearings ??= []).push({x,z,r:L*0.54});
    // 用四角地坪标高落位。山地赛道的下坡端加深基础，避免挑空。
    stand.updateMatrix();
    let lo=Infinity, hi=-Infinity;
    for (const u of [-L/2,0,L/2]) for (const v of [-7,1,10]) {
      const p = new T.Vector3(u,0,v).applyMatrix4(stand.matrix);
      const y = sampleGroundMeshY(p.x,p.z);
      lo=Math.min(lo,y); hi=Math.max(hi,y);
    }
    stand.position.y=hi-0.62;
    group.add(stand);
    const b = buildingParts(stand);
    const { box, beam, quad } = b;
    const foot = hi-lo+2.5;
    box(wallColor,0,1.92-foot/2,1.6,L,foot,18.3);
    box(0x626c73,0,0.4-foot/2,1.6,L+0.12,foot,18.46);
    box(0x3a454e,0,7.04,9.55,L,10.5,2.4);
    box(accentColor,0,1.54,-7.59,L,0.38,0.17);
    box(fascia,0,1.86,-7.62,L,0.13,0.29);
    tier(stand,b,{width:L-0.28,y:1.94,z:-6,depth:13.9,rise:7.6,section,rows:18,blocks:4});
    // 斜梁下方为压型板封边，阶梯两端及背侧封闭。
    box(0x505b62,0,5.1,1,L-0.28,0.42,15.94,-Math.atan2(7.6,13.9));
    for (const sign of [-1,1]) {
      const x = sign*(L/2-0.09);
      for (let j=0;j<18;j++) {
        const h = 0.55+j*7.6/18;
        box(wallColor,x,1.8+h/2,-6+(j+0.5)*13.9/18,0.25,h,13.9/18+0.005);
      }
    }

    const roofY = z => 14.8-(z+9)*0.10;
    box(0x69717a,0,roofY(1)-0.16,1,L+1,0.3,20.1,Math.atan(0.1));
    quad(roof,[-L/2-0.5,14.82,-9],[L/2+0.5,14.82,-9],[L/2+0.5,12.82,11],
      [-L/2-0.5,12.82,11],0,0,L/4,3);
    box(accentColor,0,14.47,-9,L+1,0.73,0.28);
    box(fascia,0,14.85,-9,L+1,0.095,0.32);
    const bays=Math.ceil(L/12);
    for (let j=0;j<=bays;j++) {
      const x=(L-1.4)*(j/bays-0.5);
      box(metal,x,6.4,8.93,0.46,13,0.61);
      box(metal,x,6.4,10.89,0.43,13,0.45);
      beam(metal,[x,9.4,8.65],[x,12.7,2.3],0.27);
      beam(metal,[x,14.24,-9],[x,10.93,8.65],0.22);
      for (let k=0;k<8;k++) {
        const a = -9+k*2.2, z = a+1.1;
        const bottom = 14.24-(z+9)*0.187;
        beam(metal,[x,roofY(a)-0.24,a],[x,bottom,z],0.11);
        beam(metal,[x,bottom,z],[x,roofY(a+2.2)-0.24,a+2.2],0.11);
      }
      if (j<bays) {
        box(0x333e42,x+L/bays/2,13.83,-6.36,L/bays-1.4,0.22,0.43);
        box(0xfff3d6,x+L/bays/2,13.71,-6.36,L/bays-1.65,0.065,0.29,0,0,b.light);
      }
    }
    for (let j=0;j<6;j++) box(metal,0,roofY(-8+j*3.4)-0.35,-8+j*3.4,L,0.2,0.15);
    b.finish();
  }
  return group;
}
