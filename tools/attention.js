// Compare the same candidates at two scales, independent of their original scores.
function attentionEvidence(image,points) {
  const {width:w,height:h,data}=image,s=Math.min(w,h);
  return points.map(({x,y},index)=>{
    let tone=0,color=0,detail=0;
    for(const scale of [.045,.095]) {
      const r=Math.max(2,s*scale), inner=[0,0,0,0,0],outer=[0,0,0,0,0];
      for(let v=Math.max(0,Math.floor(y-2*r));v<Math.min(h,y+2*r);v++)
        for(let u=Math.max(0,Math.floor(x-2*r));u<Math.min(w,x+2*r);u++) {
          const d=((u+.5-x)**2+(v+.5-y)**2)/(r*r);
          if(d>4) continue;
          const a=d<=1?inner:outer,i=4*(v*w+u),alpha=data[i+3]/255;
          const l=.2126*data[i]+.7152*data[i+1]+.0722*data[i+2];
          a[0]+=alpha;a[1]+=alpha*l;a[2]+=alpha*l*l;
          a[3]+=alpha*(data[i]-l);a[4]+=alpha*(data[i+2]-l);
        }
      if(inner[0]<r*r || outer[0]<3*r*r) continue;
      const diff=k=>inner[k]/inner[0]-outer[k]/outer[0];
      const sd=a=>Math.sqrt(Math.max(0,a[2]/a[0]-(a[1]/a[0])**2));
      tone+=Math.abs(diff(1))/2;
      color+=Math.hypot(diff(3),diff(4))/2;
      detail+=Math.max(0,sd(inner)-sd(outer))/2;
    }
    return {x,y,index,tone,color,detail};
  });
}

function attentionOrder(evidence,w,h,map) {
  const s=Math.min(w,h);
  const ranked=evidence.map(p=>{
    let mask=0;
    if(map) for(const dx of [-1,0,1]) for(const dy of [-1,0,1]) {
      const x=Math.max(0,Math.min(map.width-1,Math.floor((p.x+dx*s*.035)*map.width/w)));
      const y=Math.max(0,Math.min(map.height-1,Math.floor((p.y+dy*s*.035)*map.height/h)));
      mask+=map.data[4*(y*map.width+x)+3]/(255*.72*9);
    }
    const signal=Math.hypot(p.tone,.7*p.color,p.detail);
    return {...p,mask,signal,strength:signal*(1+.35*mask)};
  }).sort((a,b)=>b.strength-a.strength);
  const points=[];
  for(const p of ranked) {
    if(p.signal<12 || points.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<.1*s)) continue;
    const ratio=p.strength/(points[0]?.strength||p.strength);
    points.push({...p,ratio,level:ratio>=.85?0:ratio>=.5?1:2});
  }
  return {points,leaders:points.filter(p=>p.level===0).length};
}

function attentionView(article,image,row,evidence,map) {
  const {width:w,height:h,zones}=row;
  const section=document.createElement('section');
  section.innerHTML='<h3>Иерархия внимания</h3><p>Оценка заметности, не маршрут взгляда. Цвет кольца показывает уровень, номер — место в списке. Баллы относительны внутри одной картины.</p><div class="views"></div>';
  article.append(section);
  const colors=['#ffda69','#76f3d0','#fff'],levels=['Ведущий','Вторичный','Слабый'];
  function variant(mask,title) {
    const order=attentionOrder(evidence,w,h,mask);
    const ctx=frame(w*2,h*2);
    ctx.scale(2,2);ctx.drawImage(image,0,0,w,h);
    const fig=document.createElement('figure'),caption=document.createElement('figcaption');
    caption.textContent=title+' · '+(!order.leaders?'нет выраженного центра':order.leaders===1?'один ведущий центр':'сопоставимых центров: '+order.leaders);
    const table=document.createElement('table');
    table.innerHTML='<thead><tr><th>Уровень</th><th>Балл</th><th>Главный признак</th></tr></thead>';
    for(const [i,p] of order.points.entries()) {
      ctx.shadowColor='black';ctx.shadowBlur=5;
      ctx.strokeStyle=ctx.fillStyle=colors[p.level];ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(p.x,p.y,[16,12,9][p.level],0,2*Math.PI);ctx.stroke();
      ctx.font='bold 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(i+1,p.x,p.y);
      const tr=table.insertRow();
      const signal=p.tone>=Math.max(.7*p.color,p.detail)?'тон':.7*p.color>=p.detail?'цвет':'детали';
      tr.insertCell().textContent=(i+1)+' · '+levels[p.level];tr.cells[0].style.color=colors[p.level];
      tr.insertCell().textContent=Math.round(100*p.ratio);
      tr.insertCell().textContent=signal+(mask?' · маска +'+Math.round(35*p.mask)+'%':'');
    }
    fig.append(ctx.canvas,caption);
    if(order.points.length) fig.append(table);
    section.querySelector('.views').append(fig);
    return {...order,...evaluate(order.points,zones,w,h)};
  }
  row.attention=variant(null,'Без маски');
  if(map) row.attention.fused=variant(map,'С маской объекта');
}

async function attentionChecks() {
  const tests=[];
  for(const [a,b,expected] of [[100,100,0],[105,100,0],[210,210,2],[240,150,1],[150,240,1]]) {
    const ctx=frame(320,240);
    ctx.fillStyle='#646464';ctx.fillRect(0,0,320,240);
    [a,b].forEach((v,i)=>{
      ctx.fillStyle='rgb('+v+','+v+','+v+')';
      ctx.beginPath();ctx.arc(80+160*i,120,20,0,2*Math.PI);ctx.fill();
    });
    const {evidence}=await compute(ctx.getImageData(0,0,320,240));
    const {points,leaders}=attentionOrder(evidence,320,240);
    const near=x=>points.slice(0,leaders).some(p=>Math.hypot(p.x-x,p.y-120)<20);
    const pass=leaders===expected && (!expected || (expected===2?near(80)&&near(240):near(a>b?80:240)));
    tests.push(['Иерархия '+a+' / '+b,pass]);
  }
  return tests;
}
