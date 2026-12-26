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
    last=null;frame=0;imageId=id;surfaceMap=null;
  }
  function update(source,time,advance,id,clear,surface,fieldWidth,fieldHeight,lineSource,eraserSource,lineEraserSource,flow=1,fadeRate=1,gridWidth=source.width,gridHeight=source.height){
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
    const doAdvection=frame%2===0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x, sx=doAdvection ? x-vx[i]*.4*flow : x, sy=doAdvection ? y-vy[i]*.4*flow : y;
      flowX[i]=sample(vx,sx,sy,1,0);
      flowY[i]=sample(vy,sx,sy,1,0);
      const incoming=[
        1-pixels.data[4*i]/255,
        1-pixels.data[4*i+1]/255,
        1-pixels.data[4*i+2]/255
      ];
      const strength=Math.max(...incoming);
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
      for(let c=0;c<3;c++){
        let carried=sample(previous,sx,sy,3,c)*fade;
        // The fourth figure lifts earlier pigment and deposits its own bright colour.
        if(eraserPixels)carried=carried*wash+(1-wash)*(1-eraserPixels[4*i+c]/255);
        if(lineAlpha>0){
          const lineColor=sample(lineEraserPremultiplied,lineX,lineY,3,c)/lineAlpha;
          carried=carried*lineWash+(1-lineWash)*(1-lineColor);
        }
        next[3*i+c]=carried*(1-injection*strength)+incoming[c]*injection;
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
        const noiseX=Math.sin(x*12.9898+y*78.233)*43758.5453;
        const noiseY=Math.sin(x*39.346+y*11.135)*24634.6345;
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
        forcedX[i]=Math.max(-1,Math.min(1,flowX[i]-(density(r)-density(l))*.5+(noiseX-Math.floor(noiseX)-.5)*.6+guide*(axisX ? axisX[i] : 0)+influence*.65*swirlX));
        forcedY[i]=Math.max(-1,Math.min(1,flowY[i]-(density(d)-density(u))*.5+(noiseY-Math.floor(noiseY)-.5)*.6+guide*(axisY ? axisY[i] : 0)+influence*.65*swirlY));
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
      pixels.data[4*i+3]=255;
    }
    frame++;
    dye=next;
    ctx.putImageData(pixels,0,0);
    return canvas;
  }
  return {update,currentFrame:()=>canvas};
}
