// The hero's 4D object: a glass tesseract (a hypercube), drawn edge by edge in WebGL.
// It turns through the fourth dimension, so its 3D shadow keeps changing while it stays
// the same object: one page, a different view for every reader. Its corners glow lime
// and never break away, like the locked numbers.
//
// Scrolling plays it in four acts: the object comes forward, turns inside out through
// the fourth dimension, then bursts and unfolds into its net (eight glass cubes in a
// cross, the way a page unfolds into one view per reader), and the camera flies into
// the centre cube and on into the page.

const VS = `
attribute vec3 aPos; attribute vec4 aCol;
varying vec4 vCol; varying float vAcross;
void main(){ vCol = aCol; vAcross = aPos.z; gl_Position = vec4(aPos.xy, 0., 1.); }`;
// glass rod: a hot white core, a coloured body and a wide soft halo
const FS = `
precision mediump float;
varying vec4 vCol; varying float vAcross;
void main(){
  float x = vAcross;
  float core = exp(-x*x*70.);
  float a = exp(-x*x*14.) + exp(-x*x*1.6) * .22 + core * .6;
  gl_FragColor = vec4(mix(vCol.rgb, vec3(1.), core * .5), vCol.a * a);
}`;
// corners are drawn as small quads (point sprites are capped or missing on some GPUs)
const PVS = `
attribute vec2 aPos; attribute vec2 aUV; attribute vec4 aCol;
varying vec4 vCol; varying vec2 vUV;
void main(){ vCol = aCol; vUV = aUV; gl_Position = vec4(aPos, 0., 1.); }`;
const PFS = `
precision mediump float;
varying vec4 vCol; varying vec2 vUV;
void main(){
  vec2 q = vUV * .5;
  float d = length(q) * 2.;
  float a = exp(-d*d*9.) + exp(-d*d*2.) * .35;
  // a four-point glint across the corner
  a += (exp(-abs(q.x)*90.) + exp(-abs(q.y)*90.)) * exp(-d*d*3.) * .5;
  a *= 1. - smoothstep(.55, 1., d); // round off: no square edge where copies overlap
  gl_FragColor = vec4(mix(vCol.rgb, vec3(1.), exp(-d*d*40.)), vCol.a * a);
}`;

const spectrum = (x) => [0, 0.33, 0.67].map((o) => Math.min(1, Math.max(0, 0.5 + 0.5 * Math.cos(6.2832 * (x + o)))));
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);

// 16 corners of the hypercube, each coordinate ±1.
const V4 = [];
for (let i = 0; i < 16; i++) V4.push([0, 1, 2, 3].map((b) => ((i >> b) & 1 ? 1 : -1)));

// Its 8 cells (cubes): the corners where one axis is fixed at -1 or +1. Each cell also
// knows where it lands in the net (the Dali cross): the w=-1 cube in the middle, x and z
// cubes as arms, y cubes above and below, and the w=+1 cube at the foot.
// net(v) maps a corner of the cell to its 3D place in the unfolded net.
const CELLS = [
  { axis: 3, sign: -1, delay: 0.0, hue: 0.0, net: (v) => [v[0], v[1], v[2]] },
  { axis: 0, sign: +1, delay: 0.06, hue: 0.12, net: (v) => [2 + v[3], v[1], v[2]] },
  { axis: 0, sign: -1, delay: 0.06, hue: 0.25, net: (v) => [-2 - v[3], v[1], v[2]] },
  { axis: 2, sign: +1, delay: 0.12, hue: 0.37, net: (v) => [v[0], v[1], 2 + v[3]] },
  { axis: 2, sign: -1, delay: 0.12, hue: 0.5, net: (v) => [v[0], v[1], -2 - v[3]] },
  { axis: 1, sign: +1, delay: 0.2, hue: 0.62, net: (v) => [v[0], 2 + v[3], v[2]] },
  { axis: 1, sign: -1, delay: 0.2, hue: 0.75, net: (v) => [v[0], -2 - v[3], v[2]] },
  { axis: 3, sign: +1, delay: 0.32, hue: 0.87, net: (v) => [v[0], -4 - v[1], v[2]] },
];
const NET_SCALE = 0.5;
const NET_LIFT = 1; // the cross spans y -5..3; lift it so it sits centred
for (const c of CELLS) {
  const free = [0, 1, 2, 3].filter((k) => k !== c.axis);
  c.corners = []; // 4D corner index for each of the cell's 8 local corners
  for (let l = 0; l < 8; l++) {
    let i = c.sign > 0 ? 1 << c.axis : 0;
    free.forEach((ax, bit) => { if (l & (1 << bit)) i |= 1 << ax; });
    c.corners.push(i);
  }
  c.netPos = c.corners.map((i) => c.net(V4[i]).map((x, k) => (x + (k === 1 ? NET_LIFT : 0)) * NET_SCALE));
  c.centre = [0, 1, 2].map((k) => c.netPos.reduce((s, p) => s + p[k], 0) / 8);
  c.edges = [];
  for (let l = 0; l < 8; l++) for (let b = 0; b < 3; b++) { const m = l ^ (1 << b); if (m > l) c.edges.push([l, m, free[b]]); }
  c.faces = [];
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) {
    const r = 3 - a - b;
    for (const rv of [0, 1 << r]) c.faces.push([rv, rv | (1 << a), rv | (1 << a) | (1 << b), rv | (1 << b)]);
  }
}

function rot(v, i, j, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const a = v[i], b = v[j];
  v[i] = a * c - b * s;
  v[j] = a * s + b * c;
}

export function startTesseract(canvas, heroState) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: true });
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
  const triData = new Float32Array((8 * 12 * 3 + 8 * 6) * 6 * 7);
  const ptData = new Float32Array(64 * 6 * 8);
  gl.enable(gl.BLEND);
  // premultiplied canvas: colour adds up, alpha adds up too, so soft glow stays visible
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);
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
  const state = { progress: 0, eased: 0, unfold: 0 };
  const t0 = performance.now();
  let last = t0, idle4d = 0, spin = 0;
  const T3 = new Array(16); // tesseract corners in object space, after the 4D turn
  const proj = CELLS.map(() => new Array(8)); // per cell: [px, py, depth, visible, w]

  const frame = (now) => {
    requestAnimationFrame(frame);
    if (heroState && !heroState.visible) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = reduce ? 6 : (now - t0) / 1000;
    state.eased += (state.progress - state.eased) * 0.12;
    const p = state.eased;
    const mobile = W < 760;
    const mouse = heroState?.mouse || [0.5, 0.5];

    // acts on the scroll
    const come = smooth(0, 0.2, p); // comes forward to the centre
    const turn = smooth(0.12, 0.46, p); // one inside-out turn through 4D
    const U = clamp01((p - 0.44) / 0.3); // unfold
    const fly = smooth(0.74, 1, p); // camera flies in
    const burst = Math.exp(-Math.pow((p - 0.5) / 0.05, 2)); // flash as the cubes break out
    state.unfold = U;

    // 4D turn: idle drift slows to a stop as the net opens; the scroll adds a full turn
    if (!reduce) { idle4d += dt * (1 - U); spin += dt * (0.12 + 0.25 * U * (1 - fly)); }
    const aXW = idle4d * 0.23 + turn * Math.PI;
    const aYW = idle4d * 0.11 + turn * Math.PI * 0.5;
    const aZW = idle4d * 0.07 + turn * Math.PI * 0.25;
    for (let i = 0; i < 16; i++) {
      const v = V4[i].slice();
      rot(v, 0, 3, aXW); rot(v, 1, 3, aYW); rot(v, 2, 3, aZW);
      const k = (1 / (2.6 - v[3])) * 2.2; // 4D -> 3D perspective: the inner cube is the far cell
      T3[i] = [v[0] * k, v[1] * k, v[2] * k, v[3]];
    }

    const camDist = 5.4 + 0.9 * smooth(0.44, 0.7, p) * (1 - fly) - 5.1 * fly * fly;
    const focal = (mobile ? 1.15 : 1.55) * H;
    const cx = W * (mobile ? 0.5 : 0.5 + 0.22 * (1 - come));
    const cy = H * (mobile ? 0.2 + 0.27 * come : 0.42 + 0.06 * come);
    const sc = mobile ? (0.26 + 0.07 * come) * (1 + 0.4 * smooth(0.5, 0.74, p)) : 0.5 * (1 + 0.18 * come);
    // on phones the object sits above the headline; it stays softer until the text lifts
    const fade = (1 - smooth(0.9, 1, p)) * (mobile ? 0.62 + 0.38 * come : 1);
    const ry = spin + (mouse[0] - 0.5) * 0.9 * (1 - fly);
    const rx = 0.42 + (0.5 - mouse[1]) * 0.6 * (1 - fly) - 0.22 * smooth(0.44, 0.74, p) + 0.25 * fly;
    const cyr = Math.cos(ry), syr = Math.sin(ry), cxr = Math.cos(rx), sxr = Math.sin(rx);
    const project = (x, y, z) => {
      [x, z] = [x * cyr + z * syr, -x * syr + z * cyr];
      [y, z] = [y * cxr - z * sxr, y * sxr + z * cxr];
      const dz = camDist - z;
      const ps = focal / Math.max(dz, 0.15);
      return [cx + x * ps * sc, cy - y * ps * sc, ps / focal, dz > 0.15, 0];
    };

    // each cell's corners: from the hypercube to the net. Cells leave one after another,
    // overshoot outwards in the burst and settle into the cross.
    const uc = CELLS.map((c) => easeOut((U - c.delay) / (1 - 0.32)));
    CELLS.forEach((c, ci) => {
      const u = uc[ci];
      const push = 0.75 * Math.sin(Math.PI * u) * (ci ? 1 : 0);
      for (let l = 0; l < 8; l++) {
        const a = T3[c.corners[l]], nb = c.netPos[l];
        const nx = nb[0] + c.centre[0] * push, ny = nb[1] + c.centre[1] * push, nz = nb[2] + c.centre[2] * push;
        const pr = project(a[0] + (nx - a[0]) * u, a[1] + (ny - a[1]) * u, a[2] + (nz - a[2]) * u);
        pr[4] = a[3];
        proj[ci][l] = pr;
      }
    });
    if (heroState) {
      heroState.hit = [cx, cy];
      heroState.flash = burst;
      heroState.ring = clamp01((p - 0.47) / 0.22);
    }

    const toClip = (px, py) => [(px / W) * 2 - 1, 1 - (py / H) * 2];
    let n = 0;
    const put = (px, py, across, col) => {
      const [x, y] = toClip(px, py);
      triData[n++] = x; triData[n++] = y; triData[n++] = across;
      triData[n++] = col[0]; triData[n++] = col[1]; triData[n++] = col[2]; triData[n++] = col[3];
    };
    const bright = 1 + 0.7 * burst;
    // faces: thin glass, tinted per cube once it has left the hypercube
    CELLS.forEach((c, ci) => {
      const u = uc[ci];
      const sp = spectrum(c.hue + t * 0.03);
      for (const f of c.faces) {
        const q = f.map((l) => proj[ci][l]);
        if (q.some((v) => !v[3])) continue;
        const near = clamp01((q.reduce((s, v) => s + v[2], 0) / 4) * camDist);
        const col = [sp[0] * 0.7 + 0.3, sp[1] * 0.7 + 0.3, sp[2] * 0.7 + 0.35, (0.014 + 0.038 * u) * (0.6 + 0.4 * near) * fade * (1 + 0.5 * burst) * (1 - 0.6 * fly)];
        put(q[0][0], q[0][1], 0, col); put(q[1][0], q[1][1], 0, col); put(q[2][0], q[2][1], 0, col);
        put(q[0][0], q[0][1], 0, col); put(q[2][0], q[2][1], 0, col); put(q[3][0], q[3][1], 0, col);
      }
    });
    // edges: glowing glass rods, thicker when near. Every hypercube edge belongs to three
    // cubes, so each copy is dimmed until the cubes come apart. Drawn three times: a red
    // and a blue ghost either side (a chromatic fringe, wider in the burst), then the rod.
    const ab = (1.4 + 9 * burst + 3 * U * (1 - U)) * (mobile ? 0.7 : 1);
    const passes = [[ab, [1, 0.12, 0.2], 0.42], [-ab, [0.2, 0.3, 1], 0.42], [0, null, 1]];
    const wk = mobile ? 0.8 : 1;
    for (const [off, tint, ga] of passes) {
      CELLS.forEach((c, ci) => {
        const u = uc[ci];
        const cellCol = spectrum(c.hue + t * 0.04);
        for (const [la, lb, axis] of c.edges) {
          const A = proj[ci][la], B = proj[ci][lb];
          if (!A[3] || !B[3]) continue;
          let dx = B[0] - A[0], dy = B[1] - A[1];
          const len = Math.hypot(dx, dy) || 1;
          dx /= len; dy /= len;
          const wA = Math.min(38, (5 + 40 * A[2]) * wk), wB = Math.min(38, (5 + 40 * B[2]) * wk);
          const orig = spectrum(axis * 0.22 + (A[4] + B[4]) * 0.08 + t * 0.05);
          const inner = (A[4] + B[4]) < 0 ? 0.55 + 0.45 * u : 1; // the far cell glows less, until it is out
          const near = Math.min(1.25, 0.4 + 0.6 * Math.pow(((A[2] + B[2]) / 2) * camDist, 1.5));
          const share = 0.34 + 0.5 * u;
          const alpha = 0.8 * inner * near * share * fade * bright * ga * (1 - 0.45 * fly);
          const col = tint ? [tint[0], tint[1], tint[2], alpha] : [0, 1, 2].map((k) => {
            const o = 0.35 + orig[k] * 0.65, cc = 0.08 + cellCol[k] * 0.92;
            return o + (cc - o) * u;
          }).concat(alpha);
          const nx = -dy, ny = dx;
          const ox = off, oy = off * 0.35;
          put(A[0] + nx * wA + ox, A[1] + ny * wA + oy, 1, col);
          put(A[0] - nx * wA + ox, A[1] - ny * wA + oy, -1, col);
          put(B[0] + nx * wB + ox, B[1] + ny * wB + oy, 1, col);
          put(B[0] + nx * wB + ox, B[1] + ny * wB + oy, 1, col);
          put(A[0] - nx * wA + ox, A[1] - ny * wA + oy, -1, col);
          put(B[0] - nx * wB + ox, B[1] - ny * wB + oy, -1, col);
        }
      });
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

    // corners: the locked numbers, lime. Each hypercube corner sits in four cubes.
    let m = 0;
    const corner = (x, y, ux, uy, a) => {
      ptData[m++] = x; ptData[m++] = y; ptData[m++] = ux; ptData[m++] = uy;
      ptData[m++] = 0.83; ptData[m++] = 1; ptData[m++] = 0.23; ptData[m++] = a;
    };
    CELLS.forEach((c, ci) => {
      const u = uc[ci];
      for (const v of proj[ci]) {
        if (!v[3]) continue;
        const r = Math.min(80, (11 + 55 * v[2]) * (1 - 0.3 * u) * (1 + 0.6 * burst));
        const a = (v[4] < 0 ? 0.6 + 0.4 * u : 1) * (0.32 + 0.68 * u) * fade;
        const [x0, y0] = toClip(v[0] - r, v[1] - r), [x1, y1] = toClip(v[0] + r, v[1] + r);
        corner(x0, y0, -1, -1, a); corner(x1, y0, 1, -1, a); corner(x1, y1, 1, 1, a);
        corner(x0, y0, -1, -1, a); corner(x1, y1, 1, 1, a); corner(x0, y1, -1, 1, a);
      }
    });
    gl.useProgram(pprog);
    gl.bindBuffer(gl.ARRAY_BUFFER, pbuf);
    gl.bufferData(gl.ARRAY_BUFFER, ptData.subarray(0, m), gl.DYNAMIC_DRAW);
    const pPos = gl.getAttribLocation(pprog, "aPos"), pUV = gl.getAttribLocation(pprog, "aUV"), pCol = gl.getAttribLocation(pprog, "aCol");
    gl.enableVertexAttribArray(pPos); gl.vertexAttribPointer(pPos, 2, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(pUV); gl.vertexAttribPointer(pUV, 2, gl.FLOAT, false, 32, 8);
    gl.enableVertexAttribArray(pCol); gl.vertexAttribPointer(pCol, 4, gl.FLOAT, false, 32, 16);
    gl.drawArrays(gl.TRIANGLES, 0, m / 8);
    gl.disableVertexAttribArray(pPos); gl.disableVertexAttribArray(pUV); gl.disableVertexAttribArray(pCol);
  };
  requestAnimationFrame(frame);
  return state;
}
