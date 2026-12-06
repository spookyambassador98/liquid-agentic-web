// Hero background: a full-screen fragment shader of slow, iridescent liquid. Domain-warped
// noise gives the flow; the cursor stirs it; scrolling dims and stretches it.
const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;

const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse; uniform float uScroll; uniform float uStir;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);}
float fbm(vec2 p){float v=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<6;i++){v+=a*noise(p);p=m*p;a*=.5;}return v;}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes.xy;
  vec2 p=(gl_FragCoord.xy-.5*uRes.xy)/uRes.y;
  float t=uTime*.06;
  vec2 m=(uMouse-.5)*vec2(uRes.x/uRes.y,1.);
  float d=length(p-m);
  p+= (p-m)*exp(-d*d*6.)*.35*uStir;
  p.y+=uScroll*.6;
  vec2 q=vec2(fbm(p*1.4+t),fbm(p*1.4+vec2(5.2,1.3)-t));
  vec2 r=vec2(fbm(p*1.4+4.*q+vec2(1.7,9.2)+t*1.3),fbm(p*1.4+4.*q+vec2(8.3,2.8)-t));
  float f=fbm(p*1.4+4.*r);
  vec3 ink=vec3(.027,.027,.04);
  vec3 blue=vec3(.29,.23,1.);
  vec3 violet=vec3(.61,.48,1.);
  vec3 lime=vec3(.83,1.,.23);
  vec3 col=mix(ink,blue,clamp(pow(f,2.6)*2.,0.,1.));
  col=mix(col,violet,clamp(length(q)*.5-.15,0.,1.)*.45);
  float ridge=pow(clamp(1.-abs(r.x-.55)*5.,0.,1.),6.);
  col+=lime*ridge*.38;
  col+=vec3(.9,.95,1.)*pow(f,8.)*1.1;
  col*=mix(.35,1.,smoothstep(.0,.9,uv.x*.8+uv.y*.6));
  float vig=smoothstep(1.25,.25,length((uv-.5)*vec2(1.2,1.)));
  col*=mix(.25,1.,vig);
  col=mix(col,ink,clamp(uScroll*1.4,0.,1.));
  col*=smoothstep(0.,.35,uv.y)*.55+.45;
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
  const uRes = u("uRes"), uTime = u("uTime"), uMouse = u("uMouse"), uScroll = u("uScroll"), uStir = u("uStir");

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
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  requestAnimationFrame(frame);
  return state;
}
