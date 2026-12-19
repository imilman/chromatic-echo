// Self-contained for the blob worker. Compare chromaticity, not lightness.
function analyzeChromatic({width:w,height:h,data}){
  const n=w*h, stride=w+1, size=stride*(h+1);
  const linear=Float64Array.from({length:256},(_,i)=>{
    const v=i/255;
    return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
  });
  const a=new Float32Array(n),b=new Float32Array(n);
  const A=new Float64Array(size),B=new Float64Array(size),N=new Uint32Array(size);
  // Group nearby OKLab a,b cells for rarity. Ignore fully transparent pixels.
  const bins=new Uint32Array(64*64),keys=new Uint16Array(n);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,p=i*4,j=(y+1)*stride+x+1,visible=data[p+3]>0;
    if(visible){
      const r=linear[data[p]],g=linear[data[p+1]],blue=linear[data[p+2]];
      const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*blue);
      const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*blue);
      const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*blue);
      a[i]=1.9779984951*l-2.428592205*m+.4505937099*s;
      b[i]=.0259040371*l+.7827717662*m-.808675766*s;
      keys[i]=32+Math.round(a[i]*40)+64*(32+Math.round(b[i]*40));
      bins[keys[i]]++;
    }
    A[j]=a[i]+A[j-1]+A[j-stride]-A[j-stride-1];
    B[j]=b[i]+B[j-1]+B[j-stride]-B[j-stride-1];
    N[j]=Number(visible)+N[j-1]+N[j-stride]-N[j-stride-1];
  }
  const rarity=new Float32Array(bins.length);
  bins.forEach((count,k)=>{
    if(!count)return;
    let nearby=0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)nearby+=bins[k+dy*64+dx];
    rarity[k]=Math.max(0,1-nearby/(.14*N[size-1]));
  });
  const near=Math.max(1,Math.round(Math.max(w,h)*.005)),far=near*8;
  function sum(table,x,y,r){
    const x0=Math.max(0,x-r),x1=Math.min(w,x+r+1);
    const top=Math.max(0,y-r)*stride,bottom=Math.min(h,y+r+1)*stride;
    return table[bottom+x1]-table[bottom+x0]-table[top+x1]+table[top+x0];
  }
  const tension=new Uint8Array(n),colorAccent=new Uint8Array(n),chromaField=new Uint8Array(4*n);
  const unit=v=>Math.max(0,Math.min(1,v));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,p=i*4;
    chromaField[p+2]=chromaField[p+3]=128;
    if(!data[p+3])continue;
    const local=sum(N,x,y,near),ring=sum(N,x,y,far)-local;
    if(!ring)continue;
    const sa=sum(A,x,y,near),sb=sum(B,x,y,near);
    const u=sa/local,v=sb/local;
    // Reinforce a coherent step without treating a lone speck as a colour field.
    const da=u-(sum(A,x,y,far)-sa)/ring,db=v-(sum(B,x,y,far)-sb)/ring;
    const boost=.25*unit((Math.hypot(da,db)-.012)/.03);
    const du=da+boost*(a[i]-u),dv=db+boost*(b[i]-v);
    const distance=Math.hypot(du,dv);
    const contrast=unit((distance-.009)/.105);
    // Isolated speckles disagree with the local mean; coherent accents persist.
    const agreement=unit(1-Math.hypot(a[i]-u,b[i]-v)/.085);
    const accent=contrast*agreement*rarity[keys[i]]*unit((Math.hypot(u,v)-.02)/.075);
    tension[i]=Math.round(255*contrast);
    colorAccent[i]=Math.round(255*accent);
    chromaField[p]=tension[i];chromaField[p+1]=colorAccent[i];
    // Signed, strength-weighted direction; neutral when the two means coincide.
    const scale=127*contrast/Math.max(distance,.001);
    chromaField[p+2]=128+Math.round(du*scale);
    chromaField[p+3]=128+Math.round(dv*scale);
  }
  return {tension,colorAccent,chromaField};
}
