// Structure tensor of the reproduction, not a reconstruction of physical brush strokes.
// Self-contained for the file:// blob worker.
function analyzeSurface({width:w,height:h,data}){
  const n=w*h,stride=w+1,r=Math.max(3,Math.round(Math.max(w,h)*.03));
  const tables=Array.from({length:6},()=>new Float64Array((h+1)*stride));
  const [count,density,near,wide,axisU,axisV]=tables;
  const visible=i=>data[4*i+3]>0;
  function add(t,j,v){t[j]=v+t[j-1]+t[j-stride]-t[j-stride-1];}
  function distance(i,k){
    if(!visible(k))return 0;
    return (Math.abs(data[4*i]-data[4*k])+Math.abs(data[4*i+1]-data[4*k+1])+Math.abs(data[4*i+2]-data[4*k+2]))/3;
  }
  const unit=v=>Math.max(0,Math.min(1,v));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,j=(y+1)*stride+x+1;
    let small=0,large=0,xx=0,yy=0,xy=0;
    if(visible(i)){
      const left=x && visible(i-1)?i-1:i,right=x+1<w && visible(i+1)?i+1:i;
      const top=y && visible(i-w)?i-w:i,bottom=y+1<h && visible(i+w)?i+w:i;
      for(let c=0;c<3;c++){
        const dx=data[4*right+c]-data[4*left+c],dy=data[4*bottom+c]-data[4*top+c];
        xx+=dx*dx;yy+=dy*dy;xy+=dx*dy;
      }
      small=distance(i,right)+distance(i,bottom);
      // Two offsets avoid locking onto a single periodic pattern.
      for(const d of [3,4]){
        if(x+d<w)large+=distance(i,i+d)*.5;
        if(y+d<h)large+=distance(i,i+d*w)*.5;
      }
    }
    const weight=unit((small-3)/32),norm=xx+yy+64;
    add(count,j,Number(visible(i)));
    add(density,j,weight);
    add(near,j,small);add(wide,j,large);
    // Double-angle tangent, not gradient normal. Bound the influence of isolated edges.
    const power=Math.min(1,(xx+yy)/1800);
    add(axisU,j,power*(yy-xx)/norm);add(axisV,j,-power*2*xy/norm);
  }
  const surfaceField=new Uint8Array(n*4),surfaceDensity=new Uint8Array(n);
  const surfaceScale=new Uint8Array(n),surfaceDirection=new Uint8Array(n);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,p=i*4;
    surfaceField[p+2]=surfaceField[p+3]=128;
    if(!visible(i))continue;
    const l=Math.max(0,x-r),right=Math.min(w,x+r+1);
    const t=stride*Math.max(0,y-r),bottom=stride*Math.min(h,y+r+1);
    const box=m=>m[bottom+right]-m[bottom+l]-m[t+right]+m[t+l];
    const area=box(count),occupancy=box(density)/area;
    // Soft shoulder keeps highly textured regions distinguishable.
    const floor=Math.max(.065,1/(2*r+1));
    const amount=occupancy<=.35 ? .65*unit((occupancy-floor)/(.35-floor))
                                : .65+.35*(occupancy-.35)/.65;
    const fine=unit((box(near)/(box(wide)+area*.4)-.24)/.85);
    const u=box(axisU),v=box(axisV),length=Math.hypot(u,v);
    const coherence=unit(length/Math.max(1,area*occupancy*1.35));
    const factor=127*coherence/Math.max(length,.0001);
    surfaceField[p]=surfaceDensity[i]=Math.round(255*amount);
    surfaceField[p+1]=Math.round(255*fine);
    surfaceScale[i]=amount>0?Math.round(255*fine):0;
    surfaceDirection[i]=Math.round(255*amount*coherence);
    surfaceField[p+2]=128+Math.round(u*factor);
    surfaceField[p+3]=128+Math.round(v*factor);
  }
  return {surfaceField,surfaceDensity,surfaceScale,surfaceDirection};
}
