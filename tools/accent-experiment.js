// Self-contained for the lab worker. Pool evidence over a neighbourhood so
// isolated pixels don't outrank compact groups of tonal or colour accents.
function accentExperiment(base, raw) {
  const {width:w,height:h,accent,colorAccent,labels}=raw;
  const short=Math.min(w,h), radius=Math.max(2,Math.round(short*.065));
  const step=Math.max(1,Math.round(radius/3));
  function maxima(source) {
    const stride=w+1, table=new Float64Array(stride*(h+1));
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const i=y*w+x,j=(y+1)*stride+x+1;
      const value=source==='tone'?Math.abs(accent[i]-128)/127:colorAccent[i]/255;
      table[j]=(labels[i]?value:0)+table[j-1]+table[j-stride]-table[j-stride-1];
    }
    const candidates=[];
    for(let y=radius;y<=h-radius;y+=step) for(let x=radius;x<=w-radius;x+=step) {
      if(!labels[y*w+x]) continue;
      const i=(y-radius)*stride+x-radius,d=2*radius;
      const score=(table[i]+table[i+d*stride+d]-table[i+d]-table[i+d*stride])/(d*d);
      if(score>.04) candidates.push({x,y,radius,score,source});
    }
    candidates.sort((a,b)=>b.score-a.score);
    const selected=[];
    for(const p of candidates) {
      if(selected.length===3 || p.score<candidates[0].score*.45) break;
      if(!selected.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<2*radius)) selected.push(p);
    }
    return selected;
  }
  const tone=maxima('tone'),color=maxima('color');
  function combine(...groups) {
    const points=[];
    // Round robin: a map's strength is comparable only within that map.
    for(let rank=0;rank<6;rank++) for(const group of groups) {
      const p=group[rank];
      if(!p) continue;
      const same=points.find(q=>Math.hypot(p.x-q.x,p.y-q.y)<Math.min(p.radius,q.radius)*.8);
      if(same) {
        if(!same.sources.includes(p.source)) same.sources.push(p.source);
      } else if(points.length<6) points.push({...p,sources:[p.source]});
    }
    return points;
  }
  const original=base.map(p=>({...p,source:'base'}));
  return {tone:combine(original,tone),color:combine(original,color),both:combine(original,tone,color)};
}
