(() => {
'use strict';
const $=s=>document.querySelector(s), book=$('#book');
const read=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}};
const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const uid=()=>crypto.randomUUID?.()||`${Date.now()}-${Math.random().toString(16).slice(2)}`;
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const defaults=[{id:'lira',name:'Лира',color:'#b68af4'},{id:'kaz',name:'Каз Депович',color:'#ef7777'},{id:'grigory',name:'Григорий',color:'#78c291'}];
let readers=read('ledger-readers',defaults), reader=null, ink=false, activeStroke=null, peerStates=new Map(), drawing=[], frame=0;
if(!Array.isArray(readers)||!readers.length)readers=defaults;
const clientId=uid();
let sync={...window.LEDGER_CONFIG,...read('ledger-sync',{})}, selectedHour=12, clockSequence=[], bloodUntil=Number(read('ledger-blood-until',0)), cooldownUntil=Number(read('ledger-blood-cooldown',0));
let channel=null;try{if(typeof BroadcastChannel!=='undefined')channel=new BroadcastChannel('lower-watch-presence-v3')}catch{}
window.ledgerClockUnlocked=Boolean(read('ledger-clock-unlocked',false));
let clockDrag=false, networkBusy=false,lastPost=0,lastPaint=0;

function showReaders(){
 $('#reader-options').innerHTML=readers.map(r=>`<button type="button" class="reader-choice" data-reader="${escape(r.id)}"><span style="background:${escape(r.color)}"></span>${escape(r.name)}</button>`).join('');
 $('#reader-dialog').showModal();
}
function chooseReader(id){reader=readers.find(r=>r.id===id);if(!reader)return;save('ledger-last-reader',id);$('#reader-button').textContent=reader.name;$('#reader-button').style.color=reader.color;$('#reader-dialog').close();setupDrawing();broadcast();}
$('#reader-options').onclick=e=>{const b=e.target.closest('[data-reader]');if(b)chooseReader(b.dataset.reader)};
$('#reader-button').onclick=showReaders;
$('#reader-dialog').addEventListener('cancel',e=>{if(!reader)e.preventDefault()});
$('#create-reader').onclick=()=>{const name=$('#reader-name').value.trim();if(!name){$('#reader-error').textContent='Напишите имя читателя.';return;}const exists=readers.find(r=>r.name.toLocaleLowerCase()===name.toLocaleLowerCase());if(exists){chooseReader(exists.id);return;}const colors=['#ddaf6b','#71b9d1','#d18db7','#aabf72'];const r={id:uid(),name,color:colors[(readers.length-3)%colors.length]};readers.push(r);save('ledger-readers',readers);chooseReader(r.id);};
$('#reader-name').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#create-reader').click()}});

// ---- Presence: normalized positions are relative to one leaf, not viewport. ----
function position(){const s=window.Ledger.state();for(const [side,leaf]of [...book.querySelectorAll('.spread > .leaf')].entries()){const r=leaf.getBoundingClientRect();if(s.pointer.x>=r.left&&s.pointer.x<=r.right&&s.pointer.y>=r.top&&s.pointer.y<=r.bottom)return {side,x:(s.pointer.x-r.left)/r.width,y:(s.pointer.y-r.top)/r.height};}return {side:-1,x:0,y:0};}
function ownState(){if(!reader)return null;const s=window.Ledger.state();return {id:clientId,reader:reader.name,color:reader.color,page:s.report.id,title:s.report.title,position:position(),torch:s.dark&&s.torch,seen:Date.now()};}
function acceptPeer(v){if(!v||v.id===clientId||typeof v.id!=='string'||typeof v.reader!=='string'||!/^#[\da-f]{6}$/i.test(v.color||''))return;if(!v.position||!Number.isFinite(v.position.x)||!Number.isFinite(v.position.y))return;peerStates.set(v.id,{...v,reader:v.reader.slice(0,36),seen:Date.now()});}
channel?.addEventListener('message',e=>{if(e.data.room===sync.room){acceptPeer(e.data.state);paintPresence()}});
function broadcast(){const s=ownState();if(!s)return;channel?.postMessage({room:sync.room,state:s});}
function peerPoint(p){const leaf=book.querySelectorAll('.spread > .leaf')[p.position.side];if(!leaf)return null;const b=leaf.getBoundingClientRect();return {x:b.left+Math.max(0,Math.min(1,p.position.x))*b.width,y:b.top+Math.max(0,Math.min(1,p.position.y))*b.height};}
function paintPresence(){
 const now=Date.now();for(const[id,p]of peerStates)if(now-p.seen>10000)peerStates.delete(id);
 const s=window.Ledger.state(), peers=[...peerStates.values()];
 $('#presence-list').innerHTML=peers.map(p=>`<span class="peer-badge" style="--peer:${p.color}"><i></i>${escape(p.reader)} · ${escape(p.title||p.page)}</span>`).join('');
 $('#remote-cursors').innerHTML=peers.filter(p=>p.page===s.report.id&&p.position.side>=0).map(p=>{const pt=peerPoint(p);return pt?`<div class="remote-pointer" style="left:${pt.x}px;top:${pt.y}px;--peer:${p.color}"><span class="pointer-tip">◆</span><span>${escape(p.reader)}${p.torch?' · огонь':''}</span></div>`:''}).join('');
 applyBeams();
}
function applyBeams(){
 const s=window.Ledger.state();const lights=[];
 if(s.dark&&s.torch&&s.pointer.x>=0)lights.push({x:s.pointer.x,y:s.pointer.y});
 if(s.dark)for(const p of peerStates.values())if(p.torch&&p.page===s.report.id&&p.position.side>=0){const pt=peerPoint(p);if(pt)lights.push(pt);}
 document.body.classList.toggle('shared-light',s.dark&&lights.length>0);
 book.querySelectorAll('.torch-copy,.secret-manuscript,.hidden-note,.ink-layer').forEach(el=>{const b=el.getBoundingClientRect();const mask=lights.length?lights.map(pt=>`radial-gradient(circle 185px at ${pt.x-b.left}px ${pt.y-b.top}px, #000 0%, #000 40%, #000b 65%, transparent 100%)`).join(','):'linear-gradient(transparent,transparent)';el.style.maskImage=mask;el.style.webkitMaskImage=mask;el.style.maskComposite='add';});
}
async function poll(){
 if(!reader||networkBusy||!sync.serverUrl)return;networkBusy=true;
 try{const response=await fetch(sync.serverUrl.replace(/\/$/,'')+'/api/presence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({room:sync.room,state:ownState()}),signal:AbortSignal.timeout(4500)});if(!response.ok)throw Error('HTTP '+response.status);const data=await response.json();for(const p of data.peers||[])acceptPeer(p);$('#presence-status').textContent='Общая комната · подключено';paintPresence();}
 catch{$('#presence-status').textContent='Сервер недоступен · личная копия';}
 finally{networkBusy=false;}
}
$('#sync-settings').onclick=()=>{$('#server-url').value=sync.serverUrl||'';$('#room-name').value=sync.room||'lower-watch';$('#sync-dialog').showModal()};
$('#sync-close').onclick=()=>$('#sync-dialog').close();
$('#sync-save').onclick=()=>{let url=$('#server-url').value.trim(),room=$('#room-name').value.trim();if(!room){$('#sync-error').textContent='Задайте имя общей комнаты.';return;}if(url){try{const u=new URL(url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw Error();if(location.protocol==='https:'&&u.protocol!=='https:')throw Error();url=u.origin;}catch{$('#sync-error').textContent='Нужен адрес сервера HTTPS (для локальной проверки допустим HTTP).';return;}}sync={serverUrl:url,room:room.slice(0,60)};save('ledger-sync',sync);peerStates.clear();$('#sync-dialog').close();$('#presence-status').textContent=url?'Подключение…':'Между вкладками · без сервера';broadcast();poll();};

// ---- Clock gate. Drag the hand or select an hour, then confirm on its axis. ----
function setupClock(){const mount=book.querySelector('.clock-mount');if(!mount)return;selectedHour=12;clockSequence=[];const dial=mount.querySelector('.clock-dial');
 const rotate=n=>{selectedHour=n;dial.style.setProperty('--hand-angle',(n*30)+'deg');mount.querySelector('.hour-range').value=n;dial.setAttribute('aria-label',`Часовая стрелка: ${n}`);};
 mount.querySelectorAll('[data-hour]').forEach(b=>b.onclick=()=>rotate(Number(b.dataset.hour)));
 mount.querySelector('.hour-range').oninput=e=>rotate(Number(e.target.value));
 const point=e=>{const b=dial.getBoundingClientRect(),a=Math.atan2(e.clientX-b.left-b.width/2,-(e.clientY-b.top-b.height/2));rotate(((Math.round(a/(Math.PI/6))+12)%12)||12);};
 dial.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;clockDrag=true;dial.setPointerCapture(e.pointerId);point(e)});
 dial.addEventListener('pointermove',e=>{if(clockDrag)point(e)});dial.addEventListener('pointerup',()=>clockDrag=false);
 mount.querySelector('.clock-confirm').onclick=()=>{const code=[3,9,12];if(window.ledgerClockUnlocked)return;clockSequence.push(selectedHour);const ok=clockSequence.every((v,i)=>v===code[i]);const status=mount.querySelector('.clock-status');if(!ok){clockSequence=[];status.textContent='Неверный знак. Последовательность сброшена.';dial.classList.remove('clock-error');void dial.offsetWidth;dial.classList.add('clock-error');return;}status.textContent=`Принято знаков: ${clockSequence.length} из 3`;if(clockSequence.length===3){window.ledgerClockUnlocked=true;save('ledger-clock-unlocked',true);mount.classList.add('lock-opening');status.textContent='Замок рассыпается. Последняя тетрадь открыта.';setTimeout(()=>{if(book.contains(mount)){mount.querySelector('.lock-shackle').hidden=true;const link=book.querySelector('.unlock-destination');if(link)link.hidden=false;if(window.Ledger.state().report.kind!=='lock')window.Ledger.rerender();}},850);}};
 rotate(12);if(window.ledgerClockUnlocked){mount.querySelector('.clock-status').textContent='Замок уже открыт.';book.querySelector('.unlock-destination').hidden=false;mount.querySelector('.lock-shackle').hidden=true;}
}

// ---- Ink: normalized independent left/right canvases and stroke undo. ----
let resizeObserver;
const drawingKey=()=>`ledger-ink-${reader?.id||'none'}-${window.Ledger.state().report.id}`;
function updateUndo(){$('#undo-ink').disabled=!drawing.length;}
function redraw(){for(const canvas of book.querySelectorAll('.ink-layer')){const b=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.max(1,Math.round(b.width*dpr));canvas.height=Math.max(1,Math.round(b.height*dpr));const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=reader?.color||'#40281a';ctx.fillStyle=ctx.strokeStyle;ctx.lineWidth=2.5;for(const stroke of drawing.filter(s=>s.side===Number(canvas.dataset.side))){if(stroke.points.length===1){const p=stroke.points[0];ctx.beginPath();ctx.arc(p.x*b.width,p.y*b.height,1.4,0,Math.PI*2);ctx.fill();}else{ctx.beginPath();stroke.points.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](p.x*b.width,p.y*b.height));ctx.stroke();}}}updateUndo();applyBeams();}
function setupDrawing(){resizeObserver?.disconnect();book.querySelectorAll('.ink-layer').forEach(c=>c.remove());drawing=reader?read(drawingKey(),[]):[];if(!Array.isArray(drawing))drawing=[];activeStroke=null;
 [...book.querySelectorAll('.spread > .leaf')].forEach((leaf,side)=>{const canvas=document.createElement('canvas');canvas.className='ink-layer';canvas.dataset.side=side;canvas.setAttribute('aria-label','Поле для рисунков пером');leaf.append(canvas);
 const point=e=>{const b=canvas.getBoundingClientRect();return{x:Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),y:Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))}};
 canvas.onpointerdown=e=>{if(!ink||!reader||e.button!==0)return;e.preventDefault();canvas.setPointerCapture(e.pointerId);activeStroke={side,points:[point(e)]};drawing.push(activeStroke);redraw()};
 canvas.onpointermove=e=>{if(!activeStroke||activeStroke.side!==side||!canvas.hasPointerCapture(e.pointerId))return;activeStroke.points.push(point(e));if(activeStroke.points.length>8000)activeStroke.points=activeStroke.points.filter((_,i)=>i%2===0);redraw()};
 const finish=()=>{if(activeStroke){activeStroke=null;save(drawingKey(),drawing);updateUndo()}};canvas.onpointerup=finish;canvas.onpointercancel=finish;
 });
 resizeObserver=new ResizeObserver(()=>redraw());book.querySelectorAll('.spread > .leaf').forEach(e=>resizeObserver.observe(e));redraw();
}
function undo(){if(!reader||!drawing.length)return;drawing.pop();activeStroke=null;save(drawingKey(),drawing);redraw()}
$('#undo-ink').onclick=undo;
$('#ink-toggle').onclick=()=>{ink=!ink;window.ledgerInkMode=ink;document.body.classList.toggle('ink-mode',ink);$('#ink-toggle').setAttribute('aria-pressed',String(ink));$('#ink-toggle').textContent=ink?'Убрать перо':'Перо и чернила';};
document.addEventListener('keydown',e=>{if(ink&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!/INPUT|TEXTAREA/.test(e.target.tagName)){e.preventDefault();undo()}});

// ---- Blood payment is a game effect, local to the reader. ----
let nameTimer = null;
let nameExposure = null;
let revealedBloodUntil = 0;

function showMasterBlackout() {
 const blackout = document.createElement('div');
 blackout.className = 'master-blackout';
 blackout.setAttribute('aria-hidden', 'true');
 const eyes = new Image();
 eyes.src = 'assets/watching-eyes.png';
 eyes.alt = '';
 blackout.append(eyes);
 document.body.append(blackout);
 setTimeout(() => {
  try {
   window.alert('Узнав истинное имя демона, вы обрекаете себя на участь страшнее смерти.');
  } finally {
   blackout.remove();
  }
 }, 3200);
}

function updateTrueName(active) {
 const name = book.querySelector('[data-true-name]');
 if (name) name.hidden = !active;
 const eligible = name && active && !document.hidden && reader && revealedBloodUntil !== bloodUntil;
 if (!eligible || (nameExposure && nameExposure !== name)) {
  clearTimeout(nameTimer);
  nameTimer = null;
  nameExposure = null;
 }
 if (!eligible || nameTimer !== null) return;
 nameExposure = name;
 const paidUntil = bloodUntil;
 nameTimer = setTimeout(() => {
  nameTimer = null;
  nameExposure = null;
  if (!book.contains(name) || name.hidden || document.hidden || Date.now() >= paidUntil || bloodUntil !== paidUntil) return;
  revealedBloodUntil = paidUntil;
  showMasterBlackout();
 }, 5000);
}

document.addEventListener('visibilitychange', () => updateTrueName(Date.now() < bloodUntil));

function d6(){const x=new Uint32Array(1);do{crypto.getRandomValues(x)}while(x[0]>=4294967292);return x[0]%6+1;}
function bloodTick(){const now=Date.now(),active=now<bloodUntil;document.body.classList.toggle('blood-active',active);$('#blood-button').disabled=now<cooldownUntil||!reader;const remain=Math.max(0,Math.ceil((bloodUntil-now)/1000));$('#blood-timer').textContent=active?`Чернила видимы: ${remain} сек.`:now<cooldownUntil?`До новой оплаты: ${Math.ceil((cooldownUntil-now)/1000)} сек.`:'';updateTrueName(active);}
$('#blood-button').onclick=()=>{if(Date.now()<cooldownUntil)return;$('#blood-dialog').showModal()};
$('#blood-cancel').onclick=()=>$('#blood-dialog').close();
$('#blood-confirm').onclick=()=>{if(Date.now()<cooldownUntil){$('#blood-dialog').close();return;}const roll=d6(),now=Date.now();bloodUntil=now+20000;cooldownUntil=now+20000;save('ledger-blood-until',bloodUntil);save('ledger-blood-cooldown',cooldownUntil);$('#blood-dialog').close();$('#payment-result').textContent=`${reader.name}: потеря ${roll} ПЗ (1d6). Отметьте у персонажа.`;bloodTick();};
const payment=document.createElement('span');payment.id='payment-result';payment.setAttribute('role','status');$('.tool-shelf').append(payment);

function onRender(){setupClock();setupDrawing();paintPresence();broadcast();bloodTick();}
window.addEventListener('ledger:render',onRender);window.addEventListener('ledger:light',()=>{applyBeams();});
document.addEventListener('pointermove',()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;applyBeams();const now=Date.now();if(now-lastPost>100){broadcast();lastPost=now;}})},{passive:true});
window.addEventListener('scroll',paintPresence,{passive:true});window.addEventListener('resize',paintPresence);
setInterval(()=>{bloodTick();if(reader){broadcast();poll();if(Date.now()-lastPaint>1000){paintPresence();lastPaint=Date.now();}}},350);
window.addEventListener('pagehide',()=>channel?.close());
window.Ledger.rerender();showReaders();
})();
