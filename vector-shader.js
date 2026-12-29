// Color adaptation of the supplied multiplicative lineAOv2 field.
function createVectorShader(canvas) {
  // Comparison runs use independent streams so late detectors cannot shift the palette.
  const seed=new URLSearchParams(location.search).get('seed');
  function stream(label) {
    if(seed===null) return Math.random;
    let state=2166136261;
    for(const c of seed+':'+label) state=Math.imul(state^c.charCodeAt(0),16777619);
    return () => {
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      return state/4294967296;
    };
  }
  let random=stream('elements'), runImage, variation=0;
  let metadata=new WeakMap();
  const boxSides=new WeakMap();
  function sidesFor(box) {
    let sides=boxSides.get(box);
    if(!sides) { sides=Array.from({length:4},()=>({})); boxSides.set(box,sides); }
    return sides;
  }
  function dataFor(element) {
    let data=metadata.get(element);
    if(!data){data={temperatureRank:random(),toneRank:random(),colors:{}};metadata.set(element,data);}
    return data;
  }
  function assignGroups(elements,shares,rank) {
    const result=new Map(),n=elements.length,total=shares.reduce((a,b)=>a+b,0)||1;
    const exact=shares.map(v=>Math.max(0,v)/total*n),counts=exact.map(Math.floor);
    const order=exact.map((v,i)=>({i,fraction:v-counts[i]})).sort((a,b)=>b.fraction-a.fraction);
    const remaining=n-counts.reduce((a,b)=>a+b,0);
    for(let i=0;i<remaining;i++) counts[order[i].i]++;
    const sorted=[...elements].sort((a,b)=>dataFor(a)[rank]-dataFor(b)[rank]);
    let offset=0;for(let group=0;group<counts.length;group++) for(let i=0;i<counts[group];i++) result.set(sorted[offset++],group);
    return result;
  }
  let paletteDiagnostics=null,paletteIndex=0,rankedPalettes=[];
  let paletteImage, randomPalette, elementColors=new WeakMap(), elementIndex=0;
  let deepLightSettings=new Map();
  let structurePaletteCache=null,structurePaletteImage=null,structureDiagnostics=null,structureLightSettings=new Map();
  let textureImageId, structureTextureSeed;
  let inkEventImage,inkEvent=null,inkEventCount=0,inkDrift=[0,0],inkTarget=[0,0],inkDriftTick=0;
  let paletteTransition=null, displayedStructurePalette=null;
  const paletteTransitionDuration=1400;
  // Pigment-only palettes inspired by the supplied Kandinsky and Miró references.
  const watercolorPalettes=[
    ['#e8b72e','#db5340','#286ca5','#9960a4','#6d8d7b','#d47c46'],
    ['#e7bd1b','#d94129','#3b93aa','#168166','#cf7832','#8fa06b'],
    ['#e4b740','#c44f46','#5689bd','#a87ab3','#6e9f94','#db9660'],
    ['#f0c731','#d5523a','#4187a0','#28846b','#bc6b45','#849eb6']
  ];
  // Approximate Itten's twelve RYB wheel positions with display HSV angles.
  // Six wheel steps pair red/green, orange/blue and yellow/violet.
  const wheelHues=[0,15,30,45,60,90,120,170,240,265,285,325,360];
  function structurePalette(imageId,diagnostics){
    const random=stream('structurePalette:'+variation);
    if(!structurePaletteCache || structurePaletteImage!==imageId || structureDiagnostics!==diagnostics){
      if(structurePaletteImage!==imageId || structureDiagnostics!==diagnostics)structureLightSettings=new Map();
      structurePaletteImage=imageId;structureDiagnostics=diagnostics;
      // Independent color compositions inspired by complementary, split
      // complementary and triadic relationships on the approximate RYB wheel.
      const base=random()*12, side=random()<.5 ? -1 : 1;
      const schemes=[
        [0,1.4,-1.6,6,3.0,-3.3],
        [0,2.4,-2.0,5.3,3.7,-3.5],
        [0,3.4,-3.5,6.1,1.8,-1.8]
      ];
      const offsets=schemes[Math.floor(random()*schemes.length)];
      const sats=[.64,.78,.72,.88,.70,.60];
      const values=[.42,.91,.76,.98,.86,.63];
      const roles=offsets.map((offset,i)=>[offset*side+(i ? (random()-.5)*.32 : 0),sats[i],values[i]]);
      const entries=roles.map(([offset,chroma,lightness])=>{
        const position=(base+offset+24)%12, sector=Math.floor(position);
        const hue=(wheelHues[sector]+(position-sector)*(wheelHues[sector+1]-wheelHues[sector]))/60;
        const value=lightness;
        const channel=phase=>{const k=(phase+hue)%6;return value*(1-chroma*Math.max(0,Math.min(k,4-k,1)));};
        return {rgb:[channel(5),channel(3),channel(1)]};
      });
      structurePaletteCache={entries};
    }
    if(paletteTransition && paletteTransition.imageId!==imageId) paletteTransition=null;
    if(paletteTransition){
      const t=Math.min(1,(performance.now()-paletteTransition.start)/paletteTransitionDuration);
      const ease=t*t*(3-2*t);
      displayedStructurePalette={entries:structurePaletteCache.entries.map((entry,i)=>({rgb:entry.rgb.map((channel,j)=>paletteTransition.from.entries[i].rgb[j]*(1-ease)+channel*ease)}))};
      if(t>=1)paletteTransition=null;
    } else displayedStructurePalette=structurePaletteCache;
    return displayedStructurePalette;
  }
  function deepSettings(key,isStructure=false) {
    const cache=isStructure ? structureLightSettings : deepLightSettings;
    if(!cache.has(key)){
      const random=stream("light:"+key);
      cache.set(key,[.42+random()*.48,.7+random()*1.8,.65+random()*.7]);
    }
    return cache.get(key);
  }
  function combinedPalette(imageId) {
    const random=stream('combinedPalette:'+variation);
    if(!randomPalette || imageId!==paletteImage) {
      paletteImage=imageId;
      const base=random()*6;
      // A split-analogous family keeps neighboring mixtures chromatic.
      const offsets=[0,.7,1.45,2.25];
      const values=[.80,.95,.86,1.0];
      randomPalette={textureSeed:random()*1000,entries:offsets.map((offset,index)=>{
        const hue=(base+offset)%6, saturation=[.78,.82,.76,.88][index], value=values[index];
        const channel=phase=>{
          const k=(phase+hue)%6;
          return value*(1-saturation*Math.max(0,Math.min(k,4-k,1)));
        };
        return {rgb:[channel(5),channel(3),channel(1)]};
      })};
      elementColors=new WeakMap();
      deepLightSettings=new Map();
      elementIndex=0;
    }
    return randomPalette;
  }
  function combinedColor(element,isPoint) {
    if(!elementColors.has(element)) {
      const index=isPoint ? 3 : (elementIndex++ % 3);
      elementColors.set(element,randomPalette.entries[index].rgb);
    }
    return elementColors.get(element);
  }
  // Временный независимый случайный набор для проверки Equation.
  let equationPalette, equationImage, equationColors=new WeakMap();
  function equationRandomColor() {
    const hue=random()*6, saturation=random(), value=random();
    const channel=phase=>{
      const k=(phase+hue)%6;
      return value*(1-saturation*Math.max(0,Math.min(k,4-k,1)));
    };
    return [channel(5),channel(3),channel(1)];
  }
  function equationRandomPalette(imageId) {
    if(!equationPalette || equationImage!==imageId) {
      equationImage=imageId;
      equationPalette={phase:random(),entries:Array.from({length:4},()=>({rgb:equationRandomColor()}))};
      equationColors=new WeakMap();
    }
    return equationPalette;
  }
  function describe(hex) {
    const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255), [r,g,b]=rgb;
    const max=Math.max(...rgb),min=Math.min(...rgb),delta=max-min,saturation=max?delta/max:0;
    let hue=0;if(delta) hue=((max===r?(g-b)/delta:max===g?2+(b-r)/delta:4+(r-g)/delta)*60+360)%360;
    const temperature=saturation<.12 || max*255<20?2:Math.cos((hue-30)*Math.PI/180)>=0?0:1;
    const luminance=(.2126*r+.7152*g+.0722*b)*255;
    return {rgb,temperature,tone:luminance<85?0:luminance<170?1:2,saturation};
  }
  function selectPalette(diagnostics) {
    if(paletteDiagnostics!==diagnostics || !rankedPalettes.length) {
      paletteDiagnostics=diagnostics;paletteIndex=0;metadata=new WeakMap();
      const targetT=diagnostics?.temperatures || [1/3,1/3,1/3],targetL=diagnostics?.tones || [1/3,1/3,1/3];
      rankedPalettes=paletteVault.map(palette=>{
        const entries=palette.colors.map(describe),temps=[0,0,0],tones=[0,0,0];
        for(const item of entries){temps[item.temperature]+=.25;tones[item.tone]+=.25;}
        const tempError=temps.reduce((v,x,i)=>v+Math.abs(x-targetT[i]),0);
        const toneError=tones.reduce((v,x,i)=>v+Math.abs(x-targetL[i]),0);
        const saturation=entries.reduce((sum,entry)=>sum+entry.saturation,0)/entries.length;
        const saturationError=Math.abs(saturation-(diagnostics?.saturation ?? saturation));
        return {name:palette.name,entries,temps,tones,saturation,score:tempError+toneError*.8+saturationError*.5};
      }).sort((a,b)=>a.score-b.score);
    }
    const base=rankedPalettes[paletteIndex];
    const companions=rankedPalettes.filter(p=>p!==base).map(p=>({palette:p,distance:p.temps.reduce((v,x,i)=>v+Math.abs(x-base.temps[i]),0)+p.tones.reduce((v,x,i)=>v+Math.abs(x-base.tones[i])*.8,0)+Math.abs(p.saturation-base.saturation)*.5+p.score*.25})).sort((a,b)=>a.distance-b.distance).slice(0,2).map(p=>p.palette);
    return {name:[base,...companions].map(p=>p.name).join(' · '),entries:[base,...companions].flatMap(p=>p.entries)};
  }
  function colorFor(element,temperature,tone,diagnostics,palette) {
    const meta=dataFor(element), key=palette.name+':'+temperature+':'+tone;
    if(meta.colors[key]) return meta.colors[key];
    const candidates=palette.entries.map((entry,i)=>({entry,score:(entry.temperature===temperature?0:1)+(entry.tone===tone?0:.6)+((meta.temperatureRank*(i+1)*1.618)%1)*.3}));
    candidates.sort((a,b)=>a.score-b.score);
    return meta.colors[key]=candidates[0].entry.rgb;
  }
  const gl=canvas.getContext('webgl',{alpha:false,preserveDrawingBuffer:true});
  if(!gl) return null;
  const compile=(type,source)=>{const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){console.error(gl.getShaderInfoLog(shader));gl.deleteShader(shader);return null;}return shader;};
  const sourceFor=stage=>'#define '+stage+'\n'+vectorShaderSource;
  const vertex=compile(gl.VERTEX_SHADER,sourceFor('VERTEX'));
  function makeProgram(fragment) {
    const fs=compile(gl.FRAGMENT_SHADER,fragment);if(!vertex || !fs) return null;
    const program=gl.createProgram();gl.attachShader(program,vertex);gl.attachShader(program,fs);gl.linkProgram(program);gl.deleteShader(fs);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){console.error(gl.getProgramInfoLog(program));gl.deleteProgram(program);return null;}return program;
  }
  const equationSource=stage=>'#define '+stage+'\n'+equationShaderSource;
  const equationSpace=makeProgram(equationSource('SPACE'));
  const deepProgram=makeProgram(deepShaderSource);
  const lightProgram=makeProgram(sourceFor('LIGHT'));
  const combinedProgram=makeProgram(sourceFor('COMBINED'));
  const toneProgram=makeProgram(sourceFor('TONE'));
  const sampleProgram=makeProgram(sourceFor('SAMPLE'));
  const spaceProgram=makeProgram(sourceFor('SPACE'));
  const fluidDisplay=makeProgram(`
    precision highp float;
    uniform sampler2D image;
    uniform vec2 resolution;
    uniform sampler2D settled;
    uniform float textureStrength;
    uniform vec2 fluidSize;
    uniform float exportQuality;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){
      vec2 i=floor(p),f=fract(p);
      f=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                 mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
    }
    float cubicWeight(float x){
      x=abs(x);
      if(x<1.0) return (4.0-6.0*x*x+3.0*x*x*x)/6.0;
      if(x<2.0) return pow(2.0-x,3.0)/6.0;
      return 0.0;
    }
    vec3 smoothPigment(sampler2D layer,vec2 uv){
      vec2 pos=uv*fluidSize-.5, base=floor(pos), f=fract(pos);
      vec3 color=vec3(0.0);
      for(int y=-1;y<=2;y++) for(int x=-1;x<=2;x++){
        vec2 offset=vec2(float(x),float(y));
        color+=texture2D(layer,(base+offset+.5)/fluidSize).rgb
          *cubicWeight(offset.x-f.x)*cubicWeight(offset.y-f.y);
      }
      return color;
    }
    void main(){
      vec2 uv=vec2(gl_FragCoord.x,resolution.y-gl_FragCoord.y)/resolution;
      vec3 wet=exportQuality>.5 ? smoothPigment(image,uv) : texture2D(image,uv).rgb;
      vec3 dry=exportQuality>.5 ? smoothPigment(settled,uv) : texture2D(settled,uv).rgb;
      vec3 c=clamp(wet-dry,0.0,1.0);
      // Stationary paper fibres. More pigment collects in the tooth as it dries.
      vec2 p=uv*resolution/min(resolution.x,resolution.y);
      vec2 q=mat2(.8,.6,-.6,.8)*p;
      float tooth=noise(q*590.0+noise(p*113.0))-.5;
      float fibre=noise(p*vec2(910.0,790.0)+17.0)-.5;
      vec3 share=dry/max(vec3(.04),1.0-c);
      vec3 density=exp(textureStrength*(.09*tooth+.06*fibre+share*(.19*tooth+.11*fibre)));
      c=pow(c,density);
      vec3 srgb=mix(12.92*c,1.055*pow(max(c,0.0),vec3(1.0/2.4))-.055,step(vec3(.0031308),c));
      if(exportQuality>.5) srgb=clamp(srgb+(hash(gl_FragCoord.xy)-.5)/255.0,0.0,1.0);
      gl_FragColor=vec4(srgb,1.0);
    }`);
  const grainProgram=makeProgram(`
    precision highp float;
    uniform sampler2D baseImage;
    uniform vec2 outputResolution;
    uniform float textureSeed;
    float hash2(vec2 cell){return fract(sin(dot(cell,vec2(127.1,311.7))+textureSeed*17.0)*43758.5453);}
    void main(){
      vec4 base=texture2D(baseImage,gl_FragCoord.xy/outputResolution);
      vec3 color=base.rgb;
      vec2 pixel=floor(gl_FragCoord.xy);
      float grainL=hash2(pixel+vec2(17.0,29.0))-.5;
      vec3 chroma=vec3(hash2(pixel+vec2(83.0,11.0)),hash2(pixel+vec2(37.0,71.0)),hash2(pixel+vec2(59.0,113.0)))-.5;
      float strength=.65+.35*(1.0-abs(2.0*dot(color,vec3(.2126,.7152,.0722))-1.0));
      color=clamp(color+base.a*1.2*(strength*(vec3(grainL*.024)+chroma*.018)+vec3((hash2(pixel)-.5)*.012)),0.0,1.0);
      gl_FragColor=vec4(color,1.0);
    }`);
  const inkSmudgeProgram=makeProgram(`
    precision highp float;
    uniform sampler2D baseImage, field, history, surface;
    uniform vec2 resolution;
    uniform vec2 fading; uniform float inkFlow;
    uniform float amount, depth, time, retention, surfaceDepth, deltaTime, quantizeFrame;
    uniform vec4 circleWaves[16],circleWaveTiming[16]; uniform float circleWaveCount;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
    // An uneven water front carries a narrow sediment line on the dry bank.
    float inkPool(vec2 q,vec2 seed,float spread){
      float angle=6.28318*hash(seed);
      vec2 axis=vec2(cos(angle),sin(angle));
      vec2 p=vec2(dot(q,axis),dot(q,vec2(-axis.y,axis.x)));
      float stretch=mix(.92,1.38,hash(seed+9.0));
      p*=vec2(1.0/stretch,stretch);
      float stain=noise(p*1.35+seed);
      float wet=smoothstep(-.55,.84,p.x+.6*(stain-.5));
      p.y+=p.x*p.x*(hash(seed+5.0)-.5)*.63;
      float tooth=noise(p*vec2(3.0,24.0)+seed+31.0);
      float edge=.42*(stain-.5)+.11*(noise(p*4.1+seed)-.5);
      edge-=wet*.21*smoothstep(.51,.91,tooth);
      float dist=length(p)+edge;
      float front=.64+.29*spread;
      float softness=.085+wet*.355;
      float body=1.0-smoothstep(front-softness,front+.55*softness,dist);
      float rim=1.0-smoothstep(.01,.08,abs(dist-front+.045));
      float load=.36+.47*(1.0-smoothstep(.06,.96,length(p+vec2(.36,.08))));
      float bleed=1.0-smoothstep(front-.12,front+.34,dist);
      return body*load*(.86+.24*stain)+.145*rim*(1.0-wet)+.16*wet*bleed;
    }
    // Project onto the unsigned fibre axis using its double-angle tensor.
    // Near a reversal the projection passes through zero instead of flipping.
    vec2 fibreFlow(vec2 at){
      vec2 f=(texture2D(field,at).rg*255.0-128.0)/127.0;
      vec2 t=(texture2D(surface,at).ba*255.0-128.0)/127.0;
      float coherence=length(t);
      vec2 projected=-.5*(coherence*f+vec2(t.x*f.x+t.y*f.y,t.y*f.x-t.x*f.y));
      float scale=max(.035,length(f)) * max(.04,coherence);
      return vec2(projected.x,-projected.y)/max(length(projected),.48*scale)
             *sqrt(min(1.0,coherence));
    }
    void main(){
      vec2 uv=gl_FragCoord.xy/resolution;
      vec2 fieldUV=vec2(uv.x,1.0-uv.y);
      vec2 force=(texture2D(field,fieldUV).rg*255.0-128.0)/127.0;
      float strength=clamp(length(force)*depth,0.0,1.0);
      vec2 direction=-vec2(force.x,-force.y)/max(length(force),.0001);
      vec2 pos=uv*resolution/min(resolution.x,resolution.y);
      // Sparse, independent finger-sized strokes. Each event fades in and out
      // before a new set of positions is chosen, with no full-frame blur.
      vec2 cell=floor(pos*3.2);
      vec2 px=1.0/resolution;
      vec2 span=px*max(2.0,.008*min(resolution.x,resolution.y));
      vec2 leftFlow=fibreFlow(fieldUV-vec2(span.x,0.0));
      vec2 rightFlow=fibreFlow(fieldUV+vec2(span.x,0.0));
      vec2 upFlow=fibreFlow(fieldUV-vec2(0.0,span.y));
      vec2 downFlow=fibreFlow(fieldUV+vec2(0.0,span.y));
      vec2 flow=(4.0*fibreFlow(fieldUV)+leftFlow+rightFlow+upFlow+downFlow)*.125;
      float seam=smoothstep(.22,1.05,max(length(leftFlow-rightFlow),length(upFlow-downFlow)))
                 *clamp(surfaceDepth*2.0,0.0,1.0);
      float alignment=dot(flow,flow);
      vec2 textureAxis=flow/max(length(flow),.0001);
      float mask=0.0, bestWeight=0.0, progress=0.0, fade=0.0, distanceFromCenter=0.0, distanceAlong=0.0, lateralDistance=0.0;
      for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
        vec2 id=cell+vec2(float(x),float(y));
        // Each cell has its own clock, duration and phase; no global reset.
        float duration=mix(3.8,6.2,hash(id+71.0));
        float clock=time/duration+hash(id+13.0);
        float epoch=floor(clock),phase=fract(clock);
        float localFade=smoothstep(0.0,.12,phase)*(1.0-smoothstep(.76,1.0,phase));
        float localProgress=clamp(phase/.9,0.0,1.0);
        float seed=hash(id+epoch*37.17);
        vec2 center=(id+vec2(hash(id+epoch*19.3+3.0),hash(id+epoch*31.7+17.0)))/3.2;
        vec2 delta=pos-center;
        vec2 axis=direction;
        vec2 normal=vec2(-axis.y,axis.x);
        float along=dot(delta,axis), across=dot(delta,normal);
        float lengthStroke=.10+.12*hash(id+epoch*11.0+5.0);
        float widthStroke=.018+.035*hash(id+epoch*13.0+9.0);
        // The stroke starts narrow and opens in its direction of travel.
        float forward=clamp(.5+.5*along/lengthStroke,0.0,1.0);
        float spreadingWidth=widthStroke*mix(.38,3.8,forward);
        float shape=exp(-pow(along/lengthStroke,4.0)-pow(across/spreadingWidth,2.0)*2.0);
        float candidate=shape*step(.45,seed);
        float weight=candidate*localFade;
        if(weight>bestWeight){
          bestWeight=weight;mask=candidate;progress=localProgress;fade=localFade;
          distanceFromCenter=clamp(length(delta)/lengthStroke,0.0,1.0);
          distanceAlong=forward;
          lateralDistance=across;
        }
      }
      float motion=progress*smoothstep(.015,.18,strength)*mask;
      float textureInfluence=smoothstep(.05,.9,distanceFromCenter)*alignment*surfaceDepth;
      vec2 blended=mix(direction,textureAxis,textureInfluence);
      vec2 smearDirection=blended/max(length(blended),.0001);
      vec2 displacement=smearDirection*min(resolution.x,resolution.y)/resolution*motion*.055*inkFlow;
      // Backward sampling moves every pixel in the stroke, retaining texture
      // and hard edges instead of averaging the stroke into a blurred line.
      vec2 normal=vec2(-direction.y,direction.x);
      // Inverse-map the diverging stroke back towards its narrow origin.
      // This spreads pigment sideways instead of merely widening a mask.
      float opening=smoothstep(.15,.95,distanceAlong)*mask*progress*smoothstep(.01,.12,amount);
      vec2 sideways=normal*lateralDistance*(1.0-1.0/(1.0+opening*2.5*inkFlow));
      vec2 source=clamp(uv-displacement-sideways*min(resolution.x,resolution.y)/resolution,vec2(0.0),vec2(1.0));
      vec4 baseSample=texture2D(baseImage,uv);
      vec3 base=baseSample.rgb;
      vec3 moved=texture2D(baseImage,source).rgb;
      float visibility=fade*smoothstep(.01,.12,amount)*(1.0-.55*smoothstep(.1,1.0,distanceAlong));
      vec3 current=1.0-mix(base,moved,visibility);
      vec2 aspect=resolution/min(resolution.x,resolution.y);
      float circleInk=0.0;
      for(int i=0;i<16;i++){
        if(float(i)>=circleWaveCount)break;
        vec4 wave=circleWaves[i], timing=circleWaveTiming[i];
        float age=wave.z,duration=max(.01,timing.x),attack=max(.05,timing.y);
        vec2 local=(fieldUV-wave.xy)*aspect/max(wave.w,.001);
        // Integrate a short deposit once, then let the flow carry all of it.
        float release=min(duration,clamp(attack+.24,.25,.65));
        float dose=smoothstep(0.0,release,age)-retention*smoothstep(0.0,release,age-deltaTime);
        if(dose<=0.0)continue;
        vec2 q=local/1.85;
        if(dot(q,q)>4.84)continue;
        vec2 seed=wave.xy*113.0+timing.z*.17;
        float spread=smoothstep(0.0,release*.56,age);
        circleInk+=inkPool(q,seed,spread)*dose*1.48;
      }


      // Uneven wicking breaks up the advancing front along the paper fibres.
      float wick=.55+.9*noise(pos*27.0+19.0);
      vec2 drift=flow*min(resolution.x,resolution.y)/resolution*deltaTime*.036*inkFlow*wick*surfaceDepth*float(time>0.0);
      // History advances by a small time-scaled step, not the full visual offset on every frame.
      vec2 historyShift=(displacement*.65+sideways*min(resolution.x,resolution.y)/resolution*.65)*deltaTime*fade*smoothstep(.01,.12,amount);
      // Brush coordinates start at the top of the image; history UVs start below.
      vec2 push=(baseSample.ba*255.0-128.0)/127.0;
      vec2 brushShift=push*abs(push)*vec2(.08,-.08)*min(resolution.x,resolution.y)/resolution*inkFlow;
      // Both portions follow the paper flow; only part follows the brush.
      vec2 trailSource=uv-historyShift-drift;
      const float pickup=.42;
      vec3 old=mix(texture2D(history,trailSource).rgb,
                   texture2D(history,trailSource-brushShift).rgb,pickup);
      // Diffuse wet ink, not graphite, even where the texture axis is weak.
      // At a divide sample across the destination, not just upstream.
      vec2 centre=mix(trailSource,uv,seam)-pickup*brushShift;
      // Soften diluted edges in history without blurring the fresh deposit.
      float diluted=smoothstep(.18,.70,old.r);
      vec2 reach=px*(1.0+.65*diluted)+span*.65*seam;
      float nearby=texture2D(history,centre+vec2(reach.x,0.0)).r
                  +texture2D(history,centre-vec2(reach.x,0.0)).r
                  +texture2D(history,centre+vec2(0.0,reach.y)).r
                  +texture2D(history,centre-vec2(0.0,reach.y)).r;
      old.r=mix(old.r,nearby*.25,1.0-exp(-deltaTime*inkFlow*(7.0+5.0*diluted+18.0*seam)));
      // Thin residue dries faster than dense fresh ink, preventing a broad
      // gray film from accumulating while keeping dark expressive marks.
      float faintHistory=smoothstep(.65,.95,old.r);
      float density=smoothstep(.18,.82,1.0-old.r);
      vec2 rates=vec2(mix(.32,.065,density)+1.4*faintHistory,1.55)*fading;
      vec2 decay=retention*exp(-deltaTime*rates);
      // A sustained source is not a new coat on every frame.
      vec2 nextTone=min(current.rg,mix(vec2(1.0),old.rg,decay));
      nextTone.r*=exp(-circleInk);
      // Let stochastic rounding clear pale washes without a white cutoff.
      float jitter=hash(floor(gl_FragCoord.xy)+vec2(quantizeFrame*13.1,quantizeFrame*7.7));
      vec2 quantized=floor(clamp(nextTone,0.0,1.0)*255.0+jitter)/255.0;
      gl_FragColor=vec4(quantized,1.0,1.0);
    }`);
  const inkCopyProgram=makeProgram(`
    precision highp float;
    uniform sampler2D image; uniform vec2 resolution; uniform float pixelScale, paperGrain; uniform vec3 inkColor;
    float paperHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float paperNoise(vec2 p){
      vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
      return mix(mix(paperHash(i),paperHash(i+vec2(1.,0.)),f.x),mix(paperHash(i+vec2(0.,1.)),paperHash(i+1.),f.x),f.y);
    }
    void main(){
      vec2 uv=gl_FragCoord.xy/resolution;
      vec2 layers=texture2D(image,uv).rg;
      // Independent ink and graphite transmit light through both layers.
      float tone=layers.r*layers.g;
      vec2 pixel=gl_FragCoord.xy/max(pixelScale,.001);
      float fiber=paperNoise(vec2(pixel.x*.34,pixel.y*.65)+19.0)-.5;
      float grain=paperNoise(pixel*.85+43.0)-.5;
      float pores=paperNoise(pixel*.14+71.0)-.5;
      // Paper is present in pale washes; dark pools stay dense and whites clean.
      float wash=smoothstep(.08,.42,tone)*(1.0-smoothstep(.94,1.0,tone));
      float paper=.004*(grain+fiber*.5);
      float granulation=wash*(fiber*.075+grain*.04+pores*.035);
      float shade=clamp(tone+paperGrain*(paper+granulation),0.0,1.0);
      gl_FragColor=vec4(mix(inkColor,vec3(1.0),shade),1.0);
    }`);
  const inkHistory=[gl.createTexture(),gl.createTexture()], inkHistoryFB=[gl.createFramebuffer(),gl.createFramebuffer()];
  let inkHistoryIndex=0,inkHistoryWidth=0,inkHistoryHeight=0,inkHistoryImage=null,inkLastTick=0,inkWasPlaying=false,inkFrame=0,inkColorIndex=-1;
  const inkColors=[[.035,.052,.095],[.09,.048,.036],[.045,.075,.057],[.07,.045,.075],[.10,.075,.045]];
  const inkRandom=stream('ink');
  function pickInk(){
    const count=inkColors.length;
    if(inkColorIndex<0)return Math.floor(inkRandom()*count);
    return (inkColorIndex+1+Math.floor(inkRandom()*(count-1)))%count;
  }
  let inkTransition=null;
  function currentInkColor(){
    if(!inkTransition)return inkColors[inkColorIndex];
    const t=Math.min(1,(performance.now()-inkTransition.start)/paletteTransitionDuration),ease=t*t*(3-2*t);
    const color=inkTransition.from.map((v,i)=>v+(inkColors[inkColorIndex][i]-v)*ease);
    if(t>=1)inkTransition=null;
    return color;
  }
  const grainFramebuffer=gl.createFramebuffer(),grainTexture=gl.createTexture();
  let grainWidth=0,grainHeight=0;
  const fluid=createWatercolorFluid(), fluidTexture=gl.createTexture();
  const sedimentTexture=gl.createTexture();
  if(vertex) gl.deleteShader(vertex);
  if(!inkCopyProgram || !inkSmudgeProgram || !grainProgram || !fluidDisplay || !equationSpace || !deepProgram || !combinedProgram || !lightProgram || !toneProgram || !sampleProgram || !spaceProgram) return null;
  const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const locations=(program,names)=>Object.fromEntries(names.map(name=>[name,gl.getUniformLocation(program,name)]));
  const soundShapesTexture=gl.createTexture();
  const soundShapesCanvas=document.createElement('canvas');
  const soundShapesContext=soundShapesCanvas.getContext('2d');
  const lineMotionCanvas=document.createElement('canvas');
  const lineMotionContext=lineMotionCanvas.getContext('2d');
  const linePaintCanvas=document.createElement('canvas');
  const linePaintContext=linePaintCanvas.getContext('2d');
  const linePaintTexture=gl.createTexture();
  const lineEraserCanvas=document.createElement('canvas');
  const lineEraserContext=lineEraserCanvas.getContext('2d');
  const eraserCanvas=document.createElement('canvas');
  const eraserContext=eraserCanvas.getContext('2d');
  const boxShapesCanvas=document.createElement('canvas');
  const boxShapesContext=boxShapesCanvas.getContext('2d');
  const boxShapesTexture=gl.createTexture();
  const faceShapesCanvas=document.createElement('canvas');
  const faceShapesContext=faceShapesCanvas.getContext('2d');
  const faceShapesTexture=gl.createTexture();
  const uDefault=locations(lightProgram,['pencilAngle','pencilSpacing','pencilLength','pencilCurve','pencilEdgeNoise','pencilEdgeSoftness','pencilDensity','pencilMode','pencilPixelRatio','boxShadow','resolution','shape','color','intensity','falloffDist','bidpScale','falloffCurve','pixelRatio','isPoint','pointRadius','flowMode']);
  const compositeDefault=locations(combinedProgram,['pencilVisible','shadowLevel','classicMix','attentionGain','resolution','lightBuffer','flowBuffer','gazeCount','gaze0','gaze1','gaze2']);
  const tone=locations(toneProgram,['resolution','exposure','lightBuffer','background','vibrance','ambient0','ambient1','ambient2','ambient3','temperatureShares','toneShares','gaze0','gaze1','gaze2','gazeCount','flowMode']);
  const sample=locations(sampleProgram,['lightBuffer','background','ambient0','ambient1','ambient2','ambient3','temperatureShares','flowMode']);
  const spaceDefault=locations(spaceProgram,['pencilAngle','pencilSpacing','pencilLength','pencilCurve','pencilEdgeNoise','pencilEdgeSoftness','pencilDensity','pencilMode','pencilPixelRatio','shapeCircles[0]','shapeBoxes[0]','circleCount','boxCount','maskPower','resolution','palette0','palette1','palette2','palette3','anchors[0]','anchorCount','boundaries[0]','boundaryCount','exposure','vibrance','gaze0','gaze1','gaze2','gazeCount','edgeCharacter','combinedMode']);
  const equationSpaceUniforms=locations(equationSpace,[...Object.keys(spaceDefault),'sources','sourceCount','sourceTextureWidth','palettePhase','falloffDist','bidpScale','falloffCurve','pixelRatio','intensity']);
  const deepUniforms=locations(deepProgram,[...Object.keys(spaceDefault),'palette4','palette5','artStyle','grainPost','colorSeparation','colorDensity','sources','sourceCount','lightSourceCount','sourceTextureWidth','falloffDist','bidpScale','falloffCurve','pixelRatio','intensity','shadowLevel','classicMix','attentionGain','textureSeed','inkCompositionShift','inkDrops[0]','inkDropCount','inkStrokes[0]','inkStrokeTimes[0]','inkSweepEnds[0]','inkStrokeCount','inkStep','detailLevel','structureMap','compositionField','compositionDepth','structureTone','surfaceField','surfaceDepth','tonalField','tonalDepth','edgeField','boundaryDepth','chromaField','chromaDepth','quietField','quietDepth','structureEnabled','soundLevel','soundActive','droneTime','boundaryTexture','boundaryTextureWidth','relations[0]','relationParams[0]','relationColorsA[0]','relationColorsB[0]','relationCount']);
  const floatTexture=gl.getExtension('OES_texture_float'), floatBuffer=gl.getExtension('WEBGL_color_buffer_float'), floatBlend=gl.getExtension('EXT_float_blend');
  const type=floatTexture && floatBuffer && floatBlend ? gl.FLOAT : gl.UNSIGNED_BYTE;
  const equationTexture=gl.createTexture(),boundaryTexture=gl.createTexture();
  // Unit 1 is free in Deep; the separate composite pass rebinds its flow buffer.
  const quietTexture=gl.createTexture();let uploadedQuiet=null;
  const chromaTexture=gl.createTexture();let uploadedChroma=null;
  const edgeTexture=gl.createTexture();let uploadedEdges=null;
  const tonalTexture=gl.createTexture();let uploadedField=null;
  // Keep only regional tendencies. BA stores vectors on surface/chroma;
  // tonal RGB is already masked by visibility. In both cases,
  // average all four channels independently before bilinear reconstruction.
  function uploadTextureGuide(data,width,height,limit=24){
    const scale=Math.min(1,limit/Math.max(width,height));
    const w=data ? Math.max(1,Math.round(width*scale)) : 1;
    const h=data ? Math.max(1,Math.round(height*scale)) : 1;
    const guide=new Uint8Array(w*h*4);
    if(!data) guide.set([0,0,128,128]);
    else for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const left=Math.floor(x*width/w),right=Math.floor((x+1)*width/w);
      const top=Math.floor(y*height/h),bottom=Math.floor((y+1)*height/h);
      const sum=[0,0,0,0];
      for(let j=top;j<bottom;j++) for(let i=left;i<right;i++){
        const offset=4*(j*width+i);
        for(let c=0;c<4;c++) sum[c]+=data[offset+c];
      }
      const count=(right-left)*(bottom-top);
      for(let c=0;c<4;c++) guide[4*(y*w+x)+c]=Math.round(sum[c]/count);
    }
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,guide);
  }
  const compositionTexture=gl.createTexture(),surfaceTexture=gl.createTexture();let uploadedComposition=null,uploadedSurface=null;
  const framebuffer=gl.createFramebuffer(), texture=gl.createTexture();let bufferWidth=0,bufferHeight=0;
  const flowFramebuffer=gl.createFramebuffer(),flowTexture=gl.createTexture();
  let flowWidth=0,flowHeight=0;
  const sampleFramebuffer=gl.createFramebuffer(),sampleTexture=gl.createTexture(),samplePixels=new Uint8Array(32*32*4);
  gl.bindTexture(gl.TEXTURE_2D,sampleTexture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,32,32,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.bindFramebuffer(gl.FRAMEBUFFER,sampleFramebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,sampleTexture,0);
  function bindPosition(program) {const position=gl.getAttribLocation(program,'position');gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);}
  function setPencilUniforms(locations,settings) {
    const p=settings.pencilSettings || {};
    gl.uniform1f(locations.pencilAngle,p.angle ?? .15);
    gl.uniform1f(locations.pencilSpacing,p.spacing ?? 1.3);
    gl.uniform1f(locations.pencilLength,p.length ?? 100);
    gl.uniform1f(locations.pencilCurve,p.curve ?? 5);
    gl.uniform1f(locations.pencilEdgeNoise,p.edge ?? 16);
    gl.uniform1f(locations.pencilEdgeSoftness,p.softness ?? 6);
    gl.uniform1f(locations.pencilDensity,p.density ?? .28);
  }
  function resize(width,height) {
    if(width===bufferWidth && height===bufferHeight) return true;
    bufferWidth=width;bufferHeight=height;
    gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,type,null);
    gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
    return gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
  }
  function presentInk(outputWidth,outputHeight,fittedWidth,grain) {
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,outputWidth,outputHeight);
    gl.useProgram(inkCopyProgram);bindPosition(inkCopyProgram);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,inkHistory[inkHistoryIndex]);
    gl.uniform1i(gl.getUniformLocation(inkCopyProgram,'image'),0);
    gl.uniform2f(gl.getUniformLocation(inkCopyProgram,'resolution'),outputWidth,outputHeight);
    gl.uniform1f(gl.getUniformLocation(inkCopyProgram,'pixelScale'),outputWidth/Math.max(1,fittedWidth));
    // Export reuses the preview's colour and paper grain.
    if(grain!==undefined){
      gl.uniform1f(gl.getUniformLocation(inkCopyProgram,'paperGrain'),grain);
      gl.uniform3fv(gl.getUniformLocation(inkCopyProgram,'inkColor'),currentInkColor());
    }
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
  return { changeInk() {const from=currentInkColor();inkColorIndex=pickInk();inkTransition={from,start:performance.now()};}, inkProgress() {return inkTransition ? Math.min(1,(performance.now()-inkTransition.start)/paletteTransitionDuration) : null;}, paletteProgress() { return paletteTransition ? Math.min(1,(performance.now()-paletteTransition.start)/paletteTransitionDuration) : null; }, randomize(version,animate=false) { if(version==='structure' && animate && displayedStructurePalette)paletteTransition={from:displayedStructurePalette,imageId:structurePaletteImage,start:performance.now()}; else paletteTransition=null; variation++; if(version==='equation') {equationPalette=null;} else if(version==='structure') {structurePaletteCache=null;} else if(version==='combined') {randomPalette=null;} else {if(rankedPalettes.length>1) paletteIndex=(paletteIndex+1)%Math.min(8,rankedPalettes.length);metadata=new WeakMap();} }, draw(result,width,height,enabled,colors,rect,settings) {
    if(seed!==null && runImage!==settings.imageId){
      runImage=settings.imageId;
      variation=0;
      random=stream('elements');
      metadata=new WeakMap();
      paletteIndex=0;
    }
    // Lumination and Watercolor previews, and all exports, render at twice the displayed CSS size.
    const aspect=(settings.sourceWidth && settings.sourceHeight) ? settings.sourceWidth/settings.sourceHeight : (width && height ? width/height : 1);
    const displayWidth=Math.max(1,rect.width || 1), displayHeight=Math.max(1,rect.height || 1);
    const fittedWidth=Math.min(displayWidth,displayHeight*aspect);
    const fittedHeight=fittedWidth/aspect;
    const renderScale=(settings.exportFullResolution || settings.artStyle===1 || (settings.version==='structure' && settings.artStyle===0)) ? 2 : 1;
    const targetWidth=Math.max(1,Math.round(fittedWidth*renderScale)), targetHeight=Math.max(1,Math.round(fittedHeight*renderScale));
    const viewportLimit=gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    const textureLimit=gl.getParameter(gl.MAX_TEXTURE_SIZE), renderLimit=gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    const fit=Math.min(1,textureLimit/targetWidth,textureLimit/targetHeight,renderLimit/targetWidth,renderLimit/targetHeight,viewportLimit[0]/targetWidth,viewportLimit[1]/targetHeight);
    if(settings.exportFullResolution && fit<1) throw new Error('The displayed image is too large to export on this device.');
    const outputWidth=Math.max(1,Math.floor(targetWidth*fit)),outputHeight=Math.max(1,Math.floor(targetHeight*fit));
    const grainPost=settings.version==='structure' && settings.artStyle===0;
    const cw=grainPost ? Math.max(1,Math.round(outputWidth/2)) : outputWidth;
    const ch=grainPost ? Math.max(1,Math.round(outputHeight/2)) : outputHeight;
    // Existing pixel-sized controls are specified in displayed CSS pixels.
    const scale=cw/Math.max(1,rect.width);
    if(fit<1) console.warn(`Color Space resolution limited by WebGL: ${cw}×${ch} (requested ${targetWidth}×${targetHeight})`);
    if(canvas.width!==outputWidth || canvas.height!==outputHeight){canvas.width=outputWidth;canvas.height=outputHeight;}
    // A 2x snapshot must not resize or advance the preview's feedback buffers.
    if(settings.exportFullResolution && settings.artStyle===2 && settings.version!=='equation'
        && inkHistoryWidth>0 && inkHistoryImage===settings.imageId){
      presentInk(outputWidth,outputHeight,fittedWidth);
      return;
    }
    // Modulate light reach and intensity gently from the actual sound output.
    const soundLevel=settings.soundVisualLevel || 0;
    if(inkColorIndex<0 || inkEventImage!==settings.imageId){
      inkColorIndex=pickInk();
      inkTransition=null;
      inkEventImage=settings.imageId;inkEvent=null;inkEventCount=0;inkDrift=[0,0];inkTarget=[0,0];inkDriftTick=0;}
    if(settings.artStyle===2 && settings.inkSoundEvent!=null && settings.inkSoundEvent!==inkEvent){
      inkEvent=settings.inkSoundEvent;inkEventCount++;
      const angle=inkEventCount*2.399963, radius=.10+.04*(inkEventCount%3);
      inkTarget=[Math.cos(angle)*radius,Math.sin(angle)*radius];
    }
    const driftNow=performance.now(),driftDt=inkDriftTick ? Math.min(.1,(driftNow-inkDriftTick)/1000) : 0;
    inkDriftTick=driftNow;
    if(settings.soundVisualActive && !settings.exportFullResolution){
      const blend=1-Math.exp(-driftDt*1.2);
      inkDrift[0]+=(inkTarget[0]-inkDrift[0])*blend;inkDrift[1]+=(inkTarget[1]-inkDrift[1])*blend;
    }

    
    const equation=settings.version==='equation';
    const combined=settings.version==='combined' || settings.version==='structure' || equation;
    const u=uDefault;
    const space=equation ? equationSpaceUniforms : combined ? deepUniforms : spaceDefault;
    const composite=compositeDefault;
    if(settings.version==='flow' || combined) {
      let structureMasses=[],structureRelations=[];
      const originalPoints=result?.points || [];
      if(settings.version==='structure' && result) {
        // Preserve every analysed segment and its position; synthetic axes remain
        // marked as such and retain their lower visual weight.
        const axes={};
        for(const name of ['vertical','horizontal','diagonal']) {
          axes[name]=enabled[name] ? (result[name] || [])
            .filter(line=>name==='vertical' || (!line.accentAxis && !line.regionAxis))
            .map(line=>({...line,weight:line.accentAxis ? .35 : line.regionAxis ? .65 : .8})) : [];
        }
        // A distributed gradient direction is evidence, not a detected line.
        // Only Structure interprets it as an abstract axis when no supported
        // diagonal segment exists; the analysis overlay remains unchanged.
        if(enabled.diagonal && !axes.diagonal.length && settings.diagnostics?.directions){
          const d=settings.diagnostics.directions,total=d.reduce((a,b)=>a+b,0);
          for(const [index,angle] of [[1,Math.PI/4],[3,-Math.PI/4]]) {
            if(total<50 || d[index]/total<.18) continue;
            const half=Math.min(width,height)*.20;
            axes.diagonal.push({x1:width*.5-Math.cos(angle)*half,y1:height*.5-Math.sin(angle)*half,x2:width*.5+Math.cos(angle)*half,y2:height*.5+Math.sin(angle)*half,weight:.28});
          }
        }
        // Rank and merge only nearby candidates, not distinct focal regions.
        const points=rankStructureFoci(result,width,height,enabled,settings.gazePeaks,settings.diagnostics);
        // Objects contribute soft masses rather than outlines or exact shapes.
        for(const name of ['faces','objects']) if(enabled[name]) for(const box of result[name] || []) {
          const x=Math.max(0,Math.min(1,box.x+box.width*.5)),y=Math.max(0,Math.min(1,box.y+box.height*.5));
          const margins=[Math.max(0,box.x),Math.max(0,1-box.x-box.width),Math.max(0,box.y),Math.max(0,1-box.y-box.height)];
          const edge=Math.max(0,Math.min(1,Math.min(...margins)*4));
          const size=Math.sqrt(Math.max(0,box.width*box.height));
          const radius=Math.min(width,height)*Math.max(.09,Math.min(.31,(.09+size*.32)*(.76+.24*edge)));
          const mass={x:x*width,y:y*height,radius,weight:name==='faces'?.54:.46,edge,kind:name,contrast:sampleStructureContrast(x*width,y*height,width,height,settings.diagnostics)};
          if(!structureMasses.some(m=>Math.hypot(m.x-mass.x,m.y-mass.y)<Math.min(m.radius,mass.radius)*.5))structureMasses.push(mass);
        }
        structureMasses=structureMasses.slice(0,8);
        const centres=[...points,...structureMasses].filter((c,i,list)=>!list.slice(0,i).some(other=>Math.hypot(c.x-other.x,c.y-other.y)<Math.min(width,height)*.10));
        structureRelations=buildMassRelations(centres,width,height,settings.diagnostics);
        const distance=Math.min(width,height)*.10;
        // Diagonal relations connect nearby centres only when the detected direction supports them.
        if(axes.diagonal.length){
          const axis=axes.diagonal[0],angle=Math.atan2(axis.y2-axis.y1,axis.x2-axis.x1),centres=[...points,...structureMasses];
          let best=null;
          for(let i=0;i<centres.length;i++)for(let j=i+1;j<centres.length;j++){
            const a=centres[i],b=centres[j],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),align=Math.abs(Math.cos(Math.atan2(dy,dx)-angle));
            if(len<distance || len>Math.hypot(width,height)*.75 || align<.78)continue;
            const score=align*(a.weight+b.weight)/Math.max(len,1);if(!best || score>best.score)best={a,b,score};
          }
          if(best){
            // The connection's orientation follows the detected family, not
            // the arbitrary angle between two focal points.
            const cx=(best.a.x+best.b.x)*.5,cy=(best.a.y+best.b.y)*.5;
            const half=Math.hypot(best.b.x-best.a.x,best.b.y-best.a.y)*.5;
            axes.diagonal.push({x1:cx-Math.cos(angle)*half,y1:cy-Math.sin(angle)*half,x2:cx+Math.cos(angle)*half,y2:cy+Math.sin(angle)*half,weight:.36,relation:true});
          }
        }
        result={...result,...axes,points};
      }
      if(settings.version==='structure') {
        (result?.points || []).forEach((point,i)=>point.colorRole=i===0 ? 3 : (i%2 ? 2 : 1));
        structureMasses.forEach((mass,i)=>mass.colorRole=i%2 ? 5 : 1);
      }
      const palette=equation ? equationRandomPalette(settings.imageId) : settings.version==='structure' ? structurePalette(settings.imageId,settings.diagnostics) : combined ? combinedPalette(settings.imageId) : selectPalette(settings.diagnostics);
      const anchors=[];
      if(enabled.points || settings.version==='structure') for(const point of result?.points || []) anchors.push([point.x/width,point.y/height]);
      for(const name of ['faces','objects']) if(settings.version!=='structure' && enabled[name]) for(const box of result?.[name] || []) anchors.push([box.x+box.width/2,box.y+box.height/2]);
      const circles=new Float32Array(24), boxes=new Float32Array(32);
      const points=(result?.points || []).slice(0,8);
      const rectangles=[...(enabled.faces ? result?.faces || [] : []),...(enabled.objects ? result?.objects || [] : [])].slice(0,8);
      points.forEach((point,i)=>circles.set([point.x/width,point.y/height,point.radius/width],i*3));
      rectangles.forEach((box,i)=>boxes.set([box.x,box.y,box.width,box.height],i*4));
      const boundaries=[];
      for(const name of ['vertical','horizontal','diagonal']) if(enabled[name]) for(const line of result?.[name] || []) {
        if(line.accentAxis || line.regionAxis) continue;
        const segment=line.supported || line;
        boundaries.push([segment.x1/width,segment.y1/height,segment.x2/width,segment.y2/height]);
      }
      const packed=new Float32Array(16);
      anchors.slice(0,8).forEach(([x,y],i)=>{packed[i*2]=x;packed[i*2+1]=y;});
      const packedBoundaries=new Float32Array(32);
      boundaries.slice(0,8).forEach((line,i)=>packedBoundaries.set(line,i*4));
      if(combined) {
        const sources=[];
        const add=(element,a,b,isPoint=false,radius=0,extent=null,isShadow=false,groupKey=null,isMass=false,visualOverride=null,clearOnly=false)=>{
          if(equation && !equationColors.has(element)) equationColors.set(element,equationRandomColor());
          let rgb=equation ? equationColors.get(element) : settings.version==='structure' ? palette.entries[isPoint ? 3 : 1].rgb : combinedColor(element,isPoint);
          if(settings.version==='structure') rgb=palette.entries[element.colorRole ?? 1].rgb;
          // Нормализованный размер найденного элемента определяет характер света.
          const size=Math.max(0,Math.min(1,extent ?? (isPoint ? radius*2 : Math.hypot((b[0]-a[0])*width,(b[1]-a[1])*height)/Math.hypot(width,height))));
          const key=groupKey || `${isPoint?'point':'line'}:${[...a,...b,radius].map(v=>v.toFixed(5)).join(':')}`;
          let [bidp,curve,distance]=equation ? [0,0,0] : deepSettings(key,settings.version==='structure');
          if(settings.version==='structure' && isPoint){
            const contrast=Math.max(0,Math.min(1,element.contrast ?? .5));
            bidp=.65;curve=.9+1.3*contrast;distance=1.15-.4*contrast;
          }
          sources.push([...a,...b,...rgb,0,isMass ? .25 : isPoint ? 1 : 0,radius,size,isShadow ? 1 : 0,...(equation ? [] : [bidp,(curve-.7)/1.8,(distance-.65)/.7,settings.version==='structure' ? (element.weight ?? .55) : 0,visualOverride ?? settings.soundVisualForSource?.(a,b,isPoint) ?? 0,clearOnly ? 1 : 0,0,0])]);
        };
        for(const [role,name] of ['vertical','horizontal','diagonal'].entries()) if(enabled[name]) for(const line of result?.[name] || []) {
          if(settings.version==='structure') line.colorRole=[1,2,4][role];
          add(line,[line.x1/width,line.y1/height],[line.x2/width,line.y2/height]);
        }
        if(enabled.points || settings.version==='structure') for(const point of result?.points || [])
          add(point,[point.x/width,point.y/height],[point.x/width,point.y/height],true,point.radius/width);
        // Include original sounding points for clearing, even when Structure has
        // replaced its displayed focal list with ranked centres.
        if(settings.artStyle===2 && enabled.points) for(const point of originalPoints){
          const a=[point.x/width,point.y/height];
          if(!(result?.points || []).some(p=>Math.hypot(p.x-point.x,p.y-point.y)<1))
            add(point,a,a,true,point.radius/width,null,false,null,false,null,true);
        }
        for(const name of ['faces','objects']) if(enabled[name]) for(const box of result?.[name] || []) {
          const center=[box.x+box.width*.5,box.y+box.height*.5];
          const boxPulse=!equation ? (settings.soundVisualForSource?.(center,center,true,[box.x,box.y,box.width,box.height]) ?? 0) : 0;
          const boxWidth=box.width*(1+boxPulse*.14),boxHeight=box.height*(1+boxPulse*.10);
          const x=center[0]-boxWidth*.5,y=center[1]-boxHeight*.5,r=center[0]+boxWidth*.5,b=center[1]+boxHeight*.5,sides=sidesFor(box);
          const extent=Math.hypot(box.width*width,box.height*height)/Math.hypot(width,height);
          const key=`${name}:${[box.x,box.y,box.width,box.height].map(v=>v.toFixed(5)).join(':')}`;
          add(sides[0],[x,y],[r,y],false,0,extent,!equation,key,false,boxPulse);add(sides[1],[r,y],[r,b],false,0,extent,!equation,key,false,boxPulse);add(sides[2],[r,b],[x,b],false,0,extent,!equation,key,false,boxPulse);add(sides[3],[x,b],[x,y],false,0,extent,!equation,key,false,boxPulse);
        }
        const texelsPerSource=equation ? 3 : 5;
        const maxSources=Math.min(4096,Math.floor(gl.getParameter(gl.MAX_TEXTURE_SIZE)/texelsPerSource));
        if(sources.length>maxSources) {console.error('Equation: too many light sources');return;}
        const sourceBytes=new Uint8Array(Math.max(1,sources.length)*texelsPerSource*4);
        sources.forEach((source,i)=>source.forEach((v,j)=>sourceBytes[i*texelsPerSource*4+j]=Math.round(Math.max(0,Math.min(1,v))*255)));
        const inkPost=settings.artStyle===2 && !equation;
        // Use elapsed wall time when frames are slow, but never count a paused interval.
        const now=performance.now(),dt=inkPost && settings.fluidPlaying && inkWasPlaying && inkLastTick ? Math.min(2,(now-inkLastTick)/1000) : 0;
        if(grainPost || inkPost){
          gl.bindTexture(gl.TEXTURE_2D,grainTexture);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
          if(grainWidth!==cw || grainHeight!==ch){gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,cw,ch,0,gl.RGBA,gl.UNSIGNED_BYTE,null);grainWidth=cw;grainHeight=ch;}
          gl.bindFramebuffer(gl.FRAMEBUFFER,grainFramebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,grainTexture,0);
          if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){console.error('Lumination: framebuffer unavailable');return;}
        }else gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        gl.viewport(0,0,cw,ch);gl.disable(gl.BLEND);
        gl.useProgram(equation ? equationSpace : deepProgram);bindPosition(equation ? equationSpace : deepProgram);
        gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,equationTexture);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,Math.max(1,sources.length)*texelsPerSource,1,0,gl.RGBA,gl.UNSIGNED_BYTE,sourceBytes);
        gl.uniform1i(space.sources,2);gl.uniform1f(space.sourceCount,sources.length);if(!equation) gl.uniform1f(space.lightSourceCount,sources.filter(source=>source[11]<.5).length);gl.uniform1f(space.sourceTextureWidth,Math.max(1,sources.length)*texelsPerSource);
        gl.uniform1f(space.palettePhase,palette.phase);
        gl.uniform2f(space.resolution,cw,ch);
        for(let i=0;i<4;i++) {const rgb=palette.entries[i].rgb;gl.uniform3fv(space['palette'+i],equation ? rgb : rgb.map(c=>c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4));}
        if(settings.version==='structure') for(let i=4;i<6;i++)gl.uniform3fv(space['palette'+i],palette.entries[i].rgb.map(c=>c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4));
        if(!equation) {
          const boundaryLimit=Math.min(4096,gl.getParameter(gl.MAX_TEXTURE_SIZE));
          if(boundaries.length>boundaryLimit){console.error(`Deep: too many boundaries (${boundaries.length}; limit ${boundaryLimit})`);return;}
          const boundaryBytes=new Uint8Array(Math.max(1,boundaries.length)*4);
          boundaries.forEach((line,i)=>line.forEach((v,j)=>{boundaryBytes[i*4+j]=Math.round(Math.max(0,Math.min(1,v))*255);}));
          gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,boundaryTexture);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,Math.max(1,boundaries.length),1,0,gl.RGBA,gl.UNSIGNED_BYTE,boundaryBytes);
          gl.uniform1i(space.boundaryTexture,5);gl.uniform1f(space.boundaryTextureWidth,Math.max(1,boundaries.length));
          if(settings.artStyle===1){
            // Canvas stores numeric linear-RGB values; the final pass encodes sRGB.
            const watercolorColors=watercolorPalettes[variation%watercolorPalettes.length].map(hex=>{
              const rgb=[1,3,5].map(offset=>parseInt(hex.slice(offset,offset+2),16)/255);
              return 'rgb('+rgb.map(value=>{
                const linear=value<=.04045 ? value/12.92 : ((value+.055)/1.055)**2.4;
                return Math.round(linear*255);
              }).join(',')+')';
            });
            if(soundShapesCanvas.width!==cw || soundShapesCanvas.height!==ch){
              soundShapesCanvas.width=cw;
              soundShapesCanvas.height=ch;
            }
            soundShapesContext.fillStyle='#fff';
            soundShapesContext.fillRect(0,0,cw,ch);
            settings.drawSoundContours(soundShapesContext,cw,ch,Math.min(devicePixelRatio||1,2),true,'other',watercolorColors);
            const {width:lineWidth,height:lineHeight}=watercolorGridSize(cw/renderScale,ch/renderScale);
            if(lineMotionCanvas.width!==lineWidth || lineMotionCanvas.height!==lineHeight){
              lineMotionCanvas.width=lineWidth;lineMotionCanvas.height=lineHeight;
            }
            lineMotionContext.clearRect(0,0,lineWidth,lineHeight);
            settings.drawSoundContours(lineMotionContext,lineWidth,lineHeight,1,true,'lines',watercolorColors);
            if(linePaintCanvas.width!==cw || linePaintCanvas.height!==ch){
              linePaintCanvas.width=cw;linePaintCanvas.height=ch;
            }
            linePaintContext.fillStyle='#fff';
            linePaintContext.fillRect(0,0,cw,ch);
            settings.drawSoundContours(linePaintContext,cw,ch,Math.min(devicePixelRatio||1,2),true,'linePaint',watercolorColors);
            if(lineEraserCanvas.width!==lineWidth || lineEraserCanvas.height!==lineHeight){
              lineEraserCanvas.width=lineWidth;lineEraserCanvas.height=lineHeight;
            }
            lineEraserContext.clearRect(0,0,lineWidth,lineHeight);
            settings.drawSoundContours(lineEraserContext,lineWidth,lineHeight,1,true,'eraserLines',watercolorColors);
            if(eraserCanvas.width!==lineWidth || eraserCanvas.height!==lineHeight){
              eraserCanvas.width=lineWidth;eraserCanvas.height=lineHeight;
            }
            eraserContext.clearRect(0,0,lineWidth,lineHeight);
            settings.drawSoundContours(eraserContext,lineWidth,lineHeight,1,true,'eraser',watercolorColors);
            if(boxShapesCanvas.width!==cw || boxShapesCanvas.height!==ch){
              boxShapesCanvas.width=cw;boxShapesCanvas.height=ch;
            }
            boxShapesContext.fillStyle='#fff';
            boxShapesContext.fillRect(0,0,cw,ch);
            settings.drawSoundContours(boxShapesContext,cw,ch,Math.min(devicePixelRatio||1,2),true,'boxes',watercolorColors);
            if(faceShapesCanvas.width!==cw || faceShapesCanvas.height!==ch){
              faceShapesCanvas.width=cw;faceShapesCanvas.height=ch;
            }
            faceShapesContext.fillStyle='#fff';
            faceShapesContext.fillRect(0,0,cw,ch);
            settings.drawSoundContours(faceShapesContext,cw,ch,Math.min(devicePixelRatio||1,2),true,'faces',watercolorColors);
            gl.bindTexture(gl.TEXTURE_2D,soundShapesTexture);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,soundShapesCanvas);
          }
          const structure=settings.diagnostics?.structureMap;
          // Like structureTone, structureMap is a single RGBA statistic.
          gl.uniform4f(space.structureMap,(structure?.[0]??0)/255,(structure?.[1]??0)/255,(structure?.[2]??128)/255,(structure?.[3]??128)/255);
          gl.uniform1f(space.structureEnabled,settings.version==='structure' && structure ? 1 : 0);
          const fieldGrid=settings.composition;
          gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,compositionTexture);
          if(uploadedComposition!==fieldGrid){
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,fieldGrid?.width??1,fieldGrid?.height??1,0,gl.RGBA,gl.UNSIGNED_BYTE,fieldGrid?.data || new Uint8Array([128,128,0,0]));
            uploadedComposition=fieldGrid;
          }
          gl.uniform1i(space.compositionField,3);
          gl.uniform1f(space.compositionDepth,fieldGrid ? settings.compositionDepth : 0);
          // Global diagnostics are 1×1. A uniform frees unit 4 for the local tensor.
          const tone=settings.diagnostics?.structureTone;
          gl.uniform4f(space.structureTone,(tone?.[0]??128)/255,(tone?.[1]??0)/255,(tone?.[2]??0)/255,1);
          const surface=settings.surfaceField;
          gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,surfaceTexture);
          if(uploadedSurface!==surface){
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            uploadTextureGuide(surface,width,height);
            uploadedSurface=surface;
          }
          gl.uniform1i(space.surfaceField,4);
          gl.uniform1f(space.surfaceDepth,surface ? settings.surfaceDepth : 0);
          const field=settings.tonalField;
          gl.activeTexture(gl.TEXTURE6);
          gl.bindTexture(gl.TEXTURE_2D,tonalTexture);
          gl.uniform1i(space.artStyle,settings.artStyle || 0);gl.uniform1f(space.grainPost,grainPost ? 1 : 0);
          if(uploadedField!==field){
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            uploadTextureGuide(field,width,height,16);
            uploadedField=field;
          }
          gl.uniform1i(space.tonalField,6);
          gl.uniform1f(space.tonalDepth,field ? settings.tonalDepth : 0);
          const edges=settings.boundaryField;
          gl.activeTexture(gl.TEXTURE7);
          gl.bindTexture(gl.TEXTURE_2D,edgeTexture);
          if(uploadedEdges!==edges){
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,edges?width:1,edges?height:1,0,gl.RGBA,gl.UNSIGNED_BYTE,edges || new Uint8Array(4));
            uploadedEdges=edges;
          }
          if(settings.artStyle===1){
            gl.bindTexture(gl.TEXTURE_2D,linePaintTexture);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,linePaintCanvas);
          }
          gl.uniform1i(space.edgeField,7);
          gl.uniform1f(space.boundaryDepth,edges ? settings.boundaryDepth : 0);
          const chroma=settings.chromaField;
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D,chromaTexture);
          if(uploadedChroma!==chroma){
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            uploadTextureGuide(chroma,width,height);
            uploadedChroma=chroma;
          }
          gl.uniform1i(space.chromaField,1);
          gl.uniform1f(space.chromaDepth,chroma ? settings.chromaDepth : 0);
          const quiet=settings.quietField;
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D,quietTexture);
          if(uploadedQuiet!==quiet){
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,quiet?width:1,quiet?height:1,0,gl.LUMINANCE,gl.UNSIGNED_BYTE,quiet || new Uint8Array(1));
            gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
            uploadedQuiet=quiet;
          }
          if(settings.artStyle===1){
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D,boxShapesTexture);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,boxShapesCanvas);
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D,faceShapesTexture);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,faceShapesCanvas);

          }
          gl.uniform1i(space.quietField,0);
          gl.uniform1f(space.quietDepth,quiet ? settings.quietDepth : 0);
          const relationCoords=new Float32Array(24),relationParams=new Float32Array(18),relationColorsA=new Float32Array(18),relationColorsB=new Float32Array(18);
          structureRelations.forEach((link,i)=>{
            relationCoords.set([link.a.x/width,link.a.y/height,link.b.x/width,link.b.y/height],i*4);
            const dist=Math.hypot((link.a.x-link.b.x)/width,(link.a.y-link.b.y)/height);
            const mode=link.barrier>.18 ? 2 : dist>.42 ? 3 : link.weight>.35 ? 0 : 1;
            relationParams.set([link.weight,link.barrier,mode],i*3);
            const linear=rgb=>rgb.map(c=>c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
            relationColorsA.set(linear(palette.entries[link.a.colorRole ?? 1].rgb),i*3);
            relationColorsB.set(linear(palette.entries[link.b.colorRole ?? 1].rgb),i*3);
          });
          gl.uniform4fv(space['relations[0]'],relationCoords);gl.uniform3fv(space['relationParams[0]'],relationParams);gl.uniform3fv(space['relationColorsA[0]'],relationColorsA);gl.uniform3fv(space['relationColorsB[0]'],relationColorsB);gl.uniform1f(space.relationCount,structureRelations.length);
          if(settings.version==='structure' && (structureTextureSeed===undefined || textureImageId!==settings.imageId)) {
            textureImageId=settings.imageId;structureTextureSeed=stream('texture')()*1000;
          }
          gl.uniform2fv(space.inkCompositionShift,inkDrift);
          const drops=settings.inkDrops || [], packedDrops=new Float32Array(64);
          drops.slice(0,16).forEach((drop,i)=>packedDrops.set(drop,i*4));
          gl.uniform4fv(space['inkDrops[0]'],packedDrops);
          gl.uniform1f(space.inkDropCount,Math.min(16,drops.length));
          const strokes=(settings.inkBrushStrokes || []).slice(0,16),strokeData=new Float32Array(64),strokeTimes=new Float32Array(64),sweepEnds=new Float32Array(64);
          strokes.forEach((stroke,i)=>{strokeData.set(stroke.slice(0,4),i*4);strokeTimes.set(stroke.slice(4,8),i*4);sweepEnds.set(stroke.slice(8,12),i*4);});
          gl.uniform4fv(space['inkStrokes[0]'],strokeData);gl.uniform4fv(space['inkStrokeTimes[0]'],strokeTimes);
          gl.uniform4fv(space['inkSweepEnds[0]'],sweepEnds);
          gl.uniform1f(space.inkStrokeCount,strokes.length);
          gl.uniform1f(space.inkStep,dt);
          gl.uniform1f(space.soundLevel,settings.artStyle ? soundLevel : 0);gl.uniform1f(space.soundActive,settings.soundVisualActive ? 1 : 0);gl.uniform1f(space.droneTime,settings.soundDroneTime || 0);gl.uniform1f(space.textureSeed,settings.version==='structure' ? structureTextureSeed : palette.textureSeed);
          const fine=settings.diagnostics?.fine || 0,coarse=settings.diagnostics?.coarse || 0;
          gl.uniform1f(space.detailLevel,Math.max(0,Math.min(1,fine/Math.max(.001,fine+coarse))));
          gl.uniform3fv(space['shapeCircles[0]'],circles);gl.uniform4fv(space['shapeBoxes[0]'],boxes);
          gl.uniform1f(space.circleCount,settings.filledShapes && enabled.points ? points.length : 0);
          gl.uniform1f(space.boxCount,settings.filledShapes && settings.version!=='structure' ? rectangles.length : 0);
          gl.uniform1f(space.maskPower,settings.maskPower ?? 2);
          gl.uniform1f(space.colorSeparation,settings.colorSeparation ?? .4);
          gl.uniform1f(space.colorDensity,settings.colorDensity ?? .5);
          gl.uniform1f(space.shadowLevel,settings.shadowLevel ?? .5);gl.uniform1f(space.classicMix,settings.classicMix ?? 1);gl.uniform1f(space.attentionGain,settings.attentionGain ?? .1);
          const peaks=settings.gazePeaks || [];gl.uniform1f(space.gazeCount,Math.min(3,peaks.length));
          for(let i=0;i<3;i++)gl.uniform2fv(space['gaze'+i],peaks[i] || [0,0]);
        }
        gl.uniform2fv(space['anchors[0]'],packed);gl.uniform1f(space.anchorCount,Math.min(8,anchors.length));
        if(equation) gl.uniform4fv(space['boundaries[0]'],packedBoundaries);gl.uniform1f(space.boundaryCount,equation ? Math.min(8,boundaries.length) : boundaries.length);
        const sharp=settings.diagnostics?.sharp || 0,soft=settings.diagnostics?.soft || 0;
        gl.uniform1f(space.edgeCharacter,sharp/Math.max(.01,sharp+soft));
        gl.uniform1f(space.falloffDist,settings.falloffDist);gl.uniform1f(space.bidpScale,settings.bidpScale ?? .5);
        gl.uniform1f(space.falloffCurve,settings.falloffCurve ?? 2);gl.uniform1f(space.pixelRatio,scale);
        const count=['vertical','horizontal','diagonal','points',...(settings.version==='structure' ? [] : ['faces','objects'])].reduce((sum,name)=>sum+(enabled[name]?(result?.[name] || []).length:0),0);
        gl.uniform1f(space.intensity,1/Math.sqrt(Math.max(1,count/4)));
        gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
        if(grainPost){
          gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,outputWidth,outputHeight);
          gl.useProgram(grainProgram);bindPosition(grainProgram);
          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,grainTexture);
          gl.uniform1i(gl.getUniformLocation(grainProgram,'baseImage'),0);
          gl.uniform2f(gl.getUniformLocation(grainProgram,'outputResolution'),outputWidth,outputHeight);
          gl.uniform1f(gl.getUniformLocation(grainProgram,'textureSeed'),structureTextureSeed);
          gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
        }
        if(inkPost){
          const reset=inkHistoryWidth!==outputWidth || inkHistoryHeight!==outputHeight || inkHistoryImage!==settings.imageId;
          if(reset){
            inkHistoryWidth=outputWidth;inkHistoryHeight=outputHeight;inkHistoryImage=settings.imageId;inkLastTick=0;inkWasPlaying=false;
            for(let i=0;i<2;i++){
              gl.bindTexture(gl.TEXTURE_2D,inkHistory[i]);
              gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
              gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
              gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,outputWidth,outputHeight,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
              gl.bindFramebuffer(gl.FRAMEBUFFER,inkHistoryFB[i]);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,inkHistory[i],0);
              gl.clearColor(1,1,1,1);gl.clear(gl.COLOR_BUFFER_BIT);
            }
          }
          inkLastTick=now;inkWasPlaying=Boolean(settings.fluidPlaying);
          const next=1-inkHistoryIndex;
          gl.bindFramebuffer(gl.FRAMEBUFFER,inkHistoryFB[next]);gl.viewport(0,0,outputWidth,outputHeight);
          gl.useProgram(inkSmudgeProgram);bindPosition(inkSmudgeProgram);
          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,grainTexture);
          gl.uniform1i(gl.getUniformLocation(inkSmudgeProgram,'baseImage'),0);
          gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,compositionTexture);
          gl.uniform1i(gl.getUniformLocation(inkSmudgeProgram,'field'),3);
          gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,inkHistory[inkHistoryIndex]);
          gl.uniform1i(gl.getUniformLocation(inkSmudgeProgram,'history'),1);
          gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,surfaceTexture);
          gl.uniform1i(gl.getUniformLocation(inkSmudgeProgram,'surface'),4);
          const ink=settings.inkSettings;
          gl.uniform1f(gl.getUniformLocation(inkSmudgeProgram,'surfaceDepth'),settings.surfaceField ? settings.surfaceDepth : 0);
          gl.uniform1f(gl.getUniformLocation(inkSmudgeProgram,'inkFlow'),ink?.flow ?? 1);
          gl.uniform2f(gl.getUniformLocation(inkSmudgeProgram,'fading'),ink?.fade ?? 1,ink?.graphite ?? 1);
          gl.uniform1f(gl.getUniformLocation(inkSmudgeProgram,'deltaTime'),dt);
          gl.uniform2f(gl.getUniformLocation(inkSmudgeProgram,'resolution'),outputWidth,outputHeight);
          gl.uniform1f(gl.getUniformLocation(inkSmudgeProgram,'amount'),settings.soundVisualActive ? Math.min(1,soundLevel*3) : 0);
          gl.uniform1f(gl.getUniformLocation(inkSmudgeProgram,'depth'),settings.composition ? settings.compositionDepth : 0);
          gl.uniform1f(gl.getUniformLocation(inkSmudgeProgram,'time'),settings.soundDroneTime || 0);
          gl.uniform1f(gl.getUniformLocation(inkSmudgeProgram,'retention'),reset ? 0 : 1);
          gl.uniform1f(gl.getUniformLocation(inkSmudgeProgram,'quantizeFrame'),settings.fluidPlaying ? ++inkFrame : inkFrame);
          const waves=(settings.inkCircleWaves || []).slice(0,16),waveData=new Float32Array(64),waveTiming=new Float32Array(64);
          waves.forEach((wave,i)=>{waveData.set(wave.slice(0,4),i*4);waveTiming.set(wave.slice(4,8),i*4);});
          gl.uniform4fv(gl.getUniformLocation(inkSmudgeProgram,'circleWaves[0]'),waveData);
          gl.uniform4fv(gl.getUniformLocation(inkSmudgeProgram,'circleWaveTiming[0]'),waveTiming);
          gl.uniform1f(gl.getUniformLocation(inkSmudgeProgram,'circleWaveCount'),waves.length);


          gl.drawArrays(gl.TRIANGLE_STRIP,0,4);inkHistoryIndex=next;
          presentInk(outputWidth,outputHeight,fittedWidth,ink?.grain ?? 1);
        }
        if(settings.artStyle===1){
          const grain=settings.watercolorSettings?.grain ?? .6;
          const fluidFrame=settings.exportFullResolution && (settings.fluidPlaying || settings.fluidPaused)
            ? fluid.currentFrame()
            : fluid.update(canvas,performance.now(),settings.fluidPlaying && !settings.exportFullResolution,settings.imageId,!settings.fluidPlaying && !settings.fluidPaused,settings.surfaceField,width,height,lineMotionCanvas,eraserCanvas,lineEraserCanvas,settings.watercolorSettings?.flow ?? 1,settings.watercolorSettings?.fade ?? 1,cw/renderScale,ch/renderScale,grain);
          if(settings.fluidPlaying || settings.fluidPaused){
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D,fluidTexture);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,fluidFrame);
            gl.useProgram(fluidDisplay);bindPosition(fluidDisplay);
            gl.uniform1i(gl.getUniformLocation(fluidDisplay,'image'),0);
            gl.uniform2f(gl.getUniformLocation(fluidDisplay,'resolution'),cw,ch);
            gl.uniform2f(gl.getUniformLocation(fluidDisplay,'fluidSize'),fluidFrame.width,fluidFrame.height);
            gl.uniform1f(gl.getUniformLocation(fluidDisplay,'exportQuality'),settings.exportFullResolution ? 1 : 0);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D,sedimentTexture);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,fluid.sediment);
            gl.uniform1i(gl.getUniformLocation(fluidDisplay,'settled'),1);
            gl.uniform1f(gl.getUniformLocation(fluidDisplay,'textureStrength'),grain);
            gl.activeTexture(gl.TEXTURE0);
            gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
          }
        }
        return;
      }
      const gazePeaks=settings.gazePeaks || [];
      if(combined) {
        gl.bindTexture(gl.TEXTURE_2D,flowTexture);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        if(flowWidth!==cw || flowHeight!==ch) {
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,cw,ch,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
          flowWidth=cw;flowHeight=ch;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER,flowFramebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,flowTexture,0);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) {console.error('Color Space: flow framebuffer unavailable');return;}
      } else gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,cw,ch);gl.disable(gl.BLEND);
      gl.useProgram(equation ? equationSpace : spaceProgram);bindPosition(equation ? equationSpace : spaceProgram);
      gl.uniform2f(space.resolution,cw,ch);
      if(combined) gl.uniform1f(space.maskPower,settings.maskPower ?? 2);
      setPencilUniforms(space,settings);
      gl.uniform1f(space.pencilMode,combined && settings.pencil ? 1 : 0);
      gl.uniform1f(space.pencilPixelRatio,scale);
      gl.uniform1f(space.combinedMode,combined?1:0);
      gl.uniform3fv(space['shapeCircles[0]'],circles);
      gl.uniform4fv(space['shapeBoxes[0]'],boxes);
      gl.uniform1f(space.circleCount,settings.filledShapes ? points.length : 0);
      gl.uniform1f(space.boxCount,settings.filledShapes && settings.version!=='structure' ? rectangles.length : 0);
      for(let i=0;i<4;i++) {
        const rgb=palette.entries[i].rgb;
        const workingColor=combined && !equation ? rgb.map(c=>c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4) : rgb;
        gl.uniform3fv(space['palette'+i],workingColor);
      }
      gl.uniform2fv(space['anchors[0]'],packed);gl.uniform1f(space.anchorCount,Math.min(8,anchors.length));
      gl.uniform4fv(space['boundaries[0]'],packedBoundaries);gl.uniform1f(space.boundaryCount,Math.min(8,boundaries.length));
      if(!combined) {
        const averageLuminance=palette.entries.slice(0,4).reduce((sum,entry)=>sum+.2126*entry.rgb[0]+.7152*entry.rgb[1]+.0722*entry.rgb[2],0)/4;
        const exposure=settings.autoExposure ? Math.max(.65,Math.min(1.5,.46/Math.max(.1,averageLuminance))) : 1;
        gl.uniform1f(space.exposure,settings.correction*exposure);
        gl.uniform1f(space.vibrance,settings.vibrance);
      }
      const sharp=settings.diagnostics?.sharp || 0, soft=settings.diagnostics?.soft || 0;
      gl.uniform1f(space.edgeCharacter,Math.max(0,Math.min(1,sharp/Math.max(.01,sharp+soft))));
      gl.uniform1f(space.gazeCount,combined ? 0 : Math.min(3,gazePeaks.length));
      for(let i=0;i<3;i++)gl.uniform2fv(space['gaze'+i],gazePeaks[i] || [0,0]);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      if(!combined) return;
    }
    if(!resize(cw,ch)) { console.error('Color Space: framebuffer unavailable');return; }
    gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.viewport(0,0,cw,ch);gl.clearColor(1,1,1,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.useProgram(lightProgram);bindPosition(lightProgram);
    const flowMode=settings.version==='flow'?1:0;
    gl.uniform2f(u.resolution,cw,ch);gl.uniform1f(u.flowMode,flowMode);gl.uniform1f(u.falloffDist,settings.falloffDist);gl.uniform1f(u.bidpScale,settings.bidpScale ?? .5);gl.uniform1f(u.falloffCurve,settings.falloffCurve ?? (combined ? 2 : 1));gl.uniform1f(u.pixelRatio,scale);gl.enable(gl.BLEND);gl.blendFunc(gl.ZERO,gl.SRC_COLOR);
    setPencilUniforms(u,settings);
    gl.uniform1f(u.pencilMode,combined && settings.pencil ? 1 : 0);
    gl.uniform1f(u.pencilPixelRatio,scale);
    gl.uniform1f(u.boxShadow,0);
    let background=[0,0,0],ambient=[background,background,background,background];
    if(result) {
      const names=['vertical','horizontal','diagonal','points','faces','objects'];
      let palette,temperatures,tones;
      if(!combined) {
        palette=selectPalette(settings.diagnostics);
        ambient=palette.entries.slice(0,4).map(entry=>entry.rgb);
        background=palette.entries.slice(0,4).reduce((darkest,item)=>{
          const lum=c=>.2126*c.rgb[0]+.7152*c.rgb[1]+.0722*c.rgb[2];
          return lum(item)<lum(darkest)?item:darkest;
        }).rgb;
        const elements=names.flatMap(name=>(result[name] || []).flatMap(element=>name==='faces' || name==='objects' ? sidesFor(element) : [element]));
        temperatures=assignGroups(elements,settings.diagnostics?.temperatures || [1,1,1],'temperatureRank');
        tones=assignGroups(elements,settings.diagnostics?.tones || [1,1,1],'toneRank');
      }
      const count=names.reduce((sum,name)=>sum+(enabled[name]?(result[name] || []).length:0),0);
      const intensity=1/Math.sqrt(Math.max(1,count/4));
      const paint=(element,a,b,weight=1,isPoint=false,radius=0)=>{gl.uniform1f(u.intensity,combined && isPoint ? 1 : intensity*weight);gl.uniform3fv(u.color,combined ? combinedColor(element,isPoint) : colorFor(element,temperatures.get(element),tones.get(element),settings.diagnostics,palette));gl.uniform4f(u.shape,a[0],a[1],b[0],b[1]);gl.uniform1f(u.isPoint,isPoint?1:0);gl.uniform1f(u.pointRadius,radius);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);};
      for(const name of ['vertical','horizontal','diagonal']) if(enabled[name]) for(const line of result[name] || []) {
        paint(line,[line.x1/width,line.y1/height],[line.x2/width,line.y2/height]);
      }
      if(enabled.points) for(const point of result.points || []) {
        paint(point,[point.x/width,point.y/height],[point.x/width,point.y/height],1,true,point.radius/width);
      }
      gl.uniform1f(u.boxShadow,combined ? 1 : 0);
      for(const name of ['faces','objects']) if(enabled[name]) for(const box of result[name] || []) {
        const x=box.x,y=box.y,r=x+box.width,b=y+box.height,sides=sidesFor(box);
        paint(sides[0],[x,y],[r,y]);paint(sides[1],[r,y],[r,b]);paint(sides[2],[r,b],[x,b]);paint(sides[3],[x,b],[x,y]);
      }
    }
    gl.disable(gl.BLEND);
    if(combined) {
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,cw,ch);
      gl.useProgram(combinedProgram);bindPosition(combinedProgram);
      gl.uniform1f(composite.pencilVisible,settings.pencil ? 1 : 0);
      gl.uniform1f(composite.shadowLevel,settings.shadowLevel ?? .50);
      gl.uniform1f(composite.classicMix,settings.classicMix ?? 1);
      gl.uniform1f(composite.attentionGain,settings.attentionGain ?? .10);
      gl.uniform2f(composite.resolution,cw,ch);
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,flowTexture);gl.uniform1i(composite.flowBuffer,1);
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(composite.lightBuffer,0);
      const peaks=settings.gazePeaks || [];
      gl.uniform1f(composite.gazeCount,Math.min(3,peaks.length));
      for(let i=0;i<3;i++) gl.uniform2fv(composite['gaze'+i],peaks[i] || [0,0]);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      return;
    }
    const temperatureShares=settings.diagnostics?.temperatures || [1/3,1/3,1/3];
    const toneShares=settings.diagnostics?.tones || [1/3,1/3,1/3];
    let autoExposure=1;
    if(settings.autoExposure) {
      gl.bindFramebuffer(gl.FRAMEBUFFER,sampleFramebuffer);gl.viewport(0,0,32,32);gl.useProgram(sampleProgram);bindPosition(sampleProgram);
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(sample.lightBuffer,0);gl.uniform1f(sample.flowMode,flowMode);gl.uniform3fv(sample.background,background);gl.uniform3fv(sample.temperatureShares,temperatureShares);for(let i=0;i<4;i++)gl.uniform3fv(sample['ambient'+i],ambient[i]);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.readPixels(0,0,32,32,gl.RGBA,gl.UNSIGNED_BYTE,samplePixels);
      const levels=[];for(let i=0;i<samplePixels.length;i+=4) levels.push(samplePixels[i]/255);levels.sort((a,b)=>a-b);
      const median=levels[Math.floor(levels.length*.5)],high=levels[Math.floor(levels.length*.95)];
      autoExposure=Math.max(.45,Math.min(3,.18/Math.max(.04,median),.9/Math.max(.01,high)));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,cw,ch);gl.useProgram(toneProgram);bindPosition(toneProgram);
    const gazePeaks=settings.gazePeaks || [];
    gl.uniform1f(tone.flowMode,flowMode);
    gl.uniform1f(tone.gazeCount,Math.min(3,gazePeaks.length));
    for(let i=0;i<3;i++) gl.uniform2fv(tone['gaze'+i],gazePeaks[i] || [0,0]);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(tone.lightBuffer,0);gl.uniform2f(tone.resolution,cw,ch);gl.uniform1f(tone.exposure,autoExposure*settings.correction);gl.uniform3fv(tone.background,background);gl.uniform3fv(tone.temperatureShares,temperatureShares);gl.uniform3fv(tone.toneShares,toneShares);for(let i=0;i<4;i++)gl.uniform3fv(tone['ambient'+i],ambient[i]);gl.uniform1f(tone.vibrance,settings.vibrance);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }};
}
