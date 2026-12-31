const input = document.querySelector('#file-input');
const dropzone = document.querySelector('#dropzone');
const preview = document.querySelector('#preview');
const replaceThumbnail = document.querySelector('#replace-thumbnail');
const emptyState = document.querySelector('#empty-state');
const previewState = document.querySelector('#preview-state');
const message = document.querySelector('#message');
const imageFrame = document.querySelector('.image-frame');
const controls = document.querySelector('#layer-controls');
const names = ['vertical', 'horizontal', 'diagonal', 'points', 'faces', 'objects'];
const colors = { vertical: '#ffde59', horizontal: '#41eaff', diagonal: '#ff648f', points: '#e2a3ff', faces: '#ff9d39', objects: '#ffb3dd' };
let currentUrl, requestId = 0, analysisWorker, colorWorker, lastResult, colorResult, diagnosticsResult;
const shade = document.querySelector('#image-shade');
const allLayers = document.querySelector('#all-layers');
const shadeOpacity = document.querySelector('#shade-opacity');
const shadeControls = document.querySelector('#shade-controls');
const imageMode = document.querySelector('#image-mode');
const colorSpaceView = document.querySelector('#color-space-view');
const localGazeAvailable = location.protocol === 'file:';
if (!localGazeAvailable) {
  const gazeToggle = document.querySelector('#gaze-layer-toggle');
  gazeToggle.checked = false;
  gazeToggle.closest('label').hidden = true;
}
const mapLayers = [
  {
    name: 'saliency', create: createSaliencyMap,
    loading: 'Detecting salient objects…',
    failure: 'The salient object detector did not start. Check your internet connection. Select Salient objects again.'
  },
  {
    name: 'gaze', create: createGazeMap,
    loading: 'Predicting areas of attention…',
    failure: 'The app could not predict attention. Start the local DeepGaze helper. Select Predicted attention again.'
  }
].map(layer => ({
  ...layer,
  view: document.querySelector(`#${layer.name}-view`),
  toggle: document.querySelector(`#${layer.name}-layer-toggle`),
  status: document.querySelector(`#${layer.name}-status`)
}));
let mapImage;
let vectorShader = null, shaderFrame = 0;
const shaderVersion='structure';
const shaderStyle=document.querySelector('#shader-style');
const inkControls=document.querySelector('#ink-controls');
const inkSliders=[...inkControls.querySelectorAll('input[type="range"]')];
const inkSettings=()=>Object.fromEntries(inkSliders.map(input=>[input.id.slice(4),input.valueAsNumber/50]));
const watercolorControls=document.querySelector('#watercolor-controls');
const mixControls=document.querySelector('#mix-controls');
const mixGroups=document.querySelector('.mix-groups');
const watercolorSliders=[...watercolorControls.querySelectorAll('input[type="range"]')];
const watercolorSettings=()=>Object.fromEntries(watercolorSliders.map(input=>[input.id.slice('watercolor-'.length),input.valueAsNumber/50]));
for(const input of [...watercolorSliders,...inkSliders])input.addEventListener('input',()=>{
  document.getElementById(input.id+'-value').textContent=input.value+'%';
  scheduleVectorShader();
});
shaderStyle.addEventListener('change',()=>{
  const watercolor=shaderStyle.value==='1';
  inkControls.hidden=shaderStyle.value!=='2';
  watercolorControls.hidden=!watercolor;
  mixControls.hidden=watercolor || shaderStyle.value==='2';
  mixGroups.hidden=watercolor || shaderStyle.value==='2';
  paletteButton.hidden=false;
  updatePaletteProgress();scheduleVectorShader();
});
const dnaControls=createDNAControls(scheduleVectorShader);
const mixSettings=dnaControls.settings;
let autoShaderSettings={falloffDist:100,bidpScale:.33,falloffCurve:.75};
const paletteButton=document.querySelector('#shader-randomize');
const paletteProgress=paletteButton.querySelector('.palette-progress');
watercolorControls.hidden=true;
mixControls.hidden=false;
mixGroups.hidden=false;
paletteButton.hidden=false;
let paletteWasActive=false, paletteFinishTimer=0;
function finishProgress(button, bar){
  bar.hidden=false; button.dataset.waiting='false';
  requestAnimationFrame(()=>{ bar.style.setProperty('--palette-progress',1); });
  return setTimeout(()=>{bar.hidden=true; bar.style.setProperty('--palette-progress',0);},400);
}
function updatePaletteProgress(){
  const transition=shaderStyle.value==='0' ? vectorShader?.paletteProgress() : shaderStyle.value==='2' ? vectorShader?.inkProgress() : null;
  const progress=shaderStyle.value==='1' ? soundscape.watercolorPaletteProgress() : transition===null ? null : {waiting:false,value:transition};
  if(!progress && paletteWasActive){ paletteWasActive=false; clearTimeout(paletteFinishTimer); paletteFinishTimer=finishProgress(paletteButton,paletteProgress); }
  if(!progress){ paletteButton.title=''; paletteButton.setAttribute('aria-label','Change palette'); return; }
  paletteWasActive=true; clearTimeout(paletteFinishTimer); paletteProgress.hidden=false;
  paletteButton.dataset.waiting=String(Boolean(progress?.waiting));
  paletteProgress.style.setProperty('--palette-progress',progress?.value ?? 0);
  paletteButton.title=shaderStyle.value==='1' ? (progress.waiting ? 'Waiting for the next sounding figure' : 'Applying to the next sounding figure') : 'Changing palette';
  paletteButton.setAttribute('aria-label',shaderStyle.value==='1' ? 'Change palette; waiting for the next sounding figure' : 'Change palette; transition in progress');
}
paletteButton.addEventListener('click',()=>{
  if(!vectorShader)return;
  if(shaderStyle.value==='2')vectorShader.changeInk();
  else vectorShader.randomize(shaderVersion,shaderStyle.value==='0');
  if(shaderStyle.value==='1')soundscape.waitForWatercolorPalette();
  updatePaletteProgress();
  scheduleVectorShader();
});
function applyAutoShaderSettings() {
  if(!lastResult || !diagnosticsResult) return;
  const {result,width,height}=lastResult,rect=preview.getBoundingClientRect();
  if(!rect.width || !rect.height) return;
  const centers=[];
  for(const name of ['vertical','horizontal','diagonal']) for(const line of result[name] || []) {
    if(line.accentAxis) continue;
    centers.push({x:(line.x1+line.x2)/(2*width)*rect.width,y:(line.y1+line.y2)/(2*height)*rect.height});
  }
  for(const p of result.points || []) centers.push({x:p.x/width*rect.width,y:p.y/height*rect.height});
  for(const name of ['faces','objects']) for(const b of result[name] || []) centers.push({x:(b.x+b.width/2)*rect.width,y:(b.y+b.height/2)*rect.height});
  const minDimension=Math.min(rect.width,rect.height),nearest=[];
  for(let i=0;i<centers.length;i++) {let best=Infinity;for(let j=0;j<centers.length;j++) if(i!==j) {const d=Math.hypot(centers[i].x-centers[j].x,centers[i].y-centers[j].y);if(d>minDimension*.02) best=Math.min(best,d);} if(Number.isFinite(best)) nearest.push(best);}
  nearest.sort((a,b)=>a-b);
  const spacing=nearest.length ? nearest[Math.floor(nearest.length/2)] : minDimension*.22;
  const d=diagnosticsResult,edgeRatio=d.sharp/Math.max(.001,d.sharp+d.soft),detail=d.fine/Math.max(.001,d.fine+d.coarse);
  const contrast=Math.min(1,Math.abs(d.lightContrast)/60+Math.abs(d.satContrast));
  // Map visual evidence directly into the automatic 0.33–0.90 interval.
  const strongEdges=Math.min(1,d.sharp/.12), gradient=Math.min(1,d.coarse/10);
  const saturation=Math.max(0,Math.min(1,d.saturation || 0));
  const tonalSpread=Math.min(1,4*(d.tones?.[0] || 0)*(d.tones?.[2] || 0));
  const visualEnergy=.3*strongEdges+.25*gradient+.2*saturation+.15*contrast+.1*tonalSpread;
  autoShaderSettings={falloffDist:Math.round(Math.max(100,Math.min(600,spacing*1.15))),bidpScale:Math.round(Math.min(.90,.33+.57*visualEnergy)*100)/100,falloffCurve:Math.round(Math.max(.75,Math.min(2,.8-.5*edgeRatio+.15*detail))*20)/20};
  scheduleVectorShader();
}
let soundVisualLevel=0, soundVisualFrame=0, soundVisualLast=0, soundVisualTick=0, soundVisualPaused=false;
function renderVectorShader(exportFullResolution=false) {
  if(colorSpaceView.hidden) return true;
  if(!vectorShader) vectorShader=createVectorShader(colorSpaceView);
  if(!vectorShader) return false;
  const enabled=Object.fromEntries(names.map(name=>[name,markupVisible ? layerInputs[name].checked : Boolean(savedLayerState?.[name])]));
  vectorShader.draw(lastResult?.result,lastResult?.width,lastResult?.height,enabled,colors,preview.getBoundingClientRect(),{version:shaderVersion,artStyle:Number(shaderStyle.value),drawSoundContours:soundscape.drawContours,watercolorSettings:watercolorSettings(),inkSettings:inkSettings(),fluidPlaying:soundPlaying,fluidPaused:soundVisualPaused,tonalMap,exportFullResolution,...autoShaderSettings,...mixSettings,composition:tonalMap?.composition,surfaceField:tonalMap?.raw.surfaceField,quietField:tonalMap?.raw.quietField,chromaField:tonalMap?.raw.chromaField,boundaryField:tonalMap?.raw.boundaryField,tonalField:tonalMap?.raw.field,maskPower:2-.85*soundVisualLevel,attentionGain:.10+.38*soundVisualLevel, soundVisualLevel,soundVisualActive:(soundPlaying || soundVisualPaused),soundDroneTime:soundscape.dronePhase(),inkSoundEvent:soundscape.latestVisualEvent(),inkDrops:soundscape.inkDrops(tonalMap?.composition),inkBrushStrokes:soundscape.inkBrushStrokes(),inkCircleWaves:soundscape.inkCircleWaves(),soundVisualForSource:(soundPlaying || soundVisualPaused) ? soundscape.visualLevel : null,diagnostics:diagnosticsResult,imageId:requestId,sourceWidth:mapImage?.naturalWidth,sourceHeight:mapImage?.naturalHeight,gazePeaks:(markupVisible ? mapLayers[1].toggle.checked : savedLayerState?.gaze) && mapLayers[1].ready ? mapLayers[1].peaks : []});
  updatePaletteProgress();
  if((shaderStyle.value==='0' && vectorShader.paletteProgress()!==null) || (shaderStyle.value==='2' && vectorShader.inkProgress()!==null))scheduleVectorShader();
  return true;
}
function showSaveFlash(){
  imageFrame.querySelector('.save-flash')?.remove();
  const flash=document.createElement('div');
  flash.className='save-flash';flash.setAttribute('aria-hidden','true');
  imageFrame.append(flash);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animation=flash.animate(reduced ? [{opacity:1},{opacity:1}] : [{opacity:1},{opacity:1,offset:.22},{opacity:0}],{duration:reduced ? 220 : 550,fill:'forwards'});
  animation.finished.then(()=>flash.remove()).catch(()=>flash.remove());
}
function saveColorSpaceImage(){
  const status=document.querySelector('#shader-save-status');
  status.hidden=true;
  try {
    if(!lastResult || !mapImage || colorSpaceView.hidden || !renderVectorShader(true))throw new Error('The image is not ready to save.');
    const data=colorSpaceView.toDataURL('image/png');
    if(data==='data:,')throw new Error('The image could not be exported at double the displayed size.');
    showSaveFlash();
    const link=document.createElement('a');
    link.href=data;
    link.download='chromatic-echo-color-space.png';
    link.click();
  } catch(error) {
    status.textContent=error.message || 'The image could not be saved.';
    status.hidden=false;
  } finally {
    scheduleVectorShader();
  }
}
document.querySelector('#shader-save').addEventListener('click',saveColorSpaceImage);
const shaderMenu=document.querySelector('#shader-context-menu');
imageFrame.addEventListener('contextmenu',event=>{
  if(colorSpaceView.hidden)return;
  event.preventDefault();
  shaderMenu.hidden=false;
  const x=Math.min(event.clientX,Math.max(0,innerWidth-shaderMenu.offsetWidth));
  const y=Math.min(event.clientY,Math.max(0,innerHeight-shaderMenu.offsetHeight));
  shaderMenu.style.left=x+'px';
  shaderMenu.style.top=y+'px';
  document.querySelector('#shader-context-save').focus();
});
document.querySelector('#shader-context-save').addEventListener('click',()=>{
  shaderMenu.hidden=true;
  saveColorSpaceImage();
});
document.addEventListener('pointerdown',event=>{if(!shaderMenu.contains(event.target))shaderMenu.hidden=true;});
document.addEventListener('keydown',event=>{if(event.key==='Escape')shaderMenu.hidden=true;});
window.addEventListener('resize',()=>{shaderMenu.hidden=true;});
function scheduleVectorShader() {
  if(colorSpaceView.hidden || shaderFrame) return;
  shaderFrame=requestAnimationFrame(()=>{shaderFrame=0;renderVectorShader();});
}
function mapLayerEnabled(layer) {
  if (layer.name === 'gaze' && !localGazeAvailable) return false;
  return (layer.toggle.checked && (colorSpaceView.hidden || layer.name === 'gaze')) || (layer.name==='gaze' && !document.querySelector('#soundscape-view').hidden);
}

function updateMapLayer(layer) {
  const enabled = Boolean(mapImage && mapLayerEnabled(layer));
  layer.view.hidden = !enabled || !layer.ready || !colorSpaceView.hidden;
  if (layer.name === 'gaze') document.querySelector('#gaze-markers').toggleAttribute('hidden', layer.view.hidden);
  layer.status.hidden = !enabled || layer.ready;
  if(layer.name==='saliency') document.querySelector('#saliency-spinner').hidden = !enabled || layer.ready;
  if (!enabled || layer.ready || layer.request) return;
  const image = mapImage;
  layer.status.textContent = layer.loading;
  if(layer.name==='gaze') document.querySelector('#sound-attention-status').textContent='Loading predicted attention…';
  layer.request = layer.create(image, () => image === mapImage).then(result => {
    const map = result?.display || result;
    if (!map || image !== mapImage) return;
    layer.evidence = result.evidence || map;
    layer.peaks = result.peaks || [];
    if (layer.name === 'gaze') {
      const markers = document.querySelector('#gaze-markers');
      const radius = Math.max(4, Math.min(map.width, map.height) * .017);
      markers.setAttribute('viewBox', `0 0 ${map.width} ${map.height}`);
      markers.replaceChildren();
      for (const [index, [x, y]] of layer.peaks.entries()) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const cx = x * map.width, cy = y * map.height;
        path.setAttribute('d', `M ${cx - radius} ${cy} H ${cx + radius} M ${cx} ${cy - radius} V ${cy + radius}`);
        path.setAttribute('class', index ? 'gaze-cross' : 'gaze-cross gaze-cross-primary');
        markers.append(path);
      }
    }
    layer.view.width = map.width;
    layer.view.height = map.height;
    layer.view.getContext('2d').putImageData(map, 0, 0);
    layer.ready = true;
    if(layer.name==='gaze') document.querySelector('#sound-attention-status').textContent='';
    updateFusedAnalysis();
    scheduleVectorShader();
    updateMapLayer(layer);
  }).catch(error => {
    if (image !== mapImage) return;
    layer.request = null;
    if (!mapLayerEnabled(layer)) return;
    console.error(error);
    if(layer.name==='gaze') document.querySelector('#sound-attention-status').textContent='Predicted attention unavailable. Start the local DeepGaze helper.';
    layer.status.textContent = layer.name === 'gaze' && error instanceof RangeError
      ? error.message : layer.failure;
    layer.toggle.checked = false;
    if(layer.name==='saliency') document.querySelector('#saliency-spinner').hidden = true;
  });
}
let baseAnalysis = null;
function updateFusedAnalysis() {
  if (!lastResult || !baseAnalysis) return;
  const maps = mapLayers.filter(layer => (markupVisible ? layer.toggle.checked : savedLayerState?.[layer.name]) && layer.ready).map(layer => layer.evidence);
  const {width, height} = lastResult;
  lastResult.result = fuseAnalysis(baseAnalysis, width, height, maps);
  if(tonalMap){
    const saliency=maps.includes(mapLayers[0].evidence)?mapLayers[0].evidence:null;
    const gaze=maps.includes(mapLayers[1].evidence)?mapLayers[1].peaks:[];
    const centers=compositionCenters(tonalMap,saliency,gaze);
    tonalMap.composition=compositionField(width,height,centers,lastResult.result);
    tonalMap.dna=artworkDNA(tonalMap.measures,tonalMap.composition);
    tonalMap.music=musicDNA(tonalMap.dna);
    dnaControls.update(tonalMap.dna, tonalMap.composition.centers, width, height, mapImage.naturalWidth / mapImage.naturalHeight);
    showTones();
  }
  drawLayers(lastResult.result, width, height);
  updateLayerAvailability();
  applyAutoShaderSettings();
}
let toneMode='', toneScale='raw';
const toneCanvas=document.querySelector('#tone-map');
const toneChoices=[...document.querySelectorAll('[name="tone-choice"]')];
const toneScaleChoices=[...document.querySelectorAll('[name="tone-scale-choice"]')];
const tonalHints={composition:'Field directions and opposing pulls',surfaceDensity:'Bright: dense texture',surfaceScale:'Bright: fine · dark: coarse or smooth',surfaceDirection:'Lines: local direction · brightness: alignment',negative:'White: quiet areas',tension:'Bright: strong local color contrast',colorAccent:'Bright: rare, locally distinct colors',hardness:'Bright: strong, continuous edges',accent:'White: light · black: dark · gray: neutral',detail:'Fine − medium · absolute difference ×4',light:'Grayscale brightness',binary:'Two tonal classes',ternary:'Three tonal classes',masses:'Connected tonal regions'};
const tonalNotes=Object.fromEntries(toneChoices.map(choice=>{
  const note=document.createElement('small');
  note.className='tonal-hint'; note.id='tonal-hint-'+choice.value;
  choice.setAttribute('aria-describedby',note.id);
  const label=choice.closest('label'), item=document.createElement('div');
  item.className='tonal-item'; label.before(item); item.append(label,note);
  return [choice.value,note];
}));
let tonalMap=null;
function showTones(){
  const mode=toneMode;
  const view=imageMode.querySelector(':checked')?.value;
  toneCanvas.hidden=!tonalMap || !mode || view!=='source';
  for(const choice of toneChoices) choice.checked=choice.value===mode;
  for(const choice of toneScaleChoices) choice.checked=choice.value===toneScale;
  for(const [key,note] of Object.entries(tonalNotes)) { note.textContent=tonalHints[key]; note.hidden=key!==mode; }
  if(tonalMap){
    const map=tonalMap[toneScale];
    for(const [key,cuts] of [['binary',map.two],['ternary',map.three]])
      tonalNotes[key].textContent=tonalHints[key]+' · '+(cuts.length?'Thresholds: '+cuts.join(' / '):'No tonal split');
    tonalNotes.masses.textContent=tonalHints.masses+' · '+map.regions+' regions · '+map.masses.length+' ≥ 1% · '+Math.round(100*map.masses.reduce((s,m)=>s+m.share,0))+'% covered';
    tonalNotes.negative.textContent=tonalHints.negative+' · '+Math.round(tonalMap.raw.quietShare*100)+'% at ≥ 50%';
    if(tonalMap.composition){
      const legend={geometry:'L lines',tone:'T tone',color:'C color',contrast:'K contrast',saliency:'S saliency',gaze:'G predicted gaze'};
      const keys=[...new Set(tonalMap.composition.centers.map(c=>legend[c.kind]))];
      tonalNotes.composition.textContent=keys.length ? [...keys,'orange: opposing pulls'].join(' · ') : 'No distinct centers';
    }
  }
  if(toneCanvas.hidden)return;
  const composite=mode==='composition' || mode.startsWith('surface') || mode==='negative' || mode==='tension' || mode==='colorAccent' || mode==='hardness' || mode==='detail' || mode==='accent';
  const map=tonalMap[composite?'raw':toneScale];
  if(mode==='composition'){
    if(!tonalMap.composition){toneCanvas.hidden=true;return;}
    drawComposition(toneCanvas,tonalMap.composition,map.width,map.height);
  } else drawTones(toneCanvas,map,mode);
}
for(const tab of document.querySelectorAll('[name="tonal-page"]')) tab.addEventListener('change',()=>{
  for(const page of document.querySelectorAll('[name="tonal-page"]'))
    document.getElementById(page.getAttribute('aria-controls')).hidden=!page.checked;
});
document.querySelector('#tonal-show-original').addEventListener('click',()=>{toneMode='';showTones();});
for(const choice of toneChoices) choice.addEventListener('change',()=>{toneMode=choice.value;showTones();});
for(const choice of toneScaleChoices) choice.addEventListener('change',()=>{toneScale=choice.value;showTones();});
imageMode.addEventListener('change',event=>{
  shaderMenu.hidden=true;
  colorSpaceView.hidden=event.target.value!=='color-space';
  if(colorSpaceView.hidden)clearWatercolorTransition();
  document.querySelector('#soundscape-view').hidden=event.target.value!=='soundscape';
  if(!colorSpaceView.hidden && !renderVectorShader()) {
    message.textContent='Color Space is not available. This browser did not start WebGL.';
    imageMode.querySelector('[value="source"]').checked=true; colorSpaceView.hidden=true;
  } else message.textContent='';
  showTones();
  switchModePanels(imageMode.querySelector(':checked').value);
  if(event.target.value==='soundscape') updateSoundscape();
  for (const layer of mapLayers) {
    layer.toggle.disabled = !colorSpaceView.hidden && layer.name !== 'gaze';
    updateMapLayer(layer);
  }
  updateVisibility();
});
const guideInputs = {
  armature: document.querySelector('#armature-toggle')
};
const layerInputs = Object.fromEntries([...names, ...mapLayers.map(layer => layer.name), ...Object.keys(guideInputs)].map(name => [name, document.querySelector(`[data-layer="${name}"]`)]));
const musicModes=[...document.querySelectorAll('[name="music-mode"]')];
const selectedMusicMode=()=>musicModes.find(mode=>mode.checked)?.value || 'standard';
const musicProfile=document.querySelector('#music-profile');
const musicStatus=document.querySelector('#music-status');
function showMusicState(state){
  const pending=state && state.dna!==Boolean(requestedMusic());
  musicStatus.textContent=!state?'':(state.rest?'Rest':'Phrase '+state.number)+' · '+(state.dna?'Resonance':'Melody')+(pending?' · Switching next phrase':'');
}
function requestedMusic(){return selectedMusicMode()==='dna'?tonalMap?.music:null;}
const soundscape=createSoundscape(document.querySelector('#soundscape-view'),advanceEnsemble,showMusicState);
for(const mode of musicModes) mode.addEventListener('change',updateSoundscape);
const soundButton=document.querySelector('#sound-play');let soundPlaying=false;
function animateSoundVisual(time){soundVisualFrame=0;if(!soundPlaying)return;const target=soundscape.level(),dt=soundVisualTick ? Math.min(.1,(time-soundVisualTick)/1000) : 1/60;soundVisualTick=time;const rate=target>soundVisualLevel ? 9 : 2.5;soundVisualLevel+=(target-soundVisualLevel)*(1-Math.exp(-rate*dt));if(!colorSpaceView.hidden && time-soundVisualLast>33){soundVisualLast=time;scheduleVectorShader();}soundVisualFrame=requestAnimationFrame(animateSoundVisual);}
function setSoundPlaying(playing){soundPlaying=playing;updatePaletteProgress();if(playing && !soundVisualFrame)soundVisualFrame=requestAnimationFrame(animateSoundVisual);if(!playing){cancelAnimationFrame(soundVisualFrame);soundVisualFrame=0;soundVisualTick=0;if(!soundVisualPaused)soundVisualLevel=0;scheduleVectorShader();}soundButton.setAttribute('aria-label',playing?'Pause sound':'Play sound');soundButton.title=playing?'Pause sound':'Play sound';soundButton.setAttribute('aria-pressed',String(playing));soundButton.querySelector('.sound-play-icon').hidden=playing;soundButton.querySelector('.sound-pause-icon').hidden=!playing;}
function stopSoundscape(){soundVisualPaused=false;soundscape.stop();setSoundPlaying(false);}
const mobileNoticeQuery=matchMedia('(max-width: 600px), (max-height: 500px) and (pointer: coarse)');
mobileNoticeQuery.addEventListener('change',event=>{if(event.matches && (soundPlaying || soundVisualPaused)) stopSoundscape();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopSoundscape();else scheduleVectorShader();});
window.addEventListener('pagehide',stopSoundscape);
function updateSoundscape(){
  const music=requestedMusic();
  musicProfile.textContent=music ? [
    music.notes+' lead notes per phrase',
    music.restBeats+' beats of rest',
    'Dialogue '+Math.round(music.dialogue*100)+'%',
    'Tension '+Math.round(music.tension*100)+'%'
  ].join(' · ') : selectedMusicMode()==='standard'?'Original ensemble rhythm and improvisation.':'No profile yet · Melody';

  soundscape.update(lastResult?.result,lastResult?.width,lastResult?.height,Object.fromEntries([...names,'gaze'].map(name=>[name,true])),diagnosticsResult,mapLayers[1].ready ? mapLayers[1].peaks : [],requestId,music);
  renderEnsemble();
}
const ensembleChoices=Object.keys(soundScores);
let selectedEnsemble=null, remainingEnsembles=[];
const ensembleNames={classic:'Classic',psaltery:'Psaltery',strings:'Strings',chamber:'Chamber',bells:'Bells'};
const instrumentNames={keys:'Harp',softwind:'Recorder',pluckedKeys:'Harpsichord',psalteryBow:'Bowed psaltery',psalteryPluck:'Plucked psaltery',ocarina:'Ocarina',organ:'Organ',folkHarp:'Folk harp',strumstick:'Strumstick',tenorRecorder:'Tenor recorder',chime:'Chime',flemish:'Flemish harpsichord',bell:'Bell',wood:'Wood',reed:'Reed',drone:'Drone',wind:'Wind',pluck:'Plucked strings'};
const soundElementNames=['Vertical lines','Horizontal lines','Diagonal lines','Focal points','Faces','Objects'];
function renderEnsemble(){
  const container=document.querySelector('#ensemble-content');
  container.replaceChildren();
  if(!lastResult){container.textContent='Analyzing image…';return;}
  const heading=document.createElement('h3');heading.textContent=ensembleNames[selectedEnsemble] || 'Classic';container.append(heading);
  const note=document.createElement('p');note.textContent='Main instruments by sound source. Accompaniment and reflections can use other sounds.';container.append(note);
  const assignments=soundscape.instrumentAssignments();
  if(!assignments.length){const empty=document.createElement('p');empty.textContent='No sound sources found.';container.append(empty);return;}
  const list=document.createElement('ul');list.className='ensemble-list';
  const groups=new Map();
  for(const source of assignments){
    if(!groups.has(source.family))groups.set(source.family,new Set());
    groups.get(source.family).add(soundElementNames[source.type]);
  }
  for(const [family,elements] of groups){
    const row=document.createElement('li'),instrument=document.createElement('strong'),detail=document.createElement('span');
    instrument.textContent=instrumentNames[family] || family;
    detail.textContent=[...elements].join(', ');
    row.append(instrument,detail);list.append(row);
  }
  container.append(list);
}
function soundSettings(){soundscape.settings({volume:Number(document.querySelector('#sound-volume').value)/100,echo:Number(document.querySelector('#sound-echo').value)/100,tempo:Number(document.querySelector('#sound-tempo').value),instrumentSet:selectedEnsemble});renderEnsemble();}
function advanceEnsemble(){
  if(!remainingEnsembles.length)remainingEnsembles=[...ensembleChoices];
  const eligible=remainingEnsembles.filter(name=>name!==selectedEnsemble);
  selectedEnsemble=eligible[Math.floor(Math.random()*eligible.length)];
  remainingEnsembles=remainingEnsembles.filter(name=>name!==selectedEnsemble);
  soundSettings();
}
const ensembleButton=document.querySelector('#sound-change-ensemble'), ensembleProgress=ensembleButton.querySelector('.palette-progress');
let ensembleProgressTimer=0;
ensembleButton.addEventListener('click',()=>{ advanceEnsemble(); clearTimeout(ensembleProgressTimer); ensembleProgress.hidden=false; ensembleProgress.style.setProperty('--palette-progress',0); requestAnimationFrame(()=>requestAnimationFrame(()=>{ensembleProgressTimer=finishProgress(ensembleButton,ensembleProgress);})); });
for(const name of ['volume','tempo','echo']) document.querySelector(`#sound-${name}`).addEventListener('input',event=>{document.querySelector(`#sound-${name}-value`).textContent=event.target.value+(name==='tempo'?'':'%');soundSettings();});
soundButton.addEventListener('click',async()=>{if(soundPlaying){soundVisualPaused=true;setSoundPlaying(false);await soundscape.pause();return;}try{updateSoundscape();soundSettings();if(await soundscape.start()){soundVisualPaused=false;setSoundPlaying(true);}}catch(error){message.textContent=error.message;}});
const layerPreferences = Object.fromEntries(names.map(name => [name, layerInputs[name].checked]));
let layerAvailability = {};
let markupVisible = true, savedLayerState = null;
shadeOpacity.addEventListener('input', () => { shade.style.opacity = shadeOpacity.value / 100; document.querySelector('#shade-value').textContent = `${shadeOpacity.value}%`; });

function updateLayerAvailability() {
  const result = lastResult?.result;
  const hasItems = items => Boolean(items?.length);
  const available = {
    vertical: hasItems(result?.vertical), horizontal: hasItems(result?.horizontal),
    diagonal: hasItems(result?.diagonal), points: hasItems(result?.points),
    faces: hasItems(result?.faces), objects: hasItems(result?.objects)
  };
  for (const name of names) {
    const checkbox = layerInputs[name];
    if (layerAvailability[name] !== available[name]) {
      const checked = available[name] && layerPreferences[name];
      if (markupVisible) checkbox.checked = checked;
      else if (savedLayerState) savedLayerState[name] = checked;
    }
  }
  layerAvailability = available;
  updateVisibility();
}
function updateVisibility() {
  for (const name of names) document.querySelector(`#${name}-layer`).hidden = !layerInputs[name].checked;
  const checkedCount = names.filter(name => layerInputs[name].checked).length;
  allLayers.checked = markupVisible;
  allLayers.indeterminate = false;
  shade.hidden = !lastResult || checkedCount === 0;
  guideInputs.armature.disabled = !colorSpaceView.hidden;
  document.querySelector('#armature-view').hidden = !guideInputs.armature.checked || !colorSpaceView.hidden || !lastResult;
  scheduleVectorShader();
  updateSoundscape();
}

document.querySelector('#select-button').addEventListener('click', () => input.click());
document.querySelector('#replace-button').addEventListener('click', () => input.click());
document.querySelectorAll('[data-layer]').forEach(input => input.addEventListener('change', () => {
  if (!markupVisible) { markupVisible = true; savedLayerState = null; }
  const mapLayer = mapLayers.find(layer => layer.toggle === input);
  if (mapLayer) { updateMapLayer(mapLayer); updateFusedAnalysis(); }
  else if (names.includes(input.dataset.layer)) layerPreferences[input.dataset.layer] = input.checked;
  updateVisibility();
}));
allLayers.addEventListener('change', () => {
  markupVisible = allLayers.checked;
  if (!markupVisible) {
    savedLayerState = Object.fromEntries(Object.entries(layerInputs).map(([name, input]) => [name, input.checked]));
    for (const input of Object.values(layerInputs)) input.checked = false;
  } else if (savedLayerState) {
    for (const [name, input] of Object.entries(layerInputs)) input.checked = savedLayerState[name];
    savedLayerState = null;
  }
  mapLayers.forEach(updateMapLayer);
  updateFusedAnalysis();
  updateVisibility();
});
new ResizeObserver(() => { if (lastResult) {drawLayers(lastResult.result, lastResult.width, lastResult.height);applyAutoShaderSettings();} scheduleVectorShader(); }).observe(preview);

function updateFaceStatus(result) {
  if (result.facesError) { const el=document.querySelector('#faces-status'); el.hidden=false; el.textContent='The app could not load or run the face detection model.'; }
}

function drawLayers(result, width, height) {
  for (const name of names) {
    const canvas = document.querySelector(`#${name}-layer`);
    const rect = preview.getBoundingClientRect();
    const pixelRatio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * pixelRatio));
    canvas.height = Math.max(1, Math.round(rect.height * pixelRatio));
    const ctx = canvas.getContext('2d');
    ctx.scale(canvas.width / width, canvas.height / height);
    ctx.strokeStyle = colors[name]; ctx.lineWidth = Math.min(width, height) / Math.max(1, Math.min(rect.width, rect.height));
    if (name === 'objects') {
      for (const object of result.objects || []) {
        ctx.strokeRect(object.x * width, object.y * height, object.width * width, object.height * height);
      }
    } else if (name === 'faces') {
      for (const box of (result.faces || [])) { ctx.strokeRect(box.x * width, box.y * height, box.width * width, box.height * height); }
    } else if (name === 'points') {
      for (const p of result.points) { ctx.beginPath(); ctx.arc(p.x, p.y, p.radius, 0, 2 * Math.PI); ctx.stroke(); }
    } else {
      ctx.lineCap = 'round';
      for (const line of result[name]) { ctx.beginPath(); ctx.moveTo(line.x1, line.y1); ctx.lineTo(line.x2, line.y2); ctx.stroke(); }
    }

  }
  drawArmature(width, height);
}

function drawArmature(width, height) {
  const rect = preview.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
  const geometry = armatureGeometry(width, height);
  const canvas = document.querySelector('#armature-view');
  canvas.width = Math.max(1, Math.round(rect.width * ratio));
  canvas.height = Math.max(1, Math.round(rect.height * ratio));
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / width, canvas.height / height);
  ctx.lineWidth = Math.min(width, height) / Math.max(1, Math.min(rect.width, rect.height));
  ctx.strokeStyle = 'rgba(255,255,255,.8)';
  for (const [start, end] of geometry.lines) {
    ctx.beginPath(); ctx.moveTo(...start); ctx.lineTo(...end); ctx.stroke();
  }
  for (const [x, y] of geometry.eyes) {
    ctx.beginPath(); ctx.arc(x, y, Math.min(width, height) * .009, 0, Math.PI * 2); ctx.stroke();
  }
}
function makeNormalizedImage(image) {
  const scale=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale)); canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx=canvas.getContext('2d',{willReadFrequently:true}); ctx.drawImage(image,0,0,canvas.width,canvas.height);
  ctx.putImageData(normalizeImageData(ctx.getImageData(0,0,canvas.width,canvas.height)),0,0); return canvas;
}
let objectModelPromise;
async function detectObjects(image, id, shadowImage) {
  const objectStatus=document.querySelector('#objects-status');
  try {
    if (!objectModelPromise) objectModelPromise=(async()=>{
      const {FilesetResolver,ObjectDetector}=await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs');
      const files=await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm');
      return ObjectDetector.createFromOptions(files,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float32/1/efficientdet_lite0.tflite',delegate:'CPU'},runningMode:'IMAGE',scoreThreshold:.4,maxResults:15});
    })();
    const model=await objectModelPromise;
    if (id!==requestId || !lastResult) return;
    const sources=shadowImage ? [image,shadowImage] : [image];
    const objects=[];
    for(const source of sources) {
      const width=source.naturalWidth || source.width,height=source.naturalHeight || source.height;
      const tiles=[{source,x:0,y:0,w:width,h:height}];
      if(source===shadowImage) for(const y of [0,.4]) for(const x of [0,.4]) {
        const tile=document.createElement('canvas'); tile.width=Math.round(width*.6); tile.height=Math.round(height*.6);
        const left=Math.round(x*width),top=Math.round(y*height);
        tile.getContext('2d').drawImage(source,left,top,tile.width,tile.height,0,0,tile.width,tile.height);
        tiles.push({source:tile,x:left,y:top,w:tile.width,h:tile.height});
      }
      for(const tile of tiles) for(const detection of model.detect(tile.source).detections) {
      const box=detection.boundingBox;
      if(!box || !detection.categories?.length) continue;
      if(tile.source!==source && ((tile.x>0 && box.originX<=1) || (tile.y>0 && box.originY<=1) || (tile.x+tile.w<width && box.originX+box.width>=tile.w-1) || (tile.y+tile.h<height && box.originY+box.height>=tile.h-1))) continue;
      const item={x:(tile.x+box.originX)/width,y:(tile.y+box.originY)/height,width:box.width/width,height:box.height/height};
      const duplicate=objects.some(other=>{
        const iw=Math.max(0,Math.min(item.x+item.width,other.x+other.width)-Math.max(item.x,other.x));
        const ih=Math.max(0,Math.min(item.y+item.height,other.y+other.height)-Math.max(item.y,other.y));
        return iw*ih > Math.min(item.width*item.height,other.width*other.height)*.5;
      });
      if(!duplicate) objects.push(item);
      }
    }
    if (id!==requestId || !lastResult) return;
    baseAnalysis.objects=objects;
    lastResult.result.objects=objects;
    applyAutoShaderSettings();
    drawLayers(lastResult.result,lastResult.width,lastResult.height);
    updateLayerAvailability();
    objectStatus.hidden=true;
  } catch(error) {
    console.error(error); objectModelPromise=null;
    if (id===requestId) { objectStatus.hidden=false; objectStatus.textContent='The app could not load or run the object detection model. Check your internet connection.'; }
  }
}
let faceModelPromise;
async function detectFaces(image, id, shadowImage) {
  const faceStatus = document.querySelector('#faces-status');
  try {
    if (!faceModelPromise) faceModelPromise = (async () => {
      const { FilesetResolver, FaceDetector } = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs');
      const files = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm');
      return FaceDetector.createFromOptions(files, { baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite', delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: .55 });
    })();
    const model = await faceModelPromise;
    if (id !== requestId || !lastResult) return;
    const candidates = [];
    // Overlapping tiles help detect smaller faces in group scenes.
    for (const source of shadowImage ? [image,shadowImage] : [image]) {
    const w = source.naturalWidth || source.width, h = source.naturalHeight || source.height;
    const tiles = [[0,0,w,h]];
    for (const y of [0, .35]) for (const x of [0, .35]) tiles.push([x*w,y*h,.65*w,.65*h]);
    // A second scale lets small faces occupy more of the model input.
    for (const y of [0, .3, .6]) for (const x of [0, .3, .6]) tiles.push([x*w,y*h,.4*w,.4*h]);
    const tile = document.createElement('canvas');
    for (const [tileIndex,[x,y,tw,th]] of tiles.entries()) {
      if(id!==requestId || !lastResult) return;
      const tileScale=Math.min(1,1024/Math.max(tw,th));
      tile.width = Math.max(1, Math.round(tw*tileScale)); tile.height = Math.max(1, Math.round(th*tileScale));
      tile.getContext('2d').drawImage(source,x,y,tw,th,0,0,tile.width,tile.height);
      for (const detection of model.detect(tile).detections) {
        const box = detection.boundingBox; if (!box) continue;
        // Discard crops cut by an internal tile edge; overlapping tiles can
        // supply a complete detection. Keep genuine image-border faces.
        const margin=Math.max(2,Math.min(tile.width,tile.height)*.008);
        if ((x>0 && box.originX<margin) || (y>0 && box.originY<margin) ||
            (x+tw<w-1 && box.originX+box.width>tile.width-margin) ||
            (y+th<h-1 && box.originY+box.height>tile.height-margin)) continue;
        candidates.push({x:(x+box.originX*tw/tile.width)/w,y:(y+box.originY*th/tile.height)/h,width:box.width*tw/tile.width/w,height:box.height*th/tile.height/h,score:detection.categories[0]?.score || 0,
});
      }
      if(tileIndex%2===1) await new Promise(resolve=>setTimeout(resolve,0));
    }
    }
    candidates.sort((a,b)=>b.score-a.score);
    const faces = [];
    for (const box of candidates) {
      const duplicate = faces.some(other => {
        const iw=Math.max(0,Math.min(box.x+box.width,other.x+other.width)-Math.max(box.x,other.x));
        const ih=Math.max(0,Math.min(box.y+box.height,other.y+other.height)-Math.max(box.y,other.y));
        const intersection=iw*ih;
        const centerDistance=Math.hypot(box.x+box.width/2-other.x-other.width/2,box.y+box.height/2-other.y-other.height/2);
        const sameCenter=centerDistance < .30*Math.min(box.width,box.height,other.width,other.height);
        const containment=intersection / Math.min(box.width*box.height, other.width*other.height);
        return intersection / (box.width*box.height+other.width*other.height-intersection) > .4 || containment > .70 || (sameCenter && containment > .45);
      });
      if (!duplicate) faces.push(box);
    }
    if (id !== requestId || !lastResult) return;
    baseAnalysis.faces = faces;
    baseAnalysis.facesComplete = true;
    lastResult.result.faces = faces;
    applyAutoShaderSettings();
    lastResult.result.facesComplete = true;
    drawLayers(lastResult.result, lastResult.width, lastResult.height);
    updateLayerAvailability();
    updateFaceStatus(lastResult.result);
  } catch (error) {
    console.error(error); faceModelPromise = null;
    if (id === requestId && lastResult) { baseAnalysis.facesError = true; lastResult.result.facesError = true; updateFaceStatus(lastResult.result); }
  }
}
const colorModes = {
  temperature: {key:'warmth', text:'Cool to warm', label:'Colors from cool to warm'},
  saturation: {key:'saturation', text:'Low to high', label:'Colors from low to high saturation'},
  hue: {key:'hue', text:'Hues', label:'Colors by hue'},
  brightness: {key:'brightness', label:'Colors from low to high brightness'}
};
let colorMode='temperature';
const colorTabs=Array.from(document.querySelectorAll('[data-color-sort]'));
for(const tab of colorTabs) tab.addEventListener('change',()=>{
  if (!tab.checked) return;
  colorMode=tab.dataset.colorSort;
  for (const panel of document.querySelectorAll('[data-color-panel]')) panel.hidden=panel.dataset.colorPanel!==colorMode;
  for (const item of colorTabs) item.setAttribute('aria-selected', String(item.checked));
  if(colorResult) renderColors(colorResult);
});
function renderColors(result) {
  const palette=result.modes[colorMode];
  const container=document.querySelector('#color-analysis');
  const bar=document.querySelector(`#color-${colorMode}`), mode=colorModes[colorMode];
  bar.setAttribute('aria-label',mode.label); bar.replaceChildren();
  const maxCount=Math.max(1,...palette.map(color=>color.count));
  for(const color of palette) {
    const swatch=document.createElement('span');
    const hex='#'+[color.r,color.g,color.b].map(v=>v.toString(16).padStart(2,'0')).join('');
    swatch.style.backgroundColor=hex; swatch.style.height=`${document.querySelector('#color-equal-height').checked ? 72 : Math.max(1, Math.sqrt(color.count/maxCount)*72)}px`; swatch.title=hex;
    bar.append(swatch);
  }
  container.hidden=!palette.length;

}

const colorGroupsSlider=document.querySelector('#color-groups');
document.querySelector('#color-equal-height').addEventListener('change',()=>{ if(colorResult) renderColors(colorResult); });
let panelLoadLock=null;
function lockLoadingPanels(id) {
  if(panelLoadLock) unlockLoadingPanels(panelLoadLock.id);
  const panels=floatingPanels.filter(panel=>!panel.hidden);
  panels.forEach(panel=>{
    panel.style.height=panel.getBoundingClientRect().height+'px';
  });
  panelLoadLock={id,panels,analysis:false,colors:false};
}
function unlockLoadingPanels(id) {
  if(!panelLoadLock || panelLoadLock.id!==id)return;
  panelLoadLock.panels.forEach(panel=>{panel.style.height='';});
  panelLoadLock=null;
}
function finishPanelLoad(id,part) {
  if(!panelLoadLock || panelLoadLock.id!==id)return;
  panelLoadLock[part]=true;
  if(panelLoadLock.analysis && panelLoadLock.colors)unlockLoadingPanels(id);
}
let activeColorImage, colorRequestVersion=0, colorDebounce;
function scheduleColorAnalysis(image,id,delay=0) {
  const version=++colorRequestVersion;
  clearTimeout(colorDebounce);
  if(colorWorker) { colorWorker.terminate(); colorWorker=null; }
  const status=document.querySelector('#color-status');
  status.hidden=false; status.querySelector('.loading').hidden=false; status.lastElementChild.textContent='Analyzing colors…';
  colorDebounce=setTimeout(()=>startColorAnalysis(image,id,version,Number(colorGroupsSlider.value)),delay);
}
colorGroupsSlider.addEventListener('input',()=>{
  if(activeColorImage) scheduleColorAnalysis(activeColorImage,requestId,150);
});
async function startColorAnalysis(image, id, version, groups) {
  const colorStatus=document.querySelector('#color-status'), colorContainer=document.querySelector('#color-analysis');
  colorStatus.hidden=false; colorStatus.lastElementChild.textContent='Analyzing colors…';
  try {
    const bitmap=await createImageBitmap(image);
    if(id!==requestId || version!==colorRequestVersion) { bitmap.close(); return; }
    const source=`onmessage = e => { try { postMessage({result: (${analyzeAllColors.toString()})(e.data.bitmap, e.data.groups)}); } catch (error) { postMessage({error: String(error)}); } };`;
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    try { colorWorker=new Worker(url); } finally { URL.revokeObjectURL(url); }
    colorWorker.onmessage=event=>{
      if(id!==requestId || version!==colorRequestVersion) return;
      if(event.data.error) { colorStatus.lastElementChild.textContent='The app could not analyze the colors.'; colorStatus.querySelector('.loading').hidden=true; }
      else { colorResult=event.data.result; renderColors(colorResult); colorStatus.hidden=true; scheduleVectorShader(); }
      finishPanelLoad(id,'colors');
      colorWorker.terminate(); colorWorker=null;
    };
    colorWorker.onerror=()=>{ if(id!==requestId || version!==colorRequestVersion) return; colorStatus.lastElementChild.textContent='The app could not analyze the colors.'; colorStatus.querySelector('.loading').hidden=true; finishPanelLoad(id,'colors'); colorWorker.terminate(); colorWorker=null; };
    colorWorker.postMessage({bitmap,groups},[bitmap]);
  } catch(error) {
    console.error(error);
    if(id===requestId && version===colorRequestVersion) { colorStatus.lastElementChild.textContent='The app could not analyze the colors.'; colorStatus.querySelector('.loading').hidden=true; colorContainer.hidden=true; finishPanelLoad(id,'colors'); }
  }
}
const floatingPanels=Array.from(document.querySelectorAll('.floating-panel'));
const fab=document.querySelector('#panel-fab'), fabButton=document.querySelector('#fab-button'), fabActions=document.querySelector('#fab-actions');
let panelsInitialized=false, panelZ=110;
const modePanels = {
  source: ['layers', 'colors', 'diagnostics', 'tonal-structure'],
  'color-space': ['artwork-dna', 'color-space'],
  soundscape: ['ensemble', 'soundscape']
};
const panelVisibility = {layers: true, colors: true, diagnostics: true, 'artwork-dna': true, 'tonal-structure': false, 'color-space': true, ensemble: true, soundscape: true};
function switchModePanels(mode) {
  const active = modePanels[mode];
  for (const button of document.querySelectorAll('[data-toggle-panel]')) {
    const id = button.dataset.togglePanel, relevant = active.includes(id);
    button.hidden = !relevant;
    const panel = document.querySelector(`#panel-${id}`);
    panel.hidden = !relevant || !panelVisibility[id];
    button.setAttribute('aria-pressed', String(relevant && panelVisibility[id]));
    if (!panel.hidden) placePanel(panel);
  }
  fab.hidden = !active.length;
  setFabOpen(false);
}
function raisePanel(panel) {
  if (panelZ>=170) { floatingPanels.forEach(item=>{item.style.zIndex='110';}); panelZ=110; }
  panel.style.zIndex=String(++panelZ);
}
function positionPanel(panel,x,y) {
  const maxX=Math.max(0,innerWidth-panel.offsetWidth), maxY=Math.max(0,innerHeight-panel.offsetHeight);
  panel.style.left=`${Math.max(0,Math.min(maxX,x))}px`; panel.style.top=`${Math.max(0,Math.min(maxY,y))}px`;
}
function placePanel(panel) {
  if (panel.dataset.userMoved) {
    positionPanel(panel, parseFloat(panel.style.left), parseFloat(panel.style.top));
    return;
  }
  if (panel.id === 'about-dialog') {
    const colors=document.querySelector('#panel-colors');
    const rect=colors.getBoundingClientRect();
    const x=colors.hidden ? Math.min(64,Math.max(0,innerWidth-panel.offsetWidth)) : rect.left;
    const bottom=colors.hidden ? innerHeight-112 : rect.top-24;
    panel.style.maxHeight=`${Math.max(120,Math.min(innerHeight-24,bottom-12))}px`;
    positionPanel(panel,x,Math.max(12,bottom-panel.offsetHeight));
    return;
  }
  if (panel.id === 'panel-tonal-structure') {
    const layers=document.querySelector('#panel-layers');
    const rect=layers.getBoundingClientRect();
    const below=rect.bottom+24;
    const beside=!layers.hidden && innerHeight-below<160;
    const x=layers.hidden ? Math.max(0, innerWidth-panel.offsetWidth-64) : beside ? Math.max(0,rect.left-panel.offsetWidth-24) : rect.left;
    const y=layers.hidden ? 64 : beside ? Math.max(12,Math.min(rect.top,innerHeight-160)) : below;
    panel.style.maxHeight=`${Math.max(80,innerHeight-y-12)}px`;
    positionPanel(panel,x,y);
    return;
  }
  const margin = 64;
  const spaceX = Math.max(0, innerWidth - panel.offsetWidth);
  const spaceY = Math.max(0, innerHeight - panel.offsetHeight);
  const insetX = Math.min(margin, spaceX / 2);
  const insetY = Math.min(margin, spaceY / 2);
  const left = panel.id === 'panel-colors' || panel.id === 'panel-diagnostics' || panel.id === 'panel-artwork-dna' || panel.id === 'panel-ensemble';
  const bottomControls=document.querySelector('#image-mode');
  const bottomReserve=Math.max(112, bottomControls.hidden ? 0 : innerHeight-bottomControls.getBoundingClientRect().top+24);
  if(panel.id === 'panel-colors') panel.style.maxHeight=`${Math.max(100,innerHeight-bottomReserve-12)}px`;
  const y = panel.id === 'panel-colors' ? innerHeight - panel.offsetHeight - bottomReserve
    : panel.id === 'panel-color-space' || panel.id === 'panel-soundscape' ? spaceY / 2
    : insetY;
  positionPanel(panel, left ? insetX : spaceX - insetX, y);
}
function setPanelVisible(id,visible) {
  const panel=document.querySelector(`#panel-${id}`), button=document.querySelector(`[data-toggle-panel="${id}"]`);
  panelVisibility[id]=visible;
  panel.hidden=!visible; button.setAttribute('aria-pressed',String(visible));
  if(visible) { placePanel(panel); raisePanel(panel); }
}
function initializePanels() {
  if(panelsInitialized) { switchModePanels(imageMode.querySelector(':checked').value); return; }
  panelsInitialized=true;
  showTones();
  switchModePanels(imageMode.querySelector(':checked').value);
}
function renderDiagnostics(result) {
  const pct = value => `${Math.round(value * 100)}%`;
  const signed = value => `${value > 0 ? '+' : ''}${Math.round(value)}`;
  const directions = ['Horizontal', 'Diagonal ↘', 'Vertical', 'Diagonal ↗'];
  const max = Math.max(...result.directions);
  const direction = max ? directions[result.directions.indexOf(max)] : 'None';
  const segments = (values, classes, labels) => `<div class="metric-bar" role="img" aria-label="${labels.map((label, i) => `${label} ${pct(values[i])}`).join(', ')}">${values.map((value, i) => `<span class="${classes[i]}" style="flex-grow:${value}"></span>`).join('')}</div><div class="metric-legend">${labels.map((label, i) => `<span>${label} <b>${pct(values[i])}</b></span>`).join('')}</div>`;
  const palette = result.colors.map(c => `<span class="diagnostics-color" title="${pct(c.share)}" aria-label="${pct(c.share)}"><i style="background:rgb(${c.r} ${c.g} ${c.b})"></i><small>${pct(c.share)}</small></span>`).join('');
  const peaks = result.peaks.map((point, i) => `<span class="contrast-point" style="left:${point.x * 100}%;top:${point.y * 100}%"><span class="sr-only">Peak ${i + 1}: ${Math.round(point.x * 100)}% from left, ${Math.round(point.y * 100)}% from top</span></span>`).join('');
  document.querySelector('#diagnostics-content').innerHTML = `
    <section><h3>Tone</h3>${segments(result.tones, ['tone-dark','tone-mid','tone-light'], ['Dark','Mid','Light'])}</section>
    <section><h3>Temperature</h3>${segments(result.temperatures, ['temp-warm','temp-cool','temp-neutral'], ['Warm','Cool','Neutral'])}<div class="diagnostics-palette" aria-label="Most common colors">${palette}</div></section>
    <section><h3>Contrast</h3><div class="contrast-summary"><div class="metric-pairs"><span>Brightness <b>${signed(result.lightContrast)} / 255</b></span><span>Saturation <b>${signed(result.satContrast * 100)} pp</b></span></div><div class="contrast-map" role="img" aria-label="${peaks ? 'Local contrast peaks' : 'No distinct contrast peaks'}">${peaks || '—'}</div></div></section>
    <section><h3>Edges & detail</h3><div class="metric-pairs metric-grid"><span>Strong <b>${pct(result.sharp)}</b></span><span>Weak <b>${pct(result.soft)}</b></span><span>Direction <b>${direction}</b></span><span>Repetition <b>${pct(result.regularity)}</b></span><span>Coarse <b>${result.coarse.toFixed(1)}</b></span><span>Fine <b>${result.fine.toFixed(1)}</b></span></div></section>`;
}

const panelSizeObserver = new ResizeObserver(entries=>{ for (const entry of entries) { const panel=entry.target; if(!panel.hidden) placePanel(panel); if(panel.id==='panel-layers') { const tonal=document.querySelector('#panel-tonal-structure'); if(!tonal.hidden) placePanel(tonal); } } });
for(const panel of floatingPanels) {
  panelSizeObserver.observe(panel);
  panel.addEventListener('pointerdown',()=>raisePanel(panel));
  panel.querySelector('.panel-header').addEventListener('keydown',event=>{
    const moves={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]};
    if(!moves[event.key] || event.target!==event.currentTarget) return;
    panel.dataset.userMoved = 'true';
    event.preventDefault(); const [dx,dy]=moves[event.key]; positionPanel(panel,panel.offsetLeft+dx,panel.offsetTop+dy);
  });
}
if(window.interact) interact('.floating-panel').draggable({allowFrom:'.panel-header',ignoreFrom:'button, input, label',listeners:{move(event){const p=event.target;p.dataset.userMoved='true';positionPanel(p,p.offsetLeft+event.dx,p.offsetTop+event.dy);}}});
for(const button of document.querySelectorAll('[data-hide-panel]')) button.addEventListener('click',()=>setPanelVisible(button.dataset.hidePanel,false));
for(const button of document.querySelectorAll('[data-toggle-panel]')) button.addEventListener('click',()=>{const panel=document.querySelector(`#panel-${button.dataset.togglePanel}`);setPanelVisible(button.dataset.togglePanel,panel.hidden);});
function setFabOpen(open) {
  fab.classList.toggle('is-open',open); fabActions.inert=!open;
  fabActions.setAttribute('aria-hidden',String(!open)); fabButton.setAttribute('aria-expanded',String(open));
}
document.addEventListener('keydown', event=>{
  if(event.code!=='KeyH' || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !panelsInitialized) return;
  if(event.target.closest('input:not([type=range]):not([type=checkbox]):not([type=radio]), textarea, [contenteditable]:not([contenteditable="false"])')) return;
  event.preventDefault();
  const hidden=document.body.classList.toggle('workspace-ui-hidden');
  for(const element of [...floatingPanels, fab, document.querySelector('#about-button')]) element.inert=hidden;
  if(hidden) setFabOpen(false);
});
fabButton.addEventListener('click',()=>setFabOpen(!fab.classList.contains('is-open')));
document.addEventListener('click',event=>{if(fab.classList.contains('is-open') && !fab.contains(event.target)) setFabOpen(false);});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&fab.classList.contains('is-open')){setFabOpen(false);fabButton.focus();}});
window.addEventListener('resize',()=>{for(const panel of floatingPanels) if(!panel.hidden) placePanel(panel);});
let watercolorTransition=null;
function clearWatercolorTransition(){
  if(watercolorTransition){watercolorTransition.remove();watercolorTransition=null;}
}
function showImage(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) { message.textContent = 'Select an image file.'; return; }
  clearWatercolorTransition();
  const keepWatercolor=Boolean(currentUrl) && !colorSpaceView.hidden && shaderStyle.value==='1';
  if(keepWatercolor){
    const overlay=document.createElement('div'), snapshot=document.createElement('canvas');
    overlay.className='watercolor-transition';
    snapshot.width=colorSpaceView.width; snapshot.height=colorSpaceView.height;
    snapshot.getContext('2d').drawImage(colorSpaceView,0,0);
    overlay.append(snapshot); imageFrame.append(overlay); watercolorTransition=overlay;
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      snapshot.animate([{opacity:1},{opacity:0}],{duration:600,easing:'ease-in-out',fill:'forwards'});
    else snapshot.style.opacity='0';
  }
  stopSoundscape();
  const id = ++requestId;
  if(currentUrl)lockLoadingPanels(id);
  const motionAllowed=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  const intro=!currentUrl && motionAllowed;
  const replacing=Boolean(currentUrl) && motionAllowed;
  imageFrame.getAnimations().forEach(animation=>animation.cancel());
  imageFrame.classList.remove('replace-pending','replace-reveal','frame-resizing');
  if(replacing)imageFrame.classList.add('replace-pending');
  document.body.classList.toggle('intro-active',intro);
  const introFadeStarted=performance.now();
  if(intro) emptyState.classList.add('intro-leaving');
  else { emptyState.hidden = true; previewState.hidden = false; }
  imageFrame.setAttribute('aria-busy', keepWatercolor ? 'false' : 'true');
  message.textContent = '';
  ++colorRequestVersion; clearTimeout(colorDebounce); activeColorImage=null;
  if (analysisWorker) { analysisWorker.terminate(); analysisWorker = null; }
  if (colorWorker) { colorWorker.terminate(); colorWorker = null; }
  let introStarted=0;
  const nextUrl = URL.createObjectURL(file);
  const image = new Image();
  image.onload = async () => {
    if(intro) await new Promise(resolve=>setTimeout(resolve,Math.max(0,220-(performance.now()-introFadeStarted))));
    if (id !== requestId) { URL.revokeObjectURL(nextUrl); return; }
    const oldFrame=replacing ? imageFrame.getBoundingClientRect() : null;
    const currentUrlBeforeLoad=Boolean(currentUrl);
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = nextUrl;
    preview.src = currentUrl;
    replaceThumbnail.src = currentUrl;
    selectedEnsemble=null;
    remainingEnsembles=[];
    advanceEnsemble();
    mapImage = image;
    document.querySelector('#sound-attention-status').textContent='';
    for (const layer of mapLayers) {
      layer.ready = false;
      layer.request = null;
      layer.evidence = null;
      layer.peaks = [];
      updateMapLayer(layer);
    }
    const origin=intro ? dropzone.getBoundingClientRect() : null;
    emptyState.hidden = true; previewState.hidden = false; dropzone.classList.add('has-image');
    imageMode.hidden=false;
    document.body.classList.add('workspace-loaded');
    document.querySelector('#about-button').hidden=false;
    imageFrame.style.setProperty('--image-aspect', image.naturalWidth / image.naturalHeight);
    initializePanels();
    if(intro || replacing){
      imageFrame.setAttribute('aria-busy','false');
      const target=imageFrame.getBoundingClientRect();
      const start=intro ? origin : oldFrame;
      if(start.width && start.height && target.width && target.height){
        imageFrame.style.setProperty('--frame-image-width',target.width+'px');
        imageFrame.style.setProperty('--frame-image-height',target.height+'px');
        imageFrame.classList.add('frame-resizing');
        const animation=imageFrame.animate([
          {width:start.width+'px',height:start.height+'px'},
          {width:target.width+'px',height:target.height+'px'}
        ],{duration:intro ? 650 : 600,easing:'cubic-bezier(.22,1,.36,1)'});
        preview.animate([{opacity:0},{opacity:1}],{duration:500,easing:'ease-out'});
        animation.finished.then(()=>{if(id===requestId)imageFrame.classList.remove('frame-resizing');}).catch(()=>{});
      }
      introStarted=performance.now();
      if(intro)document.body.classList.add('intro-image');
    }
    if(!currentUrlBeforeLoad) { controls.hidden = true; shadeControls.hidden = true; }
    tonalMap=null;dnaControls.clear();showTones();
    lastResult = null; baseAnalysis = null; colorResult=null; diagnosticsResult=null; autoShaderSettings={falloffDist:100,bidpScale:.33,falloffCurve:.75}; scheduleVectorShader(); layerAvailability = {}; if(!currentUrlBeforeLoad)shade.hidden = true; document.querySelector('#color-analysis').hidden = true; document.querySelector('#diagnostics-content').textContent='Analyzing image…';
    activeColorImage=image; scheduleColorAnalysis(image,id);
    const objectStatus = document.querySelector('#objects-status'); objectStatus.hidden = true; objectStatus.textContent = '';
    const faceStatus = document.querySelector('#faces-status'); faceStatus.hidden = true; faceStatus.textContent = '';
    for (const name of names) { const canvas = document.querySelector(`#${name}-layer`); canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height); }
    try {
      const scale = Math.min(1, 400 / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale)), height = Math.max(1, Math.round(image.naturalHeight * scale));
      const work = document.createElement('canvas'); work.width = width; work.height = height;
      const ctx = work.getContext('2d', { willReadFrequently: true }); ctx.drawImage(image, 0, 0, width, height);
      const pixels = ctx.getImageData(0, 0, width, height);

      // A blob worker also works when index.html is opened directly from disk.
      const workerUrl = URL.createObjectURL(new Blob([`onmessage = e => { try { const diagnose=(${analyzeDiagnostics.toString()}); const analyze=(${analyzePixels.toString()}); const diagnostics=diagnose(e.data); const normalized=(${normalizeImageData.toString()})(e.data); const mild=(${mildContrastImage.toString()})(e.data); const result=analyze(normalized,diagnose(normalized)); const original=analyze(e.data,diagnostics); const alternate=analyze(mild,diagnose(mild)); (${mergeStableAnalysis.toString()})(result,original,alternate,e.data.width,e.data.height); const tones=(${tonalPyramid.toString()})(e.data,(${analyzeTones.toString()})); Object.assign(tones.raw,(${analyzeBoundaries.toString()})(e.data),(${analyzeChromatic.toString()})(e.data)); Object.assign(tones.raw,(${analyzeNegativeSpace.toString()})(e.data,tones.raw)); Object.assign(tones.raw,(${analyzeSurface.toString()})(e.data)); tones.measures=(${measureArtwork.toString()})(tones); postMessage({ result, diagnostics, tones }); } catch (error) { postMessage({ error: String(error) }); } };`], { type: 'text/javascript' }));
      analysisWorker = new Worker(workerUrl); URL.revokeObjectURL(workerUrl);
      analysisWorker.onmessage = event => {
        if (id !== requestId) return;
        imageFrame.setAttribute('aria-busy', 'false');
        if(replacing){
          const remaining=Math.max(0,450-(performance.now()-introStarted));
          setTimeout(()=>{
            if(id!==requestId)return;
            imageFrame.classList.add('replace-reveal');
            setTimeout(()=>{if(id===requestId)imageFrame.classList.remove('replace-pending','replace-reveal');},700);
          },remaining);
        }
        if(intro){
          const remaining=Math.max(0, 450-(performance.now()-introStarted));
          setTimeout(()=>{
            if(id!==requestId)return;
            document.body.classList.add('intro-analysis','intro-windows');
            setTimeout(()=>{if(id===requestId)document.body.classList.add('intro-panels');},480);
            setTimeout(()=>{if(id===requestId)document.body.classList.remove('intro-active','intro-image','intro-analysis','intro-windows','intro-panels');},1100);
          },remaining);
        }
        if(watercolorTransition){
          const overlay=watercolorTransition;
          const delay=motionAllowed ? Math.max(0,600-(performance.now()-introFadeStarted)) : 0;
          setTimeout(()=>{
            if(id!==requestId || watercolorTransition!==overlay)return;
            if(!motionAllowed){clearWatercolorTransition();return;}
            overlay.animate([{opacity:1},{opacity:0}],{duration:300,fill:'forwards'}).finished.then(()=>{if(watercolorTransition===overlay)clearWatercolorTransition();}).catch(()=>{});
          },delay);
        }
        if (event.data.error) { message.textContent = 'The app could not analyze the image. Select a different image file.'; faceStatus.hidden = true; objectStatus.hidden = true; }
        else { tonalMap=event.data.tones;showTones();baseAnalysis = event.data.result; lastResult = { result: baseAnalysis, width, height }; diagnosticsResult=event.data.diagnostics; renderDiagnostics(diagnosticsResult); updateFusedAnalysis(); controls.hidden = false; shadeControls.hidden = false; const shadowImage=makeNormalizedImage(image); detectFaces(image, id, shadowImage); detectObjects(image, id, shadowImage); }
        finishPanelLoad(id,'analysis');
        analysisWorker.terminate(); analysisWorker = null;
      };
      analysisWorker.onerror = () => {
        if (id !== requestId) return;
        document.body.classList.remove('intro-active','intro-image','intro-analysis','intro-windows','intro-panels');
        imageFrame.classList.remove('replace-pending','replace-reveal'); clearWatercolorTransition();
        imageFrame.setAttribute('aria-busy', 'false'); faceStatus.hidden = true; objectStatus.hidden = true; message.textContent = 'The app could not analyze the image. Select a different image file.';
        finishPanelLoad(id,'analysis');
        analysisWorker.terminate(); analysisWorker = null;
      };
      analysisWorker.postMessage(pixels);
    } catch (error) {
      console.error(error); clearWatercolorTransition(); imageFrame.classList.remove('replace-pending','replace-reveal'); document.body.classList.remove('intro-active','intro-image','intro-analysis','intro-windows','intro-panels'); imageFrame.setAttribute('aria-busy', 'false'); faceStatus.hidden = true; objectStatus.hidden = true;
      message.textContent = 'The app could not analyze the image. Select a different image file.';
      finishPanelLoad(id,'analysis');
    }
  };
  image.onerror = () => {
    URL.revokeObjectURL(nextUrl);
    if (id === requestId) {
      clearWatercolorTransition();
      unlockLoadingPanels(id);
      imageFrame.setAttribute('aria-busy', 'false');
      document.body.classList.remove('intro-active','intro-image','intro-analysis','intro-windows','intro-panels');
      emptyState.classList.remove('intro-leaving');
      imageFrame.classList.remove('replace-pending','replace-reveal','frame-resizing');
      if (!currentUrl) { previewState.hidden = true; emptyState.hidden = false; }
      message.textContent = 'The app could not open the image. Select a different image file.';
    }
  };
  image.src = nextUrl;
}
input.addEventListener('change', () => { showImage(input.files[0]); input.value = ''; });
for (const eventName of ['dragenter', 'dragover']) dropzone.addEventListener(eventName, event => { event.preventDefault(); dropzone.classList.add('dragging'); });
for (const eventName of ['dragleave', 'drop']) dropzone.addEventListener(eventName, event => { event.preventDefault(); dropzone.classList.remove('dragging'); });
dropzone.addEventListener('drop', event => showImage(event.dataTransfer.files[0]));
const aboutDialog=document.querySelector('#about-dialog'), aboutButton=document.querySelector('#about-button');
function setAboutVisible(visible){
  aboutDialog.hidden=!visible;
  aboutButton.setAttribute('aria-expanded',String(visible));
  if(visible){placePanel(aboutDialog);raisePanel(aboutDialog);}
}
aboutButton.addEventListener('click',()=>setAboutVisible(aboutDialog.hidden));
document.querySelector('#about-close').addEventListener('click',()=>setAboutVisible(false));
if (window.lucide) lucide.createIcons();
