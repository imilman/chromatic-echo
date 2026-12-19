// Select one stage with the corresponding preprocessor definition.

#ifdef VERTEX
attribute vec2 position; void main(){gl_Position=vec4(position,0.0,1.0);}
#else
precision highp float;

#if defined(TONE) || defined(SPACE) || defined(COMBINED)
vec3 encodeSrgb(vec3 c){
  return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(vec3(0.0031308),c));
}
#endif

#if defined(TONE) || defined(SAMPLE) || defined(COMBINED)
vec3 linearize(vec3 c){return mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),c));}
#endif

#if defined(TONE) || defined(SAMPLE)
uniform sampler2D lightBuffer;uniform vec3 background;uniform vec3 ambient0;uniform vec3 ambient1;uniform vec3 ambient2;uniform vec3 ambient3;uniform vec3 temperatureShares;uniform float flowMode;
vec3 field(vec2 uv){
  vec2 d=vec2(.012);
  vec3 center=texture2D(lightBuffer,uv).rgb;
  vec3 nearby=(texture2D(lightBuffer,uv+vec2(d.x,0.)).rgb+texture2D(lightBuffer,uv-vec2(d.x,0.)).rgb+texture2D(lightBuffer,uv+vec2(0.,d.y)).rgb+texture2D(lightBuffer,uv-vec2(0.,d.y)).rgb)*.25;
  vec3 transmission=mix(center,nearby,.35);
  vec2 t=smoothstep(vec2(0.),vec2(1.),uv);
  vec3 ambient=mix(mix(linearize(ambient0),linearize(ambient1),t.x),mix(linearize(ambient2),linearize(ambient3),t.x),t.y);
  vec3 color=linearize(background)*(1.0-flowMode*.25)+ambient*mix(.18,.32,flowMode)+mix(.9,1.2,flowMode)*(1.0-transmission);
  float warmth=clamp(temperatureShares.x-temperatureShares.y,-1.0,1.0);
  return color*vec3(1.0+warmth*.16,1.0+warmth*.025,1.0-warmth*.16);
}
#endif

#if defined(LIGHT) || defined(SPACE)
uniform float pencilMode, pencilPixelRatio;
uniform float pencilAngle, pencilSpacing, pencilLength, pencilCurve, pencilEdgeNoise, pencilEdgeSoftness, pencilDensity;
float pencilHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 pencilDodge(vec3 base, vec3 pigment, float amount){
  return min(base+pigment*clamp(amount,0.0,1.0),vec3(1.0));
}
float pencilNoise(vec2 p){
  vec2 cell=floor(p), f=fract(p);
  f=f*f*(3.0-2.0*f);
  return mix(mix(pencilHash(cell),pencilHash(cell+vec2(1,0)),f.x),
             mix(pencilHash(cell+vec2(0,1)),pencilHash(cell+vec2(1,1)),f.x),f.y);
}
float pencilStrokes(vec2 pixel, float seed){
  vec2 p=pixel/max(pencilPixelRatio,1.0);
  float total=0.0;
  for(int i=0;i<5;i++){
    float angle=pencilAngle+float(i)*.31+seed*.07;
    float c=cos(angle),s=sin(angle);
    vec2 q=vec2(c*p.x-s*p.y,s*p.x+c*p.y);
    float spacing=pencilSpacing+float(i)*.4;
    float row=floor(q.y/spacing);
    float r=pencilHash(vec2(row,seed+float(i)));
    float cell=floor(q.x/pencilLength+r);
    float phase=fract(q.x/pencilLength+r);
    float n=pencilHash(vec2(cell+seed,row));
    // The actual segment length spans 1–100 CSS pixels.
    float strokeLength=1.0+(pencilLength-1.0)*n;
    float bend=(pencilNoise(vec2(q.x*.025,row*.13)+seed)-.5)*pencilCurve;
    bend+=(pencilNoise(vec2(q.x*.075,row*.2)+seed*2.0)-.5)*1.6;
    float across=abs(fract((q.y+bend)/spacing)-.5)*spacing;
    float line=1.0-smoothstep(.12,1.05,across);
    float along=phase*pencilLength;
    float ends=smoothstep(0.0,.5,along)*(1.0-smoothstep(strokeLength,strokeLength+.5,along));
    total+=line*ends*(.35+.65*n);
  }
  return clamp(total*pencilDensity*2.0,0.0,1.0);
}
float pencilShapeMask(float distance, vec2 pixel, float seed){
  vec2 p=pixel/max(pencilPixelRatio,1.0);
  float irregular=(pencilNoise(p*.45+seed)-.5)*pencilEdgeNoise;
  irregular+=(pencilNoise(p*.16-seed)-.5)*5.0;
  return 1.0-smoothstep(-pencilEdgeSoftness,pencilEdgeSoftness,distance+irregular);
}
float pencilEdge(vec2 pixel, vec2 tangent, float distance, float seed){
  vec2 p=pixel/max(pencilPixelRatio,1.0);
  vec2 q=vec2(dot(p,tangent),dot(p,vec2(-tangent.y,tangent.x)));
  float marks=pencilStrokes(q,seed);
  return exp(-abs(distance)*.25)*marks*.55;
}
#endif

#if defined(LIGHT)
uniform float boxShadow;
uniform vec2 resolution; uniform vec4 shape; uniform vec3 color; uniform float intensity; uniform float falloffDist; uniform float bidpScale; uniform float falloffCurve; uniform float pixelRatio; uniform float isPoint; uniform float pointRadius; uniform float flowMode;
void main(){
  vec2 p=vec2(gl_FragCoord.x,resolution.y-gl_FragCoord.y);
  vec2 a=shape.xy*resolution, b=shape.zw*resolution;
  vec2 ab=b-a;vec2 direction=ab/max(length(ab),0.0001);
  vec2 normal=vec2(-direction.y,direction.x), toA=a-p,toB=b-p;
  // A small finite radius prevents a singular dark point at either endpoint.
  float softRadius=2.0*pixelRatio;
  float angle=dot(toA,toB)/sqrt((dot(toA,toA)+softRadius*softRadius)*(dot(toB,toB)+softRadius*softRadius));
  float bidp=isPoint>0.5 ? 1.0-2.0*bidpScale : mix(1.0,clamp(angle,-1.0,1.0),bidpScale);
  float falloff=isPoint>0.5 ? max(1.0,pointRadius*resolution.x) : max(1.0,falloffDist*pixelRatio);
  float distance=isPoint>0.5 ? length(p-a) : abs(dot(normal,a-p));
  float dist=clamp(distance/falloff,0.0,1.0);
  float q=clamp(1.0-(1.0-bidp)*(1.0-pow(dist,falloffCurve)),0.0,1.0);
  if(flowMode>0.5){
    float segmentLength=max(dot(ab,ab),0.0001);
    float along=clamp(dot(p-a,ab)/segmentLength,0.0,1.0);
    vec2 nearest=mix(a,b,along);
    float shortSide=min(resolution.x,resolution.y);
    float scale=isPoint>0.5 ? max(pointRadius*resolution.x*.85,shortSide*.035) : shortSide*.075;
    float proximity=length(p-nearest)/max(scale,1.0);
    float broad=exp(-proximity*proximity*.13);
    float core=exp(-proximity*proximity*1.8);
    float ridge=exp(-pow((proximity-1.15)*2.3,2.0));
    float endFade=isPoint>0.5 ? 1.0 : smoothstep(0.0,.18,along)*smoothstep(0.0,.18,1.0-along);
    float form=.32*broad+.42*core+.18*ridge*endFade;
    q=1.0-clamp(form,0.0,.90);
  }
  vec3 linearColor=mix(color/12.92,pow((color+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),color));
  float coverage=(1.0-q)*intensity;
  if(pencilMode>.5) coverage*=mix(.85,1.15,pencilStrokes(p,dot(shape,vec4(13.0,31.0,47.0,71.0))));
  coverage=clamp(coverage,0.0,1.0);
  // RGB accumulates lights; alpha stores the transmission of box shadows.
  gl_FragColor=vec4(1.0-linearColor*coverage*(1.0-boxShadow),1.0-boxShadow*coverage);
}
#endif

#if defined(TONE) || defined(COMBINED)
uniform vec2 resolution;
uniform vec2 gaze0;uniform vec2 gaze1;uniform vec2 gaze2;uniform float gazeCount;
float attentionLight(){
  vec2 p=vec2(gl_FragCoord.x,resolution.y-gl_FragCoord.y);
  float radius=max(1.0,min(resolution.x,resolution.y)*.30);
  float light=0.0;
  if(gazeCount>0.5) light=max(light,1.0-smoothstep(0.0,radius,length(p-gaze0*resolution)));
  if(gazeCount>1.5) light=max(light,1.0-smoothstep(0.0,radius,length(p-gaze1*resolution)));
  if(gazeCount>2.5) light=max(light,1.0-smoothstep(0.0,radius,length(p-gaze2*resolution)));
  return light;
}
#endif

#if defined(COMBINED)
uniform sampler2D flowBuffer, lightBuffer;
uniform float shadowLevel, classicMix, attentionGain, pencilVisible;
void main(){
  vec2 uv=gl_FragCoord.xy/resolution;
  vec3 flow=linearize(texture2D(flowBuffer,uv).rgb);
  vec4 transmission=texture2D(lightBuffer,uv);
  vec3 energy=1.0-transmission.rgb;
  // Keep unlit planes in shadow so the Classic geometry reads by value,
  // even when its hue is close to the surrounding flow.
  float strength=max(energy.r,max(energy.g,energy.b));
  vec3 shadow=shadowLevel*flow;
  vec3 illuminated=mix(flow,energy,classicMix);
  // Keep the textured color field visible even at 100% Classic.
  if(pencilVisible>.5) illuminated=mix(illuminated,flow,.8);
  vec3 color=mix(shadow,illuminated,strength);
  float lift=attentionGain*attentionLight();
  // Scale all channels equally; ease the gain down near the gamut limit.
  float peak=max(color.r,max(color.g,color.b));
  color*=1.0+lift*(1.0-peak);
  color*=mix(.22,1.0,transmission.a);
  gl_FragColor=vec4(encodeSrgb(color),1.0);
}
#endif

#if defined(TONE)
uniform float exposure;uniform float vibrance;uniform vec3 toneShares;
void main(){
  vec3 color=max(field(gl_FragCoord.xy/resolution)*exposure,vec3(0.0));
  float luminance=dot(color,vec3(0.2126,0.7152,0.0722));
  float mapped=1.0-exp(-1.35*luminance);
  float tonalCurve=clamp(1.0+(toneShares.x-toneShares.z)*.35,0.72,1.28);
  mapped=pow(mapped,tonalCurve);
  color*=mapped/max(luminance,0.00001);
  color/=max(1.0,max(color.r,max(color.g,color.b)));
  vec3 srgb=encodeSrgb(color);
  float gray=dot(srgb,vec3(0.2126,0.7152,0.0722));
  float saturation=max(srgb.r,max(srgb.g,srgb.b))-min(srgb.r,min(srgb.g,srgb.b));
  float factor=max(0.0,1.0+(vibrance-1.0)*(1.0-saturation*0.7));
  vec3 finalColor=clamp(mix(vec3(gray),srgb,factor),0.0,1.0);
  float light=attentionLight();
  // Linear Dodge: add the attention light after the other colors.
  gl_FragColor=vec4(min(finalColor+vec3(light*(.65/3.0)),vec3(1.0)),1.0);
}
#endif

#if defined(SAMPLE)
void main(){
  vec3 color=field(gl_FragCoord.xy/32.0);
  float y=dot(color,vec3(0.2126,0.7152,0.0722));
  gl_FragColor=vec4(vec3(clamp(y,0.0,1.0)),1.0);
}
#endif

#if defined(SPACE)
uniform vec2 resolution;
uniform vec3 palette0, palette1, palette2, palette3;
uniform vec2 anchors[8]; uniform vec4 boundaries[8];
uniform vec3 shapeCircles[8]; uniform vec4 shapeBoxes[8];
uniform float circleCount, boxCount;
uniform float anchorCount, boundaryCount, exposure, vibrance, edgeCharacter, combinedMode, maskPower;
uniform vec2 gaze0, gaze1, gaze2;
uniform float gazeCount;
void main(){
  vec2 uv=vec2(gl_FragCoord.x,resolution.y-gl_FragCoord.y)/resolution;
  vec2 aspect=resolution/min(resolution.x,resolution.y);
  vec2 p=uv*aspect;
  vec3 color=palette0;
  if(combinedMode>.5 && pencilMode>.5) color=pencilDodge(color,palette0,pencilStrokes(gl_FragCoord.xy,97.0));
  vec3 pigmentSum=vec3(0.0);
  float pigmentWeight=0.0;
  float uncovered=1.0;
  float softness=mix(.10,.014,edgeCharacter);
  for(int i=0;i<8;i++){
    if(float(i)>=boundaryCount) break;
    vec2 a=boundaries[i].xy*aspect, b=boundaries[i].zw*aspect;
    vec2 segment=b-a;
    float lengthSquared=max(dot(segment,segment),.000001);
    float along=clamp(dot(p-a,segment)/lengthSquared,0.0,1.0);
    vec2 delta=p-mix(a,b,along);
    float side=(segment.x*delta.y-segment.y*delta.x)/sqrt(lengthSquared);
    float proximity=exp(-dot(delta,delta)*5.0);
    float transition=smoothstep(-softness,softness,side);
    vec3 nextColor=i==0 || i==4 ? palette1 : i==1 || i==5 ? palette2 : palette3;
    float weight=proximity*mix(.12,.52,transition);
    if(combinedMode>.5){
      if(pencilMode>.5) weight*=pencilStrokes(gl_FragCoord.xy,float(i)+1.0);
      float pigment=pow(weight,maskPower);
      if(pencilMode>.5) color=pencilDodge(color,nextColor,weight);
      pigmentSum+=nextColor*pigment;
      pigmentWeight+=pigment;
      uncovered*=1.0-weight;
    } else color=mix(color,nextColor,weight);
  }
  for(int i=0;i<8;i++){
    if(float(i)>=anchorCount) break;
    vec2 d=(uv-anchors[i])*aspect;
    float radius=length(d);
    float halo=exp(-radius*radius*20.0);
    vec3 accent=mix(palette3,palette1,mod(float(i),2.0));
    float weight=halo*.50;
    if(combinedMode>.5){
      if(pencilMode>.5) weight*=pencilStrokes(gl_FragCoord.xy,float(i)+20.0);
      float pigment=pow(weight,maskPower);
      if(pencilMode>.5) color=pencilDodge(color,accent,weight);
      pigmentSum+=accent*pigment;
      pigmentWeight+=pigment;
      uncovered*=1.0-weight;
    } else color=mix(color,accent,weight);
  }
  if(combinedMode>.5 && pencilMode<.5) color=mix(palette0,pigmentSum/max(pigmentWeight,.000001),1.0-uncovered);
  float parity=0.0;
  // Paint each figure over the accumulated field, preserving earlier colors.
  vec3 shapeColor=color;
  for(int i=0;i<8;i++){
    if(float(i)>=boxCount) break;
    vec4 box=shapeBoxes[i];
    vec2 pixel=uv*resolution/max(pencilPixelRatio,1.0);
    vec2 center=(box.xy+box.zw*.5)*resolution/max(pencilPixelRatio,1.0);
    vec2 halfSize=box.zw*.5*resolution/max(pencilPixelRatio,1.0);
    vec2 delta=abs(pixel-center)-halfSize;
    float distance=length(max(delta,0.0))+min(max(delta.x,delta.y),0.0);
    float inside=pencilMode>.5 ? pencilShapeMask(distance,gl_FragCoord.xy,float(i)+40.0) :
      step(box.x,uv.x)*step(box.y,uv.y)*step(uv.x,box.x+box.z)*step(uv.y,box.y+box.w);
    parity=parity+inside-2.0*parity*inside;
    vec3 pigment=i==0 || i==4 ? palette1 : i==1 || i==5 ? palette2 : palette3;
    float stroke=pencilMode>.5 ? pencilStrokes(gl_FragCoord.xy,float(i)+40.0) : 1.0;
    if(pencilMode>.5){
      vec2 tangent=delta.x>delta.y ? vec2(0.0,1.0) : vec2(1.0,0.0);
      stroke=clamp(stroke+pencilEdge(gl_FragCoord.xy,tangent,distance,float(i)+40.0),0.0,1.0);
    }
    float depth=clamp(-distance/max(min(halfSize.x,halfSize.y),.001),0.0,1.0);
    float glow=1.0-smoothstep(0.0,1.0,depth);
    if(pencilMode>.5) shapeColor=pencilDodge(shapeColor,pigment,inside*stroke*glow);
    else shapeColor=mix(shapeColor,pigment,inside*stroke*glow);
  }
  for(int i=0;i<8;i++){
    if(float(i)>=circleCount) break;
    vec3 circle=shapeCircles[i];
    vec2 radial=(uv-circle.xy)*resolution;
    float distance=(length(radial)-circle.z*resolution.x)/max(pencilPixelRatio,1.0);
    float inside=pencilMode>.5 ? pencilShapeMask(distance,gl_FragCoord.xy,float(i)+60.0) :
      step(length(radial),circle.z*resolution.x);
    parity=parity+inside-2.0*parity*inside;
    vec3 pigment=i==0 || i==4 ? palette3 : i==1 || i==5 ? palette1 : palette2;
    float stroke=pencilMode>.5 ? pencilStrokes(gl_FragCoord.xy,float(i)+60.0) : 1.0;
    if(pencilMode>.5){
      vec2 tangent=vec2(-radial.y,radial.x)/max(length(radial),.001);
      stroke=clamp(stroke+pencilEdge(gl_FragCoord.xy,tangent,distance,float(i)+60.0),0.0,1.0);
    }
    float radius=max(circle.z*resolution.x/max(pencilPixelRatio,1.0),.001);
    float depth=clamp(-distance/radius,0.0,1.0);
    float glow=1.0-smoothstep(0.0,1.0,depth);
    if(pencilMode>.5) shapeColor=pencilDodge(shapeColor,pigment,inside*stroke*glow);
    else shapeColor=mix(shapeColor,pigment,inside*stroke*glow);
  }
  if(combinedMode>.5){
    // Keep single-mask coverage; overlapping pigments share it by weight.
    color=mix(color,shapeColor,parity);
    gl_FragColor=vec4(encodeSrgb(color),1.0);
    return;
  }
  color=mix(color,shapeColor,parity);
  color=clamp(color*exposure,0.0,1.0);
  float gray=dot(color,vec3(.2126,.7152,.0722));
  color=clamp(mix(vec3(gray),color,vibrance),0.0,1.0);
  float light=0.0, radius=.30*min(resolution.x,resolution.y);
  vec2 screen=uv*resolution;
  if(gazeCount>.5) light=max(light,1.0-smoothstep(0.0,radius,length(screen-gaze0*resolution)));
  if(gazeCount>1.5) light=max(light,1.0-smoothstep(0.0,radius,length(screen-gaze1*resolution)));
  if(gazeCount>2.5) light=max(light,1.0-smoothstep(0.0,radius,length(screen-gaze2*resolution)));
  gl_FragColor=vec4(min(color+vec3(light*(.65/3.0)),vec3(1.0)),1.0);
}
#endif


#endif
