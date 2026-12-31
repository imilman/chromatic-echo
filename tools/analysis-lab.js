'use strict';
// From wiki/analysis-baseline.md; normalized x0, x1, y0, y1.
const annotations = {
  '1.jpeg': [['Красный плод',.47,.74,.32,.55]],
  '5.jpeg': [['Голова',.47,.63,.16,.36],['Фигура',.38,.72,.17,.81]],
  '12.jpeg': [['Лицо',.50,.69,.17,.34],['Руки и кувшин',.28,.63,.44,.63]],
  '22.webp': [['Лицо',.21,.53,.07,.25],['Верх фигуры',.18,.70,.24,.57]],
  '25.jpg': [['Голова слева',.23,.39,.01,.32],['Лица справа',.53,.86,.27,.66]]
};
const select = document.querySelector('input[type=file]');
const model = document.querySelector('#model');
const run = document.querySelector('#run');
const save = document.querySelector('#save');
const message = document.querySelector('#status');
const main = document.querySelector('main');
let sources = [], report;

function geometry(image) {
  const diagnostics = analyzeDiagnostics(image);
  const normalized = normalizeImageData(image), mild = mildContrastImage(image);
  const result = analyzePixels(normalized, analyzeDiagnostics(normalized));
  mergeStableAnalysis(result, analyzePixels(image, diagnostics),
    analyzePixels(mild, analyzeDiagnostics(mild)), image.width, image.height);
  const experimentStart=performance.now();
  const {raw,coarse}=tonalPyramid(image,analyzeTones);
  Object.assign(raw,analyzeChromatic(image));
  const variants=accentExperiment(result.points,raw);
  const evidence=attentionEvidence(image,variants.tone);
  const experimentMs=performance.now()-experimentStart;
  const compositionStart=performance.now();
  Object.assign(raw,analyzeBoundaries(image));
  const {negative}=analyzeNegativeSpace(image,raw);
  const composition=compositionMetrics(raw,coarse,negative,result);
  composition.directions=findDirections(image);
  composition.figures=findFigures({...coarse,masses:raw.masses,detail:raw.detail,originalLight:raw.light},result.points,[...composition.segments,...composition.directions]);
  return {result,evidence,variants,composition,compositionMs:performance.now()-compositionStart,experimentMs, contrast:diagnostics.contrastGrid, peaks:diagnostics.peaks};
}

async function compute(pixels) {
  const code = [normalizeImageData,mildContrastImage,mergeStableAnalysis,analyzePixels,
    analyzeDiagnostics,analyzeTones,tonalPyramid,analyzeChromatic,accentExperiment,analyzeBoundaries,analyzeNegativeSpace,compositionMetrics,findDirections,findFigures,attentionEvidence,geometry].join('\n') + '\nonmessage=e=>postMessage(geometry(e.data));';
  const url = URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  let worker;
  try {
    worker = new Worker(url);
    return await new Promise((resolve,reject)=>{
      worker.onmessage = e=>resolve(e.data);
      worker.onerror = e=>reject(new Error(e.message));
      worker.postMessage(pixels,[pixels.data.buffer]);
    });
  } finally { worker?.terminate(); URL.revokeObjectURL(url); }
}

function evaluate(points,zones,width,height) {
  if(!zones.length) return {points};
  const inside = (p,[,left,right,top,bottom]) =>
    p.x/width>=left && p.x/width<=right && p.y/height>=top && p.y/height<=bottom;
  const ranks = zones.map(zone=>points.findIndex(p=>inside(p,zone))+1);
  const outside = points.filter(p=>!zones.some(z=>inside(p,z))).length;
  return {points,ranks,covered:ranks.filter(Boolean).length,
    top3:ranks.filter(r=>r && r<=3).length,outside,outsideFraction:points.length?outside/points.length:null};
}

function frame(width,height) {
  return Object.assign(document.createElement('canvas'),{width,height}).getContext('2d');
}

function draw(article,image,row,label,key,analysis,map) {
  const {width,height,zones,name} = row;
  const ctx = frame(width*2,height*2);
  ctx.scale(2,2);
  ctx.drawImage(image,0,0,width,height);
  if(map) {
    const layer = frame(map.width,map.height);
    layer.putImageData(map,0,0);
    ctx.drawImage(layer.canvas,0,0,width,height);
  }
  ctx.shadowColor='black'; ctx.shadowBlur=4;
  ctx.strokeStyle='#abffd2'; ctx.lineWidth=1.5;
  for(const [,l,r,t,b] of zones) ctx.strokeRect(l*width,t*height,(r-l)*width,(b-t)*height);
  ctx.font='bold 12px system-ui'; ctx.textAlign='center'; ctx.textBaseline='middle';
  analysis.points.forEach(({x,y},i)=>{
    ctx.fillStyle=i<3?'#ffdc69':'white';
    ctx.beginPath(); ctx.arc(x,y,9,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#151617'; ctx.fillText(i+1,x,y);
  });
  const fig=document.createElement('figure'), caption=document.createElement('figcaption');
  const link=Object.assign(document.createElement('a'),{download:name+'-'+key+'.png',textContent:'PNG',href:ctx.canvas.toDataURL()});
  caption.append(label+'　',link);
  fig.append(ctx.canvas,caption);
  article.querySelector(':scope > .views').append(fig);
}

// Match the actual reference image, not an unrelated upload with the same name.
const referenceFiles=[
  [155122,'1d2603960f4633505083c6f77ef4fe0155cf428d0ed07795fde0eb8f856f5e42','1.jpeg'],
  [38873,'07799f2370c9656409b59de5926e985ce1a3c18e784266c8f3d81dce0ff810e8','5.jpeg'],
  [39386,'c481eccec2daf2f391766b9374f734f8a9053a1d25654fed44c7427d5ac2d30b','12.jpeg'],
  [258970,'ec446d625b00a8e916c53acb0f7d141f39359309440bcf6b3b429a58109abcf0','22.webp'],
  [345094,'08a752c34640acc0e5f8bccdcd09c3364c574694f659015e096ba5ff25e61e83','25.jpg'],
];
async function identifyReference(file) {
  if(!crypto.subtle || !referenceFiles.some(([size])=>size===file.size)) return null;
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  const hex=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
  return referenceFiles.find(([,hash])=>hash===hex)?.[2]??null;
}

async function inspect({name,file},useModel) {
  const image=new Image(), url=URL.createObjectURL(file);
  try { image.src=url; await image.decode(); }
  finally { URL.revokeObjectURL(url); }
  const reference=await identifyReference(file);
  const scale=Math.min(1,400/Math.max(image.width,image.height));
  const width=Math.max(1,Math.round(image.width*scale)), height=Math.max(1,Math.round(image.height*scale));
  const ctx=frame(width,height);
  ctx.drawImage(image,0,0,width,height);
  const pixels=ctx.getImageData(0,0,width,height);
  const start=performance.now();
  const {result,evidence,variants,composition,compositionMs,experimentMs,contrast,peaks}=await compute(pixels);
  const zones=annotations[reference]??[];
  const row={name,reference,original:[image.width,image.height],width,height,zones,compositionMs,experimentMs,geometryMs:performance.now()-start-experimentMs-compositionMs,
    contrast,peaks,base:evaluate(result.points,zones,width,height),model:'off'};
  for(const [key,points] of Object.entries(variants)) row[key]=evaluate(points,zones,width,height);
  let map;
  if(useModel) {
    const before=performance.now();
    try {
      map=await createSaliencyMap(image,()=>true);
      row.model='U²-NetP';
      row.mask={width:map.width,height:map.height,alpha:Array.from(map.data.filter((_,i)=>i%4===3))};
      for(const [key,points] of Object.entries(variants)) {
        row[key].fused=evaluate(fuseAnalysis({...result,points},width,height,[map]).points,zones,width,height);
      }
      row.fused=evaluate(fuseAnalysis(result,width,height,[map]).points,zones,width,height);
    } catch(error) { row.model='unavailable'; row.error=String(error); }
    row.modelMs=performance.now()-before;
  }
  const article=document.createElement('article');
  article.innerHTML='<h2></h2>';
  article.querySelector('h2').textContent=name+'　·　'+width+' × '+height+'　·　'+Math.round(row.geometryMs)+' мс геометрия · '+Math.round(row.compositionMs)+' мс границы и композиция';
  attentionView(article,image,row,evidence,map);
  compositionView(article,image,row,composition);
  article.insertAdjacentHTML('beforeend','<h3>Акценты</h3><div class="views"></div>');
  draw(article,image,row,'Исходный порядок','base',row.base);
  for(const [key,label] of Object.entries(methods)) {
    if(key==='base') continue;
    draw(article,image,row,label,key,row[key]);
    const caption=article.querySelector(':scope > .views figure:last-child figcaption');
    const reasons=row[key].points.map((p,i)=>(i+1)+' '+p.sources.map(k=>sourceNames[k]).join('+'));
    caption.append(document.createElement('br'),reasons.join(' · '));
  }
  if(row.fused) draw(article,image,row,'База с U²-NetP','fused',row.fused,map);
  if(row.tone.fused) draw(article,image,row,'Тон с U²-NetP','tone-model',row.tone.fused,map);
  const grid=new ImageData(8,8), max=Math.max(...contrast);
  contrast.forEach((v,i)=>grid.data.set([255,119,32,max?200*v/max:0],4*i));
  draw(article,image,row,'Новые пики на сетке 8 × 8','contrast',{points:peaks.map(p=>({x:p.x*width,y:p.y*height}))},grid);
  const rank=r=>r?'№'+r+(r>3?' (ниже тройки)':''):'нет кандидата';
  zones.forEach(([label],i)=>{
    const line=document.createElement('div');
    line.textContent=label+': '+Object.entries({...methods,attention:'Иерархия'}).map(([key,title])=>title+' '+rank(row[key].ranks[i])).join(' · ');
    article.append(line);
  });
  const note=document.createElement('p');
  note.textContent=(reference?'Вне разметки: '+row.base.outside+' из '+row.base.points.length:'Базовых акцентов: '+row.base.points.length)+
    (row.error?' · Модель недоступна: '+row.error:row.fused?' · U²-NetP: '+Math.round(row.modelMs)+' мс':'');
  article.append(note); main.append(article);
  return row;
}

const methods={base:'База',tone:'База + тон',color:'База + цвет',both:'База + тон и цвет'};
const sourceNames={base:'база',tone:'тон',color:'цвет'};
function comparison(rows) {
  const table=document.createElement('table');
  table.innerHTML='<thead><tr><th>Вариант</th><th>Зоны</th><th>Топ-3</th><th>Топ-3 с U²-NetP</th><th>Вне зон</th></tr></thead>';
  for(const [key,title] of Object.entries({...methods,attention:'Иерархия'})) {
    const sum=fn=>rows.reduce((s,row)=>s+fn(row[key],row),0);
    const zones=sum((_,row)=>row.zones.length);
    const withModel=rows.every(row=>row.fused);
    const fused=sum((v,row)=>(key==='base'?row.fused:v.fused)?.top3??0);
    const tr=table.insertRow();
    for(const value of [title,sum(v=>v.covered)+'/'+zones,sum(v=>v.top3)+'/'+zones,
      withModel?fused+'/'+zones:'—',sum(v=>v.outside)+'/'+sum(v=>v.points.length)]) tr.insertCell().textContent=value;
  }
  main.prepend(table);
}

async function startRun() {
  select.disabled=model.disabled=run.disabled=save.disabled=true;
  main.replaceChildren();
  report={date:new Date().toISOString(),browser:navigator.userAgent,modelRequested:model.checked,rows:[],errors:[]};
  for(const source of sources) {
    message.textContent='Анализ: '+source.name;
    try { report.rows.push(await inspect(source,model.checked)); }
    catch(error) { report.errors.push(source.name+': '+error); }
  }
  const rated=report.rows.filter(r=>r.reference);
  const sum=fn=>rated.reduce((s,r)=>s+fn(r),0);
  const n=sum(r=>r.zones.length);
  if(n) comparison(rated);
  message.textContent='Обработано: '+report.rows.length+' из '+sources.length+
    (n?' · Эталонные картины: '+rated.length+' · Найдено зон: '+sum(r=>r.base.covered)+'/'+n+
      ' · В первой тройке: '+sum(r=>r.base.top3)+'/'+n+
      (rated.every(r=>r.fused)?' → '+sum(r=>r.fused.top3)+'/'+n+' с U²-NetP':''):'')+
    (report.errors.length?' · Не удалось обработать: '+report.errors.join('; '):'');
  select.disabled=model.disabled=save.disabled=false;
  save.hidden=!report.rows.length;
  run.disabled=!sources.length;
}
select.onchange=()=>{
  if(!select.files.length) return;
  sources=Array.from(select.files,file=>({name:file.name,file}));
  main.replaceChildren();
  save.hidden=true;
  run.disabled=false;
  message.textContent=sources.length===1?'Выбрано: '+sources[0].name:'Выбрано файлов: '+sources.length;
};
run.onclick=startRun;
save.onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(report)],{type:'application/json'}));
  Object.assign(document.createElement('a'),{href:url,download:'analysis-lab.json'}).click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
// Deterministic controls, independent of the paintings and network.
async function checkAccents() {
  const tests = [
    ['Белое поле','#fff',null,0],
    ['Слабый сигнал','#808080','#858585',0],
    ['Два светлых пятна','#222','#eee',2],
    ['Три пятна','#333','#eee',3],
    ['Одно тёмное пятно','#ddd','#222',1],
    ['Равная яркость','#ff0000','#004c00',2],
    ['Градиент','#000',null,0],
    ['Рамка','#fff',null,0],
    ['Прозрачные поля',null,null,0],
    ['Мелкая фактура','#777',null,0]
  ];
  const results=[];
  for(const [name,bg,spot,count] of tests) {
    const ctx=frame(320,320);
    if(bg) {ctx.fillStyle=bg;ctx.fillRect(0,0,320,320);}
    const centers=count===1?[160]:count===3?[60,160,260]:[80,240];
    if(spot) for(const x of centers) {
      ctx.fillStyle=spot;ctx.beginPath();ctx.arc(x,160,24,0,Math.PI*2);ctx.fill();
    }
    if(name==='Градиент') {
      const gradient=ctx.createLinearGradient(0,0,320,0);
      gradient.addColorStop(0,'black');gradient.addColorStop(1,'white');
      ctx.fillStyle=gradient;ctx.fillRect(0,0,320,320);
    }
    if(name==='Рамка') {ctx.strokeStyle='black';ctx.lineWidth=24;ctx.strokeRect(0,0,320,320);}
    if(!bg) {ctx.fillStyle='#ddd';ctx.fillRect(60,60,200,200);}
    if(name==='Мелкая фактура') {
      ctx.fillStyle='#aaa';
      for(let y=0;y<320;y++) for(let x=y%2;x<320;x+=2) ctx.fillRect(x,y,1,1);
    }
    const {result,variants,peaks,contrast}=await compute(ctx.getImageData(0,0,320,320));
    const points=result.points;
    const matches=(list,scale)=>list.length===count && (!count ||
      centers.every(x=>list.some(p=>Math.hypot(p.x*scale-x,p.y*scale-160)<24)));
    const legacy=[...contrast.keys()].sort((a,b)=>contrast[b]-contrast[a]).slice(0,3);
    const oldPoints=legacy.map(i=>({x:(i%8+.5)/8,y:(Math.floor(i/8)+.5)/8}));
    const failed=Object.keys(variants).filter(k=>!matches(variants[k],1));
    results.push({name,count,failed,variants,legacyPass:matches(oldPoints,320),pass:!failed.length&&matches(points,1)&&matches(peaks,320),points,peaks,legacy});
  }
  return results;
}

const check=document.querySelector('#check'), controls=document.querySelector('#controls');
check.onclick=async()=>{
  check.disabled=true;
  controls.hidden=false;
  controls.open=true;
  const summary=controls.querySelector('summary'), list=controls.querySelector('div');
  summary.textContent='Проверка…';
  list.replaceChildren();
  try {
    const results=await checkAccents();
    summary.textContent='Пройдено: '+results.filter(r=>r.pass).length+'/'+results.length+
      ' · Прежняя сетка: '+results.filter(r=>r.legacyPass).length+'/'+results.length;
    for(const r of results) {
      const line=document.createElement('div');
      line.textContent=(r.pass?'✓ ':'✗ ')+r.name+' · ожидается: '+r.count+
        ', пиков: '+r.peaks.length+', акцентов: '+r.points.length+(r.failed.length?' · ошибка: '+r.failed.join(', '):'');
      list.append(line);
    }
  } catch(error) { summary.textContent=String(error); }
  finally { check.disabled=false; }
};
