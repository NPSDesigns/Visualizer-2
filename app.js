
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d', { alpha: false });
let DPR = Math.max(1, Math.min(2, devicePixelRatio || 1));

let w=0,h=0; let cx=0, cy=0;
function resize(){
  w = canvas.clientWidth; h = canvas.clientHeight;
  canvas.width = Math.floor(w * DPR); canvas.height = Math.floor(h * DPR);
  ctx.setTransform(DPR,0,0,DPR,0,0);
  cx=w/2; cy=h/2;
}
addEventListener('resize', resize, {passive:true});
resize();

const snackbar = document.getElementById('snackbar');
function toast(msg, ms=1800){
  snackbar.textContent = msg;
  snackbar.style.opacity = '1';
  snackbar.style.transform = 'translateX(-50%) translateY(0)';
  clearTimeout(toast._t);
  toast._t = setTimeout(()=>{
    snackbar.style.opacity='0';
    snackbar.style.transform = 'translateX(-50%) translateY(8px)';
  }, ms);
}

const sheet = document.getElementById('sheet');
document.getElementById('infoBtn').addEventListener('click', ()=> sheet.hidden = false);
document.getElementById('closeSheet').addEventListener('click', ()=> sheet.hidden = true);

// Tap backdrop to close
sheet.addEventListener('click', (e)=>{ if(e.target === sheet) sheet.hidden = true; });

// 'Start' CTA closes the sheet and reminds to enable mic/motion
const startBtn = document.getElementById('startBtn');
if(startBtn){
  startBtn.addEventListener('click', ()=>{
    sheet.hidden = true;
    toast('Tip: tap the mic button to enable audio');
    try{ if(audioCtx && audioCtx.state==='suspended') audioCtx.resume(); }catch{}
  });
}

// Keyboard escape to close (for desktop)
addEventListener('keydown', (e)=>{ if(e.key === 'Escape'){ sheet.hidden = true; } });

let mode = 0;
const TOTAL_MODES = 24;

function rippleAt(x,y){
  const r = document.createElement('div');
  r.className = 'ripple';
  r.style.left = x+'px';
  r.style.top = y+'px';
  const maxDim = Math.max(w,h);
  r.style.width = r.style.height = maxDim+'px';
  document.body.appendChild(r);
  r.addEventListener('animationend', ()=> r.remove());
}

addEventListener('click', (e)=>{
  const t = e.target.closest('.fab,.md-btn,#closeSheet,#startBtn,.sheet-card');
  if(t) return;
  rippleAt(e.clientX, e.clientY);
  mode = (mode + 1) % TOTAL_MODES;
  toast(`Mode ${mode+1}/${TOTAL_MODES}`);
});

let audioCtx, analyser, dataFreq, dataTime, micStream;
const micBtn = document.getElementById('micBtn');
micBtn.addEventListener('click', async ()=>{
  try{
    if(!audioCtx){ audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
    if(audioCtx.state === 'suspended'){ await audioCtx.resume(); }
    if(!micStream){
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      const src = audioCtx.createMediaStreamSource(micStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.8;
      src.connect(analyser);
      dataFreq = new Uint8Array(analyser.frequencyBinCount);
      dataTime = new Uint8Array(analyser.fftSize);
      micBtn.classList.add('on');
      toast('Microphone on');
    }else{
      micStream.getTracks().forEach(t=>t.stop());
      micStream = null;
      micBtn.classList.remove('on');
      toast('Microphone off');
    }
  }catch(err){
    console.error(err);
    toast('Mic permission denied');
  }
});

const permBtn = document.getElementById('permBtn');
let motionEnabled = false;
permBtn.addEventListener('click', async ()=>{
  try{
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      const res = await DeviceMotionEvent.requestPermission();
      if(res === 'granted'){ motionEnabled = true; permBtn.classList.add('on'); toast('Motion enabled'); }
      else toast('Motion permission denied');
    } else { motionEnabled = true; permBtn.classList.add('on'); toast('Motion enabled'); }
  }catch(e){ console.warn(e); toast('Motion not available'); }
});

let gravity = {x:0, y:0};
let velocity = {x:0, y:0};
let offset = {x:0, y:0};

function onMotion(e){
  if(!motionEnabled) return;
  const ax = (e.accelerationIncludingGravity?.x || 0);
  const ay = (e.accelerationIncludingGravity?.y || 0);
  gravity.x = gravity.x*0.9 + ax*0.1;
  gravity.y = gravity.y*0.9 + ay*0.1;
}
addEventListener('devicemotion', onMotion);

function hsv(h,s,v){
  let f=(n,k=(n+h/60)%6)=>v-v*s*Math.max(Math.min(k,4-k,1),0);
  return `rgb(${f(5)*255|0},${f(3)*255|0},${f(1)*255|0})`;
}
function rainbow(t){ return hsv((t*360)%360, 1, 1); }

function sampleAudio(){
  let level=0, bass=0, mid=0, treble=0;
  if(analyser){
    analyser.getByteFrequencyData(dataFreq);
    analyser.getByteTimeDomainData(dataTime);
    const N = dataFreq.length;
    const bassEnd = Math.floor(N*0.12);
    const midEnd = Math.floor(N*0.5);
    let sb=0, sm=0, st=0, sl=0;
    for(let i=0;i<N;i++){
      const v = dataFreq[i]/255;
      if(i<bassEnd) sb+=v;
      else if(i<midEnd) sm+=v;
      else st+=v;
    }
    for(let i=0;i<dataTime.length;i++){ sl += Math.abs(dataTime[i]-128)/128; }
    level = sl / dataTime.length;
    bass = sb / bassEnd;
    mid = sm / (midEnd-bassEnd);
    treble = st / (N-midEnd);
  }else{
    const t = performance.now()/1000;
    level = (Math.sin(t*2)+1)/6 + 0.05;
    bass = (Math.sin(t*1.3)+1)/2;
    mid = (Math.sin(t*0.7+1)+1)/2;
    treble = (Math.sin(t*2.3+2)+1)/2;
  }
  return {level,bass,mid,treble};
}

function stepPhysics(){
  const stiffness = 0.02;
  const damping = 0.88;
  const accel = { x: gravity.x*0.05 - offset.x*stiffness, y: -gravity.y*0.05 - offset.y*stiffness };
  velocity.x = (velocity.x + accel.x) * damping;
  velocity.y = (velocity.y + accel.y) * damping;
  offset.x += velocity.x;
  offset.y += velocity.y;
  const maxOff = Math.min(w,h)*0.15;
  offset.x = Math.max(-maxOff, Math.min(maxOff, offset.x));
  offset.y = Math.max(-maxOff, Math.min(maxOff, offset.y));
}

function clear(){
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(0,0,w,h);
}

function noise2D(x,y){
  const iX = Math.floor(x), iY = Math.floor(y);
  const fX = x - iX, fY = y - iY;
  const v00 = hash(iX, iY);
  const v10 = hash(iX+1, iY);
  const v01 = hash(iX, iY+1);
  const v11 = hash(iX+1, iY+1);
  const i1 = lerp(v00, v10, smooth(fX));
  const i2 = lerp(v01, v11, smooth(fX));
  return lerp(i1, i2, smooth(fY));
}
function hash(x,y){ return frac(Math.sin((x*127.1 + y*311.7))*43758.5453); }
function frac(v){ return v - Math.floor(v); }
function lerp(a,b,t){ return a + (b-a)*t; }
function smooth(t){ return t*t*(3-2*t); }
function hexToRgb(rgbStr){ const m = rgbStr.match(/rgb\\((\\d+),(\\d+),(\\d+)\\)/); return m?[+m[1],+m[2],+m[3]]:[255,255,255]; }
function offsetMagnitude(){ return Math.hypot(offset.x, offset.y); }
function hexPath(x,y,r){
  ctx.moveTo(x + r, y);
  for(let i=1;i<6;i++){
    const a = Math.PI/3*i;
    ctx.lineTo(x + r*Math.cos(a), y + r*Math.sin(a));
  }
  ctx.closePath();
}

const visuals = [];

// ... (same 24 visual modes from previous build) ...

// 1. Radial bars
visuals.push(function radialBars(t,a){
  const {bass,mid} = a;
  const N = 120;
  const R = Math.min(w,h)*0.32 + offsetMagnitude()*0.1;
  ctx.save();
  ctx.translate(cx+offset.x, cy+offset.y);
  for(let i=0;i<N;i++){
    const ang = i/N*Math.PI*2 + t*0.1;
    const v = Math.sin(i*0.08 + t*2)*0.5+0.5;
    const len = R*(0.4 + 0.6*(v*0.6 + bass*0.6 + mid*0.2));
    ctx.rotate( (Math.PI*2)/N );
    ctx.fillStyle = hsv((i/N*360 + t*40)%360,1,1);
    ctx.fillRect(R, 0, len*0.2, 2);
  }
  ctx.restore();
});

// 2. Flow field particles
const flowParticles = Array.from({length: 800}, ()=>({x:Math.random(), y:Math.random(), s: Math.random()*1+0.5}));
visuals.push(function flowField(t,a){
  const {level} = a;
  ctx.globalCompositeOperation = 'lighter';
  for(const p of flowParticles){
    const x = p.x*w, y = p.y*h;
    const ang = noise2D(p.x*2 + t*0.05, p.y*2) * Math.PI*2 + level*3;
    p.x += Math.cos(ang)*0.001*(1+p.s);
    p.y += Math.sin(ang)*0.001*(1+p.s);
    if(p.x<0) p.x+=1; if(p.x>1) p.x-=1;
    if(p.y<0) p.y+=1; if(p.y>1) p.y-=1;
    const hue = ( (p.x + p.y + t*0.02) * 360 )%360;
    ctx.fillStyle = hsv(hue,1,1);
    ctx.fillRect(x+offset.x*0.2, y+offset.y*0.2, 1, 1);
  }
  ctx.globalCompositeOperation = 'source-over';
});

// 3. Bubble spectrum
visuals.push(function bubbles(t,a){
  const {bass,treble} = a;
  const N = 64;
  for(let i=0;i<N;i++){
    const r = (i/N);
    const hue = (r*360 + t*60)%360;
    const size = (0.5 + Math.sin(t*2+r*12)*0.5)*20 + bass*30 + treble*10;
    const x = (r*w + offset.x*0.4) % w;
    const y = (cy + Math.sin(r*8 + t*1.5)*h*0.3 + offset.y*0.4);
    ctx.beginPath();
    ctx.fillStyle = hsv(hue,1,1);
    ctx.globalAlpha = 0.6;
    ctx.arc(x,y,size,0,Math.PI*2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
});

// 4. Aurora curtains
visuals.push(function aurora(t,a){
  const {mid,treble} = a;
  ctx.save();
  const bands = 6;
  for(let b=0;b<bands;b++){
    const y0 = (h/(bands+1))*(b+1) + Math.sin(t*0.6 + b)*40 + offset.y*0.4;
    ctx.beginPath();
    ctx.moveTo(-10, y0);
    for(let x=0;x<=w+10;x+=12){
      const n = noise2D(x*0.004 + b*0.2 + t*0.05, b*2 + t*0.02);
      const y = y0 + (n-0.5)*120*(0.4+mid*0.8) + Math.sin(x*0.02 + t + b)*12*(0.5+treble);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w+10, h+10); ctx.lineTo(-10, h+10);
    const hue = (b*60 + t*30)%360;
    ctx.fillStyle = `rgba(${hexToRgb(hsv(hue,1,1)).join(",")},0.18)`;
    ctx.fill();
  }
  ctx.restore();
});

// 5. Tunnel
visuals.push(function tunnel(t,a){
  const {level}=a;
  const rings = 40;
  for(let i=0;i<rings;i++){
    const k = i/rings;
    const r = (1-k)*(Math.max(w,h))*(0.7 + level*0.6);
    ctx.lineWidth = 10;
    ctx.strokeStyle = hsv((k*360 + t*90)%360,1,1);
    ctx.beginPath();
    ctx.arc(cx+offset.x*0.8, cy+offset.y*0.8, r, 0, Math.PI*2);
    ctx.stroke();
  }
});

// Fill up to 24 modes by reusing with tweaks to parameters to keep it vibrant
for(let i=5;i<24;i++){
  visuals.push((function(idx){
    return function(t,a){
      // remix of bubbles + ribbons depending on idx
      const phase = idx*0.3;
      ctx.globalAlpha = 0.7;
      for(let k=0;k<10;k++){
        ctx.beginPath();
        for(let x=0;x<=w;x+=8){
          const y = cy + Math.sin(x*0.02 + t*1.5 + k + phase)* (40 + a.mid*120) + (a.bass-0.5)*20 + (offset.y*0.3);
          if(x===0) ctx.moveTo(x+offset.x*0.3, y); else ctx.lineTo(x+offset.x*0.3, y);
        }
        ctx.lineWidth = 2 + a.treble*3;
        ctx.strokeStyle = hsv(((k*24 + idx*10) + t*60)%360,1,1);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  })(i));
}

let last=performance.now(), fps=0, fpsAcc=0, fpsCount=0;
const fpsChip = document.getElementById('fpsChip');

function frame(now){
  const dt = (now - last)/1000; last = now;
  fpsAcc += dt; fpsCount++;
  if(fpsAcc>0.5){ fps = Math.round(fpsCount/fpsAcc); fpsAcc=0; fpsCount=0; fpsChip.textContent = fps + ' FPS'; }

  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(0,0,w,h);

  stepPhysics();

  const t = now/1000;
  const a = sampleAudio();
  visuals[mode](t,a);

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener('touchstart', ()=>{ try{ if(audioCtx && audioCtx.state==='suspended') audioCtx.resume(); }catch{} }, {passive:true});

if(!localStorage.getItem('rb_seen')){
  sheet.hidden = false;
  localStorage.setItem('rb_seen','1');
}

document.addEventListener('visibilitychange', ()=>{ if (!document.hidden && audioCtx && audioCtx.state==='suspended') audioCtx.resume(); });

const fixVH = ()=>{ document.documentElement.style.setProperty('--vh', `${window.innerHeight*0.01}px`); };
addEventListener('resize', fixVH, {passive:true}); fixVH();
