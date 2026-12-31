// All coordinates are in the worker image. No reference annotations or guide
// positions participate in the search.
function findFigures(map, points, lines) {
  const {width:w,height:h,light,labels,masses}=map;
  const s=Math.min(w,h), best={triangle:null,circle:null,diagonal:null};
  if(s<24) return best;
  // Reject dense high-frequency textures before searching combinations.
  if(map.detail.reduce((n,v)=>n+Number(v>120),0)>.45*w*h) return best;
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const nodes=[];
  for(const p of [...masses.filter(m=>m.share<.32),...points]) {
    if(nodes.length===14) break;
    if(nodes.every(q=>dist(p,q)>.095*s)) nodes.push({x:p.x,y:p.y,source:p.id?'mass':'accent'});
  }
  function keep(key,score,shape) {
    if(!best[key] || best[key].score<score) best[key]={...shape,score};
  }
  function side(a,b) {
    const length=dist(a,b),u=(b.x-a.x)/length,v=(b.y-a.y)/length;
    const off=p=>Math.abs((p.x-a.x)*v-(p.y-a.y)*u);
    const along=p=>((p.x-a.x)*u+(p.y-a.y)*v)/length;
    const inside=nodes.filter(p=>along(p)>.14 && along(p)<.86 && off(p)<s*.032);
    let overlap=0;
    for(const l of lines) {
      const p={x:l.x1,y:l.y1},q={x:l.x2,y:l.y2};
      if(Math.max(off(p),off(q))>s*.055) continue;
      const t=along(p),r=along(q);
      overlap=Math.max(overlap,Math.min(1,Math.max(t,r))-Math.max(0,Math.min(t,r)));
    }
    return {inside,overlap};
  }
  function triangle(a,b,c,source) {
    const lengths=[dist(a,b),dist(b,c),dist(c,a)];
    const area=Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))/2;
    if(area<w*h*.055 || Math.min(...lengths)<.24*s || Math.min(...lengths)<.38*Math.max(...lengths)) return;
    const sides=[side(a,b),side(b,c),side(c,a)];
    const edges=sides.filter(t=>t.overlap>=.38).length;
    const anchors=sides.flatMap(t=>t.inside);
    const supports=sides.filter(t=>t.overlap>=.38 || t.inside.length).length;
    const isolated=masses.filter(m=>m.share<.32);
    const trio=isolated.length===3 && [a,b,c].every(p=>p.source==='mass');
    // A group can imply a side even when there is no drawn contour.
    // Require separate interior anchors, not a vertex reused on two sides.
    const vertices=[a,b,c];
    const supported=sides.map((side,i)=>side.inside.filter(p=>
      !vertices.includes(p) && dist(p,vertices[i])>.22*lengths[i] &&
      dist(p,vertices[(i+1)%3])>.22*lengths[i]));
    const distinct=new Set(supported.flat());
    const implied=source==='nodes' && !edges && supported.filter(side=>side.length).length>=2 &&
      distinct.size>=2 && (distinct.size+3)>=nodes.length*.65 &&
      [...vertices,...distinct].filter(p=>p.source==='mass').length>=4;
    if(source==='edges' ? edges<3 : !trio && !implied && (supports<2 || !edges)) return;
    if(implied) source='group';
    keep('triangle',area/(w*h)*(1+supports+edges),{vertices:[a,b,c],source,edges,anchors});
  }
  function ring(center,radius) {
    if(radius<s*.17 || radius>s*.53 || center.x<0 || center.x>w || center.y<0 || center.y>h) return;
    // Initial triples may contain displaced points. Refit the centre and radius
    // against the whole neighbourhood, not only the three seed anchors.
    const pool=nodes.filter(p=>Math.abs(dist(p,center)-radius)<.075*s);
    if(pool.length<5) return;
    const mean=key=>pool.reduce((v,p)=>v+p[key],0)/pool.length;
    const mx=mean('x'),my=mean('y');
    let xx=0,xy=0,yy=0,xr=0,yr=0;
    for(const p of pool) {
      const x=p.x-mx,y=p.y-my,r2=(x*x+y*y)/2;
      xx+=x*x;xy+=x*y;yy+=y*y;xr+=x*r2;yr+=y*r2;
    }
    const det=xx*yy-xy*xy;
    if(det<.08*(xx+yy)**2) return;
    center={x:mx+(xr*yy-yr*xy)/det,y:my+(yr*xx-xr*xy)/det};
    radius=pool.reduce((v,p)=>v+dist(p,center),0)/pool.length;
    if(radius<.17*s || radius>.53*s || center.x<0 || center.x>w || center.y<0 || center.y>h) return;
    const anchors=pool.filter(p=>Math.abs(dist(p,center)-radius)<Math.min(.045*s,.15*radius));
    if(anchors.length<Math.max(5,Math.ceil(nodes.length*.55))) return;
    const angles=anchors.map(p=>Math.atan2(p.y-center.y,p.x-center.x)).sort((a,b)=>a-b);
    const gaps=angles.map((a,i)=>(angles[i+1]??angles[0]+2*Math.PI)-a);
    const error=Math.sqrt(anchors.reduce((v,p)=>v+(dist(p,center)-radius)**2,0)/anchors.length)/radius;
    if(Math.max(...gaps)>Math.PI*.64 || error>(anchors.length===5 ? .055 : .105)) return;
    keep('circle',(1-error)*anchors.length/Math.max(6,nodes.length),{center,radius,anchors,error,source:'nodes'});
  }
  for(let i=0;i<nodes.length;i++) for(let j=i+1;j<nodes.length;j++) {
    const a=nodes[i],b=nodes[j],dx=b.x-a.x,dy=b.y-a.y,len=dist(a,b);
    if(len>.44*s && Math.min(Math.abs(dx),Math.abs(dy))>.22*len) {
      const {inside,overlap}=side(a,b);
      const chain=[a,...inside,b];
      const massCount=chain.filter(p=>p.source==='mass').length;
      if(inside.length && (massCount>=3 || overlap>.38 && inside.length>=2))
        keep('diagonal',len/s*(inside.length+overlap),{anchors:[a,...inside,b],overlap});
    }
    for(let k=j+1;k<nodes.length;k++) {
      const c=nodes[k],u=c.x-a.x,v=c.y-a.y,d=2*(dx*v-dy*u);
      if(Math.abs(d)<.035*s*s) continue;
      triangle(a,b,c,'nodes');
      const x=(len*len*v-(u*u+v*v)*dy)/d,y=((u*u+v*v)*dx-len*len*u)/d;
      ring({x:x+a.x,y:y+a.y},Math.hypot(x,y));
    }
  }
  function intersect(p,q) {
    const x=p.x2-p.x1,y=p.y2-p.y1,u=q.x2-q.x1,v=q.y2-q.y1,d=x*v-y*u;
    if(Math.abs(d)<.25*Math.hypot(x,y)*Math.hypot(u,v) || !d) return;
    const t=((q.x1-p.x1)*v-(q.y1-p.y1)*u)/d;
    const pt={x:p.x1+x*t,y:p.y1+y*t};
    if(pt.x>=0 && pt.x<=w && pt.y>=0 && pt.y<=h) return pt;
  }
  for(let i=0;i<lines.length;i++) for(let j=i+1;j<lines.length;j++) {
    const a=intersect(lines[i],lines[j]);
    if(!a) continue;
    for(let k=j+1;k<lines.length;k++) {
      const b=intersect(lines[j],lines[k]),c=intersect(lines[k],lines[i]);
      if(b&&c) triangle(a,b,c,'edges');
    }
  }
  // Vote along luminance normals, then verify angular coverage independently.
  const cell=Math.max(2,Math.round(s*.02)),cols=Math.ceil(w/cell),rows=Math.ceil(h/cell);
  const edges=[],d=Math.max(1,Math.round(s*.01));
  for(let y=d;y<h-d;y+=2) for(let x=d;x<w-d;x+=2) {
    const i=y*w+x;
    if(!labels[i]||!labels[i-d]||!labels[i+d]||!labels[i-d*w]||!labels[i+d*w]) continue;
    const dx=light[i+d]-light[i-d],dy=light[i+d*w]-light[i-d*w],m=Math.hypot(dx,dy);
    if(m>22) edges.push({x,y,u:dx/m,v:dy/m});
  }
  for(let r=Math.max(4,Math.round(.16*s));r<=s*.5;r+=cell) {
    const votes=new Uint32Array(cols*rows);
    for(const p of edges) for(const sign of [-1,1]) {
      const x=Math.floor((p.x+sign*r*p.u)/cell),y=Math.floor((p.y+sign*r*p.v)/cell);
      if(x>=0&&x<cols&&y>=0&&y<rows) votes[y*cols+x]++;
    }
    let bin=0;
    for(let i=1;i<votes.length;i++) if(votes[i]>votes[bin]) bin=i;
    if(votes[bin]<8) continue;
    const center={x:(bin%cols+.5)*cell,y:(Math.floor(bin/cols)+.5)*cell};
    const sectors=new Set();
    for(const p of edges) {
      const dx=p.x-center.x,dy=p.y-center.y,len=Math.hypot(dx,dy);
      if(Math.abs(len-r)<cell && Math.abs(dx*p.u+dy*p.v)>.96*len)
        sectors.add(Math.floor((Math.atan2(dy,dx)+Math.PI)*24/Math.PI)%48);
    }
    // Partial arcs need coverage around the centre and a concentrated vote.
    const quadrants=[0,0,0,0];
    for(const k of sectors) quadrants[Math.floor(k/12)]++;
    const arcs=sectors.size>=20 && Math.min(...quadrants)>=3 &&
      votes[bin]>=Math.max(12,edges.length*.012);
    if(sectors.size<37 && !arcs) continue;
    // Smoothing splits a narrow stroke into two concentric responses.
    // Recover the radius from the unsmoothed luminance across both flanks.
    const raw=map.originalLight;
    let sum=0,weight=0;
    for(const k of sectors) {
      const angle=(k+.5)*Math.PI/24-Math.PI,u=Math.cos(angle),v=Math.sin(angle);
      let prev;
      for(let t=Math.max(1,r-3*cell);t<=r+3*cell;t++) {
        const x=Math.round(center.x+t*u),y=Math.round(center.y+t*v);
        if(x<0||x>=w||y<0||y>=h||!labels[y*w+x]) {prev=undefined;continue;}
        const value=raw[y*w+x];
        if(prev!==undefined) {
          const change=Math.abs(value-prev);
          weight+=change;sum+=(t-.5)*change;
        }
        prev=value;
      }
    }
    const radius=weight?sum/weight:r;
    keep('circle',sectors.size/48,{center,radius,sectors:sectors.size,source:sectors.size>=37?'edges':'arcs',anchors:[],bins:[...sectors]});
  }
  return best;
}

// Exercise the same worker as file uploads, including tonal segmentation.
async function figureChecks() {
  const ctx=frame(320,320), tests=[];
  async function sample(label,draw,accept) {
    ctx.fillStyle='white';ctx.fillRect(0,0,320,320);
    ctx.fillStyle=ctx.strokeStyle='#222';ctx.lineWidth=5;
    ctx.beginPath();draw();
    const {composition:{figures}}=await compute(ctx.getImageData(0,0,320,320));
    tests.push([label,!!accept(figures),Object.keys(figures).filter(k=>figures[k])]);
  }
  function dots(points) {
    for(const [x,y] of points) {ctx.beginPath();ctx.arc(x,y,22,0,2*Math.PI);ctx.fill();}
  }
  const empty=f=>!Object.values(f).some(Boolean);
  await sample('Пустой фон',()=>{},empty);
  await sample('Два пятна',()=>dots([[65,60],[245,230]]),empty);
  const corners=[[160,48],[52,255],[268,255]];
  const aligned=(pts,targets)=>targets.every(([x,y])=>pts.some(p=>Math.hypot(p.x-x,p.y-y)<12));
  await sample('Три массы',()=>dots(corners),f=>f.triangle&&aligned(f.triangle.vertices,corners));
  await sample('Треугольный контур',()=>{
    for(const p of corners) ctx.lineTo(...p);
    ctx.closePath();ctx.stroke();
  },f=>f.triangle&&aligned(f.triangle.vertices,corners));
  const circle=f=>f.circle && Math.hypot(f.circle.center.x-145,f.circle.center.y-170)<12 && Math.abs(f.circle.radius-94)<12;
  await sample('Смещённый круг',()=>{ctx.arc(145,170,94,0,2*Math.PI);ctx.fill();},circle);
  await sample('Кольцо из пятен',()=>dots(Array.from({length:6},(_,i)=>[145+94*Math.cos(i*Math.PI/3),170+94*Math.sin(i*Math.PI/3)])),circle);
  const axis=[[50,260],[120,195],[190,130],[260,65]];
  await sample('Диагональный ряд',()=>dots(axis),f=>f.diagonal&&aligned(f.diagonal.anchors,axis)&&!f.triangle&&!f.circle);
  await sample('Случайная фактура',()=>{
    let seed=41;
    for(let y=0;y<320;y+=4) for(let x=0;x<320;x+=4) {
      seed=(1664525*seed+1013904223)>>>0;
      if(seed>2147483647) ctx.fillRect(x,y,4,4);
    }
  },empty);
  await sample('Прямоугольник',()=>ctx.fillRect(60,80,200,160),empty);
  await sample('Горизонтальный ряд',()=>dots([[45,160],[120,160],[195,160],[270,160]]),empty);
  const pyramid=f=>f.triangle&&aligned(f.triangle.vertices,corners)&&!f.circle;
  await sample('Пирамида без основания',()=>dots([...corners,[109,152],[212,150]]),pyramid);
  await sample('Треугольник из шести масс',()=>dots([...corners,[101,149],[216,151],[155,251]]),pyramid);
  const arc=(start,end)=>{
    ctx.beginPath();ctx.arc(145,170,94,start,end);ctx.stroke();
  };
  await sample('Четыре отдельные дуги',()=>{
    for(let i=0;i<4;i++) arc(i*Math.PI/2,i*Math.PI/2+.70);
  },circle);
  await sample('Одна дуга — не окружность',()=>arc(.1,2.7),f=>!f.circle);
  await sample('Две противоположные дуги',()=>{arc(0,1);arc(Math.PI,Math.PI+1);},f=>!f.circle);
  await sample('Четыре угла квадрата',()=>dots([[65,65],[255,65],[255,255],[65,255]]),f=>!f.circle&&!f.triangle);
  await sample('Кольцо с неодинаковыми интервалами',()=>dots([0,.9,1.85,3.05,4.3,5.2].map((a,i)=>{
    const r=[83,101,91,104,86,99][i];
    return [145+r*Math.cos(a),170+r*Math.sin(a)];
  })),circle);
  return tests;
}

document.querySelector('#figureTest').onclick=async event=>{
  const button=event.currentTarget,panel=document.querySelector('#figureResults');
  const summary=panel.querySelector('summary'),list=panel.querySelector('div');
  button.disabled=true;panel.hidden=false;panel.open=true;
  summary.textContent='Проверка фигур…';list.replaceChildren();
  try {
    const tests=await figureChecks();
    summary.textContent='Фигуры: '+tests.filter(t=>t[1]).length+'/'+tests.length;
    for(const [name,ok] of tests) {
      const line=document.createElement('div');
      line.textContent=(ok?'✓ ':'✗ ')+name;list.append(line);
    }
  } catch(error) {summary.textContent=String(error);}
  finally {button.disabled=false;}
};
