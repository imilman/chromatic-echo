precision highp float;
uniform vec2 resolution;
uniform vec3 palette0,palette1,palette2,palette3,palette4,palette5;
uniform vec2 anchors[8]; uniform vec4 shapeBoxes[8];
uniform sampler2D boundaryTexture; uniform float boundaryTextureWidth; uniform vec3 shapeCircles[8];
uniform float anchorCount,boundaryCount,boxCount,circleCount,edgeCharacter,maskPower;
uniform sampler2D sources; uniform float sourceCount,lightSourceCount,sourceTextureWidth,falloffDist,bidpScale,falloffCurve,pixelRatio,intensity;
uniform float soundLevel,soundActive,droneTime;
uniform vec2 inkCompositionShift;
uniform vec4 inkDrops[16]; uniform float inkDropCount;
uniform vec4 inkStrokes[16],inkStrokeTimes[16],inkSweepEnds[16]; uniform float inkStrokeCount,inkStep;
uniform float colorSeparation,colorDensity;
uniform float grainPost;
uniform float shadowLevel,classicMix,attentionGain,gazeCount,textureSeed,detailLevel; uniform vec2 gaze0,gaze1,gaze2;
uniform sampler2D quietField; uniform float quietDepth;
uniform sampler2D chromaField; uniform float chromaDepth;
uniform sampler2D edgeField; uniform float boundaryDepth;
uniform sampler2D tonalField; uniform float tonalDepth;
uniform sampler2D compositionField,surfaceField; uniform vec4 structureMap; uniform float compositionDepth; uniform vec4 structureTone; uniform float surfaceDepth; uniform float structureEnabled;
uniform vec4 relations[6]; uniform vec3 relationParams[6],relationColorsA[6],relationColorsB[6]; uniform float relationCount;
vec3 linearize(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));}
vec3 encodeSrgb(vec3 c){return mix(c*12.92,1.055*pow(max(c,0.0),vec3(1.0/2.4))-.055,step(vec3(.0031308),c));}

// OKLab interpolation in linear RGB with chroma reduction at the sRGB boundary.
vec3 toLab(vec3 c){
 vec3 v=vec3(dot(c,vec3(.4122214708,.5363325363,.0514459929)),dot(c,vec3(.2119034982,.6806995451,.1073969566)),dot(c,vec3(.0883024619,.2817188376,.6299787005)));
 v=pow(max(v,0.0),vec3(1.0/3.0));
 return vec3(dot(v,vec3(.2104542553,.7936177850,-.0040720468)),dot(v,vec3(1.9779984951,-2.4285922050,.4505937099)),dot(v,vec3(.0259040371,.7827717662,-.8086757660)));
}
vec3 fromLab(vec3 c){vec3 v=vec3(c.x+.3963377774*c.y+.2158037573*c.z,c.x-.1055613458*c.y-.0638541728*c.z,c.x-.0894841775*c.y-1.291485548*c.z);v=v*v*v;return vec3(dot(v,vec3(4.0767416621,-3.3077115913,.2309699292)),dot(v,vec3(-1.2684380046,2.6097574011,-.3413193965)),dot(v,vec3(-.0041960863,-.7034186147,1.7076147010)));}
vec3 perceptualMix(vec3 a,vec3 b,float t){vec3 lab=mix(toLab(a),toLab(b),clamp(t,0.0,1.0)),rgb=fromLab(lab);if(min(rgb.r,min(rgb.g,rgb.b))<0.0||max(rgb.r,max(rgb.g,rgb.b))>1.0){float lo=0.0,hi=1.0;for(int j=0;j<10;j++){float m=(lo+hi)*.5;vec3 v=fromLab(vec3(lab.x,lab.yz*m));if(min(v.r,min(v.g,v.b))>=0.0&&max(v.r,max(v.g,v.b))<=1.0)lo=m;else hi=m;}rgb=fromLab(vec3(lab.x,lab.yz*lo));}return clamp(rgb,0.0,1.0);}
vec4 sourceTexel(float i,float part){return texture2D(sources,vec2((i*5.0+part+.5)/sourceTextureWidth,.5));}
// Static, bounded multiscale variation; it only modulates existing masks.
float hash2(vec2 cell){return fract(sin(dot(cell,vec2(127.1,311.7))+textureSeed*17.0)*43758.5453);}
float noise2(vec2 p){vec2 cell=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash2(cell),hash2(cell+vec2(1.0,0.0)),f.x),mix(hash2(cell+vec2(0.0,1.0)),hash2(cell+vec2(1.0,1.0)),f.x),f.y);}
// Lightweight 2D gradient and cellular noise; this is not 3D Perlin-Worley.
vec2 gradient2(vec2 cell){float angle=hash2(cell)*6.2831853;return vec2(cos(angle),sin(angle));}
float gradientNoise(vec2 p){
  vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.0-15.0)+10.0);
  float a=dot(gradient2(i),f),b=dot(gradient2(i+vec2(1,0)),f-vec2(1,0));
  float c=dot(gradient2(i+vec2(0,1)),f-vec2(0,1)),d=dot(gradient2(i+vec2(1,1)),f-vec2(1,1));
  return mix(mix(a,b,u.x),mix(c,d,u.x),u.y);
}
float cellularNoise(vec2 p){
  vec2 base=floor(p),f=fract(p);float nearest=3.0;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 cell=vec2(float(x),float(y)),id=base+cell;
    vec2 feature=vec2(hash2(id),hash2(id+vec2(37.0,91.0)));
    nearest=min(nearest,length(cell+feature-f));
  }
  return clamp(nearest,0.0,1.0)-.5;
}
// 2D simplex gradients complement the square Perlin lattice above.
float simplexCorner(vec2 cell,vec2 delta){
  float weight=max(.5-dot(delta,delta),0.0);
  weight*=weight;
  return weight*weight*dot(gradient2(cell),delta);
}
float simplexNoise(vec2 p){
  const float skew=.3660254, unskew=.2113249;
  vec2 cell=floor(p+(p.x+p.y)*skew);
  vec2 d=p-cell+(cell.x+cell.y)*unskew;
  vec2 stepCell=d.x>d.y ? vec2(1,0) : vec2(0,1);
  return 70.0*(simplexCorner(cell,d)
    +simplexCorner(cell+stepCell,d-stepCell+unskew)
    +simplexCorner(cell+1.0,d-1.0+2.0*unskew));
}
float deepPigment(vec2 p,float size,float detail,float note){
  vec2 q=p*mix(7.0,15.0,size);
  vec2 warp=vec2(gradientNoise(q*.57+4.0),gradientNoise(q*.57+19.0));
  vec2 warped=q+warp*mix(.65,1.75,note);
  float broad=gradientNoise(warped*.75);
  float folded=simplexNoise(warped*1.32+7.0);
  float fine=simplexNoise(warped*3.17+19.0);
  return broad*.30+folded*mix(.24,.43,note)+fine*mix(.09,.25,detail)*mix(1.0,1.45,note);
}
float variation(vec2 p){
  // Warp the sampling coordinates at an intermediate scale, not the artwork geometry.
  vec2 warp=vec2(noise2(p*8.0+13.0),noise2(p*8.0+47.0))-.5;
  vec2 q=p+warp*.032;
  return (noise2(p*5.0)-.5)*.20
       +(noise2(q*15.0+19.0)-.5)*.38
       +(noise2(q*31.0+43.0)-.5)*mix(.30,.42,detailLevel)
       +(noise2(q*60.0+71.0)-.5)*mix(.14,.28,detailLevel)
       +(noise2(q*112.0+101.0)-.5)*mix(.05,.13,detailLevel);
}
// Symmetric filtering avoids seams where a tangent changes sign.
float surfaceNoise(vec2 q,vec2 axis){
 float sum=noise2(q)*2.0;
 sum+=noise2(q+axis)+noise2(q-axis);
 sum+=noise2(q+axis*2.0)+noise2(q-axis*2.0);
 return sum/6.0-.5;
}
vec3 paperNoise(vec2 p,vec2 grainAxis,float alignment,vec4 surface,float span,float surfaceMix){
 float marks=0.0;
 if(surfaceMix>0.0){
   vec2 axis=grainAxis*.82;
   // Fixed octave coordinates: changing scale blends grains without stretching space.
   vec2 q=p/span;
   float coarseGrain=surfaceNoise(q*44.0+textureSeed,axis);
   float fineGrain=surfaceNoise(q*148.0+textureSeed+31.0,axis);
   float aligned=mix(coarseGrain,fineGrain,surface.g);
   float isotropic=mix(noise2(q*44.0+textureSeed),noise2(q*148.0+textureSeed+31.0),surface.g)-.5;
   marks=mix(isotropic,aligned*1.65,alignment);
 }
 return vec3(noise2(p*23.0+157.0)-.5,noise2(p*61.0+193.0)-.5,marks);
}
vec3 sourceNoise(vec2 local,vec4 params){
 vec2 q=local*mix(.7,1.65,params.z)+vec2(params.x*9.0,params.y*7.0);
 float grain=variation(q)*mix(.55,1.0,params.x)
   +gradientNoise(q*18.0+5.0)*mix(.08,.30,params.z)
   +cellularNoise(q*mix(14.0,29.0,params.y)+29.0)*mix(.04,.25,params.y);
 return vec3(grain,variation(local*1.65+vec2(23.0+params.z*5.0,37.0)),noise2(local*53.0+vec2(83.0,params.x*11.0))-.5);
}
uniform int artStyle;

// Build a new composition from a small ensemble of marks. Input pixels never
// select an output colour. The same source records drive Structure's lights.
vec3 paintStudy(vec2 uv, vec2 p, vec2 aspect){
 vec3 paper=vec3(.98,.945,.86), ink=vec3(.085,.064,.086);
 vec3 pigments[3];
 pigments[0]=encodeSrgb(palette1); pigments[1]=encodeSrgb(palette4); pigments[2]=encodeSrgb(palette2);
 float contrast=structureTone.g, key=structureTone.r;
 float beat=soundActive*soundLevel;
 vec2 warp=vec2(noise2(p*3.8),noise2(p*3.8+29.0))-.5;
 vec3 color=artStyle==2 ? mix(pigments[2],ink,.28) : paper;
 float mass=0.0, nearest=10.0, nextDist=10.0;
 vec2 stroke=vec2(.82,.57);
 for(int i=0;i<7;i++){
   float n=float(i), id=min(floor((n+.5)*sourceCount/7.0),max(0.0,sourceCount-1.0));
   vec4 line=sourceTexel(id,0.0);
   vec2 center=(line.xy+line.zw)*.5;
   vec2 scatter=vec2(hash2(vec2(n,12.0)),hash2(vec2(n,27.0)));
   vec2 site=mix(scatter,center,sourceCount>0.0 ? .46 : 0.0);
   vec2 ref=sourceCount>0.0 ? center : scatter;
   vec4 guide=texture2D(tonalField,ref);
   float tone=mix(key,guide.r/max(.001,guide.a),tonalDepth*guide.a);
   vec2 tensor=(texture2D(surfaceField,ref).ba*255.0-128.0)/127.0;
   float theta=2.7*scatter.y+1.6*tone;
   if(length(tensor)>.04) theta+=surfaceDepth*.5*atan(tensor.y,tensor.x);
   vec2 axis=vec2(cos(theta),sin(theta)), crossAxis=vec2(-axis.y,axis.x);
   float pulse=soundActive*sourceTexel(id,4.0).x;
   site+=.10*compositionDepth*(texture2D(compositionField,ref).rg*2.0-1.0);
   site+=.022*(pulse+beat)*axis*sin(droneTime*.8+n);
   float span=(.16+.23*tone+.08*colorDensity)*(1.0+.30*pulse+.12*beat);
   vec2 delta=p-site*aspect;
   vec2 brush=vec2(dot(delta,axis),dot(delta,crossAxis));
   float dist=length(brush*vec2(.78,1.35))/span;
   vec3 dye=pigments[0];
   if(i==1 || i==4) dye=pigments[1];
   if(i==2 || i==5) dye=pigments[2];
   if(artStyle==2){
     // Overpaint broad, blunt swaths with bristles in each mark's own frame.
     vec2 b=brush/span;
     float bristle=noise2(vec2(b.x*2.5,b.y*41.0)+n);
     float shape=pow(abs(b.x)*.78,3.0)+pow(abs(b.y+.22*sin(b.x*2.4))*1.65,3.0);
     float cover=1.0-smoothstep(.85,1.04,shape+.22*bristle);
     color=mix(color,dye*(.87+.18*bristle),cover);
   }else if(artStyle==3){
     float plane=max(abs(brush.x),.45*abs(brush.x)+abs(brush.y)*(1.1+contrast))/span;
     nextDist=min(nextDist,max(nearest,plane));
     if(plane<nearest){
       nearest=plane;
       color=brush.x+brush.y*(1.0+contrast)>0.0 ? dye : mix(paper,ink,step(tone,.46)*.95);
     }
   }else{
     float weight=exp(-dist*dist*1.6);
     mass+=weight*(.5+.5*tone);
     stroke+=weight*axis*(1.4+pulse);
   }
 }
 if(artStyle==3) color=mix(ink,color,smoothstep(.004,.020,nextDist-nearest));
 if(artStyle>=4){
   float bend=dot(stroke,p)+.22*noise2(p*3.0)+.16*mass+.024*beat;
   if(artStyle==4){
     float curl=sin(bend*22.0+mass*3.0);
     float ridge=noise2(vec2(bend*64.0+curl*1.5,p.y*6.0));
     vec3 ground=mix(pigments[2],pigments[0],smoothstep(.03,.95,mass));
     color=mix(ground,ink,smoothstep(.38,.85,ridge+.16*curl));
     color=mix(color,mix(paper,pigments[1],.67),smoothstep(.73,.93,ridge)*(.45+.3*mass));
   }else{
     // Regional negative space controls where the plate is carved, not a silhouette.
     vec2 quietUV=mix(vec2(.5),uv,.72)+warp*.10;
     float calm=quietDepth*(texture2D(quietField,quietUV+vec2(.07,0)).r+
                  texture2D(quietField,quietUV-vec2(.07,0)).r)*.5;
     float width=clamp(.17+.92*calm+.24*sin(mass*4.0)-.14*mass,.025,.97);
     float cut=abs(sin(bend*105.0+.6*noise2(p*39.0)));
     color=mix(ink,paper,1.0-smoothstep(width-.035,width+.035,cut));
   }
 }
 return color+(noise2(p*420.0)-.5)*.022+(shadowLevel-.5)*.08;
}

// Work in short-side units, sweeping along the longer dimension of the box.
float brushBend(float t,float stepY,float curve,float phase){
 return t*(1.0-t)*stepY*(curve+.36*sin(6.28318*t+phase));
}
vec2 brushPath(float path,float u,vec2 size,float phase){
 if(path==2.0)return size*vec2(.05+.90*u,.5+(.32+.06*cos(phase))*sin(6.28318*u+.35*sin(phase)));
 if(path==3.0)return size*vec2(.04+.92*u,.81-(.65+.10*sin(phase))*4.0*u*(1.0-u));
 float angle=phase+u*(4.9+.48*sin(phase));
 return size*(.5+(.385-.095*u)*vec2(cos(angle),sin(angle)));
}
vec2 brushPoint(vec2 a,vec2 b,vec2 bow,float t){
 return mix(a,b,t)+4.0*t*(1.0-t)*bow;
}
float boxBrush(vec2 pos,vec2 size,float age,float passes,vec4 ends,float path,float seed,inout vec2 drag){
 bool vertical=size.y>size.x;
 if(vertical){size=size.yx;pos=pos.yx;}
 vec2 key=vec2(seed,seed*.37);
 vec2 orientation=vec2(hash2(key+13.0)<.5 ? -1.0 : 1.0,hash2(key+29.0)<.5 ? -1.0 : 1.0);
 pos=(pos-.5*size)*orientation+.5*size;
 float stepY=size.y/passes;
 float radius=max(.012,stepY*mix(.72,1.02,hash2(key+7.0)));
 if(path==4.0)radius*=.72;
 vec2 margin=vec2(2.3*radius);
 if(any(lessThan(pos,-margin)) || any(greaterThan(pos,size+margin)))return 0.0;
 float phase=hash2(key+23.0)*6.28318;
 float mark=0.0,start=0.0;
 vec2 a=vec2(size.x*.16*hash2(key+31.0),stepY*.13);
 if(path>1.0)a=brushPath(path,0.0,size,phase);
 for(int j=0;j<4;j++){
   float k=float(j);
   if(k>=passes || age<=start)break;
   // Shared turning points keep the path continuous despite unequal sweep times.
   vec2 id=key+vec2(k*17.0,43.0);
   float inset=.015+.21*hash2(id);
   float next=k+1.0;
   float y=next==passes ? next-.10 : next+.72*(hash2(id+2.0)-.5);
   vec2 b=vec2(size.x*(mod(k,2.0)<.5 ? 1.0-inset : inset),stepY*y);
   vec2 bow=vec2(0.0);
   if(path>1.0){
     b=brushPath(path,next/passes,size,phase);
     bow=brushPath(path,(k+.5)/passes,size,phase)-.5*(a+b);
   }
   float end=ends[j];
   float fraction=clamp((age-start)/(end-start),0.0,1.0);
   float ease=mix(.78,.94,hash2(id+6.0));
   if(path>1.0)ease*=.46;
   float head=mix(fraction,smoothstep(0.0,1.0,fraction),ease);
   vec2 ab=b-a;
   float t=clamp(dot(pos-a,ab)/max(dot(ab,ab),.0000001),0.0,head);
   // Refine the nearest point on each curved section along its tangent.
   if(path>1.0)for(int n=0;n<2;n++){
     vec2 tangent=ab+4.0*(1.0-2.0*t)*bow;
     t=clamp(t+dot(pos-brushPoint(a,b,bow,t),tangent)/max(dot(tangent,tangent),1e-7),0.0,head);
   }
   float u=(k+t)/passes;
   float curve=1.7*(hash2(id+4.0)-.5);
   float bend=brushBend(t,stepY,curve,phase+k);
   vec2 d=pos-(path==1.0 ? mix(a,b,t)+vec2(0.0,bend) : brushPoint(a,b,bow,t));
   float pressure=.88+.17*sin(13.0*u+phase)+.09*sin(27.0*u+seed);
   float width=radius*pressure*(1.0-.98*smoothstep(.82,1.0,u));
   // Only the section swept since the last frame pushes existing pigment.
   float prev=clamp((age-inkStep-start)/(end-start),0.0,1.0);
   float tail=mix(prev,smoothstep(0.0,1.0,prev),ease);
   if(head>tail){
     vec2 first=mix(a,b,tail)+vec2(0.0,brushBend(tail,stepY,curve,phase+k));
     vec2 last=mix(a,b,head)+vec2(0.0,brushBend(head,stepY,curve,phase+k));
     if(path>1.0){
       first=brushPoint(a,b,bow,tail);
       last=brushPoint(a,b,bow,head);
     }
     vec2 stepVec=last-first;
     float along=clamp(dot(pos-first,stepVec)/max(dot(stepVec,stepVec),1e-9),0.0,1.0);
     float contact=1.0-smoothstep(.12,1.18,length(pos-mix(first,last,along))/max(width,.0001));
     // Lift gradually over the whole gesture, not once per sweep.
     float travel=(k+mix(tail,head,along))/passes;
     float grip=1.0-smoothstep(.20,1.0,travel);
     vec2 push=orientation*stepVec*contact*grip*min(.46,.34*width/max(length(stepVec),.0001));
     drag+=vertical ? push.yx : push;
   }
   float spent=max(0.0,(u-.10)/.90);
   // A wet flank pools ink; the opposite side diffuses into the paper.
   vec2 tangent=ab+4.0*(1.0-2.0*t)*bow;
   float lateral=path==1.0 ? d.y : dot(d,normalize(vec2(-tangent.y,tangent.x)));
   float across=lateral/max(width,.0001);
   float wash=noise2(vec2(t*2.4,across*2.1)+id);
   float fibres=noise2(vec2(t*3.5,across*16.0)+id+wash*.8);
   float flank=smoothstep(-.75,.75,across*sin(phase+2.0*k)*1.6);
   float dist=length(d)/max(width,.0001)+.15*(wash-.5)+.07*(fibres-.5);
   float body=1.0-smoothstep(.50-.32*flank,1.08+.39*flank,dist);
   float pool=.18*exp(-18.0*(dist-.64)*(dist-.64))*(1.0-flank);
   float pigment=.68+.32*wash-.22*flank+pool+(.16+.23*spent)*(fibres-.5);
   float deposit=1.0-smoothstep(end,end+.65,age);
   mark=max(mark,deposit*body*clamp(pigment,0.0,1.0)*.91*exp(-1.45*spent));
   a=b;
   start=end;
 }
 return mark*smoothstep(0.0,.32,age);
}

void main(){
 vec2 uv=vec2(gl_FragCoord.x,resolution.y-gl_FragCoord.y)/resolution, aspect=resolution/min(resolution.x,resolution.y),p=uv*aspect;
 if(artStyle==1){
   if(soundActive<.5){gl_FragColor=vec4(1.0);return;}
   vec3 figures=texture2D(boundaryTexture,uv).rgb;
   vec3 boxes=texture2D(chromaField,uv).rgb;
   vec3 faces=texture2D(compositionField,uv).rgb;
   // Broad, gentle bends keep line washes fluid without sharp zigzags.
   vec2 q=uv*aspect;
   vec2 warp=vec2(gradientNoise(q*1.25+vec2(droneTime*.04,7.0)),
                  gradientNoise(q*1.25+vec2(19.0,-droneTime*.035)));
   warp+=.08*vec2(gradientNoise(q*2.5+vec2(31.0,3.0)),
                  gradientNoise(q*2.5+vec2(5.0,37.0)));
   vec3 lines=texture2D(edgeField,uv+.075*warp/aspect).rgb;
   // A narrow moving brush spends less time on each cell. Keep the wash
   // visible without widening its footprint or changing the face/line layers.
   vec3 brush=figures*boxes;
   vec3 result=brush*mix(vec3(1.0),brush,.8)*faces*lines;
   gl_FragColor=vec4(result,1.0);
   return;
 }
 if(artStyle!=0 && artStyle!=2){gl_FragColor=vec4(paintStudy(uv,p,aspect),1.0);return;}
 vec4 structure=structureEnabled>.5 ? structureMap : vec4(0.0,0.0,.5,.5);
 vec4 tone=structureEnabled>.5 ? structureTone : vec4(.5,0.0,0.0,1.0);
 // Image-space controls affect illumination, never replace pigment with source RGB.
 vec4 fieldSample=texture2D(tonalField,uv);
 float influence=structureEnabled*tonalDepth*fieldSample.a;
 vec3 levels=fieldSample.rgb/max(fieldSample.a,0.0001);
 float broadLight=levels.r-.5;
 float localLight=levels.g-levels.r;
 float accentLight=(levels.b*255.0-128.0)/127.0;
 float broad=noise2((p+vec2(soundLevel*.06,-soundLevel*.04))*7.0+113.0)-.5;
 // Keep a soft light envelope; let the generated texture carry local contrast.
 float tonalRelief=(.55*broadLight+1.1*localLight+.55*accentLight)*broad;
 float lightGain=exp2(influence*(.42*broadLight+tonalRelief));
 vec4 chromatic=texture2D(chromaField,uv);
 float chromaMix=structureEnabled*chromaDepth;
 float conflict=chromatic.r*chromaMix*.55;
 vec4 edgeSample=texture2D(edgeField,uv);
 float barrier=boundaryDepth*structureEnabled*edgeSample.r;
 vec2 normal2=edgeSample.gb*2.0-edgeSample.aa;
 vec4 forces=texture2D(compositionField,uv);
 float fieldMix=structureEnabled*compositionDepth;
 vec2 pull=(forces.rg*255.0-128.0)/127.0*fieldMix;
 float opposed=forces.b*fieldMix;
 // Displace procedural texture coordinates along the local composition field.
 // The displacement vanishes with Composition field and does not animate on its own.
 vec2 texturePull=pull*.045;
 vec2 tensor=structure.ba*2.0-1.0;float coherence=clamp(length(tensor),0.0,1.0);
 float normalAngle=.5*atan(tensor.y,tensor.x);
 vec2 tangentField=vec2(-sin(normalAngle),cos(normalAngle));
 float structureStrength=clamp(structure.r*.65+structure.g*.55,0.0,1.0);
 vec3 sum=vec3(0.0); float weights=0.0, uncovered=1.0,softness=mix(.10,.014,edgeCharacter);
 for(int i=0;i<4096;i++){if(float(i)>=boundaryCount) break; vec4 boundary=texture2D(boundaryTexture,vec2((float(i)+.5)/boundaryTextureWidth,.5));vec2 a=boundary.xy*aspect,b=boundary.zw*aspect,s=b-a; float len=max(dot(s,s),.000001); vec2 d=p-mix(a,b,clamp(dot(p-a,s)/len,0.0,1.0)); float side=(s.x*d.y-s.y*d.x)/sqrt(len); vec2 tangent=s/sqrt(len);vec2 local=vec2(dot(p-a,tangent)*.65,dot(p-a,vec2(-tangent.y,tangent.x)));side+=variation(local)*mix(.035,.012,edgeCharacter)*exp(-dot(d,d)*5.0); float diagonal=structureEnabled>.5 ? smoothstep(.08,.35,min(abs(s.x),abs(s.y))/max(length(s),.0001)) : 0.0;float localSoftness=mix(softness,max(softness,.065),diagonal);float w=exp(-dot(d,d)*(structureEnabled>.5 ? 2.3 : 5.0))*mix(.12,structureEnabled>.5 ? .80 : .52,smoothstep(-localSoftness,localSoftness,side)); vec3 c=i==0 || i==4 ? palette1 : i==1 || i==5 ? palette2 : (structureEnabled>.5 ? palette4 : palette3); float pw=pow(w,maskPower+colorSeparation*1.2);sum+=c*pw;weights+=pw;uncovered*=1.0-w;}
 for(int i=0;i<8;i++){if(float(i)>=anchorCount) break; vec2 d=(uv-anchors[i])*aspect;float w=exp(-dot(d,d)*20.0)*.5,pw=pow(w,maskPower+colorSeparation*1.2);vec3 c=mix(structureEnabled>.5 ? palette4 : palette3,palette1,mod(float(i),2.0));sum+=c*pw;weights+=pw;uncovered*=1.0-w;}
 vec3 flow=mix(palette0,sum/max(weights,.000001),1.0-uncovered);
 if(structureEnabled>.5){
   // Global tone selects color relationships independently of the local field.
   vec3 low=mix(palette0,palette2,.48),high=mix(palette1,palette4,.48);
   vec3 tonalColor=mix(low,high,smoothstep(.18,.82,tone.r));
   float tonalWeight=mix(.06,.15,structureStrength)*mix(.7,1.0,tone.g);
   flow=mix(flow,tonalColor,tonalWeight);
   // Reserve a quieter role in areas not claimed by composition masks.
   flow=mix(flow,palette5,.16*uncovered);
 }
 // Broad, overlapping pigment fields: irregular soft edges with comparatively
 // stable interiors. Their positions follow analysed anchors, not image shapes.
 if(structureEnabled>.5 && anchorCount>0.0){
   vec3 field=flow;float coverage=0.0;
   for(int i=0;i<8;i++){
     if(float(i)>=anchorCount)break;
     vec2 d=(uv-anchors[i])*aspect;
     vec2 along=tangentField*dot(d,tangentField);
     vec2 shaped=d-along*(.25+.12*coherence);
     // Bias pigment toward the local pull. Opposing pulls keep fields distinct.
     shaped-=pull*length(d)*.42;
     float edge=length(shaped)*(1.0+.30*opposed);
     // Independent scales perturb the *mixing weight* at the edge; the
     // underlying and incoming pigments are actually interpolated there.
     float broad=noise2(p*6.0+float(i)*17.0)-.5;
     float medium=noise2(p*24.0+float(i)*29.0)-.5;
     float fineEdge=noise2(p*85.0+float(i)*41.0)-.5;
     float feather=1.0-smoothstep(mix(.13,.16,colorSeparation),mix(.50,.40,colorSeparation),edge+broad*.055+medium*.022+fineEdge*.006);
     float boundary=4.0*feather*(1.0-feather);
     float glaze=clamp(feather*(mix(.62,.78,colorSeparation)+(noise2(p*11.0+float(i)*13.0)-.5)*.06)+boundary*(medium*.12+fineEdge*.045),0.0,1.0);
     vec3 pigment=i==0 ? palette3 : (mod(float(i),2.0)<.5 ? palette1 : palette2);
     field=perceptualMix(field,pigment,glaze);
     float mask=feather;
     coverage=max(coverage,mask);
   }
   flow=perceptualMix(flow,field,mix(.68,.80,colorSeparation));
 }
 // A low-contrast color field gives the background detail without new objects.
 if(lightSourceCount>0.0){
   float bg=gradientNoise(p*8.0+12.0)*.65+gradientNoise(p*23.0+34.0)*.35;
   float amount=clamp(.12+bg*.30,.02,.23);
   if(structureEnabled>.5) amount*=.15+.35*structureStrength;
   flow=mix(flow,mix(palette1,palette2,clamp(.5+bg,0.0,1.0)),amount);
 }
 vec3 shapeColor=flow;float parity=0.0;
 for(int i=0;i<8;i++){if(float(i)>=boxCount)break;vec4 box=shapeBoxes[i];vec2 delta=abs(uv*resolution-(box.xy+box.zw*.5)*resolution)-box.zw*.5*resolution;float d=length(max(delta,0.0))+min(max(delta.x,delta.y),0.0);float inside=step(d,0.0);parity+=inside-2.0*parity*inside;float depth=clamp(-d/max(min(box.z*resolution.x,box.w*resolution.y)*.5,.001),0.0,1.0);vec3 c=i==0 || i==4 ? palette1 : i==1 || i==5 ? palette2 : palette3;shapeColor=mix(shapeColor,c,inside*(1.0-smoothstep(0.0,1.0,depth)));}
 for(int i=0;i<8;i++){if(float(i)>=circleCount)break;vec3 circle=shapeCircles[i];float radius=max(circle.z*resolution.x,.001),d=length((uv-circle.xy)*resolution)-radius;float inside=step(d,0.0);parity+=inside-2.0*parity*inside;vec3 c=i==0 || i==4 ? palette3 : i==1 || i==5 ? palette1 : palette2;shapeColor=mix(shapeColor,c,inside*(1.0-smoothstep(0.0,1.0,clamp(-d/radius,0.0,1.0))));}
 flow=mix(flow,shapeColor,parity);
 // Three depth strata accumulate optical density independently of source order.
 vec3 layer0=vec3(0.0),layer1=vec3(0.0),layer2=vec3(0.0);
 float density0=0.0,density1=0.0,density2=0.0;
 float noiseSum=0.0,noiseWeight=0.0;
 float shadow=1.0, burnWeight=0.0;vec3 burnSum=vec3(0.0);vec2 screen=uv*resolution;
 float light=0.0,radius=max(1.0,min(resolution.x,resolution.y)*.30);if(gazeCount>.5)light=max(light,1.0-smoothstep(0.0,radius,length(screen-gaze0*resolution)));if(gazeCount>1.5)light=max(light,1.0-smoothstep(0.0,radius,length(screen-gaze1*resolution)));if(gazeCount>2.5)light=max(light,1.0-smoothstep(0.0,radius,length(screen-gaze2*resolution)));
 // Protect predicted focal points; attenuate secondary activity, not the base field.
 float quiet=structureEnabled*quietDepth*texture2D(quietField,uv).r*(1.0-light);
 vec4 surface=texture2D(surfaceField,uv);
 float surfaceMix=structureEnabled*surfaceDepth;
 float textureGain=(1.0-.8*quiet)*mix(1.0,.80+surface.r*.40,surfaceMix);
 float motionGain=1.0-.75*quiet;
 vec2 tangent2=(surface.ba*255.0-128.0)/127.0;
 float alignment=min(1.0,length(tangent2));
 float theta=alignment>.001 ? .5*atan(tangent2.y,tangent2.x) : 0.0;
 vec2 grainAxis=vec2(cos(theta),sin(theta));
 // Choose a stable sign for the unsigned axis, fading across the sign seam.
 float facing=dot(grainAxis,vec2(.8,.6));
 float flowStrength=sqrt(alignment)*motionGain*soundActive*smoothstep(0.0,1.2,droneTime)
                   *smoothstep(0.0,.15,abs(facing));
 vec2 travel=grainAxis*sign(facing)*.115;
 // Both samples advance. Each wraps only while its weight is zero.
 vec2 phase=fract(droneTime*.35+vec2(.5,0.0))-.5;
 float blendPhase=smoothstep(0.0,.5,abs(phase.x));
 float glowMotion=0.0;
 float inkLines=0.0;
 float inkSpot=0.0;
 vec2 brushDrag=vec2(0.0);
 for(int i=0;i<4096;i++){if(float(i)>=sourceCount)break;vec4 shape=sourceTexel(float(i),0.0),pigment=sourceTexel(float(i),1.0),data=sourceTexel(float(i),2.0),params=sourceTexel(float(i),3.0);float sourceSound=sourceTexel(float(i),4.0).x*motionGain;float localBidp=mix(params.x,1.0,sourceSound*.55),localCurve=(.7+params.y*1.8)*(1.0-sourceSound*.45),localDistance=.65+params.z*.7;vec2 drift=vec2(sin(droneTime*.23+params.x*6.28),cos(droneTime*.19+params.y*6.28))*min(resolution.x,resolution.y)*.007*motionGain*soundActive*smoothstep(.025,.45,sourceSound)*smoothstep(0.0,3.0,droneTime);vec2 center=(shape.xy+shape.zw)*.5*resolution+drift;vec2 halfLine=(shape.zw-shape.xy)*.5*resolution*(1.0+sourceSound*.18);vec2 a=center-halfLine,b=center+halfLine,ab=b-a,normal=vec2(-ab.y,ab.x)/max(length(ab),.0001),toA=a-screen,toB=b-screen;float rad=2.0*pixelRatio;float angle=dot(toA,toB)/sqrt((dot(toA,toA)+rad*rad)*(dot(toB,toB)+rad*rad));float bidp=data.x>.1 ? 1.0-2.0*localBidp : mix(1.0,clamp(angle,-1.0,1.0),localBidp);float falloff=data.x>.1 ? max(1.0,data.y*resolution.x*localDistance) : max(1.0,falloffDist*pixelRatio*localDistance);falloff*=mix(1.0,.48+sourceSound*1.2,soundActive);vec2 axis=length(ab)>.001 ? normalize(ab) : vec2(1.0,0.0);
 vec2 pointDelta=screen-a;vec2 pointScale=vec2(1.0+sourceSound*.16,1.0+sourceSound*.11);
 float lineT=clamp(dot(screen-a,ab)/max(dot(ab,ab),.0001),0.0,1.0);
 float lineDistance=length(screen-(a+lineT*ab));

 float glowDistance=falloff*(data.w>.5 ? 1.0 : (1.0+1.1*(clamp(colorDensity,0.0,1.0)-.5)));
 float rawDist=(data.x>.1 ? length(pointDelta/pointScale) : lineDistance/(1.0+sourceSound*.12))/glowDistance;
 if(sourceTexel(float(i),4.0).y>.5 || (artStyle==2 && data.w>.5))continue;

 // Squared projection on the edge normal in doubled-angle coordinates.
 // Narrow the glow across a boundary, not along it. Leave object shadows alone.
 if(fieldMix>0.0 && data.w<.5){
   vec2 offset=data.x>.1 ? pointDelta : screen-(a+lineT*ab);
   float directed=dot(offset,pull)/max(length(offset),1.0);
   rawDist*=1.0+(.50*opposed-.55*directed)*(1.0-.75*quiet);
 }
 if(barrier>0.0 && data.w<.5){
   vec2 ray=data.x>.1 ? pointDelta : screen-(a+lineT*ab);
   vec2 ray2=vec2(ray.x*ray.x-ray.y*ray.y,2.0*ray.x*ray.y)/max(dot(ray,ray),.0001);
   float across=clamp(.5+.5*dot(ray2,normal2),0.0,1.0);
   rawDist*=1.0+barrier*across*1.25;
 }
 // Distort the falloff itself, anchored to the detected source, not a new shape.
 float variationGain=structureEnabled>.5 ? mix(.06,.25,structureStrength)+sourceSound*.50 : .78+sourceSound*1.15;
 float dist=clamp(rawDist,0.0,1.0);
 if(structureEnabled>.5) localCurve*=mix(.78,1.35,structure.r);
 float hierarchy=structureEnabled>.5 ? mix(.55,1.25,params.w) : 1.0;
 float coverage=clamp((1.0-bidp)*(1.0-pow(dist,localCurve))*(data.x>.1 ? 1.0 : intensity)*hierarchy,0.0,1.0);
 if(structureEnabled>.5 && data.x>.5){
   // Local contrast selects a compact or diffuse profile without copying edges.
   float profile=mix(1.35,2.4,clamp((.7+params.y*1.8-.9)/1.3,0.0,1.0));
   coverage=exp(-pow(rawDist,profile)*1.35)*(.35+.38*params.w);
 }
 if(structureEnabled>.5 && data.x>.1 && data.x<.5){
   float profile=mix(1.35,2.4,clamp((.7+params.y*1.8-.9)/1.3,0.0,1.0));
   coverage=exp(-pow(rawDist,profile)*.85)*(.22+.22*params.w);
 }
 // Blend toward a broad Gaussian shoulder as the source grows brighter.
 // This also applies to the special Structure profiles above.
 float softProfile=exp(-rawDist*rawDist*.72);
 float softStrength=data.x>.1 ? (data.x>.5 ? .35+.38*params.w : .22+.22*params.w) : clamp((1.0-bidp)*intensity*hierarchy,0.0,1.0);
 coverage=mix(coverage,softProfile*softStrength,mix(.68,.95,smoothstep(0.0,.8,sourceSound)));
 coverage*=lightGain;
 if(data.w>.5){float shadowCoverage=clamp(coverage*(.55+soundActive*sourceSound*.8),0.0,.9);shadow*=1.0-shadowCoverage;burnSum+=linearize(pigment.rgb)*shadowCoverage;burnWeight+=shadowCoverage;}else { vec3 base=linearize(pigment.rgb);
   // Use the actual light footprint, not the global playback level.
   // Max keeps overlapping glows from amplifying the shared paper motion.
   float localMotion=smoothstep(.025,.45,sourceSound)*smoothstep(.025,.20,coverage)*(1.0-smoothstep(.65,1.55,rawDist));
   glowMotion=max(glowMotion,localMotion);
   vec2 stableA=shape.xy*resolution,stableB=shape.zw*resolution;
   vec2 stableAxis=length(stableB-stableA)>.001 ? normalize(stableB-stableA) : vec2(1.0,0.0);
   vec2 relative=(screen-stableA)/min(resolution.x,resolution.y);
   vec2 local=vec2(dot(relative,stableAxis)*.8,dot(relative,vec2(-stableAxis.y,stableAxis.x)));
   float texture,secondary,fine;
   if(structureEnabled>.5){
     local=relative-tangentField*dot(relative,tangentField)*(coherence*.24)-texturePull;
     vec3 samples=sourceNoise(local,params);
     float amount=localMotion*flowStrength*surfaceMix;
     if(amount>0.0){
       vec3 first=sourceNoise(local-travel*phase.x,params);
       vec3 second=sourceNoise(local-travel*phase.y,params);
       samples=mix(samples,mix(first,second,blendPhase),amount);
     }
     texture=samples.x;secondary=samples.y;fine=samples.z;
   }else{
     vec2 seeded=local+vec2(params.x*7.1,params.y*5.3);
     float morph=motionGain*soundActive*localMotion*(.5-.5*cos(droneTime*(.45+sourceSound*.45)));
     morph=soundActive*clamp(.18*morph+.82*sourceSound,0.0,1.0);
     texture=mix(deepPigment(seeded,params.z,detailLevel,sourceSound),deepPigment(seeded+vec2(17.3,11.7),params.z,detailLevel,sourceSound),morph);
     secondary=simplexNoise(local*mix(9.0,18.0,params.z)+21.0)*.28;
     fine=noise2(local*53.0+vec2(83.0,params.x*11.0))-.5;
   }
   float pigmentMix=smoothstep(-.24,.24,secondary);
   vec3 companion=mix(palette1,structureEnabled>.5 ? palette4 : palette3,params.y);
   vec3 lightColor=mix(base,companion,structureEnabled>.5 ? mix(.03,.12,pigmentMix) : mix(.08,.38,pigmentMix));
   if(structureEnabled>.5){
     vec3 toneColor=mix(mix(palette0,palette2,.35),mix(palette1,palette4,.45),smoothstep(.2,.8,tone.r));
     lightColor=mix(lightColor,toneColor,mix(.04,.12,structureStrength)*(1.0-conflict));
   }
   // A narrower and a wider veil have different densities and palette tints.
   float veil=smoothstep(-.20,.20,secondary+fine*.12);
   float spread=exp(-rawDist*rawDist*.85)*clamp(1.0-bidp,0.0,1.0);
   if(structureEnabled>.5 && data.x>.1) spread=exp(-rawDist*rawDist*.65)*(data.x>.5 ? .65 : .42);
   float veilWeight=spread*(.12+.20*veil)*hierarchy;
   vec3 veilColor=mix(base,mix(palette2,structureEnabled>.5 ? palette4 : palette3,params.z),structureEnabled>.5 ? .08+.08*veil : .22+.18*veil);
   // Keep source pigments distinct where neighbouring colours disagree.
   veilWeight*=(1.0-.65*conflict)*(1.0-.85*quiet);
   float mainDensity=coverage*.8*(1.0-.65*quiet*smoothstep(.15,1.2,rawDist));
   noiseSum+=texture*mainDensity*(.5+variationGain);noiseWeight+=mainDensity;
   float density=(mainDensity+veilWeight)*mix(1.0,.22+sourceSound*2.2,soundActive);
   density=pow(max(density,0.0),1.0+colorSeparation*.5);
   lightColor=(lightColor*mainDensity+veilColor*veilWeight)/max(mainDensity+veilWeight,.00001);
   // Each source transitions within the artwork palette as its note blooms.
   vec3 soundColor=perceptualMix(palette2,structureEnabled>.5 && data.x<.1 ? palette4 : palette3,clamp(.25+.5*params.y+.25*pigmentMix,0.0,1.0));
   lightColor=perceptualMix(lightColor,soundColor,soundActive*smoothstep(.03,.65,sourceSound)*.55);
   vec3 shifted=perceptualMix(lightColor,params.x>.5 ? palette1 : palette2,.22);
   lightColor=perceptualMix(lightColor,shifted,soundActive*sourceSound);
   // Relative size places analysed elements into a coarse depth stratum.
   if(data.z<.18){layer0+=lightColor*density;density0+=density;}
   else if(data.z<.42){layer1+=lightColor*density;density1+=density;}
   else {layer2+=lightColor*density;density2+=density;}
 }}
 // Approximate front-to-back absorption with three translucent planes, not ray marching.
 vec3 color=mix(.12,.38,clamp(shadowLevel,0.0,1.0))*flow*exp2(influence*(.55*broadLight+tonalRelief));
 if(density2>0.0) color=mix(color,mix(flow,layer2/density2,classicMix),1.0-exp(-density2));
 if(density1>0.0) color=mix(color,mix(flow,layer1/density1,classicMix),1.0-exp(-density1));
 if(density0>0.0) color=mix(color,mix(flow,layer0/density0,classicMix),1.0-exp(-density0));
 // The animated texture changes luminance after colors are mixed, so it
 // does not change the relative contribution of differently colored lights.
 if(noiseWeight>0.0) color*=clamp(1.0+textureGain*(noiseSum/noiseWeight)*mix(.24,.85,soundActive),.70,1.30);
 // Preserve the directional color field between focal areas in Structure only.
 if(structureEnabled>.5) color=mix(color,flow*(.55+.25*structureStrength),.23*(1.0-uncovered));
 if(structureEnabled>.5){
   // Pairwise exchange is weakened by high midpoint contrast and frame proximity.
   vec3 relationColor=vec3(0.0);float relationWeight=0.0;
   for(int i=0;i<6;i++){
     if(float(i)>=relationCount)break;
     vec2 a=relations[i].xy*aspect,b=relations[i].zw*aspect;
     vec2 segment=b-a;float len=max(dot(segment,segment),.00001);
     float along=clamp(dot(p-a,segment)/len,0.0,1.0);
     float da=length(p-a),db=length(p-b);
     float strength=exp(-7.0*(da*da+db*db))*relationParams[i].x*(1.0-.85*relationParams[i].y);
     float mode=relationParams[i].z;
     float position=mode>1.5 && mode<2.5 ? smoothstep(.38,.62,along) : along;
     vec3 bridge=perceptualMix(relationColorsA[i],relationColorsB[i],position);
     float middle=4.0*along*(1.0-along);
     if(mode<.5) bridge=perceptualMix(bridge,palette0,middle*.18);
     else if(mode<1.5) bridge=perceptualMix(bridge,palette4,middle*.65);
     else if(mode>2.5) bridge=perceptualMix(bridge,palette5,middle*.72);
     relationColor+=bridge*strength;relationWeight+=strength;
   }
   if(relationWeight>0.0)color=perceptualMix(color,relationColor/relationWeight,1.0-exp(-relationWeight*.40*(1.0-colorSeparation*.25)*(1.0-.7*conflict)));
 }
 // Modulate the composite pigment itself, rather than placing a colored
 // texture on top. Smooth, bounded OKLab offsets keep each local color close
 // to its original role; the image-specific seed remains stable on redraw.
 if(structureEnabled>.5){
   vec2 paperPosition=p-texturePull;
   vec3 paper=paperNoise(paperPosition,grainAxis,alignment,surface,max(aspect.x,aspect.y),surfaceMix);
   float activeGrain=glowMotion*flowStrength;
   if(activeGrain*surfaceMix>0.0){
     vec3 first=paperNoise(paperPosition-travel*phase.x,grainAxis,alignment,surface,max(aspect.x,aspect.y),surfaceMix);
     vec3 second=paperNoise(paperPosition-travel*phase.y,grainAxis,alignment,surface,max(aspect.x,aspect.y),surfaceMix);
     paper=mix(paper,mix(first,second,blendPhase),activeGrain*vec3(surfaceMix,surfaceMix,1.0));
   }
   float medium=paper.x,fine=paper.y;
   float hueNoise=noise2((p+vec2(soundLevel*.05,-soundLevel*.04))*11.0+239.0)-.5;
   vec3 lab=toLab(clamp(color,0.0,1.0));
   float relief=medium*.020+fine*.008;
   relief=mix(relief,relief*.70+paper.z*(.012+.032*surface.r+.085*activeGrain),surfaceMix);
   lab.x=clamp(lab.x+broad*.035+textureGain*relief,0.0,1.0);
   // Vary pigment across procedural marks, without a persistent source-color tint.
   vec2 chromaDelta=(chromatic.ba*255.0-128.0)/127.0;
   lab.yz+=chromaDelta*chromaMix*(.045+.05*chromatic.g)*(hueNoise+medium+fine*.5);
   float angle=0.0;
   mat2 rotation=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
   lab.yz=rotation*lab.yz;
   vec3 varied=fromLab(lab);
   if(min(varied.r,min(varied.g,varied.b))<0.0 || max(varied.r,max(varied.g,varied.b))>1.0){
     float lo=0.0,hi=1.0;
     for(int j=0;j<10;j++){
       float mid=(lo+hi)*.5;vec3 candidate=fromLab(vec3(lab.x,lab.yz*mid));
       if(min(candidate.r,min(candidate.g,candidate.b))>=0.0 && max(candidate.r,max(candidate.g,candidate.b))<=1.0)lo=mid;else hi=mid;
     }
     varied=fromLab(vec3(lab.x,lab.yz*lo));
   }
   color=clamp(varied,0.0,1.0);
 }
 // Very fine, static film-like grain: subtle luminance variation, never a
 // second colored layer. Pixel coordinates keep it fine at any image size.
 if(structureEnabled>.5){
   float grain=hash2(floor(gl_FragCoord.xy))-.5;
   float paper=noise2((p+vec2(soundLevel*.015,-soundLevel*.01))*140.0+47.0)-.5;
   color=clamp(color+textureGain*vec3(grain*.012*(1.0-grainPost)+paper*.008),0.0,1.0);
 }
 float peak=max(color.r,max(color.g,color.b));color*=1.0+attentionGain*light*(1.0-peak);if(burnWeight>0.0){
   if(structureEnabled>.5){
     // Opposing warm/cool tint is computed from the local field, not the
     // frame's palette role. Blend toward a darker linear-RGB color.
     vec3 lab=toLab(clamp(color,0.0,1.0));
     float warmth=smoothstep(-.025,.025,lab.z);
     vec3 cool=linearize(vec3(.20,.32,.65));
     vec3 warm=linearize(vec3(.65,.30,.13));
     vec3 tint=mix(warm,cool,warmth);
     vec3 tinted=color*mix(vec3(1.0),tint,.38)*.72;
     color=mix(color,tinted,(1.0-shadow)*.65);
   }else{
     vec3 burnColor=burnSum/burnWeight;
     vec3 burned=1.0-min(vec3(1.0),(1.0-color)/max(burnColor,vec3(.001)));
     color=mix(color,burned,(1.0-shadow)*.65);
   }
 }color=max(color*(1.0+soundLevel*.20)+soundLevel*.025,vec3(0.0)); 
 // Map only the bright shoulder, with one RGB multiplier so that
 // colored highlights keep their channel ratios rather than turning gray.
 float brightest=max(color.r,max(color.g,color.b));
 float excess=max(0.0,brightest-.45);
 float mapped=.45+excess/(1.0+.4*1.4*excess);
 if(excess>0.0) color*=mapped/brightest;
 vec3 displayColor=encodeSrgb(clamp(color,0.0,1.0));
 // Fine, static chromatic film grain in display space. The correlated
 // component retains luminance texture while independent channels add color.
 vec2 grainPixel=floor(gl_FragCoord.xy);
 float grainL=hash2(grainPixel+vec2(17.0,29.0))-.5;
 vec3 chromaGrain=vec3(hash2(grainPixel+vec2(83.0,11.0)),
                      hash2(grainPixel+vec2(37.0,71.0)),
                      hash2(grainPixel+vec2(59.0,113.0)))-.5;
 float grainStrength=.65+.35*(1.0-abs(2.0*dot(displayColor,vec3(.2126,.7152,.0722))-1.0));
 displayColor=clamp(displayColor+(1.0-grainPost)*textureGain*grainStrength*(vec3(grainL*.024)+chromaGrain*.018),0.0,1.0);
 if(artStyle==2){
   // Dry graphite and bleeding ink on a lightly imperfect paper surface.
   vec2 px=gl_FragCoord.xy/max(pixelRatio,1.0);
   float value=dot(displayColor,vec3(.2126,.7152,.0722));
   // Surface direction is an unsigned axis; choose a stable orientation.
   vec2 inkAxis=grainAxis*sign(dot(grainAxis,vec2(.8,.6)));
   float inkMotion=sqrt(alignment)*surfaceMix*soundActive*smoothstep(0.0,.15,abs(facing));
   vec2 inkPhase=fract(droneTime*.12+vec2(.5,0.0))-.5;
   float inkBlend=smoothstep(0.0,.5,abs(inkPhase.x));
   vec2 drift1=inkAxis*inkPhase.x*inkMotion*.04;
   vec2 drift2=inkAxis*inkPhase.y*inkMotion*.04;
   float wash1=noise2((p-drift1)*35.0+textureSeed)*.55+noise2((p-drift1)*85.0+19.0)*.25;
   float wash2=noise2((p-drift2)*35.0+textureSeed)*.55+noise2((p-drift2)*85.0+19.0)*.25;
   float wash=mix(wash1,wash2,inkBlend);
   vec2 texturePx=px-mix(drift1,drift2,inkBlend)*min(resolution.x,resolution.y)/max(pixelRatio,1.0);
   float fiber=noise2(texturePx*.38+7.0);
   float grain=noise2(texturePx*.75+53.0);
   float compositionVariation=noise2((p-inkCompositionShift)*8.0+textureSeed*.07)-noise2(p*8.0+textureSeed*.07);
   float darkness=clamp((.76-value)*2.25+(wash-.4)*.35+compositionVariation*.8,0.0,1.0);
   // Aperiodic graphite flecks and clouded paper, without repeated hatching.
   vec2 warped=px+vec2(noise2(px*.018+12.0),noise2(px*.021+37.0))*14.0;
   float graphite=noise2(vec2(warped.x*.24,warped.y*.60)+31.0);
   float dust=smoothstep(.58,.83,graphite*.65+grain*.35);
   float ink=smoothstep(.22,.69,darkness+(wash-.4)*.25)*(.84+.16*fiber);
   ink+=dust*smoothstep(.15,.7,darkness)*.18;

   // Combine independent deposits by multiplying their transmittances.
   float pigment=clamp(.81+.25*ink+.19*(wash-.4),.55,.99);
   // Each sounding event deposits a stationary drop, which expands and fades.
   for(int i=0;i<16;i++){
     if(float(i)>=inkDropCount)break;
     vec4 drop=inkDrops[i];
     float age=drop.z;
     float radius=drop.w*mix(.25,1.0,1.0-exp(-age*2.0));
     vec2 delta=(uv-drop.xy)*aspect;
     // A pressed tip leaves a loaded heel and a thinner, sweeping release.
     vec2 q=delta/max(radius,.0001);
     if(dot(q,q)>6.25)continue;
     vec2 seed=drop.xy*137.0;
     float theta=hash2(seed)*6.28318;
     vec2 axis=vec2(cos(theta),sin(theta));
     float stretch=mix(1.02,1.48,hash2(seed+13.0));
     vec2 local=vec2(dot(q,axis)/stretch,dot(q,vec2(-axis.y,axis.x))*stretch);
     float pull=smoothstep(-.72,1.1,local.x);
     local.y+=(hash2(seed+7.0)-.5)*.82*pull*pull;
     local.y*=.88+.64*pull*pull;
     vec2 paperPos=delta/max(drop.w,.001);
     float pool=noise2(paperPos*1.35+seed);
     float edge=(pool-.5)*.37+(noise2(paperPos*4.6+seed+41.0)-.5)*.105;
     float dist=length(local)+edge;
     float wet=smoothstep(.18,.90,pull+.35*(pool-.5));
     float fresh=1.0-smoothstep(.42,1.05,age);
     float width=.14+.40*wet+.13*smoothstep(.25,1.5,age)-.05*fresh*(1.0-wet);
     float body=1.0-smoothstep(.94-width, .96+width*.56,dist);
     float rim=(1.0-smoothstep(.012,.085,abs(dist-.88)))*(1.0-wet);
     float shape=clamp(body*(.78-.39*pull+.15*(pool-.5))+(.075+.04*fresh)*rim,0.0,1.0);
     float opacity=smoothstep(0.0,.10,age)*(1.0-smoothstep(.68,1.85,age));
     inkSpot+=(1.0-inkSpot)*pigment*(shape*opacity);
   }
   // Watercolor-inspired timed brush gesture follows the sounding segment.
   for(int i=0;i<16;i++){
     if(float(i)>=inkStrokeCount)break;
     vec4 line=inkStrokes[i],event=inkStrokeTimes[i];
     vec2 a=line.xy*aspect,b=line.zw*aspect,ab=b-a;
     if(event.w<0.0){
       // A dark centre opens into a softer wash over the first beat.
       vec2 q=(p-.5*(a+b))/max(.5*ab,vec2(.018));
       if(dot(q,q)>4.0)continue;
       float beat=event.x/(-event.w);
       vec2 seed=line.xy*83.0+event.z;
       float cloud=noise2(q*1.7+seed)*.7+noise2(q*5.2+seed+17.0)*.3;
       float dist=length(q)+.40*(cloud-.5);
       float reach=mix(.22,1.18,smoothstep(0.0,1.0,beat));
       float washMask=1.0-smoothstep(.35*reach,1.25*reach,dist);
       float core=1.0-smoothstep(.10,.56,dist);
       float bloom=washMask*(.34+.42*cloud)+.40*core;
       float envelope=smoothstep(0.0,.12,beat)*(1.0-smoothstep(1.6,3.5,event.x));
       inkSpot+=(1.0-inkSpot)*pigment*(min(1.0,bloom)*envelope);
       continue;
     }
     if(event.w>0.0){
       inkSpot+=(1.0-inkSpot)*pigment*(boxBrush(p-a,ab,event.x,event.y,inkSweepEnds[i],event.w,event.z+dot(line,vec4(37.1,71.3,113.7,19.9)),brushDrag));
       continue;
     }
     float len=max(length(ab),.0001),age=event.x;
     float drawTime=max(.45,event.y+.35);
     float progress=smoothstep(0.0,drawTime,age);
     float t=dot(p-a,ab)/(len*len);
     vec2 n=vec2(-ab.y,ab.x)/len;
     float bend=(noise2(vec2(t*3.0,event.z*.17)+17.0)-.5)*.012;
     float distance=abs(dot(p-a,n)-bend);
     float width=.0025+.004*(1.0-clamp(t,0.0,1.0));
     float lineMask=(1.0-smoothstep(width*.35,width*1.4,distance))*smoothstep(-.02,.03,t)*(1.0-smoothstep(progress-.025,progress+.025,t));
     float dry=smoothstep(.18,.65,noise2(p*150.0+event.z)*.65+grain*.35);
     float opacity=smoothstep(0.0,.10,age)*(1.0-smoothstep(drawTime,drawTime+.65,age));
     inkLines+=(1.0-inkLines)*pigment*(lineMask*mix(.45,1.0,dry)*opacity);
   }
   // R: ink, G: graphite. Keep both at intersections for independent fading.
   // BA carry signed displacement, with exact zero at byte 128.
   vec2 packedDrag=sign(brushDrag)*sqrt(min(abs(brushDrag)/.08,vec2(1.0)));
   gl_FragColor=vec4(inkSpot,inkLines,(128.0+127.0*packedDrag)/255.0);
   return;
 }
 gl_FragColor=vec4(displayColor,grainPost>.5 ? textureGain/1.2 : 1.0);
}
