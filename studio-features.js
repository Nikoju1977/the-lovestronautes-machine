/* LOVESTRONAUTES STUDIO PRO — mobile-friendly console and PCM audio export.
   This extension is loaded before the sequencer's main inline script. */
'use strict';

const STUDIO_TRACKS=['kick','snare','hat','sub','acid','fm','biniou','metal','theremin','speak','s1','taiga','mbase','solar','modfm','wing','fieldkit','grandmother'];
const STUDIO_EQ=[
  ['low',90,'lowshelf'],['mid',650,'peaking'],
  ['presence',3200,'peaking'],['high',9600,'highshelf']
];
const STUDIO_EQ_PRESETS={
 flat:{label:'NEUTRE',values:[0,0,0,0]},
 punch:{label:'PUNCH',values:[2,-1.5,1,.5]},
 clarity:{label:'CLARTÉ',values:[-1,-1,2,1]},
 warmth:{label:'CHALEUR',values:[1.5,.8,-.8,-1.5]},
 air:{label:'AIR',values:[-1,-.5,1,2]},
 sub:{label:'SUB FOCUS',values:[2.5,-1.5,-.7,-2]}
};
const STUDIO_EQ_FREQUENCIES={
 kick:[72,380,2800,8500],mbase:[65,400,2800,8500],sub:[65,240,1900,7400],
 snare:[145,720,3700,9800],hat:[165,1100,5200,10900],metal:[145,900,4000,10800],
 acid:[90,770,3600,9300],fm:[120,950,3700,10600],
 biniou:[115,820,3000,9600],speak:[135,1000,3400,10800],
 s1:[95,660,3000,9800],taiga:[110,690,3700,10200],
 solar:[72,550,2750,9400],modfm:[105,950,4000,10800],
 wing:[125,960,4700,10500],theremin:[115,920,3900,10200],fieldkit:[100,840,3300,10000],grandmother:[75,620,2400,8700]
};
const STUDIO_EQ_RECOMMENDED={
 kick:'punch',mbase:'punch',sub:'sub',snare:'clarity',hat:'air',metal:'air',
 acid:'warmth',fm:'clarity',biniou:'warmth',speak:'clarity',
 s1:'punch',taiga:'warmth',solar:'warmth',modfm:'clarity',wing:'air',
 theremin:'clarity',fieldkit:'warmth',grandmother:'warmth'
};
function studioEqFrequencies(name,rate){
 const defs=STUDIO_EQ_FREQUENCIES[name]||STUDIO_EQ.map(b=>b[1]);
 return defs.map(f=>Math.min(f,rate*.41));
}
function studioEqTrim(settings){
 if(settings.eqOn===false)return .88;
 const positive=STUDIO_EQ.reduce((sum,b)=>sum+Math.max(0,settings[b[0]]||0),0);
 // Half the summed boosts are compensated before the filters to protect
 // transient peaks without allowing a large positive EQ to clip the bus.
 return Math.max(.23,.88*Math.pow(10,-positive*.58/20));
}
const studioChannels={};
STUDIO_TRACKS.forEach(n=>studioChannels[n]={
 mute:false,solo:false,pan:0,eqOn:true,eqPreset:'flat',low:0,mid:0,presence:0,high:0
});
const studioNodes={};
let studioExportBars=8,studioExportBusy=false,studioExportCancel=false;
let studioExportWavBits=24;
let studioExportEndBar=0;
let masterOutput=null,masterLimiter=null;
function studioSafe(v,min,max,otherwise){return Number.isFinite(v)?Math.min(max,Math.max(min,v)):otherwise;}
function studioProjectState(){return {channels:JSON.parse(JSON.stringify(studioChannels)),bars:studioExportBars,wavBits:studioExportWavBits,patchRoutes:typeof studioPatchProjectState==='function'?studioPatchProjectState():{}};}
function restoreStudioState(state){
  const saved=state && state.studio && typeof state.studio==='object'?state.studio:{};
  const tracks=saved.channels && typeof saved.channels==='object'?saved.channels:{};
  STUDIO_TRACKS.forEach(function(name){
    const src=tracks[name] && typeof tracks[name]==='object'?tracks[name]:{};
    const ch=studioChannels[name];ch.mute=src.mute===true;ch.solo=src.solo===true;
    ch.pan=studioSafe(src.pan,-1,1,0);
    ch.eqOn=src.eqOn!==false;
    ch.eqPreset=Object.prototype.hasOwnProperty.call(STUDIO_EQ_PRESETS,src.eqPreset)?src.eqPreset:'flat';
    STUDIO_EQ.forEach(function(b){ch[b[0]]=studioSafe(src[b[0]],-9,9,0);});
  });
  studioExportBars=[-1,1,2,4,8,16,32].includes(saved.bars)?saved.bars:8;
  studioExportWavBits=[16,24].includes(saved.wavBits)?saved.wavBits:24;
  if(typeof studioPatchRestore==='function')studioPatchRestore(saved.patchRoutes);
}
function studioInitChannel(name,input,destination){
  const frequencies=studioEqFrequencies(name,ctx.sampleRate);
  const trim=ctx.createGain(),filters=STUDIO_EQ.map(function(b,i){
    const node=ctx.createBiquadFilter();
    node.type=b[2];node.frequency.value=frequencies[i];
    if(b[2]==='peaking')node.Q.value=i===1?.84:1.05;
    return node;
  });
  input.connect(trim);
  trim.connect(filters[0]);
  for(let i=1;i<filters.length;i++)filters[i-1].connect(filters[i]);
  const pan=ctx.createStereoPanner?ctx.createStereoPanner():null;
  const tail=filters[filters.length-1];
  if(pan){tail.connect(pan);pan.connect(destination);}
  else tail.connect(destination);
  studioNodes[name]={trim,filters,pan,output:destination};
  studioApplyMix();
}
function studioApplyMix(){
  const hasSolo=STUDIO_TRACKS.some(n=>studioChannels[n].solo);
  STUDIO_TRACKS.forEach(function(name){
    const settings=studioChannels[name],g=chanGain[name],nodes=studioNodes[name];
    if(g && ctx){
      const heard=!settings.mute && (!hasSolo || settings.solo);
      g.gain.setTargetAtTime(heard?studioSafe(chanVol[name],0,1,0.5):0,ctx.currentTime,0.015);
    }
    if(!nodes || !ctx)return;
    STUDIO_EQ.forEach(function(b,i){
      nodes.filters[i].gain.setTargetAtTime(settings.eqOn?settings[b[0]]:0,ctx.currentTime,.025);
    });
    nodes.trim.gain.setTargetAtTime(studioEqTrim(settings),ctx.currentTime,.025);
    if(nodes.pan)nodes.pan.pan.setTargetAtTime(settings.pan,ctx.currentTime,0.02);
  });
}
function studioApplyEqPreset(name,preset){
 const ch=studioChannels[name],presets=STUDIO_EQ_PRESETS;
 if(!ch||!Object.prototype.hasOwnProperty.call(presets,preset))return false;
 presets[preset].values.forEach(function(value,i){ch[STUDIO_EQ[i][0]]=value;});
 ch.eqOn=true;ch.eqPreset=preset;studioApplyMix();studioSyncMixer();
 return true;
}
function studioExtendChannel(name,root){
 root.dataset.studioTrack=name;
 const ch=studioChannels[name];
 const actions=document.createElement('div');actions.className='studio-mute-solo';
 actions.innerHTML='<button type="button" class="mb" aria-label="Mute '+name+'">M</button><button type="button" class="mb" aria-label="Solo '+name+'">S</button>';
 ['mute','solo'].forEach(function(key,i){
  actions.children[i].addEventListener('click',function(){
   pushUndo();ch[key]=!ch[key];studioApplyMix();studioSyncMixer();saveLiveState();
  });
 });
 root.appendChild(actions);
 const details=document.createElement('details');details.className='studio-eq-details';
 details.innerHTML='<summary>EQ 4 BANDES · RÉGLER</summary>';
 const controls=document.createElement('div');controls.className='studio-channel-controls';
 const preset=document.createElement('label');preset.className='studio-eq-preset';
 preset.innerHTML='<span>COURBE</span><select data-eq-preset aria-label="Courbe EQ '+name+'">'+
  Object.keys(STUDIO_EQ_PRESETS).map(k=>'<option value="'+k+'">'+STUDIO_EQ_PRESETS[k].label+'</option>').join('')+
  '<option value="custom">PERSONNELLE</option></select>';
 controls.appendChild(preset);
 const row=document.createElement('div');row.className='studio-eq-actions';
 row.innerHTML='<button type="button" data-eq-suggest class="mb">AUTO STYLE</button>'+
  '<button type="button" data-eq-bypass class="mb">EQ ON</button>'+
  '<button type="button" data-eq-flat class="mb">FLAT</button>';
 controls.appendChild(row);
 [['pan','PANORAMIQUE',-1,1,.05]].concat(STUDIO_EQ.map(b=>[b[0],b[0].toUpperCase(),-9,9,.5]))
   .forEach(function(b){
  const label=document.createElement('label');label.className='studio-channel-param';
  const index=STUDIO_EQ.findIndex(x=>x[0]===b[0]);
  const info=index<0?'':Math.round(studioEqFrequencies(name,48000)[index])+' Hz';
  label.innerHTML='<span>'+b[1]+(info?'<small>'+info+'</small>':'')+
    '</span><input type="range" data-studio="'+b[0]+'" min="'+b[2]+
    '" max="'+b[3]+'" step="'+b[4]+'" aria-label="'+name+' '+b[1]+
    '"><output></output>';
  const input=label.querySelector('input');
  input.addEventListener('pointerdown',pushUndo);
  input.addEventListener('input',function(){
   ch[b[0]]=Number(input.value);
   if(b[0]!=='pan'){ch.eqPreset='custom';ch.eqOn=true;}
   studioApplyMix();studioSyncMixer();saveLiveState();
  });
  controls.appendChild(label);
 });
 const trim=document.createElement('p');trim.className='studio-eq-headroom';
 trim.textContent='Headroom automatique';
 controls.appendChild(trim);
 details.appendChild(controls);root.appendChild(details);
 preset.querySelector('select').addEventListener('change',function(){
  if(this.value==='custom')return;
  pushUndo();studioApplyEqPreset(name,this.value);saveLiveState();
 });
 row.querySelector('[data-eq-suggest]').addEventListener('click',function(){
  pushUndo();studioApplyEqPreset(name,STUDIO_EQ_RECOMMENDED[name]||'flat');saveLiveState();
 });
 row.querySelector('[data-eq-bypass]').addEventListener('click',function(){
  pushUndo();ch.eqOn=!ch.eqOn;studioApplyMix();studioSyncMixer();saveLiveState();
 });
 row.querySelector('[data-eq-flat]').addEventListener('click',function(){
  pushUndo();studioApplyEqPreset(name,'flat');saveLiveState();
 });
 studioSyncMixer();
}
function studioSyncMixer(){
 if(typeof document==='undefined')return;
 document.querySelectorAll('#panel-mix [data-studio-track]').forEach(function(root){
  const ch=studioChannels[root.dataset.studioTrack];if(!ch)return;
  const buttons=root.querySelectorAll('.studio-mute-solo button');
  if(buttons.length===2){
   buttons[0].classList.toggle('on',ch.mute);buttons[1].classList.toggle('on',ch.solo);
   buttons[0].setAttribute('aria-pressed',String(ch.mute));
   buttons[1].setAttribute('aria-pressed',String(ch.solo));
  }
  root.querySelectorAll('input[data-studio]').forEach(function(input){
   const key=input.dataset.studio,value=ch[key];
   input.value=value;
   const out=input.nextElementSibling;
   if(out&&out.tagName==='OUTPUT')
    out.textContent=key==='pan'?(Math.abs(value)<.01?'C':value<0?'L'+Math.round(-value*100):'R'+Math.round(value*100))
      :(value>0?'+':'')+value.toFixed(1)+' dB';
  });
  const select=root.querySelector('[data-eq-preset]');
  if(select)select.value=ch.eqPreset;
  const bypass=root.querySelector('[data-eq-bypass]');
  if(bypass){
   bypass.textContent=ch.eqOn?'EQ ON':'BYPASS';
   bypass.classList.toggle('on',ch.eqOn);
   bypass.setAttribute('aria-pressed',String(ch.eqOn));
  }
  const trim=root.querySelector('.studio-eq-headroom');
  if(trim)trim.textContent='Headroom : '+(20*Math.log10(studioEqTrim(ch))).toFixed(1)+' dB · anti-saturation';
 });
}
function studioMakeMaster(input){
  masterLimiter=ctx.createDynamicsCompressor();
  masterLimiter.threshold.value=-2;masterLimiter.knee.value=0;
  masterLimiter.ratio.value=20;masterLimiter.attack.value=0.003;masterLimiter.release.value=0.1;
  masterOutput=ctx.createGain();masterOutput.gain.value=0.87;
  input.connect(masterLimiter);masterLimiter.connect(masterOutput);
}
function studioExportCard(){
  const panel=document.getElementById('panel-fx');if(!panel)return;
  const card=document.createElement('section');card.className='fxcard studio-export-card';
  card.id='studio-export-card';
  card.innerHTML='<div class="fxtitle">STUDIO EXPORT // WAV + MP3</div>'+
  '<p class="biniou-hint">Capture en temps réel du master stéréo traité (EQ, mix, compresseur, limiteur et effets). Gardez cette page active. Le séquenceur démarre au premier pas du pattern, ou suit toute la timeline en mode MORCEAU ENTIER.</p>'+
  '<div class="studio-export-opts"><label for="studio-bars">MESURES</label><select id="studio-bars"><option>1</option><option>2</option><option>4</option><option>8</option><option>16</option><option>32</option><option value="-1">MORCEAU ENTIER</option></select><label for="studio-wav-bits">WAV PCM</label><select id="studio-wav-bits"><option value="24">24 bits</option><option value="16">16 bits</option></select><span>Stéréo · fréquence du navigateur · MP3 320 kb/s</span></div>'+
  '<div class="studio-export-actions"><button type="button" class="dbtn g" id="studio-export-wav">EXPORT WAV</button>'+
  '<button type="button" class="dbtn m" id="studio-export-mp3">EXPORT MP3</button>'+
  '<button type="button" class="dbtn a" id="studio-export-stop" disabled>ARRÊTER</button></div>'+
  '<div id="studio-export-message" role="status" aria-live="polite" class="studio-export-message">Prêt : arrêter PLAY avant export.</div>'+
  '<progress id="studio-export-progress" max="100" value="0" aria-label="Avancement export"></progress>';
  panel.prepend(card);
  const select=document.getElementById('studio-bars');select.value=String(studioExportBars);
  select.addEventListener('change',function(){studioExportBars=Number(select.value);saveLiveState();});
  const bits=document.getElementById('studio-wav-bits');bits.value=String(studioExportWavBits);
  bits.addEventListener('change',()=>{studioExportWavBits=Number(bits.value);saveLiveState();});
  document.getElementById('studio-export-wav').addEventListener('click',()=>studioExport('wav'));
  document.getElementById('studio-export-mp3').addEventListener('click',()=>studioExport('mp3'));
  document.getElementById('studio-export-stop').addEventListener('click',()=>{studioExportCancel=true;});
}
function studioProgress(msg,pct){
  const label=document.getElementById('studio-export-message'),progress=document.getElementById('studio-export-progress');
  if(label)label.textContent=msg;if(progress && Number.isFinite(pct))progress.value=Math.min(100,Math.max(0,pct));
  const cp=document.getElementById('cp-export-status'),cpProgress=document.getElementById('cp-export-progress');
  if(cp)cp.textContent=msg;if(cpProgress&&Number.isFinite(pct))cpProgress.value=Math.min(100,Math.max(0,pct));
}
function studioButtons(busy){
  ['studio-export-wav','studio-export-mp3','studio-bars','studio-wav-bits','cp-wav','cp-mp3','cp-export-source','cp-play-song','cp-play-clip','bpm-input','tap-btn','swing-slider','play-btn','studio-demo-btn','creator-song-play','loops-play','rec-btn'].forEach(function(id){const el=document.getElementById(id);if(el)el.disabled=busy;});
  const stop=document.getElementById('studio-export-stop');if(stop)stop.disabled=!busy;
  const cancel=document.getElementById('cp-export-cancel');if(cancel)cancel.hidden=!busy;
}
function studioSleep(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
// Chaque AudioContext n'enregistre le processor qu'une fois. Une seconde
// importation de module peut sinon provoquer une erreur NotSupportedError.
const studioPCMWorkletLoads=new WeakMap();
async function studioEnsurePCMWorklet(){
  if(!ctx||!ctx.audioWorklet||typeof AudioWorkletNode==='undefined')return false;
  let loading=studioPCMWorkletLoads.get(ctx);
  if(!loading){
    loading=ctx.audioWorklet.addModule('./pcm-capture-processor.js');
    studioPCMWorkletLoads.set(ctx,loading);
  }
  try{await loading;return true;}
  catch(error){
    studioPCMWorkletLoads.delete(ctx);
    console.warn('Capture PCM : repli ScriptProcessor',error);
    return false;
  }
}
async function studioReady(){
  // Called directly from the user's EXPORT click: keep activation within its gesture.
  if(!ctx||ctx.state!=='running'){
    if(!await activateStudioAudio())
      throw Error('Audio bloqué sur iOS/Android : touche ACTIVER LE SON, puis relance EXPORT.');
  }
  if(!ctx||!masterOutput||ctx.state!=='running')
    throw Error('Le moteur audio ne fonctionne pas. Sur iOS, ouvre dans Safari.');
}
async function studioCaptureStart(){
  const chunks=[];
  const startedAt=ctx.currentTime;
  let node,silent,worklet=false;
  if(await studioEnsurePCMWorklet()){
    try{
      node=new AudioWorkletNode(ctx,'lovestronautes-pcm-capture',{
        numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
        channelCount:2,channelCountMode:'explicit'
      });
      worklet=true;
      node.port.onmessage=function(e){
        if(e.data&&e.data.type==='chunk')chunks.push({left:e.data.left,right:e.data.right,frame:e.data.frame});
      };
    }catch(error){
      // Safari may load the module but reject construction; use the PCM fallback.
      console.warn('AudioWorklet Safari : repli ScriptProcessor',error);
      node=null;worklet=false;
    }
  }
  if(!node&&ctx.createScriptProcessor){
    node=ctx.createScriptProcessor(4096,2,2);
    node.onaudioprocess=function(e){
      const input=e.inputBuffer;
      chunks.push({left:new Float32Array(input.getChannelData(0)),
        right:new Float32Array(input.getChannelData(input.numberOfChannels>1?1:0)),frame:Math.round(e.playbackTime*ctx.sampleRate)});
    };
  }
  if(!node)throw Error('Capture PCM non supportée par ce navigateur. Essaie REC MASTER.');
  silent=ctx.createGain();silent.gain.value=0;
  masterOutput.connect(node);node.connect(silent);silent.connect(ctx.destination);
  return {
    chunks,startedAt,
    async finish(){
      if(worklet){
        await new Promise(function(resolve,reject){
          const timer=setTimeout(()=>reject(Error('Finalisation PCM expirée')),3000);
          node.port.onmessage=function(e){
            if(e.data.type==='chunk')chunks.push({left:e.data.left,right:e.data.right,frame:e.data.frame});
            else if(e.data.type==='done'){clearTimeout(timer);resolve();}
          };
          node.port.postMessage({type:'stop'});
        });
      }
      return chunks;
    },
    close(){
      try{masterOutput.disconnect(node);}catch(e){}
      try{node.disconnect();}catch(e){}
      if(worklet){node.port.onmessage=null;node.port.close();}
      else node.onaudioprocess=null;
      try{silent.disconnect();}catch(e){}
    }
  };
}
function studioTrimPCM(chunks,sampleRate,startTime,endTime,fallbackTime=0){
 const start=Math.round(startTime*sampleRate),end=Math.round(endTime*sampleRate),output=[];
 let sourceCursor=Math.round(fallbackTime*sampleRate),cursor=start;
 function gapTo(frame){
  const count=Math.max(0,Math.min(end,frame)-cursor);if(!count)return;
  if(count>sampleRate*.1)throw Error('Capture audio interrompue : réactive le son ou réduis les pistes.');
  output.push({left:new Float32Array(count),right:new Float32Array(count)});cursor+=count;
 }
 for(const part of chunks){
  const frame=Number.isFinite(part.frame)?part.frame:sourceCursor;
  if(frame<end)gapTo(frame);
  const first=Math.max(0,cursor-frame),last=Math.min(part.left.length,end-frame);
  if(last>first){output.push({left:part.left.subarray(first,last),right:part.right.subarray(first,last)});cursor=frame+last;}
  sourceCursor=frame+part.left.length;
 }
 gapTo(end);
 return output;
}
function studioCheckPCM(chunks){
  // Analyze the actual captured samples, not a presumed recording state.
  // Sample at a bounded cadence to avoid an expensive full pass on mobile.
  let peak=0,nonzero=0,checked=0,frames=0;
  for(const part of chunks){
    if(!part||!part.left||!part.right||part.left.length!==part.right.length)
      throw Error('Capture PCM incomplète : canaux gauche/droite différents.');
    frames+=part.left.length;
    const stride=Math.max(1,Math.floor(part.left.length/4096));
    for(let i=0;i<part.left.length;i+=stride){
      const left=part.left[i],right=part.right[i];
      if(!Number.isFinite(left)||!Number.isFinite(right))
        throw Error('Capture audio invalide : échantillons non numériques.');
      const level=Math.max(Math.abs(left),Math.abs(right));
      if(level>peak)peak=level;
      if(level>0.00001)nonzero++;
      checked++;
    }
  }
  if(frames<512)throw Error('Capture audio trop courte.');
  if(peak<0.00001||nonzero<Math.max(3,Math.floor(checked*0.0001)))
    throw Error('Le master capturé est silencieux : vérifie les volumes, Mute/Solo et la sortie du moteur audio avant de relancer.');
  return {peak,frames};
}
function studioWav(chunks,sampleRate,bits=16){
  if(![16,24].includes(bits))throw Error('Résolution WAV invalide');
  const frameBytes=bits/8*2;
  const frames=chunks.reduce((n,part)=>n+part.left.length,0);
  if(frames<512)throw Error('Capture audio vide');
  if(frames*frameBytes+44>0xffffffff)throw Error('Enregistrement WAV trop long');
  const header=new ArrayBuffer(44),v=new DataView(header);
  function tag(p,s){for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i));}
  tag(0,'RIFF');v.setUint32(4,frames*frameBytes+36,true);tag(8,'WAVE');
  tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);
  v.setUint16(22,2,true);v.setUint32(24,sampleRate,true);
  v.setUint32(28,sampleRate*frameBytes,true);v.setUint16(32,frameBytes,true);v.setUint16(34,bits,true);
  tag(36,'data');v.setUint32(40,frames*frameBytes,true);
  const parts=[header];
  chunks.forEach(function(c){
    const out=new ArrayBuffer(c.left.length*frameBytes),view=new DataView(out);
    for(let i=0;i<c.left.length;i++){
      const l=Number.isFinite(c.left[i])?Math.min(1,Math.max(-1,c.left[i])):0,r=Number.isFinite(c.right[i])?Math.min(1,Math.max(-1,c.right[i])):0;
      if(bits===16){
       view.setInt16(4*i,Math.round(l*(l<0?32768:32767)),true);
       view.setInt16(4*i+2,Math.round(r*(r<0?32768:32767)),true);
      }else{
       for(let channel=0;channel<2;channel++){
        const value=channel===0?l:r;
        const sample=Math.round(value*(value<0?8388608:8388607)),at=6*i+channel*3;
        view.setUint8(at,sample&255);view.setUint8(at+1,(sample>>8)&255);view.setUint8(at+2,(sample>>16)&255);
       }
      }
    }
    parts.push(out);
  });
  return new Blob(parts,{type:'audio/wav'});
}
function studioMp3(chunks,sampleRate){
  return new Promise(function(resolve,reject){
    if(typeof Worker==='undefined'){reject(Error('Web Worker MP3 non disponible'));return;}
    if(![32000,44100,48000].includes(sampleRate)){reject(Error('MP3 exige 32, 44.1 ou 48 kHz'));return;}
    if(!Array.isArray(chunks)||!chunks.length||chunks.some(c=>!c||!(c.left instanceof Float32Array)||!(c.right instanceof Float32Array)||!c.left.length||c.left.length!==c.right.length)){reject(Error('Blocs PCM stéréo invalides'));return;}
    const encoder=new Worker('./mp3-encoder-worker.js');
    let settled=false,timeout;
    function finish(error,buffer){
      if(settled)return;settled=true;clearTimeout(timeout);
      encoder.terminate();
      if(error)reject(error);
      else resolve(new Blob([buffer],{type:'audio/mpeg'}));
    }
    timeout=setTimeout(()=>finish(Error('MP3 : délai expiré')),300000);
    encoder.onmessage=function(e){
      if(e.data?.error)finish(Error(e.data.error));
      else if(!(e.data?.buffer instanceof ArrayBuffer)||e.data.buffer.byteLength<128)finish(Error('Réponse MP3 invalide'));
      else finish(null,e.data.buffer);
    };
    encoder.onerror=e=>finish(Error('Erreur MP3 : '+e.message));
    encoder.onmessageerror=()=>finish(Error('Réponse MP3 illisible'));
    try{
      const transferable=[],seen=new Set();
      const prepare=c=>{
        const pcm=c.byteLength===c.buffer.byteLength&&!seen.has(c.buffer)&&c.buffer instanceof ArrayBuffer?c:c.slice();
        seen.add(pcm.buffer);transferable.push(pcm.buffer);return pcm.buffer;
      };
      const data=chunks.map(c=>({left:prepare(c.left),right:prepare(c.right)}));
      encoder.postMessage({chunks:data,sampleRate,bitRate:320},transferable);
    }catch(error){finish(error);}
  });
}
let studioManualUrls=[];
function studioManualDownload(blob,name,composition=false){
  // Download APIs may be delayed or rejected after async encoding on iOS.
  // Keep a visible, user-activated fallback for five minutes.
  for(const url of studioManualUrls){try{URL.revokeObjectURL(url);}catch(_){}}
  studioManualUrls=[];
  const target=document.getElementById(composition?'cp-export-status':'studio-export-card');
  if(!target)return;
  let link=document.getElementById('studio-manual-download');
  if(!link){
    link=document.createElement('a');link.id='studio-manual-download';
    link.style.cssText='display:inline-flex;align-items:center;min-height:44px;padding:10px 14px;margin:10px 0;border:1px solid #7fd2bd;border-radius:9px;color:#b8ffe9;background:#18372f;font-weight:700;text-decoration:none;overflow-wrap:anywhere';
    link.setAttribute('aria-label','Télécharger manuellement le dernier fichier audio exporté');
  }
  // Move the same fallback to the panel that launched the export.
  (composition?target.parentElement:target).appendChild(link);
  const url=URL.createObjectURL(blob);
  studioManualUrls.push(url);link.href=url;link.download=name;
  link.textContent='Télécharger '+formatName(name)+' (si rien ne se passe automatiquement)';
  setTimeout(function(){
    if(studioManualUrls.includes(url)){
      URL.revokeObjectURL(url);studioManualUrls=studioManualUrls.filter(x=>x!==url);
      if(link.href===url||link.href===new URL(url,location.href).href){
        link.removeAttribute('href');link.textContent='Lien expiré : relance un export.';
      }
    }
  },300000);
}
function formatName(name){return String(name).endsWith('.mp3')?'MP3':'WAV';}
async function studioExport(format,options={}){
  if(studioExportBusy)return;
  if(isPlaying || SEQ.playing){studioProgress('Arrêtez PLAY pour exporter depuis le début.',0);return;}
  if(isMultiOut){studioProgress('Désactivez MULTI-OUT 4CH et rechargez pour exporter en stéréo.',0);return;}
  if(mediaRecorder && mediaRecorder.state==='recording'){studioProgress('Arrêtez REC MASTER avant export.',0);return;}
  studioExportBusy=true;studioExportCancel=false;studioButtons(true);
  let tap=null,started=false;
  const composition=['song','clip'].includes(options.composition),exportSong=!composition&&studioExportBars===-1;
  const previous={pat:curPat,morph:morphAmount,bpm};
  const play=document.getElementById('play-btn');
  try{
    studioProgress('Armement audio…',0);await studioReady();
    const barCount=composition?(options.composition==='song'?composeTotalBars():composeSelected()?.bars||0):exportSong?creatorTotalBars():studioExportBars;
    if(barCount<1||barCount>1024)throw Error('Durée du morceau invalide');
    const duration=barCount*240/(exportSong?creatorState.tempo:bpm);
    if((duration+2)*ctx.sampleRate*8>180*1048576)throw Error('Export trop long pour la mémoire du navigateur. Exporte des sections plus courtes.');
    tap=await studioCaptureStart();
    if(studioExportCancel)throw Error('Export annulé');
    if(exportSong){
      bpm=creatorState.tempo;
      const bpmInput=document.getElementById('bpm-input');if(bpmInput)bpmInput.value=bpm;
      creatorState.running=true;creatorLastSongSection=-1;
    }
    if(composition){if(!await composePlay(options.composition,true))throw Error('Lecture de la composition impossible');}
    else{
      composeRun.active=false;
      startSeq();isPlaying=true;
    }
    started=true;
    const at=SEQ.startTime;
    // Pattern export must also stop scheduling before the next loop's first note.
    if(!composition&&!exportSong)studioExportEndBar=barCount;
    if(play){play.textContent='⏸ EXPORT';play.disabled=true;}
    while(ctx.currentTime-at<duration){
      if(studioExportCancel)throw Error('Export annulé');
      if(ctx.state!=='running')throw Error('Audio interrompu');
      if(document.hidden)throw Error('Export interrompu : garde la page au premier plan.');
      const amount=Math.min(1,(ctx.currentTime-at)/duration);
      studioProgress('Enregistrement '+format.toUpperCase()+' · '+Math.floor(amount*barCount)+' / '+barCount+' mesures',amount*92);
      await studioSleep(80);
    }
    stopSeq(true);isPlaying=false;started=false;
    if(play)play.textContent='▶ PLAY';
    studioProgress('Queue des effets…',94);
    while(ctx.currentTime<at+duration+1.6){
      if(studioExportCancel)throw Error('Export annulé');
      if(ctx.state!=='running'||document.hidden)throw Error('Audio interrompu pendant la fin des effets.');
      await studioSleep(60);
    }
    if(studioExportCancel)throw Error('Export annulé');
    const captured=await tap.finish();
    const pcm=studioTrimPCM(captured,ctx.sampleRate,at,at+duration+1.6,tap.startedAt);tap.close();tap=null;
    if(!pcm.length)throw Error('Capture audio vide');
    const audit=studioCheckPCM(pcm);
    studioProgress('Encodage '+format.toUpperCase()+'…',97);
    const output=format==='wav'?studioWav(pcm,ctx.sampleRate,options.wavBits||studioExportWavBits):await studioMp3(pcm,ctx.sampleRate);
    if(output.size<128)throw Error('Fichier audio vide');
    const exportName='lovestronautes-'+(composition?'composition-'+options.composition:exportSong?'song-'+barCount+'bars':curPat+'-'+barCount+'bars')+'-'+new Date().toISOString().slice(0,10)+'.'+format;
    studioManualDownload(output,exportName,composition);
    downloadBlob(output,exportName);
    studioProgress('Fichier '+format.toUpperCase()+' créé · '+(output.size/1048576).toFixed(1)+' Mo · pic '+(20*Math.log10(audit.peak)).toFixed(1)+' dBFS. Vérifie le téléchargement.',100);
    setStatus('STUDIO '+format.toUpperCase()+' EXPORT OK','ok');
  }catch(error){
    studioProgress(error.message||'Export impossible',0);setStatus('EXPORT : '+(error.message||'ERREUR'),'al');
  }finally{
    if(started){stopSeq();isPlaying=false;}
    if(play){play.textContent='▶ PLAY';play.disabled=false;}
    if(tap)tap.close();
    studioExportEndBar=0;
    if(exportSong){
      creatorStopSong();
      curPat=previous.pat;matrix=patterns[curPat];applyMorph(previous.morph,false);
      bpm=previous.bpm;const input=document.getElementById('bpm-input');if(input)input.value=bpm;
      buildSeq();
      document.querySelectorAll('.pt').forEach(b=>b.classList.toggle('active',b.dataset.pat===curPat));
    }
    studioExportBusy=false;studioButtons(false);
  }
}
