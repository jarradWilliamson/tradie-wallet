// Photo tidying: find the card or page, straighten it, even out the light. Works on plain pixel data.
// Nothing is redrawn or invented: every pixel comes from the photo.
const Scan = (() => {
  const med = a => { a.sort((x, y) => x - y); return a[a.length >> 1]; };

  // Finds the four corners of the biggest thing that stands out from the background. Returns null if unsure.
  function detect({ data, width: w, height: h }) {
    const ring = [[], [], []], b = Math.max(3, Math.round(Math.min(w, h) * 0.025));
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (x < b || y < b || x >= w - b || y >= h - b) for (let c = 0; c < 3; c++) ring[c].push(data[(y * w + x) * 4 + c]);
    const bg = ring.map(med), d = new Uint8Array(w * h), hist = new Uint32Array(256);
    for (let i = 0; i < w * h; i++) { const v = Math.max(Math.abs(data[i * 4] - bg[0]), Math.abs(data[i * 4 + 1] - bg[1]), Math.abs(data[i * 4 + 2] - bg[2])); d[i] = v; hist[v]++; }
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let wb = 0, sb = 0, best = 0, th = 0;
    for (let i = 0; i < 256; i++) { wb += hist[i]; if (!wb) continue; const wf = w * h - wb; if (!wf) break; sb += i * hist[i]; const v = wb * wf * (sb / wb - (sum - sb) / wf) ** 2; if (v > best) { best = v; th = i; } }
    th = Math.max(16, Math.min(th * 0.6, 42));
    let m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = d[i] > th ? 1 : 0;
    // drop specks, so loose texture in the background doesn't join up with the card
    const n = new Uint8Array(m.length);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { let s = 0; for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) s += m[(y + j) * w + x + k]; n[y * w + x] = s > 5 ? 1 : 0; }
    m = n;
    const seen = new Uint8Array(m.length), st = new Int32Array(m.length); let top = null;
    for (let s = 0; s < m.length; s++) {
      if (!m[s] || seen[s]) continue; let p = 0, q = 0; st[q++] = s; seen[s] = 1;
      while (p < q) { const i = st[p++], x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < m.length && m[j] && !seen[j]) { seen[j] = 1; st[q++] = j; } }
      if (!top || q > top.length) top = st.slice(0, q);
    }
    if (!top || top.length < w * h * 0.04) return null;
    // corners: start from the extreme points, then fit a line to each edge so rounded corners aren't cut off
    let tl, tr, br, bl, a = 1e9, e = -1e9, f = -1e9, g = 1e9;
    for (const i of top) { const x = i % w, y = i / w | 0; if (x + y < a) { a = x + y; tl = [x, y]; } if (x + y > e) { e = x + y; br = [x, y]; } if (x - y > f) { f = x - y; tr = [x, y]; } if (x - y < g) { g = x - y; bl = [x, y]; } }
    let Q = [tl, tr, br, bl];
    const inQ = new Uint8Array(m.length); for (const i of top) inQ[i] = 1;
    const line = (p, q) => { // walk in from outside at points along the edge, then least squares
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 10) return null; const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L, nx = uy, ny = -ux, pts = [], R = Math.min(w, h) * 0.06;
      for (let t = 0.15; t <= 0.85; t += 0.025) { const cx = p[0] + ux * L * t, cy = p[1] + uy * L * t; for (let r = R; r > -R; r -= 0.5) { const x = Math.round(cx + nx * r), y = Math.round(cy + ny * r); if (x >= 0 && y >= 0 && x < w && y < h && inQ[y * w + x]) { pts.push([t * L, r]); break; } } }
      if (pts.length < 8) return null; const md = med(pts.map(o => o[1])), k = pts.filter(o => Math.abs(o[1] - md) < R * 0.6); let sx = 0, sy = 0, sxx = 0, sxy = 0; for (const [x, y] of k) { sx += x; sy += y; sxx += x * x; sxy += x * y; } const N = k.length, D = N * sxx - sx * sx; if (N < 6 || !D) return null; const sl = (N * sxy - sx * sy) / D, ic = (sy - sl * sx) / N;
      return [[p[0] + nx * ic, p[1] + ny * ic], [p[0] + ux * L + nx * (ic + sl * L), p[1] + uy * L + ny * (ic + sl * L)]];
    };
    const E = Q.map((p, i) => line(p, Q[(i + 1) % 4]));
    if (E.every(Boolean)) {
      const X = (m1, m2) => { const [[x1, y1], [x2, y2]] = m1, [[x3, y3], [x4, y4]] = m2, D = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4); if (Math.abs(D) < 1e-6) return null; const A = x1 * y2 - y1 * x2, B = x3 * y4 - y3 * x4; return [(A * (x3 - x4) - (x1 - x2) * B) / D, (A * (y3 - y4) - (y1 - y2) * B) / D]; };
      const P = [X(E[3], E[0]), X(E[0], E[1]), X(E[1], E[2]), X(E[2], E[3])], lim = Math.min(w, h) * 0.12;
      if (P.every((p, i) => p && Math.hypot(p[0] - Q[i][0], p[1] - Q[i][1]) < lim)) Q = P;
    }
    const area = Math.abs(Q.reduce((s, p, i) => { const q = Q[(i + 1) % 4]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
    const gr = guess(Q).r; if (gr > 2.1) return null;
    if (area < w * h * 0.05 || area > w * h * 0.985 || top.length < area * 0.45) return null;
    return Q.map(p => [Math.max(0, Math.min(w - 1, p[0])), Math.max(0, Math.min(h - 1, p[1]))]);
  }

  const len = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  // card (85.6 x 54 mm) or A4 page, whichever the corners look more like
  function guess(q) { const a = (len(q[0], q[1]) + len(q[3], q[2])) / 2, b = (len(q[1], q[2]) + len(q[0], q[3])) / 2, r = Math.max(a, b) / Math.min(a, b); return { shape: r > 1.5 ? 'card' : 'page', wide: a >= b, r, px: Math.max(a, b) }; }
  function size(shape, wide) { const [l, s] = shape === 'card' ? [1600, 1009] : [2200, 1556]; return wide ? [l, s] : [s, l]; }

  // Straightens the four corners into a flat rectangle
  function warp(src, q, W, H) {
    const { data: S, width: w, height: h } = src, out = new Uint8ClampedArray(W * H * 4), [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
    const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, D = dx1 * dy2 - dx2 * dy1;
    const g = (sx * dy2 - dx2 * sy) / D, k = (dx1 * sy - sx * dy1) / D, a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
    // average several samples when the photo is much bigger than the result, so text stays clean
    const n = Math.max(1, Math.min(3, Math.round(Math.max(len(q[0], q[1]) / W, len(q[1], q[2]) / H))));
    for (let Y = 0, o = 0; Y < H; Y++) for (let Xx = 0; Xx < W; Xx++, o += 4) {
      let r = 0, G = 0, B = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const u = (Xx + (i + 0.5) / n) / W, v = (Y + (j + 0.5) / n) / H, z = g * u + k * v + 1; let X = (a * u + b * v + x0) / z, Z = (d * u + e * v + y0) / z;
        X = X < 0 ? 0 : X > w - 1.001 ? w - 1.001 : X; Z = Z < 0 ? 0 : Z > h - 1.001 ? h - 1.001 : Z;
        const ix = X | 0, iy = Z | 0, fx = X - ix, fy = Z - iy, p = (iy * w + ix) * 4, A = (1 - fx) * (1 - fy), C = fx * (1 - fy), E = (1 - fx) * fy, F = fx * fy, t = p + w * 4;
        r += S[p] * A + S[p + 4] * C + S[t] * E + S[t + 4] * F; G += S[p + 1] * A + S[p + 5] * C + S[t + 1] * E + S[t + 5] * F; B += S[p + 2] * A + S[p + 6] * C + S[t + 2] * E + S[t + 6] * F;
      }
      const N = n * n; out[o] = r / N; out[o + 1] = G / N; out[o + 2] = B / N; out[o + 3] = 255;
    }
    return { data: out, width: W, height: H };
  }

  // mostly a strong colour, like a blue licence: whitening it like paper would wreck the colour
  function tinted({ data: s }) { const v = []; for (let i = 0; i < s.length; i += 4 * 97) { const a = Math.max(s[i], s[i + 1], s[i + 2]); v.push(a < 30 ? 0 : (a - Math.min(s[i], s[i + 1], s[i + 2])) / a); } return med(v) > 0.42; }

  // Paper: divide out shadows so the page goes white. Cards: a gentle overall lift, so colours stay true.
  function clean(im, shape) {
    const { data: s, width: w, height: h } = im, o = new Uint8ClampedArray(s.length);
    if (shape === 'page' && !tinted(im)) {
      const T = 48, gw = Math.ceil(w / T) + 1, gh = Math.ceil(h / T) + 1, L = [0, 1, 2].map(() => new Float32Array(gw * gh));
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) for (let c = 0; c < 3; c++) { const v = []; for (let y = Math.max(0, gy * T - T); y < Math.min(h, gy * T + T); y += 6) for (let x = Math.max(0, gx * T - T); x < Math.min(w, gx * T + T); x += 6) v.push(s[(y * w + x) * 4 + c]); v.sort((a, b) => a - b); L[c][gy * gw + gx] = Math.max(70, v[Math.floor(v.length * 0.85)] || 255); }
      // big dark or coloured blocks (logos, photos) mustn't be treated as shadow, so pull each cell towards the page's own white
      const wh = L.map(l => { const a = [...l].sort((x, y) => x - y); return a[Math.floor(a.length * 0.7)]; });
      for (let c = 0; c < 3; c++) for (let i = 0; i < L[c].length; i++) L[c][i] = Math.max(L[c][i], wh[c] * 0.62);
      for (let y = 0, p = 0; y < h; y++) { const fy = y / T, j = fy | 0, v = fy - j; for (let x = 0; x < w; x++, p += 4) { const fx = x / T, i = fx | 0, u = fx - i, q = j * gw + i; for (let c = 0; c < 3; c++) { const l = L[c], b = (l[q] * (1 - u) + l[q + 1] * u) * (1 - v) + (l[q + gw] * (1 - u) + l[q + gw + 1] * u) * v; let t = s[p + c] / b; t = (t - 0.12) / 0.84; o[p + c] = 255 * (t < 0 ? 0 : t); } o[p + 3] = 255; } }
      return { data: o, width: w, height: h };
    }
    const hi = [], lo = []; for (let c = 0; c < 3; c++) { const v = []; for (let i = c; i < s.length; i += 4 * 97) v.push(s[i]); v.sort((a, b) => a - b); hi.push(v[Math.floor(v.length * 0.985)]); lo.push(v[Math.floor(v.length * 0.01)]); }
    const H = Math.max(...hi), l = Math.min(...lo) * 0.7, grey = Math.min(...hi) > H * 0.86, k = hi.map(v => Math.min(1.9, 248 / (H - l)) * (grey ? H / v : 1));
    for (let i = 0; i < s.length; i += 4) { for (let c = 0; c < 3; c++) o[i + c] = (s[i + c] - l) * k[c]; o[i + 3] = 255; }
    return { data: o, width: w, height: h };
  }

  function turn(im) { const { data: s, width: w, height: h } = im, o = new Uint8ClampedArray(s.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = (y * w + x) * 4, b = (x * h + (h - 1 - y)) * 4; o[b] = s[a]; o[b + 1] = s[a + 1]; o[b + 2] = s[a + 2]; o[b + 3] = 255; } return { data: o, width: h, height: w }; }

  // higher = sharper
  function sharp(im) { const { data: s, width: w, height: h } = im, k = Math.max(1, Math.round(w / 800)); let n = 0, a = 0, b = 0; const Y = (x, y) => { const i = (y * w + x) * 4; return s[i] * 0.3 + s[i + 1] * 0.59 + s[i + 2] * 0.11; }; for (let y = k; y < h - k; y += k) for (let x = k; x < w - k; x += k) { const v = 4 * Y(x, y) - Y(x - k, y) - Y(x + k, y) - Y(x, y - k) - Y(x, y + k); a += v; b += v * v; n++; } return b / n - (a / n) ** 2; }
  return { detect, guess, size, warp, clean, turn, sharp };
})();
if (typeof module !== 'undefined') module.exports = Scan;
