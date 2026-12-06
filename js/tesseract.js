// The hero's 4D object: a glass tesseract (a hypercube), drawn edge by edge in WebGL.
// It turns through the fourth dimension, so its 3D shadow keeps changing while it stays
// the same object: one page, a different view for every reader. Its 16 corners glow
// lime and never break away, like the locked numbers. Scrolling turns it inside out and
// flies the camera through it into the page.

const VS = `
attribute vec3 aPos; attribute vec4 aCol;
varying vec4 vCol; varying float vAcross;
void main(){ vCol = aCol; vAcross = aPos.z; gl_Position = vec4(aPos.xy, 0., 1.); }`;
const FS = `
precision mediump float;
varying vec4 vCol; varying float vAcross;
void main(){
  float x = vAcross;
  float a = exp(-x*x*14.) + exp(-x*x*1.6) * .22;
  gl_FragColor = vec4(vCol.rgb, vCol.a * a);
}`;
const PVS = `
attribute vec2 aPos; attribute float aSize; attribute vec4 aCol;
varying vec4 vCol;
void main(){ vCol = aCol; gl_PointSize = aSize; gl_Position = vec4(aPos, 0., 1.); }`;
const PFS = `
precision mediump float;
varying vec4 vCol;
void main(){
  float d = length(gl_PointCoord - .5) * 2.;
  float a = exp(-d*d*9.) + exp(-d*d*2.) * .35;
  gl_FragColor = vec4(mix(vCol.rgb, vec3(1.), exp(-d*d*40.)), vCol.a * a);
}`;

const spectrum = (x) => [0, 0.33, 0.67].map((o) => Math.min(1, Math.max(0, 0.5 + 0.5 * Math.cos(6.2832 * (x + o)))));

// 16 corners, 32 edges (corners that differ in one axis), 24 square faces.
const V4 = [];
for (let i = 0; i < 16; i++) V4.push([0, 1, 2, 3].map((b) => ((i >> b) & 1 ? 1 : -1)));
const EDGES = [];
for (let i = 0; i < 16; i++) for (let b = 0; b < 4; b++) { const j = i ^ (1 << b); if (j > i) EDGES.push([i, j, b]); }
const FACES = [];
for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) {
  const rest = [0, 1, 2, 3].filter((k) => k !== a && k !== b);
  for (let r = 0; r < 4; r++) {
    let base = 0;
    if (r & 1) base |= 1 << rest[0];
    if (r & 2) base |= 1 << rest[1];
    FACES.push([base, base | (1 << a), base | (1 << a) | (1 << b), base | (1 << b), a * 4 + b]);
  }
}

function rot(v, i, j, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const a = v[i], b = v[j];
  v[i] = a * c - b * s;
  v[j] = a * s + b * c;
}

export function startTesseract(canvas, heroState) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false });
  if (!gl) return null;
  const mk = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return p;
  };
  const prog = mk(VS, FS);
  const pprog = mk(PVS, PFS);
  const buf = gl.createBuffer();
  const pbuf = gl.createBuffer();
  const triData = new Float32Array((EDGES.length + FACES.length) * 6 * 7);
  const ptData = new Float32Array(16 * 7);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.clearColor(0, 0, 0, 0);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let W = 1, H = 1;
  const resize = () => {
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.max(1, Math.floor(W * dpr));
    canvas.height = Math.max(1, Math.floor(H * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  resize();
  window.addEventListener("resize", resize);

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const state = { progress: 0, eased: 0 };
  const t0 = performance.now();
  const P = new Array(16); // projected corners: [px, py, depthScale, visible, w]

  const frame = (now) => {
    requestAnimationFrame(frame);
    if (heroState && !heroState.visible) return;
    const t = reduce ? 6 : (now - t0) / 1000;
    state.eased += (state.progress - state.eased) * 0.12;
    const p = state.eased;
    const mobile = W < 760;
    const mouse = heroState?.mouse || [0.5, 0.5];

    // 4D turn: idle drift, plus one full inside-out turn across the scroll.
    const aXW = t * 0.23 + p * Math.PI * 1.15;
    const aYW = t * 0.11 + p * Math.PI * 0.55;
    const aZW = t * 0.07;
    const camDist = 5.4 - 4.75 * p * p; // fly in
    const focal = (mobile ? 1.15 : 1.55) * H;
    const cx = W * (mobile ? 0.5 : 0.5 + 0.22 * (1 - p));
    const cy = H * (mobile ? 0.25 + 0.22 * p : 0.42 + 0.06 * p);
    const fade = 1 - Math.max(0, (p - 0.82) / 0.18);

    for (let i = 0; i < 16; i++) {
      const v = V4[i].slice();
      rot(v, 0, 3, aXW); rot(v, 1, 3, aYW); rot(v, 2, 3, aZW);
      const k = 1 / (2.6 - v[3]); // 4D -> 3D perspective: the inner cube is the far cell
      let x = v[0] * k * 2.2, y = v[1] * k * 2.2, z = v[2] * k * 2.2;
      // 3D tilt with the mouse
      const ry = t * 0.12 + (mouse[0] - 0.5) * 0.9;
      const rx = 0.42 + (0.5 - mouse[1]) * 0.6 + p * 0.5;
      let c = Math.cos(ry), s = Math.sin(ry);
      [x, z] = [x * c + z * s, -x * s + z * c];
      c = Math.cos(rx); s = Math.sin(rx);
      [y, z] = [y * c - z * s, y * s + z * c];
      const dz = camDist - z;
      const vis = dz > 0.15;
      const ps = focal / Math.max(dz, 0.15);
      const sc = mobile ? 0.36 : 0.5;
      P[i] = [cx + x * ps * sc, cy - y * ps * sc, ps / focal, vis, v[3]];
    }
    // Where the light hits: the tesseract's centre, for the background beam.
    if (heroState) heroState.hit = [cx, cy];

    const toClip = (px, py) => [(px / W) * 2 - 1, 1 - (py / H) * 2];
    let n = 0;
    const put = (px, py, across, col) => {
      const [x, y] = toClip(px, py);
      triData[n++] = x; triData[n++] = y; triData[n++] = across;
      triData[n++] = col[0]; triData[n++] = col[1]; triData[n++] = col[2]; triData[n++] = col[3];
    };
    // faces: faint glass
    for (const [a, b, c, d, pair] of FACES) {
      const q = [P[a], P[b], P[c], P[d]];
      if (q.some((v) => !v[3])) continue;
      const sp = spectrum(pair / 16 + t * 0.03);
      const col = [sp[0] * 0.7 + 0.3, sp[1] * 0.7 + 0.3, sp[2] * 0.7 + 0.35, 0.055 * fade];
      put(q[0][0], q[0][1], 0, col); put(q[1][0], q[1][1], 0, col); put(q[2][0], q[2][1], 0, col);
      put(q[0][0], q[0][1], 0, col); put(q[2][0], q[2][1], 0, col); put(q[3][0], q[3][1], 0, col);
    }
    // edges: glowing glass rods, thicker when near
    for (const [i, j, axis] of EDGES) {
      const A = P[i], B = P[j];
      if (!A[3] || !B[3]) continue;
      let dx = B[0] - A[0], dy = B[1] - A[1];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const wA = Math.min(70, (5 + 40 * A[2]) * (mobile ? 0.8 : 1)), wB = Math.min(70, (5 + 40 * B[2]) * (mobile ? 0.8 : 1));
      const sp = spectrum(axis * 0.22 + (A[4] + B[4]) * 0.08 + t * 0.05);
      const inner = (A[4] + B[4]) < 0 ? 0.55 : 1; // the far cell glows less
      const col = [0.35 + sp[0] * 0.65, 0.35 + sp[1] * 0.65, 0.4 + sp[2] * 0.6, 0.95 * inner * fade];
      const nx = -dy, ny = dx;
      put(A[0] + nx * wA, A[1] + ny * wA, 1, col);
      put(A[0] - nx * wA, A[1] - ny * wA, -1, col);
      put(B[0] + nx * wB, B[1] + ny * wB, 1, col);
      put(B[0] + nx * wB, B[1] + ny * wB, 1, col);
      put(A[0] - nx * wA, A[1] - ny * wA, -1, col);
      put(B[0] - nx * wB, B[1] - ny * wB, -1, col);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, triData.subarray(0, n), gl.DYNAMIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos"), aCol = gl.getAttribLocation(prog, "aCol");
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(aCol); gl.vertexAttribPointer(aCol, 4, gl.FLOAT, false, 28, 12);
    gl.drawArrays(gl.TRIANGLES, 0, n / 7);
    gl.disableVertexAttribArray(aPos); gl.disableVertexAttribArray(aCol);

    // corners: the locked numbers, lime
    let m = 0;
    for (const v of P) {
      if (!v[3]) continue;
      const [x, y] = toClip(v[0], v[1]);
      ptData[m++] = x; ptData[m++] = y; ptData[m++] = Math.min(160, (16 + 70 * v[2]) * dpr);
      ptData[m++] = 0.83; ptData[m++] = 1; ptData[m++] = 0.23; ptData[m++] = (v[4] < 0 ? 0.6 : 1) * fade;
    }
    gl.useProgram(pprog);
    gl.bindBuffer(gl.ARRAY_BUFFER, pbuf);
    gl.bufferData(gl.ARRAY_BUFFER, ptData.subarray(0, m), gl.DYNAMIC_DRAW);
    const pPos = gl.getAttribLocation(pprog, "aPos"), pSize = gl.getAttribLocation(pprog, "aSize"), pCol = gl.getAttribLocation(pprog, "aCol");
    gl.enableVertexAttribArray(pPos); gl.vertexAttribPointer(pPos, 2, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(pSize); gl.vertexAttribPointer(pSize, 1, gl.FLOAT, false, 28, 8);
    gl.enableVertexAttribArray(pCol); gl.vertexAttribPointer(pCol, 4, gl.FLOAT, false, 28, 12);
    gl.drawArrays(gl.POINTS, 0, m / 7);
    gl.disableVertexAttribArray(pPos); gl.disableVertexAttribArray(pSize); gl.disableVertexAttribArray(pCol);
  };
  requestAnimationFrame(frame);
  return state;
}
