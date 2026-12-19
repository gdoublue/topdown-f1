import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { KART } from "../../car/handling.js";
import { KART_EXHAUST } from "../../car/kartEffects.js";
import { KART_POSE as pose } from "../../car/kartPose.js";
import { loftRings } from "./shared.js";
import { Parts, sides, halfPi, blue, deep, gold, ink, slate, silver, printMap, surface } from "./kartParts.js";

const alongX = [0, 0, halfPi];
const faceX = [0, halfPi, 0];
export const tyreRadius = KART.wheelRadius;

// 外壳的原始放样坐标涵盖前唇、尾翼、侧箱与印花。只换算这组零件，
// 车手、座舱、转向系统和轮组全部按自身米制尺寸定位。
export const shellScale = new THREE.Vector3(
  KART.halfLength / 1.9, .6, (KART.rearZ + KART.rearW / 2) / 1.025
);
const shellSize = geo => geo.scale(shellScale.x, shellScale.y, shellScale.z);

// 前包围的截面由外翻下唇、内收灯座和上缘圆筋组成，贴花使用相同曲面。
const lipRows = [
  [0,.046,.097], [.018,.052,.104], [.052,.046,.094], [.118,.026,.064],
  [.22,.003,.031], [.36,-.017,.012], [.5,-.025,.003], [.7,-.03,0],
  [.83,-.025,.001], [.907,-.015,.008], [.959,-.009,.011], [.994,-.015,.007],
  [1,-.028,-.006], [.984,-.042,-.024], [.93,-.054,-.038], [.48,-.066,-.045],
  [.12,-.063,-.041], [0,-.042,-.022],
];

function lipPoint(a, [v,dx,dz], lift=0) {
  const t=Math.abs(a)/halfPi;
  const h=.294+.248*t**3.2;
  const kick=.099*t**8*(1-v)**3;
  return [1.322+(.525+dx+lift)*Math.cos(a)-kick+.035*t**8, .062+(h-.062)*v,
    (.903+dz+lift)*Math.sin(a)];
}

function lipStamp(a,v,offset=.005) {
  const i=lipRows.findIndex(r=>r[0]>v);
  const [lo,x0,z0]=lipRows[i-1], [hi,x1,z1]=lipRows[i];
  const k=(v-lo)/(hi-lo);
  return lipPoint(a,[v,x0+k*(x1-x0),z0+k*(z1-z0)],offset);
}

function bumper(p, lamps) {
  const rings=Array.from({length:65},(_,i)=>lipRows.map(row=>lipPoint((i-32)*halfPi/32,row)));
  p.add(gold,loftRings(rings,true,true,true));
  for(const s of sides) {
    // 箭头跨越包围的圆弧，沿表面细分。
    const arrow = [[.54,.594],[.635,.789],[.635,.684],[.728,.684],
      [.728,.507],[.635,.507],[.635,.401]];
    for(let i=0;i<arrow.length;i++){
      const [a,b]=arrow[i], [c,d]=arrow[(i+1)%arrow.length];
      p.add(deep,surface(4,3,(u,v)=>lipStamp(s*(.63+(a+u*(c-a)-.63)*v),
        .594+(b+u*(d-b)-.594)*v),s>0));
    }
    // 灯杯嵌入侧壁，外圈金属包边，分层透镜由蓝色向白色灯芯过渡。
    const base=new THREE.Vector3(...lipStamp(1.09*s,.36,0));
    const normal=new THREE.Vector3(.57,.335,.75*s).normalize();
    const lens=(d,r)=>[...base.clone().addScaledVector(normal,d).toArray(),r];
    const rows=[lens(-.036,.073),lens(.001,.072),lens(.009,.067),lens(.012,.058),
      lens(.014,.054),lens(.018,.048),lens(.022,.04),lens(.027,.028),lens(.029,.014)];
    for(let i=1;i<rows.length;i++) {
      const [x,y,z,r]=rows[i-1], [nx,ny,nz,nr]=rows[i];
      const colors=[0,ink,0x3f4b52,silver,0x111623,0x21587e,0x419ece,0x8bf3ff,0xe9ffff];
      (i<6?p:lamps).bar(colors[i],[x,y,z],[nx,ny,nz],r,nr);
    }
    // 桥臂藏在黑色底板中，上方露出折弯的铝拉杆。
    p.box(0x171c26,[.943,.087,.209],[.92,.261,.384*s],.026);
    p.box(0x23262c,[.06,.132,.316],[1.348,.324,.499*s],.016,[0,0,-.24]);
    p.tube(silver,[[1.345,.346,.637*s],[1.346,.391,.602*s],
      [1.335,.409,.554*s],[1.292,.414,.46*s],[1.206,.374,.285*s]],.012);
    p.bar(slate,[1.339,.324,.574*s],[1.039,.377,.294*s],.024);
    p.bar(ink,[1.09,.274,.425*s],[1.09,.388,.425*s],.032);
    p.disc(0x1a202d,.043,.055,[1.206,.373,.298*s]);
  }
}

// 前盖中线是号码和箭头的基准。鼻锥在前桥之前向两侧展开，伸入黄色前唇。
function hoodHeight(x) {
  return .868 - .488 * (x - .624);
}

function nose(p) {
  const sections = [
    // 纵向位置、底部高度、半宽、拱脊半宽、边缘下沉量
    [.409,.321,.304,.205,.036], [.437,.289,.337,.23,.051],
    [.516,.242,.364,.258,.074], [.625,.198,.378,.276,.09],
    [.754,.15,.353,.249,.078], [.966,.13,.324,.202,.065],
    [1.138,.128,.305,.14,.049], [1.248,.125,.319,.147,.064],
    [1.292,.12,.329,.164,.079], [1.328,.118,.359,.171,.095],
    [1.355,.118,.418,.179,.123], [1.37,.119,.543,.185,.151],
    [1.379,.12,.749,.191,.174], [1.39,.121,.872,.196,.173],
    [1.419,.122,.867,.204,.156], [1.482,.121,.835,.223,.154],
    [1.555,.121,.779,.238,.147], [1.611,.123,.718,.217,.126],
    [1.665,.123,.632,.213,.105], [1.733,.124,.476,.19,.078],
    [1.773,.129,.342,.148,.058], [1.796,.13,.212,.106,.035],
    [1.808,.138,.106,.056,.017],
  ];
  const rings=sections.map(([x,b,w,r,fall])=>{
    const h=x<.625 ? .868-.055*((.625-x)/.216)**2 : hoodHeight(x);
    const edge=h-fall;
    // 驾驶员的膝盖和鞋尖伸到鼻锥下方，保留连续的拱形脚舱。
    const inner = Math.min(.292,w-.018);
    const ceiling = h-.035-fall*Math.max(0,(inner-r)/(w-r));
    const half=[
      [r*.86,h],[r,h-.003],[r+Math.min(.087,(w-r)*.38),h-.015],
      [w-Math.min(.051,(w-r)*.23),edge+.028],[w-.012,edge+.014],
      [w,edge],[w-.003,edge-.024],[w-.006,b+.037],[w-.01,b+.01],
      [inner+.005,b],[inner,b+.009],[inner,ceiling],[Math.min(r,inner*.88),h-.035],
    ];
    return [[0,h],...half,[0,h-.035],...half.slice().reverse().map(([z,y])=>[-z,y])].map(([z,y])=>[x,y,z]);
  });
  p.add(blue,loftRings(rings,true,false,true));
  const arch = new THREE.Shape(rings[0].map(([,y,z])=>new THREE.Vector2(z,y)));
  p.add(ink,new THREE.ShapeGeometry(arch),[sections[0][0],0,0],[0,-halfPi,0]);
  // 浅拱形烟色风挡在两侧与蓝色肩线齐平，前端圆滑收尖。
  const glass=[
    [.391,.878,.295,.066], [.43,.881,.303,.078], [.528,.882,.3,.081],
    [.67,.847,.267,.076], [.834,.764,.222,.071], [.996,.686,.161,.049],
    [1.087,.645,.109,.032], [1.121,.627,.074,.021], [1.135,.622,.029,.014],
  ];
  const screen=glass.map(([x,h,w,r])=>[
    ...Array.from({length:17},(_,i)=>{
      const t=i/8-1;
      return [x,h+Math.sqrt(1-t*t)*r,w*t];
    }), [x,h-.061,w*.92],[x,h-.061,-w*.92],
  ]);
  p.add(0x28333e,loftRings(screen,true,true,true));
  for(const s of sides) {
    p.tube(0x42ceff,glass.slice(1).map(([x,h,w])=>[x,h+.002,(w+.005)*s]),.009);
    p.shell(0x008ddb,glass.map(([x,h,w])=>
      [x,h-.022,(w+.02)*s,0,.028,x<.81?.039:.022]),.72);
    p.shell(silver,[[.332,.913,.298*s,0,.007,.014],[.456,.903,.316*s,0,.035,.045],
      [.562,.866,.317*s,0,.025,.037],[.778,.787,.269*s,0,.003,.005]]);
    p.box(ink,[.058,.089,.278],[.425,.791,.139*s],.016);
  }
  // 车号贴片下为长箭头和两道独立折线。顶点沿车头倾角贴合。
  const arrow=[[1.115,.086],[1.391,.086],[1.391,.141],[1.51,0],
    [1.391,-.141],[1.391,-.086],[1.115,-.086]];
  const mark=(a,b,c)=>{
    const geo=new THREE.BufferGeometry();
    const tri=[a,b,c].map(([x,z])=>[x,hoodHeight(x)+.005,z]);
    if((b[0]-a[0])*(c[1]-a[1])>(b[1]-a[1])*(c[0]-a[0]))tri.reverse();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(tri.flat(),3));
    geo.computeVertexNormals();
    p.add(gold,geo);
  };
  for(let i=0;i<arrow.length;i++)mark([1.387,0],arrow[i],arrow[(i+1)%arrow.length]);
  for(const s of sides) for(const x of [1.567,1.675]){
    const w=x>1.6?.115:.137;
    const a=[x-.11,w*s],b=[x-.05,w*s],c=[x,0],d=[x+.055,0];
    mark(a,b,c);
    mark(c,b,d);
  }
}

// 低底板与短轴车架。前轮使用两侧短轴，脚跟和踏板之间留出空间。
function cockpit(p,seat) {
  const { floor, seatTop, hip, boot, bootTilt, bootRadius, wheel, wheelTilt } = pose;
  p.box(ink,[1.54,.066,.714],[-.016,floor-.033,0],.026);
  p.box(0x242734,[.83,.024,.388],[.345,floor-.012,0],.009);
  p.disc(slate,.031,2*KART.rearZ,[KART.rearX,tyreRadius,0]);
  for (const s of sides) {
    const hub=[KART.frontX,tyreRadius,s*KART.frontZ];
    p.bar(slate,[KART.frontX,tyreRadius,.212*s],hub,.027);
    for (const y of [.149,.225]) {
      for (const d of sides) {
        p.bar(ink,[KART.frontX+d*.13,y,s*.202],[KART.frontX,y,s*.476],.012);
      }
    }
    // 踏板的最上排防滑条与鞋尖相切。
    const cs = Math.cos(bootTilt), sn = Math.sin(bootTilt);
    const pedal = (depth,h) => [boot[0]+(bootRadius+depth)*cs-h*sn,
      boot[1]+(bootRadius+depth)*sn+h*cs, s*boot[2]];
    p.bar(ink,[boot[0]+.102,floor,s*boot[2]],pedal(.01,-.045),.008);
    p.box(slate,[.012,.06,.078],pedal(.01,-.021),.004,[0,0,bootTilt]);
    for (let i=0;i<3;i++) {
      p.box(silver,[.004,.006,.066],pedal(.002,-.021*i),.001,[0,0,bootTilt]);
    }
  }
  const column = d => [wheel[0]+d*Math.cos(wheelTilt),wheel[1]+d*Math.sin(wheelTilt),0];
  // 短转向柱在风挡后沿向下折，拉杆从两条小腿之间接到前桥。
  const joint = column(.045);
  const rack = [KART.frontX,floor+.018,0];
  p.bar(ink,wheel,joint,.016,.018);
  p.oval(slate,[.019,.019,.019],joint);
  p.bar(ink,joint,[.229,.478,0],.016,.024);
  p.bar(slate,[.229,.478,0],rack,.016,.012);
  p.bar(ink,[rack[0],rack[1],-.214],[rack[0],rack[1],.214],.013);

  // 桶椅内沿包住髋部，靠背与躯干同向。两侧留 40 cm 的乘坐净宽。
  const base=hip[0], top=seatTop;
  const back=y=>base-.127-(y-hip[1])*Math.tan(pose.recline);
  seat.box(0x181820,[.484,top-floor,.453],[base+.056,(top+floor)/2-.009,0],.02);
  for (const s of sides) {
    seat.box(0x29262a,[.431,.037,.194],[base+.061,top-.0185,.099*s],.016);
    seat.box(0x201e23,[.413,.055,.037],[base+.051,top,.217*s],.018);
    seat.tube(0x51433a,[[base+.26,top,s*.176],[base+.063,top,s*.176],[base-.13,top,s*.176]],.003);
  }
  const backRows=[
    [top,.046,.211],[top+.13,.044,.218],[top+.246,.041,.216],
    [top+.36,.037,.179],[top+.389,.03,.161],[top+.402,.021,.144],
  ];
  seat.shell(0x17171e,backRows.map(([y,rx,rz])=>[back(y)-.052,y,0,rx,0,rz]),.38);
  for (const [dy,h,w] of [[.105,.196,.25],[.285,.153,.21]]) {
    const y=top+dy;
    seat.box(0x29252b,[.041,h,w],[back(y)-.014,y,0],.018,[0,0,pose.recline]);
  }
  const badge=[[.021,-.024],[.027,.018],[.018,.029],[-.02,.029],
    [-.028,.019],[-.028,-.023],[0,-.023],[.001,-.005]];
  const badgeY=top+.29;
  seat.box(0x131115,[.019,.099,.124],[back(badgeY)+.005,badgeY,0],.01,[0,0,pose.recline]);
  seat.tube(0xf0b550,badge.map(([dy,z])=>[back(badgeY+dy)+.016,badgeY+dy,z]),.004);
  for (const s of sides) {
    const sideshape=[
      [0,.096,.214,.053,.024],[.097,.083,.213,.057,.027],[.181,.082,.206,.056,.03],
      [.25,.077,.2,.057,.031],[.33,.038,.193,.041,.031],[.38,.005,.164,.037,.026],
      [.397,-.021,.145,.018,.017],
    ];
    const rows=sideshape.map(([dy,dx,z,rx,rz])=>[back(top+dy)+dx,top+dy,z*s,rx,0,rz]);
    seat.shell(0x28242a,rows,.51);
    seat.tube(0xd69124,rows.map(([x,y,z,r])=>[x+r,y,z]),.005);
    seat.tube(0x4b3f37,rows.map(([x,y,z,,,r])=>[x,y,z-r*s]),.003);
  }
}

function cockpitRails(p) {
  for (const s of sides) {
    // 车架从后轮罩绕向前舱，深色内衬和控制条位于蓝色导轨内侧。
    const wall=[[-1.093,.462],[-1.078,.632],[-.811,.722],[-.671,.728],
      [-.307,.639],[.231,.596],[.381,.545],[.424,.368],[.572,.276],[-.54,.253]];
    p.panel(blue,wall,.409*s,.097,.019);
    p.panel(0x252931,wall,.355*s,.032,.008);
    p.tube(0x179ae8,[[-1.015,.67,.418*s],[-.819,.733,.409*s],[-.677,.743,.407*s],
      [-.319,.653,.406*s],[.229,.612,.406*s],[.357,.585,.388*s]],.016);
    p.panel(0x44464e,[[-.524,.47],[-.512,.542],[.171,.536],[.244,.478],
      [.227,.431],[-.328,.446]],s*.337,.033,.007);
    p.tube(0x676975,[[-.497,.548,.32*s],[-.222,.545,.32*s],[.173,.542,.32*s]],.004);
    p.disc(ink,.049,.026,[-.086,.497,.314*s]);
    p.disc(0x555862,.034,.037,[-.086,.497,.31*s]);
    p.disc(ink,.023,.04,[-.086,.497,.306*s]);
    for(let i=0;i<4;i++) p.box(0x1a1f25,[.013,.04,.018],
      [.021+.03*i,.492,.312*s],.004,[0,0,.31]);
    p.tube(0xe8b440,[[.442,.337,s*.33],[.183,.329,s*.329],[-.279,.331,s*.329]],.006);
    p.box(0x25262b,[.634,.051,.225],[.741,.273,.351*s],.02);
    p.bar(ink,[1.114,.415,.251*s],[.94,.383,.751*s],.022);
  }
}

// 侧箱前口斜切。上盖内凹出风道，内侧连接座舱肩线，外侧留平面喷印。
function sidePods(p) {
  for (const s of sides) {
    const section=(x,top,drop,bevel,rake)=>{
      const points=[
        [.4,.24],[.396,top-.119],[.406,top-.035],[.436,top-.009],
        [.491,top],[.554,top+.002],[.568,top-drop*.65],[.594,top-drop],
        [.802,top-drop],[.841,top-drop*.8],[.857,top+.003],[.903,top],
        [.925,top-.008],[.941,top-.023],[.947,top-.049],[.947,.41],
        [.945,.289],[.923,.227],[.535,.223],
      ];
      return points.map(([z,y])=>[x+rake*(top-y),y,s*(z-bevel*(z-.67))]);
    };
    p.add(blue,loftRings([
      section(-.822,.532,0,.27,0),section(-.793,.587,0,.093,0),
      section(-.736,.635,0,.012,0),section(-.683,.646,0,0,0),
      section(-.657,.646,.017,0,0),section(-.604,.646,.023,0,0),
      section(-.336,.641,.025,0,0),section(.077,.636,.026,0,.32),
      section(.142,.634,.019,0,.4),section(.167,.634,0,0,.41),
      section(.207,.632,0,0,.42),section(.227,.62,0,.014,.42),
    ],true,true,true));
    // 进气口的镶边和格栅与侧箱前缘共面。
    const intake=(y,z,d=0)=>[.227+.42*(.62-y)+d,y,s*z];
    const vent=[
      [.276,.58],[.286,.565],[.546,.565],[.573,.576],[.58,.594],
      [.58,.893],[.571,.916],[.548,.922],[.284,.922],[.274,.91],
    ];
    const mouth=(scale,offset)=>vent.map(([y,z])=>
      intake(.426+(y-.426)*scale,.742+(z-.742)*scale,offset));
    p.add(deep,loftRings([mouth(1.085,.003),mouth(1,.018),mouth(.968,.009)],true));
    p.add(ink,loftRings([mouth(.983,.004),mouth(.976,.009)],true,true,true));
    p.add(0x14171e,surface(1,1,(u,v)=>intake(.287+.278*v,.573+.34*u,.011),s>0));
    for(let k=-8;k<=8;k++) for(const d of sides) {
      const z0=Math.max(-.165,-.237-k*.049), z1=Math.min(.165,.237-k*.049);
      if(z0>=z1)continue;
      const point=z=>intake(.425+d*(z+k*.049)*.565,.744+z,.015);
      p.bar(0x343d49,point(z0),point(z1),.0031);
    }
    // 黑色腰线和向后爬升的下护板。
    p.panel(0x1e283a,[[-.788,.198],[-.788,.429],[-.505,.417],[-.394,.351],
      [.338,.267],[.379,.212]],.943*s,.024,.003);
    p.panel(gold,[[-.786,.083],[.426,.083],[.367,.226],[-.425,.307],
      [-.521,.371],[-.782,.377]],.715*s,.511,.009);
    p.tube(0xfff169,[[-.767,.377,.971*s],[-.52,.37,.971*s],
      [-.402,.305,.971*s],[.351,.223,.971*s]],.005);
    p.box(slate,[.064,.079,.326],[-.797,.378,.628*s],.022);
  }
}

// 后盖按轮间净距做嵌套圆角，牌照、刹车灯和喷口直接使用米制坐标。
export const rearLights = sides.map(s => new THREE.Vector3(-.93, .365, s*.228));
const plate = { x: -.934, y: .258, w: .338, h: .14 };
function rearPanel(p, brakes, lamps) {
  const sky = 0x009bfa, edge = 0x0066bf;
  p.box(blue,[.556,.308,.744],[-.631,.233,0],.046);
  p.box(sky,[.112,.326,.699],[-.856,.237,0],.038);
  p.box(edge,[.05,.261,.632],[-.89,.245,0],.023);
  p.box(0x008fea,[.047,.248,.62],[-.893,.246,0],.022);
  p.box(0x004ca1,[.025,.159,.364],[-.912,plate.y,0],.011);
  p.box(0x89d9ff,[.022,.15,.349],[-.92,plate.y,0],.008);
  // 蓝色示宽灯沿尾板上沿分段，制动时仅两侧灯芯变红。
  p.box(edge,[.019,.043,.602],[-.912,.364,0],.008);
  for (let i=-5; i<=5; i++) {
    const z = i*.052;
    lamps.box(0x0baeff,[.015,.029,.047],[-.916,.365,z],.005);
    lamps.box(0xa6fcff,[.012,.013,.045],[-.92,.361,z],.004);
  }
  for (const light of rearLights) {
    brakes.box(0xffffff,[.01,.032,.149],light.toArray(),.004);
    const s = Math.sign(light.z);
    for (const y of [.166,.306]) {
      p.disc(0x0054a1,.01,.01,[-.916,y,s*.225],alongX,12);
      p.disc(0x63c4f6,.005,.009,[-.918,y,s*.225],alongX,8);
    }
    p.box(0x0075d2,[.015,.087,.012],[-.914,.225,s*.253],.005);
    p.box(0x29bfff,[.015,.081,.005],[-.914,.225,s*.262],.002);
  }

  // 右下单管。从内壁到卷边都沿 X 轴旋转，火焰与管口共用锚点。
  const { x, y, z } = KART_EXHAUST;
  const sleeve = (color, a, b, r1, r2) => {
    const wall = new THREE.CylinderGeometry(r2, r1, b-a, 36, 1, true);
    p.add(color,wall,[x+(a+b)/2,y,z],[0,0,-halfPi]);
  };
  sleeve(edge, .035,.163,.079,.066);
  sleeve(0x62b5e9, .022,.064,.081,.079);
  sleeve(0x9ad9fc, .007,.022,.076,.081);
  sleeve(0x03427a, .005,.072,.055,.052);
  p.ring(0xc9edff,.07,.006,[x+.007,y,z],faceX);
  p.ring(0x028acc,.062,.006,[x+.008,y,z],faceX);
  lamps.ring(0x65edff,.054,.0035,[x+.006,y,z],faceX);
  p.ring(0x1973b1,.05,.004,[x+.028,y,z],faceX);
  p.disc(0x06172f,.055,.01,[x+.066,y,z],alongX);
}

function wing(p) {
  for (const s of sides) {
    // 斜撑和小翼片直接接在翼面下方，两端为折角端板。
    p.bar(silver,[-1.188,.587,s*.346],[-1.675,.811,s*.421],.021);
    p.bar(slate,[-1.483,.562,s*.349],[-1.659,.809,s*.421],.019);
    p.box(ink,[.166,.038,.075],[-1.628,.801,s*.418],.012,[0,0,.151]);
    p.panel(0x008bea,[[-1.875,.632],[-1.875,.866],[-1.84,.899],[-1.438,.941],
      [-1.36,.869],[-1.508,.698],[-1.599,.754],[-1.81,.726]],s*.961,.025,.008);
    p.panel(0x007ce0,[[-1.783,.817],[-1.471,.862],[-1.724,.954]],s*.415,.012,.004);
    p.panel(deep,[[-1.677,.461],[-1.607,.604],[-1.318,.632],[-1.25,.459]],s*.572,.038);
    // 深色饰板内的一排散热鳍片。
    p.box(ink,[.468,.023,.305],[-1.279,.651,.218*s],.008);
    for (let i=0;i<7;i++) p.box(0x343e4c,[.031,.022,.273],
      [-1.47+i*.064,.669,.218*s],.008,[0,0,.27]);
    p.tube(blue,[[-1.541,.599,.452*s],[-1.3,.64,.473*s],[-1.043,.665,.49*s],
      [-.818,.638,.489*s],[-.763,.603,.533*s]],.027);
  }
  // 尾翼后缘略低，近距离追尾时仍能看清黄色色带。三道蓝色导流槽横跨两端，中央保留两条黄带。
  const wingProfile = [
    [-1.395,.86],[-1.41,.886],[-1.467,.896],[-1.625,.875],[-1.785,.843],
    [-1.838,.837],[-1.852,.832],[-1.851,.807],[-1.791,.8],[-1.617,.821],
    [-1.478,.834],[-1.418,.837],
  ];
  const limits = [-.961,-.415,-.191,.191,.415,.961];
  for (let i=1;i<limits.length;i++) {
    const rings=[limits[i-1],limits[i]].map(z=>wingProfile.map(([x,y])=>[x,y,z]));
    p.add(i%2 ? 0x0096f9 : gold,loftRings(rings,true));
  }
  for(const s of sides) for(let i=0;i<3;i++) {
    p.box(0x0072cf,[.018,.008,.527],[-1.538-i*.088,.888-i*.016,.686*s],.003,[0,0,.164]);
  }
  p.box(0x007ade,[.016,.018,1.901],[-1.85,.812,0],.005);
}

// 胎体、两道深沟、圆肩和凹入的轮辋以同一个轮轴为基准。
function wheel(tyreWidth) {
  // 轮胎与轮辋在同一圆截面上放样，前后轮宽度各自取自物理底盘。
  const radius = .382, scale = tyreRadius / radius;
  const width = tyreWidth / scale;
  const rim = new Parts(), w = width / 2;
  const section = [
    [.188,-1],[.309,-1],[.334,-.989],[.354,-.952],[.371,-.887],
    [.378,-.827],[.38,-.74],[radius,-.44],[radius,-.32],
    [.374,-.305],[.374,-.264],[radius,-.248],[radius,0],
    [radius,.248],[.374,.264],[.374,.305],[radius,.32],
    [radius,.44],[.38,.74],[.378,.827],[.371,.887],[.354,.952],
    [.334,.989],[.309,1],[.188,1],[.188,-1],
  ];
  const tyre = new THREE.LatheGeometry(section.map(([r,t])=>new THREE.Vector2(r,t*w)),72);
  // 只让胎面包住印纹。侧壁保留平整橡胶，车轮自转时不会有纹块飞出。
  const {uv}=tyre.attributes;
  for(let i=0;i<uv.count;i++) {
    const [,t]=section[i%section.length];
    uv.setXY(i,uv.getX(i)*4,.5+.5*t);
  }
  tyre.rotateX(halfPi);
  rim.disc(0x0f1116,.192,width-.112,[0,0,0]);
  rim.ring(0x191b21,.207,.009,[0,0,w-.003]);
  rim.ring(0x25252b,.273,.002,[0,0,w+.001]);
  rim.ring(0x474950,.191,.011,[0,0,w-.005]);
  rim.ring(0x808187,.196,.0035,[0,0,w+.003]);
  rim.ring(0x161921,.178,.008,[0,0,w-.013]);
  rim.disc(0x555862,.142,.014,[0,0,w-.052]);
  rim.ring(0x72757b,.13,.004,[0,0,w-.044]);
  rim.disc(0x252732,.095,.03,[0,0,w-.034]);
  for (let i=0;i<12;i++) {
    const a=i*Math.PI/6;
    const at=(r,z,offset=0)=>[r*Math.cos(a+offset),r*Math.sin(a+offset),z];
    // 细辐条从低位轮心向外拱起，孔底露出通风制动盘。
    rim.box(0x20232c,[.136,.018,.025],at(.121,w-.017),.005,[0,-.127,a,"ZYX"]);
    rim.disc(0x11131c,.008,.004,at(.113,w-.044,.229),undefined,8);
    if (i%2) {
      rim.disc(0x12151d,.016,.015,at(.059,w-.004),undefined,10);
      rim.disc(0x969699,.009,.019,at(.059,w-.002),undefined,6);
    }
  }
  rim.disc(0x252833,.079,.036,[0,0,w-.023]);
  rim.disc(0x444750,.043,.021,[0,0,w-.002],undefined,10);
  rim.disc(0x171a23,.032,.02,[0,0,w+.004],undefined,10);
  const print=new THREE.PlaneGeometry(.666,.666).translate(0,0,w+.0035);
  const size = geo => geo.scale(scale,scale,scale);
  return { tyre: size(tyre), rim: size(rim.finish()), print: size(print) };
}

// 同一幅纹理控制胎面底色和法线起伏。沿圆周无缝重复四次，左右排水槽错开半节。
export function treadMap() {
  const map=printMap(1024,512,c=>{
    c.fillStyle="#b8b8b8";
    c.fillRect(0,0,1024,512);
    const line=(points,w,color)=>{
      c.lineWidth=w;
      c.strokeStyle=color;
      c.beginPath();
      for(const pt of points)c.lineTo(...pt);
      c.stroke();
    };
    function cut(points,w) {
      line(points,w+3,"#dadada");
      line(points,w,"#424242");
      line(points,w*.48,"#212121");
    }
    c.lineJoin="round";
    c.lineCap="round";
    c.translate(0,256);
    for(const s of sides) {
      c.save();
      c.scale(1,s);
      c.translate(s*13,0);
      cut([[-28,73],[1052,73]],16);
      cut([[-28,163],[1052,163]],8);
      for(let i=-1;i<17;i++) {
        const x=i*64;
        cut([[x,-1],[x-14,38],[x-19,76],[x-43,118],[x-49,161],[x-55,212],[x-60,238]],10);
        cut([[x-12,99],[x-11,135],[x-21,160]],5);
        cut([[x-20,180],[x-24,218]],4);
      }
      c.restore();
    }
    cut([[0,0],[1024,0]],5);
  });
  map.wrapS=THREE.RepeatWrapping;
  return map;
}

// 单一图集放置车头及两侧的印花，同款车换号只换图集，不重建车体。
export function kartPrint(number) {
  return printMap(1024,512,c=>{
    c.fillStyle = "#090b12";
    c.textAlign = "center";
    c.textBaseline = "middle";
    // 方形切角的赛车号，两个孔洞透出底色。
    if (/^8{1,2}$/.test(number)) {
      const count=String(number).length;
      for(let i=0;i<count;i++) {
        c.save();
        c.translate(182+(i-(count-1)/2)*171,229);
        c.scale(count===2?.62:1,1);
        c.beginPath();
        c.roundRect(-126,-174,252,185,48);
        c.roundRect(-126,-11,252,185,48);
        c.fill();
        c.clearRect(-30,-107,60,61);
        c.clearRect(-30,46,60,61);
        c.restore();
      }
    } else {
      c.font = "900 398px Arial, sans-serif";
      c.fillText(number,184,227,320);
    }
    c.fillStyle = "#ffe51c";
    c.font = "italic 900 105px Arial, sans-serif";
    c.fillText("SPEED",578,126,349);
    c.font = "italic 900 63px Arial, sans-serif";
    c.fillText("NOW",853,142,148);
    c.fillStyle = "#136496";
    c.font = "italic 900 95px Arial, sans-serif";
    c.fillText("F01-SUPER",700,394,569);
    // 复用同一张印花图集的中间空白区，斜纹端条与中央字标随车尾透视。
    c.save();
    c.translate(470,198);
    c.beginPath();
    c.rect(0,0,270,112);
    c.clip();
    const enamel = c.createLinearGradient(0,0,0,112);
    enamel.addColorStop(0,"#f7fdff");
    enamel.addColorStop(.55,"#e2e0ff");
    enamel.addColorStop(1,"#fffaff");
    c.fillStyle = enamel;
    c.fillRect(0,0,270,112);
    for (const edge of [0,270]) {
      c.save();
      c.translate(edge,edge ? 112 : 0);
      if (edge) c.rotate(Math.PI);
      c.transform(1,0,-.7,1,55,0);
      c.fillStyle="#232571";
      c.fillRect(-57,0,56,112);
      c.fillStyle="#6350c2";
      c.fillRect(-20,0,11,112);
      c.fillRect(5,0,6,112);
      c.restore();
    }
    c.fillStyle="#6350a6";
    c.fillRect(50,88,170,3);
    c.font='italic 900 54px "Microsoft YaHei", sans-serif';
    c.lineJoin="round";
    c.lineWidth=6;
    c.strokeStyle="#424180";
    c.strokeText("QQ飞车",134,54,184);
    c.fillStyle="#fff";
    c.fillText("QQ飞车",134,54,184);
    c.restore();
  });
}

export function tyrePrint() {
  return printMap(512,512,c=>{
    c.translate(256,256);
    c.fillStyle = c.strokeStyle = "#b98a32";
    c.lineWidth=9;
    c.font="bold 28px Arial";
    c.textAlign="center";
    for (let i=0;i<2;i++) {
      c.beginPath();
      c.arc(0,0,222,-.783,.783);
      c.stroke();
      const chars="QLY · SEASON 01";
      for (let j=0;j<chars.length;j++) {
        c.save();
        c.rotate((j-(chars.length-1)*.5)*.096);
        c.fillText(chars[j],0,-209);
        c.restore();
      }
      c.rotate(Math.PI);
    }
  });
}

function decals() {
  const patches = [];
  function add(rect,geo) {
    const [x,y,w,h]=rect;
    const uv=geo.attributes.uv;
    for(let i=0;i<uv.count;i++) uv.setXY(i,(x+w*uv.getX(i))/1024,1-(y+h*(1-uv.getY(i)))/512);
    patches.push(geo);
  }
  const num=[0,0,365,462];
  add(num,surface(1,1,(u,v)=>{
    const x = 1.377-v*.287;
    return [x,hoodHeight(x)+.009,.242*(.5-u)];
  }));
  for(const s of sides) {
    const side=(x,y,z,w,h)=>new THREE.PlaneGeometry(w,h).rotateY(s<0?Math.PI:0).translate(x,y,z*s);
    add(num,side(-.646,.219,.983,.223,.289));
    add([384,40,617,151],side(-.382,.467,.953,.629,.114));
    add([387,318,617,152],surface(16,5,(u,v)=>{
      const a=1.262*s+(.5-u)*.485;
      return lipStamp(a,.596+v*.238);
    }));
  }
  add([471,199,268,110],new THREE.PlaneGeometry(plate.w/shellScale.z,plate.h/shellScale.y)
    .rotateY(-halfPi).translate(plate.x/shellScale.x,plate.y/shellScale.y,0));
  return patches;
}

export function kartBodyGeometry() {
  const p=new Parts(), brakes=new Parts(), lamps=new Parts();
  const frame = new Parts(), seat = new Parts();
  cockpit(frame,seat);
  cockpitRails(p);
  bumper(p,lamps);
  nose(p);
  sidePods(p);
  wing(p);
  const leds = new Parts();
  rearPanel(frame,brakes,leds);
  return {
    shell:mergeGeometries([shellSize(p.finish()),frame.finish()]), seat:seat.finish(),
    brakes:brakes.finish(), lamps:mergeGeometries([shellSize(lamps.finish()), leds.finish()]),
    decals:shellSize(mergeGeometries(decals())),
    front:wheel(KART.frontW), rear:wheel(KART.rearW),
  };
}
