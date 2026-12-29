const $=s=>document.querySelector(s);
const stage=$('#stage');
let canvas=$('canvas');
const recipes=[
  ['딸기','#ff567c','#ffe4b9','#9a4df2','#ac3057','#ffdae5',196,1],
  ['청사과','#7ccc39','#fbfba5','#ff8098','#377337','#e2f6be',162,.89],
  ['소다','#3d9aff','#98ffe2','#f060b2','#24619e','#cde6ff',236,.72],
  ['초코','#894333','#f5b878','#41d5ac','#833b2a','#f5d9c2',134,1.26]
];
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const clamp=(x,min=0,max=1)=>Math.min(max,Math.max(min,x));
const random=(a,b)=>a+Math.random()*(b-a);
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let draw,flavor=0,palette,cells=[],basis=identity,remaining=0,radius=1;
let spinMode=false,autoTurn=null,squash=0,velocity=0,impact=0,spawn=1;
let prev=0,job=0,sound=true,ac,bus,noise,nextSound=0;
const touches=new Map(),pads=[],forces=new Float32Array(16),pulls=new Float32Array(8);
let gl=canvas.getContext('webgl',{alpha:true,antialias:true,powerPreference:'low-power'});
function initRenderer(){
  draw=gl?createWaxGL(gl):createWaxCanvas(canvas)
}
try{initRenderer()}catch(error){
  if(!gl)throw error;
  const fallback=canvas.cloneNode(false);
  canvas.replaceWith(fallback);canvas=fallback;gl=null;initRenderer()
}
function resize(){
  const w=stage.clientWidth,h=stage.clientHeight;
  const d=Math.min(devicePixelRatio||1,2,Math.sqrt(3400000/Math.max(1,w*h)));
  canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
  radius=Math.max(1,Math.min(w*.428,h*.422,480));
  stage.style.setProperty('--diameter',radius*2+'px');
  cancelTouches();request()
}
// A brittle transient, many shorter flake impacts and a low, damped body thump.
// All sources share a limiter. Contact position sets stereo pan.
function audio(){
  if(!sound)return;
  try{
    if(!ac){
      ac=new (window.AudioContext||window.webkitAudioContext)();
      bus=ac.createGain();bus.gain.value=.57;
      const limit=ac.createDynamicsCompressor();limit.threshold.value=-18;limit.ratio.value=7;
      bus.connect(limit).connect(ac.destination);
      noise=ac.createBuffer(1,Math.ceil(ac.sampleRate*.15),ac.sampleRate);
      const wave=noise.getChannelData(0);
      for(let i=0;i<wave.length;i++)wave[i]=random(-1,1)
    }
    if(ac.state==='suspended')ac.resume()
  }catch{sound=false;$('#sound').setAttribute('aria-pressed','false')}
}
function burst(type,power,x){
  if(!sound||!bus)return;
  const now=ac.currentTime;
  if(now<nextSound&&type!=='finish')return;
  const dry=type==='crack',gel=type==='gel',finish=type==='finish';
  nextSound=now+(dry?.038:gel?.095:.057);
  const strength=clamp(power,.15,1),pitch=[1,.92,1.27,.72][flavor];
  const panNode=ac.createStereoPanner?.();
  if(panNode){panNode.pan.value=clamp(x*.67,-1,1);panNode.connect(bus)}
  const output=panNode||bus;
  function envelope(node,start,length,gain){
    const vol=ac.createGain();
    vol.gain.setValueAtTime(.0001,start);
    vol.gain.exponentialRampToValueAtTime(gain,start+.0016);
    vol.gain.exponentialRampToValueAtTime(.0001,start+length);
    node.connect(vol).connect(output)
  }
  const count=gel?1:dry?3:5+Math.round(strength*10);
  for(let i=0;i<count;i++){
    const start=now+(i?random(.005,.023+i*.007):0);
    const duration=gel?.10:random(.014,.068);
    const src=ac.createBufferSource(),filter=ac.createBiquadFilter();
    src.buffer=noise;filter.type='bandpass';
    const f=gel?460:(i?random(1600,6500):random(850,1700))*pitch;
    filter.frequency.setValueAtTime(f,start);filter.frequency.exponentialRampToValueAtTime(f*.59,start+duration);
    filter.Q.value=gel?.94:random(.48,1.9);
    src.connect(filter);envelope(filter,start,duration,(i?.34:.81)*strength*random(.65,1.25));
    src.start(start,random(0,.04));src.stop(start+duration)
  }
  if(!gel&&!finish){
    // Short, irregular resonances from the bending shell, lower for thicker pieces.
    for(let i=0;i<(dry?2:4);i++){
      const tick=ac.createOscillator(),start=now+(i?random(.003,.035):0);
      const hz=pitch*random(690,3110),time=random(.009,.026);
      tick.type='triangle';tick.frequency.setValueAtTime(hz,start);
      tick.frequency.exponentialRampToValueAtTime(hz*.72,start+time);
      envelope(tick,start,time,.14*strength);tick.start(start);tick.stop(start+time)
    }
  }
  const body=ac.createOscillator(),duration=finish?.27:gel?.16:.065;
  body.frequency.setValueAtTime((finish?105:gel?216:dry?570:305)*pitch,now);
  body.frequency.exponentialRampToValueAtTime((finish?460:gel?69:115)*pitch,now+duration);
  envelope(body,now,duration,strength*(gel?.31:dry?.055:.10));
  body.start(now);body.stop(now+duration);
  if(panNode)setTimeout(()=>panNode.disconnect(),440)
}
$('#sound').onclick=()=>{
  sound=!sound;$('#sound').setAttribute('aria-pressed',sound);
  if(!sound){if(bus)bus.gain.value=0;return}
  audio();if(bus)bus.gain.value=.57;burst('crack',.5,0)
};
function updateCount(){
  const fraction=1-remaining/cells.length;
  $('#amount').value=fraction;
  $('#percent').textContent=(remaining?Math.floor(fraction*100):100)+'%'
}
function hint(){
  $('#tip').textContent=spinMode?'공을 끌어 돌려요. 다 돌리면 깨기를 눌러요':
    !remaining?'다 깼어요! 말랑한 속을 꾹꾹 주물러 봐요':
    remaining===cells.length?'톡 치면 쩍! 꾹 누르면 와사삭!':
    remaining<cells.length*.35?'남은 조각은 공을 돌려서 찾아요':'손가락으로 쓱쓱 문질러 보세요'
}
function clearPads(){
  touches.clear();pads.length=0;forces.fill(0);autoTurn=null
}
function changeMode(spin){
  clearPads();spinMode=spin;
  canvas.classList.toggle('turn',spin);
  $('#spin').setAttribute('aria-pressed',spin);$('#crush').setAttribute('aria-pressed',!spin);
  hint();request()
}
function coat(index){
  flavor=index;
  const [,a,b,f,accent,bg,count]=recipes[index];
  palette={coat:rgb(a),cream:rgb(b),fruit:rgb(f),thickness:.059*recipes[index][7]};
  document.documentElement.style.setProperty('--sky',bg);
  document.documentElement.style.setProperty('--accent',accent);
  document.documentElement.style.setProperty('--base',bg+'88');
  for(const [i,btn] of [...$('.flavors').children].entries())btn.setAttribute('aria-pressed',i===index);
  cells=makeShell(count);remaining=count;basis=identity;
  spawn=reduce?1:0;squash=velocity=impact=0;changeMode(false);updateCount()
}
recipes.forEach(([name,a,b],i)=>{
  const btn=document.createElement('button');
  btn.innerHTML='<i aria-hidden="true"></i>'+name;
  btn.style.setProperty('--a',a);btn.style.setProperty('--b',b);
  btn.onclick=()=>{if(i!==flavor){audio();coat(i);burst('finish',.45,0)}};
  $('.flavors').append(btn)
});
$('#new').onclick=()=>{audio();coat(flavor);burst('finish',.66,0)};
$('#crush').onclick=()=>changeMode(false);
$('#spin').onclick=()=>changeMode(!spinMode);
function turn(axis,angle){
  basis=compose(rotate(axis,angle),basis);
  for(const c of cells)if(!c.removed)c.world=mul(basis,c.c)
}
function nextSide(){
  if(spinMode||!remaining||autoTurn||touches.size)return;
  const candidates=cells.filter(c=>!c.removed);
  if(candidates.some(c=>c.world[2]>.45))return;
  const facing=candidates.reduce((a,b)=>a.world[2]<b.world[2]?a:b).world;
  const axis=cross(facing,[0,0,1]);
  autoTurn={axis:Math.hypot(...axis)<.001?[0,1,0]:unit(axis),angle:Math.acos(clamp(facing[2],-1,1)),t:0};
  $('#tip').textContent='남은 껍질을 앞으로 돌려 줄게요'
}
function detach(c,p){
  c.removed=true;remaining--;
  const [x,y,z]=c.world;
  // Fragments remember their orientation at the fracture, independent of later turns.
  c.flight={
    pos:c.world.slice(),v:[x*.9+(x-p[0])*2.4+random(-.56,.56),random(.4,1.9)+y*.72,random(.9,1.7)+z],
    basis,axis:unit([random(-1,1),random(-1,1),random(-.5,.5)]),
    speed:random(4,14),age:0,size:1,bounced:false
  }
}
function stress(pad,energy,reach){
  const p=pad.dir,hardness=recipes[flavor][7];
  // Two opposing fingers preload the shell between their contact points.
  for(const other of pads){
    if(other!==pad&&other.pressed)energy*=1+.33*clamp(.72-dot(other.dir,p))
  }
  let chips=0,cracks=0,closest=2;
  for(const c of cells){
    if(c.removed)continue;
    const dist=2-2*dot(c.world,p);
    closest=Math.min(closest,dist);
    if(dist>=reach*reach)continue;
    const before=c.damage;
    c.damage+=energy*Math.pow(1-dist/(reach*reach),1.4)/(c.hardness*hardness);
    if(c.damage>=1){detach(c,p);chips++}
    else if(before<.14&&c.damage>=.14)cracks++
  }
  const wasSoft=pad.soft;
  pad.soft=closest>.069;
  if(chips){
    if(!remaining)for(const grip of pads){grip.startX=grip.x;grip.startY=grip.y;grip.soft=true}
    impact=clamp(impact+.036*chips,0,.5);
    burst(remaining?'snap':'finish',.53+chips*.092,p[0]);updateCount();hint()
  }else if(cracks)burst('crack',.58,p[0]);
  else if(pad.soft&&!wasSoft&&energy>.24)burst('gel',.76,p[0]);
  request()
}
function direction(x,y){
  const a=x/(1+squash),b=y/(1-.68*squash);
  return unit([a,b,Math.sqrt(Math.max(.0225,1-a*a-b*b))])
}
function start(id,x,y,force=.5,rotateOnly=false){
  if(touches.size>=4||touches.has(id))return;
  autoTurn=null;
  const pad={x,y,startX:x,startY:y,dragX:0,dragY:0,dir:direction(x,y),pressed:true,power:.18,force,time:0,timer:0,spin:rotateOnly||spinMode||Math.hypot(x,y)>1.04};
  touches.set(id,pad);
  if(!pad.spin){
    if(pads.length>=4)pads.splice(pads.findIndex(p=>!p.pressed),1);
    pads.push(pad);
    stress(pad,.52+.22*force,.405)
  }
  request()
}
function move(id,x,y,force){
  const pad=touches.get(id);
  if(!pad)return;
  const dx=x-pad.x,dy=y-pad.y,d=Math.hypot(dx,dy);
  if(!d)return;
  if(pad.spin){
    turn([-dy/d,dx/d,0],Math.min(1.3,d*1.44))
  }else{
    pad.force=force;
    if(!remaining){
      // The bare gel sticks to the grabbed patch. Limit shear at the silhouette.
      const length=Math.hypot(x-pad.startX,y-pad.startY);
      const gain=.42*Math.tanh(length*2.2)/(length||1);
      pad.dragX=gain*(x-pad.startX);pad.dragY=gain*(y-pad.startY);
      pad.x=x;pad.y=y;request();return
    }
    // Sample the full stroke even if a touch screen coalesces pointer events.
    const steps=Math.min(18,Math.ceil(d/.08));
    for(let i=1;i<=steps;i++){
      const u=pad.x+dx*i/steps,v=pad.y+dy*i/steps;
      if(Math.hypot(u,v)>1.12)continue;
      pad.dir=direction(u,v);
      stress(pad,Math.min(1,d/steps*9)*(.76+force*.5),.38);
      if(!remaining){pad.startX=x;pad.startY=y;break}
    }
  }
  pad.x=x;pad.y=y;request()
}
function stop(id,cancel=false){
  const p=touches.get(id);if(!p)return;
  p.pressed=false;touches.delete(id);
  if(!cancel&&!p.spin){
    if(p.soft&&p.time>.22)burst('gel',.5,p.x);
    nextSide()
  }
  request()
}
function cancelTouches(){clearPads();impact=squash=velocity=0;request()}
function pointer(e){
  const box=canvas.getBoundingClientRect();
  return [(e.clientX-box.left-box.width/2)/radius,(box.top+box.height/2-e.clientY)/radius,e.pressure||.5]
}
canvas.onpointerdown=e=>{
  if(e.button!==0)return;
  e.preventDefault();audio();canvas.focus({preventScroll:true});
  canvas.classList.add("touching");canvas.setPointerCapture(e.pointerId);start(e.pointerId,...pointer(e))
};
canvas.onpointermove=e=>move(e.pointerId,...pointer(e));
canvas.onpointerup=e=>stop(e.pointerId);
canvas.onpointercancel=canvas.onlostpointercapture=e=>stop(e.pointerId,true);
canvas.oncontextmenu=e=>e.preventDefault();
addEventListener('blur',cancelTouches);
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelTouches()});
addEventListener('keydown',e=>{
  if(e.key==='Escape'){location.href='./index.html';return}
  canvas.classList.remove('touching');
  if(e.target!==canvas)return;
  if(e.code==='Space'||e.code==='Enter'){
    e.preventDefault();if(!e.repeat){audio();if(spinMode)changeMode(false);start('key',0,0)}
  }
  if(e.key.startsWith('Arrow')){
    e.preventDefault();autoTurn=null;
    const axis=e.key==='ArrowLeft'||e.key==='ArrowRight'?[0,1,0]:[1,0,0];
    turn(axis,e.key==='ArrowRight'||e.key==='ArrowDown'?.28:-.28);request()
  }
});
addEventListener('keyup',e=>{if(e.code==='Space'||e.code==='Enter')stop('key')});
function request(){if(!job)job=requestAnimationFrame(frame)}
function frame(time){
  job=0;
  const dt=clamp((time-prev)/1000,.001,.04);prev=time;
  spawn=Math.min(1,spawn+dt*2.6);
  if(autoTurn){
    const t=autoTurn.t;
    autoTurn.t=reduce?1:Math.min(1,t+dt*1.26);
    turn(autoTurn.axis,autoTurn.angle*.5*(Math.cos(t*Math.PI)-Math.cos(autoTurn.t*Math.PI)));
    if(autoTurn.t===1){autoTurn=null;hint()}
  }
  let moving=!!autoTurn||spawn<1,total=0;
  forces.fill(0);pulls.fill(0);
  for(let i=pads.length-1;i>=0;i--){
    const pad=pads[i];
    pad.time+=dt;pad.timer+=dt;
    if(remaining&&pad.pressed&&Math.hypot(pad.x,pad.y)<1.12&&pad.timer>=.072){
      const deep=clamp((pad.time-.08)*2.6);
      stress(pad,(.35+.45*deep)*(.75+pad.force*.5),.39+deep*.24);
      pad.timer=0
    }
    pad.power+=((pad.pressed?.73+.27*pad.force:0)-pad.power)*(1-Math.exp(-dt*(pad.pressed?21:13)));
    if(!pad.pressed&&pad.power<.002){pads.splice(i,1);continue}
    pulls.set([pad.dragX*pad.power,pad.dragY*pad.power],2*i);
    forces.set([...pad.dir,pad.power],4*i);total+=pad.power*(pad.soft?1:.48);moving=true
  }
  // Integrate at a bounded step for frame-rate independent squeeze and overshoot.
  const steps=Math.ceil(dt*120),h=dt/steps;
  for(let i=0;i<steps;i++){
    const target=Math.min(.225,total*.105+impact*.14);
    velocity+=((target-squash)*385-velocity*14)*h;
    squash+=velocity*h;impact*=Math.exp(-h*10)
  }
  if(Math.abs(squash)+Math.abs(velocity)*.05>.0001)moving=true;
  else squash=velocity=0;
  for(const c of cells){
    if(c.flight){
      const f=c.flight;
      f.age+=dt;f.v[1]-=10.8*dt;
      f.pos=add(f.pos,scale(f.v,dt));f.basis=compose(rotate(f.axis,f.speed*dt),f.basis);
      if(f.pos[1]<-1.055&&!f.bounced){
        f.pos[1]=-1.055;f.v[1]*=-.27;f.speed*=.6;f.bounced=true
      }
      f.size=clamp(1-(f.age-.38)*3.2);
      if(reduce||f.size<=0)c.flight=null;
      moving=true
    }else if(!c.removed){
      const gap=c.damage<.14?0:clamp(.36+c.damage);
      c.gap+=(gap-c.gap)*(1-Math.exp(-dt*26));
      if(Math.abs(c.gap-gap)>.001)moving=true
    }
  }
  const size=radius*(1-.49*(1-spawn)**3+.065*Math.sin(6.28*spawn)*(1-spawn));
  draw(cells,basis,palette,[2*size/stage.clientWidth,2*size/stage.clientHeight],forces,squash,pulls);
  if(moving)request()
}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();cancelAnimationFrame(job);job=0});
canvas.addEventListener('webglcontextrestored',()=>{initRenderer();resize()});
addEventListener('resize',resize);
coat(0);resize();
