// Self-contained for the file:// blob worker. Thresholds are upper bounds (inclusive).
function analyzeTones({width:w,height:h,data},filtered,reference) {
  const n=w*h, light=new Uint8Array(n), histogram=new Uint32Array(256);
  for(let i=0;i<n;i++){
    const p=4*i;
    light[i]=filtered?filtered[i]:Math.round(.2126*data[p]+.7152*data[p+1]+.0722*data[p+2]);
    if(data[p+3]) histogram[light[i]]++;
  }
  // Multi-Otsu: maximize the sum of squared class sums divided by class size.
  const count=[0], sum=[0], bins=[];
  histogram.forEach((v,i)=>{
    if(!v)return;
    bins.push(i);
    count.push(count.at(-1)+v);
    sum.push(sum.at(-1)+v*i);
  });
  const end=bins.length;
  const score=(a,b)=>(sum[b]-sum[a])**2/(count[b]-count[a]);
  // Mid-gap cuts preserve the original classes and center blurred two-level steps.
  const cut=i=>Math.floor((bins[i-1]+bins[i])/2);
  let best2=-1,best3=-1,two=[],three=[];
  for(let a=1;!reference && a<end;a++){
    const left=score(0,a), pair=left+score(a,end);
    if(pair>best2){best2=pair;two=[cut(a)];}
    for(let b=a+1;b<end;b++){
      const triple=left+score(a,b)+score(b,end);
      if(triple>best3){best3=triple;three=[cut(a),cut(b)];}
    }
  }
  if(end<3) three=two;
  if(reference){two=reference.two;three=reference.three;}
  const binary=new Uint8Array(n), ternary=new Uint8Array(n), labels=new Uint32Array(n);
  for(let i=0;i<n;i++){
    if(!data[4*i+3])continue;
    const v=light[i];
    binary[i]=!two.length?v:v<=two[0]?0:255;
    ternary[i]=three.length<2?binary[i]:v<=three[0]?0:v<=three[1]?128:255;
  }
  // Four-connected components; keep small regions in the map, annotate only large ones.
  const queue=new Uint32Array(n), masses=[];
  let id=0;
  for(let i=0;i<n;i++){
    if(labels[i] || !data[4*i+3])continue;
    queue[0]=i;labels[i]=++id;
    let size=1,sx=0,sy=0,x0=w,y0=h,x1=0,y1=0;
    const visit=j=>{
      if(!labels[j] && ternary[j]===ternary[i] && data[4*j+3]){
        labels[j]=id;queue[size++]=j;
      }
    };
    for(let k=0;k<size;k++){
      const j=queue[k],x=j%w,y=Math.floor(j/w);
      sx+=x+.5;sy+=y+.5;
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      if(x)visit(j-1);
      if(x+1<w)visit(j+1);
      if(y)visit(j-w);
      if(y+1<h)visit(j+w);
    }
    const share=size/count[end];
    if(share>=.01)masses.push({id,tone:ternary[i],size,share,x:sx/size,y:sy/size,x0,y0,x1,y1});
  }
  masses.sort((a,b)=>b.size-a.size);
  return {width:w,height:h,light,binary,ternary,labels,masses,two,three,regions:id};
}

function drawTones(canvas,map,mode){
  canvas.width=map.width;canvas.height=map.height;
  const ctx=canvas.getContext('2d'), frame=ctx.createImageData(map.width,map.height);
  const major=new Set(map.masses.map(m=>m.id));
  for(let i=0;i<map.labels.length;i++){
    const id=map.labels[i];
    if(!id)continue;
    const v=mode==='masses'?map.ternary[i]:map[mode][i];
    const p=4*i;
    frame.data[p]=frame.data[p+1]=frame.data[p+2]=v;
    if(mode==='masses' && major.has(id)){
      const tint=210-v*.74;
      for(let c=0;c<3;c++)frame.data[p+c]=50+v*.61+42*Math.cos((tint+c*120)*Math.PI/180);
    }
    frame.data[p+3]=255;
  }
  ctx.putImageData(frame,0,0);
  if(mode==='surfaceDirection'){
    ctx.lineWidth=1.6;ctx.strokeStyle='#ffac46';ctx.lineCap='round';
    for(let y=5;y<map.height;y+=11)for(let x=5;x<map.width;x+=11){
      const i=y*map.width+x,p=i*4;
      if(map.surfaceDirection[i]<18)continue;
      const angle=.5*Math.atan2(map.surfaceField[p+3]-128,map.surfaceField[p+2]-128);
      const dx=4*Math.cos(angle),dy=4*Math.sin(angle);
      ctx.beginPath();ctx.moveTo(x-dx,y-dy);ctx.lineTo(x+dx,y+dy);ctx.stroke();
    }
  }
  if(mode==='masses')for(const m of map.masses){
    ctx.beginPath();ctx.arc(m.x,m.y,3,0,2*Math.PI);
    ctx.fillStyle='white';ctx.fill();ctx.strokeStyle='black';ctx.stroke();
  }
}

// Keep thresholds fixed: a change of scale must not re-stretch a nearly flat field.
function tonalPyramid(image,analyze){
  const raw=analyze(image), {width:w,height:h,light,labels}=raw;
  // Sliding box filter, normalized over visible samples. Three passes approximate Gaussian smoothing.
  function pass(src,dst,lines,length,stride,step,r){
    for(let line=0;line<lines;line++){
      const base=line*step;
      let total=0,count=0;
      for(let x=-r;x<length;x++){
        const add=base+(x+r)*stride,drop=base+(x-r-1)*stride;
        if(x+r<length && labels[add]){total+=src[add];count++;}
        if(x>r && labels[drop]){total-=src[drop];count--;}
        if(x>=0 && labels[base+x*stride])dst[base+x*stride]=total/count;
      }
    }
  }
  function scale(fraction){
    const radius=Math.round(Math.max(w,h)*fraction);
    const field=Float32Array.from(light),tmp=new Float32Array(light.length);
    for(let i=0;i<3 && radius;i++){
      pass(field,tmp,h,w,1,w,radius);
      pass(tmp,field,w,h,w,1,radius);
    }
    const smoothed=Uint8Array.from(field,Math.round);
    return {...analyze(image,smoothed,raw),radius};
  }
  const medium=scale(.005),coarse=scale(.015);
  raw.detail=light.map((v,i)=>Math.min(255,4*Math.abs(v-medium.light[i])));
  // Require contrast on opposite sides of a local ridge/spot, not a single edge.
  const packed=new Uint8Array(light.length*4),accent=new Uint8Array(light.length);
  const d=Math.max(1,coarse.radius), axes=[[d,0],[0,d],[d,d],[d,-d]];
  const mid=medium.light,broad=coarse.light;
  for(let i=0;i<light.length;i++){
    if(!labels[i])continue;
    const x=i%w,y=Math.floor(i/w),sign=Math.sign(mid[i]-broad[i]);
    const fine=sign*(light[i]-broad[i]),support=Math.abs(mid[i]-broad[i]);
    let ridge=0;
    if(fine>12 && support>5){
      for(const [dx,dy] of axes){
        if(x<dx || x+dx>=w || y<Math.abs(dy) || y+Math.abs(dy)>=h)continue;
        const delta=dy*w+dx,a=i-delta,b=i+delta;
        if(labels[a] && labels[b]){
          ridge=Math.max(ridge,Math.min(sign*(mid[i]-mid[a]),sign*(mid[i]-mid[b])));
        }
      }
    }
    const strength=Math.max(0,Math.min(1,(ridge-6)/42,(fine-12)/55,(support-5)/25));
    accent[i]=128+sign*Math.round(127*strength);
    const p=4*i;
    packed[p]=broad[i];packed[p+1]=mid[i];packed[p+2]=accent[i];packed[p+3]=255;
  }
  raw.accent=accent;
  raw.field=packed;
  return {raw,medium,coarse};
}
