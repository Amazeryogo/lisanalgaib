/* cbt.html bootstrap: reads the URL, fetches the paper (or draws the random paper), then loads js/engine.js.
   cbt.html?paper=<slug>&time=<min>
   cbt.html?mode=random&exam=jee-main,jee-advanced&others=0&subj=Physics,Chemistry&n=10,10&types=single,multi,numerical,matching&y1=2010&y2=2025&seed=abc&time=60 */
(function () {
  'use strict';
  const params = new URLSearchParams(location.search);
  const getJSON = url => fetch(url, {cache: 'no-cache'}).then(r => { if (!r.ok) throw new Error(url + ': HTTP ' + r.status); return r.json(); });
  function fail(msg) {
    const box = document.getElementById('cbtError');
    document.getElementById('cbtErrorText').textContent = msg;
    box.classList.add('open');
  }
  async function loadPaper(slug) {
    if (!/^[a-z0-9-]+$/.test(slug)) throw new Error('Unknown paper "' + slug + '".');
    const data = await getJSON('data/papers/' + slug + '.json');
    const m = data.meta;
    const time = QB.clampInt(params.get('time'), 1, 600, m.time || QB.defaultTime(m.exam, m.year));
    const calc = params.has('calc') ? params.get('calc') === '1' : m.exam === 'IAT';
    return QB.buildCBT(data.questions, {
      title: m.paper, timeMin: time, calc, storageKey: 'qbcbt_v1_p_' + slug,
      ctx: {paper: m.paper, exam: m.exam, level: m.level},
      meta: {mode: 'paper', slug, exam: m.exam, year: m.year, paper: m.paper, series: m.series, publisher: m.publisher}
    });
  }
  async function loadRandom() {
    const P = QB.parseRandomParams(params);
    if (!P.exams.length) throw new Error('No exam chosen for the random paper.');
    if (!P.subjects.length) throw new Error('No subject chosen for the random paper.');
    if (!P.seed) throw new Error('The random paper link has no seed.');
    const index = await getJSON('data/pool/index.json');
    const sections = QB.selectRandom(index, P);
    const need = new Set();
    sections.forEach(s => s.rows.forEach(r => need.add(r[6])));
    const chunks = {};
    await Promise.all([...need].map(ci => getJSON('data/pool/' + index.chunks[ci] + '.json').then(d => { chunks[ci] = d; })));
    const recs = [];
    sections.forEach(s => s.rows.forEach(r => { const rec = chunks[r[6]][r[0]]; if (rec) recs.push(rec); }));
    if (!recs.length) throw new Error('No questions match these filters. Widen the exams, years or types.');
    const names = P.exams.map(s => QB.examBySlug(s).name);
    const title = 'Random paper · ' + names.join(' + ') + (P.coaching ? ' + others' : '');
    const short = sections.filter(s => s.rows.length < s.want).map(s => s.subject + ': ' + s.rows.length + ' of ' + s.want);
    return QB.buildCBT(recs, {
      order: P.subjects.slice(), title, timeMin: P.time, calc: params.get('calc') === '1',
      storageKey: 'qbcbt_v1_r_' + QB.hash(QB.randomKey(P)).toString(36),
      meta: {mode: 'random', params: P, exams: names, shortfall: short, query: QB.randomQuery(P)}
    });
  }
  (async function () {
    try {
      let cbt;
      if (params.get('paper')) cbt = await loadPaper(params.get('paper'));
      else if (params.get('mode') === 'random') cbt = await loadRandom();
      else throw new Error('No paper was chosen. Open the paper picker and choose one.');
      if (!cbt.Q.length) throw new Error('This paper has no questions.');
      window.CBT = cbt;
      const s = document.createElement('script');
      s.src = 'js/engine.js';
      s.onerror = () => fail('The exam engine (js/engine.js) could not be loaded.');
      document.body.appendChild(s);
    } catch (e) {
      console.error(e);
      fail(e.message || String(e));
    }
  })();
})();
