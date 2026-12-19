// Read measured features, never the user's visual slider positions.
function musicDNA(profile){
  if(!profile?.metrics.count)return null;
  const m=profile.metrics;
  const unit=x=>Math.max(0,Math.min(1,x));
  const quiet=unit(m.quiet/.8),texture=unit(m.texture/.85);
  const edge=unit((m.hardness-.06)/.30),contrast=unit(m.contrast/.28);
  const density=unit(.48*texture+.33*(1-quiet)+.19*unit(m.fineness/.55));
  const dialogue=unit(.65*unit(m.opposition/.44)+.35*(1-m.hierarchy))*unit(m.fieldStrength/.48);
  const tension=unit(.49*unit(m.tension/.13)+.18*unit(Math.sqrt(m.accents/.025))+.2*dialogue+.13*contrast);
  return {
    notes:Math.round(3+7*density),
    restBeats:Math.round(4*2*quiet**1.45)/4,
    density,dialogue,tension,
    regularity:unit(m.alignment/.55),
    articulation:.72+.39*(1-edge),
    spatialVoices:Math.round(3*density*(1-.45*quiet))
  };
}

// Retain each ensemble's phrase length in beats; vary attacks and their grouping.
function musicPhrase(score,base,dna,number){
  const degrees=[],beats=[];
  const count=dna.notes;
  for(let i=0;i<count;i++){
    const index=Math.round(i*(score.beats.length-1)/(count-1));
    const pulse=score.beats[index];
    const stress=(i%3===0?1:-.5)*(.12+.28*(1-dna.regularity));
    beats.push((pulse*(1-.55*dna.regularity)+.55*dna.regularity)*(1+stress));
    degrees.push(base.degrees[i%base.degrees.length]);
  }
  // Strong opposition inverts the reply; high tension leaves its ending open.
  if(number%2 && dna.dialogue>.65){
    const pool=[...new Set(base.degrees)];
    for(let i=0;i<count;i++)degrees[i]=pool[pool.length-1-pool.indexOf(degrees[i])];
  }
  degrees[count-1]=dna.tension>.58 ? base.degrees[1] : 0;
  if(degrees[count-2]===degrees[count-1])degrees[count-2]=base.degrees.find(d=>d!==degrees[count-1] && d!==degrees[count-3]) ?? base.degrees[1];
  const factor=base.cycleLength/beats.reduce((a,b)=>a+b,0);
  return {degrees,beats:beats.map(b=>b*factor),cycleLength:base.cycleLength};
}

// Alternate replies between two timbres. The last step releases the accompaniment.
function musicVoicing(dna,step,number){
  const reply=(step+number)%2;
  const cadence=step===dna.notes-1;
  const answer=step>0 && step%3===1;
  const active=!cadence && (answer || dna.density>.53 || (step===0 && dna.dialogue>.52));
  const dual=active && dna.density>.72 && step%3===0;
  const voices=dual?[0,1]:active?[reply]:[];
  return {voices,delayBeats:.08+.34*dna.dialogue,
    spatial:cadence?0:Math.max(0,dna.spatialVoices-(step%2)),
    tense:!cadence && (step+1)/dna.notes<=.85 && Math.abs(step-Math.floor(dna.notes*.55))<=Math.floor(2*dna.tension)};
}

// Prefer close intervals at the peak, thirds/fifths at rest, always within the chosen scale.
function musicHarmony(scale,lead,playing,tension,previous){
  let best=-Infinity,choice=0;
  for(let d=0;d<scale.length;d++){
    if(playing.includes(d))continue;
    const gap=Math.abs(scale[d]-scale[lead]);
    const tight=Math.min(gap,12-gap);
    const stable=gap===7 || gap===5 ? 1 : tight>=3 && tight<=4 ? .86 : .1;
    const friction=tight<=2 ? 1 : gap===6 ? .9 : .1;
    const score=(1-tension)*stable+tension*friction-(d===previous ? .09 : 0);
    if(score>best){best=score;choice=d;}
  }
  return choice;
}
