// Profile 1: measurements are independent of the palette, viewport and shader.
// This function also runs inside the file:// blob worker.
function measureArtwork(tones){
  const {raw,coarse}=tones;
  let count=0,light=0,squares=0,edges=0,edgeSquares=0,color=0,accents=0;
  let quiet=0,texture=0,fine=0,aligned=0,detail=0;
  for(let i=0;i<raw.labels.length;i++){
    if(!raw.labels[i])continue;
    count++;
    const v=coarse.light[i]/255,e=raw.hardness[i]/255,s=raw.surfaceDensity[i]/255;
    light+=v;squares+=v*v;edges+=e;edgeSquares+=e*e;
    color+=raw.tension[i]/255;accents+=raw.colorAccent[i]/255;
    quiet+=raw.negative[i]/255;texture+=s;fine+=s*raw.surfaceScale[i]/255;
    aligned+=raw.surfaceDirection[i]/255;
    detail+=Math.abs(raw.light[i]-coarse.light[i])/255;
  }
  const n=Math.max(1,count),brightness=light/n;
  return {count,brightness,contrast:Math.sqrt(Math.max(0,squares/n-brightness*brightness)),
    edgeDensity:edges/n,hardness:edges?edgeSquares/edges:0,
    tension:color/n,accents:accents/n,quiet:quiet/n,texture:texture/n,
    fineness:texture?fine/texture:0,alignment:texture?aligned/texture:0,detail:detail/n};
}

// Optional detectors may arrive later. Only the spatial part needs recomputing.
function measureComposition({centers,data}){
  let weight=0,dominant=0,opposition=0,force=0;
  for(const c of centers){weight+=c.weight;dominant=Math.max(dominant,c.weight);}
  for(let p=0;p<data.length;p+=4){
    opposition+=data[p+2];force+=data[p+3];
  }
  return {hierarchy:weight?dominant/weight:0,opposition:force?opposition/force:0,
    fieldStrength:force/(255*data.length/4),centerCount:centers.length};
}

// Fixed artistic transfer curves, not percentiles recomputed from the loaded collection.
// All outputs are integer slider percentages. Base measurements remain unmodified.
const dnaBaseline=Object.freeze({compositionDepth:50,surfaceDepth:50,quietDepth:50,
  chromaDepth:50,boundaryDepth:50,tonalDepth:60,shadowLevel:50,colorSeparation:40,colorDensity:50});

function artworkDNA(measures,field){
  const m={...measures,...measureComposition(field)};
  const unit=x=>Math.min(1,Math.max(0,x));
  const range=(x,a,b)=>unit((x-a)/(b-a));
  const value=(lo,hi,x)=>Math.round(lo+(hi-lo)*unit(x));
  const tone=range(m.contrast,.06,.29),edge=range(m.hardness,.06,.36);
  const boundary=.75*edge+.25*range(m.edgeDensity,.02,.17);
  const chroma=.76*range(m.tension,0,.14)+.24*Math.sqrt(unit(m.accents/.025));
  const texture=range(m.texture,.05,.85);
  const surface=.68*texture+.17*range(m.alignment,.1,.55)+.15*range(m.fineness,.15,.60);
  const quiet=range(m.quiet,.02,.8);
  const fieldPower=range(m.fieldStrength,.15,.8);
  const composition=fieldPower*(.44+.38*range(m.opposition,.08,.45)+.18*unit(m.hierarchy/.5));
  const settings=m.count?{
    compositionDepth:value(22,85,composition),
    surfaceDepth:value(25,85,surface),
    quietDepth:value(20,85,quiet),
    chromaDepth:value(23,86,chroma),
    boundaryDepth:value(24,84,boundary),
    tonalDepth:value(36,78,.85*tone+.15*range(m.detail,.015,.12)),
    shadowLevel:value(30,70,range(m.brightness,.10,.75)),
    colorSeparation:value(23,72,.65*chroma+.35*boundary),
    colorDensity:value(22,76,1-.52*boundary-.32*quiet-.16*texture)
  }:{...dnaBaseline};
  return {version:1,metrics:m,settings,channels:[...new Set(field.centers.map(c=>c.kind))]};
}
