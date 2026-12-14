'use strict';
const playCorrectChime = (() => {
  const preferenceKey = 'british-literature-folio.correct-sound.v1';
  const toggle = document.getElementById('sound-toggle');
  const status = document.getElementById('sound-state');
  let enabled = true;
  let audio;
  let revision = 0;

  function renderToggle() {
    toggle.setAttribute('aria-pressed', String(enabled));
    status.textContent = enabled ? 'Sound on' : 'Sound off';
  }
  try { enabled = localStorage.getItem(preferenceKey) !== 'off'; } catch {}
  renderToggle();
  toggle.addEventListener('click', () => {
    enabled = !enabled;
    revision++;
    renderToggle();
    try { localStorage.setItem(preferenceKey, enabled ? 'on' : 'off'); } catch {}
    if (!enabled && audio) {
      audio.close().catch(() => {});
      audio = undefined;
    }
  });

  function tone(frequency, volume, duration, start) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(start);
    oscillator.stop(start + duration);
  }

  return async function playCorrectChime() {
    if (!enabled) return;
    const version = revision;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!audio || audio.state === 'closed') audio = new Audio();
      if (audio.state !== 'running') await audio.resume();
      if (!enabled || version !== revision || audio.state !== 'running') return;
      const start = audio.currentTime + 0.005;
      tone(784, 0.071, 0.34, start);
      tone(1568, 0.018, 0.16, start + 0.004);
    } catch { /* Studying also works when browser audio is unavailable. */ }
  };
})();

'use strict';
const {terms,readings,questions,teacher}=JSON.parse(document.getElementById('content-data').textContent);
const teacherGroups=[...new Set(teacher.map(card=>card.group))];
const works=new Map(readings.map(w=>[w.id,w]));
const modes={
  mc:{title:'Multiple choice',glyph:'◎',desc:'Identify a term or interpret a detail from a reading.'},
  tf:{title:'True / false',glyph:'±',desc:'Test a claim about a work, its form, or its period.'},
  sa:{title:'Short answer',glyph:'¶',desc:'Recall an example and explain what it shows.'},
  la:{title:'Long answer',glyph:'≡',desc:'Build a paragraph around a detail from the text.'},
  essay:{title:'Essay prompts',glyph:'✎',desc:'Connect a work’s genre to its historical period.'},
  review:{title:'Review missed',glyph:'↺',desc:'Revisit questions you marked for another try.'}
};
const writing={sa:'Name the term or idea, give an accurate detail, and explain the connection.',la:'Make a claim, support it with a specific detail, and explain how the evidence develops your interpretation.',essay:'Identify the genre and literary period. Develop a claim with evidence and explain how the detail connects the work to its period.'};
const examPlan={mc:6,tf:3,sa:3,la:2,essay:1};
const examSize=Object.values(examPlan).reduce((a,b)=>a+b,0);
const cap=s=>s?s[0].toUpperCase()+s.slice(1):'';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function shuffle(a){const out=a.slice();for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]]}return out}
const bank=questions.map((q,i)=>({...q,id:'reading-'+i}));
for(let i=0;i<terms.length;i++){
  const t=terms[i],reference=works.get(t.work)?.title,term=cap(t.name);
  bank.push({id:'term-mc-'+i,kind:'mc',work:t.work,q:'Which term fits this definition? '+learnPrompt(t),options:[t.name,...t.distractors].map(cap),answer:0,why:term+'. '+t.definition+' '+t.example});
  if(t.name==='tone' && t.work==='tilbury')continue;
  let recallPrompt='Give your own example of the term “'+t.name+'” and explain how its form fits the definition.';
  if(reference)recallPrompt='How does '+reference+' illustrate the term “'+t.name+'”? Support your answer with a specific detail.';
  if(t.name==='Italian sonnet')recallPrompt='Which features of Holy Sonnet 14 draw on the Italian sonnet form? Identify a turn in the speaker’s argument.';
  bank.push({id:'term-sa-'+i,kind:'sa',work:t.work,q:recallPrompt,model:t.example+' '+t.definition});
}
for(const r of readings)for(const [kind,field] of [['sa','short'],['la','long'],['essay','essay']])bank.push({id:r.id+'-'+kind,work:r.id,kind,...r[field]});
for(const card of teacher){
  bank.push({
    id:'teacher-'+card.id, kind:'mc', work:card.work, teacherGroup:card.group,
    q:card.prompt, options:[card.name,...card.distractors].map(cap), answer:0,
    why:'Teacher’s answer · '+card.answer+'. '+card.example
  });
}
const byId=new Map(bank.map(q=>[q.id,q]));
const counts=Object.fromEntries(Object.keys(modes).map(k=>[k,bank.filter(q=>q.kind===k).length]));
const KEY='british-literature-folio.s1.v1';
let state={scores:{},sessions:{},notes:{}},storageAvailable=true;
try{const old=JSON.parse(localStorage.getItem(KEY)||'null');if(old&&typeof old==='object'){for(const key of Object.keys(state))if(old[key]&&typeof old[key]==='object'&&!Array.isArray(old[key]))state[key]=old[key]}}catch(e){storageAvailable=false}
function save(){try{localStorage.setItem(KEY,JSON.stringify(state))}catch(e){storageAvailable=false}document.getElementById('savewarning').hidden=storageAvailable}
// Drop retired prompts from earlier rounds while preserving all other answers and drafts.
function updateSavedRounds(){
  let changed=false;
  for(const [key,round] of Object.entries(state.sessions)){
    const valid=round.ids.filter(id=>byId.has(id));
    if(valid.length===round.ids.length)continue;
    changed=true;
    if(!valid.length){delete state.sessions[key];continue}
    const before=round.ids.slice(0,round.index).filter(id=>byId.has(id)).length;
    round.index=Math.min(before,valid.length-1);
    for(const id of round.ids){
      if(!byId.has(id)){delete round.responses[id];delete round.orders[id]}
    }
    round.ids=valid;
  }
  for(const id of Object.keys(state.scores)){
    if(!byId.has(id)){delete state.scores[id];changed=true}
  }
  if(changed)save();
}
updateSavedRounds();
const main=document.getElementById('main'),side=document.getElementById('side'),menu=document.getElementById('menubtn');
let page=[],activeKey='',filters={term:'',group:'',reading:''};
const countMissed=()=>Object.values(state.scores).filter(v=>v==='missed').length;
function navLink(path,title,icon,count,selected){return '<a class="navitem'+(selected?' active':'')+'" href="#'+path+'"'+(selected?' aria-current="page"':'')+'><span class="glyph" aria-hidden="true">'+icon+'</span>'+title+(count===null?'':'<span class="counter">'+count+'</span>')+'</a>'}
function updateNav(){
 const [section,type]=page;
 const lib=(id,title,sym,count=null)=>navLink(id,title,sym,count,section===id||(id==='readings'&&['reading','text'].includes(section)));
 document.getElementById('nav').innerHTML='<div class="nav-label">Workspace</div>'+lib('home','Overview','⌂')+lib('teacher','Teacher review','✦',teacher.length)+lib('learn','Learn terms','Aa')+lib('terms','Term library','¶',terms.length)+lib('readings','Reading room','§',readings.length)+'<div class="nav-label">Practice by type</div>'+Object.entries(modes).filter(([k])=>k!=='review').map(([k,v])=>navLink('practice/'+k,v.title,v.glyph,counts[k],section==='practice'&&type===k)).join('')+'<div class="nav-label">Exam practice</div>'+lib('exam','Practice exam','◇')+navLink('practice/review','Review missed','↺',countMissed(),section==='practice'&&type==='review');
 if(section==='teacher'){
   const n=teacher.filter(t=>progressLevel(t.name)===2).length;
   document.getElementById('side-progress').innerHTML='<div class="progress-line"><b>Teacher review</b><span>'+n+' / '+teacher.length+'</span></div><div class="track"><i style="width:'+100*n/teacher.length+'%"></i></div><div class="side-hint">Questions mastered</div>';
   return;
 }
 if(section==='learn'){
   const mastered=terms.filter(t=>progressLevel(t.name)===2).length;
   document.getElementById('side-progress').innerHTML='<div class="progress-line"><b>Term mastery</b><span>'+Math.round(100*mastered/terms.length)+'%</span></div><div class="track"><i style="width:'+100*mastered/terms.length+'%"></i></div><div class="side-hint">'+mastered+' of '+terms.length+' terms mastered</div>';
   return;
 }
 const attempted=Object.keys(state.scores).length;
 document.getElementById('side-progress').innerHTML='<div class="progress-line"><b>Your progress</b><span>'+Math.round(100*attempted/bank.length)+'%</span></div><div class="track"><i style="width:'+100*attempted/bank.length+'%"></i></div><div class="side-hint">'+attempted+' of '+bank.length+' questions practiced</div>';
}
function head(label,title,lead=''){return '<header class="page-head"><div class="kicker">'+esc(label)+'</div><h1 class="page-title">'+esc(title)+'</h1>'+(lead?'<p class="lede">'+esc(lead)+'</p>':'')+'</header>'}
function button(label,act,cl='',extra=''){return '<button type="button" class="btn '+cl+'" data-act="'+act+'" '+extra+'>'+esc(label)+'</button>'}
function modeCard(k){const m=modes[k],n=k==='review'?countMissed():counts[k];return '<a class="mode '+k+'" href="#practice/'+k+'"><div class="mode-top"><span class="mark" aria-hidden="true">'+m.glyph+'</span><span class="meta">'+n+(k==='review'?' to review':' prompts')+'</span></div><h3>'+m.title+'</h3><p>'+m.desc+'</p></a>'}
function home(){main.innerHTML='<section class="hero"><div><div class="kicker">Semester 1 final</div><h1>British Literature<i>Final study guide</i></h1><div class="hero-stats"><span><b>'+terms.length+'</b> literary terms</span><a href="#readings"><b>'+readings.length+'</b> readings</a><span><b>'+bank.length+'</b> questions</span></div></div><div class="exam-teaser teacher-teaser"><h2>Teacher review</h2><p>Start with your teacher’s 25 questions across five categories.</p><a class="btn primary" href="#teacher">'+(teacherState.round?.card?'Continue review':'Open teacher review')+'</a><div><a class="secondary-link" href="#learn">'+(vocabState.round?.card?'Resume Learn':'Learn terms')+'</a><a class="secondary-link" href="#exam">'+(state.sessions.exam&&!state.sessions.exam.done?'Resume exam':'Open practice exam')+'</a></div></div></section><section class="section"><div class="section-head"><h2>Practice by question type</h2></div><div class="grid">'+Object.keys(modes).map(modeCard).join('')+'</div></section><section class="section"><div class="section-head"><h2>Study materials</h2></div><div class="library-links"><a class="library-link" href="#terms"><span class="bigmark" aria-hidden="true">Aa</span><div><h3>Term library</h3><p>Definitions, examples, and your class notes.</p></div></a><a class="library-link" href="#readings"><span class="bigmark" aria-hidden="true">§</span><div><h3>Reading room</h3><p>Read and search all 13 assigned texts.</p></div></a></div></section>'}
function noteBox(key,label){return '<label class="field"><strong>'+esc(label)+'</strong><textarea data-note="'+esc(key)+'" rows="3" placeholder="Add an example or a detail from class…">'+esc(state.notes[key]||'')+'</textarea></label>'}
function norm(s){return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[’‘]/g,"'")}
function termLibrary(){main.innerHTML=head('Reference','Term library','Search a term, open its definition, and connect it to an example. Your own examples save in this browser.')+'<a class="btn primary library-learn" href="#learn">Practice in Learn</a><div class="filters"><label class="field flex"><strong>Search terms</strong><input id="term-search" type="search" placeholder="Try dramatic irony" value="'+esc(filters.term)+'"></label><label class="field"><strong>Category</strong><select id="group-select"><option value="">All categories</option>'+[...new Set(terms.map(t=>t.group))].sort().map(g=>'<option '+(filters.group===g?'selected':'')+'>'+esc(g)+'</option>').join('')+'</select></label></div><div id="term-results"></div>';listTerms()}
function listTerms(){
 const search=norm(filters.term);
 const match=terms.map((t,i)=>({t,i})).filter(({t})=>(!filters.group||t.group===filters.group)&&[t.name,...(t.aliases||[]),t.definition,...teacher.filter(card=>card.term===t.name).map(card=>card.original),t.work?works.get(t.work).title:''].some(v=>norm(v).includes(search))).sort((a,b)=>a.t.name.localeCompare(b.t.name));
 document.getElementById('term-results').innerHTML='<p class="meta" role="status">'+match.length+' of '+terms.length+' terms</p><div class="term-list">'+match.map(({t,i})=>'<details class="term-row"><summary><strong>'+esc(cap(t.name))+'</strong><span class="meta">'+esc(t.group)+'</span></summary><div class="term-body">'+teacherReference(teacher.filter(card=>card.term===t.name || (t.name==='legend'&&card.id==='genre-100')))+'<p class="minor">'+(t.sourceNote?'Supplemental definition':'Class definition')+'</p><p>'+esc(t.definition)+'</p>'+(t.sourceNote?'<p class="meta">'+esc(t.sourceNote)+'</p>':'')+'<p class="tip"><b>Example'+(t.work?' from <a href="#reading/'+t.work+'">'+esc(works.get(t.work).title)+'</a>':'')+'</b></p><p>'+esc(t.example)+'</p>'+noteBox('t'+i,'My example')+'</div></details>').join('')+'</div>'+(match.length?'':'<p class="empty">Try a different term or category.</p>');
}
function readingDetail(id){
 const r=works.get(id);if(!r){location.hash='readings';return}
 main.innerHTML='<a class="back" href="#readings">All readings</a>'+head(r.author,r.title,r.genre)+'<div class="actions" style="margin:0 0 22px"><a class="btn primary" href="#text/'+id+'">Read text</a><a class="btn quiet" href="#practice/mixed/'+id+'">Practice this reading</a><a class="btn quiet" href="#practice/essay/'+id+'">Write about genre &amp; period</a></div>'+teacherReference(teacher.filter(card=>card.work===id))+'<section class="detail"><div class="minor">Literary period</div><h2>'+esc(r.period)+'</h2><p>'+esc(r.context)+'</p></section><section class="detail"><h2>Evidence to remember</h2><p class="meta">Details are paraphrased. Use your class edition for exact wording.</p><ul>'+r.evidence.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul><a href="'+esc(r.link)+'" target="_blank" rel="noopener noreferrer">Source · '+esc(r.source)+'</a></section><section class="detail">'+noteBox('r-'+id,'My class notes')+'</section>';
}
function priorityShuffle(pool){
  const rank=q=>state.scores[q.id]==='missed'?0:state.scores[q.id]?3:q.teacherGroup?1:2;
  return shuffle(pool).sort((a,b)=>rank(a)-rank(b));
}
function available(kind,reading){
 return bank.filter(q=>(kind==='review'?state.scores[q.id]==='missed':kind==='mixed'||kind==='exam'||q.kind===kind)&&(!reading||q.work===reading));
}
function modeName(kind){return kind==='exam'?'Practice exam':kind==='mixed'?'Reading practice':modes[kind]?.title||'Practice'}
const sessionKey=(kind,reading)=>kind+(reading?'/'+reading:'');
function getSession(){return state.sessions[activeKey]}
function prepare(kind,reading=''){
 if(kind!=='exam'&&kind!=='mixed'&&!modes[kind]||reading&&!works.has(reading)){location.hash='home';return}
 activeKey=sessionKey(kind,reading);
 const session=getSession();
 if(session){if(session.done)results(session);else questionScreen(session);return}
 const pool=available(kind,reading),isExam=kind==='exam';
 const description=isExam?'Each new practice exam includes one question from each of the teacher’s five categories. Review answers and writing models after you finish.':kind==='mixed'?'Practice across question types using one assigned reading.':modes[kind].desc;
 main.innerHTML=(reading?'<a class="back" href="#reading/'+reading+'">'+esc(works.get(reading).title)+'</a>':'')+head('Exam preparation',modeName(kind),description)+'<section class="panel">'+(isExam?'<h2>Your practice set</h2><ul class="metriclist">'+Object.entries(examPlan).map(([k,n])=>'<li><span>'+modes[k].title+'</span><b>'+n+'</b></li>').join('')+'</ul><p class="tip">Objective answers are scored automatically. You’ll compare your writing with models after submitting.</p>':pool.length?'<h2>Set up your round</h2><div class="controls">'+(kind!=='review'?'<label class="field"><strong>Reading</strong><select id="work-filter"><option value="">All readings and terms</option>'+readings.map(w=>'<option value="'+w.id+'"'+(reading===w.id?' selected':'')+'>'+esc(w.title)+'</option>').join('')+'</select></label>':'')+'<label class="field"><strong>Round length</strong><select id="round-length"></select></label></div><p class="tip" id="pool-note"></p>':'<h2>Nothing to review yet</h2><p class="muted">Questions you miss in practice and writing you mark for review will appear here.</p>')+((isExam||pool.length)?'<div class="actions">'+button(isExam?'Start practice exam':'Start round','start','primary','data-kind="'+kind+'" data-work="'+esc(reading)+'"')+'</div>':'<div class="actions"><a class="btn primary" href="#practice/mc">Practice multiple choice</a></div>')+'</section>';
 if(!isExam&&pool.length)lengthOptions(kind,reading);
}
function lengthOptions(kind,reading){const n=available(kind,reading).length,select=document.getElementById('round-length');if(!select)return;const options=[...new Set([5,10,20].filter(v=>v<n).concat(n))];select.innerHTML=options.map(v=>'<option value="'+v+'"'+(v===Math.min(10,n)?' selected':'')+'>'+(v===n?'All '+n:v)+' question'+(v===1?'':'s')+'</option>').join('');document.getElementById('pool-note').textContent=n+' available. Missed questions come first, followed by new teacher review questions.'}
function start(kind,reading,n){
 const key=sessionKey(kind,reading);if(state.sessions[key]){goToSession(kind,reading);return}
 let chosen;
 if(kind==='exam')chosen=makeExam();
 else{const pool=priorityShuffle(available(kind,reading));chosen=pool.slice(0,n)}
 if(!chosen.length){prepare(kind,reading);return}
 const s={kind,reading,index:0,ids:chosen.map(q=>q.id),orders:{},responses:{},done:false};
 for(const q of chosen)if(q.options)s.orders[q.id]=q.kind==='tf'?[0,1]:shuffle(q.options.map((_,i)=>i));
 state.sessions[key]=s;activeKey=key;save();goToSession(kind,reading);
}
function goToSession(kind,reading){const path=kind==='exam'?'exam':'practice/'+kind+(reading?'/'+reading:'');if(location.hash.slice(1)!==path)location.hash=path;else render()}
function response(s,q){return s.responses[q.id]||(s.responses[q.id]={text:'',choice:null,shown:false,rating:null})}
function showResponse(q,a){return q.options?(a.choice===null?'No choice recorded':q.options[a.choice]):a.text||'No response recorded.'}
function mark(q,a,grade){if(grade==='correct'&&a.rating!=='correct')playCorrectChime();a.rating=grade;state.scores[q.id]=grade;save();updateNav()}
function questionScreen(s,focusId){
 const q=byId.get(s.ids[s.index]),a=response(s,q),exam=s.kind==='exam',objective=!!q.options,total=s.ids.length;
 let input='';
 if(objective)input='<div class="answers" role="radiogroup" aria-label="Answer choices">'+s.orders[q.id].map(i=>'<label class="choice '+(a.shown&&i===q.answer?'right':a.shown&&i===a.choice?'wrong':'')+'"><input type="radio" name="answer" value="'+i+'" '+(a.choice===i?'checked ':'')+(a.shown?'disabled':'')+'><span>'+esc(q.options[i])+'</span></label>').join('')+'</div>';
 else input='<label class="field"><strong>Your response</strong><textarea id="draft" rows="'+(q.kind==='essay'?8:5)+'" '+(a.rating?'readonly':'')+' placeholder="Write your answer here…">'+esc(a.text)+'</textarea></label>';
 let feedback='';
 if(a.shown&&!exam){feedback=objective?'<div class="feedback '+a.rating+'" role="status"><strong>'+(a.rating==='correct'?'Correct':'Answer · '+esc(q.options[q.answer]))+'</strong><p>'+esc(q.why)+'</p></div>':'<div class="feedback" role="status"><strong>Model response</strong><p>'+esc(q.model)+'</p><p class="tip"><b>Self-check</b> · '+esc(writing[q.kind])+'</p>'+(a.rating?'<p class="meta">Marked '+(a.rating==='correct'?'as understood.':'for review.')+'</p>':'<div class="actions compact">'+button('I got it','got','quiet')+button('Review again','miss','quiet')+'</div>')+'</div>'}
 const nextText=s.index===total-1?(exam?'Submit exam':'See results'):'Next question';
 const canNext=exam?(objective?a.choice!==null:!!a.text.trim()):!!a.rating;
 const action=exam||a.rating?button(nextText,'next','primary','id="next" '+(canNext?'':'disabled')):a.shown?'':button(objective?'Check answer':'Show model answer','reveal','primary','id="reveal" '+(objective&&a.choice===null?'disabled':''));
 main.innerHTML=head(exam?'Mixed exam':modeName(s.kind),exam?'Practice exam':s.reading?works.get(s.reading).title:'Practice round')+'<div class="qwrap"><div class="qtop"><span class="meta">Question '+(s.index+1)+' of '+total+'</span><span class="meta">'+modes[q.kind].title+'</span></div><div class="track" role="progressbar" aria-label="Position in round" aria-valuemin="0" aria-valuemax="'+total+'" aria-valuenow="'+(s.index+1)+'"><i style="width:'+100*(s.index+1)/total+'%"></i></div><section class="qcard">'+(q.teacherGroup?'<span class="tag">Teacher review · '+esc(q.teacherGroup)+'</span>':q.work?'<span class="tag">'+esc(works.get(q.work).title)+'</span>':'<span class="tag">Literary terms</span>')+'<h2 id="question-text" tabindex="-1">'+esc(q.q)+'</h2>'+input+feedback+'<div class="actions">'+action+'</div></section><div class="round-bottom">'+(exam&&s.index>0?button('Previous question','previous','quiet'):'<span class="meta">'+(storageAvailable?'Progress saves in this browser.':'Progress lasts for this visit.')+'</span>')+'<button type="button" class="textbtn" data-act="round-options" aria-expanded="false" aria-controls="replace-options">Round options</button></div><div id="replace-options" class="panel compact" hidden><p>Starting a new round replaces this set and its drafts. Your scored practice stays in your progress.</p><div class="actions compact">'+button('Set up a new round','restart','quiet')+'<a class="btn quiet" href="#home">Save and return to overview</a></div></div></div>';
 if(focusId)document.getElementById(focusId)?.focus({preventScroll:true});
}
function finish(s){s.done=true;if(s.kind==='exam')for(const id of s.ids){const q=byId.get(id),a=response(s,q);if(q.options){a.rating=a.choice===q.answer?'correct':'missed';state.scores[id]=a.rating}}save();updateNav();results(s);window.scrollTo(0,0);main.focus({preventScroll:true})}
function results(s,keepOpen=''){
 const exam=s.kind==='exam',items=s.ids.map(id=>byId.get(id)),objective=items.filter(q=>q.options),written=items.filter(q=>!q.options),correct=objective.filter(q=>s.responses[q.id]?.rating==='correct').length,understood=written.filter(q=>s.responses[q.id]?.rating==='correct').length,rated=written.filter(q=>s.responses[q.id]?.rating).length,miss=items.filter(q=>s.responses[q.id]?.rating==='missed').length;
 function box(label,value){return '<div><span class="minor">'+label+'</span><b>'+value+'</b></div>'}
 main.innerHTML=head(modeName(s.kind),exam?'Exam review':'Round complete',exam?'Review each response below. Open your written answers to compare with the models and record your self-check.':'Open any response to revisit the explanation.')+'<div class="report-grid">'+(objective.length?box('Objective score',correct+' / '+objective.length):'')+(written.length?box('Writing understood',understood+' / '+written.length):'')+box('Marked for review',miss)+'</div>'+(written.length&&rated<written.length?'<p class="notice">'+(written.length-rated)+' written response'+(written.length-rated===1?'':'s')+' awaiting your self-check.</p>':'')+'<div class="report panel"><h2>Your answers</h2>'+items.map((q,i)=>{const a=response(s,q),label=a.rating==='missed'?'Review again':a.rating==='correct'?(q.options?'Correct':'Understood'):'Self-check';return '<details id="result-'+q.id+'" '+(q.id===keepOpen?'open':'')+'><summary><span class="result-tag">'+(i+1)+' · '+label+'</span>'+esc(q.q)+'</summary><div class="body"><p class="tip"><b>Your answer</b></p><p class="saved-text">'+esc(showResponse(q,a))+'</p><div class="feedback"><strong>'+(q.options?'Answer · '+esc(q.options[q.answer]):'Model response')+'</strong><p>'+esc(q.options?q.why:q.model)+'</p>'+(!q.options?'<p class="tip"><b>Self-check</b> · '+esc(writing[q.kind])+'</p>':'')+'</div>'+(!q.options&&exam?'<div class="actions compact">'+button('I got it','result-got','quiet','data-id="'+q.id+'" aria-pressed="'+(a.rating==='correct')+'"')+button('Review again','result-miss','quiet','data-id="'+q.id+'" aria-pressed="'+(a.rating==='missed')+'"')+'</div>':'')+'</div></details>'}).join('')+'</div><div class="actions">'+button(exam?'Set up another exam':'Set up another round','restart','primary')+(s.kind!=='review'&&miss?'<a class="btn quiet" href="#practice/review">Review missed questions</a>':'')+'<a class="btn quiet" href="#home">Overview</a></div>'; 
}
function render(){
 const hash=location.hash.slice(1);if(hash==='main'){main.focus();return}
 page=(hash||'home').split('/');const [section,type,id]=page;
 activeKey='';side.classList.remove('open');menu.setAttribute('aria-expanded','false');
 let crumb='Overview';
 setLearnDeck(section==='teacher');
 if(section==='home')home();
 else if(section==='teacher'){crumb='Teacher review';renderLearn()}
 else if(section==='learn'){crumb='Learn';renderLearn()}
 else if(section==='terms'){crumb='Term library';termLibrary()}
 else if(section==='readings'){crumb='Reading room';readingRoom()}
 else if(section==='text'){crumb='Reading room';openReader(type,id)}
 else if(section==='reading'){crumb='Reading room';readingDetail(type)}
 else if(section==='exam'){crumb='Practice exam';prepare('exam')}
 else if(section==='practice'){crumb=modeName(type);prepare(type,id||'')}
 else{location.replace('#home');return}
 document.getElementById('crumb').textContent=crumb;
 document.title=crumb+' · British Literature Study Folio';updateNav();document.getElementById('savewarning').hidden=storageAvailable;
}
menu.addEventListener('click',()=>{const open=side.classList.toggle('open');menu.setAttribute('aria-expanded',String(open))});
document.getElementById('nav').addEventListener('click',()=>{side.classList.remove('open');menu.setAttribute('aria-expanded','false')});
document.querySelector('.skip').addEventListener('click',e=>{e.preventDefault();main.focus()});
window.addEventListener('hashchange',()=>{render();main.focus({preventScroll:true});window.scrollTo(0,0)});
main.addEventListener('input',e=>{
 const el=e.target;
 if(el.dataset.note!==undefined){state.notes[el.dataset.note]=el.value;save();return}
 if(el.id==='term-search'){filters.term=el.value;listTerms();return}
 if(el.id==='reading-search'){filters.reading=el.value;listReadings();return}
 if(el.id==='draft'){const s=getSession(),q=byId.get(s.ids[s.index]);response(s,q).text=el.value;save();if(s.kind==='exam')document.getElementById('next').disabled=!el.value.trim()}
});
main.addEventListener('change',e=>{
 const el=e.target;
 if(el.id==='group-select'){filters.group=el.value;listTerms();return}
 if(el.id==='work-filter'){lengthOptions(page[1],el.value);return}
 if(el.name==='answer'){const s=getSession(),q=byId.get(s.ids[s.index]),a=response(s,q);if(a.shown||s.done)return;a.choice=Number(el.value);save();const btn=document.getElementById(s.kind==='exam'?'next':'reveal');if(btn)btn.disabled=false}
});
main.addEventListener('click',e=>{
 const btn=e.target.closest('button[data-act]');if(!btn)return;
 const act=btn.dataset.act;
 if(act==='start'){const reading=document.getElementById('work-filter')?.value??btn.dataset.work;start(btn.dataset.kind,reading,Number(document.getElementById('round-length')?.value)||examSize);return}
 const s=getSession();if(!s)return;
 if(act==='restart'){delete state.sessions[activeKey];save();prepare(s.kind,s.reading);main.focus();window.scrollTo(0,0);return}
 if(act==='round-options'){const el=document.getElementById('replace-options');el.hidden=!el.hidden;btn.setAttribute('aria-expanded',String(!el.hidden));return}
 if(act==='result-got'||act==='result-miss'){const q=byId.get(btn.dataset.id);mark(q,response(s,q),act==='result-got'?'correct':'missed');results(s,q.id);document.querySelector('#result-'+q.id+' summary')?.focus({preventScroll:true});return}
 if(s.done)return;
 const q=byId.get(s.ids[s.index]),a=response(s,q);
 if(act==='reveal'){if(s.kind==='exam'||a.shown||q.options&&a.choice===null)return;a.shown=true;if(q.options)mark(q,a,a.choice===q.answer?'correct':'missed');save();questionScreen(s);main.querySelector('.feedback')?.scrollIntoView({block:'nearest'});main.querySelector('.feedback button,#next')?.focus({preventScroll:true});return}
 if(act==='got'||act==='miss'){if(q.options||!a.shown||a.rating)return;mark(q,a,act==='got'?'correct':'missed');questionScreen(s,'next');return}
 if(act==='previous'&&s.kind==='exam'&&s.index>0){s.index--;save();questionScreen(s,'question-text');window.scrollTo(0,0);return}
 if(act==='next'){if(s.kind==='exam'?(q.options?a.choice===null:!a.text.trim()):!a.rating)return;if(s.index===s.ids.length-1)finish(s);else{s.index++;save();questionScreen(s,'question-text');window.scrollTo(0,0)}}
});

/* Learn progress uses its own store so earlier practice rounds and notes keep their IDs. */
const vocabKey='british-literature-folio.learn.v1';
const teacherKey='british-literature-folio.teacher.v1';
function readLearnState(key,cards){
  const names=new Set(cards.map(card=>card.name));
  const groups=new Set(cards.map(card=>card.group));
  try{
    const stored=JSON.parse(localStorage.getItem(key)||'null');
    if(stored && stored.levels && typeof stored.levels==='object'){
      if(!groups.has(stored.group))stored.group='';
      const r=stored.round;
      if(r && (!Array.isArray(r.names)||!Array.isArray(r.queue)||!r.names.every(name=>names.has(name))||
        !r.queue.every(name=>r.names.includes(name))||(r.card && !r.names.includes(r.card.name))))stored.round=null;
      return stored;
    }
  }catch(e){/* The set can be studied in memory if browser storage is unavailable. */}
  return {group:'',levels:{},round:null};
}
let vocabState=readLearnState(vocabKey,terms);
let teacherState=readLearnState(teacherKey,teacher);
let learned,learnTerms,learnGroups,learnKey,roundSize,isTeacher;
function setLearnDeck(useTeacher){
  isTeacher=useTeacher;
  learned=useTeacher?teacherState:vocabState;
  learnKey=useTeacher?teacherKey:vocabKey;
  const cards=useTeacher?teacher:terms;
  learnTerms=new Map(cards.map(card=>[card.name,card]));
  learnGroups=useTeacher?teacherGroups:[...new Set(terms.map(t=>t.group))].sort();
  roundSize=useTeacher?5:7;
}
function saveLearn(){
  try{localStorage.setItem(learnKey,JSON.stringify(learned))}catch(e){storageAvailable=false;document.getElementById('savewarning').hidden=false}
}
function normalizeLearnAnswer(value){
  return norm(String(value)).replace(/[^a-z0-9]+/g,' ').trim().replace(/^(a|an|the) /,'');
}
function learnNames(t){return [t.name,...(t.aliases||[])].map(normalizeLearnAnswer)}
function learnPrompt(t){
  if(t.prompt)return t.prompt;
  const words=' '+normalizeLearnAnswer(t.definition)+' ';
  const names=learnNames(t);
  if(t.definition.length>280 || names.some(name=>words.includes(' '+name+' ')))return t.clue;
  return t.definition;
}
function progressLevel(name){return learned.levels[name]??-1}
function learnPool(){return [...learnTerms.values()].filter(t=>!learned.group||t.group===learned.group)}
function learnCounts(pool){
  const counts=[0,0,0,0];
  for(const t of pool)counts[progressLevel(t.name)+1]++;
  return counts;
}
function learnProgressPanel(pool){
  const counts=learnCounts(pool);
  return '<aside class="learn-progress"><h2>'+(isTeacher?'Review progress':'Term progress')+'</h2><p class="meta">'+esc(learned.group||'All topics')+' · '+pool.length+(isTeacher?' questions':' terms')+'</p><div class="learn-distribution" aria-hidden="true">'+counts.map((n,i)=>n?'<span class="level-'+i+'" style="width:'+100*n/pool.length+'%"></span>':'').join('')+'</div><dl>'+['New','Learning','Familiar','Mastered'].map((label,i)=>'<div><dt><i class="level-'+i+'"></i>'+label+'</dt><dd>'+counts[i]+'</dd></div>').join('')+'</dl></aside>';
}
function learnButton(action,label,style='quiet',attrs=''){
  return '<button type="button" class="btn '+style+'" data-learn="'+action+'" '+attrs+'>'+esc(label)+'</button>';
}
function makeLearnCard(round){
  const name=round.queue.shift();
  if(!name){round.card=null;return}
  const t=learnTerms.get(name);
  const type=progressLevel(name)>=1?'write':'choice';
  round.card={name,type,options:type==='choice'?shuffle([t.name,...t.distractors]):[],draft:'',response:null};
}
function startLearnRound(){
  const pool=learnPool();
  const pending=pool.filter(t=>progressLevel(t.name)!==2);
  let chosen;
  if(isTeacher){
    chosen=chooseTeacherSet(pending.length?pending:pool,roundSize);
  }else if(pending.length){
    // Return to terms already being learned before introducing more.
    const practicing=shuffle(pending.filter(t=>progressLevel(t.name)>=0));
    const unseen=shuffle(pending.filter(t=>progressLevel(t.name)<0));
    chosen=practicing.concat(unseen).slice(0,roundSize);
  }else{chosen=shuffle(pool).slice(0,roundSize)}
  const names=chosen.map(t=>t.name);
  const round={group:learned.group,names,queue:[...names],card:null,misses:{},paused:false,review:pending.length===0};
  learned.round=round;
  makeLearnCard(round);saveLearn();renderLearn(true);
}
function learnSetup(pool){
  if(isTeacher){teacherSetup(pool);return}
  const canResume=learned.round?.paused && learned.round.group===learned.group;
  const pending=pool.filter(t=>progressLevel(t.name)!==2).length;
  const n=Math.min(pending||pool.length,roundSize);
  let label=pending?'Start learning':'Review mastered terms';
  if(canResume)label='Resume round';
  main.innerHTML=head('Vocabulary practice','Learn','Recognize each term, then type it from memory. Missed terms return for another try.')+
    '<div class="learn-layout"><section class="learn-setup panel"><h2>Your study round</h2><label class="field"><strong>Topic</strong><select id="learn-group"><option value="">All topics</option>'+
    learnGroups.map(g=>'<option'+(g===learned.group?' selected':'')+'>'+esc(g)+'</option>').join('')+'</select></label>'+
    '<p class="learn-round-info">'+(canResume?'Continue your saved round of '+learned.round.names.length+' terms.':pending?'This round covers '+n+' of the '+pending+' terms left to master.':'You’ve mastered all '+pool.length+' terms in this topic. Revisit up to '+n+' with written recall.')+'</p>'+
    learnButton(canResume?'resume':'start',label,'primary')+'</section>'+learnProgressPanel(pool)+'</div><a class="learn-source-link" href="#teacher">Practice the teacher’s 25 review questions</a>';
}
function learnFeedback(card,t){
  const {correct,answer,skipped}=card.response;
  const status=correct?(card.type==='choice'?'Correct · Familiar':'Correct · Mastered'):(skipped?'Answer revealed':'Try this one again');
  if(isTeacher){
    return '<section class="feedback learn-feedback '+(correct?'correct':'missed')+'" aria-label="Answer feedback"><strong role="status">'+status+'</strong>'+
      (!correct&&answer?'<p class="tip">Your answer · '+esc(answer)+'</p>':'')+teacherAnswer(t)+
      '<details class="learn-example"><summary>Original board clue</summary><p>'+esc(t.original)+'</p></details></section>';
  }
  return '<section class="feedback learn-feedback '+(correct?'correct':'missed')+'" aria-label="Answer feedback"><strong role="status">'+status+'</strong>'+
    (!correct&&answer?'<p class="tip">Your answer · '+esc(answer)+'</p>':'')+
    '<h3>'+esc(cap(t.name))+'</h3><p class="minor">'+(t.sourceNote?'Supplemental definition':'Class definition')+'</p><p>'+esc(t.definition)+'</p>'+
    (t.sourceNote?'<p class="meta">'+esc(t.sourceNote)+'</p>':'')+
    '<details class="learn-example"><summary>See an example</summary><p>'+esc(t.example)+'</p></details></section>';
}
function learnQuestion(round,pool){
  const c=round.card,t=learnTerms.get(c.name);
  const remaining=round.queue.length+(c.response?.correct&&c.type==='write'?0:1);
  const done=round.names.length-remaining;
  const feedback=c.response;
  let controls;
  if(c.type==='choice'){
    controls='<div class="learn-choices" aria-label="Answer choices">'+c.options.map((name,i)=>{
      const isAnswer=feedback&&name===t.name,isWrong=feedback&&!feedback.correct&&name===feedback.answer;
      return '<button type="button" class="learn-choice'+(isAnswer?' is-correct':'')+(isWrong?' is-wrong':'')+'" data-learn="choose" value="'+esc(name)+'"'+(feedback?' disabled':'')+'><span class="choice-letter" aria-hidden="true">'+'ABCD'[i]+'</span>'+esc(cap(name))+'</button>'
    }).join('')+'</div>';
  }else{
    controls='<form id="learn-form"><label class="field" for="learn-answer"><strong>Your answer</strong></label><div class="learn-entry"><input type="text" id="learn-answer" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type your answer" value="'+esc(c.draft)+'"'+(feedback?' readonly':'')+'>'+
      (feedback?'':'<button class="btn primary" type="submit"'+(c.draft.trim()?'':' disabled')+'>Check answer</button>')+'</div></form>';
  }
  main.innerHTML=head(isTeacher?'Teacher review · '+t.group+' · '+t.points:'Vocabulary practice','Learn')+'<div class="learn-layout"><div><div class="qtop"><span class="meta">'+(round.review?'Review round':'This round')+'</span><b class="meta">'+done+' / '+round.names.length+' recalled</b></div><div class="track learn-track" role="progressbar" aria-label="Terms recalled in this round" aria-valuemin="0" aria-valuemax="'+round.names.length+'" aria-valuenow="'+done+'"><i style="width:'+done*100/round.names.length+'%"></i></div>'+
    '<section class="qcard learn-card"><div class="learn-stage">'+(c.type==='choice'?(isTeacher?'Choose the answer':'Choose the term'):'Written recall')+'</div><h2 id="learn-clue" tabindex="-1">'+esc(learnPrompt(t))+'</h2>'+controls+
    (feedback?learnFeedback(c,t)+'<div class="actions">'+learnButton('next',done===round.names.length?'See round results':'Continue','primary')+'</div>':'<div class="actions"><button class="textbtn" type="button" data-learn="skip">Don’t know</button></div>')+'</section>'+
    '<div class="round-bottom"><button class="textbtn" data-learn="pause">Pause round</button><span class="meta">'+(storageAvailable?'Saved in this browser':'Saved for this visit')+'</span></div></div>'+learnProgressPanel(pool)+'</div>';
}
function learnSummary(round,pool){
  const left=pool.filter(t=>progressLevel(t.name)!==2).length;
  const misses=round.names.filter(name=>round.misses[name]);
  const unit=isTeacher?'questions':'terms';
  main.innerHTML=head(isTeacher?'Teacher review':'Vocabulary practice',left?'Round complete':'Set mastered',
    left?'You recalled all '+round.names.length+' '+unit+' in this round. '+left+' more to master in this topic.':'You’ve mastered all '+pool.length+' '+unit+' in '+(learned.group||'the full set')+'.')+
    '<div class="learn-layout"><section class="panel learn-setup"><h2>Answers you recalled</h2><div class="learn-term-list">'+round.names.map(name=>'<span>'+esc(cap(name))+'</span>').join('')+'</div>'+
    (misses.length?'<p class="learn-round-info"><strong>Mastered after a retry</strong><br>'+misses.map(name=>esc(cap(name))).join(', ')+'</p>':'')+
    '<div class="actions">'+learnButton('start',left?'Start next round':'Review again','primary')+learnButton('topics',isTeacher?'Back to review board':'Choose topic')+'</div></section>'+learnProgressPanel(pool)+'</div>';
}
function renderLearn(moveFocus=false){
  const pool=learnPool(),r=learned.round;
  if(!r || r.paused || r.group!==learned.group)learnSetup(pool);
  else if(r.card)learnQuestion(r,pool);
  else learnSummary(r,pool);
  updateNav();
  if(moveFocus){
    const target=main.querySelector('[data-learn="next"]') || main.querySelector('#learn-answer:not([readonly])') || main.querySelector('#learn-clue') || main.querySelector('h1');
    if(target){if(!target.hasAttribute('tabindex')&&target.tagName==='H1')target.tabIndex=-1;target.focus({preventScroll:true})}
    if(r?.card?.response)main.querySelector('[data-learn="next"]')?.scrollIntoView({block:'nearest'});
    else window.scrollTo(0,0);
  }
}
function answerLearn(value,skipped=false){
  const r=learned.round,c=r?.card;
  if(!c || c.response || r.paused)return;
  const t=learnTerms.get(c.name);
  const correct=!skipped && (c.type==='choice'?value===t.name:
    isTeacher?teacherMatches(t,value):learnNames(t).includes(normalizeLearnAnswer(value)));
  c.response={answer:value,correct,skipped};
  if(correct){
    learned.levels[t.name]=c.type==='choice'?1:2;
    playCorrectChime();
  }else{
    learned.levels[t.name]=0;
    r.misses[t.name]=(r.misses[t.name]||0)+1;
  }
  saveLearn();renderLearn(true);
}
main.addEventListener('click',event=>{
  const btn=event.target.closest('button[data-learn]');
  if(!btn || !['teacher','learn'].includes(page[0]))return;
  const r=learned.round;
  switch(btn.dataset.learn){
    case 'start':startLearnRound();return;
    case 'resume':if(r)r.paused=false;break;
    case 'pause':if(r)r.paused=true;break;
    case 'topics':learned.round=null;break;
    case 'choose':answerLearn(btn.value);return;
    case 'skip':answerLearn('',true);return;
    case 'next':{
      const c=r?.card;
      if(!c?.response)return;
      if(!c.response.correct || c.type==='choice')r.queue.push(c.name);
      makeLearnCard(r);break;
    }
    default:return;
  }
  saveLearn();renderLearn(true);
});
main.addEventListener('submit',event=>{
  if(event.target.id!=='learn-form')return;
  event.preventDefault();
  const value=document.getElementById('learn-answer').value.trim();
  if(value)answerLearn(value);
});
main.addEventListener('input',event=>{
  if(event.target.id!=='learn-answer')return;
  const c=learned.round?.card;
  if(!c || c.response)return;
  c.draft=event.target.value;
  event.target.form.querySelector('button[type="submit"]').disabled=!c.draft.trim();
  saveLearn();
});
main.addEventListener('change',event=>{
  if(event.target.id!=='learn-group')return;
  learned.group=event.target.value;saveLearn();renderLearn();
  document.getElementById('learn-group')?.focus({preventScroll:true});
});
window.addEventListener('storage',event=>{
  if(event.key===vocabKey)vocabState=readLearnState(vocabKey,terms);
  else if(event.key===teacherKey)teacherState=readLearnState(teacherKey,teacher);
  else return;
  setLearnDeck(page[0]==='teacher');
  if(event.key===learnKey && ['teacher','learn'].includes(page[0]))renderLearn();
  if(page[0]==='home')home();
});

/* Every board item retains the teacher's wording next to the practice version. */
function teacherAnswer(card){
  return '<div class="answer-key"><p class="minor">Teacher’s answer</p><h3>'+esc(card.answer)+'</h3><p>'+esc(card.example)+'</p></div>';
}
function teacherReference(cards){
  if(!cards.length)return '';
  return '<div class="source-review"><p class="minor">From the teacher’s review</p>'+
    cards.map(card=>'<details><summary>'+esc(card.group)+' · '+card.points+' &nbsp; '+esc(card.prompt)+'</summary>'+teacherAnswer(card)+'</details>').join('')+'</div>';
}
function teacherMatches(card,value){
  const input=normalizeLearnAnswer(value);
  if(!input)return false;
  if(learnNames(card).includes(input))return true;
  const words=input.split(' ').filter(word=>!['and','or','the'].includes(word));
  if(card.id==='rhetoric-200')return words.sort().join(' ')==='ethos logos pathos';
  if(card.id==='history-400'){
    return words.filter(word=>!['ii','iii','2','3','king','queen'].includes(word)).sort().join(' ')==='mary william' &&
      !/(william (ii|2)\b|mary (iii|3)\b)/.test(input);
  }
  if(card.id==='genre-100')return words.sort().join(' ')==='legend romance';
  if(card.id==='genre-400')return words.sort().join(' ')==='elegy epigram';
  return false;
}
function chooseTeacherSet(pool,limit){
  const byLevel=shuffle(pool).sort((a,b)=>{
    const rank=card=>[2,0,1,3][progressLevel(card.name)+1];
    return rank(a)-rank(b);
  });
  const selected=[];
  for(const group of teacherGroups){
    const candidate=byLevel.find(t=>t.group===group);
    if(candidate)selected.push(candidate);
  }
  return shuffle(selected.concat(byLevel.filter(t=>!selected.includes(t))).slice(0,limit));
}
function teacherBoard(){
  return '<section class="review-board"><div class="section-head"><h2>Teacher’s review board</h2><span class="meta">Choose a clue to reveal its answer.</span></div>'+
    '<div class="board-grid">'+teacherGroups.map(group=>{
      const cards=teacher.filter(card=>card.group===group);
      return '<div class="board-column"><h3>'+esc(group)+'</h3>'+cards.map(card=>{
        const mastered=progressLevel(card.name)===2;
        return '<button type="button" data-board="'+card.id+'" class="board-number'+(mastered?' board-known':'')+'" aria-label="'+esc(group)+' '+card.points+(mastered?', mastered':'')+'">'+card.points+(mastered?'<span aria-hidden="true"> ✓</span>':'')+'</button>';
      }).join('')+'</div>';
    }).join('')+'</div></section><dialog class="board-dialog" id="board-dialog" aria-labelledby="board-label"></dialog>';
}
function showBoardCard(id){
  const card=teacher.find(item=>item.id===id);
  if(!card)return;
  const dialog=document.getElementById('board-dialog');
  dialog.innerHTML='<div class="board-tools"><p class="kicker" id="board-label">'+esc(card.group)+' · '+card.points+'</p><button aria-label="Close clue" type="button" class="close-board" data-close-board>×</button></div>'+
    '<h2 id="board-prompt">'+esc(card.original)+'</h2><button class="btn primary" data-reveal-board>Reveal answer</button>'+
    '<div id="board-answer" hidden>'+teacherAnswer(card)+(card.work?'<a class="textbtn" href="#reading/'+card.work+'">Open '+esc(works.get(card.work).title)+'</a>':'')+'</div>'+
    '<div class="board-tools board-footer"><button type="button" class="textbtn" data-close-board>Back to board</button><button type="button" class="btn quiet" data-next-clue="'+card.id+'">Next clue</button></div>';
  if(!dialog.open)dialog.showModal();
  dialog.querySelector('[data-reveal-board]').focus();
}
main.addEventListener('click',event=>{
  const btn=event.target.closest('button');
  if(!btn)return;
  if(btn.hasAttribute('data-board'))showBoardCard(btn.dataset.board);
  if(btn.hasAttribute('data-close-board'))document.getElementById('board-dialog').close();
  if(btn.hasAttribute('data-reveal-board')){
    const answer=document.getElementById('board-answer');
    answer.hidden=false;
    btn.hidden=true;
    answer.tabIndex=-1;
    answer.focus();
  }
  if(btn.hasAttribute('data-next-clue')){
    const index=teacher.findIndex(t=>t.id===btn.dataset.nextClue);
    showBoardCard(teacher[(index+1)%teacher.length].id);
  }
});
function teacherSetup(pool){
  const resume=learned.round?.paused && learned.round.group===learned.group;
  const mastered=pool.filter(card=>progressLevel(card.name)===2).length;
  const label=resume?'Resume round':mastered===pool.length?'Review again':'Start Learn';
  const message=learned.group?'Choose an answer, then type it from memory.':'Start with one question from each category. Missed answers come back for another try.';
  main.innerHTML=head('Semester 1 final','Teacher review','Practice the 25 clues from your teacher’s board, or open a point value to check a specific answer.')+
    '<div class="learn-layout teacher-setup"><section class="panel learn-setup"><h2>Learn in five-question rounds</h2><label class="field"><strong>Category</strong><select id="learn-group"><option value="">All five categories</option>'+
    teacherGroups.map(g=>'<option'+(g===learned.group?' selected':'')+'>'+esc(g)+'</option>').join('')+'</select></label>'+
    '<p class="learn-round-info">'+message+'</p><div class="actions">'+learnButton(resume?'resume':'start',label,'primary')+'<a href="#learn" class="btn quiet">Study all terms</a></div></section>'+learnProgressPanel(pool)+'</div>'+teacherBoard();
}
function teacherExamQuestions(){
  // Each category contributes a question. Rotate through unseen clues before repeats.
  return shuffle(teacherGroups.map(group=>{
    const items=bank.filter(q=>q.teacherGroup===group);
    const rank=q=>state.scores[q.id]==='missed'?0:state.scores[q.id]===undefined?1:2;
    return shuffle(items).sort((a,b)=>rank(a)-rank(b))[0];
  }));
}
function makeExam(){
  const selected=teacherExamQuestions();
  const usedWorks=new Set(selected.map(q=>q.work).filter(Boolean));
  for(const [kind,number] of Object.entries(examPlan)){
    const pool=shuffle(bank.filter(q=>q.kind===kind && !q.teacherGroup));
    const count=kind==='mc'?number-teacherGroups.length:number;
    for(let i=0;i<count;i++){
      const index=pool.findIndex(q=>q.work && !usedWorks.has(q.work));
      const [item]=pool.splice(Math.max(0,index),1);
      selected.push(item);
      if(item.work)usedWorks.add(item.work);
    }
  }
  return selected;
}

/* The same reader uses embedded editions in the offline file and one text at a time on Pages. */
const bookCache = new Map();
const embeddedBooks = document.getElementById('embedded-books');
let readerScale = 1;

try {
  const size = Number(localStorage.getItem('folio.reader.size'));
  if (size >= 0.85 && size <= 1.6) readerScale = size;
} catch {}

async function getBook(id) {
  if (bookCache.has(id)) return bookCache.get(id);
  let book;
  if (embeddedBooks) {
    book = JSON.parse(document.getElementById('book-' + id).textContent);
  } else {
    const response = await fetch('texts/' + id + '.json');
    if (!response.ok) throw new Error('Reading unavailable');
    book = await response.json();
  }
  if (book.id !== id || !book.sections?.length) throw new Error('Incomplete reading');
  bookCache.set(id, book);
  return book;
}

function readingRoom() {
  main.innerHTML = head('Literature', 'Reading room', 'Read the assigned texts, review evidence, or practice questions for a single work.') +
    '<div class="filters"><label class="field flex"><strong>Find a reading</strong><input type="search" id="reading-search" placeholder="Title, author, period, or genre" value="' +
    esc(filters.reading) + '"></label></div><div id="reading-results"></div>';
  listReadings();
}

function listReadings() {
  const hits = readings.filter(work =>
    [work.title, work.author, work.genre, work.period].some(text => norm(text).includes(norm(filters.reading)))
  );
  document.getElementById('reading-results').innerHTML =
    '<p class="meta" role="status">' + hits.length + ' of ' + readings.length + ' selections</p>' +
    '<div class="grid readgrid spaced">' + hits.map(work =>
      '<article class="book-item"><a class="readcard" href="#reading/' + work.id + '"><span class="minor">' +
      esc(work.period.split(' · ')[0]) + '</span><h3>' + esc(work.title) + '</h3><p>' + esc(work.author) +
      ' · ' + esc(work.genre) + '</p></a><div class="book-links"><a class="btn" href="#text/' + work.id +
      '">Read text</a><a href="#reading/' + work.id + '">Study guide</a></div></article>'
    ).join('') + '</div>' + (hits.length ? '' : '<p>Try a different title, period, or genre.</p>');
}

function textRoute(id, index) {
  return '#text/' + id + '/' + (index + 1);
}

function readerNavigation(view) {
  const {book,index} = view;
  const back = index ? '<a class="btn quiet" href="' + textRoute(book.id,index-1) + '">Previous section</a>' : '';
  const next = index < book.sections.length-1 ?
    '<a class="btn" href="' + textRoute(book.id,index+1) + '">Next section</a>' :
    '<a class="btn" href="#reading/' + book.id + '">Study this work</a>';
  return '<nav class="text-navigation" aria-label="Reading sections">' + back + next + '</nav>';
}

async function openReader(id, part) {
  const work = works.get(id);
  if (!work) { location.hash = 'readings'; return; }
  const request = location.hash;
  const back = '<div class="return-links"><a href="#readings">All readings</a><a href="#reading/' + id + '">Study guide</a></div>';
  main.innerHTML = back + '<p role="status" class="muted">Opening ' + esc(work.title) + '…</p>';
  let book;
  try {
    book = await getBook(id);
  } catch {
    if (request !== location.hash) return;
    main.innerHTML = back + head(work.author,work.title,'The text could not be loaded. Check your connection and try again.') +
      '<div class="actions"><button type="button" class="btn primary" id="retry-text">Try again</button>' +
      '<a class="btn" href="' + esc(work.link) + '" target="_blank" rel="noopener noreferrer">Open source</a></div>';
    document.getElementById('retry-text').addEventListener('click', () => openReader(id,part));
    return;
  }
  if (request !== location.hash) return;
  let index = Number(part)-1;
  if (!Number.isInteger(index) || !book.sections[index]) index = 0;
  const view = {book,index,query:'',matches:[],current:-1};
  const options = book.sections.map((section,i) =>
    '<option value="' + i + '"' + (i===index?' selected':'') + '>' + esc(section.title) + '</option>'
  ).join('');
  const toc = book.sections.length>1 ? '<label class="field"><strong>Section</strong><select id="section-select">' + options + '</select></label>' : '';
  main.innerHTML = '<div class="reader">' + back +
    '<header class="reader-head">' + head(work.author, work.title) +
    '<p class="edition-info">' + esc(book.scope) + ' · ' + esc(book.edition) +
    ' <a href="' + esc(book.source) + '" target="_blank" rel="noopener noreferrer">View source</a></p></header>' +
    '<div class="reader-toolbar">' + toc +
    '<form id="find-in-book" role="search"><label class="field"><strong>Find in this work</strong>' +
    '<input type="search" id="book-search" maxlength="160" placeholder="Word or phrase" autocomplete="off"></label>' +
    '<button type="submit" class="btn quiet">Find</button></form>' +
    '<div class="type-controls" role="group" aria-label="Text size">' +
    '<button type="button" class="btn quiet" data-resize="-1" aria-label="Smaller text">A−</button>' +
    '<button type="button" class="btn quiet" data-resize="1" aria-label="Larger text">A+</button></div></div>' +
    '<div class="find-controls" hidden><span role="status" id="match-count"></span>' +
    '<button type="button" data-match="-1" class="textbtn">Previous</button><button type="button" data-match="1" class="textbtn">Next</button>' +
    '<button type="button" id="clear-matches" class="textbtn">Clear</button></div>' +
    '<article id="book-page" class="book-page"></article><div id="book-nav"></div></div>';
  document.getElementById('section-select')?.addEventListener('change',event => {
    location.hash = textRoute(id,Number(event.target.value));
  });
  const search = document.getElementById('book-search');
  document.getElementById('find-in-book').addEventListener('submit', event => {
    event.preventDefault();
    const query = search.value.trim();
    if (view.query === query && view.matches.length) navigateMatch(view,1);
    else searchBook(view,query);
  });
  search.addEventListener('input', () => {
    if (!search.value && view.query) searchBook(view,'');
  });
  document.getElementById('clear-matches').addEventListener('click', () => {
    search.value = '';
    searchBook(view,'');
    search.focus();
  });
  for (const control of main.querySelectorAll('[data-match]')) {
    control.addEventListener('click', () => navigateMatch(view, Number(control.dataset.match)));
  }
  for (const control of main.querySelectorAll('[data-resize]')) {
    control.addEventListener('click', () => {
      readerScale = Math.max(0.85,Math.min(1.6,Math.round((readerScale + Number(control.dataset.resize)*0.1)*100)/100));
      try {localStorage.setItem('folio.reader.size',String(readerScale))} catch {}
      sizeBookText();
    });
  }
  renderSection(view);
}

function sizeBookText() {
  main.querySelector('.book-page').style.setProperty('--reader-scale',String(readerScale));
  main.querySelector('[data-resize="-1"]').disabled = readerScale<=0.85;
  main.querySelector('[data-resize="1"]').disabled = readerScale>=1.6;
}

function renderSection(view) {
  const {book,index} = view;
  const section = book.sections[index];
  const article = document.getElementById('book-page');
  const toc = document.getElementById('section-select');
  if (toc) toc.value = String(index);
  article.innerHTML = '';
  if (book.sections.length>1) {
    const title = document.createElement('h2');
    title.textContent = section.title;
    article.append(title);
  }
  const body = document.createElement('div');
  body.className = 'book-body ' + section.format;
  const match = view.matches[view.current];
  if (match && match.section===index) {
    const mark = document.createElement('mark');
    mark.id = 'found-text';
    mark.textContent = section.text.slice(match.start,match.end);
    body.append(section.text.slice(0,match.start),mark,section.text.slice(match.end));
  } else body.textContent = section.text;
  article.append(body);
  document.getElementById('book-nav').innerHTML = readerNavigation(view);
  sizeBookText();
}

function searchBook(view,query) {
  view.query=query;
  view.matches=[];
  view.current=-1;
  const controls=main.querySelector('.find-controls');
  controls.hidden=!query;
  if (!query) {renderSection(view);return}
  const pattern=query.split(/\s+/).map(word=>word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/[‘’']/g,"[‘’']")).join('\\s+');
  const matcher=new RegExp(pattern,'giu');
  view.book.sections.forEach((section,i)=>{
    for (const match of section.text.matchAll(matcher)){
      view.matches.push({section:i,start:match.index,end:match.index+match[0].length});
    }
  });
  for (const control of controls.querySelectorAll('[data-match]'))control.hidden=view.matches.length<2;
  if (!view.matches.length) {
    document.getElementById('match-count').textContent='No matches in this work';
    renderSection(view);
    return;
  }
  navigateMatch(view,1);
}

function navigateMatch(view,delta) {
  if(!view.matches.length)return;
  view.current=(view.current+delta+view.matches.length)%view.matches.length;
  view.index=view.matches[view.current].section;
  history.replaceState(null,'',textRoute(view.book.id,view.index));
  document.getElementById('match-count').textContent=(view.current+1)+' of '+view.matches.length+' matches';
  renderSection(view);
  document.getElementById('found-text').scrollIntoView({block:'center'});
}

render();
