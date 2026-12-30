#!/usr/bin/env python3
"""Regenerate the static practice site (GitHub Pages ready) from the question bank.

Usage (from anywhere):
    python3 -I build/build.py                      # bank = ../all_questions.json, images from ../img
    python3 -I build/build.py --bank PATH --imgroot DIR
    python3 -I build/build.py --template CBT.html  # re-import the TCS iON-style CBT template
    python3 -I build/build.py --no-images          # skip copying figures

Writes, inside the site folder: cbt.html, js/engine.js, data/papers.json, data/papers/<slug>.json,
data/pool/index.json, data/pool/<exam>-<subject>.json, img/... (only referenced figures), .nojekyll.
"""
import argparse, collections, datetime, hashlib, json, os, re, shutil, sys

SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QBDIR = os.path.dirname(SITE)
ap = argparse.ArgumentParser()
ap.add_argument('--bank', default=os.path.join(QBDIR, 'all_questions.json'))
ap.add_argument('--imgroot', default=QBDIR, help='folder that holds img/ (paths in the bank are relative to it)')
ap.add_argument('--template', default=None, help='original CBT HTML; stored (without its question data) as build/template.html')
ap.add_argument('--no-images', action='store_true')
args = ap.parse_args()

TPL_STORE = os.path.join(SITE, 'build', 'template.html')
EXAM_ORDER = ['JEE Main', 'JEE Advanced', 'NEST', 'KVPY', 'IAT', 'Others']
EXAM_SLUG = {'JEE Main': 'jee-main', 'JEE Advanced': 'jee-advanced', 'NEST': 'nest', 'KVPY': 'kvpy', 'IAT': 'iat', 'Others': 'others'}
SUBJECTS = ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'General']
TYPES = ['single', 'multi', 'numerical', 'matching']
LEVELS = ['mains', 'adv', 'nest', 'kvpy', 'iat']


def wjson(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    s = json.dumps(obj, ensure_ascii=False, separators=(',', ':'))
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write(s)
    os.replace(tmp, path)
    return len(s.encode('utf-8'))


def slugify(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def default_time(exam, year):  # mirrors QB.defaultTime in js/qb.js
    if exam == 'NEST':
        return 210 if (year == 2015 or (year and year >= 2019)) else 180
    return 180


# ---------------------------------------------------------------- template -> cbt.html + js/engine.js
def import_template(src):
    t = open(src, encoding='utf-8').read()
    lines = t.split('\n')
    for pre, name in (('const Q=[', 'Q'), ('const KEY_NOTES', 'KEY_NOTES'), ('const SOLUTION_HTML', 'SOLUTION_HTML'),
                      ('const ANSWER_KEY', 'ANSWER_KEY'), ('const ranges=[', 'ranges')):
        idx = [i for i, l in enumerate(lines) if l.startswith(pre)]
        if len(idx) != 1:
            raise SystemExit(f'template: {pre} found {len(idx)} times')
        lines[idx[0]] = f'const {name}=null; /* question data removed: loaded from data/ */'
    os.makedirs(os.path.dirname(TPL_STORE), exist_ok=True)
    open(TPL_STORE, 'w', encoding='utf-8').write('\n'.join(lines))
    print('template stored (question data stripped):', TPL_STORE)


def build_cbt():
    t = open(TPL_STORE, encoding='utf-8').read()

    def rep(old, new, count=1):
        nonlocal t
        n = t.count(old)
        if n < 1 or (count != 'all' and n != count):
            raise SystemExit(f'template anchor found {n}x: {old[:90]!r}')
        t = t.replace(old, new)

    def sub(pattern, repl):
        nonlocal t
        t2, n = re.subn(pattern, lambda m: repl, t, count=1, flags=re.S)
        if n != 1:
            raise SystemExit(f'template pattern not found: {pattern[:90]!r}')
        t = t2

    # split off the main engine script
    m = re.search(r"\n<script>\n\s*(const Q=null;.*?)\n</script>\n<script>window\.addEventListener\('wheel'.*?</script>", t, re.S)
    if not m:
        raise SystemExit('template: main script / wheel blocker not found')
    eng = m.group(1)
    # scroll-friendly: the wheel-blocking listener is dropped; the engine is loaded by js/loader.js
    t = t[:m.start()] + '\n<script src="js/qb.js"></script>\n<script src="js/loader.js"></script>' + t[m.end():]

    def erep(old, new):
        nonlocal eng
        if eng.count(old) != 1:
            raise SystemExit(f'engine anchor found {eng.count(old)}x: {old[:80]!r}')
        eng = eng.replace(old, new)
    erep('const Q=null; /* question data removed: loaded from data/ */', 'const Q=CBT.Q;const QMAP={};Q.forEach(q=>{QMAP[q.n]=q});')
    erep('const ranges=null; /* question data removed: loaded from data/ */', 'const ranges=CBT.ranges;')
    erep('const ANSWER_KEY=null; /* question data removed: loaded from data/ */', 'const ANSWER_KEY={};')
    erep('const KEY_NOTES=null; /* question data removed: loaded from data/ */', 'const KEY_NOTES=CBT.notes;')
    erep('const SOLUTION_HTML=null; /* question data removed: loaded from data/ */', 'const SOLUTION_HTML=CBT.sol;')
    erep('\nshuffleWithinSections();\n', '\n')
    erep('\nshuffleQuestionsWithinSections();\n', '\n')
    erep('seconds=10800', 'seconds=CBT.timeMin*60')
    erep("const IAT2026_SESSION_KEY='solvay_iat_2026_session_v1';", 'const IAT2026_SESSION_KEY=CBT.storageKey;')
    erep("window.addEventListener('beforeunload',saveSession);\nrestoreSavedSession();", "window.addEventListener('beforeunload',saveSession);")
    down = re.search(r"aria-label=\"Scroll down\"><img alt=\"\" src=\"(data:image/png;base64,[A-Za-z0-9+/=]+)\"", eng).group(1)
    ovr = open(os.path.join(SITE, 'build', 'engine-override.js'), encoding='utf-8').read().replace('${DOWN_ICON}', down)
    engine = '/* Generated by build/build.py from the TCS iON-style CBT template + build/engine-override.js. Do not edit. */\n' + eng + '\n' + ovr

    # MathJax 3 from jsdelivr, SVG output (ams + mhchem); typeset the visible question once it is ready
    sub(r'<script>\s*window\.MathJax = \{.*?</script>\s*<script defer src="https://cdn\.jsdelivr\.net/npm/mathjax@3/es5/tex-chtml\.js"></script>',
        "<script>window.MathJax={loader:{load:['[tex]/mhchem']},tex:{inlineMath:[['\\\\(','\\\\)']],displayMath:[['\\\\[','\\\\]']],packages:{'[+]':['ams','mhchem']},processEscapes:true},"
        "options:{skipHtmlTags:['script','noscript','style','textarea','pre','code']},svg:{fontCache:'global'},"
        "startup:{ready(){MathJax.startup.defaultReady();MathJax.startup.promise.then(()=>{if(typeof window.cbtTypesetVisible==='function')window.cbtTypesetVisible();});}}};</script>\n"
        '<script defer src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-svg.js"></script>')
    rep('<title>IAT 2026 | TCS iON-style assessment</title>', '<title>Practice CBT | TCS iON-style assessment</title>')
    rep('<span>IAT 2026</span></div>', '<span class="cbt-title">Loading…</span></div><a class="cbt-back" href="index.html">Change paper</a>')
    rep('<div class="ref-exam-title">IAT 2026</div>', '<div class="ref-exam-title cbt-title">Loading…</div>')
    rep('<div class="ref-paper-label">IAT 2026<span', '<div class="ref-paper-label"><span class="cbt-title">Loading…</span><span')
    rep('<b id="timer">03:00:00</b>', '<b id="timer">--:--:--</b>')
    rep('<div class="preexam-bluebar"></div>', '<div class="preexam-bluebar"><a class="cbt-back" href="index.html">← Choose another paper</a></div>', 'all')

    screen1 = '''<p class="preexam-center-title">Please read the instructions carefully</p>
    <h4 class="preexam-section-title">General Instructions:</h4>
    <ol class="preexam-instruction-list">
     <li>The examination is a computer-based test. Use the section tabs and the question palette to move between questions.</li>
     <li>The marks for the current question are shown above it, and the question type (MCQ, MSQ, NAT or matrix match) beside them.</li>
     <li>The Question Palette on the right side of the screen shows the status of each question using the following symbols:</li>
    <div class="preexam-legend">
     <div class="preexam-legend-row"><span class="preexam-symbol nv">1</span><span>You have not visited the question yet.</span></div>
     <div class="preexam-legend-row"><span class="preexam-symbol na">2</span><span>You have visited but have not answered the question.</span></div>
     <div class="preexam-legend-row"><span class="preexam-symbol ans">3</span><span>You have answered the question.</span></div>
     <div class="preexam-legend-row"><span class="preexam-symbol mark">4</span><span>You have NOT answered the question, but have marked it for review.</span></div>
     <div class="preexam-legend-row"><span class="preexam-symbol markans">5</span><span>You have answered and marked the question for review.</span></div>
    </div>
     <li>You can click on the downward facing arrow to go to the bottom and the upward facing arrow to go to the top of the question area.</li>
     <li><h4>How to navigate:</h4><ol type="a">
      <li><b>Save &amp; Next:</b> saves your response and moves to the next question.</li>
      <li><b>Clear Response:</b> removes the response for the current question.</li>
      <li><b>Mark for Review &amp; Next:</b> marks the current question for review and moves forward. An answered question marked for review is still evaluated.</li></ol></li>
     <li><h4>How to answer:</h4><ol type="a">
      <li><b>MCQ (single correct):</b> click one option. Click it again to clear it; click another option to change it.</li>
      <li><b>MSQ (one or more correct):</b> click every option you choose (check boxes). Click a chosen option again to remove it.</li>
      <li><b>NAT (numerical answer):</b> type the number, or use the on-screen keypad. Where the key is a range, any value inside it is correct.</li>
      <li><b>Matrix match:</b> tick every matching column (p, q, r, …) in each row (A, B, C, …) of the grid.</li>
      <li>Your response is saved as soon as you choose it.</li></ol></li>
     <li>Your attempt is saved on this device until you submit, so a refresh or a closed tab can be resumed. Being away from the exam tab for more than 2 minutes is recorded: the second and third time cost 2 marks each, and the fourth cancels the attempt.</li>
     <li>The test submits automatically when the timer reaches zero.</li>
    </ol>'''
    sub(r'<p class="preexam-center-title">Please read the instructions carefully</p>.*?</ol>\n   </div>\n   <footer class="preexam-footer"><button class="preexam-next" type="button">Next',
        screen1 + '\n   </div>\n   <footer class="preexam-footer"><button class="preexam-next" type="button">Next')
    sub(r'<div class="preexam-info-block">\s*<h3>About the Question Paper:</h3>.*?</marquee>\s*</div>',
        '<div class="preexam-info-block" id="cbtOverview"><p>Loading the paper…</p></div>')
    sub(r'<div class="instructions-modal-content">.*?</div><div class="instructions-modal-footer">',
        '<div class="instructions-modal-content">' + screen1 + '<div id="cbtInstrModal"></div></div><div class="instructions-modal-footer">')
    sub(r'<p class="result-note">The answer key and contributor solution notes.*?</p>',
        '<p class="result-note">The answer key and solutions are revealed after submission. Dropped and held questions, and questions without a usable key, are shown but not scored.</p>')
    # the template's feedback section embeds the IAT 2026 mock's own Google Form: not for this site
    sub(r'<section class="feedback-section">.*?</section>', '')
    css = '''<style id="qb-additions">
.cbt-back{color:#fff;font:13px Arial,sans-serif;text-decoration:none;opacity:.9;margin-left:auto;padding:4px 10px;border:1px solid #ffffff55;border-radius:3px}.cbt-back:hover{opacity:1;background:#ffffff1a}
.preexam-bluebar{display:flex;align-items:center;padding:0 14px}.ref-bluebar{display:flex;align-items:center}
.review-correct-option{border-color:#2f9e5b!important;background:#eef9f1!important}.review-wrong-option{border-color:#d0574b!important;background:#fff1ef!important}
.passage-panel{font-size:16px;line-height:1.6;max-height:none;margin-bottom:12px}.passage-panel p{margin:6px 0}
.stem img,.option-text img,.passage-panel img{max-width:100%;height:auto;object-fit:contain}.option-text img{max-height:320px;display:block;margin:4px 0}
.stem table,.option-text table,.passage-panel table{border-collapse:collapse;margin:8px 0;max-width:100%}
.stem td,.stem th,.option-text td,.option-text th,.passage-panel td,.passage-panel th{border:1px solid #9aa7b7;padding:4px 9px}
.stem{overflow-x:auto}.latex-question mjx-container[jax="SVG"],.option-text mjx-container[jax="SVG"]{max-width:100%;overflow-x:auto;overflow-y:hidden}.option-text mjx-container[jax="SVG"]:not([display]),.latex-question mjx-container[jax="SVG"]:not([display]){display:inline-block;vertical-align:middle}.option-text{min-width:0}
.preexam-table td,.preexam-table th{font-size:14px}
.solution-content table{display:block;overflow-x:auto;max-width:100%;border-collapse:collapse;margin:8px 0}.solution-content td,.solution-content th{border:1px solid #9aa7b7;padding:4px 8px}.solution-content{overflow-x:auto}.solution-content img{max-width:100%;height:auto}
.nat-box{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start;margin:6px 0}.nat-input{font:20px Arial,sans-serif;padding:7px 10px;width:220px;max-width:100%;border:1px solid #8a9bb0;border-radius:3px}
.nat-input:disabled{background:#f2f4f7;color:#222}.nat-pad{display:grid;grid-template-columns:repeat(3,52px);gap:6px}.nat-pad button{height:40px;border:1px solid #b9c3cf;border-radius:3px;background:linear-gradient(#fff,#e9edf2);font:bold 16px Arial,sans-serif;color:#233d5e}
.nat-pad button.wide{grid-column:span 3;font-size:14px}.nat-pad button:active{background:#dbe3ec}
.grid-table{border-collapse:collapse;margin:6px 0 4px}.grid-table th,.grid-table td{border:1px solid #9aa7b7;padding:6px 10px;text-align:center;min-width:44px}.grid-table th{background:#eef3f8;color:#233d5e}
.grid-table td.key{background:#e3f6e9}.grid-table td.wrongsel{background:#fde5e2}.grid-table input{width:18px;height:18px;cursor:pointer}
.qmeta-src{font-size:12px;color:var(--muted)}.unscored-pill{display:inline-block;margin-left:8px;padding:1px 8px;border-radius:10px;background:#fff3cd;color:#7a5a00;font:12px Arial,sans-serif}
#cbtError{position:fixed;inset:0;z-index:100000;background:#f3f5f8;display:none;align-items:center;justify-content:center;font:16px Arial,sans-serif}#cbtError.open{display:flex}#cbtError .box{background:#fff;border:1px solid #cbd4df;border-top:5px solid #233d5e;padding:22px 26px;max-width:560px;border-radius:5px}
body.dark .review-correct-option{background:#1d3a2a!important}body.dark .review-wrong-option{background:#3a2020!important}body.dark .grid-table th{background:#29384b;color:#e2ecf8}body.dark .grid-table td.key{background:#1d3a2a}body.dark .grid-table td.wrongsel{background:#3a2020}
body.dark .stem td,body.dark .stem th{border-color:#506176}body.dark .nat-input:disabled{background:#26384d;color:#e8edf5}
</style>'''
    rep('</head>', css + '</head>')
    rep('</body>', '<div id="cbtError"><div class="box"><h2 style="margin-top:0;color:#233d5e">This paper could not be opened</h2><p id="cbtErrorText"></p><p><a href="index.html">Back to the paper picker</a></p></div></div>\n</body>')
    open(os.path.join(SITE, 'cbt.html'), 'w', encoding='utf-8').write(t)
    open(os.path.join(SITE, 'js', 'engine.js'), 'w', encoding='utf-8').write(engine)
    print(f'cbt.html {len(t)/1e3:.0f} kB, js/engine.js {len(engine)/1e3:.0f} kB')


# ---------------------------------------------------------------- data
def opts_of(r):
    return [[str(o['label']), o['text']] for o in (r.get('options') or [])]


NUM = r'[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?'
RE_NUM = re.compile('^' + NUM + '$')
RE_RANGE = re.compile('^(' + NUM + r')\s*(?:-|–|to)\s*(' + NUM + ')$')
RE_GRID = re.compile(r'^([A-Za-z])\s*[-–:]\s*([A-Za-z](?:\s*,\s*[A-Za-z])*)$')


def scorable(r):
    """Mirror of QB.toQ(...).status === 'live' (checked by tests/run.js)."""
    if r.get('status') in ('dropped', 'held'):
        return False
    ans = [str(a) for a in (r.get('answer') or [])]
    if not ans:
        return False
    opts = opts_of(r)
    if r['type'] == 'numerical':
        return all(RE_NUM.match(a.strip()) or RE_RANGE.match(a.strip()) for a in ans)
    if r['type'] == 'matching' and not opts:
        return all(RE_GRID.match(a.strip()) for a in ans)
    labels = {o[0] for o in opts}
    return bool(opts) and all(a in labels for a in ans)


IMG_MAP, OLD2NEW = {}, {}


def rename_others(bank):
    """Show coaching material as exam "Others", papers numbered "Other Mains N" / "Other Advanced N" (no source names)."""
    groups = collections.OrderedDict()
    for r in bank:
        if r.get('exam') in ('Coaching', 'Others'):
            groups.setdefault(r['paper'], []).append(r)
    brands = {'allen', 'aakash', 'mathongo', 'vmc', 'vidyamandir', 'prayas', 'fiitjee', 'mtg', 'lakshya', 'physics wallah', 'pw ', 'resonance', 'narayana', 'motion', 'skull crusher', 'aits'}
    for rs in groups.values():
        for x in rs:
            for k in ('publisher', 'series'):
                if x.get(k):
                    brands.add(str(x[k]).lower())
    names = {n.lower() for n in groups}
    def keep(f):
        fl = f.lower()
        return not (any(b in fl for b in brands) or 'publisher' in fl or 'series' in fl or 'printed on sheet' in fl
                    or any(n in fl for n in names) or fl.startswith('paper '))
    for rs in groups.values():
        for x in rs:
            if x.get('flags'):
                x['flags'] = [f for f in x['flags'] if keep(f)]
    info = []
    for name, rs in groups.items():
        lvl = collections.Counter(x.get('difficulty') for x in rs).most_common(1)[0][0]
        yrs = [x['year'] for x in rs if x.get('year')]
        yr = collections.Counter(yrs).most_common(1)[0][0] if yrs else 0
        nat = [int(t) if t.isdigit() else t.lower() for t in re.split(r'(\d+)', name)]
        info.append((-yr, 0 if lvl == 'mains' else 1, nat, name, lvl))
    info.sort(key=lambda t: (t[0], t[1], t[2]))
    count = collections.Counter()
    for _, _, _, name, lvl in info:
        word = 'Mains' if lvl == 'mains' else 'Advanced'
        count[word] += 1
        new = f'Other {word} {count[word]}'
        folder = 'img/others/' + slugify(new) + '/'
        def move(path):
            if not path.startswith('img/coaching/'):
                return path
            if path not in OLD2NEW:
                np_ = folder + os.path.basename(path)
                k = 2
                while np_ in IMG_MAP:
                    root, ext = os.path.splitext(os.path.basename(path))
                    np_, k = f'{folder}{root}_{k}{ext}', k + 1
                OLD2NEW[path], IMG_MAP[np_] = np_, path
            return OLD2NEW[path]
        sub = lambda h: re.sub(r'src="(img/coaching/[^"]+)"', lambda m: 'src="' + move(m.group(1)) + '"', h) if h else h
        for i, r in enumerate(groups[name], 1):
            r['images'] = [move(x) for x in (r.get('images') or [])]
            for k in ('question', 'passage', 'solution'):
                r[k] = sub(r.get(k))
            for o in r.get('options') or []:
                if isinstance(o, dict):
                    o['text'] = sub(o.get('text'))
            r['exam'] = 'Others'
            r['paper'] = new
            r['source_type'] = 'other'
            r['id'] = f"OTH-{word[0]}{count[word]}-Q{i}"
            r.pop('series', None)
            r.pop('publisher', None)


def slim(r, with_paper=False):
    o = {'id': r['id'], 'qno': r.get('qno'), 'subject': r['subject'], 'type': r['type'], 'question': r.get('question') or '',
         'passage': r.get('passage'), 'options': opts_of(r), 'answer': r.get('answer') or [], 'status': r.get('status') or 'live',
         'status_note': r.get('status_note'), 'marks': r.get('marks'), 'solution': r.get('solution'), 'flags': r.get('flags') or [],
         'difficulty': r.get('difficulty'), 'year': r.get('year'), 'exam': r['exam']}
    if with_paper:
        o['paper'] = r['paper']
    for k in ('passage', 'status_note', 'solution'):
        if not o[k]:
            del o[k]
    if not o['flags']:
        del o['flags']
    return o


def main():
    if args.template:
        import_template(args.template)
    if not os.path.exists(TPL_STORE):
        raise SystemExit('No template: run once with --template <TCS iON-style CBT html>')
    os.makedirs(os.path.join(SITE, 'js'), exist_ok=True)
    build_cbt()

    bank = json.load(open(args.bank, encoding='utf-8'))
    print('bank:', len(bank), 'records')
    rename_others(bank)
    papers = collections.OrderedDict()
    for r in bank:
        if r.get('exam') not in EXAM_SLUG or r.get('subject') not in SUBJECTS or r.get('type') not in TYPES:
            print('  skipped (unknown exam/subject/type):', r.get('id'))
            continue
        papers.setdefault((r['exam'], r['paper']), []).append(r)

    # papers
    pdir = os.path.join(SITE, 'data', 'papers')
    os.makedirs(pdir, exist_ok=True)
    plist, used, wanted_files, group_of = [], set(), set(), {}
    gid = 0
    for (exam, pname), rs in papers.items():
        base = slugify(pname) or 'paper'
        if exam == 'Others' and not base.startswith('other'):
            base = base
        slug, k = base, 2
        while slug in used:
            slug, k = f'{base}-{k}', k + 1
        used.add(slug)
        years = [x['year'] for x in rs if x.get('year')]
        year = collections.Counter(years).most_common(1)[0][0] if years else None
        subj = collections.OrderedDict()
        for x in rs:
            subj[x['subject']] = subj.get(x['subject'], 0) + 1
        passages = {}
        for x in rs:
            if x.get('passage'):
                if x['passage'] not in passages:
                    passages[x['passage']] = gid
                    gid += 1
                group_of[x['id']] = passages[x['passage']]
        r0 = rs[0]
        meta = {'slug': slug, 'exam': exam, 'year': year, 'session': r0.get('session'), 'paper': pname, 'count': len(rs),
                'keyed': sum(1 for x in rs if scorable(x)), 'subjects': subj,
                'types': dict(collections.Counter(('matching' if x['type'] == 'matching' else x['type']) for x in rs)),
                'time': default_time(exam, year), 'source_type': r0.get('source_type')}
        if exam == 'Others':
            meta['level'] = collections.Counter(x.get('difficulty') for x in rs).most_common(1)[0][0]
        plist.append(meta)
        wjson(os.path.join(pdir, slug + '.json'), {'meta': meta, 'questions': [slim(x) for x in rs]})
        wanted_files.add(slug + '.json')
    for f in os.listdir(pdir):
        if f.endswith('.json') and f not in wanted_files:
            os.remove(os.path.join(pdir, f))
    def pkey(m):
        nat = [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', m['paper'])]
        return (EXAM_ORDER.index(m['exam']), -(m['year'] or 0), nat)
    plist.sort(key=pkey)
    wjson(os.path.join(SITE, 'data', 'papers.json'), {'built': datetime.datetime.now().isoformat(timespec='seconds'), 'papers': plist})

    # random-selection pool: only live questions with a usable key; one chunk per exam (coaching: per level) + subject
    exams_idx = [EXAM_SLUG[e] for e in EXAM_ORDER]
    chunks, chunk_data, rows = [], {}, []
    for (exam, pname), rs in papers.items():
        for r in rs:
            if not scorable(r):
                continue
            ex = EXAM_SLUG[exam]
            cname = (f"others-{r.get('difficulty') or 'mains'}" if exam == 'Others' else ex) + '-' + r['subject'].lower()
            if cname not in chunk_data:
                chunk_data[cname] = {}
                chunks.append(cname)
            chunk_data[cname][r['id']] = slim(r, with_paper=True)
            lvl = r.get('difficulty') if r.get('difficulty') in LEVELS else 'mains'
            rows.append([r['id'], exams_idx.index(ex), SUBJECTS.index(r['subject']), TYPES.index(r['type']), r.get('year') or 0,
                         group_of.get(r['id'], -1), chunks.index(cname), LEVELS.index(lvl)])
    pool = os.path.join(SITE, 'data', 'pool')
    os.makedirs(pool, exist_ok=True)
    sizes = {}
    for c in chunks:
        sizes[c] = wjson(os.path.join(pool, c + '.json'), chunk_data[c])
    for f in os.listdir(pool):
        if f.endswith('.json') and f != 'index.json' and f[:-5] not in chunks:
            os.remove(os.path.join(pool, f))
    isz = wjson(os.path.join(pool, 'index.json'), {'v': 1, 'exams': exams_idx, 'subjects': SUBJECTS, 'types': TYPES, 'levels': LEVELS,
                                                   'chunks': chunks, 'rows': rows})
    big = max(sizes.values()) if sizes else 0
    print(f'papers: {len(plist)}; pool: {len(rows)} questions in {len(chunks)} chunks (largest {big/1e6:.1f} MB), index {isz/1e6:.2f} MB')
    if big > 25e6:
        print('WARNING: a pool chunk is over 25 MB')

    # images
    refs = set()
    for r in bank:
        for p in r.get('images') or []:
            refs.add(p)
        for h in [r.get('question') or '', r.get('passage') or '', r.get('solution') or ''] + [o.get('text') or '' for o in (r.get('options') or [])]:
            refs.update(re.findall(r'src="(img/[^"]+)"', h))
    if not args.no_images:
        copied = missing = 0
        for p in sorted(refs):
            src, dst = os.path.join(args.imgroot, IMG_MAP.get(p, p)), os.path.join(SITE, p)
            if not os.path.exists(src):
                missing += 1
                continue
            if os.path.exists(dst) and os.path.getsize(dst) == os.path.getsize(src):
                continue
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(src, dst)
            copied += 1
        stale = 0
        for dp, dn, fn in os.walk(os.path.join(SITE, 'img')):
            for f in fn:
                rel = os.path.relpath(os.path.join(dp, f), SITE).replace(os.sep, '/')
                if rel not in refs:
                    os.remove(os.path.join(dp, f))
                    stale += 1
        print(f'images: {len(refs)} referenced, {copied} copied, {missing} missing in bank, {stale} stale removed')
    open(os.path.join(SITE, '.nojekyll'), 'w').close()
    print('done')


main()
