(() => {
  /* ---- Constants a buyer may tune ---- */
  const LOOP_SECONDS = 34;        // one full lap of the band at normal speed (tool: 12 s / speed 0.6)
  const HOVER_SPEED = 0.2;        // band speed while the mouse is over it (× normal)
  const LIFT_SCALE = 1.06;        // the card under the cursor slides forward to this scale
  const SWIPE_MAX_SPEED = 8;      // fastest a fling may spin the band (× normal, either direction)
  const T_STILL = 0;        // band position of the Figma still frame: slot 4 (the jar) centred. Also the start frame.
  // Hovers (mouse only: (hover: hover) and (pointer: fine); focus-visible gets the non-pointer part)
  const ROLL_STAGGER = 20;              // ms between letters in a text roll
  const ROLL_SPRING = [210, 24];        // tension, friction of each letter
  const DISC_SCALE = 1.12, DISC_SPRING = [210, 20];          // link circle grows on hover
  const ARROW_SPRING = [210, 22], ARROW_DELAY = 60;          // arrow swap: the entering arrow starts 60 ms later
  const MAGNET = { pad: 24, strength: 0.25, inner: 0.10, max: 12, track: [170, 26], release: [180, 12] };
  const CURSOR_FOLLOW = [170, 26], CURSOR_SCALE = [210, 20];  // reel cursor ("View", over cards only): follow / show-hide springs
  // Band calibration against the Figma frames, per layout range (tool export: cardSize 32, gap 3, curve −85).
  // curveHeight / curveSpread: calibrated — Image Motion exports 0.4 (slice-height growth) and 0.45 (horizontal spread)
  // for the concave curve; the art director allowed tuning the 3D curve after export. They feed CURVE_HEIGHT / CURVE_SPREAD.
  const CALIBRATION = [
    { query: '(min-width: 1440px)', cardSize: 35, gap: 2,   curve: -100, curveHeight: 4,   curveSpread: 0.7  },  // 1440 design and wider
    { query: '(min-width: 1024px)', cardSize: 32, gap: 3,   curve: -100, curveHeight: 5,   curveSpread: 0.95 },  // 1024–1439
    { query: '(min-width: 768px)',  cardSize: 32, gap: 3,   curve: -100, curveHeight: 5,   curveSpread: 0.8  },  // 768–1023
    { query: 'all',                 cardSize: 64, gap: 3,   curve: -90,  curveHeight: 1,   curveSpread: 0.25 },  // ≤767 (390 × 844 design: half the bend, edge ≤ 1.6 × centre)
  ];
  const CARD_MARGIN = 0.02;   // calibrated: no card is ever cut flat — slice half-height ≤ band half-height − 2% of the band height
  let CURVE_HEIGHT = 0.4, CURVE_SPREAD = 0.45;  // the tool's values; replaced from CALIBRATION for the active range

  /* ---- Spring helper: react-spring physics (mass 1, tension / friction) ---- */
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const PRESETS = { default: [170, 26], gentle: [120, 14], wobbly: [180, 12], stiff: [210, 20], slow: [280, 60], molasses: [280, 120] };
  function spring({ from = 0, to = from, preset = 'default', tension, friction, onUpdate, onRest } = {}) {
    const [t0, f0] = PRESETS[preset] || PRESETS.default;
    let k = tension ?? t0, c = friction ?? f0;
    let x = from, v = 0, target = to, raf = 0, last = 0;
    const step = now => {
      const dt = Math.min((now - (last || now)) / 1000 || 1 / 60, 1 / 20); last = now;
      const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
      for (let i = 0; i < n; i++) { v += (-k * (x - target) - c * v) * h; x += v * h; }
      if (Math.abs(v) < 1e-3 && Math.abs(x - target) < 1e-4) { x = target; v = 0; onUpdate?.(x); raf = 0; last = 0; onRest?.(); return; }
      onUpdate?.(x); raf = requestAnimationFrame(step);
    };
    const api = {
      to(t) { target = t; if (REDUCED) return api.jump(t); if (!raf) { last = 0; raf = requestAnimationFrame(step); } return api; },
      config(tk, tc) { k = tk; c = tc; return api; },   // added: switch tension / friction mid-flight (magnetic track ↔ release)
      jump(t) { cancelAnimationFrame(raf); raf = 0; x = target = t; v = 0; onUpdate?.(x); return api; },
      get value() { return x; },
    };
    onUpdate?.(x);
    if (to !== from) api.to(to);
    return api;
  }

  /* ======================================================================================================
     GetLayers Image Motion — preset "Film Band" (engine template `film-strip`), exported 2026-10-20.
     Verbatim from the tool, with marked changes: the concave curve's two constants are calibrated
     (CURVE_HEIGHT replaces 0.4, CURVE_SPREAD replaces 0.45 — the art director allowed tuning the 3D curve after export),
     and the host hook `cardScale` in render() (marked HOST HOOK) scales one card about its centre for the hover lift.
     The band is drawn by the WebGL mesh renderer further down, which uses exactly this geometry (z, B, te, pitch, jh,
     three copies, culling). This 2D render() stays as the fallback for browsers without WebGL.
     ====================================================================================================== */
  const PARAMS = {"cornerRadius":3,"padding":6,"shadowEnabled":false,"cardSize":32,"cardAspect":"4:3","gap":3,"curve":-85,"motion":"flow","offsetX":0,"offsetY":0,"backgroundType":"color","background":"rgba(0,0,0,0)"};

  function We(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function xe(t, e, n) { return n <= e ? (t >= n ? 1 : 0) : We((t - e) / (n - e)); }
  function Mt(t, e) { const n = We(t) * e; let a = Math.floor(n); return (a >= e && (a = e - 1), { index: a, local: n - a }); }
  const Va = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2); // easing "smooth" (default)
  function H(t, e, n) { const a = t[e]; return typeof a == "number" ? a : n; }
  function he(t, e, n) { const a = t[e]; return typeof a == "string" ? a : n; }
  function k5(t, e) { return Math.min(t, e) / 100; }                 // u = 1% of min(w, h)
  function G6(t, e, n) { const a = k5(t, e) * n; return { x: a, y: a, w: t - a * 2, h: e - a * 2 }; }
  function Fm(t) { return "videoWidth" in t ? { w: t.videoWidth, h: t.videoHeight } : { w: t.width, h: t.height }; }

  function Xa(t, e, n, a, r, o) {                                    // rounded-rect path
    const c = Math.max(0, Math.min(o, a / 2, r / 2));
    if ((t.beginPath(), typeof t.roundRect == "function")) { t.roundRect(e, n, a, r, c); return; }
    (t.moveTo(e + c, n), t.arcTo(e + a, n, e + a, n + r, c), t.arcTo(e + a, n + r, e, n + r, c), t.arcTo(e, n + r, e, n, c), t.arcTo(e, n, e + a, n, c), t.closePath());
  }

  function Y6(t, e, n, a, r = 1, o = 0, c = 0) {                     // object-fit: cover
    const d = Math.max(n / t, a / e) * Math.max(r, 1e-4), h = n / d, f = a / d, p = (t - h) / 2, m = (e - f) / 2;
    return { sx: p * (1 + Math.max(-1, Math.min(1, o))), sy: m * (1 + Math.max(-1, Math.min(1, c))), sw: h, sh: f };
  }

  const Qx = new Map();
  function as(t, e, n = "card") {                                    // reusable offscreen scratch canvas
    const a = Math.max(2, Math.round(t)), r = Math.max(2, Math.round(e));
    let o = Qx.get(n);
    if (!o) {
      let c;
      if (typeof OffscreenCanvas < "u") c = new OffscreenCanvas(a, r);
      else if (typeof document < "u") c = document.createElement("canvas");
      else return null;
      const d = c.getContext("2d");
      if (!d) return null;
      ((o = { canvas: c, ctx: d }), Qx.set(n, o));
    }
    (o.canvas.width !== a && (o.canvas.width = a), o.canvas.height !== r && (o.canvas.height = r));
    try { ((o.ctx.imageSmoothingEnabled = !0), (o.ctx.imageSmoothingQuality = "high")); } catch {}
    return o;
  }

  function qm(t, e, n, a) {                                          // grey placeholder card
    (t.save(), Xa(t, e.x, e.y, e.w, e.h, n), t.clip());
    const r = 30 + ((a * 11) % 30);
    ((t.fillStyle = `hsl(230, 6%, ${r}%)`), t.fillRect(e.x, e.y, e.w, e.h), t.restore());
  }

  function Ds(t, e, n, a, r = {}) {                                  // media cover-fitted inside a rounded clip
    if (n.w <= 0 || n.h <= 0) return;
    const o = r.alpha ?? 1;
    if (o <= 0) return;
    const c = e ? Fm(e) : null;
    if (!e || !c || c.w <= 0 || c.h <= 0) { (t.save(), (t.globalAlpha *= o), qm(t, n, a, 0), t.restore()); return; }
    const d = Y6(c.w, c.h, n.w, n.h, r.zoom, r.panX, r.panY);
    (t.save(), (t.globalAlpha *= o), Xa(t, n.x, n.y, n.w, n.h, a), t.clip(), t.drawImage(e, d.sx, d.sy, d.sw, d.sh, n.x, n.y, n.w, n.h), t.restore());
  }

  function Re(t, e, n, a, r, o = {}) {                               // one card (no shadow: shadowEnabled false; cardAspect not "auto")
    if (a.w <= 0 || a.h <= 0) return;
    const c = o.alpha ?? 1;
    if (c <= 0) return;
    const d = e ? Fm(e) : null, h = e && d && d.w > 0 && d.h > 0;
    (t.save(), (t.globalAlpha *= c), h ? Ds(t, e, a, r, { zoom: o.zoom, panX: o.panX, panY: o.panY }) : qm(t, a, r, n), t.restore());
  }

  function et(t) {                                                   // aspect string -> number
    switch (t) { case "4:3": return 4 / 3; case "3:4": return 3 / 4; case "16:9": return 16 / 9; case "9:16": return 9 / 16; case "4:5": return 4 / 5; case "5:4": return 5 / 4; default: return 1; }
  }

  function He(t) {                                                   // frame start (background is transparent with our params)
    const { ctx: e, width: n, height: a, params: r } = t;
    try { ((e.imageSmoothingEnabled = !0), (e.imageSmoothingQuality = "high")); } catch {}
    (e.setTransform(1, 0, 0, 1, 0, 0), e.clearRect(0, 0, n, a), (e.fillStyle = he(r, "background", "#101014")), e.fillRect(0, 0, n, a));
    const c = k5(n, a);
    const h = c * H(r, "offsetX", 0), f = c * H(r, "offsetY", 0);
    return ((h || f) && e.translate(h, f), { u: c, content: G6(n, a, H(r, "padding", 6)), radius: c * H(r, "cornerRadius", 3), ease: Va, shadow: 0 });
  }

  function je(t, e) { return t.images[e % t.images.length] ?? null; }

  function jh(t, e, n, a, r) {                                       // scroll offset of the band
    if (a !== "steps") return t * e * n;
    const { index: o, local: c } = Mt(t, e);
    return (o + r(xe(c, 0, 0.55))) * n;
  }

  const TEMPLATE = {
    id: "film-strip",
    name: "Film Band",
    defaultDuration: 12,
    render(t) {
      const { ctx: e, t: n, width: a, height: r, params: o } = t,
        c = He(t),
        d = c.u * H(o, "cardSize", 32),          // card height
        h = et(he(o, "cardAspect", "1:1")),
        f = d * h,                               // card width
        p = c.u * H(o, "gap", 2.5),
        m = H(o, "curve", 70) / 100,
        b = Math.abs(m),
        y = Math.sign(m),
        _ = Math.max(3, t.images.length),
        x = f + p,
        w = _ * x,
        E = jh(n, _, x, he(o, "motion", "flow"), c.ease),
        T = r / 2,
        k = a / 2 + x,
        A = Math.max(0.06, b * (Math.PI / 2.2)),
        C = k / A,
        I = 1 - Math.cos(A),
        z = ($) => {
          if (y > 0) return Math.sin(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, $ / C))) * C;
          if (y < 0) { const L = $ / k; return $ * (1 + CURVE_SPREAD * b * L * L); } // calibrated: tool exports 0.45
          return $;
        },
        B = ($) => { const L = Math.min(Math.abs($) / C, Math.PI / 2); return Math.min(1.5, (1 - Math.cos(L)) / I); },
        O = as(f, d);
      for (let $ = 0; $ < _; $++) {
        const X = ((($ * x - E) % w) + w) % w - w / 2;
        for (let Y = -1; Y <= 1; Y++) {
          const F = X + Y * w;
          if (Math.abs(z(F)) > a / 2 + f * 1.5) continue;
          // HOST HOOK (added, not tool maths): scale this card about its centre for the hover lift.
          const S = t.cardScale ? t.cardScale($, a / 2 + z(F)) : 1, cx = a / 2 + z(F);
          if (S !== 1) (e.save(), e.translate(cx, T), e.scale(S, S), e.translate(-cx, -T));
          const Q = je(t, $), P = B(F), q = y > 0 ? Math.max(0.25, 1 - 0.45 * b * P) : 1;
          if (!O || b < 0.03) {
            const N = a / 2 + z(F);
            Re(e, Q, $, { x: N - f / 2, y: T - d / 2, w: f, h: d }, c.radius, { alpha: q });
            if (S !== 1) e.restore(); // HOST HOOK
            continue;
          }
          const W = O.canvas.width, V = O.canvas.height;
          (O.ctx.clearRect(0, 0, W, V), Re(O.ctx, Q, $, { x: 0, y: 0, w: W, h: V }, c.radius), e.save(), (e.globalAlpha *= q));
          const K = Math.min(72, Math.max(12, Math.round(f / 5))), M = W / K;
          let U = Math.round(a / 2 + z(F - f / 2));
          for (let N = 0; N < K; N++) {
            const j = F - f / 2 + ((N + 1) * f) / K;
            if (y > 0 && Math.abs(j / C) >= Math.PI / 2) break;
            const Z = U, ne = Math.round(a / 2 + z(j));
            if (((U = ne), ne <= Z)) continue;
            const le = B(F - f / 2 + ((N + 0.5) * f) / K),
              te = y > 0 ? 1 - 0.55 * b * le : 1 + CURVE_HEIGHT * b * le,   // concave (y<0): slices grow toward the edges — calibrated: Image Motion exports 0.4; the art director allowed tuning the 3D curve after export
              se = Math.min(d * te, r * (1 - 2 * CARD_MARGIN));   // calibrated: clamp so the card stays inside the band
            e.drawImage(O.canvas, N * M, 0, M, V, Z, T - se / 2, ne - Z, se);
          }
          e.restore();
          if (S !== 1) e.restore(); // HOST HOOK
        }
      }
    },
  };

  /* ======================================================================================================
     Band geometry — the engine's render() maths, computed once per frame into one reused object (no allocations).
     Shared by the WebGL mesh, the hover lift and the hit-test, so all three always agree with each other.
     ====================================================================================================== */
  const MAX_COPIES = 24;                       // 7 slots × 3 copies (Y = −1, 0, 1) is the most the engine can draw
  const G = { hmax: 0, a: 0, r: 0, u: 0, d: 0, f: 0, p: 0, b: 0, y: 0, x: 0, w: 0, E: 0, T: 0, k: 0, A: 0, C: 0, I: 0, radius: 0, n: 0,
    copyI: new Int16Array(MAX_COPIES), copyF: new Float64Array(MAX_COPIES) };
  function gz($) {                             // engine z(): band coordinate → screen offset from the centre
    if (G.y > 0) return Math.sin(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, $ / G.C))) * G.C;
    if (G.y < 0) { const L = $ / G.k; return $ * (1 + CURVE_SPREAD * G.b * L * L); }   // calibrated: tool exports 0.45
    return $;
  }
  function gB($) { const L = Math.min(Math.abs($) / G.C, Math.PI / 2); return Math.min(1.5, (1 - Math.cos(L)) / G.I); }
  function gte($) {                            // engine te: height factor of the band at $
    return G.y > 0 ? 1 - 0.55 * G.b * gB($) : 1 + CURVE_HEIGHT * G.b * gB($);         // calibrated: Image Motion exports 0.4
  }
  function layout(a, r, o, t, count) {         // = the first half of render(): sizes, scroll offset, visible copies
    const u = k5(a, r), m = H(o, "curve", 70) / 100, _ = Math.max(3, count);
    G.a = a; G.r = r; G.u = u;
    G.d = u * H(o, "cardSize", 32); G.f = G.d * et(he(o, "cardAspect", "1:1")); G.p = u * H(o, "gap", 2.5);
    G.b = Math.abs(m); G.y = Math.sign(m); G.x = G.f + G.p; G.w = _ * G.x;
    G.E = jh(t, _, G.x, he(o, "motion", "flow"), Va); G.T = r / 2; G.k = a / 2 + G.x;
    G.A = Math.max(0.06, G.b * (Math.PI / 2.2)); G.C = G.k / G.A; G.I = 1 - Math.cos(G.A);
    G.radius = u * H(o, "cornerRadius", 3);
    G.hmax = r / 2 - CARD_MARGIN * r;                                                  // calibrated: clamp (never cut a card flat)
    let n = 0;
    for (let i = 0; i < _; i++) {
      const X = (((i * G.x - G.E) % G.w) + G.w) % G.w - G.w / 2;
      for (let Y = -1; Y <= 1; Y++) {
        const F = X + Y * G.w;
        if (Math.abs(gz(F)) > a / 2 + G.f * 1.5) continue;                              // engine culling
        if (n < MAX_COPIES) { G.copyI[n] = i; G.copyF[n] = F; n++; }
      }
    }
    G.n = n;
  }
  // Slot under a canvas point, or −1: between the card's edges and within the exact band height at that x
  // (z is monotonic, so the band coordinate under px is found by bisection).
  function hitAt(px, py) {
    for (let c = G.n - 1; c >= 0; c--) {                                                // last drawn is on top
      const F = G.copyF[c], x0 = G.a / 2 + gz(F - G.f / 2), x1 = G.a / 2 + gz(F + G.f / 2);
      if (px < x0 || px > x1) continue;
      let lo = F - G.f / 2, hi = F + G.f / 2;
      for (let s = 0; s < 24; s++) { const mid = (lo + hi) / 2; if (G.a / 2 + gz(mid) < px) lo = mid; else hi = mid; }
      if (Math.abs(py - G.T) <= Math.min(G.d * gte((lo + hi) / 2) / 2, G.hmax)) return G.copyI[c];
    }
    return -1;
  }
  // Which copy of a slot lifts on hover: the one nearest the cursor (a slot can show at both screen edges).
  function liftedCopy(slot, x) {
    let best = -1, dist = Infinity;
    for (let c = 0; c < G.n; c++) if (G.copyI[c] === slot) { const dd = Math.abs(G.a / 2 + gz(G.copyF[c]) - x); if (dd < dist) { dist = dd; best = c; } }
    return best;
  }

  /* ======================================================================================================
     WebGL mesh renderer. Each visible card copy is a strip of COLS columns: at every column edge q (band coordinate)
     x = a/2 + z(q) and the half-height = d · te(q) / 2 around the band centre T; texture u = j / COLS, v = 0…1.
     The rounded corners are an SDF in the undeformed card's space (radius = the engine's corner radius), so they bend
     with the card exactly like the engine's slices. One buffer upload and one draw per image (7 at most) per frame.
     ====================================================================================================== */
  const COLS = 56;                             // columns per card
  const FLOATS = 4;                            // x, y (canvas px), u, v
  const verts = new Float32Array(MAX_COPIES * COLS * 6 * FLOATS);
  const VS = `attribute vec2 aPos; attribute vec2 aUV; uniform vec2 uRes; varying vec2 vUV;
void main() { vUV = aUV; vec2 c = aPos / uRes * 2.0 - 1.0; gl_Position = vec4(c.x, -c.y, 0.0, 1.0); }`;
  const FS = deriv => `${deriv ? '#extension GL_OES_standard_derivatives : enable\n' : ''}precision mediump float;
uniform sampler2D uTex; uniform vec2 uCard; uniform float uRadius; varying vec2 vUV;
void main() {
  vec2 p = (vUV - 0.5) * uCard;                                   // undeformed card px, centred
  vec2 q = abs(p) - (0.5 * uCard - uRadius);
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius; // rounded-rect distance (<0 inside)
  float aa = ${deriv ? 'max(fwidth(sd), 1e-4)' : '1.0'};                // ≈ 1 screen px
  float alpha = clamp(0.5 - sd / aa, 0.0, 1.0);
  gl_FragColor = texture2D(uTex, vUV) * alpha;                    // premultiplied
}`;
  let gl = null, prog = null, vbo = null, loc = null, textures = [], ctx2d = null;
  const slotStart = new Int32Array(8), slotCount = new Int32Array(8);

  function makeShader(type, src) {
    const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }
  // Cover-fit crop (engine's Y6, card aspect) baked into a power-of-two canvas, so the texture can mipmap and
  // stays sharp at DPR 2. Measured with naturalWidth / naturalHeight — never the DOM layout size.
  const TEX_W = 1024, TEX_H = 1024;
  function makeTexture(img) {
    const cv = document.createElement('canvas'); cv.width = TEX_W; cv.height = TEX_H;
    const c = cv.getContext('2d'); c.imageSmoothingQuality = 'high';
    const aspect = et(he(params, "cardAspect", "1:1")), cw = 300 * aspect, ch = 300;   // card proportions
    const s = Y6(img.naturalWidth, img.naturalHeight, cw, ch);
    c.drawImage(img, s.sx, s.sy, s.sw, s.sh, 0, 0, TEX_W, TEX_H);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return tex;
  }
  function initGL() {                          // (re)creates every GPU resource; also used after a lost context
    const deriv = !!gl.getExtension('OES_standard_derivatives');
    prog = gl.createProgram();
    gl.attachShader(prog, makeShader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, makeShader(gl.FRAGMENT_SHADER, FS(deriv)));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    loc = { pos: gl.getAttribLocation(prog, 'aPos'), uv: gl.getAttribLocation(prog, 'aUV'),
      res: gl.getUniformLocation(prog, 'uRes'), card: gl.getUniformLocation(prog, 'uCard'), radius: gl.getUniformLocation(prog, 'uRadius'), tex: gl.getUniformLocation(prog, 'uTex') };
    vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(loc.pos); gl.vertexAttribPointer(loc.pos, 2, gl.FLOAT, false, FLOATS * 4, 0);
    gl.enableVertexAttribArray(loc.uv);  gl.vertexAttribPointer(loc.uv, 2, gl.FLOAT, false, FLOATS * 4, 8);
    gl.uniform1i(loc.tex, 0); gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);                 // transparent: the sage field shows through
    textures = images.map(makeTexture);
  }
  function quad(o, xa, ha, ua, xb, hb, ub) {   // one column = two triangles
    const T = G.T;
    verts[o] = xa; verts[o + 1] = T - ha; verts[o + 2] = ua; verts[o + 3] = 0;
    verts[o + 4] = xb; verts[o + 5] = T - hb; verts[o + 6] = ub; verts[o + 7] = 0;
    verts[o + 8] = xa; verts[o + 9] = T + ha; verts[o + 10] = ua; verts[o + 11] = 1;
    verts[o + 12] = xa; verts[o + 13] = T + ha; verts[o + 14] = ua; verts[o + 15] = 1;
    verts[o + 16] = xb; verts[o + 17] = T - hb; verts[o + 18] = ub; verts[o + 19] = 0;
    verts[o + 20] = xb; verts[o + 21] = T + hb; verts[o + 22] = ub; verts[o + 23] = 1;
    return o + 24;
  }
  function buildMesh(slots) {                  // all copies, grouped by slot (= the engine's draw order)
    let o = 0;
    for (let s = 0; s < slots; s++) {
      slotStart[s] = o / FLOATS;
      const lc = lifts[s] > 1e-3 ? liftedCopy(s, liftX) : -1;
      for (let c = 0; c < G.n; c++) {
        if (G.copyI[c] !== s) continue;
        const F = G.copyF[c], cx = G.a / 2 + gz(F), S = c === lc ? 1 + (LIFT_SCALE - 1) * lifts[s] : 1;   // hover lift about (cx, T)
        let xa = 0, ha = 0, ua = 0;
        for (let j = 0; j <= COLS; j++) {
          const q = F - G.f / 2 + (j * G.f) / COLS;
          const xb = cx + (G.a / 2 + gz(q) - cx) * S, hb = Math.min((G.d * gte(q) / 2) * S, G.hmax), ub = j / COLS;   // clamped inside the band
          if (j > 0) o = quad(o, xa, ha, ua, xb, hb, ub);
          xa = xb; ha = hb; ua = ub;
        }
      }
      slotCount[s] = o / FLOATS - slotStart[s];
    }
  }
  function drawGL() {
    layout(W, Hh, params, t, images.length);
    buildMesh(images.length);
    gl.viewport(0, 0, W, Hh);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(loc.res, W, Hh);
    gl.uniform2f(loc.card, G.f, G.d);
    gl.uniform1f(loc.radius, G.radius);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts);                                        // one upload, reused buffer
    for (let s = 0; s < images.length; s++) {
      if (!slotCount[s]) continue;
      gl.bindTexture(gl.TEXTURE_2D, textures[s]);
      gl.drawArrays(gl.TRIANGLES, slotStart[s], slotCount[s]);
    }
  }

  /* ---- Host ---- */
  const section = document.querySelector('.cr[aria-labelledby="cr-heading"]');
  if (!section) return;
  const band = section.querySelector('.cr__band');      // events and observers live on the band (the canvas fills it)
  let canvas = band.querySelector('canvas');
  const srImgs = [...section.querySelectorAll('.cr__sr img')];   // for assistive tech only — never measured or drawn
  const head = section.querySelector('.cr__head');

  let images = [], W = 0, Hh = 0, ratio = 1, params = PARAMS;
  let t = T_STILL, speed = 1, raf = 0, last = 0, inView = false, ready = false, glLost = false;
  let pointer = null, liftX = 0, hovered = -1, dragging = null;
  const pointerXY = { x: 0, y: 0 };
  let onHoverSlot = () => {};          // set by the reel cursor (mouse only)
  // Read-only QA hook: every drawn card copy with its box in CSS px (band-relative) — lets tests prove no card is cut.
  canvas.crCards = (lift = 1) => { if (!W) return []; layout(W, Hh, params, t, images.length); const out = [];
    for (let c = 0; c < G.n; c++) { const F = G.copyF[c]; let h = 0, cut = false;
      for (let j = 0; j <= COLS; j++) { const q = F - G.f / 2 + (j * G.f) / COLS, x = G.a / 2 + gz(q), hu = G.d * gte(q) / 2;
        if (x >= 0 && x <= G.a && hu * lift > G.hmax + 0.5) cut = true;
        h = Math.max(h, Math.min(hu, G.hmax)); }
      out.push({ slot: G.copyI[c], x0: (G.a / 2 + gz(F - G.f / 2)) / ratio, x1: (G.a / 2 + gz(F + G.f / 2)) / ratio, top: (G.T - h) / ratio, bottom: (G.T + h) / ratio, centreH: G.d * gte(F) / ratio, cut }); }
    return out; };

  canvas.crEnvelope = (x0, x1) => { if (!W) return 0; layout(W, Hh, params, t, images.length);
    const half = x => { const X = Math.abs(x * ratio - G.a / 2); let lo = 0, hi = G.k * 4;
      for (let s = 0; s < 40; s++) { const m = (lo + hi) / 2; if (gz(m) < X) lo = m; else hi = m; }
      return Math.min(G.d * gte(lo) / 2 * LIFT_SCALE, G.hmax) / ratio; };
    return { half: Math.max(half(x0), half(x1)), centre: G.d / 2 / ratio, T: G.T / ratio }; };
  const setParams = () => {
    const { cardSize, gap, curve, curveHeight, curveSpread } = CALIBRATION.find(c => matchMedia(c.query).matches);
    params = { ...PARAMS, cardSize, gap, curve };
    CURVE_HEIGHT = curveHeight; CURVE_SPREAD = curveSpread;
  };
  setParams();
  /* Fit the band to its height: the tallest visible card is the one at the screen edge (cards grow toward the edges). Its
     height × LIFT_SCALE (hover) must stay inside the band, otherwise the clamp would cut it flat. First the edge growth
     (CURVE_HEIGHT) gives way, down to CURVE_FLOOR × the calibrated value; past that all cards shrink instead. */
  const CURVE_FLOOR = 0.4;
  function fitCurve() {
    if (!W || !Hh) return;
    const ch0 = CURVE_HEIGHT;
    for (let pass = 0; pass < 4; pass++) {
      layout(W, Hh, params, 0, srImgs.length);
      if (G.y >= 0) return;
      let lo = 0, hi = G.k * 4;                                          // band coordinate that sits at the screen edge
      for (let s = 0; s < 40; s++) { const m = (lo + hi) / 2; if (gz(m) < G.a / 2) lo = m; else hi = m; }
      const g = G.b * gB(lo);
      const room = (2 * G.hmax) / (LIFT_SCALE * G.d);                   // tallest height factor that still fits
      if (1 + CURVE_HEIGHT * g <= room) return;
      const ch = (room - 1) / g;
      if (ch >= ch0 * CURVE_FLOOR) { CURVE_HEIGHT = ch * 0.995; return; }
      CURVE_HEIGHT = ch0 * CURVE_FLOOR;
      params = { ...params, cardSize: params.cardSize * (room / (1 + CURVE_HEIGHT * g)) * 0.995 };
    }
  }
  const lifts = srImgs.map(() => 0);
  const liftSprings = srImgs.map((_, i) => spring({ from: 0, preset: 'default', onUpdate: v => { lifts[i] = v; } }));

  // 2D fallback (no WebGL): the engine's own render() with the tool's slicing; hover lift through its host hook.
  const cardScale = (i, cx) => {
    const l = lifts[i]; if (l < 1e-3) return 1;
    layout(W, Hh, params, t, images.length);
    const c = liftedCopy(i, liftX);
    return c >= 0 && Math.abs(G.a / 2 + gz(G.copyF[c]) - cx) < 1 ? 1 + (LIFT_SCALE - 1) * l : 1;
  };
  function draw() {
    if (!ready || !W || !Hh || glLost) return;
    if (gl) { drawGL(); return; }
    ctx2d.setTransform(1, 0, 0, 1, 0, 0);
    ctx2d.clearRect(0, 0, W, Hh);
    TEMPLATE.render({ ctx: ctx2d, t, width: W, height: Hh, params, images, background: null, cardScale });
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (!dragging) t = (((t + dt * speed / LOOP_SECONDS) % 1) + 1) % 1;
    let hit = -1;
    if (pointer) { layout(W, Hh, params, t, images.length); hit = hitAt(pointer.x * ratio, pointer.y * ratio); }
    if (hit !== hovered) {
      if (hovered >= 0) liftSprings[hovered].to(0);
      if (hit >= 0) liftSprings[hit].to(1);
      hovered = hit;
      canvas.dataset.hoverSlot = hit;   // slot under the cursor (−1 = none), handy for debugging and tests
      onHoverSlot(hit); band.dispatchEvent(new CustomEvent("reelhover", { detail: hit < 0 ? "" : srImgs[hit].dataset.site }));   // page colour + reel cursor: shown over a card, hidden over the field
    }
    if (hit >= 0) liftX = pointer.x * ratio;
    draw();
    raf = requestAnimationFrame(tick);
  }
  const running = () => ready && inView && !document.hidden && !REDUCED && !glLost;
  const sync = () => {
    if (running() && !raf) { last = 0; raf = requestAnimationFrame(tick); }
    else if (!running() && raf) { cancelAnimationFrame(raf); raf = 0; }
  };

  // speed eases between normal (1), hover (0.2) and fling speeds
  const speedSpring = spring({ from: 1, preset: 'slow', onUpdate: v => { speed = v; } });      // hover: 1 ↔ 0.2
  const flingSpring = spring({ from: 1, preset: 'molasses', onUpdate: v => { speed = v; } });  // touch: fling → back to 1

  function measure() {
    const r = canvas.getBoundingClientRect();
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, Math.round(r.width * ratio)); Hh = Math.max(1, Math.round(r.height * ratio));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== Hh) canvas.height = Hh;
    setParams();
    fitCurve();
    canvas.dataset.fit = CURVE_HEIGHT.toFixed(2) + ' · ' + params.cardSize.toFixed(1);   // QA: fitted edge growth · card size
    draw();
  }

  // Pause when the band is off screen or the tab is hidden
  new IntersectionObserver(([e]) => { inView = e.isIntersecting; sync(); }).observe(band);
  document.addEventListener('visibilitychange', sync);

  // Images: detached Image objects decoded from the same sources (the visually hidden <img>s are 1 × 1 px in layout).
  Promise.all(srImgs.map(el => { const img = new Image(); img.decoding = 'async'; img.src = el.currentSrc || el.src;
    return img.decode().catch(() => new Promise(res => { if (img.complete) res(); else img.onload = img.onerror = res; })).then(() => img); }))
    .then(list => {
      images = list.filter(img => img.naturalWidth > 0);
      if (images.length !== list.length) return;          // an image failed: keep the band empty rather than half-drawn
      try {
        gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, preserveDrawingBuffer: false });
        if (gl) initGL();
      } catch (err) {                                     // shader/texture setup failed: start over on a fresh canvas
        gl = null; const fresh = canvas.cloneNode(); canvas.replaceWith(fresh); canvas = fresh;
      }
      if (!gl) ctx2d = canvas.getContext('2d');           // fallback: the tool's 2D engine
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); glLost = true; sync(); });
      canvas.addEventListener('webglcontextrestored', () => { initGL(); glLost = false; draw(); sync(); });
      ready = true;
      new ResizeObserver(measure).observe(band);
      measure(); sync();
    });

  /* Click or tap a card: open that project's live site (same links as the labels below the reel). A drag never opens one. */
  let moved = 0;
  band.addEventListener('click', e => {
    if (moved > 6 || !W) { moved = 0; return; }
    const r = band.getBoundingClientRect();
    layout(W, Hh, params, t, images.length);
    const hit = hitAt((e.clientX - r.left) * ratio, (e.clientY - r.top) * ratio);
    if (hit >= 0) section.querySelector('.cr__label a[data-site="' + srImgs[hit].dataset.site + '"]').click();
  });

  if (!REDUCED) {
    /* Hover (mouse): band slows to HOVER_SPEED, the card under the cursor slides forward */
    band.addEventListener('pointermove', e => {
      if (e.pointerType === 'mouse') {
        const r = band.getBoundingClientRect();
        pointer = pointerXY; pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top;
        if (!dragging) speedSpring.to(HOVER_SPEED);
      }
    });
    band.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { pointer = null; speedSpring.to(1); } });

    /* Touch: a horizontal swipe drags the band and flings it — either direction — then it eases back to normal */
    band.addEventListener('pointerdown', e => {
      if (e.button) return;
      moved = 0; dragging = { x: e.clientX, time: e.timeStamp, v: 0 };
      flingSpring.jump(0);
    });
    band.addEventListener('pointermove', e => {
      if (!dragging) return;
      moved += Math.abs(e.clientX - dragging.x); if (e.pointerType === 'mouse' && moved > 6 && !band.hasPointerCapture(e.pointerId)) band.setPointerCapture(e.pointerId);
      const dx = e.clientX - dragging.x, dtm = Math.max(1, e.timeStamp - dragging.time);
      layout(W, Hh, params, t, images.length); const step = G.x || 1;                 // card pitch, canvas px
      const dT = -(dx * ratio) / (step * images.length);                               // one lap = 7 card pitches
      t = (((t + dT) % 1) + 1) % 1;
      dragging.v = 0.7 * (dT / (dtm / 1000)) + 0.3 * dragging.v;                       // laps per second, smoothed
      dragging.x = e.clientX; dragging.time = e.timeStamp;
      if (!raf) draw();
    });
    const release = e => {
      if (!dragging) return;
      const fling = Math.max(-SWIPE_MAX_SPEED, Math.min(SWIPE_MAX_SPEED, dragging.v * LOOP_SECONDS)); // × normal speed
      dragging = null;
      flingSpring.jump(fling).to(e.pointerType === 'mouse' && pointer ? HOVER_SPEED : 1);
    };
    band.addEventListener('pointerup', release);
    band.addEventListener('pointercancel', release);

    /* ---- Hovers ---- */
    const FINE = matchMedia('(hover: hover) and (pointer: fine)');
    const css = (el, v) => { el.style.transform = v; };

    // Text roll: two stacked copies of the label in a clipped line box; per letter, copy A slides up and out while
    // copy B slides up into place, staggered. Both copies are aria-hidden — the accessible name comes from aria-label.
    function makeRoll(host, textA, textB) {
      const line = document.createElement('span'); line.className = 'cr__roll'; line.setAttribute('aria-hidden', 'true');
      const copy = (text, cls) => { const c = document.createElement('span'); c.className = cls;
        return [c, [...text].map(ch => { const s = document.createElement('span'); s.className = 'cr__ch'; s.textContent = ch; c.appendChild(s); return s; })]; };
      const [ca, a] = copy(textA, 'cr__roll-a'), [cb, b] = copy(textB, 'cr__roll-b');
      line.append(ca, cb); host.textContent = ''; host.appendChild(line);
      const n = Math.max(a.length, b.length), timers = [];
      const springs = Array.from({ length: n }, (_, i) => spring({ from: 0, tension: ROLL_SPRING[0], friction: ROLL_SPRING[1], onUpdate: p => {
        if (a[i]) css(a[i], `translate3d(0, ${(-100 * p).toFixed(2)}%, 0)`);
        if (b[i]) css(b[i], `translate3d(0, ${(100 - 100 * p).toFixed(2)}%, 0)`);
      } }));
      return { to(target) { timers.forEach(clearTimeout); timers.length = 0;
        springs.forEach((sp, i) => timers.push(setTimeout(() => sp.to(target), i * ROLL_STAGGER))); } };
    }

    /* "See all projects" — text roll + circle 1 → 1.12 + arrow swap (hover and focus-visible) + magnetic pull (mouse) */
    const link = section.querySelector('.cr__link');
    const linkText = link.querySelector('.cr__text'), disc = link.querySelector('.cr__disc');
    const [arrowA, arrowB] = link.querySelectorAll('.cr__arrow');
    arrowB.style.visibility = 'visible';
    link.setAttribute('aria-label', linkText.textContent.trim());
    const roll = makeRoll(linkText, linkText.textContent, linkText.textContent);
    const mag = { x: 0, y: 0, ix: 0, iy: 0, s: 1 };
    const paint = () => { css(link, mag.x || mag.y ? `translate3d(${mag.x.toFixed(2)}px, ${mag.y.toFixed(2)}px, 0)` : '');
      css(disc, `translate3d(${mag.ix.toFixed(2)}px, ${mag.iy.toFixed(2)}px, 0) scale(${mag.s.toFixed(4)})`); };
    const discScale = spring({ from: 1, tension: DISC_SPRING[0], friction: DISC_SPRING[1], onUpdate: v => { mag.s = v; paint(); } });
    const arrA = spring({ from: 0, tension: ARROW_SPRING[0], friction: ARROW_SPRING[1], onUpdate: p => css(arrowA, `translate3d(${(100 * p).toFixed(2)}%, 0, 0)`) });        // leaves to the right
    const arrB = spring({ from: 0, tension: ARROW_SPRING[0], friction: ARROW_SPRING[1], onUpdate: p => css(arrowB, `translate3d(${(-100 + 100 * p).toFixed(2)}%, 0, 0)`) }); // enters from the left
    let arrowTimer = 0, hoverOn = false, focusOn = false, active = false;
    const setActive = () => {
      const on = hoverOn || focusOn; if (on === active) return; active = on;
      roll.to(on ? 1 : 0); discScale.to(on ? DISC_SCALE : 1); clearTimeout(arrowTimer);
      if (on) { arrA.to(1); arrowTimer = setTimeout(() => arrB.to(1), ARROW_DELAY); }
      else { arrB.to(0); arrowTimer = setTimeout(() => arrA.to(0), ARROW_DELAY); }
    };
    link.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && FINE.matches) { hoverOn = true; setActive(); } });
    link.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { hoverOn = false; setActive(); } });
    link.addEventListener('focus', () => { if (link.matches(':focus-visible')) { focusOn = true; setActive(); } });
    link.addEventListener('blur', () => { focusOn = false; setActive(); });

    // Magnetic: within the link box + MAGNET.pad, the link moves 25% of the cursor offset toward it (circle +10%), capped.
    const mx = spring({ from: 0, tension: MAGNET.track[0], friction: MAGNET.track[1], onUpdate: v => { mag.x = v; paint(); } });
    const my = spring({ from: 0, tension: MAGNET.track[0], friction: MAGNET.track[1], onUpdate: v => { mag.y = v; paint(); } });
    const mix = spring({ from: 0, tension: MAGNET.track[0], friction: MAGNET.track[1], onUpdate: v => { mag.ix = v; paint(); } });
    const miy = spring({ from: 0, tension: MAGNET.track[0], friction: MAGNET.track[1], onUpdate: v => { mag.iy = v; paint(); } });
    const magnets = [mx, my, mix, miy];
    let pulling = false;
    const cap = v => Math.max(-MAGNET.max, Math.min(MAGNET.max, v));
    window.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || !FINE.matches) return;
      const r = link.getBoundingClientRect();                                     // remove the current pull to get the resting box
      const cx = r.left - mag.x + r.width / 2, cy = r.top - mag.y + r.height / 2, dx = e.clientX - cx, dy = e.clientY - cy;
      const inside = Math.abs(dx) <= r.width / 2 + MAGNET.pad && Math.abs(dy) <= r.height / 2 + MAGNET.pad;
      if (inside) {
        if (!pulling) { pulling = true; magnets.forEach(m => m.config(MAGNET.track[0], MAGNET.track[1])); }
        mx.to(cap(dx * MAGNET.strength)); my.to(cap(dy * MAGNET.strength));
        mix.to(cap(dx * MAGNET.inner)); miy.to(cap(dy * MAGNET.inner));
      } else if (pulling) {
        pulling = false; magnets.forEach(m => m.config(MAGNET.release[0], MAGNET.release[1]).to(0));
      }
    }, { passive: true });

    /* Reel cursor (mouse only): an 88px ink circle labelled "View" appears only over a card (the band's hit-test),
       follows the pointer, and scales out over the empty field, where the native cursor shows again. */
    const cursor = band.querySelector('.cr__cursor');
    if (FINE.matches) {
      cursor.hidden = false;
      const cur = { x: 0, y: 0, s: 0 }, last = { x: 0, y: 0 };
      const paintCursor = () => css(cursor, `translate3d(${cur.x.toFixed(2)}px, ${cur.y.toFixed(2)}px, 0) scale(${Math.max(0, cur.s).toFixed(4)})`);
      const cx = spring({ from: 0, tension: CURSOR_FOLLOW[0], friction: CURSOR_FOLLOW[1], onUpdate: v => { cur.x = v; paintCursor(); } });
      const cy = spring({ from: 0, tension: CURSOR_FOLLOW[0], friction: CURSOR_FOLLOW[1], onUpdate: v => { cur.y = v; paintCursor(); } });
      const cs = spring({ from: 0, tension: CURSOR_SCALE[0], friction: CURSOR_SCALE[1], onUpdate: v => { cur.s = v; paintCursor(); } });
      let shown = false;
      const show = on => {
        if (on === shown) return; shown = on;
        if (on && cur.s < 0.05) { cx.jump(last.x); cy.jump(last.y); }   // appear under the pointer, not fly in
        cs.to(on ? 1 : 0); band.style.cursor = on ? 'none' : '';        // native cursor hidden only while ours is visible
      };
      band.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return;
        const r = band.getBoundingClientRect(); last.x = e.clientX - r.left; last.y = e.clientY - r.top;
        cx.to(last.x); cy.to(last.y); });
      band.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') show(false); });
      onHoverSlot = hit => show(hit >= 0);                                // over a card → View; field / gaps → hidden
    }

    /* Head reveal: one quiet spring for the whole head block (hidden state is set here, never in CSS) */
    const reveal = spring({ from: 0, preset: 'default', onUpdate: p => {
      head.style.opacity = Math.min(1, p).toFixed(3);
      head.style.transform = p === 1 ? '' : `translate3d(0, ${((1 - p) * 1.5).toFixed(3)}rem, 0)`;
    } });
    let shown = false;
    const show = () => { if (shown) return; shown = true; reveal.to(1); io1.disconnect(); io2.disconnect(); };
    const io1 = new IntersectionObserver(es => es.some(e => e.isIntersecting && e.intersectionRatio >= 0.15) && show(), { threshold: [0.15] });
    const io2 = new IntersectionObserver(es => es.some(e => e.intersectionRatio >= 0.9) && show(), { threshold: [0.9] }); // near the page bottom
    io1.observe(head); io2.observe(head);
  }
})();
