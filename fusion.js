// Rank existing candidates with local model evidence; never create geometry.
function fuseAnalysis(base, width, height, maps) {
  const available = maps.filter(Boolean);
  if (!available.length) return base;
  const sample = (map, x, y) => {
    const px = Math.max(0, Math.min(map.width - 1, Math.floor(x / width * map.width)));
    const py = Math.max(0, Math.min(map.height - 1, Math.floor(y / height * map.height)));
    return map.data[(py * map.width + px) * 4 + 3] / 255;
  };
  const support = point => {
    let total = 0;
    for (const map of available) {
      let sum = 0, count = 0;
      const radius = Math.min(width, height) * .035;
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        sum += sample(map, point.x + dx * radius, point.y + dy * radius);
        count++;
      }
      total += sum / count;
    }
    return total / available.length;
  };
  const points = base.points.map((point, index) => ({point, index, support: support(point)}))
    .sort((a, b) => b.support - a.support || a.index - b.index)
    .map(item => item.point);
  const vertical = base.vertical.filter(line => !line.accentAxis).map((line, index) => {
    let score = 0;
    for (let i = 0; i < 5; i++) {
      const t = (i + .5) / 5;
      score += support({x: line.x1 + t * (line.x2 - line.x1), y: line.y1 + t * (line.y2 - line.y1)});
    }
    return {line, index, score: score / 5};
  }).sort((a, b) => b.score - a.score || a.index - b.index).map(item => item.line);
  if (points.length && base.vertical.some(line => line.accentAxis)) {
    vertical.push({x1: points[0].x, y1: 0, x2: points[0].x, y2: height, accentAxis: true});
  }
  return {...base, points, vertical};
}

// Experimental shader hierarchy: agreement is a bounded heuristic, not a
// probability, and candidates from disagreeing sources are kept separate.
function sampleStructureContrast(x,y,width,height,diagnostics) {
  const grid=diagnostics?.contrastGrid;
  if(grid?.length!==64)return .5;
  const max=Math.max(...grid);if(!(max>0))return .5;
  const gx=Math.min(7,Math.max(0,Math.floor(x/width*8))),gy=Math.min(7,Math.max(0,Math.floor(y/height*8)));
  return Math.max(0,Math.min(1,grid[gy*8+gx]/max));
}
function rankStructureFoci(result,width,height,enabled,gazePeaks,diagnostics) {
  const small=Math.min(width,height),candidates=[];
  for(const peak of gazePeaks || []) if(Number.isFinite(peak[0]) && Number.isFinite(peak[1]))
    candidates.push({x:peak[0]*width,y:peak[1]*height,kind:'gaze'});
  if(enabled.points) for(const p of result.points || []) if(Number.isFinite(p.x) && Number.isFinite(p.y))
    candidates.push({x:p.x,y:p.y,kind:'point'});
  const faces=enabled.faces ? (result.faces || []) : [];
  // A strong face detection may suggest a candidate, but it does not become
  // a focal point unless a separate geometric or gaze signal is nearby.
  for(const b of faces){
    if(!Number.isFinite(b.score) || b.score<.70) continue;
    const face={x:(b.x+b.width*.5)*width,y:(b.y+b.height*.5)*height,kind:'face'};
    if(candidates.some(c=>Math.hypot(c.x-face.x,c.y-face.y)<small*.16)) candidates.push(face);
  }
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,small);
  const nearby=(c,kind)=>candidates.some(other=>other!==c && other.kind===kind && distance(c,other)<.10);
  for(const c of candidates){
    const agreement=c.kind==='face' ? nearby(c,'point') || nearby(c,'gaze') : nearby(c,c.kind==='gaze'?'point':'gaze');
    const face=faces.some(b=>Number.isFinite(b.score) && b.score>=.70 && c.x/width>=b.x && c.x/width<=b.x+b.width && c.y/height>=b.y && c.y/height<=b.y+b.height);
    const contrast=sampleStructureContrast(c.x,c.y,width,height,diagnostics);
    c.weight=Math.min(.95,.48+(agreement?.18:0)+(face?.08:0)+.12*contrast);
    c.agreement=agreement;c.contrast=contrast;c.face=face;
  }
  candidates.sort((a,b)=>b.weight-a.weight || a.y-b.y || a.x-b.x);
  const selected=[];
  for(const c of candidates){
    if(selected.some(p=>distance(p,c)<.10))continue;
    selected.push({...c,radius:small*(.10+.055*(1-c.contrast)+.025*c.weight)});
    if(selected.length===6)break;
  }
  return selected;
}

// Abstract links between nearby centres, never contours or object boxes.
function buildMassRelations(centres,width,height,diagnostics) {
  const small=Math.min(width,height),grid=diagnostics?.contrastGrid;
  const max=grid?.length===64 ? Math.max(...grid) : 0;
  const contrast=(x,y)=>max>0 ? Math.max(0,Math.min(1,grid[Math.min(7,Math.max(0,Math.floor(y/height*8)))*8+Math.min(7,Math.max(0,Math.floor(x/width*8)))]/max)) : null;
  const pairs=[];
  for(let i=0;i<centres.length;i++)for(let j=i+1;j<centres.length;j++){
    const a=centres[i],b=centres[j],dist=Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,small);
    if(dist<.10 || dist>.65)continue;
    const mid=contrast((a.x+b.x)*.5,(a.y+b.y)*.5),ca=contrast(a.x,a.y),cb=contrast(b.x,b.y);
    // Only an unusually strong midpoint is weak evidence for separation.
    const barrier=mid===null ? 0 : Math.max(0,Math.min(1,(mid-(ca+cb)*.5-.12)*2));
    const margin=Math.max(0,Math.min(a.x/width,1-a.x/width,a.y/height,1-a.y/height,b.x/width,1-b.x/width,b.y/height,1-b.y/height));
    const weight=(1-dist/.65)*(.55+.45*Math.min(1,margin/.12));
    if(weight>.015)pairs.push({a,b,weight,barrier});
  }
  pairs.sort((a,b)=>b.weight-a.weight);
  return pairs.slice(0,6);
}
