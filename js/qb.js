/* Question-bank CBT: shared, DOM-free logic (paper building, random selection, scoring).
   Used by index.html, cbt.html (browser global QB) and the node tests (require). */
(function (root) {
'use strict';
const QB = {};

QB.EXAMS = [
  {slug: 'jee-main', name: 'JEE Main', level: 'mains', time: 180},
  {slug: 'jee-advanced', name: 'JEE Advanced', level: 'adv', time: 180},
  {slug: 'nest', name: 'NEST', level: 'nest', time: 180},
  {slug: 'kvpy', name: 'KVPY', level: 'kvpy', time: 180},
  {slug: 'iat', name: 'IAT', level: 'iat', time: 180},
  {slug: 'others', name: 'Others', level: null, time: 180}
];
QB.SUBJECTS = ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'General'];
QB.TYPES = ['single', 'multi', 'numerical', 'matching'];
QB.TYPE_NAMES = {single: 'Single correct', multi: 'One or more correct', numerical: 'Numerical answer', matching: 'Matching / matrix'};
QB.examBySlug = s => QB.EXAMS.find(e => e.slug === s);
QB.examByName = n => QB.EXAMS.find(e => e.name === n);

/* NEST ran 210 minutes in 2015 and from 2019 on, 180 before that. Everything else defaults to 180. */
QB.defaultTime = function (exam, year) {
  if (exam === 'NEST') return (year === 2015 || (year && year >= 2019)) ? 210 : 180;
  const e = QB.examByName(exam);
  return e ? e.time : 180;
};

/* ---------- seeded PRNG ---------- */
QB.hash = function (str) { // cyrb53, folded to 32 bits
  let h1 = 0xdeadbeef ^ 0, h2 = 0x41c6ce57 ^ 0;
  str = String(str);
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 & 0x1fffff) * 4294967296 + (h1 >>> 0)) >>> 0;
};
QB.rng = function (seed) { // mulberry32
  let a = QB.hash(seed) >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
QB.shuffle = function (arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
QB.newSeed = function () { return Math.random().toString(36).slice(2, 8); };

/* ---------- answer keys ---------- */
const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?';
const RE_NUM = new RegExp('^' + NUM + '$'), RE_RANGE = new RegExp('^(' + NUM + ')\\s*(?:-|–|to)\\s*(' + NUM + ')$');
/* Numerical key -> list of [lo, hi] (any one matches), or null if the key is not a plain number/range. */
QB.parseNumKey = function (answer) {
  if (!Array.isArray(answer) || !answer.length) return null;
  const out = [];
  for (const raw of answer) {
    const s = String(raw).trim();
    if (RE_NUM.test(s)) { const v = Number(s); out.push([v, v]); continue; }
    const m = s.match(RE_RANGE);
    if (m) { let a = Number(m[1]), b = Number(m[2]); if (a > b) [a, b] = [b, a]; out.push([a, b]); continue; }
    return null;
  }
  return out;
};
QB.parseUserNumber = function (s) {
  s = String(s == null ? '' : s).trim();
  return RE_NUM.test(s) ? Number(s) : null;
};
QB.numMatches = function (ranges, x) {
  if (x === null || !ranges) return false;
  return ranges.some(([lo, hi]) => {
    const tol = 1e-9 * Math.max(1, Math.abs(lo), Math.abs(hi));
    return x >= lo - tol && x <= hi + tol;
  });
};
/* Option-less matrix match: answer like ["A-p,q","B-r"] -> {rows, cols, key:{A:[p,q],...}} */
QB.parseGrid = function (rec) {
  const ans = rec.answer;
  if (!Array.isArray(ans) || !ans.length) return null;
  const key = {};
  for (const a of ans) {
    const m = String(a).trim().match(/^([A-Za-z])\s*[-–:]\s*([A-Za-z](?:\s*,\s*[A-Za-z])*)$/);
    if (!m) return null;
    key[m[1].toUpperCase()] = m[2].split(',').map(x => x.trim()).sort();
  }
  const rows = Object.keys(key).sort();
  const allCols = [].concat(...Object.values(key));
  const upper = allCols.every(c => c === c.toUpperCase());
  const base = upper ? 'P' : 'p';
  let maxCode = Math.max(...allCols.map(c => c.charCodeAt(0)));
  const stem = String(rec.question || '');
  for (let c = base.charCodeAt(0); c < base.charCodeAt(0) + 6; c++) {
    const ch = String.fromCharCode(c);
    if (stem.includes('(' + ch + ')') || stem.includes('(' + ch.toLowerCase() + ')') || stem.includes('(' + ch.toUpperCase() + ')')) maxCode = Math.max(maxCode, c);
  }
  const cols = [];
  for (let c = base.charCodeAt(0); c <= maxCode; c++) cols.push(String.fromCharCode(c));
  if (!allCols.every(c => cols.includes(c))) return null;
  // stem rows beyond the keyed ones (e.g. a (D) row with an empty key) are not added: they could not be scored
  return {rows, cols, key};
};

/* Marks when the record has none, by exam level and type */
QB.fallbackMarks = function (level, type) {
  const T = {
    mains: {single: [4, -1], multi: [4, -1], numerical: [4, 0], matching: [4, -1], grid: [4, 0]},
    adv: {single: [3, -1], multi: [4, -2], numerical: [3, 0], matching: [3, -1], grid: [8, 0]},
    nest: {single: [3, -1], multi: [4, 0], numerical: [3, 0], matching: [3, -1], grid: [4, 0]},
    kvpy: {single: [1, -0.25], multi: [1, 0], numerical: [1, 0], matching: [1, -0.25], grid: [1, 0]},
    iat: {single: [4, -1], multi: [4, -1], numerical: [4, 0], matching: [4, -1], grid: [4, 0]}
  };
  const row = (T[level] || T.mains)[type] || [4, -1];
  return {correct: row[0], wrong: row[1]};
};

const hasPartialFlag = flags => (flags || []).some(f => /partial/i.test(f) && !/no partial/i.test(f));
const rowFlag = flags => (flags || []).find(f => /(each|per)\s+(correctly\s+matched\s+)?row|per column i entry|for each row/i.test(f));

/* Bank record (as stored in data/*.json) -> CBT question object */
QB.toQ = function (rec, n, ctx) {
  ctx = ctx || {};
  const opts = (rec.options || []).map(o => Array.isArray(o) ? [String(o[0]), o[1]] : [String(o.label), o.text]);
  let type = rec.type;
  if (type === 'matching') type = opts.length ? 'matching' : 'grid';
  const behaviour = type === 'matching' ? 'single' : type; // single | multi | numerical | grid
  const level = rec.difficulty || ctx.level || 'mains';
  const m = (rec.marks && typeof rec.marks.correct === 'number') ? rec.marks : QB.fallbackMarks(level, type);
  const q = {
    n, id: rec.id, num: String(rec.qno == null ? n : rec.qno), subj: rec.subject, type, behaviour,
    pos: Number(m.correct) || 0, neg: Math.abs(Number(m.wrong) || 0), marksInferred: !(rec.marks && typeof rec.marks.correct === 'number'),
    opts, key: [], ranges: null, grid: null, partial: false, rowMode: null,
    status: 'live', status_note: rec.status_note || '', keyText: '',
    stem: (rec.passage ? '<div class="figure-panel passage-panel">' + rec.passage + '</div>' : '') + (rec.question || ''),
    passage: !!rec.passage, sol: rec.solution || '', notes: (rec.flags || []).filter(Boolean),
    src: rec.paper || ctx.paper || '', exam: rec.exam || ctx.exam || '', year: rec.year == null ? null : rec.year
  };
  const ans = Array.isArray(rec.answer) ? rec.answer.map(String) : [];
  q.keyText = ans.join(', ');
  if (rec.status === 'dropped' || rec.status === 'held') { q.status = rec.status; return q; }
  if (!ans.length) { q.status = 'nokey'; return q; }
  if (behaviour === 'numerical') {
    q.ranges = QB.parseNumKey(ans);
    if (!q.ranges) q.status = 'textkey';
  } else if (behaviour === 'grid') {
    q.grid = QB.parseGrid(rec);
    if (!q.grid) { q.status = 'textkey'; return q; }
    const rf = rowFlag(rec.flags);
    if (rf) {
      const rows = q.grid.rows.length;
      const neg = (rf.match(/-\s*(\d+(?:\.\d+)?)\s+otherwise/i) || [])[1];
      q.rowMode = {pos: q.pos / rows, neg: neg ? Number(neg) : 0};
    }
  } else {
    const labels = opts.map(o => o[0]);
    if (!opts.length || !ans.every(a => labels.includes(a))) { q.status = 'textkey'; return q; }
    q.key = ans.slice().sort();
    if (behaviour === 'multi') q.partial = hasPartialFlag(rec.flags);
  }
  return q;
};
QB.isScorable = q => q.status === 'live';

/* ---------- responses ---------- */
QB.hasAnswer = function (a) {
  if (a == null) return false;
  if (Array.isArray(a)) return a.length > 0;
  if (typeof a === 'object') return Object.values(a).some(v => Array.isArray(v) && v.length);
  return String(a).trim() !== '';
};
QB.validAnswer = function (q, a) {
  if (!QB.hasAnswer(a)) return false;
  const labels = q.opts.map(o => o[0]);
  if (q.behaviour === 'single') return typeof a === 'string' && labels.includes(a);
  if (q.behaviour === 'multi') return Array.isArray(a) && a.every(x => labels.includes(x)) && new Set(a).size === a.length;
  if (q.behaviour === 'numerical') return typeof a === 'string' && a.length <= 24 && /^[-+0-9.eE]*$/.test(a);
  if (q.behaviour === 'grid') {
    if (!q.grid || typeof a !== 'object' || Array.isArray(a)) return false;
    return Object.entries(a).every(([r, cs]) => q.grid.rows.includes(r) && Array.isArray(cs) && cs.every(c => q.grid.cols.includes(c)));
  }
  return false;
};
const setEq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/* -> {res: correct|partial|incorrect|unanswered|excluded|dropped, marks} */
QB.score = function (q, a) {
  if (q.status === 'dropped') return {res: 'dropped', marks: 0};
  if (q.status !== 'live') return {res: 'excluded', marks: 0};
  if (!QB.hasAnswer(a)) return {res: 'unanswered', marks: 0};
  const wrong = {res: 'incorrect', marks: -q.neg};
  if (q.behaviour === 'single') return q.key.includes(a) ? {res: 'correct', marks: q.pos} : wrong;
  if (q.behaviour === 'multi') {
    const s = Array.from(new Set(a)).sort();
    if (setEq(s, q.key)) return {res: 'correct', marks: q.pos};
    if (q.partial && s.every(x => q.key.includes(x))) return {res: 'partial', marks: s.length};
    return wrong;
  }
  if (q.behaviour === 'numerical') {
    const x = QB.parseUserNumber(a);
    return QB.numMatches(q.ranges, x) ? {res: 'correct', marks: q.pos} : wrong;
  }
  if (q.behaviour === 'grid') {
    const rowOk = r => setEq(((a[r] || []).slice()).sort(), q.grid.key[r]);
    if (q.rowMode) {
      let marks = 0, good = 0;
      for (const r of q.grid.rows) {
        const sel = a[r] || [];
        if (!sel.length) continue;
        if (rowOk(r)) { marks += q.rowMode.pos; good++; } else marks -= q.rowMode.neg;
      }
      const all = q.grid.rows.every(rowOk);
      return {res: all ? 'correct' : (good ? 'partial' : 'incorrect'), marks};
    }
    return q.grid.rows.every(rowOk) && Object.keys(a).every(r => q.grid.rows.includes(r)) ? {res: 'correct', marks: q.pos} : wrong;
  }
  return wrong;
};
QB.fmtNum = x => { const r = Math.round(x * 100) / 100; return String(Object.is(r, -0) ? 0 : r); };
QB.answerLabel = function (q, a) {
  if (!QB.hasAnswer(a)) return '';
  if (Array.isArray(a)) return a.slice().sort().join(', ');
  if (typeof a === 'object') return Object.keys(a).sort().filter(r => a[r] && a[r].length).map(r => r + '→' + a[r].slice().sort().join(',')).join('; ');
  return String(a);
};
QB.keyLabel = function (q) {
  if (q.status === 'dropped') return 'Dropped';
  if (q.status === 'held') return 'Held';
  if (q.status === 'nokey') return 'No key';
  if (q.status === 'textkey') return q.keyText;
  if (q.behaviour === 'numerical') return q.ranges.map(([lo, hi]) => lo === hi ? String(lo) : lo + ' to ' + hi).join(' or ');
  if (q.behaviour === 'grid') return q.grid.rows.map(r => r + '→' + q.grid.key[r].join(',')).join('; ');
  return q.key.join(q.behaviour === 'multi' ? ', ' : ' or ');
};
QB.markingText = function (q) {
  const neg = q.neg ? '−' + QB.fmtNum(q.neg) + ' wrong' : 'no negative marking';
  if (q.behaviour === 'single') return 'single correct · +' + QB.fmtNum(q.pos) + ' correct · ' + neg;
  if (q.behaviour === 'multi') return 'one or more correct · +' + QB.fmtNum(q.pos) + ' if all correct options and no wrong option are chosen · ' +
    (q.partial ? 'partial marks: +1 for each correct option chosen when no wrong option is chosen · ' : 'no partial marks · ') + (q.neg ? '−' + QB.fmtNum(q.neg) + ' otherwise' : '0 otherwise');
  if (q.behaviour === 'numerical') return 'numerical answer · +' + QB.fmtNum(q.pos) + ' correct (a stated range accepts any value inside it) · ' + neg;
  if (q.behaviour === 'grid') return q.rowMode ? 'matrix match · +' + QB.fmtNum(q.rowMode.pos) + ' for each row matched exactly' + (q.rowMode.neg ? ', −' + QB.fmtNum(q.rowMode.neg) + ' for a wrongly filled row' : '') + ' (max +' + QB.fmtNum(q.pos) + ')'
    : 'matrix match · +' + QB.fmtNum(q.pos) + ' only if every row is matched exactly · ' + neg;
  return '';
};
QB.typeShort = q => ({single: 'MCQ', matching: 'MCQ (matching)', multi: 'MSQ', numerical: 'NAT', grid: 'Matrix match'})[q.type] || q.type;

/* ---------- building a paper ---------- */
/* recs: records in paper order; subjects become sections in order of first appearance (or `order`). */
QB.buildCBT = function (recs, opt) {
  opt = opt || {};
  const order = opt.order || [];
  recs.forEach(r => { if (!order.includes(r.subject)) order.push(r.subject); });
  const bySubj = order.map(s => recs.filter(r => r.subject === s)).filter(a => a.length);
  const Q = [], ranges = [], notes = {}, sol = {};
  let n = 0;
  for (const group of bySubj) {
    const a = n + 1;
    for (const r of group) {
      n++;
      const q = QB.toQ(r, n, opt.ctx);
      Q.push(q);
      if (q.notes.length) notes[n] = q.notes.join(' · ');
      if (q.sol) sol[n] = q.sol;
    }
    ranges.push({name: group[0].subject, a, b: n});
  }
  return {Q, ranges, notes, sol, title: opt.title || 'Practice paper', timeMin: opt.timeMin || 180, storageKey: opt.storageKey || 'qbcbt_v1_' + QB.hash(Q.map(q => q.id).join('|')),
    calc: !!opt.calc, meta: opt.meta || {}};
};

/* ---------- random papers ---------- */
QB.clampInt = (v, lo, hi, dflt) => { const x = parseInt(v, 10); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : dflt; };
/* URLSearchParams | plain object -> canonical params */
QB.parseRandomParams = function (p) {
  const get = k => (typeof p.get === 'function' ? p.get(k) : p[k]);
  const list = k => String(get(k) || '').split(',').map(s => s.trim()).filter(Boolean);
  const exams = list('exam').filter(s => QB.examBySlug(s) && s !== 'others');
  const subjects = list('subj').map(s => QB.SUBJECTS.find(x => x.toLowerCase() === s.toLowerCase())).filter(Boolean);
  const nraw = list('n');
  const counts = subjects.map((s, i) => QB.clampInt(nraw[i] != null ? nraw[i] : nraw[0], 1, 300, 10));
  let types = list('types').filter(t => QB.TYPES.includes(t));
  if (!types.length) types = QB.TYPES.slice();
  const y1 = QB.clampInt(get('y1'), 1900, 2100, 1900), y2 = QB.clampInt(get('y2'), 1900, 2100, 2100);
  const seed = String(get('seed') || '').slice(0, 40);
  const coaching = /^(1|true|yes|on)$/i.test(String(get('others') || get('coaching') || ''));
  const time = QB.clampInt(get('time'), 1, 600, 180);
  return {exams, coaching, subjects, counts, types, y1: Math.min(y1, y2), y2: Math.max(y1, y2), seed, time};
};
QB.randomQuery = function (P) {
  const q = ['mode=random', 'exam=' + P.exams.join(','), 'others=' + (P.coaching ? 1 : 0), 'subj=' + P.subjects.join(','), 'n=' + P.counts.join(','),
    'types=' + P.types.join(','), 'y1=' + P.y1, 'y2=' + P.y2, 'seed=' + encodeURIComponent(P.seed), 'time=' + P.time];
  return q.join('&');
};
QB.randomKey = P => [P.exams.join(','), P.coaching ? 1 : 0, P.subjects.join(','), P.counts.join(','), P.types.join(','), P.y1, P.y2, P.seed].join('|');

/* index (data/pool/index.json): {exams, subjects, types, levels, chunks, rows:[[id, exam, subj, type, year, group, chunk, level]]} */
QB.rowFilter = function (index, P) {
  const levels = new Set(P.exams.map(s => QB.examBySlug(s).level));
  const examIdx = new Set(P.exams.map(s => index.exams.indexOf(s)));
  const coachIdx = index.exams.indexOf('others');
  const typeIdx = new Set(P.types.map(t => index.types.indexOf(t)));
  return function (r) {
    const ex = r[1];
    if (ex === coachIdx) { if (!P.coaching || !levels.has(index.levels[r[7]])) return false; }
    else if (!examIdx.has(ex)) return false;
    if (!typeIdx.has(r[3])) return false;
    if (r[4] && (r[4] < P.y1 || r[4] > P.y2)) return false;
    return true;
  };
};
QB.available = function (index, P) {
  const f = QB.rowFilter(index, P), out = {};
  for (const s of QB.SUBJECTS) out[s] = 0;
  for (const r of index.rows) if (f(r)) out[index.subjects[r[2]]]++;
  return out;
};
QB.selectRandom = function (index, P) {
  const f = QB.rowFilter(index, P);
  const sections = [];
  P.subjects.forEach((subj, si) => {
    const sIdx = index.subjects.indexOf(subj);
    const want = P.counts[si];
    const units = [], byGroup = new Map();
    for (const r of index.rows) {
      if (r[2] !== sIdx || !f(r)) continue;
      if (r[5] >= 0) {
        let u = byGroup.get(r[5]);
        if (!u) { u = []; byGroup.set(r[5], u); units.push(u); }
        u.push(r);
      } else units.push([r]);
    }
    const rnd = QB.rng(P.seed + '|' + subj);
    const picked = [];
    let left = want;
    for (const u of QB.shuffle(units, rnd)) {
      if (left <= 0) break;
      if (u.length <= left) { picked.push(...u); left -= u.length; }
    }
    sections.push({subject: subj, want, rows: picked, available: units.reduce((t, u) => t + u.length, 0)});
  });
  return sections;
};

if (typeof module !== 'undefined' && module.exports) module.exports = QB; else root.QB = QB;
})(typeof window !== 'undefined' ? window : this);
