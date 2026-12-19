// Local edge character, not semantic segmentation. Kept self-contained for the blob worker.
function analyzeBoundaries({width:w,height:h,data}){
  const n=w*h, r=Math.max(3,Math.round(Math.max(w,h)*.015));
  const edges=new Float32Array(3*n), temp=new Float32Array(3*n);
  const axes=[[1,0,1,0],[0,1,-1,0],[1,1,0,1],[1,-1,0,-1]];
  function contrast(a,b){
    // RGB distance retains chromatic edges even at equal luma.
    return Math.hypot(data[a]-data[b],data[a+1]-data[b+1],data[a+2]-data[b+2])/Math.sqrt(3);
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(!data[4*i+3])continue;
    let best=0;
    for(const [dx,dy,xx,xy] of axes){
      const margin=r;
      if(x<margin*Math.abs(dx) || x+margin*Math.abs(dx)>=w ||
         y<margin*Math.abs(dy) || y+margin*Math.abs(dy)>=h)continue;
      const delta=4*(dx+w*dy),a=4*i-delta,b=4*i+delta;
      if(!data[a+3] || !data[b+3])continue;
      const near=contrast(a,b);
      if(near<8)continue;
      // Require similar colour on each side along the edge and across scales.
      const farA=4*i-r*delta,farB=4*i+r*delta;
      if(!data[farA+3] || !data[farB+3])continue;
      const far=contrast(farA,farB);
      if(far<12)continue;
      // Integrate variation, not just endpoint difference: periodic marks can alias.
      let drift=0;
      for(let k=1;k<r;k++){
        const left=4*i-k*delta,right=4*i+k*delta;
        if(!data[left+3] || !data[right+3]){drift=Infinity;break;}
        drift+=contrast(left,left-delta)+contrast(right,right+delta);
      }
      if(drift>=1.5*far)continue;
      let support=0;
      for(const sign of [-1,1]){
        const tx=x-sign*dy*r,ty=y+sign*dx*r;
        if(tx<Math.abs(dx) || tx+Math.abs(dx)>=w || ty<Math.abs(dy) || ty+Math.abs(dy)>=h)continue;
        const off=4*sign*r*(dx*w-dy);
        if(data[a+off+3] && data[b+off+3])
          support+=.5*Math.max(0,1-(contrast(a,a+off)+contrast(b,b+off))/(far+20));
      }
      const score=Math.min(1,(near-8)/65,far/80)*support*far/(far+drift*2);
      if(score>best){
        best=score;
        edges[3*i]=score;edges[3*i+1]=score*xx;edges[3*i+2]=score*xy;
      }
    }
  }
  // Spread the doubled-angle normals over a neighbourhood; opposing orientations cancel.
  function smooth(src,dst,lines,length,step,stride){
    for(let l=0;l<lines;l++)for(let c=0;c<3;c++){
      const base=3*l*step+c,s=3*stride;
      let sum=0;
      for(let k=-r;k<length;k++){
        if(k+r<length)sum+=src[base+(k+r)*s];
        if(k>r)sum-=src[base+(k-r-1)*s];
        if(k>=0)dst[base+k*s]=sum/(2*r+1);
      }
    }
  }
  for(let j=0;j<2;j++){
    smooth(edges,temp,h,w,w,1);
    smooth(temp,edges,w,h,1,w);
  }
  const hardness=new Uint8Array(n),boundaryField=new Uint8Array(4*n);
  for(let i=0;i<n;i++){
    if(!data[4*i+3])continue;
    const strength=edges[3*i],a=edges[3*i+1],b=edges[3*i+2],mag=Math.hypot(a,b);
    if(mag<.0001)continue;
    hardness[i]=Math.round(255*Math.sqrt(Math.min(1,r*mag)*mag/Math.max(strength,mag)));
    boundaryField[4*i]=hardness[i];
    boundaryField[4*i+1]=Math.round(127.5*(1+a/mag));
    boundaryField[4*i+2]=Math.round(127.5*(1+b/mag));
    boundaryField[4*i+3]=255;
  }
  return {hardness,boundaryField};
}
