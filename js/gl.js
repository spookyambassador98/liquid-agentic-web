// Hero background: a beam of white light runs into the 4D glass object (tesseract.js)
// and leaves it as a spectrum: one page in, every reader out. The cursor moves the
// light source; scrolling dims the scene.
const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;

const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse; uniform float uScroll; uniform float uStir; uniform vec2 uHit; uniform float uFlash; uniform float uRing;
vec3 spectrum(float x){return clamp(.5+.5*cos(6.2832*(x+vec3(0.,.33,.67))),0.,1.);}
float sdBox(vec2 p, vec2 b, float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
// a soft beam along direction d from point o; returns intensity, fading behind o
float beam(vec2 p, vec2 o, vec2 d, float w){vec2 v=p-o;float along=dot(v,d);float off=abs(v.x*d.y-v.y*d.x);
  return exp(-off*off/(w*w))*smoothstep(-.05,.25,along);}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes.xy;
  vec2 p=(gl_FragCoord.xy-.5*uRes.xy)/uRes.y;
  float t=uTime;
  vec2 m=(uMouse-.5)*vec2(uRes.x/uRes.y,1.);
  vec3 col=vec3(.024,.024,.036);
  col+=vec3(.06,.05,.16)*smoothstep(1.3,.0,length(p-vec2(.35,.1)));
  vec2 refr=vec2(0.);
  float glass=0.;
  vec3 edge=vec3(0.);
  // the light: white before the sheets, a spectrum after
  vec2 hit=uHit;
  vec2 src=vec2(-1.2,.75)+m*vec2(.15,.25);
  vec2 dir=normalize(hit-src);
  vec2 pr=p+refr;
  float white=beam(pr,src,dir,.007+.003*sin(t*.7))*(1.-smoothstep(-.06,.0,dot(pr-hit,dir)));
  vec3 light=vec3(1.)*white*1.1;
  for(int k=0;k<7;k++){
    float fk=float(k)/6.;
    float a=(fk-.5)*.55;
    vec2 dk=normalize(rot(a)*dir);
    float w=.015+.06*max(0.,dot(pr-hit,dk));
    float b=beam(pr,hit,dk,w)*smoothstep(.05,.3,dot(pr-hit,dir));
    light+=spectrum(.95-fk*.8)*b*.3;
  }
  col+=light*(1.+glass*4.);
  col+=edge*.9;
  col=mix(col,col+vec3(.55,.6,1.)*.06,glass*6.);
  // a glint where the beam meets the first sheet
  col+=vec3(.8,.85,1.)*exp(-length(pr-hit)*5.)*.25;
  // the burst when the hypercube breaks open: a white bloom and a spectral shockwave
  float dh=length(p-hit);
  col+=vec3(.75,.8,1.)*exp(-dh*3.2)*uFlash*.55;
  float rr=uRing*1.9;
  float ring=exp(-pow((dh-rr)*9.,2.))*(1.-uRing)*step(.001,uRing);
  col+=spectrum(dh*.8-t*.05)*ring*.55;
  col+=(hash(gl_FragCoord.xy+t)-.5)*.018;
  col*=mix(.4,1.,smoothstep(.05,.6,uv.x));
  float vig=smoothstep(1.35,.3,length((uv-.5)*vec2(1.25,1.)));
  col*=mix(.3,1.,vig);
  col=mix(col,vec3(.027,.027,.04),clamp(uScroll*1.3,0.,1.)*(1.-uFlash));
  gl_FragColor=vec4(col,1.);
}`;

export function startHeroGL(canvas) {
  const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(prog, n);
  const uRes = u("uRes"), uTime = u("uTime"), uMouse = u("uMouse"), uScroll = u("uScroll"), uStir = u("uStir"), uHit = u("uHit"), uFlash = u("uFlash"), uRing = u("uRing");

  const state = { mouse: [0.5, 0.45], target: [0.5, 0.45], scroll: 0, stir: 0, stirTarget: 0, visible: true };
  const scale = Math.min(window.devicePixelRatio || 1, 1.5) * 0.6; // render small, it's soft anyway
  const resize = () => {
    canvas.width = Math.max(1, Math.floor(canvas.clientWidth * scale));
    canvas.height = Math.max(1, Math.floor(canvas.clientHeight * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  resize();
  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", (e) => {
    state.target = [e.clientX / window.innerWidth, 1 - e.clientY / window.innerHeight];
    state.stirTarget = 1;
  });
  new IntersectionObserver(([entry]) => { state.visible = entry.isIntersecting; }).observe(canvas);

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const t0 = performance.now();
  const frame = (now) => {
    requestAnimationFrame(frame);
    if (!state.visible) return;
    state.mouse[0] += (state.target[0] - state.mouse[0]) * 0.05;
    state.mouse[1] += (state.target[1] - state.mouse[1]) * 0.05;
    state.stir += (state.stirTarget - state.stir) * 0.04;
    state.stirTarget *= 0.985;
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, reduce ? 20 : (now - t0) / 1000);
    gl.uniform2f(uMouse, state.mouse[0], state.mouse[1]);
    gl.uniform1f(uScroll, state.scroll);
    gl.uniform1f(uStir, state.stir);
    gl.uniform1f(uFlash, state.flash || 0);
    gl.uniform1f(uRing, state.ring || 0);
    const hx = state.hit ? state.hit[0] : canvas.clientWidth * 0.72, hy = state.hit ? state.hit[1] : canvas.clientHeight * 0.42;
    gl.uniform2f(uHit, (hx - 0.5 * canvas.clientWidth) / canvas.clientHeight, (0.5 * canvas.clientHeight - hy) / canvas.clientHeight);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  requestAnimationFrame(frame);
  return state;
}
