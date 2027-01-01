import { config } from './config.js';
const root = document.querySelector('#app');
const modal = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const demo = !config.url && !config.publishableKey;
const money = cents => new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(cents/100);
const pad = n => String(n).padStart(2,'0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const day = (offset=0) => { const d=new Date(); d.setDate(d.getDate()+offset); return iso(d); };
const shortDay = value => new Intl.DateTimeFormat('de-DE',{day:'numeric',month:'short',...(value.slice(0,4)!==day().slice(0,4)?{year:'numeric'}:{})}).format(new Date(`${value}T12:00:00`));
const fullDay = value => new Intl.DateTimeFormat('de-DE',{day:'numeric',month:'long',year:'numeric'}).format(new Date(`${value}T12:00:00`));
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cents = raw => {
  const text=String(raw).trim();
  if(!/^\d{1,6}(?:[,.]\d{1,2})?$/.test(text)) throw Error('Gib einen Betrag mit höchstens zwei Nachkommastellen ein (z. B. 45,90).');
  const [a,b='']=text.split(/[,.]/); const result=Number(a)*100+Number(b.padEnd(2,'0'));
  if(!result) throw Error('Der Betrag muss größer als 0 sein.'); return result;
};
const amtInput = amount => `${Math.floor(amount/100)},${pad(amount%100)}`;
const uid = () => crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(Number(c)^crypto.getRandomValues(new Uint8Array(1))[0]&15>>Number(c)/4).toString(16));
const available = p => p.amount-p.fk_payments.filter(x=>x.status==='confirmed').reduce((sum,x)=>sum+x.amount,0);
const pending = p => p.fk_payments.find(x=>x.status==='pending');
const finished = p => p.cancelled || available(p)===0;
let client, generation=0, fetching=false, email='', timeout, filter='all', me=null, members=[], posts=[];
const demoPeople = [{id:'you',name:'Marvin',role:'admin',active:true},{id:'mom',name:'Mama',role:'member',active:true},{id:'dad',name:'Papa',role:'member',active:true}];
const sample = (id,title,payer,recipient,amount,offset, extra={}) => ({id,title,payer,recipient,amount,due:day(offset),created_by:payer,cancelled:false,series_id:null,fk_payments:[],...extra});
const demoPosts = [sample('p1','Autoversicherung','you','mom',24000,-3,{series_id:'sample'}),sample('p2','Amazon Prime','mom','you',4500,10,{series_id:'sample'}),sample('p3','Familieneinkauf','dad','you',3600,6,{fk_payments:[{id:'initial',status:'confirmed',amount:1200}]}),sample('p4','Streaming-Abo','you','dad',1299,21,{series_id:'sample'}),sample('p5','Kinokarten','you','dad',1800,-12,{fk_payments:[{id:'already',amount:1800,status:'confirmed'}]}),sample('p6','Blumen','mom','dad',1500,5)];
const name = id => members.find(x=>x.id===id)?.name || 'Familienmitglied';
const mine = p => p.payer===me?.id;
const direction = p => mine(p)?`Du → ${name(p.recipient)}`:`${name(p.payer)} → Du`;
const btn = (label,action,cls='subtle',more='') => `<button type="button" class="button ${cls}" data-do="${action}" ${more}>${label}</button>`;
const head = action => `<header class="top"><div class="brand"><img src="./icon.svg" alt=""><div><strong>Familienkonto</strong><small class="small muted">Wer zahlt was?</small></div></div>${action}</header>`;
const shell = (content, action='') => `<main class="shell">${head(action)}${content}</main>`;
const info = (message='') => { toast.textContent=message; clearTimeout(timeout); if(message) timeout=setTimeout(()=>toast.textContent='',4500); };
function message(error){
  if(error?.code==='P0001') return error.message;
  return 'Das hat nicht geklappt. Prüfe deine Verbindung oder lade die Übersicht neu.';
}
function show(title,body) {
  modal.setAttribute('aria-labelledby','dialog-title');
  modal.innerHTML=`<div class="stack"><div class="dialog-header"><h2 id="dialog-title">${esc(title)}</h2>${btn('Schließen','close')}</div>${body}</div>`;
  if(!modal.open) modal.showModal();
}
function render(){
  if(!me?.active) return;
  const open=posts.filter(p=>!finished(p)).sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
  const late=open.filter(p=>p.due<day()); const sum=items=>items.reduce((acc,p)=>acc+available(p),0);
  const pay=open.filter(mine), get=open.filter(p=>!mine(p));
  const tile=(items,out)=>`<div class="tile ${out?'pay':'get'}"><strong class="direction">${out?'↗ Du zahlst':'↙ Du bekommst'}</strong><strong class="sum">${money(sum(items))}</strong><span class="small muted">${items.length} ${items.length===1?'offener Posten':'offene Posten'}</span></div>`;
  const showPosts=filter==='done'?posts.filter(finished).sort((a,b)=>b.due.localeCompare(a.due)):filter==='pay'?pay:filter==='get'?get:open;
  const filters=[['all','Alle offen'],['pay','Ich zahle'],['get','Ich bekomme'],['done','Verlauf']];
  root.innerHTML=shell(`<section class="hero"><p class="label">${demo?'Interaktive Demo':'Dein Überblick'}</p><h1>Meine Zahlungen</h1><p class="muted">Hallo ${esc(me.name)}. Hier siehst du, wem du Geld schuldest und was du noch bekommst.</p></section>
    <section class="tiles" aria-label="Offene Beträge">${tile(pay,true)}${tile(get,false)}</section>
    ${late.length?`<p class="notice small"><strong>${late.length===1?'1 Posten ist':`${late.length} Posten sind`} überfällig.</strong> · ${money(sum(late))} offen</p>`:''}
    <section class="section" aria-labelledby="list-title"><div class="section-head"><h2 id="list-title">${filter==='done'?'Erledigt und storniert':'Fälligkeiten'}</h2>${btn('+ Posten','new','primary')}</div>
    <div class="filters" role="group" aria-label="Posten filtern">${filters.map(([key,text])=>btn(text,`filter:${key}`,'',`aria-pressed="${filter===key}"`)).join('')}</div>
    <div class="list">${showPosts.length?showPosts.map(card).join(''):`<p class="panel empty muted">${filter==='done'?'Hier erscheinen erledigte und stornierte Posten.':'Hier gibt es gerade keine offenen Posten.'}</p>`}</div></section>
    <footer class="bottom"><p class="small muted">${demo?'Beispieldaten · Änderungen gehen beim Neuladen verloren.':'Nur Beteiligte sehen ihre Posten. Die App überweist kein Geld.'}</p>${!demo?btn('Aktualisieren','reload'):''}</footer>`,btn('Familie','family'));
}
function card(p){
  const overdue=p.due<day()&&!finished(p);
  const state=p.cancelled?'Storniert':finished(p)?'Erledigt':pending(p)?'Gemeldet':overdue?'Überfällig':p.due===day()?'Heute fällig':'Offen';
  return `<button type="button" class="entry" data-do="detail:${esc(p.id)}"><span class="dot ${mine(p)?'':'in'}" aria-hidden="true">${mine(p)?'↗':'↙'}</span><span class="meta"><strong>${esc(p.title)}</strong><span class="small muted">${esc(direction(p))} · ${shortDay(p.due)}</span></span><span class="amount"><strong>${money(finished(p)?p.amount:available(p))}</strong><span class="status small ${overdue?'late':finished(p)&&!p.cancelled?'done':''}">${state}${overdue&&pending(p)?'<span class="sr-only">, überfällig</span>':''}</span></span></button>`;
}
function openNew(){
  const choices=members.filter(x=>x.active&&x.id!==me.id);
  if(!choices.length) return show('Neuer Posten','<p class="muted">Sobald ein weiteres aktives Familienmitglied eingerichtet ist, kannst du einen Posten anlegen.</p>');
  show('Neuer Posten',`<form class="stack" data-form="new">
    <label class="field">Richtung<select name="side"><option value="pay">Ich zahle</option><option value="get">Ich bekomme</option></select></label>
    <label class="field">Familienmitglied<select name="person">${choices.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>
    <label class="field">Wofür?<input required maxlength="80" name="title" placeholder="z. B. Autoversicherung"></label>
    <div class="split"><label class="field">Betrag in Euro<input required name="amount" inputmode="decimal" maxlength="10" placeholder="0,00"></label><label class="field">Fällig am<input required name="due" type="date" value="${day()}" min="1900-01-01" max="2099-12-31"></label></div>
    <label class="field">Wiederholung<select name="cadence"><option value="once">Einmalig</option><option value="month">Monatlich</option><option value="year">Jährlich</option></select></label>
    <div id="series-fields" hidden><label class="field">Anzahl inklusive erstem Termin<input name="count" inputmode="numeric" type="number" disabled></label><p class="small muted">Alle Termine werden gleich angelegt. Fehlt der Kalendertag, gilt der letzte Tag des Monats.</p></div>
    <p class="form-error" role="alert"></p><button class="button primary" type="submit">Posten speichern</button></form>`);
  const form=modal.querySelector('form'); form.dataset.request=uid();
  form.elements.cadence.addEventListener('change',()=>{
    const val=form.elements.cadence.value, count=form.elements.count; const yearly=val==='year';
    document.querySelector('#series-fields').hidden=val==='once'; count.disabled=val==='once'; count.min=2; count.max=yearly?10:24; count.value=yearly?3:12; count.required=!count.disabled;
  });
}
function openDetail(p){
  const request=pending(p);
  let action='';
  if(request&&!p.cancelled){
    action=`<p class="notice neutral small">${money(request.amount)} als gezahlt gemeldet. Der Betrag bleibt bis zur Bestätigung offen.</p>`;
    if(!mine(p)) action+=`<form class="stack" data-form="decide" data-id="${esc(p.id)}" data-payment="${esc(request.id)}"><p class="form-error" role="alert"></p><div class="split"><button class="button danger" type="submit" name="choice" value="no">Nicht erhalten</button><button class="button primary" type="submit" name="choice" value="yes">Eingang bestätigen</button></div></form>`;
  }else if(mine(p)&&!finished(p)){
    action=`<form class="stack" data-form="report" data-id="${esc(p.id)}" data-request="${uid()}"><label class="field">Überwiesener Betrag in Euro<input required name="amount" inputmode="decimal" maxlength="10" value="${amtInput(available(p))}"></label><p class="form-error" role="alert"></p><button class="button primary" type="submit">Zahlung melden</button></form><p class="muted small">Erst melden, wenn du das Geld tatsächlich überwiesen hast.</p>`;
  }
  if(p.created_by===me.id&&!p.cancelled&&!p.fk_payments.some(x=>x.status!=='rejected')) action+=btn('Posten stornieren',`cancel:${esc(p.id)}`,'subtle danger');
  const log=p.fk_payments.filter(x=>x.status!=='pending').map(x=>`<div class="person small"><span>${x.status==='confirmed'?'Eingang bestätigt':'Nicht erhalten'}</span><strong>${money(x.amount)}</strong></div>`).join('');
  show(p.title,`<p class="muted">${esc(direction(p))} · Fällig am ${fullDay(p.due)}${p.series_id?' · Serientermin':''}</p>
    <div class="panel"><p class="small muted">${p.cancelled?'Storniert':'Offener Rest'}</p><strong class="sum">${money(p.cancelled?p.amount:available(p))}</strong><p class="small muted">${money(p.amount)} ursprünglich</p></div>${action}${log?`<hr class="rule"><div><h2>Zahlungsverlauf</h2>${log}</div>`:''}`);
}
function openFamily(){
  const admin=me.role==='admin';
  show('Familie',`<p class="muted small">${admin?'Du kannst Zugänge von Mitgliedern sperren oder freigeben. Rollen und neue Konten richtest du in Supabase ein.':'Du siehst nur Posten, an denen du selbst beteiligt bist.'}</p>
    ${members.map(x=>`<div class="person"><span><strong>${esc(x.name)}</strong><br><span class="small muted">${x.role==='admin'?'Admin':'Mitglied'}${x.id===me.id?' · Du':''}${x.active?'':' · Gesperrt'}</span></span>${admin&&x.role==='member'&&x.id!==me.id?btn(x.active?'Sperren':'Freigeben',`member:${esc(x.id)}`):''}</div>`).join('')}
    <hr class="rule">${demo?`<label class="field">Demo-Person wechseln<select id="demo-user">${demoPeople.filter(x=>x.active).map(x=>`<option ${x.id===me.id?'selected':''} value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>`:btn('Abmelden','logout')}`);
  modal.querySelector('#demo-user')?.addEventListener('change',e=>{ modal.close(); demoLoad(e.target.value); });
}
function login(nextMessage=''){
  me=null; posts=[]; members=[];
  root.innerHTML=shell(`<section class="panel login stack"><p class="label">Privater Familienbereich</p><h1>Anmelden</h1><p class="muted">${email?'Gib den Code aus deiner E-Mail ein. Schau auch im Spamordner nach.':'Melde dich mit der E-Mail-Adresse an, die für dich eingerichtet wurde.'}</p>
    ${nextMessage?`<p class="notice neutral small">${esc(nextMessage)}</p>`:''}
    ${email?`<form class="stack" data-form="verify"><label class="field">Einmalcode für ${esc(email)}<input required name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" minlength="6" maxlength="10"></label><p class="form-error" role="alert"></p><button class="button primary" type="submit">Anmelden</button><div class="split">${btn('Code erneut anfordern','resend')}${btn('Adresse ändern','email')}</div></form>`:`<form class="stack" data-form="email"><label class="field">E-Mail-Adresse<input required name="email" type="email" autocomplete="email" maxlength="254" placeholder="name@beispiel.de"></label><p class="form-error" role="alert"></p><button class="button primary" type="submit">Einmalcode anfordern</button></form>`}</section>`);
}
function demoLoad(id=me?.id||'you'){
  me=demoPeople.find(x=>x.id===id&&x.active)||demoPeople[0]; members=demoPeople.slice();
  posts=demoPosts.filter(p=>p.payer===me.id||p.recipient===me.id); render();
}
async function load(session){
  if(!session){generation++;email='';if(modal.open)modal.close();login();return;}
  const token=++generation;
  if(me?.id!==session.user.id){me=null;members=[];posts=[];if(modal.open)modal.close();root.innerHTML=shell('<p class="panel muted" role="status">Deine Posten werden geladen …</p>');}
  try{
    const {data:people,error} = await client.from('fk_members').select('id,name,role,active').order('name');
    if(error) throw error;
    if(token!==generation)return;
    const profile=people.find(x=>x.id===session.user.id&&x.active);
    if(!profile){ me=null; posts=[]; members=[]; if(modal.open)modal.close(); root.innerHTML=shell(`<section class="panel login stack"><h1>Kein Familienzugang</h1><p class="muted">Dein Konto ist angemeldet, aber in dieser Familie nicht freigeschaltet. Wende dich an deinen Familienadmin.</p>${btn('Abmelden','logout')}</section>`);return; }
    const items=[];
    for(let page=0;;page++){
      const {data,error: dataError}=await client.from('fk_posts').select('id,title,payer,recipient,created_by,amount,due,cancelled,series_id,fk_payments(id,amount,status,created_at)').order('id').range(page*100,page*100+99);
      if(dataError) throw dataError;
      if(token!==generation)return;
      items.push(...data); if(data.length<100)break;
    }
    if(token!==generation)return;
    [me,members,posts]=[profile,people,items]; render();
  }catch(err){
    if(token!==generation)return;
    // Bei Fehlern keine alte private Ansicht stehen lassen.
    [me,members,posts]=[null,[],[]]; if(modal.open)modal.close();
    root.innerHTML=shell(`<section class="panel login stack"><h1>Laden nicht möglich</h1><p class="muted">Prüfe die Verbindung und ob das SQL-Schema im richtigen Supabase-Projekt eingerichtet ist.</p>${btn('Erneut laden','reload','primary')}${btn('Abmelden','logout')}</section>`);
  }
}
async function reload(){
  if(demo){demoLoad();return;}
  const {data,error}=await client.auth.getSession(); if(error) throw error; await load(data.session);
}
async function rpc(name,args){ const {error}=await client.rpc(name,args); if(error)throw error; }
async function sendCode(address){
  const {error}=await client.auth.signInWithOtp({email:address,options:{shouldCreateUser:false}});
  if(error&&!['otp_disabled','signup_disabled','user_not_found'].includes(error.code)) throw error;
  email=address; login('Wenn für diese Adresse ein Konto existiert, wurde ein Code angefordert.');
}
function dueOn(base,index,cadence){
  const [y,m,d]=base.split('-').map(Number), month=m-1+index*(cadence==='year'?12:1);
  const last=new Date(y,month+1,0).getDate(); return iso(new Date(y,month,Math.min(d,last)));
}
async function submit(form,input,submitter){
  if(form.dataset.form==='email') { try{await sendCode(String(input.get('email')).trim().toLowerCase());}catch(e){throw Error(e.status===429?'Bitte warte kurz, bevor du erneut einen Code anforderst.':'Der Code konnte nicht angefordert werden. Bitte versuche es erneut.');} return; }
  if(form.dataset.form==='verify'){
    const {error}=await client.auth.verifyOtp({email,token:String(input.get('code')).trim(),type:'email'});
    if(error)throw Error('Der Code ist ungültig oder abgelaufen. Prüfe ihn oder fordere einen neuen an.');
    // SIGNED_IN lädt die Ansicht.
    return;
  }
  if(form.dataset.form==='new'){
    const title=String(input.get('title')).trim(); if(!title)throw Error('Gib einen Zweck für den Posten ein.');
    const person=input.get('person'), paying=input.get('side')==='pay', cadence=input.get('cadence');
    const payer=paying?me.id:person, recipient=paying?person:me.id, amount=cents(input.get('amount')), due=input.get('due'), count=cadence==='once'?1:Number(input.get('count'));
    if(demo){for(let i=0;i<count;i++) demoPosts.push({id:uid(),title,payer,recipient,amount,due:dueOn(due,i,cadence),created_by:me.id,cancelled:false,series_id:count>1?form.dataset.request:null,fk_payments:[]});}
    else await rpc('fk_create',{req:form.dataset.request,title_arg:title,payer_arg:payer,recipient_arg:recipient,amount_arg:amount,due_arg:due,cadence_arg:cadence,count_arg:count});
    filter='all'; modal.close(); await reload(); info(count===1?'Posten gespeichert.':`${count} Termine gespeichert.`); return;
  }
  const post=posts.find(p=>p.id===form.dataset.id); if(!post)throw Error('Der Posten ist nicht verfügbar.');
  if(form.dataset.form==='report'){
    const amount=cents(input.get('amount')); if(amount>available(post))throw Error('Der Betrag ist größer als der offene Rest.');
    if(demo)post.fk_payments.push({id:form.dataset.request,status:'pending',amount}); else await rpc('fk_report',{post_arg:post.id,req:form.dataset.request,amount_arg:amount});
    modal.close(); await reload(); info('Zahlung gemeldet.');
  }else if(form.dataset.form==='decide'){
    if(!submitter)return;
    const ok=submitter.value==='yes';
    if(demo)pending(post).status=ok?'confirmed':'rejected'; else await rpc('fk_decide',{post_arg:post.id,payment_arg:form.dataset.payment,ok});
    modal.close(); await reload(); info(ok?'Eingang bestätigt.':'Als nicht erhalten markiert.');
  }
}
document.addEventListener('submit',async e=>{
  const form=e.target; if(!form.dataset.form)return; e.preventDefault(); if(fetching)return;
  const data=new FormData(form), buttons=[...form.querySelectorAll('button')];
  const errorBox=form.querySelector('.form-error'); errorBox.textContent='';
  fetching=true; buttons.forEach(b=>b.disabled=true);
  try{await submit(form,data,e.submitter);}catch(err){errorBox.textContent=err instanceof Error?err.message:message(err);}
  finally{fetching=false;buttons.forEach(b=>b.disabled=false);}
});
document.addEventListener('click',async e=>{
  const button=e.target.closest('button[data-do]'); if(!button)return;
  const [action,id]=button.dataset.do.split(':');
  if(action==='close'){modal.close();return;}
  if(fetching)return;
  if(action==='filter'){filter=id;render();root.querySelector(`[data-do="filter:${id}"]`)?.focus();return;}
  if(action==='new')return openNew();
  if(action==='family')return openFamily();
  if(action==='detail'){const item=posts.find(x=>x.id===id);if(item)openDetail(item);return;}
  if(action==='email'){email='';login();return;}
  fetching=true; button.disabled=true;
  try{
    if(action==='reload')await reload();
    if(action==='logout'){const {error}=await client.auth.signOut({scope:'local'});if(error)throw error;}
    if(action==='resend')await sendCode(email);
    if(action==='cancel'){
      const p=posts.find(x=>x.id===id); if(!p||!window.confirm(`„${p.title}“ stornieren? Bei einer Serie betrifft das nur diesen Termin.`))return;
      if(demo)p.cancelled=true;else await rpc('fk_cancel',{post_arg:id});modal.close();await reload();info('Posten storniert.');
    }
    if(action==='member'){
      const x=members.find(x=>x.id===id); if(!x||!window.confirm(`${x.name}: Zugang ${x.active?'sperren':'freigeben'}?`))return;
      if(demo)x.active=!x.active;else await rpc('fk_set_member',{target:id,enabled:!x.active});modal.close();await reload();info('Zugang aktualisiert.');
    }
  }catch(error){info(action==='resend'&&error.status===429?'Warte kurz, bevor du noch einen Code anforderst.':message(error));}
  finally{fetching=false;button.disabled=false;}
});
if(demo)demoLoad();
else {
  try{
    if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(config.url)||!/^sb_publishable_[\w-]+$/.test(config.publishableKey))throw Error('Config');
    const {createClient}=await import('./vendor/supabase.mjs');
    client=createClient(config.url,config.publishableKey,{
      db:{schema:'familienkonto'},
      auth:{detectSessionInUrl:false,storageKey:`familienkonto-${new URL(config.url).host}-auth-v1`}
    });
    client.auth.onAuthStateChange((event,session)=>{
      if(event==='INITIAL_SESSION'||event==='SIGNED_OUT'||(event==='SIGNED_IN'&&session?.user.id!==me?.id))setTimeout(()=>load(session),0);
    });
  }catch{
    root.innerHTML=shell(`<section class="panel login stack"><h1>Einrichtung fehlt</h1><p class="muted">Prüfe Projektdaten in <code>config.js</code> und führe <code>npm run vendor</code> aus. Die genauen Schritte stehen in der README.</p></section>`);
  }
}
