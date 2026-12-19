// Compress highlights and lift shadows while preserving the image's colors as
// far as possible. The original pixels remain available for color statistics.
function normalizeImageData(imageData) {
  const data=new Uint8ClampedArray(imageData.data);
  for(let i=0;i<data.length;i+=4) {
    const luminance=.2126*data[i]+.7152*data[i+1]+.0722*data[i+2];
    if(luminance<1) continue;
    const t=luminance/255;
    const target=luminance+.7*(127.5-luminance)*4*t*(1-t);
    const gain=Math.min(2.2,target/luminance);
    data[i]=Math.min(255,data[i]*gain); data[i+1]=Math.min(255,data[i+1]*gain); data[i+2]=Math.min(255,data[i+2]*gain);
  }
  return new ImageData(data,imageData.width,imageData.height);
}
function mildContrastImage(imageData) {
  const data=new Uint8ClampedArray(imageData.data);
  for(let i=0;i<data.length;i+=4) for(let c=0;c<3;c++) data[i+c]=(data[i+c]-128)*.85+128;
  return new ImageData(data,imageData.width,imageData.height);
}
// A second independent version must support a line or accent before it can
// supplement the normalized result. Unmatched normalized results are retained.
function mergeStableAnalysis(normalized, original, mild, width, height) {
  const small=Math.min(width,height), variants=[normalized,original,mild];
  const matchLine=(a,b,kind)=>{
    if(kind==='horizontal') return Math.abs(a.y1-b.y1)<Math.max(3,small*.02);
    const ax=a.x2-a.x1,ay=a.y2-a.y1,bx=b.x2-b.x1,by=b.y2-b.y1;
    const al=Math.hypot(ax,ay),bl=Math.hypot(bx,by);
    if(!al || !bl || Math.abs((ax*bx+ay*by)/(al*bl))<.996) return false;
    const dx=(b.x1+b.x2-a.x1-a.x2)/2,dy=(b.y1+b.y2-a.y1-a.y2)/2;
    if(Math.abs(dx*ay-dy*ax)/al>Math.max(3,small*.025)) return false;
    return Math.abs((dx*ax+dy*ay)/al)<(al+bl)*.5;
  };
  const matchPoint=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<Math.max(4,Math.min(a.radius,b.radius)*.8) && Math.min(a.radius,b.radius)/Math.max(a.radius,b.radius)>.4;
  for(const kind of ['vertical','horizontal','diagonal','points']) {
    const matches=(a,b)=>kind==='points'?matchPoint(a,b):matchLine(a,b,kind);
    const base=normalized[kind], candidates=[];
    for(let source=0;source<variants.length;source++) for(const item of variants[source][kind]) {
      if(item.accentAxis) continue;
      const support=variants.reduce((n,variant)=>n+(variant[kind].some(other=>!other.accentAxis && matches(item,other))?1:0),0);
      if(source===0 || support>=2 || (kind==='horizontal' && source===1)) candidates.push({item,support,source});
    }
    candidates.sort((a,b)=>b.support-a.support || a.source-b.source);
    const limit=kind==='points'?6:8, selected=[];
    for(const candidate of candidates) {
      if(selected.length>=limit) break;
      if(!selected.some(other=>matches(candidate.item,other))) selected.push(candidate.item);
    }
    if(kind==='vertical') {
      const axis=base.find(item=>item.accentAxis);
      if(axis) selected.push(axis);
    }
    normalized[kind]=selected;
  }
  return normalized;
}
// Gradient-based Hough voting and a structure-tensor corner response.
// Coordinates are measured in a bounded working image and scaled for display.
function analyzePixels(imageData, diagnostics = null) {
  const { width: w, height: h, data } = imageData;
  const gray = new Float32Array(w * h), gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = .299 * data[i * 4] + .587 * data[i * 4 + 1] + .114 * data[i * 4 + 2];
  // Canny: Gaussian smoothing, Sobel, non-maximum suppression and hysteresis.
  const smooth=new Float32Array(w*h), cgx=new Float32Array(w*h), cgy=new Float32Array(w*h), cmag=new Float32Array(w*h);
  const kernel=[1,4,6,4,1];
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    let sum=0; for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++) sum+=gray[Math.min(h-1,Math.max(0,y+dy))*w+Math.min(w-1,Math.max(0,x+dx))]*kernel[dy+2]*kernel[dx+2];
    smooth[y*w+x]=sum/256;
  }
  let maxCanny=0;
  for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
    const i=y*w+x;
    cgx[i]=-smooth[i-w-1]+smooth[i-w+1]-2*smooth[i-1]+2*smooth[i+1]-smooth[i+w-1]+smooth[i+w+1];
    cgy[i]=-smooth[i-w-1]-2*smooth[i-w]-smooth[i-w+1]+smooth[i+w-1]+2*smooth[i+w]+smooth[i+w+1];
    cmag[i]=Math.hypot(cgx[i],cgy[i]); maxCanny=Math.max(maxCanny,cmag[i]);
  }
  // Both the contour map and line/corner detection use the denoised gradients.
  gx.set(cgx); gy.set(cgy); mag.set(cmag); const maxMag=maxCanny;
  const coarse=diagnostics?.coarse ?? 12, fine=diagnostics?.fine ?? 12;
  const detailRatio=Math.max(.6,Math.min(1.5,fine/Math.max(3,coarse)));
  const localWeight=(x,y)=>{
    if(!diagnostics?.contrastGrid) return 1;
    const index=Math.min(7,Math.floor(y*8/h))*8+Math.min(7,Math.floor(x*8/w));
    return Math.max(.8,Math.min(1.25, .9+.1*diagnostics.contrastGrid[index]/Math.max(1,coarse)));
  };
  const thin=new Float32Array(w*h);
  for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
    const i=y*w+x, angle=(Math.atan2(cgy[i],cgx[i])*180/Math.PI+180)%180;
    let d=angle<22.5||angle>=157.5 ? 1 : angle<67.5 ? w+1 : angle<112.5 ? w : w-1;
    if(cmag[i]>=cmag[i-d] && cmag[i]>=cmag[i+d]) thin[i]=cmag[i];
  }
  const skeleton=new Uint8Array(w*h), stack=new Int32Array(w*h); let count=0;
  const high=Math.max(35,Math.min(110,coarse*4.5*detailRatio),maxCanny*.16), low=high*.4;
  for(let i=0;i<thin.length;i++) if(thin[i]>=high) { skeleton[i]=1; stack[count++]=i; }
  while(count) { const i=stack[--count],x=i%w,y=Math.floor(i/w); for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
    const nx=x+dx,ny=y+dy,j=ny*w+nx;
    if(nx>0&&nx<w-1&&ny>0&&ny<h-1&&!skeleton[j]&&thin[j]>=low) { skeleton[j]=1; stack[count++]=j; }
  }}
  // Zhang–Suen thinning keeps connectivity while removing remaining thickness.
  let changed=true, iterations=0;
  while(changed && iterations++<50) { changed=false; for(let pass=0;pass<2;pass++) {
    const remove=[];
    for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
      const i=y*w+x;if(!skeleton[i]) continue;
      const p=[skeleton[i-w],skeleton[i-w+1],skeleton[i+1],skeleton[i+w+1],skeleton[i+w],skeleton[i+w-1],skeleton[i-1],skeleton[i-w-1]];
      const n=p.reduce((a,b)=>a+b,0); if(n<2||n>6) continue;
      let transitions=0;for(let k=0;k<8;k++) if(!p[k]&&p[(k+1)%8]) transitions++;
      if(transitions!==1) continue;
      if(pass===0 ? (p[0]*p[2]*p[4] || p[2]*p[4]*p[6]) : (p[0]*p[2]*p[6] || p[0]*p[4]*p[6])) continue;
      remove.push(i);
    }
    if(remove.length) { changed=true;for(const i of remove) skeleton[i]=0; }
  }}
  const rhoMax = Math.ceil(Math.hypot(w, h)), rhoSize = rhoMax * 2 + 1, angles = 180;
  const votes = new Float32Array(angles * rhoSize), cos = [], sin = [];
  for (let a = 0; a < angles; a++) { cos[a] = Math.cos(a * Math.PI / 180); sin[a] = Math.sin(a * Math.PI / 180); }
  const edges = [], threshold = Math.max(35,Math.min(110,coarse*5*detailRatio),maxMag*.14);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x;
    if (mag[i] < threshold) continue;
    // Thin the gradient perpendicular to the edge to avoid voting for both sides of a ridge.
    const dx = Math.round(gx[i] / mag[i]), dy = Math.round(gy[i] / mag[i]);
    if (mag[i] < mag[(y+dy)*w+x+dx] || mag[i] < mag[(y-dy)*w+x-dx]) continue;
    edges.push([x,y]);
    let normal = Math.round(Math.atan2(gy[i], gx[i]) * 180 / Math.PI); normal = (normal % 180 + 180) % 180;
    const weight=localWeight(x,y);
    for (let d = -4; d <= 4; d += 2) { const a = (normal + d + 180) % 180; const rho = Math.round(x*cos[a] + y*sin[a]) + rhoMax; votes[a*rhoSize + rho]+=weight; }
  }
  const candidates = [];
  for (let a = 0; a < angles; a++) for (let r = 1; r < rhoSize - 1; r++) {
    const v = votes[a*rhoSize+r]; if (v < Math.max(12, Math.min(w,h)*.085)) continue;
    if (v < votes[a*rhoSize+r-1] || v < votes[a*rhoSize+r+1]) continue;
    candidates.push({a, r:r-rhoMax, v});
  }
  candidates.sort((a,b) => b.v-a.v);
  const layers = {vertical:[], horizontal:[], diagonal:[], points:[], edges:skeleton};
  const shortSide = Math.min(w, h);
  const elongated = Math.max(w, h) >= 1.5 * shortSide;
  const axisBounds = (origin, direction, size) => {
    if (Math.abs(direction) < 1e-9) return [-Infinity, Infinity];
    const a = -origin / direction, b = (size - origin) / direction;
    return [Math.min(a, b), Math.max(a, b)];
  };
  // Give oblique directions their own candidate budget: strong verticals
  // must not exhaust the Hough shortlist before diagonals are examined.
  const oblique=c=>Math.min(Math.abs(c.a),Math.abs(c.a-90),Math.abs(180-c.a))>=8;
  const selectedCandidates=[...candidates.filter(c=>!oblique(c)).slice(0,400),...candidates.filter(oblique).slice(0,400)];
  selectedCandidates.sort((a,b)=>b.v-a.v);
  for (const c of selectedCandidates) {
    const theta = c.a * Math.PI / 180, nx = Math.cos(theta), ny = Math.sin(theta), tx = -ny, ty = nx;
    // Allow one degree for quantization error, then snap axis lines exactly.
    const kind = Math.min(c.a,180-c.a) <= 1 ? 'vertical' : Math.abs(c.a-90) <= 1 ? 'horizontal' : 'diagonal';
    if (layers[kind].length >= 8) continue;
    if (kind==='diagonal' && !oblique(c) && layers.diagonal.filter(line=>!oblique(line)).length>=3) continue;
    if (layers[kind].some(l => Math.abs(l.a-c.a) < 5 && Math.abs(l.r-c.r) < 9)) continue;
    const projected = [];
    for (const [x,y] of edges) {
      const i=y*w+x;
      if (Math.abs(x*nx+y*ny-c.r) < 2 && Math.abs(gx[i]*nx+gy[i]*ny)>=mag[i]*.94) projected.push(x*tx+y*ty);
    }
    if (projected.length < 12) continue;
    projected.sort((a,b) => a-b);
    // Split widely separated support rather than connecting unrelated edges.
    let bestStart=0, bestEnd=0, start=0;
    for (let j=1;j<=projected.length;j++) if (j===projected.length || projected[j]-projected[j-1]>Math.max(8,Math.min(w,h)*.035)) {
      if (projected[j-1]-projected[start] > projected[bestEnd]-projected[bestStart]) { bestStart=start; bestEnd=j-1; } start=j;
    }
    const t1=projected[bestStart], t2=projected[bestEnd];
    let referenceLength = shortSide;
    if (elongated) {
      const [left, right] = axisBounds(c.r * nx, tx, w);
      const [top, bottom] = axisBounds(c.r * ny, ty, h);
      referenceLength = Math.min(right, bottom) - Math.max(left, top);
    }
    if (t2-t1 < referenceLength*.15) continue;
    const x1=c.r*nx+t1*tx,y1=c.r*ny+t1*ty,x2=c.r*nx+t2*tx,y2=c.r*ny+t2*ty;
    if (kind === 'horizontal') {
      const y=(y1+y2)/2;
      layers[kind].push({a:c.a,r:c.r,x1:0,y1:y,x2:w,y2:y,supported:{x1,y1,x2,y2}});
    } else if(kind === 'vertical') {
      const x=(x1+x2)/2;
      layers[kind].push({a:c.a,r:c.r,x1:x,y1,x2:x,y2});
    } else layers[kind].push({a:c.a,r:c.r,x1,y1,x2,y2});
  }
  // Near-axis Hough votes can duplicate a straight horizontal or vertical edge.
  layers.diagonal=layers.diagonal.filter(line=>{
    const dx=line.x2-line.x1,dy=line.y2-line.y1;
    if(Math.abs(dy)<=Math.abs(dx)*Math.tan(8*Math.PI/180)) {
      const y=(line.y1+line.y2)/2;
      return !layers.horizontal.some(axis=>Math.abs(axis.y1-y)<Math.max(3,Math.min(w,h)*.015));
    }
    if(Math.abs(dx)<=Math.abs(dy)*Math.tan(8*Math.PI/180)) {
      const x=(line.x1+line.x2)/2, low=Math.min(line.y1,line.y2), high=Math.max(line.y1,line.y2);
      return !layers.vertical.some(axis=>Math.abs(axis.x1-x)<Math.max(3,Math.min(w,h)*.015) && Math.min(high,Math.max(axis.y1,axis.y2))-Math.max(low,Math.min(axis.y1,axis.y2))>(high-low)*.5);
    }
    return true;
  });
  // Pair opposite vertical gradients on each row to find narrow elongated
  // regions, then look for centers that persist over many image rows.
  const support=Array.from({length:w},()=>new Uint8Array(h));
  const edgeThreshold=Math.max(24,maxCanny*.08), maxWidth=Math.max(4,Math.round(w*.09));
  for(let y=2;y<h-2;y++) {
    const row=[];
    for(let x=2;x<w-2;x++) {
      const i=y*w+x, strength=Math.abs(cgx[i]);
      if(strength<edgeThreshold || strength<Math.abs(cgy[i])*1.2 || strength<Math.abs(cgx[i-1]) || strength<Math.abs(cgx[i+1])) continue;
      row.push({x,gradient:cgx[i]});
    }
    for(let i=0;i<row.length;i++) for(let j=i+1;j<row.length && row[j].x-row[i].x<=maxWidth;j++) {
      if(row[j].x-row[i].x<3 || row[i].gradient*row[j].gradient>=0) continue;
      const center=Math.round((row[i].x+row[j].x)/2);
      support[center][y]=1;
    }
  }
  const regionCandidates=[];
  for(let x=2;x<w-2;x++) {
    let count=0,first=-1,last=-1,best=null;
    const maxGap=Math.max(3,Math.round(h*.012));
    for(let y=0;y<=h;y++) {
      const present=y<h && (support[x-2][y] || support[x-1][y] || support[x][y] || support[x+1][y] || support[x+2][y]);
      if(present) { if(first<0) first=y; last=y; count++; }
      if(first>=0 && (y===h || y-last>maxGap)) {
        const length=last-first+1;
        if(length>=h*.35 && count/length>=.7 && (!best || count>best.count)) best={x,count,first,last};
        first=-1; last=-1; count=0;
      }
    }
    if(best) regionCandidates.push(best);
  }
  regionCandidates.sort((a,b)=>b.count-a.count);
  const selected=[];
  for(const region of regionCandidates) {
    if(selected.length>=6) break;
    if(selected.some(other=>Math.abs(other.x-region.x)<Math.max(8,w*.035))) continue;
    selected.push(region);
  }
  for(const region of selected) {
    if(layers.vertical.some(line=>Math.abs((line.x1+line.x2)/2-region.x)<Math.max(8,w*.04))) continue;
    layers.vertical.push({x1:region.x,y1:region.first,x2:region.x,y2:region.last,regionAxis:true});
  }
  // Group adjacent pixels with similar hue into candidate colorful regions.
  // This is a visual heuristic: it does not recognize objects or their meaning.
  const hue = new Int8Array(w*h).fill(-1), saturation = new Float32Array(w*h);
  for (let i=0; i<w*h; i++) {
    const r=data[i*4]/255, g=data[i*4+1]/255, b=data[i*4+2]/255;
    const max=Math.max(r,g,b), min=Math.min(r,g,b), delta=max-min;
    saturation[i]=max ? delta/max : 0;
    if (delta < .16 || saturation[i] < .35 || max < .18) continue;
    let angle = max===r ? (g-b)/delta : max===g ? 2+(b-r)/delta : 4+(r-g)/delta;
    hue[i]=Math.floor(((angle+6)%6)*4);
  }
  const visited=new Uint8Array(w*h), queue=new Int32Array(w*h), regions=[];
  for (let i=0;i<w*h;i++) {
    if (hue[i]<0 || visited[i]) continue;
    let head=0, tail=0, minX=w, maxX=0, minY=h, maxY=0, sumX=0, sumY=0, sat=0;
    const base=hue[i]; queue[tail++]=i; visited[i]=1;
    while (head<tail) {
      const index=queue[head++], x=index%w, y=Math.floor(index/w);
      minX=Math.min(minX,x); maxX=Math.max(maxX,x); minY=Math.min(minY,y); maxY=Math.max(maxY,y);
      sumX+=x; sumY+=y; sat+=saturation[index];
      for (const next of [x>0?index-1:-1,x<w-1?index+1:-1,y>0?index-w:-1,y<h-1?index+w:-1]) {
        if(next<0 || visited[next] || hue[next]<0) continue;
        const diff=Math.abs(hue[next]-base);
        if(Math.min(diff,24-diff)>2) continue;
        visited[next]=1; queue[tail++]=next;
      }
    }
    const area=tail/(w*h), boxArea=(maxX-minX+1)*(maxY-minY+1);
    if(area<.001 || area>.65 || tail/boxArea<.2) continue;
    const x=sumX/tail, y=sumY/tail;
    const radius=Math.max(x-minX,maxX-x,y-minY,maxY-y)+2;
    // Regions clipped by the image edge are less reliable as separate accents.
    const clipped=minX<=1 || minY<=1 || maxX>=w-2 || maxY>=h-2;
    regions.push({x,y,radius,score:area*(sat/tail)*localWeight(x,y)*(clipped?.15:1)});
  }
  regions.sort((a,b)=>b.score-a.score);
  for (const region of regions) {
    if(layers.points.length>=6 || region.score < regions[0].score*.04) break;
    if(layers.points.some(p=>Math.hypot(p.x-region.x,p.y-region.y)<Math.min(p.radius,region.radius)*.8)) continue;
    layers.points.push(region);
  }
  const corners=[];
  for (let y=4;y<h-4;y+=2) for (let x=4;x<w-4;x+=2) {
    let xx=0, yy=0, xy=0;
    for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++) { const i=(y+dy)*w+x+dx; xx+=gx[i]*gx[i]; yy+=gy[i]*gy[i]; xy+=gx[i]*gy[i]; }
    const score=(xx+yy-Math.hypot(xx-yy,2*xy))/2;
    if(score>10000) corners.push({x,y,score:score*localWeight(x,y)});
  }
  corners.sort((a,b)=>b.score-a.score);
  const strongest=corners[0]?.score || 1;
  const hasRegions = layers.points.length > 0;
  for(const p of corners) {
    if(hasRegions || layers.points.length>=3 || p.score < strongest*.65) break;
    if(layers.points.every(q=>Math.hypot(q.x-p.x,q.y-p.y)>Math.max(q.radius || 0,Math.min(w,h)*.15))) {
      p.radius=Math.max(3,Math.min(w,h)*(.012+.018*Math.sqrt(p.score/strongest)));
      layers.points.push(p);
    }
  }
  // The largest detected accent defines an image-height compositional axis.
  if (layers.points.length) {
    const largest = layers.points.reduce((a, b) => a.radius >= b.radius ? a : b);
    layers.vertical.push({x1:largest.x, y1:0, x2:largest.x, y2:h, accentAxis:true});
  }
  return layers;
}
