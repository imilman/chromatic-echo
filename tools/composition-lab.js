// Polygon and segments traced on unmarked 260 px previews, before scoring.
// Coordinates use preview pixels; convert to the worker's actual aspect ratio.
const references={
  '1.jpeg':[220,260,'Плод',[[105,110],[112,92],[134,85],[152,91],[161,109],[155,129],[134,139],[114,132]],[[26,100,100,25],[73,130,70,249]]],
  '5.jpeg':[260,227,'Фигура',[[98,166],[112,108],[129,62],[129,44],[145,38],[173,65],[185,112],[177,172],[111,181]],[[0,115,106,115]]],
  '12.jpeg':[232,260,'Синяя юбка',[[95,126],[156,139],[171,181],[169,229],[148,225],[116,164],[93,154]],[[17,0,17,92],[91,150,141,140]]],
  '22.webp':[198,260,'Красная складка',[[32,182],[104,157],[102,181],[52,213]],[[33,184,108,157],[44,211,108,173]]],
  '25.jpg':[260,130,'Тёмный костюм слева',[[24,128],[42,51],[65,29],[80,41],[75,84],[90,129]],[[0,124,135,116],[180,0,180,42]]]
};

function compositionMetrics(raw,coarse,negative,result) {
  const {width:w,height:h,labels,masses}=coarse;
  const visible=labels.reduce((n,id)=>n+Number(id!==0),0);
  const mean=coarse.light.reduce((s,v,i)=>s+(labels[i]?v:0),0)/Math.max(1,visible);
  let total=0,x=0,y=0;
  // Relative light/dark deviation, not a semantic estimate of visual weight.
  const border=new Set();
  for(let i=0;i<labels.length;i++) {
    if(!labels[i]) continue;
    const u=i%w,v=Math.floor(i/w),weight=Math.abs(coarse.light[i]-mean);
    x+=(u+.5)*weight; y+=(v+.5)*weight; total+=weight;
    if(!u||!v||u===w-1||v===h-1) border.add(labels[i]);
  }
  const balance=total?{x:x/total/w,y:y/total/h}:null;
  const pauses=negative.map((v,i)=>v<128?0:border.has(labels[i])?1:2);
  // Only report repeated forms if three similar masses lie in one row.
  let rhythm=null;
  for(const m of raw.masses) {
    const group=raw.masses.filter(p=>p.tone===m.tone && Math.abs(p.y-m.y)<h*.1 &&
      Math.min(p.size,m.size)>.55*Math.max(p.size,m.size)).sort((a,b)=>a.x-b.x);
    if(group.length<3 || group.length<=(rhythm?.ids.length||0)) continue;
    const gaps=group.slice(1).map((p,i)=>(p.x-group[i].x)/w);
    const avg=gaps.reduce((a,b)=>a+b)/gaps.length;
    if(avg>.01) rhythm={ids:group.map(p=>p.id),gaps,cv:Math.sqrt(gaps.reduce((s,d)=>s+(d-avg)**2,0)/gaps.length)/avg};
  }
  const segments=['horizontal','vertical','diagonal'].flatMap(kind=>result[kind]
    .filter(l=>!l.accentAxis&&!l.regionAxis).map(l=>({...(l.supported||l),kind})));
  return {balance,rhythm,segments,masses,labels,pauses,rawLabels:raw.labels,rawMasses:raw.masses};
}

function closestLine([x,y,u,v],segments,short) {
  const length=Math.hypot(u-x,v-y), dx=(u-x)/length,dy=(v-y)/length;
  let best=null;
  for(const {x1,y1,x2,y2} of segments) {
    const a=x2-x1,b=y2-y1;
    if(!Math.hypot(a,b)) continue;
    const angle=Math.atan2(Math.abs(a*dy-b*dx),Math.abs(a*dx+b*dy))*180/Math.PI;
    const offset=Math.abs(((x1+x2)/2-x)*dy-((y1+y2)/2-y)*dx)/short;
    const s=(x1-x)*dx+(y1-y)*dy,t=(x2-x)*dx+(y2-y)*dy;
    const overlap=Math.max(0,Math.min(length,Math.max(s,t))-Math.max(0,Math.min(s,t)))/length;
    const score=overlap*Math.exp(-angle/10-offset/.05);
    const match=angle<=10 && offset<=.05 && overlap>=.4;
    if(overlap && (!best || match>best.match || (match===best.match && score>best.score)))
      best={angle,offset,overlap,score,match};
  }
  return best;
}

function compositionView(article,image,row,data) {
  const {width:w,height:h}=row;
  const [pw,ph,title,poly,lines]=references[row.reference]??[w,h,null,[],[]];
  const mask=frame(w,h);
  mask.beginPath();
  for(const [x,y] of poly) mask.lineTo(x*w/pw,y*h/ph);
  mask.closePath();mask.fill();
  const pixels=mask.getImageData(0,0,w,h).data;
  const fit=(labels,masses)=>{
    const hits=new Map();
    let area=0;
    for(let i=0;i<labels.length;i++) if(pixels[4*i+3]>=128) {
      area++;hits.set(labels[i],(hits.get(labels[i])||0)+1);
    }
    return masses.reduce((best,m)=>{
      const n=hits.get(m.id)||0,iou=n/(area+m.size-n);
      return iou>best.iou?{id:m.id,iou}:best;
    },{iou:0});
  };
  const raw=title?fit(data.rawLabels,data.rawMasses):null,coarse=title?fit(data.labels,data.masses):null;
  const refs=lines.map(([x,y,u,v])=>[x*w/pw,y*h/ph,u*w/pw,v*h/ph]);
  const matches=refs.map(l=>closestLine(l,data.segments,Math.min(w,h)));
  const {balance,rhythm,masses,segments,pauses,rawMasses}=data;
  const share=k=>pauses.reduce((s,v)=>s+Number(v===k),0)/pauses.length;
  row.composition={reference:references[row.reference],raw,coarse,matches,balance,rhythm,masses,rawMasses,segments,
    quietBorder:share(1),quietInterior:share(2)};
  const directions=data.directions;
  const combined=[...segments,...directions];
  row.composition.figures=data.figures;
  row.composition.directions=directions;
  row.composition.extended=refs.map(l=>closestLine(l,combined,Math.min(w,h)));
  row.composition.equalBudget=refs.map(l=>closestLine(l,directions.slice(0,segments.length),Math.min(w,h)));
  row.composition.vp=convergence(combined,w,h);
  const panel=document.createElement('section');
  panel.innerHTML='<h3>Композиция</h3><div class="views"></div>';
  article.append(panel);
  const pct=v=>Math.round(100*v)+'%';
  function view(label,paint) {
    const ctx=frame(w,h);
    ctx.drawImage(image,0,0,w,h);
    paint(ctx);
    const fig=document.createElement('figure'),caption=document.createElement('figcaption');
    caption.textContent=label;fig.append(ctx.canvas,caption);panel.querySelector('.views').append(fig);
  }
  function overlay(ctx,colors) {
    const layer=frame(w,h),im=layer.createImageData(w,h);
    for(let i=0;i<w*h;i++) {
      const c=colors(i);
      if(c) im.data.set(c,4*i);
    }
    layer.putImageData(im,0,0);ctx.drawImage(layer.canvas,0,0);
  }
  view(title?title+' · IoU до / после сглаживания: '+pct(raw.iou)+' / '+pct(coarse.iou):'Крупные тональные массы и центр контраста',ctx=>{
    const tint=[255,198,49,145];
    const tones=new Map(masses.map(m=>[m.id,[m.tone,m.tone,m.tone,180]]));
    overlay(ctx,i=>coarse?(data.labels[i]===coarse.id?tint:null):tones.get(data.labels[i]));
    ctx.strokeStyle='#81ffdd';ctx.lineWidth=2;ctx.beginPath();
    for(const [x,y] of poly) ctx.lineTo(x*w/pw,y*h/ph);
    ctx.closePath();ctx.stroke();
    if(balance) {
      const x=balance.x*w,y=balance.y*h;
      ctx.fillStyle='white';ctx.shadowColor='black';ctx.shadowBlur=3;
      ctx.fillRect(x-8,y-1,16,2);ctx.fillRect(x-1,y-8,2,16);
    }
  });
  view(title?'Совпадения линий: '+matches.filter(m=>m?.match).length+' / '+refs.length:'Найдено линий: '+segments.length,ctx=>{
    const line=(x,y,u,v)=>{ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();};
    ctx.lineWidth=2;ctx.strokeStyle='#ffcc44';
    for(const l of segments) line(l.x1,l.y1,l.x2,l.y2);
    ctx.strokeStyle='#81ffdd';ctx.setLineDash([6,3]);
    for(const ref of refs) line(...ref);
  });
  view('Тихие зоны · у края '+pct(share(1))+' · внутри '+pct(share(2)),ctx=>{
    const colors=[null,[60,216,255,135],[255,138,76,155]];
    overlay(ctx,i=>colors[pauses[i]]);
  });
  const note=document.createElement('p');
  note.textContent='Крупных масс: '+masses.length+' · Центр тонального контраста: '+
    (balance?pct(balance.x)+', '+pct(balance.y):'нет')+' · Ритм: '+
    (rhythm?rhythm.ids.length+' масс, разброс интервалов '+pct(rhythm.cv):'нет ряда из трёх сходных масс');
  panel.append(note);
  const details=document.createElement('details');
  details.innerHTML='<summary>Линии · угол, смещение, перекрытие</summary>';
  matches.forEach((m,i)=>{
    const line=document.createElement('div');
    line.textContent=(i+1)+'. '+(m?(m.match?'✓ ':'✗ ')+m.angle.toFixed(1)+'° · '+
      pct(m.offset)+' короткой стороны · '+pct(m.overlap)+' ориентира':'Нет пересечения проекций');
    const extra=row.composition.extended[i];
    if(extra) line.textContent+=' → '+(extra.match?'✓ ':'✗ ')+extra.angle.toFixed(1)+'° · '+pct(extra.offset)+' · '+pct(extra.overlap);
    details.append(line);
  });
  if(title) panel.append(details);
  const summary=document.createElement('p');
  summary.textContent='Ориентиры: '+matches.filter(m=>m?.match).length+' → '+
    row.composition.extended.filter(m=>m?.match).length+' из '+refs.length+
    ' · Отрезки: '+segments.length+' → '+combined.length+
    ' · Только новый поиск при исходном лимите: '+row.composition.equalBudget.filter(m=>m?.match).length+'/'+refs.length;
  if(title) panel.append(summary);
  directionStudio(panel,image,w,h,segments,directions,row.base.points,row.composition);
}

async function checkComposition() {
  const samples=[];
  for(const centers of [[50,120,190],[130,200,270],[50,95,215]]) {
    const ctx=frame(320,200);
    ctx.fillStyle='#eee';ctx.fillRect(0,0,320,200);
    ctx.fillStyle='#222';
    for(const x of centers) ctx.fillRect(x-20,60,40,80);
    const {composition:c}=await compute(ctx.getImageData(0,0,320,200));
    samples.push({centers,x:c.balance?.x,cv:c.rhythm?.cv,canvas:ctx.canvas,
      interior:c.pauses[100*320+centers[0]],background:c.pauses[20*320+300]});
  }
  const [a,b,c]=samples;
  return {samples,tests:[...directionChecks(),...await attentionChecks(),
    ['Зеркальный сдвиг центра',a.x<.5 && b.x>.5 && Math.abs(a.x+b.x-1)<.01],
    ['Изменение ритма при том же центре',a.cv<.01 && b.cv<.01 && c.cv>.3 && Math.abs(a.x-c.x)<.01],
    ['Гладкая фигура отделена от внешней паузы',samples.every(s=>s.interior===2 && s.background===1)],
    ['Разворот отрезка не меняет совпадение',closestLine([0,0,100,0],[{x1:90,y1:2,x2:10,y2:2}],100)?.match],
    ['Короткая опора не считается полной линией',!closestLine([0,0,100,0],[{x1:0,y1:0,x2:10,y2:0}],100)?.match]
  ]};
}
document.querySelector('#pairs').onclick=async event=>{
  const button=event.currentTarget, panel=document.querySelector('#pairResult');
  button.disabled=true;
  panel.textContent='Тест на искусственных примерах…';
  try {
    const {samples,tests}=await checkComposition();
    panel.textContent=tests.map(([label,pass])=>(pass?'✓ ':'✗ ')+label).join(' · ');
    const examples=document.createElement('details');
    examples.innerHTML='<summary>Показать тестовые прямоугольники</summary>';
    const views=document.createElement('div');views.className='views';examples.append(views);
    panel.append(examples);
    for(const sample of samples) {
      const fig=document.createElement('figure'),caption=document.createElement('figcaption');
      caption.textContent='Центр X: '+sample.x?.toFixed(3)+' · Разброс: '+(sample.cv?.toFixed(2)??'нет ряда');
      fig.append(sample.canvas,caption);views.append(fig);
    }
  } catch(error) {panel.textContent=String(error);}
  finally {button.disabled=false;}
};
