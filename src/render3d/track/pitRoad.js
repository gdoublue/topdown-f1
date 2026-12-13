import * as T from "three";
import { PIT_KMH, pitHeight, pitSection, pitWorld } from "../../track/pitLane.js";
import { buildingParts, panelMap } from "./buildingParts.js";
import { registerPavement } from "./props.js";

// 一张连续地坪，从主路边缘弯入，经过指挥墙和车库前场，再收窄回主路。
function pavement(group, pit, surface) {
  const positions = [], uv = [], indices = [], colors = [];
  const slices = 24;
  for (const r of pit.rows) {
    const base = positions.length/3;
    for (let j=0; j<=slices; j++) {
      const v = T.MathUtils.lerp(r.inner-0.015,r.outer,j/slices);
      const {x,y} = pitWorld(pit,r.u,v);
      positions.push(x,pitHeight(pit,r,v)+0.05,y);
      uv.push(r.u/8,(v-pit.wall)/8);
      const d = Math.abs(v-r.path);
      const tire = Math.exp(-Math.pow((d-0.84)/0.34,2));
      const tone = (v>pit.wall+7.7 ? 1.23 : 0.86) - 0.19*tire;
      colors.push(tone,tone,tone);
      if (base && j) {
        const k=base+j, i=k-slices-2;
        if (pit.side>0) indices.push(i-1,i,k,k,k-1,i-1);
        else indices.push(i-1,k,i,k,i-1,k-1);
      }
    }
    // 两端坡道外沿的挡土面。
    const k = positions.length/3-1;
    positions.push(positions[k*3],positions[k*3+1]-3,positions[k*3+2]);
    uv.push(r.u/8,-0.5);
    colors.push(0.36,0.36,0.36);
    if (base) {
      const i = k-slices-2;
      indices.push(i,i+1,k,k,i+1,k+1);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(positions,3));
  geo.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  registerPavement(geo);
  surface.vertexColors = true;
  const road = new T.Mesh(geo,surface);
  road.receiveShadow = true;
  group.add(road);
}

function signalSkin(entry, side) {
  const map = panelMap(768,240,c=>{
    c.fillStyle = "#101a23";
    c.fillRect(0,0,768,240);
    c.fillStyle = entry ? "#ffbd34" : "#39d5a1";
    c.fillRect(0,0,768,14);
    c.font = "italic 900 129px Arial";
    c.fillStyle = "#f4f7fa";
    c.fillText(entry ? "PIT IN" : "PIT OUT",34,170,475);
    if (entry) {
      c.fillStyle = "#faf8f1";
      c.strokeStyle = "#de2621";
      c.lineWidth = 18;
      c.beginPath();
      c.arc(639,127,91,0,Math.PI*2);
      c.fill();
      c.stroke();
      c.fillStyle = "#151c23";
      c.font = "bold 106px Arial";
      c.textAlign = "center";
      c.fillText(String(PIT_KMH),639,165);
    } else {
      c.translate(640,128);
      c.rotate(-side*Math.PI/4);
      c.fillStyle = "#39d5a1";
      c.beginPath();
      c.moveTo(-18,87);
      for (const [x,y] of [[18,87],[18,-8],[70,-8],[0,-95],[-70,-8],[-18,-8]]) c.lineTo(x,y);
      c.fill();
    }
  });
  return new T.MeshBasicMaterial({map,toneMapped:false});
}

export function buildPitRoad(ctx,surface,title) {
  const { pit } = ctx;
  const group = new T.Group();
  group.name = "Pit access";
  ctx.group.add(group);
  pavement(group,pit,surface);
  const { quad, box, beam, finish } = buildingParts(group);
  const paint = new T.MeshLambertMaterial({
    color:0xf4f2df,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
  });
  function pt(u,v,up=0.065) {
    const row = pitSection(pit,u);
    const {x,y} = pitWorld(pit,u,v);
    return [x,pitHeight(pit,row,v)+up,y];
  }
  function stripe(u1,v1,u2,v2,w) {
    quad(paint,pt(u1,v1-w/2),pt(u1,v1+w/2),pt(u2,v2+w/2),pt(u2,v2-w/2));
  }

  const stencil = paint.clone();
  stencil.map = panelMap(512,256,c=>{
    c.fillStyle="#fff";
    c.font="900 268px Arial";
    c.textAlign="center";
    c.fillText("PIT",256,221);
  });
  stencil.alphaTest = 0.5;
  const mark = -pit.divider-5, line = pit.wall+5.05, half = pit.side*1.55;
  quad(stencil,pt(mark-2.3,line-half),pt(mark-2.3,line+half),pt(mark+2.3,line+half),pt(mark+2.3,line-half));

  for (let i=1;i<pit.rows.length;i++) {
    const r=pit.rows[i], a=pit.rows[i-1];
    if (Math.abs(a.u+r.u)*0.5<pit.deck) continue;
    for (const d of [-2.45,2.45]) {
      const line = row=>Math.min(row.path+d,row.outer-0.19);
      if (line(a)>a.inner+0.13 && line(r)>r.inner+0.13) stripe(a.u,line(a),r.u,line(r),0.16);
    }
    if (r.outer-r.path>3.65) stripe(a.u,a.outer-0.24,r.u,r.outer-0.24,0.14);
  }
  for (const sign of [-1,1]) {
    const entry = sign<0;
    const length = (entry ? -pit.start : pit.end)-pit.deck;
    const u = sign*(pit.deck+Math.round(length*(entry ? 0.67 : 0.18)));
    const row = pitSection(pit,u);
    const v = row.outer+2.3;
    const panel = signalSkin(entry,pit.side);
    const point = (w,h) => {
      const {x,y} = pitWorld(pit,u,v+pit.side*w);
      return [x,row.height+h,y];
    };
    quad(panel,point(-2,1.75),point(2,1.75),point(2,3),point(-2,3));
    for (const w of [-1.52,1.52]) beam(0x646e70,point(w,-1.8),point(w,1.77),0.105);

    // 分流鼻端、斜纹导流区和横跨快车道的限速线。
    const tip = sign*pit.divider;
    stripe(tip-0.23,pit.wall+5.05,tip+0.23,pit.wall+5.05,5);
    for (let k=0;k<6;k++) {
      const x=tip+sign*(2+k*2.5);
      const a=pitSection(pit,x);
      const inner = a.inner+0.2, outer=a.path-2.65;
      if (outer>inner+0.3) stripe(x,inner,x+sign*1.45,outer,0.28);
    }
    for (let j=0;j<4;j++) {
      const p=pt(tip-sign*0.3,pit.wall,0.18+j*0.26);
      box(j%2 ? 0x1f2326 : 0xffb923,...p,0.57,0.26,0.57);
    }
    if (!entry) {
      const light = new T.MeshBasicMaterial({toneMapped:false,map:panelMap(128,256,c=>{
        c.fillStyle="#0e151b";
        c.fillRect(0,0,128,256);
        for (const y of [64,192]) {
          c.fillStyle=y===64 ? "#411e1d" : "#15ff97";
          c.beginPath();
          c.arc(64,y,46,0,Math.PI*2);
          c.fill();
        }
      })});
      const mast = (dx,z) => pt(tip-1.3,pit.wall+dx*pit.side,z);
      beam(0x535960,mast(0,1),mast(0,2.33),0.1);
      quad(light,mast(-0.29,2.3),mast(0.29,2.3),mast(0.29,3.46),mast(-0.29,3.46));
    }
    // 路面箭头沿接驳道的瞬时切线，左右两种布局均指向比赛方向。
    for (const t of [0.19,0.49]) {
      const x=sign*(pit.deck+Math.round(length*t));
      const arrow = (d,w)=>pt(x+d,pitSection(pit,x+d).path+w,0.075);
      quad(paint,arrow(-2.6,-0.19),arrow(-2.6,0.19),arrow(0.4,0.19),arrow(0.4,-0.19));
      quad(paint,arrow(0.38,-1.03),arrow(0.38,1.03),arrow(2.6,0.015),arrow(2.6,-0.015));
    }
  }

  const banner = new T.MeshLambertMaterial({ map:panelMap(1024,128,c=>{
    c.fillStyle="#152637";
    c.fillRect(0,0,1024,128);
    c.fillStyle="#f4f5ec";
    c.textAlign="center";
    c.font="italic 900 86px Arial";
    c.fillText(title,512,95,900);
  }),side:T.DoubleSide });
  const v=pit.wall-0.246;
  const extent=pit.side*(pit.half-0.1);
  quad(banner,pt(extent,v,0.11),pt(-extent,v,0.11),pt(-extent,v,1.0),pt(extent,v,1.0),0,0,pit.count,1);
  finish();
}
