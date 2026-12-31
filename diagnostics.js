// Descriptive image statistics; ROI is a local-contrast heuristic, not object segmentation.
function analyzeDiagnostics(image) {
  const {width:w,height:h,data}=image, n=w*h, gray=new Float32Array(n), saturation=new Float32Array(n), blur=new Float32Array(n);
  const bins=new Map(), tones=[0,0,0], temperatures=[0,0,0], luminanceHistogram=new Uint32Array(256);
  for(let i=0;i<n;i++) {
    const r=data[i*4],g=data[i*4+1],b=data[i*4+2], max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;
    gray[i]=.2126*r+.7152*g+.0722*b; luminanceHistogram[Math.min(255,Math.floor(gray[i]))]++; saturation[i]=max ? d/max : 0;
    tones[gray[i]<85?0:gray[i]<170?1:2]++;
    if(saturation[i]<.12 || max<20) temperatures[2]++; else {let hue=max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d; hue=((hue*60)%360+360)%360; temperatures[Math.cos((hue-30)*Math.PI/180)>=0?0:1]++;}
    const key=(r>>5)*64+(g>>5)*8+(b>>5); let bin=bins.get(key); if(!bin) bins.set(key,bin={r:0,g:0,b:0,count:0});bin.r+=r;bin.g+=g;bin.b+=b;bin.count++;
  }
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){let sum=0,weight=0;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const xx=Math.max(0,Math.min(w-1,x+dx)),yy=Math.max(0,Math.min(h-1,y+dy)),k=(3-Math.abs(dx))*(3-Math.abs(dy));sum+=gray[yy*w+xx]*k;weight+=k;}blur[y*w+x]=sum/weight;}
  const cells=Array.from({length:64},()=>({contrast:0,luma:0,sat:0,sharp:0,soft:0,noise:0,total:0})); let fine=0,coarse=0; const directions=[0,0,0,0];
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x, cell=cells[Math.min(7,Math.floor(y*8/h))*8+Math.min(7,Math.floor(x*8/w))];
    const dx=(blur[i+1]-blur[i-1])/2,dy=(blur[i+w]-blur[i-w])/2,gradient=Math.hypot(dx,dy), detail=Math.abs(gray[i]-blur[i]);
    cell.total++;cell.luma+=gray[i];cell.sat+=saturation[i];cell.contrast+=gradient;cell.noise+=detail; fine+=detail;coarse+=gradient;
    if(gradient>=18)cell.sharp++;else if(gradient>=6)cell.soft++;
    if(gradient>=6){let angle=(Math.atan2(dy,dx)+Math.PI/2+Math.PI)%Math.PI;directions[Math.min(3,Math.floor((angle+Math.PI/8)%(Math.PI)/(Math.PI/4)))]++;}
  }
  for(const c of cells){const count=c.total||1;c.contrast/=count;c.luma/=count;c.sat/=count;c.noise/=count;}
  const sorted=[...cells].sort((a,b)=>b.contrast-a.contrast), selected=new Set(sorted.slice(0,16));
  const average=(list,key)=>list.reduce((a,c)=>a+c[key],0)/list.length;
  const foreground=cells.filter(c=>selected.has(c)),background=cells.filter(c=>!selected.has(c));
  // Compare a patch with four neighbours. A straight edge or ramp has
  // no consistent separation on both sides of both axes.
  const peaks=[];
  const short=Math.min(w,h), stride=w+1;
  if(short>=12) {
    const planes=Array.from({length:4},()=>new Float64Array(stride*(h+1)));
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const i=(y*w+x)*4, j=(y+1)*stride+x+1;
      for(let c=0;c<4;c++) {
        const a=planes[c], value=c===3?data[i+3]/255:data[i+c]*data[i+3]/255;
        a[j]=value+a[j-1]+a[j-stride]-a[j-stride-1];
      }
    }
    const candidates=[];
    for(const fraction of [.018,.04,.08,.14]) {
      const r=Math.max(1,Math.round(short*fraction)), step=Math.max(1,Math.floor(r/2));
      const sum=(a,x,y)=>{
        const i=(y-r)*stride+x-r, d=2*r;
        return a[i]+a[i+d*stride+d]-a[i+d]-a[i+d*stride];
      };
      const patch=(x,y,out)=>{
        const weight=sum(planes[3],x,y);
        if(weight<3*r*r) return false;
        for(let c=0;c<3;c++) out[c]=sum(planes[c],x,y)/weight;
        return true;
      };
      const center=[0,0,0], side=[0,0,0], offsets=[[2*r,0],[-2*r,0],[0,2*r],[0,-2*r]];
      for(let y=3*r;y<=h-3*r;y+=step) for(let x=3*r;x<=w-3*r;x+=step) {
        if(!patch(x,y,center)) continue;
        let score=Infinity;
        for(const [dx,dy] of offsets) {
          if(!patch(x+dx,y+dy,side)) {score=0;break;}
          const dr=center[0]-side[0],dg=center[1]-side[1],db=center[2]-side[2];
          score=Math.min(score,Math.sqrt((dr*dr+dg*dg+db*db)/3));
          if(score<12) break;
        }
        if(score>=12) candidates.push({x,y,r,score:score*Math.sqrt(r)});
      }
    }
    candidates.sort((a,b)=>b.score-a.score);
    for(const p of candidates) {
      if(peaks.length===3 || p.score<candidates[0].score*.4) break;
      if(peaks.some(q=>Math.hypot(q.x*w-p.x,q.y*h-p.y)<Math.max(short*.16,q.radius+p.r))) continue;
      peaks.push({x:p.x/w,y:p.y/h,radius:p.r,score:p.score});
    }
  }
  const cellPosition=key=>{const i=[...cells.keys()].reduce((a,b)=>cells[b][key]>cells[a][key]?b:a,0);return {x:(i%8+.5)/8,y:(Math.floor(i/8)+.5)/8};};
  let variance=0, bestCorrelation=0;
  for(let y=2;y<h-2;y+=2)for(let x=2;x<w-2;x+=2){const i=y*w+x;variance+=(gray[i]-blur[i])**2;}
  for(let shift=2;shift<=12;shift+=2){let sum=0;for(let y=2;y<h-2;y+=2)for(let x=2;x<w-shift-2;x+=2){const i=y*w+x;sum+=(gray[i]-blur[i])*(gray[i+shift]-blur[i+shift]);}bestCorrelation=Math.max(bestCorrelation,sum/Math.max(1,variance));}
  const colors=[...bins.values()].sort((a,b)=>b.count-a.count).slice(0,5).map(b=>({r:Math.round(b.r/b.count),g:Math.round(b.g/b.count),b:Math.round(b.b/b.count),share:b.count/n}));
  const totals=cells.reduce((a,c)=>({sharp:a.sharp+c.sharp,soft:a.soft+c.soft,total:a.total+c.total}),{sharp:0,soft:0,total:0});
  // Global statistics only: no spatial tone or contour map is sent to the shader.
  const gridSize=1, grid=Array.from({length:gridSize*gridSize},()=>({fine:0,coarse:0,luma:0,sat:0,detail:0,xx:0,yy:0,xy:0,count:0}));
  const at=(x,y)=>blur[Math.max(0,Math.min(h-1,y))*w+Math.max(0,Math.min(w-1,x))];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const c=grid[Math.min(gridSize-1,Math.floor(y*gridSize/h))*gridSize+Math.min(gridSize-1,Math.floor(x*gridSize/w))];
    const dx=(at(x+1,y)-at(x-1,y))*.5,dy=(at(x,y+1)-at(x,y-1))*.5;
    const gx=(at(x+5,y)-at(x-5,y))*.1,gy=(at(x,y+5)-at(x,y-5))*.1;
    c.fine+=Math.hypot(dx,dy);c.coarse+=Math.hypot(gx,gy);c.luma+=blur[y*w+x];c.sat+=saturation[y*w+x];c.detail+=Math.abs(gray[y*w+x]-blur[y*w+x]);c.xx+=dx*dx;c.yy+=dy*dy;c.xy+=dx*dy;c.count++;
  }
  const structureMap=new Uint8Array(gridSize*gridSize*4);
  const structureTone=new Uint8Array(gridSize*gridSize*4);
  grid.forEach((c,i)=>{const count=c.count||1,energy=c.xx+c.yy,denom=energy+30*count;
    structureMap[i*4]=Math.round(255*Math.min(1,c.fine/count/20));
    structureMap[i*4+1]=Math.round(255*Math.min(1,c.coarse/count/12));
    structureMap[i*4+2]=Math.round(127.5*(1+(c.xx-c.yy)/denom));
    structureMap[i*4+3]=Math.round(127.5*(1+2*c.xy/denom));
    structureTone[i*4]=Math.round(c.count ? c.luma/count : 127);
    structureTone[i*4+1]=Math.round(255*Math.min(1,c.sat/count));
    structureTone[i*4+2]=Math.round(255*Math.min(1,c.detail/count/20));
    structureTone[i*4+3]=255;
  });
  const percentile=fraction=>{let sum=0;for(let i=0;i<256;i++){sum+=luminanceHistogram[i];if(sum>=n*fraction)return i;}return 255;};
  const tonalRange=(percentile(.90)-percentile(.10))/255;
  return {tonalRange,tones:tones.map(v=>v/n),temperatures:temperatures.map(v=>v/n),saturation:average(cells,'sat'),colors,peaks,contrastGrid:cells.map(c=>c.contrast),structureMap,structureTone,structureSize:gridSize,sharpPosition:cellPosition('sharp'),softPosition:cellPosition('soft'),lightContrast:average(foreground,'luma')-average(background,'luma'),satContrast:average(foreground,'sat')-average(background,'sat'),sharp:totals.sharp/totals.total,soft:totals.soft/totals.total,fine:fine/totals.total,coarse:coarse/totals.total,regularity:bestCorrelation,directions};
}
