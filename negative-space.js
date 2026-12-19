// A quiet neighbourhood is a candidate, not a semantic foreground/background label.
// Self-contained for the file:// analysis worker.
function analyzeNegativeSpace({width:w,height:h,data},raw){
  const n=w*h,stride=w+1,size=stride*(h+1);
  const count=new Uint32Array(size),activity=new Float64Array(size);
  const sum=new Float64Array(size),square=new Float64Array(size);
  const negative=new Uint8Array(n),protect=new Float32Array(n);
  const radius=Math.max(2,Math.round(Math.max(w,h)*.035));
  function add(table,j,value){
    table[j]=value+table[j-1]+table[j-stride]-table[j-stride-1];
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,j=(y+1)*stride+x+1,visible=raw.labels[i]!==0;
    const level=visible?raw.light[i]:0;
    // Include chromatic microtexture even if adjacent colours have equal luma.
    let variation=0;
    for(const k of [x?i-1:i,y?i-w:i]){
      if(!raw.labels[k])continue;
      for(let c=0;c<3;c++)variation=Math.max(variation,Math.abs(data[4*i+c]-data[4*k+c]));
    }
    const accent=visible?Math.max(raw.colorAccent[i]/255,Math.abs(raw.accent[i]-128)/127):0;
    const edge=Math.max(raw.hardness[i],raw.tension[i])/255;
    protect[i]=Math.max(accent,edge,Math.min(1,raw.detail[i]/160));
    add(count,j,Number(visible));
    add(sum,j,level);
    add(square,j,level*level);
    add(activity,j,visible?Math.min(1,Math.max(edge,accent,raw.detail[i]/100,variation/55)):0);
  }
  function box(table,x,y,r){
    const l=Math.max(0,x-r),right=Math.min(w,x+r+1);
    const top=stride*Math.max(0,y-r),bottom=stride*Math.min(h,y+r+1);
    return table[bottom+right]-table[bottom+l]-table[top+right]+table[top+l];
  }
  let quiet=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(!raw.labels[i])continue;
    const area=box(count,x,y,radius),mean=box(sum,x,y,radius)/area;
    const deviation=Math.sqrt(Math.max(0,box(square,x,y,radius)/area-mean*mean));
    const density=box(activity,x,y,radius)/area;
    const busy=Math.min(1,Math.max(0,(deviation-4)/34,(density-.055)/.46));
    const calm=1-busy*busy*(3-2*busy);
    negative[i]=Math.round(255*calm*(1-protect[i]));
    if(negative[i]>=128)quiet++;
  }
  // Feather only the rendering control so a hard silhouette is not stamped onto Deep.
  const soft=new Uint8Array(n),quietField=new Uint8Array(n);
  const blur=Math.max(1,Math.round(radius*.65));
  for(const [src,dst] of [[negative,soft],[soft,quietField]]){
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      add(activity,(y+1)*stride+x+1,src[y*w+x]);
    }
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x;
      if(raw.labels[i])dst[i]=Math.round(box(activity,x,y,blur)/box(count,x,y,blur));
    }
  }
  return {negative,quietField,quietShare:quiet/Math.max(1,count[size-1])};
}
