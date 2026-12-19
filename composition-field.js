// Coordinates in analysis pixels: a unit of distance is identical along both axes.
function compositionCenters(tones,saliency=null,gaze=[]){
  const {raw,coarse}=tones,{width:w,height:h,labels}=raw;
  const span=Math.max(w,h),step=Math.max(1,Math.round(span/32));
  const cols=Math.ceil(w/step),rows=Math.ceil(h/step);
  const cells=Array.from({length:cols*rows},()=>({n:0,x:0,y:0,tone:0,color:0,contrast:0,saliency:0}));
  let total=0,count=0;
  for(let i=0;i<labels.length;i++)if(labels[i]){total+=coarse.light[i];count++;}
  if(!count)return [];
  const mean=total/count;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(!labels[i])continue;
    const c=cells[Math.floor(y/step)*cols+Math.floor(x/step)];
    c.n++;c.x+=x+.5;c.y+=y+.5;
    c.tone+=Math.abs(coarse.light[i]-mean)/105;
    c.color+=(raw.tension[i]+raw.colorAccent[i]*1.5)/255;
    c.contrast+=(raw.hardness[i]+raw.detail[i]*.45)/255;
    if(saliency){
      const sx=Math.floor((x+.5)*saliency.width/w),sy=Math.floor((y+.5)*saliency.height/h);
      c.saliency+=saliency.data[4*(sy*saliency.width+sx)+3]/255;
    }
  }
  const centers=[];
  for(const kind of ['tone','color',saliency?'saliency':'contrast']){
    // Smooth the evidence before picking two separated neighbourhoods per channel.
    const score=cells.map((cell,i)=>{
      if(!cell.n)return 0;
      let sum=0,weight=0;
      const x=i%cols,y=Math.floor(i/cols);
      for(let j=Math.max(0,y-2);j<=Math.min(rows-1,y+2);j++)
        for(let k=Math.max(0,x-2);k<=Math.min(cols-1,x+2);k++){
          const c=cells[j*cols+k],f=(3-Math.abs(j-y))*(3-Math.abs(k-x));
          sum+=c[kind]*f;weight+=c.n*f;
        }
      return sum/weight;
    });
    const average=score.reduce((a,b)=>a+b,0)/cells.filter(c=>c.n).length;
    for(let pass=0;pass<2;pass++){
      const peak=Math.max(...score),idx=score.indexOf(peak);
      if(peak<.045 || peak-average<.025)break;
      // Integrate a connected peak, so flat plateaus do not pick the first scanline.
      const queue=[idx],cut=average+.45*(peak-average);
      let sx=0,sy=0,mass=0;
      for(let k=0;k<queue.length;k++){
        const i=queue[k],c=cells[i];
        if(score[i]<cut)continue;
        const weight=score[i]-average;
        sx+=weight*c.x;sy+=weight*c.y;mass+=weight*c.n;
        score[i]=0;
        if(i%cols)queue.push(i-1);
        if(i%cols+1<cols)queue.push(i+1);
        if(i>=cols)queue.push(i-cols);
        if(i+cols<cells.length)queue.push(i+cols);
      }
      cells.forEach((c,i)=>{
        if(c.n && Math.hypot(c.x/c.n-sx/mass,c.y/c.n-sy/mass)<.20*span)score[i]=0;
      });
      centers.push({kind,x:sx/mass,y:sy/mass,weight:Math.min(1,(peak-average)*2)});
    }
  }
  for(const [x,y] of gaze.slice(0,3)){
    if(x>=0 && x<=1 && y>=0 && y<=1)centers.push({kind:'gaze',x:x*w,y:y*h,weight:.8});
  }
  return centers;
}

function compositionField(w,h,centers,geometry={}){
  const span=Math.max(w,h),width=Math.max(1,Math.round(64*w/span)),height=Math.max(1,Math.round(64*h/span));
  const data=new Uint8Array(width*height*4);
  const lines=['horizontal','vertical','diagonal'].flatMap(k=>geometry[k]||[])
    .filter(l=>!l.accentAxis && !l.regionAxis)
    .map(({x1,y1,x2,y2})=>({x1,y1,dx:x2-x1,dy:y2-y1,len:Math.hypot(x2-x1,y2-y1)}))
    .filter(l=>l.len>span*.12).sort((a,b)=>b.len-a.len).slice(0,16);
  // A separate geometric balance point, not an average of the other channels.
  if(lines.length){
    const mass=lines.reduce((s,l)=>s+l.len,0);
    const x=lines.reduce((s,l)=>s+l.len*(l.x1+l.dx/2),0)/mass;
    const y=lines.reduce((s,l)=>s+l.len*(l.y1+l.dy/2),0)/mass;
    centers=[...centers,{kind:'geometry',x,y,weight:Math.min(.65,mass/span*.3)}];
  }
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=(i+.5)*w/width,y=(j+.5)*h/height;
    let vx=0,vy=0,total=0;
    for(const c of centers){
      const dx=(c.x-x)/span,dy=(c.y-y)/span,d2=dx*dx+dy*dy;
      const f=c.weight*Math.exp(-d2*10)/Math.sqrt(d2+.0025);
      vx+=f*dx;vy+=f*dy;total+=f*Math.sqrt(d2);
    }
    // Opposing pulls can cancel without implying that the region is empty.
    const opposition=Math.max(0,total-Math.hypot(vx,vy))/(.45+total);
    let tx=0,ty=0,weight=0;
    for(const l of lines){
      const ux=l.dx/l.len,uy=l.dy/l.len;
      const t=Math.max(0,Math.min(l.len,(x-l.x1)*ux+(y-l.y1)*uy));
      const dx=(x-l.x1-t*ux)/span,dy=(y-l.y1-t*uy)/span;
      const f=Math.exp(-100*(dx*dx+dy*dy))*l.len/span;
      const along=vx*ux+vy*uy;
      tx+=f*along*ux;ty+=f*along*uy;weight+=f;
    }
    const p=(j*width+i)*4,den=(.45+total)*(.55+weight);
    data[p]=128+Math.round(127*(.55*vx+tx)/den);
    data[p+1]=128+Math.round(127*(.55*vy+ty)/den);
    data[p+2]=Math.round(255*opposition);
    data[p+3]=Math.round(255*total/(.45+total));
  }
  return {width,height,data,centers};
}

function drawComposition(canvas,field,w,h){
  const scale=800/Math.max(w,h);
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  const ctx=canvas.getContext('2d'),{width,height,data}=field;
  const dx=canvas.width/width,dy=canvas.height/height;
  const buffer=document.createElement('canvas');
  buffer.width=width;buffer.height=height;
  const back=buffer.getContext('2d'),pixels=back.createImageData(width,height);
  for(let p=0;p<data.length;p+=4){
    const f=data[p+2]/320;
    pixels.data.set([16+212*f,23+87*f,34+31*f,255],p);
  }
  back.putImageData(pixels,0,0);
  ctx.drawImage(buffer,0,0,canvas.width,canvas.height);
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const p=4*(j*width+i),u=(data[p]-128)/127,v=(data[p+1]-128)/127;
    if(i%2 || j%2 || Math.hypot(u,v)<.035)continue;
    ctx.save();ctx.translate((i+.5)*dx,(j+.5)*dy);ctx.rotate(Math.atan2(v,u));
    const len=3+20*Math.hypot(u,v);
    ctx.strokeStyle='#d9ecff';ctx.lineWidth=1.5;
    ctx.beginPath();ctx.moveTo(-len/2,0);ctx.lineTo(len/2,0);
    ctx.lineTo(len/2-3,-3);ctx.moveTo(len/2,0);ctx.lineTo(len/2-3,3);ctx.stroke();ctx.restore();
  }
  const codes={geometry:'L',tone:'T',color:'C',contrast:'K',saliency:'S',gaze:'G'};
  ctx.font='bold 15px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  const used=[];
  for(const c of field.centers){
    const x=c.x*scale,y=c.y*scale;
    let X=Math.max(12,Math.min(canvas.width-12,x)),Y=Math.max(12,Math.min(canvas.height-12,y));
    for(let k=1;k<30 && used.some(([a,b])=>Math.hypot(a-X,b-Y)<24);k++){
      X=Math.max(12,Math.min(canvas.width-12,x+Math.cos(k*2.4)*6*k));
      Y=Math.max(12,Math.min(canvas.height-12,y+Math.sin(k*2.4)*6*k));
    }
    used.push([X,Y]);
    ctx.strokeStyle='#ffda85';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(X,Y);ctx.stroke();
    ctx.fillStyle='#ffda85';ctx.beginPath();ctx.arc(X,Y,11,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#101722';ctx.fillText(codes[c.kind],X,Y);
  }
}
