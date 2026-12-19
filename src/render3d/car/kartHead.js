// 头像以耳上方为局部原点，细节按毫米建模，最后统一转换到车身的米制坐标。
import * as THREE from "three";
import { Parts, sides, halfPi, ink, surface, printMap } from "./kartParts.js";
import { KART_POSE } from "../../car/kartPose.js";

const mm = .001;
const honey = 0xc5750c, chestnut = 0x984008, shade = 0x64230f, glint = 0xffaf38;
const charcoal = 0x302b37, lemon = 0xffd403, amber = 0xed8904;

export function expression(blink) {
  return printMap(768,768,ctx=>{
    // 画布原点移到鼻梁，X、Y 采用与脸部曲面一致的毫米刻度。
    ctx.translate(384,384);
    ctx.scale(3,3);
    ctx.lineCap="round";
    ctx.lineJoin="round";
    const oval=(x,y,rx,ry,color,angle=0)=>{
      ctx.beginPath();
      ctx.ellipse(x,y,rx,ry,angle,0,2*Math.PI);
      ctx.fillStyle=color;
      ctx.fill();
    };
    const line=(color,width,start,...curves)=>{
      ctx.beginPath();
      ctx.moveTo(...start);
      for(const curve of curves)ctx.bezierCurveTo(...curve);
      ctx.lineWidth=width;
      ctx.strokeStyle=color;
      ctx.stroke();
    };
    const skin=ctx.createRadialGradient(0,32,25,0,30,109);
    skin.addColorStop(0,"#fff3e9");
    skin.addColorStop(.49,"#fff0e4");
    skin.addColorStop(.82,"#ffcab5");
    skin.addColorStop(1,"#f39885");
    ctx.fillStyle=skin;
    ctx.fillRect(-128,-128,256,256);
    ctx.translate(0,17);
    for (const side of sides) {
      ctx.save();
      ctx.scale(side,1);
      const blush=ctx.createRadialGradient(49,22,1,49,22,22);
      blush.addColorStop(0,"#f97c847d");
      blush.addColorStop(1,"#ffacb000");
      oval(49,24,23,16,blush);
      // 眉梢上扬，眼睑沿外眼角收尖。
      line("#b45533",2.6,[15,-27],[29,-30,41,-36,55,-28]);
      line("#fba591",1.3,[18,-17],[28,-27,42,-26,50,-22]);
      if (blink) {
        line("#601920",2.8,[14,5],[22,13,44,14,54,2]);
        line("#531320",1.7,[48,8],[51,8,54,7,57,5]);
      } else {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(13,4);
        ctx.bezierCurveTo(14,-17,38,-25,50,-13);
        ctx.bezierCurveTo(58,-5,51,15,42,16);
        ctx.bezierCurveTo(33,18,15,17,13,4);
        ctx.clip();
        ctx.fillStyle="#fffdfb";
        ctx.fillRect(8,-24,52,49);
        const red=ctx.createLinearGradient(0,-15,0,17);
        red.addColorStop(0,"#350b16");
        red.addColorStop(.38,"#821223");
        red.addColorStop(.79,"#ef4343");
        red.addColorStop(1,"#ff9073");
        oval(32.7,.5,15,17,"#7b1626");
        oval(32.7,1,14.1,16.1,red);
        oval(32.7,-1.7,7.6,9.1,"#620e1d");
        line("#ff9483",1.1,[23,10],[27,15,37,15,42,9]);
        oval(32.7-side*7,-2,3.8,4.1,"#fff");
        oval(32.7+side*8,8,1.7,1.9,"#fff4e7");
        ctx.restore();
        line("#f17b72",2,[13.2,4],[14,-17,39,-28,51,-13]);
        line("#451322",3.6,[14.1,2],[18,-20,43,-22,51,-11],[52,-9,53,-6,53,-4]);
        line("#6d1520",2.3,[42,-16],[49,-13,55,-14,59,-19]);
        for(let i=0;i<4;i++){
          const x=40+i*3.6, y=-16+.39*i*i;
          line("#541425",1.4,[x,y],[x+1,y-1,x+2,y-4,x+1.6+i*.71,y-6.1]);
        }
        line("#a23736",.95,[51,3],[51,7,49,11,46,12]);
      }
      line("#f38b70",1.35,[2.6,37],[3,36.1,4.2,36.4,5.3,37.5]);
      ctx.restore();
    }
    ctx.translate(0,-8);
    oval(0,41,1.8,1.1,"#fffdf8");
    oval(0,65,12,3.1,"#ffbdac");
    line("#bf5a56",1.6,[-13,61],[-9,60,-4,62,0,62],[4,62,10,60,13,61]);
    line("#fff7eb",1.5,[-4,65],[-1,66,1,66,4,65]);
    line("#e7a289",1.2,[-4,72],[-1,73,2,73,4,72]);
  });
}

// 各水平截面为 [高度, 中心, 前后半径, 左右半径]。下颌收尖，脸颊保持饱满。
function faceGeometry() {
  const profile=[
    [-106,66,2,5],[-104,63,15,14],[-99,57,26,26],[-90,44,43,42],
    [-78,32,60,57],[-59,26,73,68],[-36,22,81,74],[-13,19,84,77],
    [8,18,84,77],[29,17,83,76],[53,14,78,73],[73,8,68,66],
    [95,3,44,45],[107,0,11,11],[KART_POSE.crown/mm,0,2,2],
  ];
  const curve=new THREE.CatmullRomCurve3(profile.map(([y,x,rx])=>new THREE.Vector3(y,x,rx)));
  const widths=new THREE.CatmullRomCurve3(profile.map(([y,,,w])=>new THREE.Vector3(y,w,0)));
  const geo=surface(64,48,(u,v)=>{
    const {x:y,y:x,z:rx}=curve.getPoint(v);
    const a=(.5-u)*2*Math.PI, t=Math.cos(a);
    const z=widths.getPoint(v).y*Math.sin(a);
    const relief=(h,w,r)=>Math.exp(-((z/w)**2+((h-y)/r)**2));
    const nose=8.3*relief(-50,10,8)+4*relief(-40,8,17);
    const lips=3*relief(-70,18,10);
    return [x+rx*(t>0?t**.69:t)+Math.max(0,t)*(nose+lips),y,z];
  });
  const {position,uv}=geo.attributes;
  for(let i=0;i<position.count;i++) {
    const z=position.getZ(i), y=position.getY(i);
    uv.setXY(i,position.getX(i) > 20 ? .5-z/256 : 0,.5+y/256);
  }
  return geo.scale(mm,mm,mm);
}

// 用连续的椭圆截面做发束，半径随发梢变细。先插值中轴，再沿轴放样。
function strand(p,color,rows,side=1) {
  const curve=new THREE.CatmullRomCurve3(rows.map(([y,x,z])=>new THREE.Vector3(x,y,side*z)));
  const widths=new THREE.CatmullRomCurve3(rows.map(([y,,,rx,rz])=>new THREE.Vector3(rx,rz,y)));
  const steps=2*(rows.length-1);
  const path=Array.from({length:steps+1},(_,i)=>{
    const {x,y,z}=curve.getPoint(i/steps);
    const r=widths.getPoint(i/steps);
    return [x,y,z,Math.max(.25,r.x),0,Math.max(.25,r.y)];
  });
  p.shell(color,path,.95,14);
}

function hairAndEars(p) {
  p.oval(chestnut,[91,98,89],[-13,9,0]);
  for(const s of sides) {
    p.oval(0xffc9af,[14,20,8],[18,-8,77*s],[0,0,.15]);
    p.oval(0xe5896b,[9,13,5],[20,-9,81*s],[0,0,.15]);
    // 耳垂下的细金环。
    p.oval(0xffe29c,[3.2,3.2,3.2],[22,-24,82*s]);
    p.add(0xffe6a1,new THREE.TorusGeometry(14,1.65,6,32).scale(.77,1.37,1),
      [22,-44,82*s],[0,1.1*s,0]);
    strand(p,chestnut,[[58,37,53,27,18],[21,49,72,28,15],[-4,42,84,19,12],
      [-12,29,103,1,1]],s);
    // 耳前两缕长发顺着脸颊向肩前弯曲。
    strand(p,shade,[[48,56,56,21,17],[2,58,69,18,13],[-66,45,66,18,15],
      [-145,62,79,14,15],[-208,99,55,2,1]],s);
    strand(p,0xb65c0b,[[45,62,57,21,15],[7,69,66,16,11],[-58,62,69,17,14],
      [-119,62,75,17,17],[-168,81,70,14,14],[-214,105,51,1,.6]],s);
    strand(p,0xde8317,[[29,82,65,6,6],[-13,80,68,4,5],[-86,77,73,3,4],
      [-122,79,74,3,3],[-196,103,58,.3,.3]],s);
    for(let i=-1;i<=1;i++)p.oval(glint,[1.4,4.2-1.3*Math.abs(i),1.1],
      [80-Math.abs(i)*2,-90+2*i,s*(73+4*i)],[.2*s,0,-.09]);
  }
  // 正面偏分：额前大弧自右向左压低，鬓角外翘。
  strand(p,honey,[[55,75,6,14,27],[32,88,18,16,32],[18,91,40,14,27],
    [7,76,65,11,13],[-8,63,89,1,.6]]);
  strand(p,chestnut,[[53,74,-23,12,21],[32,92,-20,14,19],[18,101,-6,9,13],
    [7,107,16,1,1]]);
  strand(p,honey,[[50,51,-43,16,18],[26,66,-55,16,17],[13,68,-65,15,15],
    [2,64,-76,11,14],[-7,46,-100,1,.6]]);
  strand(p,0xe38114,[[37,99,1,2,10],[27,105,19,2,13],[17,104,39,2,7],[7,85,64,1,1]]);
  for(const [x,y,z] of [[107,19,30],[107,18,36],[106,17,41],[83,18,-58],[84,16,-64]])
    p.oval(glint,[1.3,4,1.4],[x,y,z],[.48,0,.25]);
}

// 后发随车速向后飘。中心发束垂在靠背上方，两侧围出蓬松的波浪轮廓。
function longHair() {
  const p=new Parts();
  p.oval(shade,[83,97,90],[-20,-5,0]);
  for(const s of sides) {
    strand(p,shade,[[21,-29,49,44,33],[-59,-44,60,55,31],[-150,-86,82,50,43],
      [-236,-148,95,41,52],[-309,-221,96,31,35],[-396,-273,76,1,2]],s);
    strand(p,chestnut,[[36,-26,62,44,20],[-64,-35,82,31,19],[-141,-73,100,36,26],
      [-221,-117,127,43,28],[-286,-174,135,32,22],[-373,-238,110,1,1]],s);
    strand(p,honey,[[18,-23,75,24,13],[-69,-12,86,19,17],[-134,-44,109,14,12],
      [-197,-66,132,11,7],[-242,-110,150,1,1]],s);
  }
  for(let i=-3;i<=3;i++) {
    const a=i/3, edge=Math.abs(a);
    const tint=[0x8f3210,0xa43a0b,0xb85012,0x99330b][(i+4)%4];
    strand(p,tint,[
      [33,-71+edge*36,a*56,22,25],[-48,-80+edge*39,a*76,29,28],
      [-142,-115+edge*32,a*89,33,29],[-231,-184+edge*22,a*116,36,31],
      [-314,-248+edge*18,a*122,27,25],[-374+edge*10,-271+edge*5,a*112,17,24],
      [-443+edge*54+12*Math.cos(i*2),-264+16*Math.sin(i),a*106-11,1,.7],
    ]);
  }
  return p.finish().scale(mm,mm,mm);
}

// 帽冠和图样共享同一个曲面，帽檐上下两面分别着色。
function capPoint(a,b,lift=0) {
  const r=Math.max(0,Math.cos(b))**.51;
  return [-3+(119+lift)*Math.cos(a)*r,33+103*Math.sin(b)-10*Math.sin(a)**2,
    (102+lift)*Math.sin(a)*r];
}

function cap(p) {
  for(const [a,b,color] of [[-.9,1.2,lemon],[1.2,2*Math.PI-.9,charcoal]]) {
    p.add(color,surface(40,16,(u,v)=>capPoint(a+u*(b-a),v*halfPi),true));
  }
  for(const a of [-.9,1.2,2.15,-1.92,Math.PI]) {
    p.tube(0x50404a,Array.from({length:11},(_,i)=>capPoint(a,i*halfPi/10,.15)),.73);
  }
  p.oval(charcoal,[7,3.2,7],[-3,135.3,0]);
  p.tube(ink,Array.from({length:30},(_,i)=>capPoint(1.2+i*(2*Math.PI-2.1)/29,0)),2);
  p.box(ink,[4,15,57],[-121,41,0],2);
  p.box(amber,[4,7,44],[-123,41,0],1.7);
  p.disc(ink,3,4,[-125,41,10],[0,0,halfPi],12);
  function brim(u,v) {
    const t=u*2-1, w=Math.sqrt(1-.999*t*t);
    const x=43+42*w+(19+78*w)*v;
    const y=61-t*t*35-v*(24+11*t*t+5*t);
    return [x,y,94*t+v*18];
  }
  p.add(lemon,surface(48,6,brim));
  p.add(0xb9510a,surface(48,6,brim,true).translate(0,-3.1,0));
  const edge=Array.from({length:49},(_,i)=>brim(i/48,1));
  p.tube(amber,edge.map(([x,y,z])=>[x,y-1.6,z]),2);
  p.tube(0xffec43,edge.map(([x,y,z])=>[x-.5,y,z]),.65);
  for(const s of sides) {
    p.add(amber,surface(5,1,(u,v)=>{
      const [x,y,z]=brim(s>0?1:0,u);
      return [x,y-3.1*v,z];
    },s>0));
  }
  return surface(36,18,(u,v)=>capPoint(.108+(.5-u)*1.75,.223+.796*v,.79));
}

export function capPrint() {
  return printMap(768,336,c=>{
    c.lineJoin="round";
    c.save();
    c.translate(19,157);
    c.transform(1,-.235,-.19,1,0,0);
    // 斜体白字、深描边及蓝色速度环。
    c.font='italic 1000 128px "Microsoft YaHei",sans-serif';
    c.textBaseline="middle";
    c.strokeStyle="#19131a";
    c.lineWidth=26;
    c.strokeText("QQ飞车",10,44,447);
    c.fillStyle="#ffffff";
    c.fillText("QQ飞车",10,44,447);
    c.beginPath();
    c.moveTo(0,143);
    c.quadraticCurveTo(186,98,422,139);
    c.lineTo(199,142);
    c.lineTo(0,159);
    c.fillStyle="#19131a";
    c.fill();
    c.beginPath();
    c.ellipse(437,146,70,36,-.22,0,2*Math.PI);
    c.lineWidth=27;
    c.stroke();
    c.strokeStyle="#f7f7f4";
    c.lineWidth=15;
    c.stroke();
    c.strokeStyle="#1ba8ec";
    c.lineWidth=9;
    c.stroke();
    c.font="italic 900 41px Arial";
    c.lineWidth=13;
    c.strokeStyle="#130f18";
    c.strokeText("SPEED",365,195);
    c.fillStyle="white";
    c.fillText("SPEED",365,195);
    c.restore();
    c.translate(642,220);
    c.rotate(-.14);
    c.fillStyle="#201827";
    c.beginPath();
    c.arc(0,0,88,0,2*Math.PI);
    c.fill();
    c.strokeStyle="#f7e0a4";
    c.lineWidth=3;
    c.beginPath();
    c.arc(0,0,78,0,2*Math.PI);
    c.stroke();
    c.textAlign="center";
    c.fillStyle="white";
    c.font="italic 900 45px Arial";
    c.fillText("Racing",0,0,136);
    c.font="bold 31px Arial";
    c.fillText("08",0,42);
  });
}

export function headGeometry() {
  const p=new Parts();
  hairAndEars(p);
  const print=cap(p);
  return {
    head:p.finish().scale(mm,mm,mm), print:print.scale(mm,mm,mm),
    face:faceGeometry(), locks:longHair(),
  };
}
