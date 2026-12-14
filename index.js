// Watershed — fold-field terrain drained by flow accumulation.
// Family: palimpsest / core-samples / second-reading / fold.

const CS = 2170;
const PAD = Math.round(CS * 0.04);

// Paper: the square piece stays square and is centred on a sheet with the paper's proportions
// (portrait, same width). 'original' is the old 2170 × 2170 square sheet.
const PAPERS = {
    '11x17':  { label: '11×17"',  ratio: 11 / 17 },
    '12x18':  { label: '12×18"',  ratio: 12 / 18 },
    a3:       { label: 'A3',      ratio: 297 / 420 },
    a4:       { label: 'A4',      ratio: 210 / 297 },
    letter:   { label: 'Letter',  ratio: 8.5 / 11 },
    original: { label: 'original (cropped)', ratio: 1 }
};
const PAPER_KEYS = Object.keys(PAPERS);
const PAPER_KEY = 'watershed-paper';
let SH = CS;      // sheet height
let OY = 0;       // vertical offset of the square piece on the sheet
let lastPaper = null;

// --- title: plotted in a single-line font as its own pass (ported from the redaction plotter) ---
// Its SVG layer is stroked #aaaaaa so the Plot and Serial Plot pop-ups treat it as the title pass;
// on screen it is drawn #222.
const TITLE_FONTS = [
    { id: 'Consolines', label: 'Consolines' },
    { id: 'ReliefSingleLine', label: 'Relief' },
    { id: 'Apple410', label: 'Apple 410' }
];
const TITLE_COLOR = '#aaaaaa', TITLE_SCREEN_COLOR = '#222222';
const title = { show: true, font: TITLE_FONTS[0].id, sizeMm: 2.5, fromBottom: 2 };
const titleFontCache = {};
let titleFont = null;

async function loadTitleFont(name) {
    name = TITLE_FONTS.some(f => f.id === name) ? name : TITLE_FONTS[0].id;
    try {
        if (!titleFontCache[name]) {
            const resp = await fetch('fonts/' + name + '.svg');
            if (!resp.ok) throw new Error('fonts/' + name + '.svg: HTTP ' + resp.status);
            titleFontCache[name] = parseSVGFont(await resp.text());
        }
        titleFont = titleFontCache[name];
        title.font = name;
        syncTitleControls();
        if (state.paths.length) renderAll();
    } catch (e) {
        console.warn('Title font not loaded:', e.message);
    }
}

// Lets the Plot and Serial Plot pop-ups offer the same font choice.
window.PlotTitleFont = {
    fonts: TITLE_FONTS,
    current: () => title.font,
    set: async (name) => { await loadTitleFont(name); return buildSVG(); }
};

function parseSVGFont(svgText) {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const font = { glyphs: {}, defaultAdv: 378 };
    const fontEl = doc.querySelector('font');
    if (fontEl) font.defaultAdv = parseFloat(fontEl.getAttribute('horiz-adv-x') || 378);
    for (const g of doc.querySelectorAll('glyph')) {
        const u = g.getAttribute('unicode');
        if (!u || u.length !== 1) continue;
        const adv = parseFloat(g.getAttribute('horiz-adv-x') || font.defaultAdv);
        font.glyphs[u] = { adv, strokes: parseGlyphStrokes(g.getAttribute('d') || '') };
    }
    const H = font.glyphs['H'];   // cap height, measured from H
    if (H && H.strokes.length) {
        const ys = H.strokes.flatMap(st => st.map(p => p.y));
        font.capH = Math.max(...ys) - Math.min(...ys);
    } else font.capH = 700;
    return font;
}

// Full SVG path syntax (absolute and relative M L H V C S Q T Z), so Relief's relative
// commands and shorthand curves load as well.
function parseGlyphStrokes(d) {
    const STEPS = 8;
    const strokes = [];
    const tokens = d.match(/[MmLlHhVvCcSsQqTtZz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
    let i = 0, cmd = null, x = 0, y = 0, sx = 0, sy = 0, lastCtrl = null, lastCmd = '';
    const num = () => parseFloat(tokens[i++]);
    const isNum = () => i < tokens.length && !/^[a-z]$/i.test(tokens[i]);
    const add = (px, py) => { strokes[strokes.length - 1].push({ x: px, y: py }); };
    const cubic = (x1, y1, x2, y2, x3, y3) => {
        const x0 = x, y0 = y;
        for (let k = 1; k <= STEPS; k++) {
            const t = k / STEPS, a = (1 - t) ** 3, b = 3 * t * (1 - t) ** 2, c = 3 * t * t * (1 - t), e = t ** 3;
            add(a * x0 + b * x1 + c * x2 + e * x3, a * y0 + b * y1 + c * y2 + e * y3);
        }
    };
    while (i < tokens.length) {
        if (/^[a-z]$/i.test(tokens[i])) cmd = tokens[i++];
        else if (cmd === null) { i++; continue; }
        const up = cmd.toUpperCase(), rel = cmd !== up;
        const ox = rel ? x : 0, oy = rel ? y : 0;
        if (up === 'Z') {
            if (strokes.length && strokes[strokes.length - 1].length) add(sx, sy);
            x = sx; y = sy; lastCmd = 'Z'; lastCtrl = null; cmd = null;
            continue;
        }
        if (!isNum()) { cmd = null; continue; }
        if (up === 'M') {
            x = ox + num(); y = oy + num(); sx = x; sy = y;
            strokes.push([{ x, y }]);
            cmd = rel ? 'l' : 'L'; lastCtrl = null; lastCmd = 'M';
            continue;
        }
        if (!strokes.length) strokes.push([{ x, y }]);
        if (up === 'L') { x = ox + num(); y = oy + num(); add(x, y); lastCtrl = null; }
        else if (up === 'H') { x = ox + num(); add(x, y); lastCtrl = null; }
        else if (up === 'V') { y = oy + num(); add(x, y); lastCtrl = null; }
        else if (up === 'C') {
            const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num(), x3 = ox + num(), y3 = oy + num();
            cubic(x1, y1, x2, y2, x3, y3); lastCtrl = [x2, y2]; x = x3; y = y3;
        } else if (up === 'S') {
            const [x1, y1] = lastCtrl && 'CS'.includes(lastCmd) ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]] : [x, y];
            const x2 = ox + num(), y2 = oy + num(), x3 = ox + num(), y3 = oy + num();
            cubic(x1, y1, x2, y2, x3, y3); lastCtrl = [x2, y2]; x = x3; y = y3;
        } else if (up === 'Q' || up === 'T') {
            let qx, qy;
            if (up === 'Q') { qx = ox + num(); qy = oy + num(); }
            else [qx, qy] = lastCtrl && 'QT'.includes(lastCmd) ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]] : [x, y];
            const x3 = ox + num(), y3 = oy + num();
            cubic(x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), x3 + 2 / 3 * (qx - x3), y3 + 2 / 3 * (qy - y3), x3, y3);
            lastCtrl = [qx, qy]; x = x3; y = y3;
        } else { i++; continue; }   // arcs are not used by the bundled fonts
        lastCmd = up;
    }
    return strokes.filter(st => st.length > 1);
}

function titleText() {
    const d = new Date();
    return `Watershed · seed ${state.masterSeed} · ${d.getMonth() + 1}.${d.getDate()}.${String(d.getFullYear()).slice(-2)}`;
}

// Canvas px → mm on paper, as the plot pop-ups fit the sheet: 11×17 with a 15 mm margin,
// whichever way round fits larger (within about 1% of A3).
function titleMmPerPx() {
    const long = 431.8 - 30, short = 279.4 - 30;
    return Math.max(Math.min(long / CS, short / SH), Math.min(short / CS, long / SH));
}

// The title as polylines in sheet coordinates, centred, its baseline fromBottom % up the sheet.
function titleStrokes() {
    if (!title.show || !titleFont) return [];
    const capPx = title.sizeMm / titleMmPerPx();
    const k = capPx / titleFont.capH;
    const baseline = SH * (1 - title.fromBottom / 100);
    const adv = ch => titleFont.glyphs[ch] ? titleFont.glyphs[ch].adv : titleFont.defaultAdv * 0.6;
    const raw = [];
    let penX = 0;
    for (const ch of titleText()) {
        if (ch === '·') {   // middle dot: a small diamond at mid-cap height
            const mid = titleFont.capH / 2, r = titleFont.capH * 0.06, cx = penX + adv(ch) * 0.5;
            raw.push([[cx - r, mid], [cx, mid + r], [cx + r, mid], [cx, mid - r], [cx - r, mid]]
                .map(([px, py]) => ({ x: px * k, y: baseline - py * k })));
            penX += adv(ch);
            continue;
        }
        const g = titleFont.glyphs[ch];
        if (g) for (const st of g.strokes) raw.push(st.map(p => ({ x: (penX + p.x) * k, y: baseline - p.y * k })));
        penX += g ? g.adv : titleFont.defaultAdv;
    }
    const xShift = (CS - penX * k) / 2;
    return raw.map(st => st.map(p => ({ x: p.x + xShift, y: p.y })));
}

function applyPaper() {
    const key = PAPER_KEYS[ui.paper];
    // 'original' is the tight crop: the same PAD margin on all four sides, so there is no room
    // for the title. It turns the title off there, and back to how it was on any other paper.
    if (key !== lastPaper) {
        if (key === 'original') { title.showElsewhere = title.show; title.show = false; }
        else if (lastPaper === 'original') title.show = title.showElsewhere !== undefined ? title.showElsewhere : true;
        lastPaper = key;
        syncTitleControls();
    }
    SH = Math.max(CS, Math.round(CS / PAPERS[key].ratio));
    OY = Math.round((SH - CS) / 2);
    if (typeof width !== 'undefined' && width && height !== SH) resizeCanvas(CS, SH);
    try { localStorage.setItem(PAPER_KEY, PAPER_KEYS[ui.paper]); } catch (e) { /* private mode */ }
}
const PAPER = '#F7E6D4';
const INK = '#1A1613';
const INK_RGB = [26, 22, 19];
const RED = '#A93B2A';
// Density → accumulation threshold (upstream cells) at N=400, scaled by area.
const TBASE = [640, 288, 128, 56]; // Sparse / Medium / Dense / Flood

const CONTROL_DEFS = [
    { key: 'paper',     label: 'Paper',     opts: Object.values(PAPERS).map(p => p.label), def: 0, setting: true },
    { key: 'folds',     label: 'Folds',     opts: ['random', '2', '3', '4'],              def: 0 },
    { key: 'character', label: 'Character', opts: ['Soft', 'Mixed', 'Sharp'],             def: 1 },
    { key: 'rough',     label: 'Roughness', opts: ['Low', 'Med', 'High'],                 def: 1 },
    { key: 'density',   label: 'Density',   opts: ['Sparse', 'Medium', 'Dense', 'Flood'], def: 2 },
    { key: 'detail',    label: 'Detail',    opts: ['320', '400', '480'],                  def: 1 },
    { key: 'contours',  label: 'Contours',  opts: ['Off', 'Whisper', 'Light'],            def: 1 },
    { key: 'basins',    label: 'Basins',    opts: ['Off', 'Major', 'All'],                def: 1 },
    { key: 'wobble',    label: 'Wobble',    opts: ['Off', 'On'],                          def: 0 }
];

const ui = {
    paper: (() => { try { const i = PAPER_KEYS.indexOf(localStorage.getItem(PAPER_KEY)); return i >= 0 ? i : 0; } catch (e) { return 0; } })(),
    folds: 0, character: 1, rough: 1, density: 2, detail: 1, contours: 1, basins: 1, wobble: 0 };

const state = {
    masterSeed: 1,
    folds: [],
    detail: null,
    kBasins: 2,
    keptCount: 0,
    grid: { N: 0, cell: 0 },
    terr: null,
    filled: null,
    dir: null,
    accum: null,
    threshold: 0,
    label: null,
    streams: [],
    divide: [],
    contours: []
};

const ctrlButtons = {};

// --- pipeline hooks (filled in by later tasks) ---

// Fold's fold field, reused as relief (source: fold/index.js, read-only).
function foldZ(folds, x, y) {
    let z = 0;
    for (const f of folds) {
        const t = x * Math.cos(f.theta) + y * Math.sin(f.theta);
        if (f.kind === 'sine') z += f.amp * Math.sin(t * f.freq + f.phase);
        else z += f.amp * Math.max(0, 1 - Math.abs(t - f.c) / f.w);
    }
    return z;
}

// Seeded 3-octave value noise — self-contained so canvas and harness agree exactly.
function makeNoise2D(seed) {
    function hash(ix, iy) {
        let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 974634167)) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }
    const smooth = t => t * t * (3 - 2 * t);
    function vnoise(x, y) {
        const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
        const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
        const u = smooth(fx), v = smooth(fy);
        return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
    }
    return function fbm(x, y) {
        return (vnoise(x, y) + 0.5 * vnoise(x * 2.13 + 31.7, y * 2.13 + 11.3) +
            0.25 * vnoise(x * 4.31 + 7.7, y * 4.31 + 53.1)) / 1.75;
    };
}

function terrainZ(wx, wy) {
    const d = state.detail;
    return foldZ(state.folds, wx, wy) +
        d.amp * ((d.fbm(wx * d.ns + d.ox, wy * d.ns + d.oy) - 0.5) * 2);
}

function rollTerrain() {
    const nOpt = CONTROL_DEFS[0].opts[ui.folds];
    const n = nOpt === 'random' ? Math.floor(random(2, 5)) : parseInt(nOpt, 10);
    state.folds = [];
    for (let i = 0; i < n; i++) {
        const wantSharp = ui.character === 0 ? false
            : ui.character === 2 ? (i === 0 || random() < 0.6)
            : random() < 0.4;
        const theta = random(Math.PI * 2);
        const amp = random(90, 240);
        if (wantSharp) {
            state.folds.push({ kind: 'sharp', theta, amp, c: random(-600, 600), w: random(150, 450) });
        } else {
            state.folds.push({ kind: 'sine', theta, amp, freq: random(0.002, 0.006), phase: random(Math.PI * 2) });
        }
    }
    const maxAmp = Math.max(...state.folds.map(f => f.amp));
    state.detail = {
        amp: [0.10, 0.15, 0.22][ui.rough] * maxAmp,
        ns: random(0.004, 0.008),
        ox: random(1000),
        oy: random(1000),
        fbm: makeNoise2D(state.masterSeed + 7919)
    };
    state.kBasins = Math.floor(random(2, 5));
}

function buildGrid() {
    const N = [320, 400, 480][ui.detail];
    const cell = (CS - 2 * PAD) / N;
    const terr = new Float64Array(N * N);
    for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
            const px = PAD + (x + 0.5) * cell, py = PAD + (y + 0.5) * cell;
            terr[y * N + x] = terrainZ(px - CS / 2, py - CS / 2);
        }
    }
    state.grid = { N, cell };
    state.terr = terr;
}

// --- Hydrology: priority-flood, D8 flow, accumulation ---

const DX = [-1, 0, 1, -1, 1, -1, 0, 1];
const DY = [-1, -1, -1, 0, 0, 1, 1, 1];
const DDIST = [Math.SQRT2, 1, Math.SQRT2, 1, 1, Math.SQRT2, 1, Math.SQRT2];

// Binary min-heap keyed by (height, insertion order) — deterministic pops.
class MinHeap {
    constructor() { this.k = []; this.s = []; this.v = []; this.seq = 0; }
    size() { return this.k.length; }
    push(key, val) {
        this.k.push(key); this.s.push(this.seq++); this.v.push(val);
        let i = this.k.length - 1;
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (this._less(i, p)) { this._swap(i, p); i = p; } else break;
        }
    }
    pop() {
        const top = this.v[0];
        const last = this.k.length - 1;
        this._swap(0, last);
        this.k.pop(); this.s.pop(); this.v.pop();
        let i = 0;
        while (true) {
            const l = 2 * i + 1, r = l + 1;
            let m = i;
            if (l < this.k.length && this._less(l, m)) m = l;
            if (r < this.k.length && this._less(r, m)) m = r;
            if (m === i) break;
            this._swap(i, m); i = m;
        }
        return top;
    }
    _less(a, b) { return this.k[a] < this.k[b] || (this.k[a] === this.k[b] && this.s[a] < this.s[b]); }
    _swap(a, b) {
        [this.k[a], this.k[b]] = [this.k[b], this.k[a]];
        [this.s[a], this.s[b]] = [this.s[b], this.s[a]];
        [this.v[a], this.v[b]] = [this.v[b], this.v[a]];
    }
}

// Barnes 2014 priority-flood: raise pits to spill level + EPS so every cell drains to the border.
function priorityFlood(terr, N) {
    const filled = new Float64Array(terr);
    const visited = new Uint8Array(N * N);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < terr.length; i++) {
        if (terr[i] < lo) lo = terr[i];
        if (terr[i] > hi) hi = terr[i];
    }
    const EPS = Math.max(hi - lo, 1) * 1e-6;
    const heap = new MinHeap();
    const seed = i => { if (!visited[i]) { visited[i] = 1; heap.push(filled[i], i); } };
    for (let x = 0; x < N; x++) { seed(x); seed((N - 1) * N + x); }
    for (let y = 0; y < N; y++) { seed(y * N); seed(y * N + N - 1); }
    while (heap.size()) {
        const i = heap.pop();
        const cx = i % N, cy = (i - cx) / N;
        for (let k = 0; k < 8; k++) {
            const nx = cx + DX[k], ny = cy + DY[k];
            if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
            const n = ny * N + nx;
            if (visited[n]) continue;
            visited[n] = 1;
            filled[n] = Math.max(terr[n], filled[i] + EPS);
            heap.push(filled[n], n);
        }
    }
    return filled;
}

function computeD8(filled, N) {
    const dir = new Int32Array(N * N).fill(-1);
    for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
            const i = y * N + x;
            let best = -1, bestSlope = 0;
            for (let k = 0; k < 8; k++) {
                const nx = x + DX[k], ny = y + DY[k];
                if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
                const n = ny * N + nx;
                const slope = (filled[i] - filled[n]) / DDIST[k];
                if (slope > bestSlope) { bestSlope = slope; best = n; }
            }
            dir[i] = best; // -1 only where no strictly lower neighbor exists (border outlets)
        }
    }
    return dir;
}

function computeAccum(filled, dir, N) {
    const order = Array.from({ length: N * N }, (_, i) => i)
        .sort((a, b) => filled[b] - filled[a] || a - b);
    const accum = new Float64Array(N * N).fill(1);
    for (const i of order) if (dir[i] >= 0) accum[dir[i]] += accum[i];
    return accum;
}

function runHydrology() {
    const { N } = state.grid;
    state.filled = priorityFlood(state.terr, N);
    state.dir = computeD8(state.filled, N);
    state.accum = computeAccum(state.filled, state.dir, N);
    state.threshold = Math.max(8, Math.round(TBASE[ui.density] * (N * N) / 160000));
}

function cellPt(i) {
    const { N, cell } = state.grid;
    const x = i % N, y = (i - x) / N;
    return {
        x: PAD + (x + 0.5) * cell + jitterHash(i, 1) * 0.7 * cell,
        y: PAD + (y + 0.5) * cell + jitterHash(i, 2) * 0.7 * cell
    };
}

function buildStreams() {
    const { N } = state.grid;
    const acc = state.accum, dir = state.dir;
    const T = state.threshold;
    const clsOf = a => a >= 40 * T ? 2 : a >= 8 * T ? 1 : 0;
    const isChan = i => acc[i] >= T;

    // channel heads: channel cells with no upstream channel neighbor
    const heads = [];
    for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
            const i = y * N + x;
            if (!isChan(i)) continue;
            let hasUp = false;
            for (let k = 0; k < 8 && !hasUp; k++) {
                const nx = x + DX[k], ny = y + DY[k];
                if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
                const n = ny * N + nx;
                if (isChan(n) && dir[n] === i) hasUp = true;
            }
            if (!hasUp) heads.push(i);
        }
    }
    heads.sort((a, b) => acc[b] - acc[a] || a - b); // main stems first

    const drawn = new Uint8Array(N * N);
    state.streams = [];
    for (const h of heads) {
        if (drawn[h]) continue;
        const cells = [h];
        let i = h;
        while (dir[i] >= 0) {
            const nx = dir[i];
            cells.push(nx);
            if (drawn[nx]) break; // junction with an already-drawn channel
            i = nx;
        }
        for (const c of cells) drawn[c] = 1;
        if (cells.length < 2) continue;
        // split into constant-class runs; an edge takes its upstream cell's class
        let runCls = clsOf(acc[cells[0]]);
        let run = [cellPt(cells[0])];
        for (let e = 0; e < cells.length - 1; e++) {
            const cls = clsOf(acc[cells[e]]);
            if (cls !== runCls) {
                state.streams.push({ cls: runCls, pts: run });
                run = [run[run.length - 1]];
                runCls = cls;
            }
            run.push(cellPt(cells[e + 1]));
        }
        state.streams.push({ cls: runCls, pts: run });
    }
}

// basin root (outlet cell index) per cell, iterative with memoization
function computeBasinRaw(dir, N) {
    const raw = new Int32Array(N * N).fill(-1);
    for (let i = 0; i < N * N; i++) {
        if (raw[i] >= 0) continue;
        const stack = [];
        let j = i;
        while (raw[j] < 0) {
            stack.push(j);
            if (dir[j] < 0) { raw[j] = j; break; }
            j = dir[j];
        }
        const root = raw[j];
        for (const s of stack) raw[s] = root;
    }
    return raw;
}

// union adjacent border outlets into single basin mouths
function mergeOutlets(dir, N) {
    const parent = new Map();
    const find = i => {
        while (parent.get(i) !== i) {
            parent.set(i, parent.get(parent.get(i)));
            i = parent.get(i);
        }
        return i;
    };
    const union = (a, b) => {
        a = find(a); b = find(b);
        if (a !== b) parent.set(Math.max(a, b), Math.min(a, b));
    };
    for (let i = 0; i < N * N; i++) if (dir[i] < 0) parent.set(i, i);
    for (const i of [...parent.keys()]) {
        const x = i % N, y = (i - x) / N;
        for (let k = 0; k < 8; k++) {
            const nx = x + DX[k], ny = y + DY[k];
            if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
            const n = ny * N + nx;
            if (parent.has(n)) union(i, n);
        }
    }
    return find;
}

function buildBasins() {
    const { N } = state.grid;
    const raw = computeBasinRaw(state.dir, N);
    const find = mergeOutlets(state.dir, N);
    const groupOf = new Int32Array(N * N);
    const count = new Map();
    for (let i = 0; i < N * N; i++) {
        const g = find(raw[i]);
        groupOf[i] = g;
        count.set(g, (count.get(g) || 0) + 1);
    }
    const groups = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    state.keptCount = Math.min(state.kBasins, groups.length);
    let keptIds = [];
    if (ui.basins === 1) keptIds = groups.slice(0, state.keptCount).map(g => g[0]);
    else if (ui.basins === 2) keptIds = groups.filter(g => g[1] >= 0.02 * N * N).map(g => g[0]);
    const rank = new Map(keptIds.map((g, r) => [g, r]));
    const label = new Int32Array(N * N).fill(-1);
    for (let i = 0; i < N * N; i++) {
        const r = rank.get(groupOf[i]);
        if (r !== undefined) label[i] = r;
    }
    state.label = label;
}

function cornerPt(gp) {
    const { cell } = state.grid;
    return { x: PAD + gp[0] * cell, y: PAD + gp[1] * cell };
}

// chain undirected segments (integer or float endpoints) into polylines
function chainSegments(segs, keyFn) {
    const key = keyFn || ((x, y) => x + ',' + y);
    const adj = new Map();
    const addAdj = (k, si) => {
        if (!adj.has(k)) adj.set(k, []);
        adj.get(k).push(si);
    };
    segs.forEach((s, si) => {
        addAdj(key(s[0], s[1]), si);
        addAdj(key(s[2], s[3]), si);
    });
    const used = new Uint8Array(segs.length);
    const chains = [];
    for (let si = 0; si < segs.length; si++) {
        if (used[si]) continue;
        used[si] = 1;
        const chain = [[segs[si][0], segs[si][1]], [segs[si][2], segs[si][3]]];
        for (const end of [1, 0]) {
            while (true) {
                const tip = end ? chain[chain.length - 1] : chain[0];
                const cands = (adj.get(key(tip[0], tip[1])) || []).filter(j => !used[j]);
                if (!cands.length) break;
                const j = cands[0];
                used[j] = 1;
                const s = segs[j];
                const other = (Math.abs(s[0] - tip[0]) < 1e-9 && Math.abs(s[1] - tip[1]) < 1e-9)
                    ? [s[2], s[3]] : [s[0], s[1]];
                if (end) chain.push(other); else chain.unshift(other);
            }
        }
        chains.push(chain);
    }
    return chains;
}

// corner-cutting smoothing, endpoints preserved
function chaikin(pts) {
    if (pts.length < 3) return pts;
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
        out.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    out.push(pts[pts.length - 1]);
    return out;
}

function buildDivide() {
    state.divide = [];
    if (ui.basins === 0) return;
    const { N } = state.grid;
    const lab = state.label;
    const segs = [];
    for (let y = 0; y < N; y++) {
        for (let x = 0; x < N - 1; x++) {
            const a = lab[y * N + x], b = lab[y * N + x + 1];
            if (a >= 0 && b >= 0 && a !== b) segs.push([x + 1, y, x + 1, y + 1]);
        }
    }
    for (let y = 0; y < N - 1; y++) {
        for (let x = 0; x < N; x++) {
            const a = lab[y * N + x], b = lab[(y + 1) * N + x];
            if (a >= 0 && b >= 0 && a !== b) segs.push([x, y + 1, x + 1, y + 1]);
        }
    }
    state.divide = chainSegments(segs)
        .map(ch => chaikin(chaikin(ch.map(cornerPt))));
}

function samplePt(gx, gy) {
    const { cell } = state.grid;
    return { x: PAD + (gx + 0.5) * cell, y: PAD + (gy + 0.5) * cell };
}

// standard 16-case marching squares on one 2x2 block; emits [x1,y1,x2,y2] in grid coords
function marchCell(x, y, v00, v10, v01, v11, lv, segs) {
    let c = 0;
    if (v00 >= lv) c |= 1;
    if (v10 >= lv) c |= 2;
    if (v11 >= lv) c |= 4;
    if (v01 >= lv) c |= 8;
    if (c === 0 || c === 15) return;
    const t = (a, b) => (lv - a) / (b - a);
    const top = () => [x + t(v00, v10), y];
    const bottom = () => [x + t(v01, v11), y + 1];
    const left = () => [x, y + t(v00, v01)];
    const right = () => [x + 1, y + t(v10, v11)];
    const add = (p, q) => segs.push([p[0], p[1], q[0], q[1]]);
    switch (c) {
        case 1: case 14: add(left(), top()); break;
        case 2: case 13: add(top(), right()); break;
        case 3: case 12: add(left(), right()); break;
        case 4: case 11: add(right(), bottom()); break;
        case 6: case 9: add(top(), bottom()); break;
        case 7: case 8: add(left(), bottom()); break;
        case 5: {
            const mid = (v00 + v10 + v01 + v11) / 4 >= lv;
            if (mid) { add(left(), top()); add(right(), bottom()); }
            else { add(left(), bottom()); add(top(), right()); }
            break;
        }
        case 10: {
            const mid = (v00 + v10 + v01 + v11) / 4 >= lv;
            if (mid) { add(top(), right()); add(left(), bottom()); }
            else { add(left(), top()); add(right(), bottom()); }
            break;
        }
    }
}

function buildContours() {
    state.contours = [];
    const nLevels = [0, 4, 7][ui.contours];
    if (!nLevels) return;
    const { N } = state.grid;
    const f = state.filled;
    const sorted = Float64Array.from(f).sort();
    const p05 = sorted[Math.floor(0.05 * sorted.length)];
    const p95 = sorted[Math.floor(0.95 * sorted.length)];
    const fkey = (x, y) => x.toFixed(3) + ',' + y.toFixed(3);
    for (let li = 0; li < nLevels; li++) {
        const lv = p05 + ((li + 1) / (nLevels + 1)) * (p95 - p05);
        const segs = [];
        for (let y = 0; y < N - 1; y++) {
            for (let x = 0; x < N - 1; x++) {
                marchCell(x, y,
                    f[y * N + x], f[y * N + x + 1],
                    f[(y + 1) * N + x], f[(y + 1) * N + x + 1], lv, segs);
            }
        }
        for (const ch of chainSegments(segs, fkey)) {
            state.contours.push(ch.map(gp => samplePt(gp[0], gp[1])));
        }
    }
}

function regenerate(newSeed) {
    if (newSeed) state.masterSeed = Math.floor(Math.random() * 1e9);
    applyPaper();
    updateSeedDisplay();
    randomSeed(state.masterSeed);
    rollTerrain();
    buildGrid();
    runHydrology();
    buildStreams();
    buildBasins();
    buildDivide();
    buildContours();
    renderAll();
}

// Deterministic per-cell hash → [-0.5, 0.5)
function jitterHash(idx, salt) {
    let h = (Math.imul(idx, 2654435761) ^ Math.imul(state.masterSeed + salt, 40503)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    return h / 4294967296 - 0.5;
}

function wobblePts(pts) {
    if (!ui.wobble) return pts;
    randomSeed(pts[0].x * 0.01 + 50);
    return pts.map(p => ({ x: p.x + random(-1.2, 1.2), y: p.y + random(-1.2, 1.2) }));
}

function drawPoly(pts) {
    const w = wobblePts(pts);
    beginShape();
    for (const p of w) vertex(p.x, p.y);
    endShape();
}

function signatureText() {
    const d = new Date();
    const p2 = n => String(n).padStart(2, '0');
    return `Watershed · seed ${state.masterSeed} · ${state.keptCount} basins · ${state.folds.length} folds  ` +
        `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

function renderAll() {
    background(PAPER);
    push();
    translate(0, OY);   // the square piece sits centred on the paper-shaped sheet
    noFill();
    // contours (whisper apparatus)
    if (state.contours.length) {
        stroke(INK_RGB[0], INK_RGB[1], INK_RGB[2], ui.contours === 1 ? 60 : 90);
        strokeWeight(0.7);
        for (const pl of state.contours) drawPoly(pl);
    }
    // streams, fine → trunk
    const sw = [1.1, 1.8, 2.6];
    stroke(INK);
    for (let cls = 0; cls <= 2; cls++) {
        strokeWeight(sw[cls]);
        for (const s of state.streams) if (s.cls === cls) drawPoly(s.pts);
    }
    // red divide
    if (state.divide.length) {
        stroke(RED);
        strokeWeight(2.6);
        for (const pl of state.divide) drawPoly(pl);
    }
    // border
    stroke(INK);
    strokeWeight(2.2);
    rect(PAD, PAD, CS - 2 * PAD, CS - 2 * PAD);
    pop();
    // title (sheet coordinates)
    stroke(TITLE_SCREEN_COLOR);
    strokeWeight(1.2);
    noFill();
    for (const st of titleStrokes()) {
        beginShape();
        for (const p of st) vertex(p.x, p.y);
        endShape();
    }
}

function syncControlButtons() {
    for (const def of CONTROL_DEFS) {
        if (ctrlButtons[def.key]) ctrlButtons[def.key].value = String(ui[def.key]);
    }
}

function randomizeAll() {
    for (const def of CONTROL_DEFS) {
        if (def.key === 'detail' || def.key === 'wobble' || def.setting) continue;   // paper is a setting, not part of the piece
        ui[def.key] = Math.floor(Math.random() * def.opts.length);
    }
    syncControlButtons();
    regenerate(true);
}

function setupControls() {
    const panel = document.getElementById('controls');
    for (const def of CONTROL_DEFS) {
        const row = document.createElement('div');
        row.className = 'ctrl';
        const lab = document.createElement('span');
        lab.className = 'ctrl-name';
        lab.textContent = def.label;
        const btn = document.createElement('select');   // a dropdown of the setting's options
        btn.className = 'ctrl-val ctrl-select';
        btn.setAttribute('aria-label', def.label);
        def.opts.forEach((o, i) => btn.add(new Option(o, String(i))));
        btn.value = String(ui[def.key]);
        btn.addEventListener('change', () => {
            ui[def.key] = +btn.value;
            regenerate(false);
        });
        ctrlButtons[def.key] = btn;
        row.appendChild(lab);
        row.appendChild(btn);
        panel.appendChild(row);
    }
    document.getElementById('btn-random').addEventListener('click', randomizeAll);
    document.getElementById('btn-refresh').addEventListener('click', () => regenerate(true));
    document.getElementById('btn-svg').addEventListener('click', () => exportSVG());
    document.getElementById('btn-png').addEventListener('click', () => exportPNG(1));
    document.getElementById('btn-png4').addEventListener('click', () => exportPNG(4));
    setupPresets();
    setupTitleControls();
}

// Title section of the sidebar: show, font, cap height (mm on paper), distance from the bottom.
// These only re-draw; they never re-run the simulation.
const titleCtrl = {};
function setupTitleControls() {
    const panel = document.getElementById('controls');
    const head = document.createElement('div');
    head.className = 'title-head';
    head.textContent = 'Title (second pass)';
    panel.appendChild(head);
    const row = (label, el) => {
        const r = document.createElement('div');
        r.className = 'ctrl';
        const lab = document.createElement('span');
        lab.className = 'ctrl-name';
        lab.textContent = label;
        r.appendChild(lab); r.appendChild(el);
        panel.appendChild(r);
        return r;
    };
    const showBtn = document.createElement('select');
    showBtn.className = 'ctrl-val ctrl-select';
    showBtn.setAttribute('aria-label', 'Show title');
    showBtn.add(new Option('On', 'on')); showBtn.add(new Option('Off', 'off'));
    showBtn.addEventListener('change', () => { title.show = showBtn.value === 'on'; syncTitleControls(); renderAll(); });
    row('Show', showBtn);
    const fontBtn = document.createElement('select');
    fontBtn.className = 'ctrl-val ctrl-select';
    fontBtn.setAttribute('aria-label', 'Title font');
    TITLE_FONTS.forEach(f => fontBtn.add(new Option(f.label, f.id)));
    fontBtn.addEventListener('change', () => loadTitleFont(fontBtn.value));
    row('Font', fontBtn);
    const slider = (label, key, min, max, step, unit) => {
        const wrap = document.createElement('span');
        wrap.className = 'title-range';
        const input = document.createElement('input');
        Object.assign(input, { type: 'range', min, max, step });
        const val = document.createElement('span');
        val.className = 'ctrl-val';
        input.addEventListener('input', () => { title[key] = +input.value; syncTitleControls(); renderAll(); });
        wrap.appendChild(input); wrap.appendChild(val);
        row(label, wrap);
        return { input, val, unit };
    };
    Object.assign(titleCtrl, {
        showBtn, fontBtn,
        size: slider('Cap height', 'sizeMm', 1.5, 6, 0.1, ' mm'),
        bottom: slider('From bottom', 'fromBottom', 0.5, 30, 0.5, '%')
    });
    syncTitleControls();
}

function syncTitleControls() {
    if (!titleCtrl.showBtn) return;
    titleCtrl.showBtn.value = title.show ? 'on' : 'off';
    titleCtrl.fontBtn.value = title.font;
    for (const [c, key] of [[titleCtrl.size, 'sizeMm'], [titleCtrl.bottom, 'fromBottom']]) {
        c.input.value = title[key];
        c.val.textContent = title[key] + c.unit;
    }
}

// --- presets: seed + settings, saved by name (same scheme as Drift, Attrition, Interference, Gather and the redaction plotter) ---
// Stored in localStorage under PRESETS_KEY as { name: preset }. Settings are kept by their option
// labels (e.g. "Broad"), not indexes, so a preset still loads if an option list is reordered.
const PRESETS_KEY = 'watershedPresets';

function readPresets() {
    try { return JSON.parse(localStorage.getItem(PRESETS_KEY) || '{}') || {}; } catch (e) { return {}; }
}
function writePresets(p) {
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(p)); } catch (e) { alert('Could not save presets: ' + e.message); }
}

function getPreset() {
    const settings = {};
    for (const def of CONTROL_DEFS) if (def.key !== 'paper') settings[def.key] = def.opts[ui[def.key]];
    const { showElsewhere, ...t } = title;
    return { seed: state.masterSeed, paper: PAPER_KEYS[ui.paper], settings, title: t };
}

function applyPreset(p) {
    if (!p || typeof p !== 'object') return false;
    if (p.paper && PAPERS[p.paper]) ui.paper = PAPER_KEYS.indexOf(p.paper);
    if (p.title) { lastPaper = PAPER_KEYS[ui.paper]; title.showElsewhere = undefined; }   // the preset's own title settings win
    for (const def of CONTROL_DEFS) {
        const v = p.settings && p.settings[def.key];
        const i = def.opts.indexOf(v);
        if (i >= 0) ui[def.key] = i;
    }
    syncControlButtons();
    if (p.title && typeof p.title === 'object') {
        if (typeof p.title.show === 'boolean') title.show = p.title.show;
        if (Number.isFinite(+p.title.sizeMm)) title.sizeMm = +p.title.sizeMm;
        if (Number.isFinite(+p.title.fromBottom)) title.fromBottom = +p.title.fromBottom;
        if (p.title.font && p.title.font !== title.font) loadTitleFont(p.title.font);
        syncTitleControls();
    }
    if (Number.isFinite(+p.seed)) state.masterSeed = +p.seed;
    regenerate(false);   // keeps the preset's seed
    return true;
}

function updatePresetDropdown(selected) {
    const sel = document.getElementById('savedPresets');
    sel.innerHTML = '<option value="">load preset…</option>';
    for (const name of Object.keys(readPresets())) {
        const o = document.createElement('option');
        o.value = name; o.textContent = name;
        sel.appendChild(o);
    }
    sel.value = selected || '';
}

// Default preset name: the piece's title and seed plus the time saved,
// e.g. "Watershed · seed 535456057 · 2026-12-13 20:26".
function presetName() {
    const d = new Date(), p2 = n => String(n).padStart(2, '0');
    return `Watershed · seed ${state.masterSeed} · ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

function updateSeedDisplay() {
    const el = document.getElementById('seedDisplay');
    if (el) el.textContent = state.masterSeed;
}

function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function setupPresets() {
    const sel = document.getElementById('savedPresets');
    document.getElementById('btn-preset-save').addEventListener('click', () => {
        const name = prompt('Name for this preset:', presetName());
        if (!name) return;
        const all = readPresets();
        if (all[name] && !confirm(`Replace the preset "${name}"?`)) return;
        all[name] = getPreset();
        writePresets(all);
        updatePresetDropdown(name);
    });
    sel.addEventListener('change', () => {
        const p = readPresets()[sel.value];
        if (p) applyPreset(p);
    });
    document.getElementById('btn-preset-delete').addEventListener('click', () => {
        const name = sel.value;
        if (!name) { alert('Select a preset to delete first.'); return; }
        if (!confirm(`Delete the preset "${name}"?`)) return;
        const all = readPresets();
        delete all[name];
        writePresets(all);
        updatePresetDropdown();
    });
    document.getElementById('btn-preset-export').addEventListener('click', () => {
        const all = readPresets();
        if (!Object.keys(all).length) { alert('No presets to export yet. Save one first.'); return; }
        downloadBlob(new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' }), `Watershed_presets_${Date.now()}.json`);
    });
    const file = document.getElementById('presetFile');
    document.getElementById('btn-preset-import').addEventListener('click', () => file.click());
    file.addEventListener('change', (e) => {
        const f = e.target.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const imported = JSON.parse(reader.result);
                if (!imported || typeof imported !== 'object' || Array.isArray(imported)) throw new Error('not a presets file');
                const all = readPresets();
                let count = 0;
                for (const name of Object.keys(imported)) {
                    const p = imported[name];
                    if (!p || typeof p !== 'object' || !('seed' in p)) continue;
                    let finalName = name;
                    while (all[finalName]) finalName += ' (imported)';
                    all[finalName] = p;
                    count++;
                }
                writePresets(all);
                updatePresetDropdown();
                alert(`Imported ${count} preset(s).`);
            } catch (err) {
                alert('Could not import: the file is not a Watershed presets file.');
            }
        };
        reader.readAsText(f);
        e.target.value = '';   // so the same file can be imported again
    });
    updatePresetDropdown();
}


// Task 8: SVG pen passes + PNG export
function polyToPath(pts) {
    const w = wobblePts(pts);
    let d = `M ${w[0].x.toFixed(2)} ${(w[0].y + OY).toFixed(2)}`;
    for (let i = 1; i < w.length; i++) d += ` L ${w[i].x.toFixed(2)} ${(w[i].y + OY).toFixed(2)}`;
    return d;
}

function svgPass(label, color, weight, paths) {
    if (!paths.length) return '';
    let s = `  <g id="${label}" inkscape:groupmode="layer" inkscape:label="${label}" ` +
        `stroke="${color}" stroke-width="${weight}" fill="none" ` +
        `stroke-linecap="round" stroke-linejoin="round">\n`;
    for (const d of paths) s += `    <path d="${d}"/>\n`;
    s += '  </g>\n';
    return s;
}

function buildSVG() {
    const contourPaths = state.contours.map(polyToPath);
    const finePaths = [], midPaths = [], trunkPaths = [];
    for (const s of state.streams) {
        [finePaths, midPaths, trunkPaths][s.cls].push(polyToPath(s.pts));
    }
    const dividePaths = state.divide.map(polyToPath);
    const t = PAD + OY, b = CS - PAD + OY;
    const borderPath = `M ${PAD} ${t} L ${CS - PAD} ${t} L ${CS - PAD} ${b} ` +
        `L ${PAD} ${b} L ${PAD} ${t}`;
    let s = '<?xml version="1.0" encoding="UTF-8"?>\n' +
        `<svg xmlns="http://www.w3.org/2000/svg" ` +
        `xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ` +
        `width="${CS}" height="${SH}" viewBox="0 0 ${CS} ${SH}">\n`;
    s += `  <rect width="${CS}" height="${SH}" fill="${PAPER}"/>\n`;
    s += svgPass('Border', INK, 0.9, [borderPath]);
    s += svgPass('Contours', INK, 0.35, contourPaths);
    s += svgPass('Streams-fine', INK, 0.45, finePaths);
    s += svgPass('Streams-mid', INK, 0.7, midPaths);
    s += svgPass('Streams-trunk', INK, 1.0, trunkPaths);
    s += svgPass('Divide', RED, 1.0, dividePaths);
    const titlePaths = titleStrokes().map(st =>
        'M ' + st.map(p => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' L '));
    s += svgPass('Title', TITLE_COLOR, 0.5, titlePaths);
    s += '</svg>\n';
    return s;
}

function exportSVG() {
    const blob = new Blob([buildSVG()], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `watershed-seed${state.masterSeed}.svg`;
    a.click();
    URL.revokeObjectURL(a.href);
}

function exportPNG(scale) {
    pixelDensity(scale);
    renderAll();
    saveCanvas(`watershed-seed${state.masterSeed}-${scale}x`, 'png');
    pixelDensity(1);
    renderAll();
}

function setup() {
    applyPaper();
    const c = createCanvas(CS, SH);
    c.parent('canvas-container');
    pixelDensity(1);
    noLoop();
    setupControls();
    regenerate(true);
    loadTitleFont(title.font);
}

function draw() {}

function mousePressed() {
    if (mouseX >= 0 && mouseX <= CS && mouseY >= 0 && mouseY <= SH) regenerate(true);
}
