// Equation: один фрагментный проход SPACE.
// Вершинный шейдер и буферы предоставляет vector-shader.js.
precision highp float;

#ifdef SPACE
uniform vec2 resolution;
uniform vec3 palette0, palette1, palette2, palette3;
uniform vec4 boundaries[8];
uniform vec2 anchors[8];
uniform float boundaryCount, anchorCount, edgeCharacter;

// Каждый источник хранится в трёх texel: координаты, цвет и параметры.
uniform sampler2D sources;
uniform float sourceCount, sourceTextureWidth, palettePhase;
uniform float falloffDist, bidpScale, falloffCurve, pixelRatio, intensity;
vec4 sourceTexel(float source, float part) {
  return texture2D(sources, vec2((source*3.0+part+.5)/sourceTextureWidth,.5));
}
// OKLCh: интерполяция светлоты, цветности и кратчайшей дуги оттенка.
vec3 rgbToLab(vec3 c) {
  vec3 linear=mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
  vec3 lms=vec3(dot(linear,vec3(.4122214708,.5363325363,.0514459929)),
                dot(linear,vec3(.2119034982,.6806995451,.1073969566)),
                dot(linear,vec3(.0883024619,.2817188376,.6299787005)));
  lms=pow(max(lms,vec3(0.0)),vec3(1.0/3.0));
  return vec3(dot(lms,vec3(.2104542553,.7936177850,-.0040720468)),
              dot(lms,vec3(1.9779984951,-2.4285922050,.4505937099)),
              dot(lms,vec3(.0259040371,.7827717662,-.8086757660)));
}
vec3 labToLinear(vec3 lab) {
  vec3 lms=vec3(lab.x+.3963377774*lab.y+.2158037573*lab.z,
                lab.x-.1055613458*lab.y-.0638541728*lab.z,
                lab.x-.0894841775*lab.y-1.2914855480*lab.z);
  lms=lms*lms*lms;
  return vec3(dot(lms,vec3(4.0767416621,-3.3077115913,.2309699292)),
              dot(lms,vec3(-1.2684380046,2.6097574011,-.3413193965)),
              dot(lms,vec3(-.0041960863,-.7034186147,1.7076147010)));
}
// Взвешенное среднее OKLCh: оттенки усредняются как направления на круге.
vec3 labToLch(vec3 lab) {
  float chroma=length(lab.yz);
  return vec3(lab.x,chroma,chroma>0.00001 ? atan(lab.z,lab.y) : 0.0);
}
vec3 lchToRgb(vec3 lch) {
  vec2 chroma=vec2(cos(lch.z),sin(lch.z))*lch.y;
  vec3 linear=labToLinear(vec3(lch.x,chroma));
  if(min(linear.r,min(linear.g,linear.b))<0.0 || max(linear.r,max(linear.g,linear.b))>1.0) {
    float lo=0.0,hi=1.0;
    for(int j=0;j<12;j++){
      float mid=(lo+hi)*.5;
      vec3 rgb=labToLinear(vec3(lch.x,chroma*mid));
      if(min(rgb.r,min(rgb.g,rgb.b))>=0.0 && max(rgb.r,max(rgb.g,rgb.b))<=1.0) lo=mid;
      else hi=mid;
    }
    linear=labToLinear(vec3(lch.x,chroma*lo));
  }
  linear=clamp(linear,0.0,1.0);
  return mix(linear*12.92,1.055*pow(linear,vec3(1.0/2.4))-.055,step(vec3(.0031308),linear));
}
void addPigment(vec3 rgb,float weight,inout vec2 lc,inout vec2 hue,inout float sum) {
  vec3 lch=labToLch(rgbToLab(rgb));
  lc+=lch.xy*weight;
  hue+=vec2(cos(lch.z),sin(lch.z))*lch.y*weight;
  sum+=weight;
}
// Косинусная палитра: один оборот параметра даёт непрерывный цикл.
vec3 palette(float t) {
  vec3 a=vec3(.50), b=vec3(.50), c=vec3(1.0), d=vec3(.00,.33,.67);
  return a+b*cos(6.28318*(c*t+d));
}
void main(){
  vec2 uv=vec2(gl_FragCoord.x,resolution.y-gl_FragCoord.y)/resolution;
  vec2 p=uv*resolution, aspect=resolution/min(resolution.x,resolution.y);
  vec2 fieldPoint=uv*aspect;
  vec2 lc=vec2(0.0),hue=vec2(0.0);
  float totalWeight=0.0;
  addPigment(palette0,1.0,lc,hue,totalWeight);
  float softness=mix(.10,.014,edgeCharacter);
  for(int i=0;i<8;i++){
    if(float(i)>=boundaryCount) break;
    vec2 a=boundaries[i].xy*aspect,b=boundaries[i].zw*aspect,segment=b-a;
    float along=clamp(dot(fieldPoint-a,segment)/max(dot(segment,segment),.000001),0.0,1.0);
    vec2 delta=fieldPoint-mix(a,b,along);
    float side=(segment.x*delta.y-segment.y*delta.x)/max(length(segment),.001);
    float weight=exp(-dot(delta,delta)*5.0)*mix(.12,.52,smoothstep(-softness,softness,side));
    vec3 pigment=i==0 || i==4 ? palette1 : i==1 || i==5 ? palette2 : palette3;
    addPigment(pigment,weight,lc,hue,totalWeight);
  }
  for(int i=0;i<8;i++){
    if(float(i)>=anchorCount) break;
    vec2 delta=(uv-anchors[i])*aspect;
    addPigment(mod(float(i),2.0)<.5 ? palette3 : palette1,exp(-dot(delta,delta)*20.0)*.5,lc,hue,totalWeight);
  }
  float hueAngle=length(hue)>.00001 ? atan(hue.y,hue.x) : 0.0;
  // При взаимной компенсации оттенков их общая цветность стремится к нулю.
  vec3 field=lchToRgb(vec3(lc.x/totalWeight,length(hue)/totalWeight,hueAngle));
  // Источники добавляют цвет в общую нормированную смесь, а не
  // накапливают яркость по каналам до белого.
  vec2 lightLC=vec2(0.0), lightHue=vec2(0.0);
  float lightWeight=0.0;
  for(int i=0;i<4096;i++){
    if(float(i)>=sourceCount) break;
    vec4 shape=sourceTexel(float(i),0.0), pigment=sourceTexel(float(i),1.0), data=sourceTexel(float(i),2.0);
    vec2 a=shape.xy*resolution,b=shape.zw*resolution,ab=b-a;
    vec2 direction=ab/max(length(ab),.0001),normal=vec2(-direction.y,direction.x),toA=a-p,toB=b-p;
    float radius=2.0*pixelRatio;
    float angle=dot(toA,toB)/sqrt((dot(toA,toA)+radius*radius)*(dot(toB,toB)+radius*radius));
    float size=clamp(data.z,0.0,1.0);
    float localBidp=mix(.55,1.0,smoothstep(.03,.65,size));
    float localCurve=mix(1.2,2.8,smoothstep(.03,.65,size));
    float bidp=data.x>.5 ? 1.0-2.0*localBidp : mix(1.0,clamp(angle,-1.0,1.0),localBidp);
    float falloff=data.x>.5 ? max(1.0,data.y*resolution.x) : max(1.0,min(resolution.x,resolution.y)*mix(.10,.38,smoothstep(.03,.65,size)));
    float distance=data.x>.5 ? length(p-a) : abs(dot(normal,a-p));
    float dist=clamp(distance/falloff,0.0,1.0);
    float coverage=clamp((1.0-bidp)*(1.0-pow(dist,localCurve))*intensity,0.0,1.0);
    float weight=3.0*coverage*coverage;
    addPigment(pigment.rgb,weight,lightLC,lightHue,lightWeight);
  }
  // Фон сохраняет вес, источники конкурируют по локальной силе.
  // Это не зависит от порядка элементов и не складывает их в белый.
  vec3 fieldLch=labToLch(rgbToLab(field));
  vec2 sumLC=fieldLch.xy;
  vec2 sumHue=vec2(cos(fieldLch.z),sin(fieldLch.z))*fieldLch.y;
  sumLC+=lightLC;
  sumHue+=lightHue;
  vec2 averaged=vec2(sumLC.x,length(sumHue))/(1.0+lightWeight);
  // Контрастируем воспринимаемую светлоту, не обрезая отдельные каналы.
  averaged.x=mix(averaged.x,smoothstep(0.0,1.0,averaged.x),.65);
  // Смешиваем компоненты цвета напрямую: при компенсации оттенков цветность
  // плавно стремится к нулю, без скачка направления и искусственного залома.
  vec2 finalChroma=sumHue/(1.0+lightWeight);
  float finalHue=length(finalChroma)>0.00001 ? atan(finalChroma.y,finalChroma.x) : 0.0;
  vec3 result=lchToRgb(vec3(averaged.x,length(finalChroma),finalHue));
  // Мягкая белая точка и умеренная гамма сохраняют запас в светах.
  float white=1.4;
  vec3 mapped=result*(1.0+result/(white*white))/(1.0+result);
  gl_FragColor=vec4(pow(mapped,vec3(1.0/1.5)),1.0);
}
#endif
