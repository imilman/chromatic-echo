function watercolorGridSize(width,height){
  return {width:Math.max(2,Math.round(width/2)),height:Math.max(2,Math.round(height/2))};
}

// Low-resolution fluid state driven by the already masked Watercolor frame.
function createWatercolorFluid() {
  const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d',{willReadFrequently:true});
  const motionCanvas=document.createElement('canvas');
  const motionContext=motionCanvas.getContext('2d',{willReadFrequently:true});
  const eraserCanvas=document.createElement('canvas');
  const eraserContext=eraserCanvas.getContext('2d',{willReadFrequently:true});
  const lineEraserCanvas=document.createElement('canvas');
  const lineEraserContext=lineEraserCanvas.getContext('2d',{willReadFrequently:true});
  const sedimentCanvas=document.createElement('canvas');
  const sedimentCtx=sedimentCanvas.getContext('2d');
  let fixed,wetness,relief,sedimentPixels,noiseFieldX,noiseFieldY;
  let motionTime=0;
  let w=0,h=0, vx,vy,dye, last=null, imageId=null, frame=0;
  let surfaceMap=null, axisX=null, axisY=null, axisStrength=null;
  function reset(width,height,id){
    ({width:w,height:h}=watercolorGridSize(width,height));
    canvas.width=w;canvas.height=h;
    motionCanvas.width=w;motionCanvas.height=h;motionTime=0;
    eraserCanvas.width=w;eraserCanvas.height=h;
    lineEraserCanvas.width=w;lineEraserCanvas.height=h;
    vx=new Float32Array(w*h);vy=new Float32Array(w*h);dye=new Float32Array(w*h*3);
    sedimentCanvas.width=w;sedimentCanvas.height=h;
    sedimentPixels=sedimentCtx.createImageData(w,h);
    fixed=new Float32Array(dye.length);
    wetness=new Float32Array(w*h);
    relief=new Float32Array(w*h);
    noiseFieldX=new Float32Array(w*h);noiseFieldY=new Float32Array(w*h);
    // Fixed paper depressions, independent of the evolving velocity field.
    for(let i=0;i<w*h;i++){
      const n=Math.sin((i%w)*71.37+Math.floor(i/w)*39.13)*43758.5453;
      relief[i]=n-Math.floor(n);
      const x=i%w,y=Math.floor(i/w);
      const nx=Math.sin(x*12.9898+y*78.233)*43758.5453;
      const ny=Math.sin(x*39.346+y*11.135)*24634.6345;
      noiseFieldX[i]=nx-Math.floor(nx)-.5;
      noiseFieldY[i]=ny-Math.floor(ny)-.5;
    }
    last=null;frame=0;imageId=id;surfaceMap=null;
  }
  function update(source,time,advance,id,clear,surface,fieldWidth,fieldHeight,lineSource,eraserSource,lineEraserSource,flow=1,fadeRate=1,gridWidth=source.width,gridHeight=source.height,grain=.6){
    const size=watercolorGridSize(gridWidth,gridHeight);
    if(clear || !w || imageId!==id || w!==size.width || h!==size.height)reset(gridWidth,gridHeight,id);
    if(surfaceMap!==surface && surface && fieldWidth>0 && fieldHeight>0 && surface.length===fieldWidth*fieldHeight*4){
      surfaceMap=surface;
      axisX=new Float32Array(w*h);axisY=new Float32Array(w*h);axisStrength=new Float32Array(w*h);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=y*w+x;
        const fx=Math.min(fieldWidth-1,Math.floor((x+.5)*fieldWidth/w));
        const fy=Math.min(fieldHeight-1,Math.floor((y+.5)*fieldHeight/h));
        const index=4*(fy*fieldWidth+fx);
        const u=(surface[index+2]-128)/127, v=(surface[index+3]-128)/127;
        const coherence=Math.min(1,Math.hypot(u,v));
        if(coherence<.015)continue;
        const angle=.5*Math.atan2(v,u);
        let xAxis=Math.cos(angle),yAxis=Math.sin(angle);
        // The tensor represents an undirected axis; choose one stable sign.
        if(xAxis*.8+yAxis*.6<0){xAxis=-xAxis;yAxis=-yAxis;}
        axisX[i]=xAxis;axisY[i]=yAxis;axisStrength[i]=coherence*surface[index]/255;
      }
    } else if(!surface || fieldWidth<=0 || fieldHeight<=0 || surface.length!==fieldWidth*fieldHeight*4){
      surfaceMap=null;axisX=null;axisY=null;axisStrength=null;
    }
    if(!advance){last=null;return canvas;}
    ctx.drawImage(source,0,0,w,h);
    const pixels=ctx.getImageData(0,0,w,h);
    const dt=last===null ? 1/30 : Math.min(.08,Math.max(0,(time-last)/1000));
    last=time;
    motionTime+=dt;
    let lineInfluence=null;
    if(lineSource){
      motionContext.clearRect(0,0,w,h);
      motionContext.filter='blur('+Math.max(3,Math.min(w,h)*.04)+'px)';
      motionContext.drawImage(lineSource,0,0,w,h);
      motionContext.filter='none';
      lineInfluence=motionContext.getImageData(0,0,w,h).data;
    }
    let eraserPixels=null;
    if(eraserSource){
      eraserContext.clearRect(0,0,w,h);
      eraserContext.drawImage(eraserSource,0,0,w,h);
      eraserPixels=eraserContext.getImageData(0,0,w,h).data;
    }
    let lineEraserPixels=null,lineEraserPremultiplied=null;
    if(lineEraserSource){
      lineEraserContext.clearRect(0,0,w,h);
      lineEraserContext.drawImage(lineEraserSource,0,0,w,h);
      lineEraserPixels=lineEraserContext.getImageData(0,0,w,h).data;
      if(lineEraserPixels.some((value,index)=>index%4===3 && value>0)){
        lineEraserPremultiplied=new Float32Array(w*h*3);
        for(let i=0;i<w*h;i++)for(let c=0;c<3;c++){
          lineEraserPremultiplied[3*i+c]=lineEraserPixels[4*i+c]*lineEraserPixels[4*i+3]/255;
        }
      } else lineEraserPixels=null;
    }
    const previous=dye, next=new Float32Array(dye.length);
    const count=w*h;
    const sample=(data,x,y,stride,channel)=>{
      x=Math.max(0,Math.min(w-1,x));y=Math.max(0,Math.min(h-1,y));
      const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(w-1,x0+1),y1=Math.min(h-1,y0+1);
      const a=x-x0,b=y-y0;
      return (data[(y0*w+x0)*stride+channel]*(1-a)+data[(y0*w+x1)*stride+channel]*a)*(1-b)
        +(data[(y1*w+x0)*stride+channel]*(1-a)+data[(y1*w+x1)*stride+channel]*a)*b;
    };
    // Buffer A: advect all properties on alternating simulation frames.
    let flowX=new Float32Array(count),flowY=new Float32Array(count);
    const fade=Math.exp(-dt*.07*fadeRate), injection=1-Math.exp(-dt*3);
    const drying=Math.exp(-dt*.85),smudgeRate=1-Math.exp(-dt*4);
    const doAdvection=frame%2===0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x, sx=doAdvection ? x-vx[i]*.4*flow : x, sy=doAdvection ? y-vy[i]*.4*flow : y;
      flowX[i]=doAdvection ? sample(vx,sx,sy,1,0) : vx[i];
      flowY[i]=doAdvection ? sample(vy,sx,sy,1,0) : vy[i];
      const inR=1-pixels.data[4*i]/255,inG=1-pixels.data[4*i+1]/255,inB=1-pixels.data[4*i+2]/255;
      const strength=Math.max(inR,inG,inB);
      const wash=eraserPixels ? Math.exp(-dt*6*eraserPixels[4*i+3]/255) : 1;
      let lineX=0,lineY=0,lineAlpha=0,lineWash=1;
      if(lineEraserPixels){
        const scale=Math.min(w,h),px=x/scale,py=y/scale;
        const phase=motionTime*.09;
        const warpX=(Math.sin(py*1.6+phase)+.08*Math.sin(py*3.2-px*.6))*.035*scale;
        const warpY=(Math.sin(px*1.6-phase)+.08*Math.sin(px*3.2+py*.6))*.035*scale;
        lineX=x+warpX;lineY=y+warpY;
        lineAlpha=sample(lineEraserPixels,lineX,lineY,4,3);
        lineWash=Math.exp(-dt*6*lineAlpha/255);
      }
      // Rewetting releases pigment into the mobile layer for the next flow step.
      const contact=Math.max(Math.min(1,2*strength),lineAlpha/255,eraserPixels ? eraserPixels[4*i+3]/255 : 0);
      wetness[i]=Math.max(wetness[i]*drying,contact);
      // Slow exchange prevents even a faint wash from eventually locking
      // entirely into isolated grid cells. Keep nearby settling rates close.
      const lift=1-Math.exp(-dt*(contact*5+(grain===0 ? 4 : .12)));
      const settle=dt*grain*(.055+.035*relief[i])*(1-.92*wetness[i]);
      for(let c=0;c<3;c++){
        const j=3*i+c;
        const old=fixed[j]*fade;
        let carried=(doAdvection ? sample(previous,sx,sy,3,c) : previous[j])*fade;
        // Wet contact gently redistributes existing pigment along the local flow.
        if(strength>0.01){
          const l=y*w+Math.max(0,x-1),r=y*w+Math.min(w-1,x+1),u=Math.max(0,y-1)*w+x,d=Math.min(h-1,y+1)*w+x;
          const spread=(previous[3*l+c]+previous[3*r+c]+previous[3*u+c]+previous[3*d+c])*.25*fade;
          const smudge=smudgeRate*Math.min(1,strength*2);
          carried+=(spread-carried)*smudge;
        }
        carried+=old*lift;
        // The fourth figure lifts earlier pigment and deposits its own bright colour.
        if(eraserPixels)carried=carried*wash+(1-wash)*(1-eraserPixels[4*i+c]/255);
        if(lineAlpha>0){
          const lineColor=sample(lineEraserPremultiplied,lineX,lineY,3,c)/lineAlpha;
          carried=carried*lineWash+(1-lineWash)*(1-lineColor);
        }
        const bound=old*(1-lift)*wash*lineWash*(1-injection*strength);
        next[j]=Math.min(1-bound,carried*(1-injection*strength)+(c===0 ? inR : c===1 ? inG : inB)*injection);
        fixed[j]=bound;
      }
      // Estimate settling propensity from the mobile mixture, applying one
      // fraction to all channels so a single pigment does not change hue.
      const j=3*i;
      const amount=Math.max(next[j],next[j+1],next[j+2]);
      if(amount>0 && settle>0){
        const affinity=1+.55*(next[j]-next[j+2])/amount;
        const fraction=1-Math.exp(-settle*affinity);
        for(let c=0;c<3;c++){
          const deposit=next[j+c]*fraction;
          fixed[j+c]+=deposit;
          next[j+c]-=deposit;
        }
      }
    }
    // Buffer B: one ALPHA=1 neighbor average per frame.
    let smoothX=new Float32Array(count),smoothY=new Float32Array(count);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x,l=y*w+Math.max(0,x-1),r=y*w+Math.min(w-1,x+1),u=Math.max(0,y-1)*w+x,d=Math.min(h-1,y+1)*w+x;
      smoothX[i]=(flowX[i]+flowX[l]+flowX[r]+flowX[u]+flowX[d])/5;
      smoothY[i]=(flowY[i]+flowY[l]+flowY[r]+flowY[u]+flowY[d])/5;
    }
    flowX=smoothX;flowY=smoothY;
    // Buffer C: pressure, noise, clamp and a second velocity average on
    // alternating frames. RGB absorption provides a scalar density.
    const density=i=>Math.max(next[3*i],next[3*i+1],next[3*i+2]);
    if(doAdvection){
      const forcedX=new Float32Array(count),forcedY=new Float32Array(count);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=y*w+x,l=y*w+Math.max(0,x-1),r=y*w+Math.min(w-1,x+1),u=Math.max(0,y-1)*w+x,d=Math.min(h-1,y+1)*w+x;

        const guide=axisStrength ? axisStrength[i]*.18 : 0;
        const influence=lineInfluence ? Math.min(1,lineInfluence[4*i+3]/48) : 0;
        let swirlX=0,swirlY=0;
        if(influence>0){
          const scale=Math.min(w,h), px=x/scale, py=y/scale;
          const phase=motionTime*.16;
          // Broad, slowly evolving counter-rotating eddies around sounding lines.
          swirlX=Math.sin(px*4.0+phase)*Math.cos(py*4.0-phase*.7)
                +.20*Math.sin(px*8.0-phase*.6+1.7)*Math.cos(py*8.0+phase+.8);
          swirlY=-Math.cos(px*4.0+phase)*Math.sin(py*4.0-phase*.7)
                -.20*Math.cos(px*8.0-phase*.6+1.7)*Math.sin(py*8.0+phase+.8);
        }
        forcedX[i]=Math.max(-1,Math.min(1,flowX[i]-(density(r)-density(l))*.5+noiseFieldX[i]*.6+guide*(axisX ? axisX[i] : 0)+influence*.65*swirlX));
        forcedY[i]=Math.max(-1,Math.min(1,flowY[i]-(density(d)-density(u))*.5+noiseFieldY[i]*.6+guide*(axisY ? axisY[i] : 0)+influence*.65*swirlY));
      }
      smoothX=new Float32Array(count);smoothY=new Float32Array(count);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=y*w+x,l=y*w+Math.max(0,x-1),r=y*w+Math.min(w-1,x+1),u=Math.max(0,y-1)*w+x,d=Math.min(h-1,y+1)*w+x;
        smoothX[i]=(forcedX[i]+flowX[l]+flowX[r]+flowX[u]+flowX[d])/5;
        smoothY[i]=(forcedY[i]+flowY[l]+flowY[r]+flowY[u]+flowY[d])/5;
      }
      flowX=smoothX;flowY=smoothY;
    }
    // Buffer D has RELAX_DIVERGENCE_FACTOR=0 in the supplied Common.glsl;
    // consequently it clamps velocity but does not change divergence.
    for(let i=0;i<count;i++){
      vx[i]=Math.max(-1,Math.min(1,flowX[i]));
      vy[i]=Math.max(-1,Math.min(1,flowY[i]));
      for(let c=0;c<3;c++)pixels.data[4*i+c]=Math.round(255*(1-next[3*i+c]));
      for(let c=0;c<3;c++)sedimentPixels.data[4*i+c]=Math.round(255*fixed[3*i+c]);
      sedimentPixels.data[4*i+3]=255;
      pixels.data[4*i+3]=255;
    }
    frame++;
    dye=next;
    ctx.putImageData(pixels,0,0);
    sedimentCtx.putImageData(sedimentPixels,0,0);
    return canvas;
  }
  return {update,currentFrame:()=>canvas,sediment:sedimentCanvas};
}
