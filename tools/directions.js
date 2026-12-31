// Group similarly oriented local edges, allowing short breaks in the support.
function findDirections({width:w,height:h,data}) {
  const short=Math.min(w,h), bins=90, extent=Math.ceil(Math.hypot(w,h));
  const votes=Array.from({length:bins},()=>new Map());
  const cos=Array.from(votes,(_,k)=>Math.cos(k*Math.PI/bins));
  const sin=Array.from(votes,(_,k)=>Math.sin(k*Math.PI/bins));
  const step=Math.max(2,Math.round(short*.009));
  for(let y=step;y<h-step;y+=2) for(let x=step;x<w-step;x+=2) {
    const i=4*(y*w+x),a=4*step,b=a*w;
    if(!data[i+3]||!data[i-a+3]||!data[i+a+3]||!data[i-b+3]||!data[i+b+3]) continue;
    let dx=0,dy=0,power=0;
    for(let c=i;c<i+3;c++) {
      // Average the two sides of a square to reduce orientation bias on thin strokes.
      let u=0,v=0;
      for(let j=-step;j<=step;j++) {
        u+=data[c+a+j*w*4]-data[c-a+j*w*4];
        v+=data[c+b+j*4]-data[c-b+j*4];
      }
      u/=2*step+1;v/=2*step+1;
      if(u*u+v*v>power) {power=u*u+v*v;dx=u;dy=v;}
    }
    if(power<28*28) continue;
    const angle=Math.round(Math.atan2(-dx,dy)*bins/Math.PI);
    for(let d=-4;d<=4;d++) {
      const k=(angle+d+2*bins)%bins, u=cos[k],v=sin[k];
      const r=Math.round((y*u-x*v)/step);
      const t=Math.round((x*u+y*v+extent)/step);
      let row=votes[k].get(r);
      if(!row) votes[k].set(r,row=new Uint8Array(Math.ceil(2*extent/step)+1));
      row[t]=Math.max(row[t],Math.min(180,Math.sqrt(power))*(1-.1*Math.abs(d)));
    }
  }
  const candidates=[];
  votes.forEach((rows,k)=>rows.forEach((row,r)=>{
    let first=-1,last=-1,sum=0,count=0;
    function finish() {
      const span=last-first+1;
      if(count && span*step>=short*.22 && count/span>=.58) {
        const u=cos[k],v=sin[k],a=first*step-extent,b=last*step-extent;
        candidates.push({x1:a*u-r*step*v,y1:a*v+r*step*u,x2:b*u-r*step*v,y2:b*v+r*step*u,
          angle:k*2,score:sum*count/span,coverage:count/span});
      }
      first=-1;count=sum=0;
    }
    for(let t=0;t<row.length;t++) if(row[t]) {
      if(first>=0 && (t-last)*step>Math.max(step*3,short*.045)) finish();
      if(first<0) first=t;
      last=t;sum+=row[t];count++;
    }
    finish();
  }));
  const selected=[];
  for(const p of candidates.sort((a,b)=>b.score-a.score)) {
    const u=cos[p.angle/2],v=sin[p.angle/2];
    const duplicate=selected.some(q=>{
      const dx=(q.x1+q.x2-p.x1-p.x2)/2,dy=(q.y1+q.y2-p.y1-p.y2)/2;
      return Math.abs(Math.cos((p.angle-q.angle)*Math.PI/180))>.985 &&
        Math.abs(dx*v-dy*u)<short*.05 && Math.abs(dx*u+dy*v)<
        (Math.hypot(p.x2-p.x1,p.y2-p.y1)+Math.hypot(q.x2-q.x1,q.y2-q.y1))/2;
    });
    if(!duplicate) selected.push(p);
    if(selected.length===12) break;
  }
  return selected;
}

// A crossing of two lines alone is never evidence for convergence.
function convergence(lines,w,h) {
  const short=Math.min(w,h);
  const rays=lines.map(({x1,y1,x2,y2},index)=>{
    const length=Math.hypot(x2-x1,y2-y1),a=(y2-y1)/length,b=(x1-x2)/length;
    return {a,b,c:a*x1+b*y1,index,x:(x1+x2)/2,y:(y1+y2)/2,length};
  }).filter(r=>r.length>=short*.22);
  const det=(a,b)=>a.a*b.b-a.b*b.a;
  let best=null;
  for(const p of rays) for(const q of rays) {
    const d=det(p,q);
    if(p.index>=q.index || Math.abs(d)<.32) continue;
    const x=(p.c*q.b-q.c*p.b)/d,y=(p.a*q.c-q.a*p.c)/d;
    if(x<0||x>w||y<0||y>h) continue;
    const support=[];
    for(const r of rays) {
      if(Math.abs(r.a*x+r.b*y-r.c)>short*.021 || Math.hypot(x-r.x,y-r.y)<r.length*.28) continue;
      if(support.every(s=>Math.abs(det(s,r))>.14)) support.push(r);
    }
    if(support.length>=5 && (!best || support.length>best.indices.length))
      best={x,y,indices:support.map(r=>r.index)};
  }
  return best;
}

function directionStudio(host,image,w,h,segments,directions,points,record) {
  const panel=document.createElement('section');
  panel.className='studio';
  panel.innerHTML='<h3>Направления и геометрия</h3><nav></nav><canvas></canvas><p></p><button>Сохранить PNG</button>';
  host.append(panel);
  const canvas=panel.querySelector('canvas'),ctx=canvas.getContext('2d');
  const scale=1000/Math.max(w,h);
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  const options={},figures=record.figures;
  const detected=Object.values(figures).some(Boolean);
  for(const [key,label,enabled] of [
    ['auto','Автофигуры',true],['base','Границы',!detected],['extra','Прерывистые линии',!detected],['vp','Сход',!detected],
    ['thirds','Трети'],['cross','Диагонали'],['frame','Каркас'],['triangle','Ручной треугольник'],['circle','Ручной круг']
  ]) {
    const toggle=document.createElement('input'),wrap=document.createElement('label');
    toggle.type='checkbox';toggle.checked=!!enabled;toggle.onchange=paint;
    options[key]=toggle;wrap.append(toggle,label);panel.querySelector('nav').append(wrap);
  }
  const apex=[w*.5,h*.08],left=[w*.04,h*.93],right=[w*.96,h*.93];
  const center=[w*.5,h*.6],edge=[w*.5+Math.min(w,h)*.27,h*.6];
  const on=k=>options[k].checked;
  const actions=document.createElement('nav');
  panel.querySelector('canvas').after(actions);
  for(const [key,title] of [['triangle','треугольник'],['circle','окружность'],['diagonal','диагональ']]) {
    if(!figures[key]) continue;
    const label=document.createElement('label'),toggle=document.createElement('input');
    toggle.type='checkbox';toggle.checked=true;toggle.onchange=paint;
    options['show_'+key]=toggle;
    label.append(toggle,'Авто: '+title);actions.append(label);
    if(key==='diagonal') continue;
    const copy=document.createElement('button');copy.textContent='Уточнить: '+title;
    copy.onclick=()=>{
      if(key==='triangle') {
        figures.triangle.vertices.forEach((p,i)=>[apex,left,right][i].splice(0,2,p.x,p.y));
      } else {
        const {center:p,radius}=figures.circle;
        center.splice(0,2,p.x,p.y);edge.splice(0,2,p.x+radius,p.y);
      }
      toggle.checked=false;options[key].checked=true;paint();
    };
    actions.append(copy);
  }
  const handles=()=>[...(on('triangle')?[apex,left,right]:[]),...(on('circle')?[center,edge]:[])];
  let drag=null;
  function position(e) {
    const rect=canvas.getBoundingClientRect();
    return [Math.min(w,Math.max(0,(e.clientX-rect.left)*w/rect.width)),Math.min(h,Math.max(0,(e.clientY-rect.top)*h/rect.height))];
  }
  canvas.onpointerdown=e=>{
    const [x,y]=position(e);
    drag=handles().find(([u,v])=>Math.hypot(u-x,v-y)<w*18/canvas.clientWidth);
    if(drag) canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if(!drag) return;
    const [x,y]=position(e);
    if(drag===center) {edge[0]+=x-center[0];edge[1]+=y-center[1];}
    drag[0]=x;drag[1]=y;paint();
  };
  canvas.onpointerup=canvas.onpointercancel=()=>{drag=null;};
  function paint(event,clean=false) {
    ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    ctx.shadowBlur=0;ctx.clearRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
    ctx.shadowColor='#000b';ctx.shadowBlur=3;ctx.lineWidth=2/scale;
    function line(x,y,u,v) {ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();}
    const active=[...(on('base')?segments:[]),...(on('extra')?directions:[])];
    const vp=on('vp')?convergence(active,w,h):null;
    const notes=[];
    for(const s of active) {
      ctx.strokeStyle=s.coverage?'#ffcb51':'#63ede0';
      line(s.x1,s.y1,s.x2,s.y2);
    }
    if(on('auto')) {
      const {triangle,circle,diagonal}=figures;
      ctx.strokeStyle=ctx.fillStyle='#e8abff';ctx.lineWidth=3/scale;
      function dot(p) {ctx.beginPath();ctx.arc(p.x,p.y,5/scale,0,Math.PI*2);ctx.fill();}
      if(!detected) notes.push('Недостаточно опор для композиционной фигуры.');
      if(triangle && on('show_triangle')) {
        const [a,b,c]=triangle.vertices;
        if(triangle.source==='group') ctx.setLineDash([8,4]);
        line(a.x,a.y,b.x,b.y);line(b.x,b.y,c.x,c.y);line(c.x,c.y,a.x,a.y);
        ctx.setLineDash([]);
        triangle.vertices.forEach(dot);triangle.anchors.forEach(dot);
        notes.push('Треугольник: '+(triangle.source==='edges'?'пересечения границ':triangle.source==='group'?'группа пятен без сплошных сторон':'центры масс и акценты')+
          ', сторон с опорой на границы: '+triangle.edges+'/3.');
      }
      if(circle && on('show_circle')) {
        const {center:p,radius:r,bins}=circle;
        ctx.setLineDash([6,4]);
        ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);ctx.stroke();
        ctx.setLineDash([]);
        for(const k of bins||[]) {
          const angle=k*Math.PI/24-Math.PI;
          ctx.beginPath();ctx.arc(p.x,p.y,r,angle,angle+Math.PI/24);ctx.stroke();
        }
        circle.anchors.forEach(dot);
        notes.push(bins?'Окружность: '+circle.sectors+'/48 секторов с опорой на контур. Пунктир — продолжение.':
          'Кольцо из пятен: '+circle.anchors.length+' опор, разброс радиуса '+Math.round(100*circle.error)+'%.');
      }
      if(diagonal && on('show_diagonal')) {
        const a=diagonal.anchors[0],b=diagonal.anchors.at(-1);
        ctx.setLineDash([5,3]);line(a.x,a.y,b.x,b.y);ctx.setLineDash([]);
        diagonal.anchors.forEach(dot);notes.push('Диагональ · число опор: '+diagonal.anchors.length+'.');
      }
      ctx.lineWidth=2/scale;
    }
    if(on('vp')) {
      if(vp) {
        ctx.strokeStyle='#ff719b';ctx.setLineDash([4,3]);
        for(const i of vp.indices) {
          const s=active[i];line((s.x1+s.x2)/2,(s.y1+s.y2)/2,vp.x,vp.y);
        }
        ctx.setLineDash([]);ctx.fillStyle='white';ctx.beginPath();ctx.arc(vp.x,vp.y,5/scale,0,Math.PI*2);ctx.fill();
        notes.push('Возможный сход ('+Math.round(100*vp.x/w)+'%, '+Math.round(100*vp.y/h)+'%): '+vp.indices.length+' направлений. Розовый пунктир — продолжения, не обнаруженный горизонт.');
      } else notes.push('Недостаточно согласованных направлений для точки схода.');
    }
    ctx.strokeStyle='#ffffffde';
    if(on('thirds')) {
      const nodes=[];
      for(const i of [1,2]) {
        line(i*w/3,0,i*w/3,h);line(0,i*h/3,w,i*h/3);
        for(const j of [1,2]) nodes.push([i*w/3,j*h/3]);
      }
      const nearest=Math.min(...points.flatMap(p=>nodes.map(([x,y])=>Math.hypot(x-p.x,y-p.y))));
      if(Number.isFinite(nearest)) notes.push('Ближайший базовый акцент к узлу третей: '+(100*nearest/Math.min(w,h)).toFixed(1)+'% короткой стороны.');
    }
    if(on('frame')||on('cross')) {
      const {lines}=armatureGeometry(w,h);
      for(const [a,b] of on('frame')?lines:lines.slice(0,2)) line(...a,...b);
    }
    if(on('triangle')) {line(...left,...apex);line(...apex,...right);line(...right,...left);}
    if(on('circle')) {
      ctx.beginPath();ctx.arc(...center,Math.hypot(edge[0]-center[0],edge[1]-center[1]),0,2*Math.PI);ctx.stroke();
    }
    if(handles().length) {
      notes.push('Перетаскивайте белые маркеры. Фигуры — ручная гипотеза.');
      if(!clean) for(const p of handles()) {
        ctx.fillStyle='white';ctx.beginPath();ctx.arc(...p,6/scale,0,2*Math.PI);ctx.fill();
      }
    }
    canvas.style.touchAction=handles().length?'none':'auto';
    panel.querySelector('p').textContent=notes.join(' ');
    record.overlay={visible:Object.keys(options).filter(on),apex,left,right,center,edge,vp};
  }
  panel.querySelector(':scope > button').onclick=()=>{
    paint(null,true);
    Object.assign(document.createElement('a'),{download:'directions.png',href:canvas.toDataURL()}).click();
    paint();
  };
  paint();
}

function directionChecks() {
  const w=400,h=300,ctx=frame(w,h);
  const reset=()=>{ctx.fillStyle='white';ctx.fillRect(0,0,w,h);};
  function stroke(x,y,u,v) {
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
  }
  const detect=()=>findDirections(ctx.getImageData(0,0,w,h));
  ctx.lineWidth=4;
  reset();
  const flat=detect().length===0;
  for(let i=20;i<300;i+=45) stroke(0,i,400,i);
  const parallel=detect();
  reset();stroke(0,0,400,300);stroke(400,0,0,300);
  const cross=detect();
  reset();
  for(const [x,y] of [[0,0],[0,130],[0,290],[130,300],[370,300],[400,160],[400,20]]) stroke(x,y,200,120);
  const rays=detect(),vp=convergence(rays,w,h);
  reset();ctx.setLineDash([24,7]);stroke(30,260,365,50);
  const broken=closestLine([30,260,365,50],detect(),300);
  return [
    ['Пустое поле',flat],
    ['Параллели без схода',parallel.length>=3&&!convergence(parallel,w,h)],
    ['Крест без схода',cross.length>=2&&!convergence(cross,w,h)],
    ['Прерывистая диагональ',!!broken?.match],
    ['Сход лучей в пределах 10 px',!!vp&&Math.hypot(vp.x-200,vp.y-120)<=10]
  ];
}
