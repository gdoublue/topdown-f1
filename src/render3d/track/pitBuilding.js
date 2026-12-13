import * as T from "three";
import { cutPitFoundation } from "./props.js";
import { buildPitRoad } from "./pitRoad.js";
import { buildingFrame, buildingParts, curtainGlass, panelMap, standingSeam } from "./buildingParts.js";

const white = 0xd6d9d5, steel = 0x68747c, anthracite = 0x26343e, rubber = 0x171b20;
const stripe = [0xb63431,0x116e71,0x244b7f,0xdf7622,0x485767,0x386446];

// 每块车库门楣与编号共用一张图集。
function baySigns(count, name) {
  const map = panelMap(2048,1024,c=>{
    const rows = Math.ceil(count/4);
    c.fillStyle="#141f27";
    c.fillRect(0,0,2048,1024);
    for (let k=0; k<count; k++) {
      c.save();
      c.translate((k%4)*512,Math.floor(k/4)*1024/rows);
      c.scale(1,1024/rows/80);
      const color = "#"+stripe[Math.floor(k/2)%stripe.length].toString(16).padStart(6,"0");
      c.fillStyle=color;
      c.fillRect(0,0,98,80);
      c.fillRect(128,63,380,6);
      c.fillStyle="#f4f3ef";
      c.font="italic 900 57px Arial";
      c.fillText(String(k+1).padStart(2,"0"),13,60);
      c.font="bold 30px Arial";
      c.fillText(name,126,46,265);
      c.fillStyle="#bcc3c7";
      c.font="bold 19px Arial";
      c.fillText("GARAGE",409,43);
      c.restore();
    }
  });
  return new T.MeshBasicMaterial({map,toneMapped:false});
}

function shutterSkin() {
  const map = panelMap(256,256,c=>{
    for (let y=0; y<256; y+=16) {
      const g=c.createLinearGradient(0,y,0,y+16);
      g.addColorStop(0,"#243039");
      g.addColorStop(0.18,"#808b93");
      g.addColorStop(0.26,"#bcc1c3");
      g.addColorStop(0.82,"#939fa7");
      g.addColorStop(1,"#53595c");
      c.fillStyle=g;
      c.fillRect(0,y,256,16);
    }
  });
  return new T.MeshStandardMaterial({map,metalness:0.24,roughness:0.53});
}

function apronSkin() {
  const map = panelMap(512,512,c=>{
    let seed=9381;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const bitmap=c.createImageData(512,512);
    for (let y=0;y<512;y++) for (let x=0;x<512;x++) {
      const i=(y*512+x)*4;
      const a=rand()*20 + (x<2 || y<2 ? -23 : 0) - 24*Math.exp(-y/55);
      bitmap.data.set([92+a,95+a,95+a,255],i);
    }
    c.putImageData(bitmap,0,0);
    for (let i=0;i<320;i++) {
      c.fillStyle = rand()>0.5 ? "#281e1614" : "#f8f4dd12";
      c.fillRect(rand()*512,rand()*512,1+rand()*5,1+rand()*4);
    }
    for (let k=0;k<2;k++) {
      c.strokeStyle="#1c191930";
      c.lineWidth=6;
      c.beginPath();
      c.moveTo(120+k*156,60);
      c.quadraticCurveTo(121+k*156,277,405+k*156,374);
      c.stroke();
    }
  });
  return new T.MeshLambertMaterial({map,side:T.DoubleSide});
}

// 预制电动卷闸与后墙间保留实际进深，照明灯、工具车与轮胎均在门后。
function garageBays(b, group, pit, name) {
  const { count, width } = pit;
  const { box, front, light } = b;
  const signs = baySigns(count,name);
  const shutter = shutterSkin();
  const floor = new T.MeshLambertMaterial({
    map:panelMap(512,512,c=>{
      const sky = c.createLinearGradient(0,0,0,512);
      sky.addColorStop(0,"#293137");
      sky.addColorStop(0.42,"#424d51");
      sky.addColorStop(1,"#737b7a");
      c.fillStyle=sky;
      c.fillRect(0,0,512,512);
      for (const x of [18,494,109,403]) {
        const y=x===18 || x===494 ? 258 : 405;
        const shade=c.createRadialGradient(x,y,12,x,y,94);
        shade.addColorStop(0,"#0a121bb0");
        shade.addColorStop(1,"#10142000");
        c.fillStyle=shade;
        c.fillRect(x-96,y-96,192,192);
      }
      for (const x of [165,347]) {
        c.fillStyle="#c9cbbf73";
        c.fillRect(x,53,3,459);
      }
      for (let y=48;y<512;y+=78) {
        c.fillStyle="#10131d44";
        c.fillRect(0,y,512,1.2);
      }
    }),side:T.DoubleSide,
  });
  const tireGeo = new T.CylinderGeometry(0.345,0.345,0.235,16);
  const stacks = [];
  const doorW = width-0.86;
  const labelRows = Math.ceil(count/4);
  box(0x1d2730,0,2.18,11.6,width*count,5,5.4);
  box(0x3e474b,0,4.38,4.42,width*count,0.9,9.65);
  box(0x474e51,0,-0.15,4.4,width*count,0.39,9.2);
  for (let i=0;i<=count;i++) {
    const x = (i-count/2)*width;
    box(0x474d50,x,2.25,4.5,0.48,4.5,9.1);
    box(white,x,2.22,-0.14,0.56,4.45,0.34);
    box(anthracite,x,0.48,-0.22,0.59,0.95,0.31);
    box(0xf2ac3a,x,0.84,-0.39,0.62,0.16,0.08);
  }
  for (let j=0;j<count;j++) {
    const { x, number, closed } = pit.bays[j];
    const paint = stripe[Math.floor(j/2)%stripe.length];
    const id = number-1;
    const down = closed ? 3.88 : j%5===0 ? 1.26 : j%3===1 ? 0.61 : 0.21;
    front(signs,x,4.38,-0.43,width-0.06,0.88,(id%4)/4,
      1-(Math.floor(id/4)+1)/labelRows,0.25,1/labelRows);
    front(shutter,x,3.94-down/2,0.14,doorW,down,0,0,1,down/1.64);
    box(anthracite,x,3.91-down,0.13,doorW,0.095,0.17);
    for (const sign of [-1,1]) {
      box(steel,x+sign*doorW/2,1.97,0.06,0.14,3.94,0.23);
      box(anthracite,x+sign*doorW/2,1.97,-0.071,0.055,3.94,0.055);
    }
    if (closed) continue;
    const side=doorW/2;
    b.quad(floor,[x+side,0.055,0],[x-side,0.055,0],[x-side,0.055,8.7],[x+side,0.055,8.7]);
    // 车头停止线、门口黄线和倒车时可见的两侧引导线。
    box(0xe9bd43,x,0.067,6.95,3.5,0.015,0.18);
    for (const sign of [-1,1]) {
      box(0xe9bd43,x+sign*1.46,0.069,2.2,0.095,0.016,9.5);
      box(0xe9bd43,x+sign*1.75,0.069,-2.54,0.68,0.016,0.11);
    }
    for (const sign of [-1,1]) {
      box(0x30383c,x+sign*(side+0.12),0.66,4.46,0.18,1.28,8.46);
      box(paint,x+sign*(side+0.11),1.36,4.46,0.21,0.14,8.46);
      box(0x38414a,x+sign*(side+0.1),2.4,2.4,0.27,0.56,1.74);
      box(white,x+sign*(side-0.05),2.4,2.4,0.04,0.06,1.42);
    }
    box(0x3e4b52,x,2,8.8,doorW,3.82,0.42);
    box(paint,x,2.63,8.57,doorW,0.38,0.12);
    for (const z of [1.36,4.28,6.98]) {
      box(white,x,3.79,z,doorW-0.9,0.17,0.37);
      box(0xe6f4ff,x,3.68,z,doorW-1,0.08,0.28,0,0,light);
    }
    for (const dx of [-2,0,2]) {
      box(0x333c40,x+dx,0.63,7.88,1.94,1.16,1.16);
      box(steel,x+dx,1.26,7.88,1.97,0.12,1.24);
      box(0x263540,x+dx,1.91,8.42,1.7,0.86,0.16);
      for (let k=0;k<3;k++) box(0x74808b,x+dx,0.52+k*0.25,7.28,1.79,0.048,0.05);
    }
    const dx = j%2 ? -2.77 : 2.77;
    // 门内低位的检修台、导轨和轮胎支架。
    box(steel,x-dx,0.13,1.46,0.87,0.18,0.91);
    box(steel,x-dx,0.84,1.89,0.054,1.59,0.055);
    for (const sign of [-1,1]) {
      box(rubber,x+dx+sign*0.5,0.115,1.85,0.13,0.22,0.64);
      box(steel,x+sign*(doorW/2-0.09),3.65,2.7,0.05,0.094,5.1);
    }
    box(paint,x+dx,0.57,1.85,1.35,0.94,0.79);
    box(rubber,x+dx,1.08,1.85,1.44,0.11,0.86);
    for (let k=0;k<4;k++) box(0xb6c3cc,x+dx,0.35+k*0.186,1.44,1.18,0.044,0.065);
    for (let k=0;k<4+(j%3);k++) stacks.push(new T.Matrix4().makeTranslation(x-dx,0.33+k*0.249,1.46));
  }
  const sidewall = panelMap(256,64,c=>{
    c.fillStyle="#232528";
    c.fillRect(0,0,256,64);
    c.fillStyle="#626568";
    for (const y of [4,53]) c.fillRect(0,y,256,3);
    c.fillStyle="#ebc247";
    c.fillRect(15,15,21,17);
    c.fillRect(47,15,7,17);
    c.fillRect(168,15,27,17);
  });
  const tires = new T.InstancedMesh(tireGeo,new T.MeshLambertMaterial({map:sidewall}),stacks.length);
  tires.castShadow = tires.receiveShadow = true;
  stacks.forEach((m,i)=>tires.setMatrixAt(i,m));
  group.add(tires);
}

function pitWall(b, count, width, lane, accent) {
  const { box,light } = b;
  const length = count*width;
  box(0x717576,0,-1.96,-lane/2,length+6,3.96,lane+0.1);
  box(0xa3a7a4,0,-0.36,-lane,length+10,3,0.44);
  box(accent,0,1.08,-lane,length+10,0.17,0.47);
  for (const d of [lane-2.6, lane-7.5]) {
    box(0xfaf5e4,0,0.058,-d,length+5,0.012,0.13);
  }
  box(0xb63430,0,0.059,-lane+7.8,length+5,0.018,0.42);
  box(white,0,0.063,-lane+8.07,length+5,0.016,0.09);
  for (let j=0;j<count;j+=2) {
    const x = (j+1-count/2)*width;
    const d = (lane-8.1)*0.5;
    box(white,x,0.066,-d-1.46,6.55,0.02,0.09);
    for (const side of [-1,1]) {
      box(white,x+side*3.22,0.066,-d,0.105,0.02,2.96);
      box(0xf6c247,x+side*1.78,0.067,-d,0.15,0.022,1.94);
    }
    // 指挥台的显示屏、遮阳棚、支臂与电缆槽。
    const z = -lane+1.25;
    box(anthracite,x,0.66,z,7.4,1.2,1.24);
    box(steel,x,1.28,z,7.55,0.12,1.38);
    box(anthracite,x,2.91,z,7.88,0.16,2.5,-0.07);
    box(accent,x,2.9,z-1.22,7.9,0.18,0.09);
    box(0xe6ecfe,x,2.79,z,7.11,0.045,0.15,0,0,light);
    for (const dx of [-3.57,0,3.57]) box(steel,x+dx,1.94,z-0.51,0.083,1.95,0.08);
    for (let k=-2;k<=2;k++) {
      const px = x+1.29*k;
      box(0x121a22,px,1.91,z-0.24,1.21,0.74,0.18);
      box(0x294556,px,1.91,z-0.14,1.05,0.56,0.04);
      box(steel,px,1.42,z-0.24,0.092,0.42,0.08);
    }
  }
}

// 看台包厢有退进的玻璃、楼板、窗梃、独立阳台和正面遮阳百叶。
function suites(b, glass, length, floor, body, accent) {
  const { box, front, rail } = b;
  box(body,0,floor,6.18,length+0.94,0.44,16.9);
  box(steel,0,floor-0.17,-2.31,length+0.92,0.13,0.18);
  box(0x1f3039,0,floor+2.06,7.59,length,3.9,13.3);
  front(glass,0,floor+2.06,0.90,length,3.62,0,0,length/13.6,1);
  for (const sign of [-1,1]) {
    const x = sign*(length/2+0.085);
    box(body,x,floor+2,7.35,0.31,4.22,13.92);
    box(accent,x+sign*0.18,floor+0.57,7.35,0.12,0.35,13.74);
  }
  rail(0,floor+0.22,-2.06,length,1.11);
  const panes = Math.round(length/3.2);
  for (let j=0;j<=panes;j++) {
    const x = length*(j/panes-0.5);
    box(anthracite,x,floor+2.06,0.77,0.096,3.84,0.26);
    if (j%3===0) box(body,x,floor+2.06,0.25,0.19,3.86,1.31);
  }
  for (let j=0;j<3;j++) box(steel,0,floor+3.26+0.19*j,-0.49,length,0.078,0.44,-0.23);
  box(white,0,floor+1.17,0.74,length,0.072,0.12);
}

function rooftop(b, length, y, color, accent, wing) {
  const { box, beam, quad } = b;
  const skin = standingSeam(color);
  const half = length/2+1.35;
  const profile = wing==="arc"
    ? Array.from({length:25},(_,i)=>{
        const u=i/12-1;
        return [u,0.42+3.85*(1-u*u)+0.95*Math.sin(Math.PI*u)];
      })
    : wing ? [[-1,0.6],[-0.47,4.85],[0.02,0.64],[0.41,3.05],[1,0.3]] : [[-1,0],[1,0]];
  box(0x667078,0,y-0.1,6.12,length+0.8,0.3,16.9);
  for (let k=1;k<profile.length;k++) {
    const [u,a]=profile[k-1], [v,d]=profile[k];
    const l=u*half, r=v*half;
    const x=(l+r)/2, mid=y+(a+d)/2;
    const w=Math.hypot(r-l,d-a), angle=Math.atan2(d-a,r-l);
    box(0x657078,x,mid,5.62,w+0.02,0.38,19.62,0,angle);
    box(color,x,mid,-4.18,w+0.055,0.57,0.31,0,angle);
    box(accent,x,mid-0.27,-4.35,w+0.045,0.15,0.17,0,angle);
    box(white,x,mid+0.24,-4.34,w+0.045,0.09,0.14,0,angle);
    quad(skin,[l,y+a+0.21,-4.2],[r,y+d+0.21,-4.2],[r,y+d+0.21,15.5],[l,y+a+0.21,15.5],0,0,w/4.3,3);
    if (wing==="arc") {
      const support=0x778087;
      box(0x243a51,x,mid-0.72,-3.92,w+0.02,0.28,0.31,0,angle);
      if (k%2===0 && k<profile.length-1) {
        beam(support,[r-2.5,y,-1.94],[r,y+d-0.14,-3.9],0.23);
        beam(support,[r+2.5,y,-1.94],[r,y+d-0.14,-3.9],0.23);
        beam(white,[r,y+d-0.21,-4.1],[r,y+d-0.21,15.2],0.23);
      }
    } else if (wing) {
      const n=Math.ceil((r-l)/5.2);
      for (let j=0;j<n;j++) {
        const start=l+(r-l)*j/n, end=l+(r-l)*(j+1)/n;
        beam(steel,[start,y,-1.97],[end,y+a+(d-a)*(j+1)/n,-1.97],0.17);
        beam(steel,[start,y+a+(d-a)*j/n,-1.97],[end,y,-1.97],0.17);
      }
    }
  }
  box(steel,0,y-0.25,-3.92,length+1.75,0.22,0.26);
  for (let x=-half+1.8;x<half;x+=6.4) {
    beam(steel,[x,y-0.19,0.62],[x,y-0.77,-3.92],0.14);
    beam(steel,[x,y-0.77,-3.92],[x,y-0.18,-3.92],0.14);
  }
  if (wing) {
    for (let j=-half+2;j<half;j+=6.4) {
      box(steel,j,y+0.07,5.5,0.19,0.3,19.5);
    }
    return;
  }
  // 压顶、设备基座、风管与成排通风机。
  for (const z of [-3.86,15.21]) box(white,0,y+0.42,z,length+2.1,0.44,0.15);
  for (const sign of [-1,1]) box(white,sign*(half-0.32),y+0.42,5.65,0.15,0.44,19.19);
  box(steel,0,y+0.46,10.8,length-6,0.42,0.92);
  for (let x=-half+12;x<half-3;x+=23) {
    box(anthracite,x,y+0.39,9,6.27,0.27,2.86);
    box(0x959e9f,x,y+1.03,9,5.94,1.21,2.64);
    box(white,x,y+1.69,9,6.08,0.16,2.79);
    for (let j=0;j<5;j++) box(0x424e54,x,y+0.62+j*0.19,7.67,5.57,0.097,0.045);
    for (const dx of [-1.91,0,1.91]) {
      box(anthracite,x+dx,y+1.79,9,1.57,0.085,1.57);
      for (let j=-2;j<=2;j++) box(steel,x+dx+j*0.29,y+1.84,9,0.11,0.05,1.55);
    }
  }
}

function controlTower(b, glass, x, top, accent, body) {
  const { box, beam, rail, quad, front } = b;
  const floor=top-4.15;
  box(body,x,floor/2,7.2,8.25,floor,8.45);
  for (const dx of [-3.75,3.75]) box(steel,x+dx,floor/2,2.94,0.21,floor,0.18);
  for (const sign of [-1,1]) {
    box(anthracite,x+sign*4.14,floor-4,7.15,0.12,7.8,3.51);
    for (let j=0;j<12;j++) box(steel,x+sign*4.25,floor-1-j*0.53,7.15,0.18,0.12,3.53);
  }
  box(anthracite,x,floor-0.13,5.36,12.1,0.65,13.8);
  box(steel,x,floor+2,5.82,10.9,4.11,9.28);
  front(glass,x,floor+2,1.1,11,3.76);
  for (const sign of [-1,1]) {
    const xx = x+sign*5.52;
    const l = 5.82-sign*4.7, r = 5.82+sign*4.7;
    quad(glass,[xx,floor+0.14,r],[xx,floor+0.14,l],[xx,top,l],[xx,top,r]);
    for(let j=0;j<=6;j++) box(anthracite,xx,floor+2,1.15+j*1.56,0.14,4,0.08);
    beam(steel,[x+sign*3.98,floor-2.47,3.2],[x+sign*5.64,floor-0.35,-1.17],0.32);
    box(white,x+sign*5.73,top+0.85,5.49,0.12,0.51,11.91);
  }
  for (let j=0;j<=7;j++) box(anthracite,x-5.46+j*1.56,floor+2,1.02,0.097,4,0.25);
  rail(x,floor+0.21,-1.27,11.89);
  box(white,x,top,5.5,12.9,0.37,13.92);
  box(accent,x,top+0.32,5.5,13.04,0.36,14.05);
  box(steel,x,top+0.54,5.5,12.3,0.18,13.1);
  box(white,x,top+0.9,5.5,3.7,0.7,3.5);
  for (const dx of [-1.2,0,1.2]) {
    const height = dx ? 3.2 : 6;
    box(white,x+dx,top+1+height/2,5.5,0.095,height,0.095);
    box(0xff4b27,x+dx,top+1+height,5.5,0.17,0.16,0.17,0,0,b.light);
  }
  const panel = new T.MeshBasicMaterial({ map:panelMap(1024,96,c=>{
    c.fillStyle="#222d35";
    c.fillRect(0,0,1024,96);
    c.fillStyle="#ecf2ed";
    c.font="bold 68px Arial";
    c.textAlign="center";
    c.fillText("R A C E   C O N T R O L",512,73);
  }) });
  front(panel,x,floor-0.08,-1.57,10.42,0.94);
}

export function buildPitBuilding(ctx, cfg) {
  const { gpTitle="GRAND PRIX", bodyColor=0xd8dee6, roofColor=0x35414c,
    accentColor=0xc81d25, podiumOverhang=false, wingRoof=false } = cfg;
  const { count,width,length,front,lane,shanghai,center,side,slope,base } = ctx.pit;
  const group = buildingFrame(ctx,center,side,front,base);
  group.name="Pit garages";
  // 按主直道纵坡架设统一基础，斯帕等起伏较大的场地另设挡土墙。
  group.rotation.z = Math.atan(side*slope);
  cutPitFoundation(ctx.ground,ctx.pit);
  buildPitRoad(ctx,apronSkin(),gpTitle);
  const b = buildingParts(group);
  const { box, rail, beam } = b;
  const glass = curtainGlass();
  const top = shanghai ? 13.34 : 9.23;
  pitWall(b,count,width,lane,accentColor);
  garageBays(b,group,ctx.pit,gpTitle);
  box(0x5a6266,0,-3.11,7.4,length+0.46,6.18,15.1);
  for (const sign of [-1,1]) {
    box(bodyColor,sign*length/2,2.46,7.23,0.72,4.86,14.32);
    box(accentColor,sign*(length/2+0.37),2.7,7.23,0.11,0.37,14.3);
  }
  suites(b,glass,length,5.08,bodyColor,accentColor);
  if (shanghai) suites(b,glass,length,9.18,bodyColor,accentColor);
  rooftop(b,length,top,roofColor,accentColor,wingRoof);
  controlTower(b,glass,shanghai ? -31 : -43,shanghai ? 22.8 : 19.5,accentColor,bodyColor);
  if (podiumOverhang) {
    const x=-18;
    box(bodyColor,x,8.52,-7.9,8,1.1,18.3);
    box(accentColor,x,9.11,-15.9,11.4,0.64,6.5);
    rail(x,9.43,-19,11.2);
    for (const dx of [-5.5,5.5]) {
      for (const y of [9.96,10.49]) box(steel,x+dx,y,-15.85,0.065,0.067,6.3);
      for (let j=0;j<3;j++) box(steel,x+dx,9.94,-12.7-2.1*j,0.064,1.1,0.067);
    }
    for (const [i,tint] of [0x17774e,white,0xd12434].entries()) {
      const u=x+(i-1)*2.2;
      box(tint,u,9.68+(i===1?0.14:0),-16.8,2.1,i===1?0.82:0.51,1.45);
    }
    for (const dx of [-3.4,3.4]) {
      beam(steel,[x+dx,8.19,-14],[x+dx,5.22,0.15],0.27);
      box(white,x+dx,10.56,-15.4,0.085,3.2,0.085);
    }
  }
  b.finish();
  if (!shanghai) {
    (ctx.clearings ??= []).push({x:group.position.x,z:group.position.z,r:length*0.55});
  }
  return group;
}
