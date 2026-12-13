import * as T from "three";

// 建筑的局部 +Z 从赛道指向后场，正立面朝 -Z。换边时旋转整栋楼，文字无需镜像。
export function buildingFrame(ctx, s, side, offset, elevation) {
  const { i, f, y } = ctx.roadAt(s);
  const { pts, tan, nor } = ctx;
  const p = pts[i], q = pts[(i+1) % pts.length];
  const group = new T.Group();
  group.position.set(
    T.MathUtils.lerp(p.x,q.x,f) + nor[i].x*side*offset,
    elevation ?? y,
    T.MathUtils.lerp(p.y,q.y,f) + nor[i].y*side*offset
  );
  group.rotation.order = "YXZ";
  group.rotation.y = -Math.atan2(tan[i].y,tan[i].x) + (side < 0 ? Math.PI : 0);
  return group;
}

export function panelMap(width, height, draw) {
  const cv = document.createElement("canvas");
  cv.width = width;
  cv.height = height;
  draw(cv.getContext("2d"));
  const map = new T.CanvasTexture(cv);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  return map;
}

// 不同宽度、倾角和涂装的杆件共用单位立方体；贴花和板材按材质合并。
export function buildingParts(group) {
  const solid = new T.MeshStandardMaterial({ roughness:0.72, metalness:0.1 });
  const light = new T.MeshBasicMaterial({ toneMapped:false });
  const solids = new Map(), skins = new Map();
  const tmp = new T.Object3D();
  const v = new T.Vector3(), up = new T.Vector3(0,1,0);
  function instance(mat, color) {
    tmp.updateMatrix();
    if (!solids.has(mat)) solids.set(mat, []);
    solids.get(mat).push({ transform:tmp.matrix.clone(), color });
  }
  function box(color, x,y,z, w,h,d, pitch=0, roll=0, material=solid) {
    tmp.position.set(x,y,z);
    tmp.rotation.set(pitch,0,roll);
    tmp.scale.set(w,h,d);
    instance(material,color);
  }
  function beam(color, a,b, size) {
    tmp.position.fromArray(a);
    v.fromArray(b).sub(tmp.position);
    tmp.position.addScaledVector(v,0.5);
    tmp.scale.set(size,v.length(),size);
    tmp.quaternion.setFromUnitVectors(up,v.normalize());
    instance(solid,color);
  }
  // 四角依次为左下、右下、右上、左上。矩形 UV 可定位到同一图集的不同区域。
  function quad(mat, a,b,c,d, u=0,v=0,w=1,h=1) {
    if (!skins.has(mat)) skins.set(mat,{ pos:[], uv:[], idx:[] });
    const data = skins.get(mat), i = data.pos.length/3;
    data.pos.push(...a,...b,...c,...d);
    data.uv.push(u,v,u+w,v,u+w,v+h,u,v+h);
    data.idx.push(i,i+1,i+2,i,i+2,i+3);
  }
  function front(mat, x,y,z, width,height, ...uv) {
    const l=x+width/2, r=x-width/2, t=y+height/2, b=y-height/2;
    quad(mat,[l,b,z],[r,b,z],[r,t,z],[l,t,z],...uv);
  }
  function rail(x,y,z,width,height=1.06) {
    const count = Math.ceil(width/2.15);
    for (let i=0; i<=count; i++) box(0x525e64,x-width/2+width*i/count,y+height/2,z,0.055,height,0.055);
    for (const dy of [0.48,1]) box(0xb3b9b7,x,y+height*dy,z,width,0.055,0.06);
  }
  function finish() {
    const color = new T.Color(), unit = new T.BoxGeometry();
    for (const [mat,parts] of solids) {
      const m = new T.InstancedMesh(unit,mat,parts.length);
      parts.forEach(({transform,color:paint},i)=>{
        m.setMatrixAt(i,transform);
        m.setColorAt(i,color.set(paint));
      });
      m.castShadow = m.receiveShadow = mat === solid;
      group.add(m);
    }
    for (const [mat,data] of skins) {
      const geo = new T.BufferGeometry();
      geo.setAttribute("position",new T.Float32BufferAttribute(data.pos,3));
      geo.setAttribute("uv",new T.Float32BufferAttribute(data.uv,2));
      geo.setIndex(data.idx);
      geo.computeVertexNormals();
      const mesh = new T.Mesh(geo,mat);
      mesh.receiveShadow = !mat.isMeshBasicMaterial;
      group.add(mesh);
    }
  }
  return { box, beam, rail, quad, front, finish, light };
}

export function curtainGlass() {
  const map = panelMap(1024,256,c=>{
    for (let i=0; i<8; i++) {
      const x = i*128;
      const grad = c.createLinearGradient(0,0,0,256);
      grad.addColorStop(0,"#101f29");
      grad.addColorStop(0.25,"#345261");
      grad.addColorStop(0.62,"#577985");
      grad.addColorStop(0.65,"#2e4855");
      grad.addColorStop(1,"#162831");
      c.fillStyle = grad;
      c.fillRect(x,0,128,256);
      c.fillStyle = ["#b6e1fd14","#10182344","#25273722","#d9eaf530","#05091738"][i%5];
      c.fillRect(x,0,128,256);
      c.fillStyle = "#101d24";
      c.fillRect(x,0,5,256);
      c.fillRect(x,47,128,4);
      c.fillRect(x,230,128,8);
      c.fillStyle = "#cadae484";
      c.fillRect(x+5,0,2,256);
      if (i%3) {
        c.fillStyle = "#f7ecc793";
        c.fillRect(x+23,31,83,4);
      }
      if (i===2 || i===6) {
        c.fillStyle = "#ded5b02a";
        c.fillRect(x+6,50,120,86);
        for (let j=52; j<136; j+=5) c.fillRect(x+6,j,120,1);
      }
    }
  });
  return new T.MeshStandardMaterial({ map, roughness:0.21, metalness:0.52, envMapIntensity:0.58 });
}

// 屋面纵向锁边与板间搭接缝。顶面与檐口的实体厚度分开处理。
export function standingSeam(tint) {
  const map = panelMap(256,256,c=>{
    c.fillStyle = "#d9dcdd";
    c.fillRect(0,0,256,256);
    for (let i=0; i<256; i+=32) {
      c.fillStyle = "#8a9397";
      c.fillRect(i,0,3,256);
      c.fillStyle = "#f8fcff";
      c.fillRect(i+3,0,2,256);
    }
    c.fillStyle = "#909ba3";
    c.fillRect(0,0,256,2);
  });
  return new T.MeshStandardMaterial({ map, color:tint, roughness:0.68, metalness:0.26, side:T.DoubleSide });
}
