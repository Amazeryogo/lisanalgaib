// ===== Question-bank engine (overrides the IAT 2026 single-key, +4/-1 engine) =====
// Globals from js/loader.js: CBT = {Q, ranges, notes, sol, title, timeMin, storageKey, calc, meta}; QB from js/qb.js.
const DOWN_ICON='${DOWN_ICON}';
function qById(n){return QMAP[n]}
function fmtMarks(x){return QB.fmtNum(x)}
function status(n){const a=QB.hasAnswer(answers[n]);if(marked.has(n))return a?'marked-answered':'marked';if(a)return 'answered';if(visited.has(n))return 'not-answered';return 'not-visited'}
function isAnswerCorrect(n,ans){const q=qById(n);return !!q&&QB.score(q,ans).res==='correct'}
function answerKeyLabel(n){const q=qById(n);return q?QB.keyLabel(q):''}
function setResp(n,v){if(QB.hasAnswer(v))answers[n]=v;else delete answers[n];}
function setAnswer(n,label){
 if(finished)return;const q=qById(n);if(!q)return;
 if(q.behaviour==='multi'){const cur=new Set(answers[n]||[]);cur.has(label)?cur.delete(label):cur.add(label);setResp(n,[...cur].sort());}
 else{if(answers[n]===label)delete answers[n];else answers[n]=label;}
 render();
}
function refreshStatus(){const q=Q[current];$('responseLabel').textContent=statusLabel(q.n);renderPalette();renderCounts();saveSession();}
function natSanitize(v){v=String(v||'').replace(/[−–]/g,'-').replace(/[^0-9.\-+eE]/g,'');return v.slice(0,24);}
function natInput(n,el){if(finished)return;const v=natSanitize(el.value);if(v!==el.value)el.value=v;setResp(n,v);refreshStatus();}
function natKey(n,k){
 if(finished)return;const el=$('natInput');if(!el)return;let v=el.value;
 if(k==='bs')v=v.slice(0,-1);else if(k==='clr')v='';else if(k==='-')v=v.startsWith('-')?v.slice(1):'-'+v;else if(k==='.'){if(!v.includes('.'))v+=(v===''||v==='-')?'0.':'.';}else v+=k;
 el.value=natSanitize(v);setResp(n,el.value);refreshStatus();
}
function gridToggle(n,row,col,el){
 if(finished)return;const q=qById(n);if(!q||!q.grid)return;const cur=Object.assign({},answers[n]||{});const s=new Set(cur[row]||[]);
 el.checked?s.add(col):s.delete(col);if(s.size)cur[row]=[...s].sort();else delete cur[row];setResp(n,cur);refreshStatus();
}
function qTypeLabel(q){return ({single:'MCQ (single correct)',matching:'MCQ (matching, single correct)',multi:'MSQ (one or more correct)',numerical:'NAT (numerical answer)',grid:'Matrix match'})[q.type]||q.type}
function unscoredNote(q){return q.status==='dropped'?'Dropped question':q.status==='held'?'Held question':q.status==='nokey'?'No answer key':q.status==='textkey'?'Key is not machine-checkable':''}
function responseArea(q){
 const ans=answers[q.n];
 if(q.behaviour==='numerical'){
  const v=typeof ans==='string'?ans:'';
  const pad=finished?'':`<div class="nat-pad" aria-label="Numeric keypad">${['7','8','9','4','5','6','1','2','3','0','.','-'].map(k=>`<button type="button" onclick="natKey(${q.n},'${k}')">${k==='-'?'−':k}</button>`).join('')}<button type="button" class="wide" onclick="natKey(${q.n},'bs')">Backspace</button><button type="button" class="wide" onclick="natKey(${q.n},'clr')">Clear All</button></div>`;
  let verdict='';
  if(finished){const r=QB.score(q,ans);verdict=`<p style="margin:6px 0"><b>Your answer:</b> ${esc(v||'—')} · <b>Key:</b> ${esc(QB.keyLabel(q))}${q.status==='live'?` · <b style="color:${r.res==='correct'?'#218a4c':r.res==='unanswered'?'#637286':'#c0392b'}">${r.res==='correct'?'✓ Correct':r.res==='unanswered'?'Not answered':'✗ Incorrect'}</b>`:''}</p>`;}
  return `<div class="choices-title">Enter your answer (a number)</div><div class="nat-box"><input id="natInput" class="nat-input" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="Numerical answer" value="${esc(v)}" ${finished?'disabled':''} oninput="natInput(${q.n},this)">${pad}</div>${verdict}`;
 }
 if(q.behaviour==='grid'){
  if(!q.grid)return `<div class="choices-title">Matrix match</div><p class="tiny">This question's key is not in row-column form, so it is shown for practice only.${finished?' Key: '+esc(q.keyText||'—'):''}</p>`;
  const sel=ans||{};
  const head=`<tr><th></th>${q.grid.cols.map(c=>`<th>${esc(c)}</th>`).join('')}</tr>`;
  const body=q.grid.rows.map(r=>`<tr><th>${esc(r)}</th>${q.grid.cols.map(c=>{const on=(sel[r]||[]).includes(c);const key=finished&&q.grid.key[r].includes(c);const cls=finished?(key?'key':on?'wrongsel':''):'';return `<td class="${cls}"><input type="checkbox" aria-label="Row ${esc(r)}, column ${esc(c)}" ${on?'checked':''} ${finished?'disabled':''} onchange="gridToggle(${q.n},'${esc(r)}','${esc(c)}',this)"></td>`}).join('')}</tr>`).join('');
  return `<div class="choices-title">Tick every match in each row</div><table class="grid-table">${head}${body}</table>${finished?'<p class="tiny">Green cells are the key; red cells are your wrong ticks.</p>':''}`;
 }
 const multi=q.behaviour==='multi';const chosen=multi?(ans||[]):(ans?[ans]:[]);
 const opts=q.opts.map(([label,text])=>{const keyed=finished&&q.status==='live'&&q.key.includes(label),selected=chosen.includes(label);const cls=finished?(keyed?'review-correct-option':selected?'review-wrong-option':''):'';const tag=finished?(keyed?' <span class="review-option-tag" style="color:#218a4c">✓ Correct</span>':selected?' <span class="review-option-tag" style="color:#c0392b">✗ Your answer</span>':''):'';
  return `<label class="choice ${selected?'selected':''} ${cls}"><input type="${multi?'checkbox':'radio'}" name="q${q.n}" value="${esc(label)}" ${selected?'checked':''} ${finished?'disabled':''} onclick="event.preventDefault();setAnswer(${q.n},'${esc(label)}')"><span class="letter">${esc(label)}</span><span class="option-text">${text}${tag}</span></label>`;}).join('');
 return `<div class="choices-title">${multi?'Select one or more responses':'Select one response'}</div><div class="choices">${opts}</div>`;
}
function renderCore(){accrueQuestionTime();clearMathTypeset($('question'));let q=Q[current],sec=section();visited.add(q.n);renderSubjects();
 $('sectionLabel').textContent=sec.name+' · Questions '+sec.a+'–'+sec.b;$('progress').textContent=`Question ${current+1} of ${Q.length}`;$('responseLabel').textContent=statusLabel(q.n);$('prev').disabled=current===0;$('next').textContent=current===Q.length-1?'Save & Submit':'Save & Next';
 const meta=document.querySelector('.ref-question-meta span');if(meta)meta.textContent='Question Type: '+QB.typeShort(q);
 const mk=document.querySelector('.ref-marking');if(mk)mk.innerHTML=q.status==='live'?`Marks for correct answer: <b>${fmtMarks(q.pos)}</b> <i>|</i> Negative Marks: <b>${q.neg?('-'+fmtMarks(q.neg)):'0'}</b>`:'Not scored';
 const un=q.status==='live'?'':`<span class="unscored-pill">not scored</span>`;
 const statusNote=q.status==='live'?'':`<div class="review-note-box" style="margin-top:14px"><b>${esc(unscoredNote(q))} · not scored</b><div class="solution-content"><p>${esc(q.status_note||(q.status==='textkey'?'The key is given in words, so it cannot be checked automatically'+(finished?': '+q.keyText:'.'):q.status==='nokey'?'The source has no answer key for this question.':''))}</p></div></div>`;
 const srcLine=finished||CBT.meta.mode!=='random'?`<p class="qmeta-src">${esc(q.src||'')}${q.num?' · Q. '+esc(q.num):''}${q.marksInferred?' · marks assumed from the exam pattern':''}</p>`:'';
 let review='';
 if(finished){const r=QB.score(q,answers[q.n]);const res=q.status==='live'?` · Result: ${({correct:'Correct',partial:'Partially correct',incorrect:'Incorrect',unanswered:'Not answered'})[r.res]||'—'} (${r.marks>0?'+':''}${fmtMarks(r.marks)})`:'';
  review=`<div class="review-note-box"><b>${SOLUTION_HTML[q.n]?'Solution':'Answer'} · Key: ${esc(QB.keyLabel(q))}${res}</b>${SOLUTION_HTML[q.n]?`<div class="solution-content latex-question">${SOLUTION_HTML[q.n]}</div>`:''}${KEY_NOTES[q.n]?`<div class="solution-content"><p class="tiny">Notes: ${esc(KEY_NOTES[q.n])}</p></div>`:''}</div>`;}
 $('question').innerHTML=`<div class="inline-question-down"><button type="button" onclick="jumpQuestionScroll('bottom')" title="Scroll down through question" aria-label="Scroll down"><img alt="" src="${DOWN_ICON}"></button></div><article class="card"><div class="qheader"><span class="qnumber">Question ${current+1}</span><span class="subject-pill">${esc(q.subj)} · ${esc(qTypeLabel(q))}</span>${un}</div><div class="qbody">${srcLine}<div class="stem"><div class="latex-question">${q.stem}</div></div>${finished||q.status!=='live'?statusNote:''}${responseArea(q)}<p class="tiny" style="margin-top:10px">${q.status==='live'?esc(QB.markingText(q)):'This question is shown for practice; it does not count towards the score.'}${!finished&&q.behaviour!=='numerical'&&q.behaviour!=='grid'?' · Click a selected option again to clear it.':''}</p>${review}</div></article>`;
 $('question').querySelectorAll('.stem img,.option-text img').forEach(img=>{img.addEventListener('click',ev=>zoomImage(ev,img.src));img.style.cursor='zoom-in'});
 const qs=$('questionScroll');if(qs)qs.scrollTop=0;
 typesetMath($('question'));renderPalette();renderCounts();saveSession();}
window.cbtTypesetVisible=function(){typesetMath($('question'));['cbtOverview','cbtInstrModal'].forEach(id=>$(id)&&typesetMath($(id)));};
function renderPalette(){let sec=section();$('paletteHeading').textContent=`${sec.name} · Questions ${sec.a}–${sec.b}`;$('palette').innerHTML=Array.from({length:sec.b-sec.a+1},(_,i)=>{let index=sec.a-1+i,q=Q[index];return `<button title="Question ${index+1}: ${statusLabel(q.n)}" aria-label="Question ${index+1}: ${statusLabel(q.n)}" class="palette-badge ${status(q.n)} ${index===current?'current':''}" onclick="goTo(${index})">${index+1}</button>`}).join('')}
function sectionStats(){
 return ranges.map(r=>{const qs=Q.slice(r.a-1,r.b);const live=qs.filter(q=>q.status==='live');
  const types=[...new Set(qs.map(q=>QB.typeShort(q)))];
  const groups=[];live.forEach(q=>{const k=QB.markingText(q);const g=groups.find(x=>x.k===k);g?g.c++:groups.push({k,c:1})});
  return {name:r.name,count:qs.length,live:live.length,max:live.reduce((t,q)=>t+q.pos,0),types,groups};});
}
function populateExamOverview(){
 const st=sectionStats();const total=st.reduce((t,s)=>t+s.max,0);const unscored=Q.filter(q=>q.status!=='live');const M=CBT.meta;
 let about='';
 if(M.mode==='random'){const P=M.params;about=`<p>This is a random paper drawn from the question bank: ${esc(M.exams.join(', '))}${P.coaching?' and matching questions from Others':''}, years ${P.y1===1900?'any':P.y1}–${P.y2===2100?'any':P.y2}, question types: ${esc(P.types.map(t=>QB.TYPE_NAMES[t]).join(', '))}. Seed <b>${esc(P.seed)}</b>: the same link always gives the same paper (until the bank is rebuilt).</p>`+(M.shortfall.length?`<p style="color:#9a5b00">Fewer questions were available than asked for: ${esc(M.shortfall.join('; '))}.</p>`:'')+`<p>Questions that share a paragraph are kept together. Only questions with a checkable answer key are drawn.</p>`;}
 else about=`<p>Questions appear in the order of the original paper, grouped by subject. Nothing is shuffled.</p>`;
 const html=`<h3>About the Question Paper:</h3>
  <p><b>${esc(CBT.title)}</b> contains <b id="overviewQuestionCount">${Q.length}</b> questions in ${ranges.length} section${ranges.length>1?'s':''}. Duration: <b>${CBT.timeMin} minutes</b>. Maximum marks (scored questions): <b>${fmtMarks(total)}</b>.</p>
  ${about}
  <table class="preexam-table"><thead><tr><th>S.No</th><th>Section</th><th>Questions</th><th>Types</th><th>Marking</th><th>Max marks</th></tr></thead><tbody>${st.map((s,i)=>`<tr><td>${i+1}</td><td>${esc(s.name)}</td><td>${s.count}${s.live<s.count?` <span class="tiny">(${s.count-s.live} not scored)</span>`:''}</td><td>${esc(s.types.join(', '))}</td><td>${s.groups.map(g=>esc(g.k)+(s.groups.length>1?` <span class="tiny">(${g.c})</span>`:'')).join('<br>')}</td><td>${fmtMarks(s.max)}</td></tr>`).join('')}</tbody></table>
  ${unscored.length?`<p><b>Not scored:</b> ${unscored.length} question${unscored.length>1?'s are':' is'} shown but not counted (dropped, held, no key, or a key given in words): ${unscored.map(q=>'Q'+(Q.indexOf(q)+1)).join(', ')}.</p>`:''}
  <p><b>Duration:</b> ${CBT.timeMin} minutes. The countdown begins only after you select “I am ready to begin”. The test submits automatically when the timer reaches zero.</p>
  <p><b>Calculator:</b> ${CBT.calc?'an on-screen scientific calculator is available.':'not available.'}</p>
  <p>Questions which are "Answered" and those that are "Answered and Marked for Review" will be considered for evaluation.</p>
  <h2 align="center">ALL THE BEST</h2>`;
 $('cbtOverview').innerHTML=html;
 $('cbtInstrModal').innerHTML=html.replace(' id="overviewQuestionCount"','');
 typesetMath($('cbtOverview'));
}
function saveSession(){
 if(!sessionStarted||finished||!examDeadline)return;
 try{const times={...questionTimeMs};if(timeTrackingQuestion!==null&&timeTrackingStart){times[timeTrackingQuestion]=(times[timeTrackingQuestion]||0)+Math.max(0,Date.now()-timeTrackingStart);}
  localStorage.setItem(IAT2026_SESSION_KEY,JSON.stringify({version:2,started:true,deadline:examDeadline,seconds,current,qids:Q.map(q=>q.id),answers,visited:[...visited],marked:[...marked],questionTimeMs:times,tabAwaySince,tabAwayCount,misconductDeduction,examForfeited}));
 }catch(error){console.warn('Session could not be saved in this browser.',error);}
}
function restoreSavedSession(){
 let saved;try{const raw=localStorage.getItem(IAT2026_SESSION_KEY);if(!raw)return;saved=JSON.parse(raw);}catch(error){clearSavedSession();return;}
 const ids=Q.map(q=>q.n);
 if(!saved||saved.version!==2||saved.started!==true||!Number.isFinite(saved.deadline)||!Array.isArray(saved.qids)||saved.qids.join('|')!==Q.map(q=>q.id).join('|')||!saved.answers||typeof saved.answers!=='object'||Array.isArray(saved.answers)){clearSavedSession();return;}
 const resume=confirm('An unfinished attempt of '+CBT.title+' was found on this device. Resume your saved attempt?\n\nYour original timer will continue from when you left.');
 if(!resume){clearSavedSession();return;}
 current=Number.isInteger(saved.current)?Math.max(0,Math.min(Q.length-1,saved.current)):0;
 answers={};for(const [n,a] of Object.entries(saved.answers)){const q=qById(Number(n));if(q&&QB.validAnswer(q,a))answers[n]=a;}
 visited=new Set(Array.isArray(saved.visited)?saved.visited.filter(n=>ids.includes(n)):[]);
 marked=new Set(Array.isArray(saved.marked)?saved.marked.filter(n=>ids.includes(n)):[]);
 for(const [n,ms] of Object.entries(saved.questionTimeMs||{})){if(ids.includes(Number(n))&&Number.isFinite(ms)&&ms>=0)questionTimeMs[n]=ms;}
 sessionStarted=true;tabAwaySince=Number.isFinite(saved.tabAwaySince)?saved.tabAwaySince:null;tabAwayCount=Number.isInteger(saved.tabAwayCount)?Math.max(0,Math.min(4,saved.tabAwayCount)):0;
 misconductDeduction=Number.isFinite(saved.misconductDeduction)?Math.max(0,saved.misconductDeduction):0;examForfeited=saved.examForfeited===true;
 examDeadline=saved.deadline;seconds=Math.max(0,Math.ceil((examDeadline-Date.now())/1000));
 $('preexamInstructions').classList.remove('active');$('preexamOverview').classList.remove('active');
 render();if(seconds<=0){finishTest(true);return;}startExamClock();processTabReturn();
}
function computeScores(){
 const per=Q.map(q=>({q,...QB.score(q,answers[q.n])}));
 const secs=ranges.map(r=>{const rows=per.slice(r.a-1,r.b);const live=rows.filter(x=>x.q.status==='live');
  return {name:r.name,score:rows.reduce((t,x)=>t+x.marks,0),max:live.reduce((t,x)=>t+x.q.pos,0),count:rows.length,scored:live.length,
   attempted:rows.filter(x=>QB.hasAnswer(answers[x.q.n])).length,correct:rows.filter(x=>x.res==='correct').length,partial:rows.filter(x=>x.res==='partial').length,incorrect:rows.filter(x=>x.res==='incorrect').length,unanswered:rows.filter(x=>x.res==='unanswered').length};});
 return {per,secs,total:secs.reduce((t,s)=>t+s.score,0),totalMax:secs.reduce((t,s)=>t+s.max,0)};
}
const RES_LABEL={correct:'Correct',partial:'Partially correct',incorrect:'Incorrect',unanswered:'Unanswered',dropped:'Dropped — not scored',excluded:'Not scored'};
function finishTest(auto=false){
 if(finished){$('summaryModal').classList.add('open');return;}
 if(!auto){showSubmitReview();return;}
 accrueQuestionTime();timeTrackingQuestion=null;timeTrackingStart=0;
 finished=true;sessionStarted=false;clearSavedSession();render();
 const S=computeScores();const cnt=k=>S.per.filter(r=>r.res===k).length;const att=S.per.filter(r=>QB.hasAnswer(answers[r.q.n])).length;
 const totalAfter=S.total-misconductDeduction;
 let html=`${examForfeited?'<p class="result-total" style="color:#b42318;font-weight:800">EXAM CANCELLED — fourth tab-away violation.</p>':''}`;
 html+=`<div class="result-summary"><div class="result-stat"><strong>${fmtMarks(totalAfter)} / ${fmtMarks(S.totalMax)}</strong><span>Total score</span></div><div class="result-stat"><strong>${att}</strong><span>Attempted</span></div><div class="result-stat"><strong>${cnt('correct')}</strong><span>Correct</span></div><div class="result-stat"><strong>${cnt('partial')}</strong><span>Partially correct</span></div><div class="result-stat"><strong>${cnt('incorrect')}</strong><span>Incorrect</span></div><div class="result-stat"><strong>${cnt('unanswered')}</strong><span>Unanswered</span></div></div>`;
 html+=`<div style="overflow:auto"><table class="result-table" id="sectionScoreTable" style="min-width:0;margin:4px 0 12px"><thead><tr><th>Section</th><th>Attempted</th><th>Correct</th><th>Partial</th><th>Incorrect</th><th>Score</th><th>Max</th></tr></thead><tbody>${S.secs.map(s=>`<tr><td>${esc(s.name)}</td><td>${s.attempted} / ${s.count}</td><td>${s.correct}</td><td>${s.partial}</td><td>${s.incorrect}</td><td><b>${fmtMarks(s.score)}</b></td><td>${fmtMarks(s.max)}</td></tr>`).join('')}<tr><td><b>Overall</b></td><td>${att} / ${Q.length}</td><td>${cnt('correct')}</td><td>${cnt('partial')}</td><td>${cnt('incorrect')}</td><td><b>${fmtMarks(S.total)}</b></td><td>${fmtMarks(S.totalMax)}</td></tr></tbody></table></div>`;
 if(misconductDeduction||tabAwayCount)html+=`<p><b>Tab-away incidents:</b> ${tabAwayCount} · <b>Penalty:</b> −${misconductDeduction} marks (already taken off the total score)${examForfeited?' · <b>Status:</b> CANCELLED':''}</p>`;
 const ns=S.per.filter(r=>r.res==='dropped'||r.res==='excluded');
 html+=`<p class="tiny">Marked for review: ${marked.size}. Not scored (dropped, held, no key or key in words): ${ns.length?ns.map(r=>'Q'+(Q.indexOf(r.q)+1)).join(', '):'none'}.</p>`;
 $('summaryText').innerHTML=html;$('sectionSummary').innerHTML='';
 clearMathTypeset($('resultRows'));
 $('resultRows').innerHTML=S.per.map((r,i)=>{const q=r.q,choice=answers[q.n];const cls={correct:'correct',partial:'correct',incorrect:'incorrect',dropped:'excluded',excluded:'excluded'}[r.res]||'';const filt=r.res==='dropped'?'excluded':r.res==='partial'?'correct':r.res;
  return `<tr class="${cls}" data-result-filter="${filt}" data-marked="${marked.has(q.n)?'yes':'no'}" data-visited="${visited.has(q.n)?'yes':'no'}"><td>${i+1}</td><td>${esc(q.src?q.src+' · ':'')}${esc(q.num)}</td><td>${esc(q.subj)}<br><span class="tiny">${esc(QB.typeShort(q))} · +${fmtMarks(q.pos)}/${q.neg?'−'+fmtMarks(q.neg):'0'}</span></td><td>${esc(QB.answerLabel(q,choice)||'—')}</td><td>${esc(QB.keyLabel(q))}</td><td>${esc(RES_LABEL[r.res]||r.res)}</td><td class="mark">${r.res==='excluded'||r.res==='dropped'?'—':(r.marks>0?'+':'')+fmtMarks(r.marks)}</td><td>${formatTimeMs(questionTime(q.n))}</td><td class="solution-note">${SOLUTION_HTML[q.n]?'Worked solution: press View.':esc(q.status_note||KEY_NOTES[q.n]||'')}</td><td><button class="btn" type="button" onclick="viewResultQuestion(${i})">View</button></td></tr>`;}).join('');
 $('summaryModal').classList.add('open');
}
function exportAnswers(){
 const S=finished?computeScores():null;
 const rows=finished?[['Position','Source','Q. no.','Section','Type','+Marks','-Marks','Your Answer','Key','Result','Marks'],...S.per.map((r,i)=>[i+1,r.q.src,r.q.num,r.q.subj,QB.typeShort(r.q),r.q.pos,r.q.neg,QB.answerLabel(r.q,answers[r.q.n]),QB.keyLabel(r.q),RES_LABEL[r.res]||r.res,(r.res==='excluded'||r.res==='dropped')?'':fmtMarks(r.marks)])]
  :[['Position','Section','Your Answer','Status'],...Q.map((q,i)=>[i+1,q.subj,QB.answerLabel(q,answers[q.n]),statusLabel(q.n)])];
 const csv=rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const base=CBT.title.replace(/[^A-Za-z0-9]+/g,'_');a.download=base+(finished?'_result_sheet.csv':'_responses.csv');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
document.title=CBT.title+' | CBT';
document.querySelectorAll('.cbt-title').forEach(el=>{el.textContent=CBT.title});
updateExamTimer();
if(!CBT.calc){document.querySelectorAll('button[onclick="toggleCalc()"],button[onclick="toggleConstants()"]').forEach(b=>b.style.display='none');}
populateExamOverview();
restoreSavedSession();
