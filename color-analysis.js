// Runs in a worker on the original image, without reducing its resolution.
function analyzeAllColors(bitmap, maxGroups = 64) {
  const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(bitmap,0,0); bitmap.close();
  const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  // First merge very similar RGB values, retaining sums for weighted averages.
  const bins=new Map();
  for(let i=0;i<rgba.length;i+=4) {
    if(!rgba[i+3]) continue;
    const r=rgba[i],g=rgba[i+1],b=rgba[i+2];
    const key=(r>>3)*1024+(g>>3)*32+(b>>3);
    let bin=bins.get(key);
    if(!bin) { bin={count:0,r:0,g:0,b:0}; bins.set(key,bin); }
    bin.count++;bin.r+=r;bin.g+=g;bin.b+=b;
  }
  const linear=value=>{value/=255;return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;};
  function toLab(r,g,b) {
    r=linear(r);g=linear(g);b=linear(b);
    const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b);
    const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b);
    const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
    return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s];
  }
  const entries=Array.from(bins.values(),bin=>{
    const r=bin.r/bin.count,g=bin.g/bin.count,b=bin.b/bin.count,lab=toLab(r,g,b);
    // Chroma makes distinct colorful accents compete with large neutral areas.
    const chroma=Math.hypot(lab[1],lab[2]);
    return {count:bin.count,r,g,b,lab,chroma,weight:bin.count*(1+12*chroma)};
  });
  function boxFor(items) {
    const sum=[0,0,0],squares=[0,0,0];let count=0,weight=0;
    for(const item of items) { count+=item.count;weight+=item.weight;for(let c=0;c<3;c++){sum[c]+=item.lab[c]*item.weight;squares[c]+=item.lab[c]**2*item.weight;} }
    const variance=sum.map((v,i)=>Math.max(0,squares[i]-v*v/weight));
    const axis=variance.indexOf(Math.max(...variance));
    return {items,count,weight,axis,priority:items.length>1?variance[axis]:0};
  }
  // Reserve a small number of groups for sufficiently frequent, chromatic
  // hue families. A minimum population prevents isolated noise from winning.
  const sectors=Array.from({length:12},()=>({items:[],count:0,chroma:0}));
  let total=0;
  for(const entry of entries) {
    total+=entry.count;
    if(entry.chroma<.075) continue;
    const angle=(Math.atan2(entry.lab[2],entry.lab[1])*180/Math.PI+360)%360;
    const sector=sectors[Math.floor(angle/30)];
    sector.items.push(entry);sector.count+=entry.count;sector.chroma+=entry.chroma*entry.count;
  }
  const choices=sectors.map((sector,index)=>({sector,index,score:sector.count ? sector.chroma/sector.count*Math.sqrt(sector.count) : 0})).filter(({sector})=>sector.count>=total*.005).sort((a,b)=>b.score-a.score);
  const selected=[];
  for(const choice of choices) {
    if(selected.length>=Math.floor(maxGroups/3)) break;
    if(selected.some(other=>Math.min(Math.abs(other.index-choice.index),12-Math.abs(other.index-choice.index))<=1)) continue;
    selected.push(choice);
  }
  const reserved=new Set(selected.flatMap(choice=>choice.sector.items));
  const background=entries.filter(entry=>!reserved.has(entry));
  const boxes=selected.map(({sector})=>({...boxFor(sector.items),priority:0}));
  if(background.length) boxes.push(boxFor(background));
  while(boxes.length<maxGroups) {
    let best=-1;
    for(let i=0;i<boxes.length;i++) if(boxes[i].priority>0 && (best<0 || boxes[i].priority>boxes[best].priority)) best=i;
    if(best<0) break;
    const box=boxes[best];
    box.items.sort((a,b)=>a.lab[box.axis]-b.lab[box.axis]);
    let cut=0,accumulated=0;
    while(cut<box.items.length-1 && accumulated<box.weight/2) accumulated+=box.items[cut++].weight;
    boxes.splice(best,1,boxFor(box.items.slice(0,cut)),boxFor(box.items.slice(cut)));
  }
  const colors=boxes.map(box=>{
    // Represent the group by its most frequent small RGB bin. Keep the total
    // population of the entire group for the histogram height.
    const dominant=box.items.reduce((best,item)=>item.count>best.count?item:best);
    const r=Math.round(dominant.r),g=Math.round(dominant.g),b=Math.round(dominant.b);
    // Convert sRGB to perceptual OKLab, then use its cylindrical OKLCh form.
    const [lightness,a,bLab]=toLab(r,g,b);
    const chroma=Math.hypot(a,bLab), hue=(Math.atan2(bLab,a)*180/Math.PI+360)%360;
    // Orange-red is the warm pole and blue-green the cool pole. Nearly neutral
    // colors approach the middle because their hue becomes unreliable.
    const warmth=Math.cos((hue-50)*Math.PI/180)*Math.min(1,chroma/.025);
    return {r,g,b,count:box.count,hue,saturation:chroma,warmth,brightness:lightness};
  });
  const modes={};
  for(const [name,key] of [['temperature','warmth'],['saturation','saturation'],['hue','hue'],['brightness','brightness']]) modes[name]=[...colors].sort((a,b)=>a[key]-b[key]);
  return {modes};
}
