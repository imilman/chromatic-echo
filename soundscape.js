// Bounded, descriptive heuristics; these do not measure an artwork's emotion.
function deriveSoundProfile(result,w,h,diagnostics) {
  const clamp=x=>Math.max(0,Math.min(1,x));
  const number=(x,fallback)=>Number.isFinite(x)?x:fallback;
  const d=diagnostics || {}, tones=d.tones || [], directions=d.directions || [];
  const light=clamp(number(tones[2],.33)),dark=clamp(number(tones[0],.33));
  const saturation=clamp(number(d.saturation,.35));
  const detail=clamp(number(d.fine,4)/12), sharp=clamp(number(d.sharp,.05)/.20);
  // Calibrated to observed 400 px artwork diagnostics, not Color Space pixels.
  const coarse=clamp(number(d.coarse,4)/8);
  const texture=clamp(number(d.fine,4)/9);
  const edgeCoverage=clamp(number(d.soft,.15)/.42);
  const tonalContrast=clamp(number(d.tonalRange,.5));
  const directionTotal=directions.reduce((sum,v)=>sum+Math.max(0,number(v,0)),0);
  const diagonal=directionTotal ? clamp((number(directions[1],0)+number(directions[3],0))/directionTotal) : .5;
  const grid=Array.isArray(d.contrastGrid) && d.contrastGrid.length===64 ? d.contrastGrid : [];
  const average=grid.length ? grid.reduce((sum,v)=>sum+Math.max(0,number(v,0)),0)/grid.length : 0;
  const peak=grid.length ? Math.max(...grid.map(v=>Math.max(0,number(v,0)))) : 0;
  const focus=peak>0 ? clamp(1-average/peak) : .5;
  const points=(result?.points || []).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
  let spread=.5;
  if(w>0 && h>0 && points.length>1){
    let sum=0,count=0;
    for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
      sum+=Math.hypot((points[i].x-points[j].x)/w,(points[i].y-points[j].y)/h);count++;
    }
    spread=clamp(sum/count*1.5);
  }
  // Tonal contrast and fine texture are distinct: dramatic chiaroscuro is
  // not treated as the same feature as distributed marks and brushwork.
  const tension=clamp(.42*tonalContrast+.22*sharp+.16*coarse+.12*diagonal+.08*focus);
  const energy=clamp(.35*texture+.30*edgeCoverage+.18*coarse+.10*sharp+.07*saturation);
  const openness=clamp(.55*spread+.45*(1-focus));
  const warmth=clamp(number(d.temperatures?.[0],.33));
  return {tension,energy,openness,tonalContrast,texture,darkShare:dark,lightShare:light,tone:clamp(.55*light+.25*saturation+.20*(1-dark)),focus,
    duration:clamp(.30*dark+.45*(1-energy)+.25*focus),
    brightness:clamp(.25*light+.25*saturation+.50*texture),
    softness:clamp(.35*(1-energy)+.30*(1-sharp)+.20*dark+.15*(1-detail)),warmth};
}

// Instrument-like families are synthetic roles, not cultural classifications.
function chooseSoundFamily(source,profile,instrumentSet='classic'){
  if(instrumentSet==='chamber'){
    if(source.type===3)return 'flemish';
    if(source.type===0 || source.type===1)return 'tenorRecorder';
    if(source.type===2 || source.shape==='box')return 'psalteryBow';
  }
  if(instrumentSet==='bells'){
    if(source.type===3)return 'chime';
    if(source.type===0 || source.type===1 || source.shape==='box')return 'strumstick';
    if(source.type===2)return 'ocarina';
  }
  if(instrumentSet==='psaltery'){
    if(source.type===3)return 'psalteryPluck';
    if(source.type===0 || source.type===1 || source.shape==='box')return 'organ';
    if(source.type===2)return 'ocarina';
  }
  if(instrumentSet==='strings'){
    if(source.type===3)return 'psalteryBow';
    if(source.type===0 || source.type===1 || source.shape==='box')return 'folkHarp';
    if(source.type===2)return 'strumstick';
  }
  if(source.shape==='box')return source.type===5 ? (profile.brightness>.48 ? 'bell' : 'wood') : (profile.tension>.55 ? 'reed' : 'drone');
  if(source.type===0 || source.type===1)return 'softwind';
  if(source.type===3)return 'keys';
  if(source.type===2)return 'pluckedKeys';
  return 'reed';
}

// Pick one of five timbral variants for each role from the original-image
// diagnostics. This is a deterministic artistic mapping, not recognition of
// instruments or cultural origins.
function selectSoundVariants(diagnostics){
  const d=diagnostics || {}, clamp=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
  const texture=clamp((d.fine ?? 4)/9),edge=clamp((d.soft ?? .15)/.42);
  const saturation=clamp(d.saturation ?? .35), dark=clamp(d.tones?.[0] ?? .33);
  const light=clamp(d.tones?.[2] ?? .33),warm=clamp(d.temperatures?.[0] ?? .33);
  const range=clamp(d.tonalRange ?? .5);
  const index=x=>Math.min(4,Math.floor(clamp(x)*5));
  return {wind:index(.5*dark+.3*range+.2*warm),reed:index(.5*edge+.3*warm+.2*range),
    pluck:index(.6*texture+.25*saturation+.15*light),bell:index(.5*light+.3*texture+.2*range),
    drone:index(.55*dark+.3*(1-edge)+.15*warm),wood:index(.45*texture+.3*range+.25*saturation),
    keys:index(.45*texture+.35*warm+.20*range),softwind:index(.45*dark+.30*warm+.25*range),pluckedKeys:index(.40*texture+.35*range+.25*warm),psalteryBow:index(.4*dark+.35*range+.25*warm),psalteryPluck:index(.4*texture+.3*light+.3*range),ocarina:index(.4*dark+.3*warm+.3*range),organ:index(.4*dark+.35*range+.25*warm),folkHarp:index(.4*texture+.35*light+.25*warm),strumstick:index(.45*texture+.3*range+.25*warm),tenorRecorder:index(.45*dark+.3*range+.25*warm),chime:index(.4*light+.35*texture+.25*range),flemish:index(.4*texture+.35*warm+.25*range)};
}
// Each variant alters the envelope, spectrum, and filter without changing pitch.
const soundVariantShapes=[
  {attack:1.22,release:1.20,cutoff:.70,partials:[.60,.72,.58],vibrato:3.7},
  {attack:.85,release:.90,cutoff:.90,partials:[.95,.65,.75],vibrato:4.1},
  {attack:1.00,release:1.00,cutoff:1.00,partials:[1,1,1],vibrato:4.6},
  {attack:.72,release:.80,cutoff:1.22,partials:[1.15,1.10,1.18],vibrato:5.0},
  {attack:1.10,release:1.12,cutoff:1.12,partials:[.80,1.28,1.35],vibrato:5.4}
];

// Each ensemble supplies three arpeggio voicings on its own rhythm.
const soundScores={
  classic:{
    scale:[0,2,4,7,9], beats:[1,.75,.75,1.5,.75,.75,1,2.5], pad:.022,
    voicings:[[0,1,2],[0,2,3],[0,2,3,4]]
  },
  psaltery:{
    scale:[0,3,5,7,10], beats:[1.5,1,2,1,1,1,1,2.75], pad:.046,
    voicings:[[0,1,3],[0,2,3],[0,2,4]]
  },
  strings:{
    scale:[0,2,5,7,9], beats:[1,.5,1,.5,1,.5,.5,1.5,1,2.5], pad:.028,
    voicings:[[0,1,2],[0,1,3],[0,1,2,3,4]]
  },
  chamber:{
    scale:[0,2,5,7,10], beats:[1,1,1,1.5,1,1,1,.75,2.5], pad:.030,
    voicings:[[0,2,3],[0,1,2,3],[0,1,2,3,4]]
  },
  bells:{
    scale:[0,4,5,7,11], beats:[1.5,.75,1.5,1,1,.75,1,1,2.75], pad:.035,
    voicings:[[0,1,2],[0,1,3],[0,1,3,4]]
  }
};

function shapeSoundPhrase(score,profile){
  // Concentrated contrast favours a close contour; open compositions and
  // higher tonal contrast leave room for wider intervals.
  const breadth=.55*profile.openness+.25*profile.tonalContrast+.20*(1-profile.focus);
  const voicing=score.voicings[breadth<.36 ? 0 : breadth>.56 ? 2 : 1];
  // Turn once at the top, and leave the return to the tonic to the next
  // phrase. Neither end is played twice, even between instruments.
  const degrees=[...voicing,...voicing.slice(1,-1).reverse()];
  // Redistribute time within the ensemble's rhythm rather than changing
  // the user's tempo. Detailed images move quicker between longer anchors.
  const motion=.24*(profile.energy-.5);
  const beats=degrees.map((_,index)=>{
    const slot=Math.round(index*(score.beats.length-1)/(degrees.length-1));
    return score.beats[slot]*(1+(index%3===0 ? 1 : -1)*motion);
  });
  const cycleLength=score.beats.reduce((sum,length)=>sum+length,0);
  const shapedLength=beats.reduce((sum,length)=>sum+length,0);
  return {degrees,beats:beats.map(length=>length*cycleLength/shapedLength),cycleLength};
}
// Sustained ensemble voices blend under a lead; if one is already
// leading, use the next instrument instead of doubling its timbre.
const accompanimentFamilies={
  classic:['softwind','keys','pluckedKeys'],
  psaltery:['organ','psalteryPluck','ocarina'],
  strings:['psalteryBow','folkHarp','strumstick'],
  chamber:['tenorRecorder','flemish','psalteryBow'],
  bells:['ocarina','strumstick','chime']
};
function pickSoundDegree(pool,scale,previous,playing=[]){
  const consonant=pool.filter(degree=>playing.every(other=>{
    const distance=Math.abs(scale[degree]-scale[other]);
    return distance>1 && distance!==6 && distance<11;
  }));
  const choices=consonant.length ? consonant : pool;
  const fresh=choices.filter(degree=>degree!==previous);
  const available=fresh.length ? fresh : choices;
  return available[Math.floor(Math.random()*available.length)];
}
const hallMix=1.3;
const majorPentatonic=[0,2,4,7,9], minorPentatonic=[0,3,5,7,10];

// Sound sources are abstract interpretations of detected geometry, not samples.
function createSoundscape(canvas, onEnsembleComplete, onPhrase=()=>{}) {
  let nextMusic=null,restStart=Infinity,inRest=false;
  function reportPhrase(){
    onPhrase(phrase?{number:phraseNumber,dna:Boolean(phrase.music),rest:inRest}:null);
  }
  const ctx2d=canvas.getContext('2d');
  let audio=null, master=null, pauseGain=null, wet=null, delay=null, hallSend=null, hallWet=null, analyser=null, audioSamples=null, timer=null, frame=0, sources=[], reflectors=[], pulses=[], playing=false, aspectX=1, aspectY=1;
  const activeVoices=new Set(), visualStates=new Map(), lastSpatialNote=new Map(), maxVoices=24;
  let completedPhrases=0, transportVersion=0;
  let instrumentBuffers=null, phrase=null, phraseNumber=0, nextNoteAt=0, padPhase=0, bridgeAt=Infinity, lastLeadDegree;
  const delayFeedback=.13;
  let volume=.90, echo=.25, tempo=70, generation=0, character='auto', mode='auto', instrumentSet='classic', reflective=false, root=110, padVoices=[], padGain=null, ensemble=null, interpretation=null, soundPalette=null, soundPaletteImage;
  const waveSpeed=.22/2.6;
  let watercolorColorIndex=0, watercolorFigureCounts=new Map(), watercolorLineIndex=0, pendingWatercolorNotes=[], paletteWait=null;
  const clamp=x=>Math.max(0,Math.min(1,x));
  const types=['vertical','horizontal','diagonal','points','faces','objects'];
  const colors=['#9ec5ff','#9ce2d1','#c5a8f4','#f6d599','#f3b5b4','#b9cfa7','#f5dfff'];
  function update(result,w,h,enabled,diagnostics,gazePeaks=[],imageId=null,music=null) {
    nextMusic=music;reportPhrase();
    if(soundPaletteImage!==imageId){soundPaletteImage=imageId;soundPalette=null;brushGestures.clear();lastBrushPath.clear();}
    if(!soundPalette && diagnostics) soundPalette=selectSoundVariants(diagnostics);
    // Weighted hue chooses a shared tonal centre; neutral palettes default to A.
    let hueX=0,hueY=0;
    for(const color of diagnostics?.colors || []){
      const r=color.r/255,g=color.g/255,b=color.b/255,max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;
      if(d<.06 || max<.08)continue;
      let hue=max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d;
      hue=((hue/6)%1+1)%1;
      const weight=(color.share || 0)*d;hueX+=Math.cos(hue*2*Math.PI)*weight;hueY+=Math.sin(hue*2*Math.PI)*weight;
    }
    const chroma=Math.hypot(hueX,hueY);
    const hue=chroma>.015 ? (Math.atan2(hueY,hueX)/(2*Math.PI)+1)%1 : 0;
    root=110*Math.pow(2,Math.round(hue*11)/12);
    for(const voice of padVoices)voice.oscillator.frequency.setTargetAtTime(root*voice.ratio,audio.currentTime,.8);
    interpretation=deriveSoundProfile(result,w,h,diagnostics);
    ensemble=interpretation;
    if(delay && audio && character==='auto')delay.delayTime.setTargetAtTime(.24+.20*interpretation.openness,audio.currentTime,.2);
    reflective=Boolean(diagnostics && ((diagnostics.tones?.[0] || 0) > (diagnostics.tones?.[2] || 0) || diagnostics.saturation < .22));
    if(w && h){aspectX=w/Math.min(w,h);aspectY=h/Math.min(w,h);}
    const next=[];
    if(result && w && h) types.forEach((type,t)=>{
      if(!enabled[type]) return;
      for(const item of result[type] || []) {
        // Analysis displays region and accent axes as verticals. Keep their
        // synthetic provenance, but allow them to participate in sound.
        if((item.accentAxis || item.regionAxis) && type!=='vertical') continue;
        let source;
        if(t<3){
          const x1=clamp(item.x1/w),y1=clamp(item.y1/h),x2=clamp(item.x2/w),y2=clamp(item.y2/h);
          source={x:(x1+x2)/2,y:(y1+y2)/2,x1,y1,x2,y2,shape:'line',size:Math.hypot(x2-x1,y2-y1),axisKind:item.accentAxis?'accent':item.regionAxis?'region':'detected'};
        } else if(type==='points'){
          source={x:clamp(item.x/w),y:clamp(item.y/h),radius:Math.max(.005,(item.radius||3)/Math.min(w,h)),shape:'circle',size:(item.radius||3)/Math.min(w,h)*2};
        } else {
          const x1=clamp(item.x),y1=clamp(item.y),x2=clamp(item.x+item.width),y2=clamp(item.y+item.height);
          source={x:(x1+x2)/2,y:(y1+y2)/2,x1,y1,x2,y2,shape:'box',size:Math.sqrt(Math.max(0,(x2-x1)*(y2-y1)))};
        }
        if(Number.isFinite(source.x) && Number.isFinite(source.y) && Number.isFinite(source.size)) next.push({...source,type:t});
      }
    });
    reflectors=enabled.gaze ? gazePeaks.filter(peak=>Number.isFinite(peak[0]) && Number.isFinite(peak[1])).map(peak=>({x:clamp(peak[0]),y:clamp(peak[1]),radius:.018,shape:'circle',size:.036,type:6,key:peak.map(value=>value.toFixed(5)).join(':')})) : [];
    // Focal centres lead; remaining elements follow by geometric extent.
    // Stable spatial tie-breakers avoid relying on detector output order.
    next.sort((a,b)=>(b.type===3)-(a.type===3) || (b.type===0)-(a.type===0) || b.size-a.size || a.y-b.y || a.x-b.x || a.type-b.type);
    const groups=new Map();
    for(const source of next){
      const coords=source.shape==='circle' ? [source.x,source.y,source.radius] : [source.x1,source.y1,source.x2,source.y2];
      const key=source.type+':'+(source.axisKind || '')+':'+coords.map(value=>value.toFixed(5)).join(':');
      const group=groups.get(source.type) ?? [];
      group.push({...source,key});
      groups.set(source.type,group);
    }
    // Give lines and other shapes a turn early even on centre-heavy images.
    sources=[...groups.values()].flatMap(group=>group.map((source,rank)=>({source,rank})))
      .sort((a,b)=>a.rank-b.rank).map(entry=>entry.source);
    if(!playing) draw();
    return interpretation;
  }
  function draw(now=performance.now()) {
    if(canvas.hidden){if(playing)frame=requestAnimationFrame(draw);return;}
    const rect=canvas.getBoundingClientRect(), dpr=Math.min(devicePixelRatio||1,2),w=Math.max(1,Math.round(rect.width*dpr)),h=Math.max(1,Math.round(rect.height*dpr));
    if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h;}
    ctx2d.clearRect(0,0,w,h);ctx2d.fillStyle='#101c29';ctx2d.fillRect(0,0,w,h);
    const glow=ctx2d.createRadialGradient(w*.5,h*.46,0,w*.5,h*.46,Math.max(w,h)*.75);glow.addColorStop(0,'#203c50');glow.addColorStop(1,'#101621');ctx2d.fillStyle=glow;ctx2d.fillRect(0,0,w,h);
    drawContours(ctx2d,w,h,dpr);
    if(playing) frame=requestAnimationFrame(draw);
  }
  function drawContours(ctx2d,w,h,dpr,filled=false,shapeGroup=null,palette=null){
    ctx2d.save();
    if(filled)ctx2d.globalCompositeOperation='multiply';
    // A stroked shape expanded by the wave radius is its outward wavefront:
    // capsules for segments, circles for centres, rounded rectangles for boxes.
    function contour(source,offset){
      ctx2d.beginPath();
      if(source.shape==='line'){
        const ax=source.x1*w,ay=source.y1*h,bx=source.x2*w,by=source.y2*h;
        if(offset<.5 && !filled){ctx2d.moveTo(ax,ay);ctx2d.lineTo(bx,by);}
        else if(offset<.5){
          const dx=bx-ax,dy=by-ay,length=Math.hypot(dx,dy);
          if(length<.01)return;
          const nx=-dy/length,ny=dx/length;
          const startWidth=Math.max(2,Math.min(w,h)*.012)*.5;
          const endWidth=startWidth*.04;
          ctx2d.moveTo(ax+nx*startWidth,ay+ny*startWidth);
          ctx2d.lineTo(bx+nx*endWidth,by+ny*endWidth);
          ctx2d.lineTo(bx-nx*endWidth,by-ny*endWidth);
          ctx2d.lineTo(ax-nx*startWidth,ay-ny*startWidth);
          ctx2d.closePath();
          ctx2d.fill();
          return;
        }
        else {const angle=Math.atan2(by-ay,bx-ax);ctx2d.arc(ax,ay,offset,angle+Math.PI/2,angle+Math.PI*1.5);ctx2d.arc(bx,by,offset,angle-Math.PI/2,angle+Math.PI/2);ctx2d.closePath();}
      } else if(source.shape==='circle') ctx2d.arc(source.x*w,source.y*h,source.radius*Math.min(w,h)+offset,0,Math.PI*2);
      else {
        const x=source.x1*w,y=source.y1*h,bw=(source.x2-source.x1)*w,bh=(source.y2-source.y1)*h;
        if(offset<.5)ctx2d.rect(x,y,bw,bh);
        else {ctx2d.moveTo(x,y-offset);ctx2d.lineTo(x+bw,y-offset);ctx2d.arc(x+bw,y,offset,-Math.PI/2,0);ctx2d.lineTo(x+bw+offset,y+bh);ctx2d.arc(x+bw,y+bh,offset,0,Math.PI/2);ctx2d.lineTo(x,y+bh+offset);ctx2d.arc(x,y+bh,offset,Math.PI/2,Math.PI);ctx2d.lineTo(x-offset,y);ctx2d.arc(x,y,offset,Math.PI,Math.PI*1.5);ctx2d.closePath();}
      }
      if(filled && (source.shape==='box' || source.shape==='circle')){
        const circle=source.shape==='circle';
        const centerX=circle ? source.x*w : (source.x1+source.x2)*w*.5;
        const centerY=circle ? source.y*h : (source.y1+source.y2)*h*.5;
        const radiusX=circle ? source.radius*Math.min(w,h)+offset : (source.x2-source.x1)*w*.5+offset;
        const radiusY=circle ? radiusX : (source.y2-source.y1)*h*.5+offset;
        if(radiusX>0 && radiusY>0){
          ctx2d.save();
          ctx2d.translate(centerX,centerY);
          ctx2d.scale(radiusX,radiusY);
          const gradient=ctx2d.createRadialGradient(0,0,0,0,0,1);
          const color=ctx2d.fillStyle;
          const red=parseInt(color.slice(1,3),16);
          const green=parseInt(color.slice(3,5),16);
          const blue=parseInt(color.slice(5,7),16);
          gradient.addColorStop(0,color);
          gradient.addColorStop(1,'rgba('+red+','+green+','+blue+',0)');
          ctx2d.fillStyle=gradient;
          ctx2d.fill();
          ctx2d.restore();
        }
      } else if(filled)ctx2d.fill();else ctx2d.stroke();
    }
    ctx2d.lineWidth=Math.max(1,1.1*dpr);
    const time=audio?.currentTime ?? 0;
    pendingWatercolorNotes.sort((a,b)=>a.start-b.start);
    while(pendingWatercolorNotes.length && pendingWatercolorNotes[0].start<=time){
      const event=pendingWatercolorNotes.shift();
      event.colorIndex=watercolorColorIndex++;
      if(event.line)event.reverse=Boolean(watercolorLineIndex++%2);
      if(event.visible){
        const count=(watercolorFigureCounts.get(event.shape) ?? 0)+1;
        watercolorFigureCounts.set(event.shape,count);
        event.erase=count%4===0;
      }
    }
    pulses=pulses.filter(p=>time-p.startedAt<Math.max(p.waveDuration+1,p.duration,p.sound.carry || 0));
    const figures=filled ? pulses.filter(p=>!usesBrush(p)) : pulses;
    if(filled && ['boxes','eraser','lines'].includes(shapeGroup)){
      for(const gesture of brushGestures.values()){
        const {source,startedAt,finish,colorEvent}=gesture;
        if(time<startedAt || time>=finish)continue;
        const group=colorEvent.erase ? 'eraser' : 'boxes';
        if(shapeGroup===group || shapeGroup==='lines')figures.push({...source,startedAt,colorEvent,gesture});
      }
    }
    for(const pulse of figures){
      if(filled && (shapeGroup==='eraser' || shapeGroup==='eraserLines') && !pulse.colorEvent.erase)continue;
      if(shapeGroup==='eraserLines' && pulse.shape!=='line')continue;
      if(shapeGroup==='eraser' && pulse.shape==='line')continue;
      if(filled && shapeGroup!=='eraser' && shapeGroup!=='eraserLines' && shapeGroup!=='lines' && pulse.colorEvent.erase)continue;
      if((shapeGroup==='lines' || shapeGroup==='linePaint') && pulse.shape!=='line' && !pulse.gesture)continue;
      if(shapeGroup==='faces' && pulse.type!==4)continue;
      if(shapeGroup==='boxes' && (pulse.shape!=='box' || pulse.type===4))continue;
      if(shapeGroup==='other' && pulse.shape!=='circle')continue;
      const elapsed=time-pulse.startedAt;
      if(elapsed<0)continue;
      // A sounding event keeps its original Watercolor pigment through palette changes.
      const newPigment=filled && palette && shapeGroup!=='lines' && pulse.colorEvent.watercolorColor===undefined;
      let pigment=colors[pulse.type];
      if(filled && palette){
        if(newPigment){
          let chosen=palette[(pulse.colorEvent.colorIndex ?? 0) % palette.length];
          if(pulse.colorEvent.erase){
            chosen=palette.reduce((brightest,color)=>{
              const components=value=>value.match(/\d+/g).map(Number);
              const brightness=value=>{const c=components(value);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
              return brightness(color)>brightness(brightest) ? color : brightest;
            });
          }
          pulse.colorEvent.watercolorColor=chosen;
        }
        pigment=pulse.colorEvent.watercolorColor ?? palette[0];
      }
      if(newPigment && paletteWait && pulse.startedAt>=paletteWait.after){
        paletteWait=null;
      }
      if(pulse.gesture){
        const tip=watercolorTip(pulse.gesture,elapsed,w,h);
        if(!tip)continue;
        if(shapeGroup==='lines'){
          // Keep the soft velocity mask separate from the pigment footprint.
          ctx2d.fillStyle=pigment;
          ctx2d.globalAlpha=tip.opacity*.52;
          contour(tip,0);
        }else{
          paintWatercolorTip(ctx2d,pulse.gesture,tip,elapsed,w,h,pigment);
        }
        continue;
      }
      // The source contour fades faster than its sound; waves are unaffected.
      const visibleDuration=Math.max(pulse.attack+.10,pulse.duration*.4);
      let figure=pulse;
      if(filled && pulse.shape==='line'){
        const progress=Math.min(1,elapsed/Math.min(.45,visibleDuration*.7));
        const eased=progress*progress*(3-2*progress);
        const reverse=pulse.colorEvent.reverse;
        const x1=reverse ? pulse.x2 : pulse.x1, y1=reverse ? pulse.y2 : pulse.y1;
        const x2=reverse ? pulse.x1 : pulse.x2, y2=reverse ? pulse.y1 : pulse.y2;
        figure={...pulse,x1,y1,x2:x1+(x2-x1)*eased,y2:y1+(y2-y1)*eased};
      }
      if(elapsed<visibleDuration){
        const attack=Math.min(1,elapsed/pulse.attack);
        const release=Math.max(0,(visibleDuration-elapsed)/(visibleDuration-pulse.attack));
        ctx2d.fillStyle=ctx2d.strokeStyle=pigment;ctx2d.globalAlpha=.75*Math.min(attack,release);contour(figure,0);
      }
      if(shapeGroup==='lines' || (filled && pulse.shape==='circle'))continue;
      const age=elapsed/pulse.waveDuration;
      ctx2d.fillStyle=ctx2d.strokeStyle=pigment;
      if(age<1){
        const radius=elapsed*waveSpeed*Math.min(w,h)*(filled ? .5 : 1);
        ctx2d.globalAlpha=(1-age)*.38;contour(figure,radius);
        if(age>.25){ctx2d.globalAlpha=(1-age)*.11;
          for(const [sx,sy,tx,ty] of [[-1,1,0,0],[-1,1,2*w,0],[1,-1,0,0],[1,-1,0,2*h]]){ctx2d.save();ctx2d.translate(tx,ty);ctx2d.scale(sx,sy);contour(figure,radius);ctx2d.restore();}
        }
      }
      // Echo contours correspond to the delayed send, not new musical notes.
      const echoDelay=delay?.delayTime.value ?? .32;
      for(let repeat=1;repeat<=2 && echo>0;repeat++){
        const echoAge=(elapsed-repeat*echoDelay)/pulse.waveDuration;
        if(echoAge<0 || echoAge>=1)continue;
        ctx2d.globalAlpha=(1-echoAge)*Math.min(1,echo/.6)*.24*Math.pow(.22,repeat-1);
        contour(figure,echoAge*pulse.waveDuration*waveSpeed*Math.min(w,h)*(filled ? .5 : 1));
      }
    }
    ctx2d.restore();
  }
  // Visual gestures outlive the sound pulses. Never restart a brush mid-sweep.
  const brushGestures=new Map(),lastBrushPath=new Map();
  const isBrushBox=p=>p.shape==='box' && p.x2>p.x1 && p.y2>p.y1;
  const usesBrush=p=>isBrushBox(p) && types[p.type]==='objects';
  function beginBrushGesture(source,startedAt,bridge,colorEvent){
    const previous=brushGestures.get(source.key);
    if(previous && startedAt<previous.finish)return false;
    const beat=60/tempo;
    const seed=startedAt*37+source.x*131+source.y*79;
    const vary=i=>{const n=Math.sin(seed+i*43.7)*43758.5453;return n-Math.floor(n);};
    // 1 zigzag, 2 S sweep, 3 arch, 4 open loop. Weight by physical aspect.
    const w=(source.x2-source.x1)*aspectX;
    const h=(source.y2-source.y1)*aspectY;
    const paths=Math.max(w,h)>1.55*Math.min(w,h) ? [1,2,2,3,3] : [1,2,3,4,4];
    const pathChoices=paths.filter(path=>path!==lastBrushPath.get(source.key));
    const path=pathChoices[Math.floor(vary(12)*pathChoices.length)];
    lastBrushPath.set(source.key,path);
    const passes=path===4 || vary(0)>=.55 ? 4 : 3;
    // Follow the lead's score rather than the closely spaced voices of a chord.
    const attacks=[];
    let at=bridge ? nextNoteAt : Math.max(audio.currentTime-.05,nextNoteAt);
    for(let i=phrase.step;i<phrase.melody.beats.length;i++){
      if(at>startedAt)attacks.push(at-startedAt);
      at+=beat*phrase.melody.beats[i];
    }
    if(!phrase.music?.restBeats)attacks.push(at-startedAt);
    const ends=[];
    let start=0;
    for(let i=0;i<passes;i++){
      const target=start+Math.max(.88,Math.min(1.55,beat*(1+vary(i+1)*.5)));
      // Skip rapid attacks and coast through rests on the original pulse.
      const choices=attacks.filter(t=>t-start>=Math.max(.75,beat*.85) && t-start<=Math.min(1.8,beat*1.65));
      const nearest=choices.reduce((best,t)=>Math.abs(t-target)<Math.abs(best-target)?t:best,choices[0] ?? target);
      // Occasionally let one brush coast past an accent rather than turn in unison.
      start=i>0 && vary(i+7)<.22 ? target : nearest;
      ends.push(start);
    }
    brushGestures.set(source.key,{source,startedAt,path,ends,finish:startedAt+start,colorEvent,seed,widthScale:1+vary(15)});
    return true;
  }

  // Only the moving contact enters Watercolor. Its trail lives in the fluid grid.
  // Like the line warp in deep.glsl, combine broad gradient noise with a
  // weaker octave. Sample by path progress so paint and water stay together.
  function brushWander(t,seed){
    const cell=Math.floor(t),f=t-cell;
    const blend=f*f*f*(f*(f*6-15)+10);
    const a=Math.cos(seed+cell*2.37)*f;
    const b=Math.cos(seed+(cell+1)*2.37)*(f-1);
    return a+(b-a)*blend;
  }
  function watercolorTip(gesture,age,w,h){
    const {source,path,ends,seed}=gesture;
    const count=ends.length;
    const k=ends.findIndex(end=>age<end);
    if(k<0)return null;
    const start=k ? ends[k-1] : 0;
    const t=(age-start)/(ends[k]-start);
    const ease=path===1 ? .88 : .42;
    const head=t+ease*(t*t*(3-2*t)-t);
    const u=(k+head)/count;
    const scale=Math.min(w,h);
    const bw=(source.x2-source.x1)*w,bh=(source.y2-source.y1)*h;
    const phase=seed*2.17;
    let x=u-.5,y;
    if(path===1){
      x=(k%2 ? .5-head : head-.5)*.82;
      y=u-.5+.055*Math.sin(Math.PI*head)*Math.sin(phase+k);
    }else if(path===2){
      y=.35*Math.sin(2*Math.PI*u+.4*Math.sin(phase));
    }else if(path===3){
      y=.33-(.68+.09*Math.sin(phase))*4*u*(1-u);
    }else{
      const angle=phase+u*(4.9+.48*Math.sin(phase));
      x=(.39-.09*u)*Math.cos(angle);
      y=(.39-.09*u)*Math.sin(angle);
    }
    const travel=u*(path===1 ? 1.4*count : 3.6);
    const bend=.20*Math.sin(Math.PI*u);
    x+=bend*(brushWander(travel,phase)+.08*brushWander(2*travel,phase+7));
    y+=bend*(brushWander(travel,phase+1.7)+.08*brushWander(2*travel,phase+19));
    if(Math.sin(seed)<0)x=-x;
    if(Math.cos(seed)<0)y=-y;
    if(bh>bw)[x,y]=[y,x];
    // Cap the contact independently of the path length, even for full-frame boxes.
    const lift=Math.max(0,(u-.12)/.88);
    const initial=.96+.04*Math.sin(phase);
    const taper=lift**1.35;
    const pressure=(.96+.04*Math.sin(phase+u*9))*(1-taper)+.72*initial*taper;
    const radius=Math.min(.096,Math.max(.020,Math.min(bw,bh)/scale*(path===4 ? .30 : .40)))*pressure*gesture.widthScale;
    return {shape:'circle',x:source.x+x*bw/w,y:source.y+y*bh/h,radius,
      opacity:Math.min(1,age/.18)*(1-.32*u)*(1-.62*lift**5)};
  }
  // Integrate the moving contact over each segment. Adjacent intervals share
  // the same cumulative boundary, so there is no end cap at frame boundaries.
  const washTile=document.createElement('canvas');
  const washCtx=washTile.getContext('2d');
  function wetFraction(x){
    const t=Math.max(0,Math.min(1,.5+.5*x));
    return t*t*(3-2*t);
  }
  function paintWatercolorTip(ctx,gesture,tip,age,w,h,color){
    const from=Math.max(0,age-.5,gesture.lastPaintAge ?? 0);
    if(age<=from)return;
    gesture.lastPaintAge=age;
    const scale=Math.min(w,h),steps=Math.ceil((age-from)/.025);
    const points=[watercolorTip(gesture,from,w,h)];
    let pad=points[0].radius*scale;
    for(let i=1;i<=steps;i++){
      const p=i===steps ? tip : watercolorTip(gesture,from+(age-from)*i/steps,w,h);
      points.push(p);
      pad=Math.max(pad,p.radius*scale);
    }
    // Only rasterize the local swept area, at roughly fluid-grid resolution.
    const unit=Math.max(1,scale/480);
    const xs=points.map(p=>p.x*w),ys=points.map(p=>p.y*h);
    const left=Math.floor(Math.min(...xs)-1.5*pad),top=Math.floor(Math.min(...ys)-1.5*pad);
    const cols=Math.ceil((Math.max(...xs)+1.5*pad-left)/unit);
    const rows=Math.ceil((Math.max(...ys)+1.5*pad-top)/unit);
    if(washTile.width<cols || washTile.height<rows){
      washTile.width=Math.max(cols,washTile.width);
      washTile.height=Math.max(rows,washTile.height);
    }
    const dose=new Float32Array(cols*rows);
    for(let i=1;i<=steps;i++){
      const dx=xs[i]-xs[i-1],dy=ys[i]-ys[i-1],length=Math.hypot(dx,dy);
      if(length<1e-6)continue;
      const tx=dx/length,ty=dy/length;
      const a=points[i-1],b=points[i],r=(a.radius+b.radius)*.5*scale;
      const spent=gesture.paintDistance ?? 0;
      gesture.paintDistance=spent+length/scale;
      const middle=spent+.5*length/scale;
      const bias=.32*Math.sin(gesture.seed*2+middle*8);
      // Surface pigment releases over the first few brush widths. The
      // remaining wash drains slowly from the bristles through the gesture.
      const initialRadius=gesture.initialRadius ??= points[0].radius;
      const surface=1.45*Math.exp(-middle/(2.5*initialRadius));
      const wash=.94*Math.exp(-middle*1.1);
      const load=surface+wash*(a.opacity+b.opacity)*.5;
      const reach=.85*r;
      for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
        const px=left+(x+.5)*unit-xs[i-1],py=top+(y+.5)*unit-ys[i-1];
        const side=(py*tx-px*ty)/r;
        if(Math.abs(side)>=1)continue;
        const along=px*tx+py*ty+.18*r*side;
        const fraction=wetFraction(along/reach)-wetFraction((along-length)/reach);
        const profile=(1-side*side)**2*(1+bias*side*2);
        dose[y*cols+x]+=fraction*profile*load;
      }
    }
    const [red,green,blue]=color.match(/\d+/g).map(Number);
    const tile=washCtx.createImageData(cols,rows);
    // The fluid pass multiplies incoming pigment by elapsed time.
    const rate=Math.min(.08,age-from);
    for(let i=0;i<dose.length;i++){
      const j=i*4;
      tile.data[j]=red;tile.data[j+1]=green;tile.data[j+2]=blue;
      tile.data[j+3]=255*(1-Math.exp(-.38*dose[i]/rate));
    }
    washCtx.putImageData(tile,0,0);
    ctx.save();
    ctx.globalAlpha=1;
    ctx.drawImage(washTile,0,0,cols,rows,left,top,cols*unit,rows*unit);
    ctx.restore();
  }
  function note(source,performance,reflection=null) {
    const {frequency:freq,dark,accent,span,instrument}=performance;
    const now=audio.currentTime+(reflection ? 0 : performance.delay ?? 0);
    const adaptive=character==='auto' && ensemble;
    const family=performance.family ?? chooseSoundFamily(source,ensemble || {texture:.4,energy:.4,brightness:.4,tension:.4},instrument);
    const variant=performance.variant ?? (soundPalette || selectSoundVariants(null))[family];
    const shape=soundVariantShapes[variant];
    const families={
      // Each family has its own envelope and spectrum, not a sampled instrument.
      tenorRecorder:{attack:.28,release:2.7,wave:'sine',cutoff:1100,partials:[[2,.08,.7],[3,.025,.4],[4,.01,.2]]},
      chime:{attack:.02,release:2.7,wave:'sine',cutoff:2300,partials:[[2,.1,.6],[3,.03,.4],[4,.02,.2]]},
      flemish:{attack:.03,release:2.2,wave:'triangle',cutoff:1900,partials:[[2,.1,.5],[3,.03,.3],[4,.02,.2]]},
      ocarina:{attack:.3,release:2.5,wave:'sine',cutoff:1200,partials:[[2,.08,.7],[3,.02,.4],[4,.01,.2]]},
      organ:{attack:.12,release:2.8,wave:'sine',cutoff:1400,partials:[[2,.14,.8],[3,.05,.6],[4,.02,.4]]},
      folkHarp:{attack:.04,release:2.3,wave:'triangle',cutoff:1800,partials:[[2,.15,.5],[3,.06,.3],[4,.02,.2]]},
      strumstick:{attack:.04,release:2.0,wave:'triangle',cutoff:1700,partials:[[2,.15,.5],[3,.06,.3],[4,.02,.2]]},
      psalteryBow:{attack:.38,release:2.8,wave:'triangle',cutoff:1450,partials:[[2,.16,.8],[3,.06,.5],[4,.03,.3]]},
      psalteryPluck:{attack:.035,release:2.4,wave:'triangle',cutoff:2000,partials:[[2,.15,.5],[3,.06,.35],[4,.025,.2]]},
      pluckedKeys:{attack:.035,release:2.2,wave:'triangle',cutoff:1800,partials:[[2,.18,.5],[3,.07,.3],[4,.03,.2]]},
      softwind:{attack:.65,release:3.1,wave:'sine',cutoff:720,partials:[[2,.14,.8],[3,.045,.55],[4,.015,.35]]},
      keys:{attack:.045,release:2.3,wave:'triangle',cutoff:1450,partials:[[2,.22,.55],[3,.09,.32],[4,.035,.20]]},
      pluck:{attack:.035,release:1.65,wave:'triangle',cutoff:2300,partials:[[2,.26,.42],[3,.15,.22],[4,.07,.12]]},
      reed:{attack:.42,release:3.15,wave:'triangle',cutoff:1250,partials:[[2,.16,1],[3,.27,1],[5,.08,.8]]},
      wind:{attack:.55,release:3.7,wave:'triangle',cutoff:950,partials:[[2,.30,.9],[3,.20,.75],[4,.07,.5]]},
      bell:{attack:.10,release:2.65,wave:'sine',cutoff:2600,partials:[[2.76,.23,.45],[4.07,.10,.22]]},
      drone:{attack:.68,release:4.0,wave:'sine',cutoff:620,partials:[[2,.22,1],[3,.10,.8]]},
      wood:{attack:.09,release:2.5,wave:'triangle',cutoff:1250,partials:[[2,.20,.50],[3,.13,.32],[4,.06,.20]]}
    };
    const voiceProfile=families[family], stretch=adaptive ? .72+ensemble.duration*.85 : 1;
    const sampleName=family==='keys' ? 'harp' : family==='softwind' ? 'recorder' : family==='pluckedKeys' ? 'harpsichord' : family==='psalteryBow' ? 'psalteryBow' : family==='psalteryPluck' ? 'psalteryPluck' : family==='ocarina' ? 'ocarina' : family==='organ' ? 'organ' : family==='folkHarp' ? 'folkHarp' : family==='strumstick' ? 'strumstick' : family==='tenorRecorder' ? 'tenorRecorder' : family==='chime' ? 'chime' : family==='flemish' ? 'flemish' : null;
    const sample=sampleName && !performance.bridge ? instrumentBuffers?.[sampleName] : null;
    const naturalDuration=voiceProfile.release*shape.release*stretch+Math.min(.9,source.size*1.5);
    const sustained=['organ','psalteryBow','softwind','ocarina','tenorRecorder'].includes(family);
    const durationLimit=performance.legato ? 3.1 : 2.3;
    const desiredDuration=performance.tail ? span*1.34 : reflection ? .9 : Math.max(span*1.25,Math.min(naturalDuration,durationLimit));
    const playbackRate=sample ? freq/sample.frequency : 1;
    const available=sample ? sample.buffer.duration/playbackRate : Infinity;
    const duration=Math.min(desiredDuration*(performance.articulation??1),available-.025);
    const normalAttack=reflection ? .18 : voiceProfile.attack*shape.attack*(adaptive ? .75+ensemble.softness*.65 : 1);
    const softenedAttack=performance.legato ? Math.max(.24,normalAttack) : normalAttack;
    const attack=Math.min(duration*.3,Math.max(source.type===3 ? .16 : .09,softenedAttack));
    const pan=audio.createStereoPanner(),filter=audio.createBiquadFilter(),gain=audio.createGain();
    pan.pan.value=((reflection?.x ?? source.x)*2-1)*(adaptive ? .84+.12*interpretation.openness : .92);
    filter.type='lowpass';const toneCutoff=voiceProfile.cutoff*shape.cutoff*(dark ? .78 : 1)*(adaptive ? .78+ensemble.brightness*.45 : 1);filter.frequency.value=source.type===3 ? Math.min(1050,toneCutoff) : toneCutoff;filter.Q.value=.2;
    const timbreLevel={chime:.55,flemish:.62,strumstick:.64,psalteryBow:.78};
    const peak=(reflection ? .010 : .14*accent)*(timbreLevel[family] ?? 1)*(source.type===3 ? .8 : 1);
    const held=sustained || performance.legato;
    const releaseAt=now+(held ? duration*.72 : duration*.48);
    gain.gain.setValueAtTime(.0001,now);
    gain.gain.exponentialRampToValueAtTime(peak,now+attack);
    gain.gain.exponentialRampToValueAtTime(peak*(held ? .82 : .34),releaseAt);
    if(performance.legato)gain.gain.exponentialRampToValueAtTime(peak*.12,now+duration*.91);
    gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
    filter.connect(gain);gain.connect(pan);pan.connect(master);pan.connect(delay);pan.connect(hallSend);
    const voice={};activeVoices.add(voice);
    const oscillator=sample ? audio.createBufferSource() : audio.createOscillator();
    if(sample){oscillator.buffer=sample.buffer;oscillator.playbackRate.value=playbackRate;}
    else {oscillator.type=voiceProfile.wave;oscillator.frequency.value=freq;}
    oscillator.connect(filter);oscillator.start(now);oscillator.stop(now+duration+.02);
    // A slow, shallow pitch oscillation lends the wind family breath-like
    // movement without samples or a claim to reproduce a real instrument.
    let vibrato=null,vibratoDepth=null;
    if(!sample && (family==='wind' || family==='softwind')){
      vibrato=audio.createOscillator();vibratoDepth=audio.createGain();vibrato.frequency.value=shape.vibrato;
      vibratoDepth.gain.setValueAtTime(0,now);vibratoDepth.gain.linearRampToValueAtTime(freq*.003,now+Math.min(.8,duration*.5));
      vibrato.connect(vibratoDepth);vibratoDepth.connect(oscillator.frequency);vibrato.start(now);vibrato.stop(now+duration+.1);
    }
    for(const [partialIndex,[multiple,level,decay]] of (sample ? [] : voiceProfile.partials).entries()){
      const harmonic=audio.createOscillator(),harmonicGain=audio.createGain();
      harmonic.type='sine';harmonic.frequency.value=freq*multiple;
      const cutoff=Math.min(audio.sampleRate*.45 || 18000,18000);if(harmonic.frequency.value>cutoff){harmonic.disconnect();harmonicGain.disconnect();continue;}
      harmonicGain.gain.setValueAtTime(level*shape.partials[partialIndex],now);harmonicGain.gain.exponentialRampToValueAtTime(.0001,now+Math.max(.12,duration*decay));
      harmonic.connect(harmonicGain);harmonicGain.connect(filter);harmonic.start(now);harmonic.stop(now+duration+.1);
      harmonic.onended=()=>{harmonic.disconnect();harmonicGain.disconnect();};
    }
    oscillator.onended=()=>{oscillator.disconnect();if(vibrato){vibrato.disconnect();vibratoDepth.disconnect();}filter.disconnect();gain.disconnect();pan.disconnect();activeVoices.delete(voice);};
    const visual=reflection || source;
    const colorEvent={start:now,colorIndex:null,visible:performance.visual!==false,shape:visual.shape,line:visual.shape==='line' && performance.visual!==false};
    if(colorEvent.visible && usesBrush(visual)){
      colorEvent.visible=beginBrushGesture(visual,now,performance.bridge || Boolean(reflection),colorEvent);
    }
    pendingWatercolorNotes.push(colorEvent);
    if(performance.visual!==false)pulses.push({...visual,colorEvent,startedAt:now,beatSeconds:60/Math.max(1,tempo),attack,duration,peak,held,waveDuration:2.6,reflected:!!reflection,heard:new Set(),origin:source,sound:{...performance,family,variant}});
    return duration;
  }
  // Distance in units of the short image side, matching the drawn wavefront.
  function distanceToSource(source,target){
    const x=target.x*aspectX,y=target.y*aspectY;
    if(source.shape==='circle') return Math.max(0,Math.hypot(x-source.x*aspectX,y-source.y*aspectY)-source.radius-target.radius);
    const x1=source.x1*aspectX,y1=source.y1*aspectY,x2=source.x2*aspectX,y2=source.y2*aspectY;
    if(source.shape==='line'){
      const dx=x2-x1,dy=y2-y1,denom=dx*dx+dy*dy;
      const t=denom ? clamp(((x-x1)*dx+(y-y1)*dy)/denom) : 0;
      return Math.max(0,Math.hypot(x-x1-t*dx,y-y1-t*dy)-target.radius);
    }
    const dx=Math.max(x1-x,0,x-x2),dy=Math.max(y1-y,0,y-y2);
    const distance=dx || dy ? Math.hypot(dx,dy) : Math.min(x-x1,x2-x,y-y1,y2-y);
    return Math.max(0,distance-target.radius);
  }
  function tick(){
    if(!playing || !audio)return;
    const now=audio.currentTime;
    if(now>=restStart){
      if(!inRest){
        inRest=true;
        // Keep the light envelopes alive without replaying old reflections on resume.
        for(const pulse of pulses)pulse.noMoreReflections=true;
        reportPhrase();
      }
      if(now<nextNoteAt){timer=setTimeout(tick,25);return;}
      restStart=Infinity;inRest=false;
    }
    // Quiet returns remain tied to the wavefront; reserve space for the lead.
    pulses=pulses.filter(p=>now-p.startedAt<Math.max(p.waveDuration+1,p.duration,p.sound.carry || 0));
    for(const pulse of [...pulses]) if(!pulse.noMoreReflections && !pulse.reflected && !pulse.sound.accompaniment && now-pulse.startedAt<pulse.waveDuration){
      const radius=(now-pulse.startedAt)*waveSpeed;
      const target=reflectors.find(target=>!pulse.heard.has(target.key) && distanceToSource(pulse.origin,target)<=radius);
      if(!target)continue;
      pulse.heard.add(target.key);
      if(pulse.heard.size===1 && activeVoices.size<maxVoices-5 && pulse.sound.instrument===instrumentSet){
        note(pulse.origin,pulse.sound,target);
      }
    }
    if(phrase?.instrument===instrumentSet && phrase.mode===mode && now>=bridgeAt && nextNoteAt-now>.12 && activeVoices.size<maxVoices-1){
      // Let an element carry the tail of a short recording into the next
      // attack, without adding another attack to the leading arpeggio.
      note(phrase.partner ?? phrase.source,{
        frequency:phrase.bridgeFrequency,dark:phrase.dark,accent:.32,span:nextNoteAt-now+.12,
        instrument:phrase.instrument,family:phrase.partnerFamily,accompaniment:true,bridge:true
      });
      bridgeAt=Infinity;
    }
    if(sources.length && now>=nextNoteAt && activeVoices.size<maxVoices){
      // Switch only once the second phrase finishes its final note interval.
      if(phrase?.instrument===instrumentSet && phrase.step===phrase.melody.degrees.length){
        completedPhrases++;
        if(completedPhrases===2)onEnsembleComplete();
      }
      if(!phrase || phrase.step===phrase.melody.degrees.length || phrase.instrument!==instrumentSet || phrase.mode!==mode){
        const score=soundScores[instrumentSet];
        // Pass whole phrases between the most prominent elements, keeping
        // the source (and its timbre and position) stable within each phrase.
        const source=sources[phraseNumber%sources.length];
        const dark=mode==='minor' || (mode==='auto' && (character==='dark' || (character==='auto' && reflective)));
        const scale=mode==='major' ? majorPentatonic : mode==='minor' || (instrumentSet==='classic' && dark) ? minorPentatonic : score.scale;
        const register=source.y<.35 && source.type!==3 && instrumentSet!=='psaltery' && instrumentSet!=='bells' ? 2 : 1;
        const profile=ensemble || {brightness:.4,tension:.4};
        const family=chooseSoundFamily(source,profile,instrumentSet);
        const [partnerFamily,answerFamily]=accompanimentFamilies[instrumentSet].filter(candidate=>candidate!==family);
        const partner=sources.find(candidate=>chooseSoundFamily(candidate,profile,instrumentSet)===partnerFamily);
        const answer=sources.find(candidate=>chooseSoundFamily(candidate,profile,instrumentSet)===answerFamily);
        // Snapshot at the phrase boundary: late model results cannot rewrite a playing phrase.
        const music=nextMusic;
        const base=shapeSoundPhrase(score,interpretation);
        const melody=music?musicPhrase(score,base,music,phraseNumber):base;
        const notePool=[...new Set(melody.degrees)];
        const padLevel=.42*score.pad*(character==='auto' && interpretation ? 1.12-.26*interpretation.energy : 1);
        phrase={music,number:phraseNumber,instrument:instrumentSet,mode,melody,notePool,source,family,partner,partnerFamily,answer,answerFamily,scale,root:root*register,dark,padLevel,step:0};
        // Move only the upper voices, keeping the low tonic as an anchor.
        const upperDegrees=[[0,3],[1,3],[2,4],[1,3]][phraseNumber%4];
        for(const [index,degree] of upperDegrees.entries()){
          const voice=padVoices[index+1];
          voice.ratio=2**(scale[degree]/12);
          // Fade almost out before changing pitch, then return slowly.
          voice.level.gain.cancelScheduledValues(now);
          voice.oscillator.frequency.cancelScheduledValues(now);
          voice.level.gain.setTargetAtTime(.02,now,.22);
          voice.oscillator.frequency.setValueAtTime(root*voice.ratio,now+1);
          voice.level.gain.setTargetAtTime(voice.weight,now+1,1.2);
        }
        phraseNumber++;reportPhrase();
      }
      const {melody,scale,step}=phrase;
      const beat=60/Math.max(1,tempo);
      const span=beat*melody.beats[step];
      const plan=phrase.music?musicVoicing(phrase.music,step,phrase.number):null;
      const leadDegree=plan?melody.degrees[step]:pickSoundDegree(phrase.notePool,scale,lastLeadDegree);
      lastLeadDegree=leadDegree;
      const frequency=phrase.root*2**(scale[leadDegree]/12);
      const accent=step===0 ? (plan && phrase.number>0 ? .77 : .89) : .69+.18*Math.random();
      const rest=step===melody.degrees.length-1 ? beat*(phrase.music?.restBeats ?? 0) : 0;
      const duration=note(phrase.source,{frequency,carry:rest ? span+rest : 0,dark:phrase.dark,accent,span,articulation:phrase.music?.articulation,instrument:phrase.instrument,family:phrase.family});
      // Crossfade into a quiet sustained unison before a short sample runs out.
      if(rest && activeVoices.size<maxVoices-1){
        const delay=Math.min(span*.45,duration*.32);
        note(phrase.source,{frequency,dark:phrase.dark,accent:.20,delay,
          span:span+rest-delay+.30,instrument:phrase.instrument,family:'wind',
          bridge:true,legato:true,accompaniment:true,visual:false,tail:true});
      }
      let coverage=duration*.66;
      // Overlapping voices improvise in the same scale instead of taking
      // fixed turns. Favor different pitch classes and leave occasional space.
      const playingDegrees=[leadDegree];
      const soundingElements=[phrase.source];
      // Keep the lead on the beat and spread the other attacks within it.
      const spacing=Math.min(.05,span*.11);
      let attackSlot=0;
      const harmonyPool=[0,1,2,3,4];
      const harmonyVoices=[
        {element:phrase.partner,family:phrase.partnerFamily,chance:.98,accent:.39,previous:'lastBacking'},
        {element:phrase.answer,family:phrase.answerFamily,chance:.94,accent:.31,previous:'lastAnswer'}
      ];
      for(const [index,voice] of harmonyVoices.entries()){
        if(activeVoices.size>=maxVoices-1 || (plan?!plan.voices.includes(index):step!==0 && Math.random()>=voice.chance))continue;
        const degree=plan ? musicHarmony(scale,leadDegree,playingDegrees,plan.tense?phrase.music.tension:0,phrase[voice.previous])
                          : pickSoundDegree(harmonyPool,scale,phrase[voice.previous],playingDegrees);
        phrase[voice.previous]=degree;
        playingDegrees.push(degree);
        const delay=++attackSlot*spacing+(plan?Math.min(span*.4,beat*plan.delayBeats):0);
        const harmonyDuration=note(voice.element ?? phrase.source,{
          frequency:root*2**(scale[degree]/12),dark:phrase.dark,accent:voice.accent,
          span:plan?span*.85+beat*.35:span+beat*(1.1+Math.random()*.7),
          instrument:phrase.instrument,family:voice.family,accompaniment:true,
          visual:Boolean(voice.element),legato:true,delay
        });
        coverage=Math.max(coverage,delay+harmonyDuration*.85);
        if(voice.element)soundingElements.push(voice.element);
      }
      // Quiet spatial parts reuse the chord but belong to different real
      // elements. Rotate through silent elements and spread each group out.
      for(const element of soundingElements)lastSpatialNote.set(element.key,now);
      const candidates=sources.filter(element=>!soundingElements.some(active=>active.key===element.key));
      const spatialCount=Math.min(plan?plan.spatial:4,candidates.length,maxVoices-3-activeVoices.size);
      for(let index=0;index<spatialCount;index++){
        const priority=element=>{
          const silence=Math.min(12,now-(lastSpatialNote.get(element.key) ?? -12));
          const separation=Math.min(...soundingElements.map(active=>Math.hypot(active.x-element.x,active.y-element.y)));
          return silence+separation*3;
        };
        candidates.sort((a,b)=>priority(b)-priority(a));
        const element=candidates.shift();
        const degree=playingDegrees[(step+index)%playingDegrees.length];
        const delay=++attackSlot*spacing;
        const spatialDuration=note(element,{
          frequency:root*2**(scale[degree]/12),dark:phrase.dark,accent:.19,
          span:span+beat*.9,instrument:phrase.instrument,
          family:chooseSoundFamily(element,ensemble,instrumentSet),
          accompaniment:true,legato:true,delay
        });
        coverage=Math.max(coverage,delay+spatialDuration*.85);
        soundingElements.push(element);
        lastSpatialNote.set(element.key,now);
      }
      nextNoteAt=Math.max(now-.05,nextNoteAt)+span;
      phrase.bridgeFrequency=root*2**(scale[leadDegree]/12);
      bridgeAt=!plan && nextNoteAt-now>coverage+.20 ? now+Math.max(.1,coverage-.10) : Infinity;
      // Track the fraction of a phrase played, even across a tempo or
      // ensemble change. Each half of the envelope lasts three phrases.
      padPhase=(padPhase+melody.beats[step]/melody.cycleLength)%6;
      const padEnvelope=(1-Math.cos(Math.PI*padPhase/3))/2;
      padGain.gain.linearRampToValueAtTime(phrase.padLevel*padEnvelope,nextNoteAt);
      phrase.step++;
      if(phrase.step===melody.degrees.length && phrase.music?.restBeats){
        // Rest holds back attacks, not ringing notes or the effects returns.
        restStart=nextNoteAt;
        const restDuration=beat*phrase.music.restBeats;
        nextNoteAt+=restDuration;
        const fade=Math.min(.35,restDuration*.4);
        const padLevel=phrase.padLevel*padEnvelope;
        padGain.gain.linearRampToValueAtTime(padLevel*.75,restStart+fade);
        padGain.gain.setValueAtTime(padLevel*.75,nextNoteAt-fade);
        padGain.gain.linearRampToValueAtTime(padLevel,nextNoteAt);
      }
    }
    timer=setTimeout(tick,25);
  }
  async function start(){
    if(!sources.length) throw new Error('No sound sources found.');
    if(!audio || audio.state==='closed'){
      audio=new (window.AudioContext||window.webkitAudioContext)();master=audio.createGain();wet=audio.createGain();delay=audio.createDelay(1);const feedback=audio.createGain();
      delay.delayTime.value=character==='auto' && interpretation ? .24+.20*interpretation.openness : .32;feedback.gain.value=delayFeedback;delay.connect(feedback);feedback.connect(delay);delay.connect(wet);wet.connect(master);
      // A short pre-delay followed by a two-channel synthetic hall impulse.
      // Separate decaying noise channels provide diffuse stereo reflections.
      hallSend=audio.createDelay(.2);hallSend.delayTime.value=.042;
      const convolver=audio.createConvolver(),hallFilter=audio.createBiquadFilter();
      hallFilter.type='lowpass';hallFilter.frequency.value=4300;
      const length=Math.floor(audio.sampleRate*2.8),impulse=audio.createBuffer(2,length,audio.sampleRate);
      let seed=0x51a7;
      for(let channel=0;channel<2;channel++){
        const data=impulse.getChannelData(channel);
        for(let i=0;i<length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=seed/2147483648-1;data[i]=noise*Math.pow(1-i/length,2.8)*.30;}
        for(const [ms,gain] of [[24,.55],[46,.40],[71,.32],[104,.24],[147,.16]]){const at=Math.floor(audio.sampleRate*(ms+(channel ? 12 : 0))/1000);if(at<length)data[at]+=gain;}
      }
      convolver.buffer=impulse;hallWet=audio.createGain();hallSend.connect(convolver);convolver.connect(hallFilter);hallFilter.connect(hallWet);hallWet.connect(master);
      const limiter=audio.createDynamicsCompressor();limiter.threshold.value=-12;limiter.knee.value=3;limiter.ratio.value=12;limiter.attack.value=.003;limiter.release.value=.25;
      // A final bounded output stage handles fast transients after compression.
      const makeup=audio.createGain();makeup.gain.value=3;
      const safety=audio.createWaveShaper(),curve=new Float32Array(2049);
      for(let i=0;i<curve.length;i++){const x=i/(curve.length-1)*2-1;curve[i]=Math.max(-.96,Math.min(.96,x));}safety.curve=curve;
      analyser=audio.createAnalyser();analyser.fftSize=1024;audioSamples=new Float32Array(analyser.fftSize);master.connect(limiter);limiter.connect(makeup);makeup.connect(safety);pauseGain=audio.createGain();safety.connect(pauseGain);pauseGain.connect(analyser);analyser.connect(audio.destination);
      master.gain.value=volume*.65;wet.gain.value=echo*.28;hallWet.gain.value=echo*hallMix;
    }
    const context=audio, token=generation, transport=++transportVersion;
    await context.resume();
    if(token!==generation || context!==audio || transport!==transportVersion) return false;
    if(context.state!=='running')throw new Error('Sound could not start.');
    if(!instrumentBuffers){
      if(typeof soundSampleData==='undefined')throw new Error('Instrument samples are not available.');
      const decoded=await Promise.all(Object.entries(soundSampleData).map(async ([name,item])=>{
        const binary=atob(item.base64),bytes=new Uint8Array(binary.length);
        for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
        return [name,{buffer:await context.decodeAudioData(bytes.buffer),frequency:item.frequency}];
      }));
      if(token!==generation || context!==audio || transport!==transportVersion)return false;
      instrumentBuffers=Object.fromEntries(decoded);
    }
    if(playing){
      pauseGain.gain.cancelScheduledValues(context.currentTime);
      pauseGain.gain.setValueAtTime(pauseGain.gain.value,context.currentTime);
      pauseGain.gain.linearRampToValueAtTime(1,context.currentTime+.15);
      clearTimeout(timer);cancelAnimationFrame(frame);
      tick();frame=requestAnimationFrame(draw);return true;
    }
    padGain=context.createGain();
    padGain.gain.value=0;
    padGain.connect(master);
    padGain.connect(hallSend);
    // Independent slow swells keep the three voices from moving in lockstep.
    padVoices=[[.5,.30,.11],[1,.36,.17],[2**(7/12),.34,.073]].map(([ratio,weight,speed])=>{
      const oscillator=context.createOscillator(),level=context.createGain(),motion=context.createGain();
      const lfo=context.createOscillator(),depth=context.createGain();
      oscillator.frequency.value=root*ratio;
      level.gain.value=weight;
      motion.gain.value=.72;
      lfo.frequency.value=speed;
      depth.gain.value=.24;
      lfo.connect(depth);depth.connect(motion.gain);
      oscillator.connect(level);level.connect(motion);motion.connect(padGain);
      oscillator.start();lfo.start();
      return {oscillator,ratio,level,weight};
    });
    completedPhrases=0;
    phrase=null;phraseNumber=0;padPhase=0;bridgeAt=Infinity;lastLeadDegree=undefined;nextNoteAt=context.currentTime;
    playing=true;tick();frame=requestAnimationFrame(draw);return true;
  }
  async function pause(){
    if(!playing || !audio)return false;
    const context=audio, token=++transportVersion, gain=pauseGain.gain;
    const now=context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value,now);
    gain.linearRampToValueAtTime(0,now+.7);
    await new Promise(resolve=>setTimeout(resolve,720));
    if(token!==transportVersion || context!==audio)return false;
    clearTimeout(timer);cancelAnimationFrame(frame);
    await context.suspend();
    return token===transportVersion && context===audio;
  }
  function stop(){watercolorColorIndex=0;watercolorFigureCounts.clear();watercolorLineIndex=0;pendingWatercolorNotes=[];if(paletteWait){paletteWait.after=0;paletteWait.started=null;paletteWait.target=null;}restStart=Infinity;inRest=false;onPhrase(null);generation++;transportVersion++;playing=false;activeVoices.clear();visualStates.clear();lastSpatialNote.clear();phrase=null;clearTimeout(timer);cancelAnimationFrame(frame);pulses=[];brushGestures.clear();lastBrushPath.clear();if(audio){const old=audio;if(master)master.disconnect();audio=null;master=null;pauseGain=null;wet=null;delay=null;hallSend=null;hallWet=null;analyser=null;audioSamples=null;padVoices=[];padGain=null;old.close().catch(()=>{});}draw();}
  function settings(values){volume=values.volume;echo=values.echo;tempo=values.tempo;character=values.character || 'auto';mode=values.mode || 'auto';const nextInstrument=['classic','psaltery','strings','chamber','bells'].includes(values.instrumentSet) ? values.instrumentSet : 'classic';if(nextInstrument!==instrumentSet)completedPhrases=0;instrumentSet=nextInstrument;if(delay && audio)delay.delayTime.setTargetAtTime(character==='auto' && interpretation ? .24+.20*interpretation.openness : .32,audio.currentTime,.2);if(master)master.gain.setTargetAtTime(volume*.65,audio.currentTime,.08);if(wet)wet.gain.setTargetAtTime(echo*.28,audio.currentTime,.08);if(hallWet)hallWet.gain.setTargetAtTime(echo*hallMix,audio.currentTime,.08);if(!playing || audio?.state==='suspended')draw();}
  function level(){if(!playing || !analyser || !audioSamples || audio.state!=='running')return 0;analyser.getFloatTimeDomainData(audioSamples);let sum=0;for(const sample of audioSamples)sum+=sample*sample;const rms=Math.sqrt(sum/audioSamples.length);let flash=0;for(const pulse of pulses){const age=audio.currentTime-pulse.startedAt;if(age>=0 && age<2.0)flash=Math.max(flash,Math.exp(-age*2.8));}return volume>0 ? Math.min(1,Math.max(flash,Math.max(0,rms-.004)*18)) : 0;}
  function visualLevel(a,b,isPoint,box=null){
    if(!playing || !audio || volume<=0)return 0;
    const key=[...a,...b,isPoint?1:0,...(box || [])].map(v=>v.toFixed(4)).join(':');
    if(audio.state!=='running')return visualStates.get(key)?.value ?? 0;
    const target={x:(a[0]+b[0])*.5,y:(a[1]+b[1])*.5,radius:0};let value=0;
    const dx=(b[0]-a[0])*aspectX,dy=(b[1]-a[1])*aspectY,len=Math.hypot(dx,dy);
    for(const pulse of pulses){
      const age=audio.currentTime-pulse.startedAt;const carry=pulse.reflected ? 0 : pulse.sound.carry || 0;
      if(age<0 || age>Math.max(pulse.waveDuration,carry))continue;
      const distance=distanceToSource(pulse,target),radius=age*waveSpeed;
      const wave=Math.exp(-Math.pow((distance-radius)/.025,2))*Math.max(0,1-age/pulse.waveDuration)*.35;
      let match=0;
      if(box && pulse.shape==='box'){const error=Math.hypot(pulse.x1-box[0],pulse.y1-box[1],pulse.x2-box[0]-box[2],pulse.y2-box[1]-box[3]);match=Math.exp(-Math.pow(error/.025,2));}
      else if(isPoint && pulse.shape!=='line')match=Math.exp(-Math.pow(distance/.09,2));
      else if(!isPoint && pulse.shape==='line'){
        const px=(pulse.x2-pulse.x1)*aspectX,py=(pulse.y2-pulse.y1)*aspectY,plen=Math.hypot(px,py);
        const alignment=len*plen ? Math.abs((dx*px+dy*py)/(len*plen)) : 0;
        match=Math.exp(-Math.pow(distance/.10,2))*Math.pow(alignment,4);
      } else if(!isPoint && pulse.shape==='box')match=Math.exp(-Math.pow(distance/.08,2));
      const attack=Math.max(.06,pulse.attack), envelope=age<attack ? age/attack : Math.exp(-(age-attack)*(carry ? Math.min(2,1.65/carry) : 2));
      value=Math.max(value,match*envelope,wave);
    }
    const now=audio.currentTime,prior=visualStates.get(key);
    const dt=prior ? Math.max(0,Math.min(.15,now-prior.time)) : 0;
    const smoothed=prior ? prior.value+(Math.min(1,value)-prior.value)*(1-Math.exp(-dt*(value>prior.value ? 4 : 1.4))) : 0;
    visualStates.set(key,{value:smoothed,time:now});return smoothed;
  }
  function waitForWatercolorPalette(){
    const now=audio?.currentTime ?? 0;
    paletteWait={after:now, started:audio?.state==='running' ? now : null, target:null};
  }
  function watercolorPaletteProgress(){
    if(!paletteWait)return null;
    if(!audio || audio.state!=='running')return {waiting:true};
    const now=audio.currentTime;
    if(paletteWait.started===null){paletteWait.started=now;paletteWait.after=now;}
    const scheduled=pulses.filter(p=>p.colorEvent.visible && p.startedAt>=paletteWait.after && p.startedAt>now && p.colorEvent.watercolorColor===undefined);
    const target=scheduled.length ? Math.min(...scheduled.map(p=>p.startedAt)) : nextNoteAt>now ? nextNoteAt : null;
    if(target!==null)paletteWait.target=target;
    if(paletteWait.target===null || paletteWait.target<=paletteWait.started)return {waiting:true};
    return {waiting:false,value:Math.min(.95,Math.max(0,(now-paletteWait.started)/(paletteWait.target-paletteWait.started)))};
  }
  // Use the drone audio clock for a slow visual
  // movement rather than attempting to follow its inaudibly fast waveform.
  function latestVisualEvent(){
    if(!playing || !audio || audio.state!=='running')return null;
    let latest=null;
    for(const pulse of pulses)if(!pulse.reflected && pulse.startedAt<=audio.currentTime && (latest===null || pulse.startedAt>latest))latest=pulse.startedAt;
    return latest;
  }
  function inkDrops(composition){
    if(!playing || !audio || audio.state!=='running')return [];
    const now=audio.currentTime;
    return pulses.filter(p=>!p.reflected && p.shape==='line' && now>=p.startedAt && now-p.startedAt<3.5)
      .slice(-16).map(p=>{
        // Stable per-note offsets: an existing drop never changes its centre.
        const seed=Math.sin(p.startedAt*127.1+(p.x||0)*311.7+(p.y||0)*73.3)*43758.5453;
        const r=seed-Math.floor(seed), angle=r*Math.PI*2;
        const grid=composition?.data,gw=composition?.width || 0,gh=composition?.height || 0;
        const ix=Math.max(0,Math.min(gw-1,Math.floor(p.x*gw))),iy=Math.max(0,Math.min(gh-1,Math.floor(p.y*gh)));
        const k=(iy*gw+ix)*4,fx=grid ? (grid[k]-128)/127 : 0,fy=grid ? (grid[k+1]-128)/127 : 0;
        const spread=.012+.035*((r*7.13)%1);
        const t=.2+.6*((r*3.17)%1);
        const originX=p.x1+(p.x2-p.x1)*t,originY=p.y1+(p.y2-p.y1)*t;
        const x=Math.max(.015,Math.min(.985,originX+(Math.cos(angle)*spread+fx*.045)/aspectX));
        const y=Math.max(.015,Math.min(.985,originY+(Math.sin(angle)*spread+fy*.045)/aspectY));
        const radius=Math.max(.012,Math.min(.12,(.018+(p.size||.1)*.16)*(.45+1.6*((r*11.7)%1))));
        return [x,y,now-p.startedAt,radius];
      });
  }
  function inkCircleWaves(){
    if(!playing || !audio || audio.state!=='running' || volume<=0)return [];
    const now=audio.currentTime;
    return pulses.filter(p=>p.shape==='circle' && now>=p.startedAt && now-p.startedAt<p.duration)
      .slice(-16).map(p=>{
        // Use the exact sounding centre, including reflected circular events.
        // Only texture changes per event; the response never drifts away.
        const sourceRadius=Math.max(0,p.radius || 0);
        const finalRadius=.03+.05*(sourceRadius/(sourceRadius+.08));
        return [p.x,p.y,now-p.startedAt,finalRadius/1.85,p.duration,p.attack,p.startedAt,0];
      });
  }
  function inkBrushStrokes(){
    if(!playing || !audio || audio.state!=='running')return [];
    const now=audio.currentTime;
    const strokes=[];
    for(const [key,gesture] of brushGestures){
      const {source:p,startedAt,path,ends,finish}=gesture;
      if(now>finish+.65){brushGestures.delete(key);continue;}
      if(p.shape==='box' && now>=startedAt)strokes.push([p.x1,p.y1,p.x2,p.y2,now-startedAt,ends.length,startedAt,path,...ends]);
    }
    for(const p of pulses){
      if(p.reflected || now<p.startedAt || now-p.startedAt>=3.5)continue;
      const face=isBrushBox(p) && types[p.type]==='faces';
      if(!face && p.shape!=='line')continue;
      strokes.push([p.x1,p.y1,p.x2,p.y2,now-p.startedAt,Math.max(.08,p.attack),p.startedAt,face ? -p.beatSeconds : 0]);
    }
    return strokes.sort((a,b)=>Number(b[7]>0)-Number(a[7]>0) || b[6]-a[6]).slice(0,16);
  }
  function dronePhase(){return playing && audio && audio.state!=='closed' && volume>0 ? audio.currentTime : 0;}
  function instrumentAssignments(){
    const profile=ensemble || {texture:.4,energy:.4,brightness:.4,tension:.4};
    return sources.map(source=>({type:source.type,axisKind:source.axisKind,x:source.x,y:source.y,family:chooseSoundFamily(source,profile,instrumentSet)}));
  }
  return {update,start,pause,stop,settings,draw,level,visualLevel,drawContours,dronePhase,latestVisualEvent,inkDrops,inkBrushStrokes,inkCircleWaves,waitForWatercolorPalette,watercolorPaletteProgress,instrumentAssignments};
}
