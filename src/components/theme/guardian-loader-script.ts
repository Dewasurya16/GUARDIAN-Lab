export const GUARDIAN_LOADER_CONFIG = {
  word: "GUARDIANS",
  dim: 0.55,
  settleMs: 130,
  fallbackReadyMs: 12000,
  routeFallbackReadyMs: 6500,
  forceRemoveMs: 25000,
} as const;

export const GUARDIAN_LOADER_PALETTES = {
  light: {
    backdropRgb: "18,30,24", // Deep Pine Charcoal dim veil (dims bright Mineral Paper web cleanly)
    c0: [0.961, 0.965, 0.957] as const, // #F5F6F4 Crisp Mineral White
    c1: [0.408, 0.722, 0.58] as const, // #68B894 Botanical Forest Sage
    c2: [1, 0.996, 0.988] as const, // #FFFFFC Mineral Paper glint
    shadow: [0.031, 0.071, 0.051] as const, // #08120D Deep Forest shadow
    plainColor: "#F5F6F4",
    plainShadow: "0 1px 3px #0b1611,0 0 14px #121e18",
  },
  dark: {
    backdropRgb: "10,9,8", // Deep Raw Iron dim veil (dims dark web cleanly)
    c0: [0.922, 0.902, 0.863] as const, // #EBE6DC Warm Chalk
    c1: [0.788, 0.373, 0.31] as const, // #C95F4F Soft Warm Terracotta
    c2: [0.855, 0.706, 0.471] as const, // #DAB478 Warm Mineral Ochre glint
    shadow: [0.02, 0.016, 0.016] as const, // #050404 Deep Raw Iron shadow
    plainColor: "#EBE6DC",
    plainShadow: "0 1px 3px #050404,0 0 14px #0a0908",
  },
} as const;

export interface GuardianLoaderHandle {
  markReady: () => void;
  stop: () => void;
}

interface GuardianSerbukGlobal {
  start: (options?: {
    initialReady?: boolean;
    bindWindowLoad?: boolean;
    settleMs?: number;
    fallbackReadyMs?: number;
  }) => GuardianLoaderHandle | null;
}

declare global {
  interface Window {
    __guardiansSerbuk?: GuardianSerbukGlobal;
  }
}

let activeRouteHandle: GuardianLoaderHandle | null = null;

/**
 * Triggers the adaptive GUARDIAN WebGL powder loader during client-side route transitions.
 */
export function startGuardianPageLoader(): GuardianLoaderHandle | null {
  if (typeof window === "undefined") return null;
  const api = window.__guardiansSerbuk;
  if (!api) return null;
  activeRouteHandle = api.start({
    initialReady: false,
    bindWindowLoad: false,
    settleMs: GUARDIAN_LOADER_CONFIG.settleMs,
    fallbackReadyMs: GUARDIAN_LOADER_CONFIG.routeFallbackReadyMs,
  });
  return activeRouteHandle;
}

/**
 * Signals that the destination route has painted so the dust smoothly finishes forming
 * "GUARDIAN" and clears immediately.
 */
export function markGuardianPageLoaderReady(): void {
  if (!activeRouteHandle) return;
  activeRouteHandle.markReady();
  activeRouteHandle = null;
}

/**
 * Self-contained pre-hydration WebGL dust loader script mounted inside stationary #loader-root.
 * Adapts formation speed dynamically to actual refresh/navigation readiness:
 * - While loading/navigating: dust smoothly converges asymptotically toward 86% so it never stalls.
 * - The instant the page/route finishes: smoothly glides the remaining progress to 100%, holds a
 *   crisp 130ms settle beat, and immediately vanishes without closing animation.
 * The loader is position:fixed inset:0, so it sizes from innerWidth/innerHeight: reading
 * root.clientWidth each frame forced a layout during hydration. Touch and low-thread devices draw at
 * 1x density and ~30 fps: the two point passes otherwise took about 1.9s of a throttled phone's load.
 */
export const GUARDIAN_LOADER_SCRIPT = `(()=>{
const P=${JSON.stringify(GUARDIAN_LOADER_PALETTES)};
const getPal=()=>document.documentElement.dataset.theme==='dark'?P.dark:P.light;
function serbukLoader(root,opt){
const word=(opt.word||'').trim()||'GUARDIANS',dim=opt.dim==null?.35:opt.dim;
const settleMs=opt.settleMs==null?130:opt.settleMs;
const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
const lite=matchMedia('(pointer: coarse)').matches||(navigator.hardwareConcurrency||8)<=4,minGap=lite?32:0;let last=-1e9;
const shade=(a,rgb)=>{root.style.background='rgba('+rgb+','+a.toFixed(3)+')'};
let pal=getPal();shade(dim,pal.backdropRgb);
const make=(tag,css)=>{const e=document.createElement(tag);e.style.cssText=css;root.appendChild(e);return e};
const cv=make('canvas','position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none');
let dead=false;
const finish=()=>{if(dead)return;dead=true;opt.done()};
function plain(){cv.remove();const p=getPal();const x=make('div','position:absolute;left:0;right:0;top:46%;text-align:center;font-family:Georgia,serif;font-weight:700;letter-spacing:.08em;color:'+p.plainColor+';text-shadow:'+p.plainShadow+';pointer-events:none');x.style.fontSize='min(7vw,44px)';x.textContent=word;const t0=Date.now(),id=setInterval(()=>{if(opt.ready()&&Date.now()-t0>=280){clearInterval(id);finish()}},40);return{stop(){clearInterval(id);finish()}}}
const gl=cv.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false});
if(!gl)return plain();
const VS='attribute vec2 aT,aS;attribute vec4 aR;attribute float aC;'+
'uniform vec2 uRes,uM;uniform float uD,uTime,uP,uSize,uShadow;'+
'uniform vec3 uCol0,uCol1,uCol2,uShadowCol;'+
'varying vec4 vC;'+
'vec2 rot(vec2 v,float a){float c=cos(a),s=sin(a);return vec2(v.x*c-v.y*s,v.x*s+v.y*c);}'+
'void main(){'+
'float t=uTime;'+
'vec3 col=aC<.5?uCol0:(aC<1.5?uCol1:uCol2);'+
'float begin=aR.x*.26,e=clamp((uP-begin)/.74,0.,1.),k=1.-pow(1.-e,3.);'+
'vec2 pos=aT+rot(aS,sin(k*3.14159)*(.35+aR.w*.85)*(aR.y<.8?1.:-1.))*(1.-k);'+
'float alpha=smoothstep(0.,.42,e)*.98,size=uSize*mix(.6+aR.z*.65,.76+aR.w*.6,k),grain=min(1.,uSize/2.2);'+
'if(e>=1.){pos+=vec2(sin(t*3.1+aR.x*61.),cos(t*2.7+aR.y*53.))*.4*grain;pos.y+=sin(aT.x*.024-t*3.2)*1.1*grain;}'+
'vec2 dm=pos-uM;float md=length(dm);'+
'if(md<105.&&md>.5){float f=(105.-md)/105.;pos+=(dm/md*f*f*70.+vec2(-dm.y,dm.x)/md*f*(aR.z-.25)*52.)*(.2+aR.y*aR.y*1.35);}'+
'if(uShadow>.5){pos+=vec2(.6,2.);size*=2.5;alpha*=.13*k*k;col=uShadowCol;}'+
'gl_Position=vec4(pos.x/uRes.x*2.-1.,1.-pos.y/uRes.y*2.,0.,1.);'+
'gl_PointSize=max(1.,size*uD);'+
'vC=vec4(col,clamp(alpha,0.,1.));}';
const FS='precision mediump float;uniform float uSoft;varying vec4 vC;void main(){float a=vC.a*(1.-smoothstep(uSoft,.5,length(gl_PointCoord-.5)));if(a<.006)discard;gl_FragColor=vec4(vC.rgb*a,a);}';
function program(v,f){const p=gl.createProgram();for(const[type,src]of[[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){console.warn(gl.getShaderInfoLog(s));return null}gl.attachShader(p,s)}gl.linkProgram(p);return gl.getProgramParameter(p,gl.LINK_STATUS)?p:null}
const dust=program(VS,FS);
if(!dust)return plain();
const buf=gl.createBuffer(),U={};
['uRes','uM','uD','uTime','uP','uSize','uShadow','uSoft','uCol0','uCol1','uCol2','uShadowCol'].forEach(n=>U[n]=gl.getUniformLocation(dust,n));
const attrs=[['aT',2,0],['aS',2,2],['aR',4,4],['aC',1,8]].map(a=>[gl.getAttribLocation(dust,a[0]),a[1],a[2]]);
let W=0,H=0,D=0,count=0,C=[0,0],box=[1,1],size=1.5;
function build(){
const g=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
const font=s=>'900 '+s+'px "Arial Black","Segoe UI Black",Montserrat,"Helvetica Neue",Arial,sans-serif';
const chars=Array.from(word),gap=13;g.font=font(200);
const adv=chars.map(c=>c===' '?60:g.measureText(c).width),total=adv.reduce((a,b)=>a+b,0)+gap*(chars.length-1),cap=g.measureText('H').actualBoundingBoxAscent||144;
const maxW=W<640?Math.min(W*.68,280):Math.min(W*.42,460),maxH=W<640?H*.09:H*.11;
const sc=Math.min(maxW/total,maxH/cap),cw=Math.ceil(total*sc)+32,ch=Math.ceil(300*sc)+16;
g.canvas.width=cw;g.canvas.height=ch;g.font=font(200*sc);g.fillStyle='#000';
const base=Math.round(ch/2+cap*sc/2);let x=16;
chars.forEach((c,i)=>{g.fillText(c,x,base);x+=(adv[i]+gap)*sc});
const d=g.getImageData(0,0,cw,ch).data,lit=[];
for(let j=0;j<ch;j++)for(let i=0;i<cw;i++)if(d[(j*cw+i)*4+3]>128)lit.push(i,j);
if(!lit.length)lit.push(cw/2,ch/2);
C=[W/2,H*.48];box=[total*sc/2,cap*sc/2];size=Math.max(1.1,Math.min(1.85,cap*sc/38));
const n=lit.length/2,nW=Math.round(Math.max(5500,Math.min(18000,n/1.15))),spread=Math.max(75,box[1]*2.4),data=new Float32Array(nW*9),R=Math.random,bell=()=>R()+R()+R()-1.5;
for(let i=0;i<nW;i++){const j=Math.floor((i+R())*n/nW)%n*2,tx=C[0]+lit[j]+R()-16-total*sc/2,ty=C[1]+lit[j+1]+R()-(base-cap*sc/2);
data.set([tx,ty,bell()*spread,bell()*spread,R(),R(),R(),R(),R()<.06?2:((tx-C[0])+(ty-C[1])*1.15+(R()-.5)*9<0?0:1)],i*9)}
count=nW;gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW)}
let mx=-1e5,my=-1e5,start=null,prog=calm?1:0,readyAt=null,readyStartProg=0;
const point=e=>{const r=root.getBoundingClientRect();mx=e.clientX-r.left;my=e.clientY-r.top},away=()=>{mx=my=-1e5};
root.addEventListener('pointermove',point);root.addEventListener('pointerdown',point);root.addEventListener('pointerleave',away);root.addEventListener('pointercancel',away);
cv.addEventListener('webglcontextlost',e=>{e.preventDefault();finish()});
const release=()=>{const x=gl.getExtension('WEBGL_lose_context');if(x)x.loseContext()};
function frame(now){
if(dead)return;if(!root.isConnected){dead=true;release();return}
if(now-last<minGap){requestAnimationFrame(frame);return}last=now;
if(start===null)start=now;const el=now-start;
const isReady=opt.ready();
if(calm){
  if(isReady&&el>=220){finish();release();return}
  prog=1;
  cv.style.opacity=Math.min(1,el/200);
}else if(!isReady){
  prog=.86*(1-Math.exp(-el/680));
}else{
  if(readyAt===null){readyAt=now;readyStartProg=prog}
  const rem=Math.max(0,1-readyStartProg);
  const catchupMs=Math.max(180,Math.min(480,rem*520));
  const u=Math.min(1,(now-readyAt)/catchupMs);
  prog=readyStartProg+rem*(1-Math.pow(1-u,2.2));
  if(u>=1&&now-(readyAt+catchupMs)>=settleMs){finish();release();return}
}
const nextPal=getPal();if(nextPal!==pal){pal=nextPal;shade(dim,pal.backdropRgb)}
const w=innerWidth,h=innerHeight,d=Math.min(window.devicePixelRatio||1,lite?1:2);
if(w!==W||h!==H||d!==D){W=w;H=h;D=d;cv.width=Math.round(w*d);cv.height=Math.round(h*d);build()}
gl.viewport(0,0,cv.width,cv.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.useProgram(dust);gl.bindBuffer(gl.ARRAY_BUFFER,buf);
attrs.forEach(a=>{gl.enableVertexAttribArray(a[0]);gl.vertexAttribPointer(a[0],a[1],gl.FLOAT,false,36,a[2]*4)});
gl.uniform2f(U.uRes,W,H);gl.uniform2f(U.uM,mx,my);gl.uniform1f(U.uD,D);gl.uniform1f(U.uTime,calm?0:el/1000);gl.uniform1f(U.uP,prog);gl.uniform1f(U.uSize,size);
gl.uniform3fv(U.uCol0,pal.c0);gl.uniform3fv(U.uCol1,pal.c1);gl.uniform3fv(U.uCol2,pal.c2);gl.uniform3fv(U.uShadowCol,pal.shadow);
gl.uniform1f(U.uShadow,1);gl.uniform1f(U.uSoft,.05);gl.drawArrays(gl.POINTS,0,count);
gl.uniform1f(U.uShadow,0);gl.uniform1f(U.uSoft,.36);gl.drawArrays(gl.POINTS,0,count);
requestAnimationFrame(frame)}
requestAnimationFrame(frame);
return{stop(){if(dead)return;finish();release()}}}

let active=null;
function launch(cfg){
  const host=document.getElementById("loader-root");
  if(!host)return null;
  if(active){try{active.stop()}catch(e){}active=null}
  const existing=document.getElementById("loader");
  if(existing&&existing.parentNode)existing.remove();
  const loader=document.createElement("div");
  loader.id="loader";
  loader.setAttribute("role","status");
  loader.setAttribute("aria-label","Memuat");
  loader.style.cssText="position:fixed;inset:0;z-index:9999;overflow:hidden;background:rgba("+getPal().backdropRgb+",0.55)";
  host.appendChild(loader);
  let ready=Boolean(cfg&&cfg.initialReady);
  const settleMs=cfg&&typeof cfg.settleMs==="number"?cfg.settleMs:${GUARDIAN_LOADER_CONFIG.settleMs};
  const fallbackMs=cfg&&typeof cfg.fallbackReadyMs==="number"?cfg.fallbackReadyMs:${GUARDIAN_LOADER_CONFIG.fallbackReadyMs};
  const onLoad=()=>{ready=true};
  if(cfg&&cfg.bindWindowLoad)addEventListener("load",onLoad);
  const tReady=setTimeout(()=>{ready=true},fallbackMs);
  let tForce=0;
  let ctrl=null;
  const handle={
    markReady(){ready=true},
    stop(){if(ctrl){ctrl.stop()}else{remove()}}
  };
  const remove=()=>{
    clearTimeout(tReady);
    clearTimeout(tForce);
    if(cfg&&cfg.bindWindowLoad&&typeof removeEventListener==="function")removeEventListener("load",onLoad);
    if(active===handle)active=null;
    if(loader&&loader.parentNode)loader.remove();
  };
  tForce=setTimeout(remove,${GUARDIAN_LOADER_CONFIG.forceRemoveMs});
  active=handle;
  try{
    ctrl=serbukLoader(loader,{
      word:${JSON.stringify(GUARDIAN_LOADER_CONFIG.word)},
      dim:${GUARDIAN_LOADER_CONFIG.dim},
      settleMs:settleMs,
      ready:()=>ready,
      done:remove
    });
  }catch(e){remove()}
  return handle;
}
window.__guardiansSerbuk={start:launch};
launch({initialReady:document.readyState==="complete",bindWindowLoad:true,settleMs:${GUARDIAN_LOADER_CONFIG.settleMs},fallbackReadyMs:${GUARDIAN_LOADER_CONFIG.fallbackReadyMs}});
})();`;
