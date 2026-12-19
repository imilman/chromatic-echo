// Keep comparison and manual edits independent from incoming model results.
function createDNAControls(onChange){
  const groups=document.querySelector('.mix-groups');
  function showGroup(){
    const active=groups.querySelector(':checked').getAttribute('aria-controls');
    for(const group of document.querySelectorAll('#mix-controls > [role="group"]')){
      group.hidden=group.id!==active;
    }
  }
  groups.addEventListener('change',showGroup);
  showGroup();
  const sliders=[...document.querySelectorAll('#mix-controls [data-setting]')];
  const settings={}, apply=document.querySelector('#dna-apply');
  let profile=null,manual=null,centerPoints=[], imageAspect=1;
  function render(){
    const values=manual || (profile ? profile.settings : dnaBaseline);
    for(const slider of sliders){
      const key=slider.dataset.setting;
      slider.value=values[key];
      settings[key]=slider.valueAsNumber/100;
      document.getElementById(slider.id+'-value').textContent=slider.value+'%';
    }
    apply.disabled=!profile;
    if(profile) describe();
  }
  for(const slider of sliders)slider.addEventListener('input',()=>{
    manual=Object.fromEntries(sliders.map(s=>[s.dataset.setting,s.valueAsNumber]));
    render();onChange();
  });
  apply.addEventListener('click',()=>{
    if(!profile)return;
    manual=null;render();onChange();
  });
  function describe(){
    const m=profile.metrics;
    const body=document.querySelector('#dna-rows');
    if(!m.count){body.textContent='No visible pixels. Using standard settings.';return;}
    const number=x=>Number(x).toFixed(2);
    const dots=centerPoints.map(c=>`<i style="left:${c.x*100}%;top:${c.y*100}%" title="${c.kind}"></i>`).join('');
    const marker=Math.max(0,Math.min(100,m.brightness*100));
    body.innerHTML=`
      <section><h3>Composition</h3><div class="dna-composition"><div class="metric-pairs"><span>Centers <b>${m.centerCount}</b></span><span>Field strength <b>${number(m.fieldStrength)}</b></span><span>Opposition <b>${number(m.opposition)}</b></span></div><div class="dna-centers" style="aspect-ratio:${imageAspect};width:${Math.min(70,110*imageAspect)}px" role="img" aria-label="Positions of ${m.centerCount} detected centers">${dots}</div></div></section>
      <section><h3>Light &amp; tone</h3><div class="dna-light" role="img" aria-label="Mean brightness ${number(m.brightness)} on a scale from 0 to 1"><i style="left:${marker}%"></i></div><div class="metric-legend"><span>Dark</span><span>Light</span></div><div class="metric-pairs metric-grid"><span>Brightness <b>${number(m.brightness)}</b></span><span>Tonal variation <b>${number(m.contrast)}</b></span><span>Fine detail <b>${number(m.detail)}</b></span></div></section>
      <section><h3>Surface &amp; space</h3><div class="metric-pairs metric-grid"><span>Texture density <b>${number(m.texture)}</b></span><span>Fineness <b>${number(m.fineness)}</b></span><span>Alignment <b>${number(m.alignment)}</b></span><span>Calm score <b>${number(m.quiet)}</b></span></div></section>
      <section><h3>Color &amp; boundaries</h3><div class="metric-pairs metric-grid"><span>Color tension <b>${number(m.tension)}</b></span><span>Accent score <b>${number(m.accents)}</b></span><span>Edge hardness <b>${number(m.hardness)}</b></span><span>Edge density <b>${number(m.edgeDensity)}</b></span></div></section>`;

  }
  render();
  return {settings,
    clear(){
      profile=null;manual=null;centerPoints=[];
      document.querySelector('#dna-rows').textContent='Analyzing image…';
      render();
    },
    update(next,centers,width,height,aspect){profile=next; imageAspect=aspect || width/height; centerPoints=centers.filter(c=>Number.isFinite(c.x) && Number.isFinite(c.y)).map(c=>({kind:c.kind,x:Math.max(0,Math.min(1,c.x/width)),y:Math.max(0,Math.min(1,c.y/height))}));render();}
  };
}
