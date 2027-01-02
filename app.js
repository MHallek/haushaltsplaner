import { config } from './config.js';
let fkQrEncoder;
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
let fkDrafts = []; const demoDrafts = [];
const demoPeople = [{id:'you',name:'Marvin',role:'admin',active:true},{id:'mom',name:'Mama',role:'member',active:true},{id:'dad',name:'Papa',role:'member',active:true}];
const sample = (id,title,payer,recipient,amount,offset, extra={}) => ({id,title,payer,recipient,amount,due:day(offset),created_by:payer,cancelled:false,series_id:null,fk_payments:[],...extra});
const demoPosts = [sample('p1','Autoversicherung','you','mom',24000,-3,{series_id:'sample'}),sample('p2','Amazon Prime','mom','you',4500,10,{series_id:'sample'}),sample('p3','Gemeinsamer Einkauf','dad','you',3600,6,{fk_payments:[{id:'initial',status:'confirmed',amount:1200}]}),sample('p4','Streaming-Abo','you','dad',1299,21,{series_id:'sample'}),sample('p5','Kinokarten','you','dad',1800,-12,{fk_payments:[{id:'already',amount:1800,status:'confirmed'}]}),sample('p6','Blumen','mom','dad',1500,5)];
const name = id => members.find(x=>x.id===id)?.name || 'Gruppenmitglied';
const mine = p => p.payer===me?.id;
const direction = p => mine(p)?`Du → ${name(p.recipient)}`:`${name(p.payer)} → Du`;
const btn = (label,action,cls='subtle',more='') => `<button type="button" class="button ${cls}" data-do="${action}" ${more}>${label}</button>`;
const svg = body => `<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const personIcon = svg('<circle cx="12" cy="8" r="3.4"/><path d="M5 20v-1.5a7 7 0 0 1 14 0V20"/>');
const closeIcon = svg('<path d="m6 6 12 12M18 6 6 18"/>');
let familyName=demo?'Beispielgruppe':undefined, accountEmail='', familyId=null, families=[];
let inviteToken=readInvitation();
function clearMailCallback(){
  const part=new URLSearchParams(location.hash.slice(1));
  // Supabase bestätigt den Link serverseitig. Die App übernimmt keine Sitzung aus dem Link.
  if(part.get('type')==='email_change'||part.has('access_token')||part.has('refresh_token')||part.has('error_code')){
    history.replaceState(history.state,'',location.pathname+location.search);
  }
}
clearMailCallback();
window.addEventListener('hashchange',()=>{
  const token=readInvitation();
  if(token&&!demo){inviteToken=token;if(client)reload().catch(error=>info(message(error)));}
});
const head = action => fkSpaceHead(action);

const shell = (content, action='') => `<main class="shell">${head(action)}${content}</main>`;
const info = (message='') => { toast.textContent=message; clearTimeout(timeout); if(message) timeout=setTimeout(()=>toast.textContent='',4500); };
function message(error){
  if(error?.code==='P0001') return fkUiCopy(error.message);
  return 'Das hat nicht geklappt. Prüfe deine Verbindung oder lade die Übersicht neu.';
}
function show(title,body,{variant='',leading='',headerActions='',afterBack='',back='close'}={}) {
  modal.dataset.view=variant;
  modal.setAttribute('aria-labelledby','dialog-title');
  modal.innerHTML=`<div class="stack"><div class="dialog-header">${leading||`<h2 id="dialog-title" tabindex="-1">${esc(title)}</h2>`}<div class="fk-dialog-actions">${headerActions}${btn(svg('<path d="M19 12H5m7-7-7 7 7 7"/>'),'fk-back:'+back,'subtle fk-icon-button','aria-label="Zurück" title="Zurück"')}${afterBack}${btn(closeIcon,'close','subtle fk-icon-button','aria-label="Schließen"')}</div></div>${body}</div>`;
  modal.scrollTop=0;
  if(!modal.open) modal.showModal();
  else modal.querySelector('#dialog-title')?.focus();
fkEnhanceContactDialog();
  if(!demo && fkContactActor && !inviteToken){
    const create=modal.querySelector('form[data-form="family-create"]');
    if(create && !create.elements.namedItem('group_type'))create.querySelector('.form-error').before(fkGroupKindField());
    if(variant==='account' && fkContactSolo && me?.active && !modal.querySelector('[data-do="fk-solo-book"]')){
      const area=modal.querySelector('.fk-account-actions');
      if(area)area.insertAdjacentHTML('beforeend',settingsRow('Private Personen verwalten','','fk-solo-book'));
    }
  }
  fkMarkRequiredLabels(modal);
}
// Ein Klick zählt nur, wenn er außerhalb beginnt und endet (auch auf Mobilgeräten).
// Familienkonto: Navigation und schlankes Admin-Menue
function fkMayLeaveDialog(){
  if(fetching || replacingPage || modal.querySelector(
    '[data-fk-admin] button[data-command]:disabled, [data-fk-admin] button[type="submit"]:disabled, #fk-admin-mail button:disabled'
  )) return false;
  const dirty = [...modal.querySelectorAll('form input, form select, form textarea, [data-fk-bulk-view] textarea')].some(el => {
    if(el.disabled || el.readOnly || ['hidden','button','submit'].includes(el.type)) return false;
    if(el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
    if(el.tagName === 'SELECT') {
      const initial = [...el.options].filter(o => o.defaultSelected).at(-1) || el.options[0];
      return el.value !== (initial?.value ?? '');
    }
    return el.value !== el.defaultValue;
  });
  return !(dirty || modal.querySelector('form[data-fk-file-selected]')) || window.confirm('Ungespeicherte Eingaben verwerfen?');
}

function outsideDialog(e){
  if(e.target!==modal)return false;
  const rect=modal.getBoundingClientRect();
  return e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom;
}
let startedOnBackdrop=false;
modal.addEventListener('pointerdown',e=>{startedOnBackdrop=e.isPrimary&&e.button===0&&outsideDialog(e);});
modal.addEventListener('pointercancel',()=>{startedOnBackdrop=false;});
modal.addEventListener('click',e=>{
  const dismiss=startedOnBackdrop&&outsideDialog(e);
  startedOnBackdrop=false;
  if(dismiss&&modal.open&&fkMayLeaveDialog())modal.close();
});
modal.addEventListener('cancel',e=>{if(!fkMayLeaveDialog())e.preventDefault();});
modal.addEventListener('close',()=>{
  startedOnBackdrop=false;
  if(!modal.open)modal.replaceChildren();
});
// Familienkonto: Zahlungswerkzeuge
let fkPerson = '';
const fkOther = p => mine(p) ? p.recipient : p.payer;
const fkTotal = rows => rows.reduce((sum,p) => sum + available(p), 0);
const fkBerlinDay = () => new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'
}).format(new Date());
const fkTools = (command, id, data) => familyData('fk_payment_tools', {
  command_arg:command,family_arg:familyId,id_arg:id,data_arg:data
});

// Familienkonto: kompakte Zahlungsansicht
// Familienkonto: kompakte Zahlungsicons
function fkActionIcon(kind, action, label){
  const paths = {
    pay:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18m-14 5h3"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    cancel:'<circle cx="12" cy="12" r="9"/><path d="m8 8 8 8"/>'
  };
  return btn(svg(paths[kind]), action, 'subtle fk-icon-button fk-action-' + kind,
    'aria-label="' + esc(label) + '" title="' + esc(label) + '"' +
    (kind === 'cancel' ? '' : ' aria-haspopup="dialog"'));
}

function fkPayableTo(recipient) {
    if (!me?.active || !members.some(m => m.id === recipient && m.active && m.id !== me.id)) return [];
    return posts
      .filter(p => mine(p) && p.recipient === recipient && !finished(p) && !pending(p) && available(p) > 0)
      .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
  }

function render() {
  if(fkContactSolo && !inviteToken){void fkRenderSolo();return;}
    if (!me?.active) return;

    const people = members.filter(m => m.id !== me.id && (m.active || posts.some(p => fkOther(p) === m.id)));
    if (!fkPerson.startsWith('contact:') && !people.some(m => m.id === fkPerson)) fkPerson = '';
    const single = people.length === 1 ? people[0] : null;
    const selected = fkPerson || single?.id || '';
    const own = posts.filter(p => !selected || fkOther(p) === selected);
    const sorted = own.filter(p => !finished(p))
      .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
    const waiting = sorted.filter(p => pending(p));
    const individualWaiting = waiting.filter(p => !pending(p)?.bulk_id);
    const open = sorted.filter(p => !pending(p));
    const today = fkBerlinDay();
    const late = open.filter(p => p.due < today);
    const pay = open.filter(mine);
    const get = open.filter(p => !mine(p));
    const payable = !demo && selected ? fkPayableTo(selected).filter(p => p.due <= today) : [];

    const tile = (rows, out) => `<div class="tile ${out?'pay':'get'}">
      <div class="fk-tile-heading"><strong class="direction">${out?'↗ Du zahlst':'↙ Du bekommst'}</strong>${out && payable.length ? fkActionIcon('pay', `fk-person-pay:${esc(selected)}`, 'Zahlungen öffnen') : ''}</div>
      <strong class="sum">${money(fkTotal(rows))}</strong>
      <span class="small muted">${rows.length} ${rows.length===1?'fälliger Posten':'fällige Posten'}</span>
    </div>`;
    const filters = [
      ['all','Offen'], ['late','Überfällig'], ['soon','30 Tage'],
      ['pay','Ausgang'], ['get','Eingang'], ['done','Verlauf']
    ];
    const view = filter === 'done' ? own.filter(finished).sort((a,b) => b.due.localeCompare(a.due)) :
      filter === 'late' ? late : filter === 'soon' ? open.filter(p => p.due >= today && p.due <= day(29)) :
      filter === 'pay' ? pay : filter === 'get' ? get : open;

    const personControl=`<label class="field fk-compact-person"><span class="sr-only">Nach Person filtern</span>
        <select data-fk-person><option value="">${esc(single?.name||'Alle')}</option>${people.map(m=>
          `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></label>`;


    root.innerHTML = shell(`<h1 class="sr-only">Zahlungsübersicht</h1>
      <section class="tiles" aria-label="Offene Beträge" data-fk-group-shared>${tile(pay.filter(p => p.due <= today),true)}${tile(get.filter(p => p.due <= today),false)}</section>
      ${late.length ? `<p class="small fk-late-count">${late.length} überfällig · ${money(fkTotal(late))} offen</p>` : ''}
      <section class="section" aria-label="${filter==='done'?'Erledigt und storniert':'Zahlungsposten'}">
        <div class="fk-post-toolbar fk-compact-actions">
          ${personControl}<span data-fk-group-add hidden></span>
          <label class="field fk-compact-filter">
            <span class="sr-only">Posten filtern</span>
            <select data-fk-filter>${filters.map(([key,text]) =>
              `<option value="${key}" ${filter===key?'selected':''}>${text}</option>`).join('')}</select>
          </label>
          ${btn('+ Posten','fk-new-menu','primary','aria-haspopup="dialog"')}
        </div>
        <div class="list" ${selected.startsWith('contact:')?'hidden':''}>${view.length?fkOverviewCards(view,today):'<p class="panel empty muted">Keine passenden Posten.</p>'}</div>
      </section>
      ${fkBulkCards(posts.filter(p => pending(p)?.bulk_id))}
      ${individualWaiting.length && filter!=='done' ? `<section class="section" aria-label="Wartet auf Bestätigung">
        <div class="section-head"><h2>Wartet auf Bestätigung</h2></div>
        <div class="list">${individualWaiting.map(card).join('')}</div>
      </section>` : ''}
      ${!selected || single ? fkDraftSection() : ''}
      <section class="section" data-fk-family-contact-posts></section>
      ${demo?'<footer class="small muted fk-dash-footer">Beispieldaten · Änderungen gehen beim Neuladen verloren.</footer>':''}`,
      btn(personIcon,'account','subtle fk-icon-button','aria-label="Konto und Einstellungen" aria-haspopup="dialog"'));

    fkAddGroupToolbar();
    fkContactFamilyPosts(root.querySelector('[data-fk-family-contact-posts]'));
    const postSelect = root.querySelector('[data-fk-filter]');
    postSelect.addEventListener('change', () => {
      filter = postSelect.value;
      render();
      root.querySelector('[data-fk-filter]')?.focus({preventScroll:true});
    });
    const personSelect = root.querySelector('[data-fk-person]');
    if (personSelect) {
      personSelect.value = fkPerson;
      personSelect.addEventListener('change', () => {
        fkPerson = personSelect.value;
        render();
        root.querySelector('[data-fk-person]')?.focus({preventScroll:true});
      });
    }
  }

// Familienkonto: fällige Summen und Sammelzahlung

// Familienkonto: Verrechnung in der Postenauswahl
function fkOffsetRpc(ctx,command,id,extra={}) {
  return fkInviteDeadline(familyData('fk_bulk_offset',{
    command_arg:command, family_arg:ctx.group, id_arg:id, ...extra
  }),12000,'FK-BULK');
}

// Familienkonto: Zahlungsauswahl nebeneinander
function fkBulkChoiceRow(p, credit = false) {
  return `<label class="fk-share-choice fk-bulk-choice">
    <input type="checkbox" ${credit?'data-fk-offset ':''}value="${esc(p.id)}" checked>
    <strong class="fk-bulk-choice-title">${esc(p.title)}</strong>
    <strong class="fk-bulk-choice-amount">${credit?'−':''}${money(available(p))}</strong>
    <span class="small muted fk-bulk-choice-date">${shortDay(p.due)}</span>
  </label>`;
}

function fkOffsetChoices(rows) {
  if (!rows.length) return '';
  return `<fieldset class="fk-share-list fk-bulk-fieldset">
    <legend>Gegenposten</legend>
    ${rows.map(p => fkBulkChoiceRow(p,true)).join('')}
  </fieldset>`;
}

function fkBulkItemList(data,actor) {
  const offset = data.items.some(x => x.payer && x.payer !== data.payer);
  const rows = items => items.map(x=>`<div class="person small"><span>${esc(x.title)} · ${shortDay(x.due)}</span><strong>${money(x.cents)}</strong></div>`).join('');
  if (!offset) return rows(data.items);
  const out = data.items.filter(x=>x.payer===actor);
  const incoming = data.items.filter(x=>x.payer!==actor);
  return `<div class="stack"><div><strong>Du schuldest · ${money(out.reduce((n,x)=>n+x.cents,0))}</strong>${rows(out)}</div>
    <div><strong>Dir geschuldet · ${money(incoming.reduce((n,x)=>n+x.cents,0))}</strong>${rows(incoming)}</div></div>`;
}

// Familienkonto: Live-Hinweis zur Zahlungsauswahl
function fkMountPayLive(panel, ctx, recipient, isBusy) {
  const next = panel.querySelector('[data-fk-bulk-next]');
  const notice = document.createElement('p');
  notice.className = 'small muted';
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-atomic', 'true');
  notice.hidden = true;
  panel.prepend(notice);

  const view = document.createElement('button');
  view.type = 'button';
  view.className = 'button primary';
  view.hidden = true;
  view.style.display = 'none';
  next.after(view);

  let activeId = null, foundOpen = false, peerEditing = false, opening = false;
  let lease = null, timer = null, flight = null, epoch = 0;
  let touched = Date.now(), beatAfter = 0;
  let disposed = false, paused = document.hidden;
  const person = name(recipient);
  const here = () => ctx.here(panel) && !!me?.active;
  const blocked = () => !!activeId || foundOpen;

  function paint() {
    if (disposed || !here()) return;
    const text = activeId ? `Mit ${person} läuft bereits ein Ausgleich.` :
      foundOpen ? 'Der Ausgleich ist nicht mehr offen. Lade die Posten neu.' :
      peerEditing ? `${person} wählt gerade Posten für einen Ausgleich aus.` : '';
    if (notice.textContent !== text) notice.textContent = text;
    notice.hidden = !text;
    next.hidden = blocked();
    next.style.display = blocked() ? 'none' : '';
    view.hidden = !blocked();
    view.style.display = blocked() ? '' : 'none';
    view.textContent = activeId ? 'Ausgleich ansehen' : 'Posten neu laden';
    view.disabled = opening || isBusy();
  }

  async function rpc(action, token) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const req = client.schema('familienkonto').rpc('fk_pay_select_status', {
        family_arg: ctx.group, peer_arg: recipient, action_arg: action, lease_arg: token
      });
      const {data, error} = await req.abortSignal(controller.signal);
      if (error) throw error;
      return data;
    } finally { clearTimeout(timeout); }
  }

  function stopAdvertising() {
    const old = lease;
    if (!old) return;
    lease = null;
    beatAfter = 0;
    // Falls gerade gesendet wird, erst danach den exakt gleichen Token beenden.
    // Falls das Netz weg ist, läuft der Eintrag serverseitig von selbst ab.
    void Promise.resolve(flight).catch(() => {}).then(() => {
      if (me?.id === ctx.actor && familyId === ctx.group) return rpc('clear', old);
    }).catch(() => {});
  }

  function schedule(delay = 0) {
    clearTimeout(timer);
    timer = null;
    if (disposed) return;
    if (!here()) return dispose();
    if (paused || document.hidden || flight) return;
    timer = setTimeout(tick, delay);
  }

  async function tick() {
    if (disposed || !here()) return dispose();
    if (paused || document.hidden || flight) return;
    const gen = epoch, now = Date.now();
    const advertise = !blocked() && now - touched < 45000;
    if (!advertise) stopAdvertising();
    const beat = advertise && now >= beatAfter;
    if (beat) {
      if (!lease) lease = uid();
      beatAfter = now + 10000;
    }
    const req = rpc(beat ? 'beat' : 'read', beat ? lease : null);
    flight = req;
    let delay = 4000;
    try {
      const data = await req;
      if (disposed || gen !== epoch || !here()) return;
      if (typeof data?.peer_editing !== 'boolean') throw Error('Status nicht verfügbar');
      activeId = typeof data.active_id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data.active_id)
        ? data.active_id : null;
      if (activeId) {
        foundOpen = true;
        stopAdvertising();
      }
      peerEditing = !activeId && data.peer_editing;
      paint();
    } catch {
      delay = 8000;
      if (!disposed && gen === epoch && here()) {
        // Ein Verbindungsfehler hebt keine bereits angezeigte Zahlungssperre auf.
        peerEditing = false;
        paint();
      }
    } finally {
      if (flight === req) flight = null;
      schedule(gen === epoch ? delay : 0);
    }
  }

  function touch(event) {
    if (!event.isTrusted || paused || document.hidden || blocked() || !here()) return;
    touched = Date.now();
    if (!lease) schedule();
  }

  function pause() {
    if (disposed || paused) return;
    paused = true;
    ++epoch;
    clearTimeout(timer);
    stopAdvertising();
    peerEditing = false;
    paint();
  }

  function resume() {
    if (disposed || !paused || document.hidden) return;
    paused = false;
    touched = 0; // Nach Rückkehr erst bei neuer Interaktion wieder Anwesenheit melden.
    schedule();
  }

  function visibility() { if (document.hidden) pause(); else resume(); }
  function close() { if (!here()) dispose(); }
  function dispose() {
    if (disposed) return;
    disposed = true;
    ++epoch;
    clearTimeout(timer);
    stopAdvertising();
    observer.disconnect();
    modal.removeEventListener('close', close);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', pause);
    window.removeEventListener('pageshow', resume);
    panel.removeEventListener('pointerdown', touch);
    panel.removeEventListener('keydown', touch);
  }

  view.addEventListener('click', async () => {
    if (!here() || opening || isBusy() || !blocked()) return;
    if (activeId) return fkOpenBulk(activeId);
    opening = true;
    paint();
    try {
      await reload();
      if (!here()) return;
      if (!fkPayableTo(recipient).some(p => p.due <= fkBerlinDay())) {
        modal.close();
        info('Für diese Person ist aktuell nichts fällig.');
      } else {
        fkOpenPersonPay(recipient, true);
      }
    } catch {
      if (here()) info('Die Posten konnten nicht neu geladen werden.');
    } finally { opening = false; paint(); }
  });

  const observer = new MutationObserver(close);
  observer.observe(modal, {childList:true});
  modal.addEventListener('close', close);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', resume);
  panel.addEventListener('pointerdown', touch);
  panel.addEventListener('keydown', touch);
  schedule();
  return { blocksStart: blocked, paint, refresh: () => schedule() };
}

function fkOpenPersonPay(recipient, fromBack = false) {
  if (demo) return;
  const today = fkBerlinDay();
  const rows = fkPayableTo(recipient).filter(p => p.due <= today);
  const credits = posts.filter(p => p.payer === recipient && p.recipient === me.id &&
    p.due <= today && !finished(p) && !pending(p) && available(p) > 0)
    .sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
  if (!rows.length) {
    info('Für diese Person ist aktuell nichts fällig.');
    return;
  }

  const ctx = fkBulkContext();
  const request = uid();
  show(`An ${name(recipient)} zahlen`, `<div class="stack" data-fk-bulk-select>
    <div class="fk-bulk-columns${credits.length?' has-credits':''}">
      <fieldset class="fk-share-list fk-bulk-fieldset"><legend>Jetzt fällig</legend>
        ${rows.map(p => fkBulkChoiceRow(p)).join('')}
      </fieldset>
      ${fkOffsetChoices(credits)}
    </div>
    <p class="small muted" role="status" data-fk-bulk-note></p>
    <button type="button" class="button primary" data-fk-bulk-next></button>
  </div>`);

  const panel = modal.querySelector('[data-fk-bulk-select]');
  const boxes = [...panel.querySelectorAll('input:not([data-fk-offset])')];
  const creditBoxes = [...panel.querySelectorAll('[data-fk-offset]')];
  const next = panel.querySelector('[data-fk-bulk-next]');
  const note = panel.querySelector('[data-fk-bulk-note]');
  const lookup = new Map([...rows,...credits].map(p => [p.id,p]));
  const picked = controls => controls.filter(b => b.checked).map(b => lookup.get(b.value));
  let attempted = false, busy = false;
  let live;

  function sync() {
    const chosen = picked(boxes);
    const gross = fkTotal(chosen);
    // Familienkonto: Gegenposten nur bis zum Zahlbetrag
    let credit = 0;
    for (const box of creditBoxes) {
      if (!box.checked) continue;
      const cents = available(lookup.get(box.value));
      if (!attempted && credit + cents > gross) box.checked = false;
      else credit += cents;
    }
    const offset = picked(creditBoxes), amount = gross - credit;
    const valid = chosen.length > 0 && chosen.length+offset.length <= 100 && amount >= 0 && amount <= 99999999;
    next.disabled = busy || !valid;
    live?.paint();
    for (const box of boxes) box.disabled = attempted;
    for (const box of creditBoxes) {
      box.disabled = attempted || (!box.checked && available(lookup.get(box.value)) > amount);
    }
    // Familienkonto: einzelnen unpassenden Gegenposten ausblenden
    if (creditBoxes.length === 1) {
      const box = creditBoxes[0];
      const hide = !box.checked && available(lookup.get(box.value)) > amount;
      const fieldset = box.closest('fieldset');
      if (fieldset) {
        fieldset.hidden = hide;
        fieldset.style.display = hide ? 'none' : '';
        fieldset.closest('.fk-bulk-columns')?.classList.toggle('has-credits', !hide);
      }
    }
    next.textContent = busy ? 'Wird vorbereitet …' : !chosen.length ? 'Posten auswählen' :
      amount === 0 ? 'Ohne Überweisung verrechnen' :
      `GiroCode für ${money(amount)}`;
    note.textContent = !chosen.length ? '' : !valid ? 'Maximal 100 Posten innerhalb des Betragslimits.' : '';
  }
  panel.addEventListener('change',sync);
  next.addEventListener('click',async () => {
    if (!ctx.here(panel) || next.disabled || live?.blocksStart()) return;
    const chosen = picked(boxes), offset = picked(creditBoxes);
    if (!offset.length && chosen.length === 1) return fkOpenBankPayment(chosen[0].id,true);
    const expected = Object.fromEntries(chosen.map(p => [p.id,available(p)]));
    attempted = true;
    busy = true;
    sync();
    try {
      const data = offset.length
        ? await fkOffsetRpc(ctx,'start',request,{peer_arg:recipient,outgoing_arg:expected,
            credit_arg:Object.fromEntries(offset.map(p=>[p.id,available(p)]))})
        : await fkBulkRpc(ctx,'start',request,{peer_arg:recipient,expected_arg:expected});
      if (ctx.here(panel)) fkShowBulk(data,ctx);
      void reload().catch(() => {});
    } catch (e) {
      if (!ctx.here(panel)) return;
      busy = false;
      live?.refresh();
      if (e?.code === 'P0001') attempted = false;
      sync();
      note.textContent = e?.code === 'P0001' ? e.message :
        'Nicht bestätigt. Wiederhole dieselbe Auswahl oder lade die Übersicht neu. Nicht erneut überweisen.';
    }
  });
  live = fkMountPayLive(panel, ctx, recipient, () => busy);
  sync();
}

function fkBulkContext() {
  const actor = me.id, group = familyId;
  return {
    actor,group,
    here: el => modal.open && el?.isConnected && me?.id === actor && familyId === group
  };
}

function fkBulkRpc(ctx, command, id, extra = {}) {
  const endpoint = ['open','report','confirm'].includes(command) ? 'fk_bulk_with_note' : 'fk_bulk_pay';
  return fkInviteDeadline(familyData(endpoint,{
    command_arg:command, family_arg:ctx.group, id_arg:id, ...extra
  }),12000,'FK-BULK');
}

function fkBulkCards(waiting) {
  const batches = new Map();
  for (const p of waiting) {
    const payment = pending(p);
    if (payment?.bulk_id) batches.set(payment.bulk_id,{
      peer:fkOther(p), state:payment.bulk_state
    });
  }
  if (!batches.size) return '';
  return `<section class="section stack" aria-label="Laufende Sammelzahlungen">${
    [...batches].map(([id,x]) => settingsRow(
      `Zahlungsausgleich · ${name(x.peer)}`,
      x.state === 'prepared' ? 'Überweisung vorbereitet' : 'Wartet auf Bestätigung',
      `fk-bulk-open:${esc(id)}`
    )).join('')
  }</section>`;
}

async function fkOpenBulk(id) {
  if (demo || !me?.active || !familyId) return;
  const ctx = fkBulkContext();
  show('Sammelzahlung','<p data-fk-bulk-load role="status">Wird geladen …</p>');
  const panel = modal.querySelector('[data-fk-bulk-load]');
  try {
    const data = await fkBulkRpc(ctx,'open',id);
    if (ctx.here(panel)) fkShowBulk(data,ctx);
  } catch (e) {
    if (ctx.here(panel)) panel.textContent = message(e);
  }
}

function fkShowBulk(data,ctx) {
  const sender = data.payer === ctx.actor;
  const amount = money(data.amount);
  const zero = data.amount === 0;
  const offset = data.items.some(x=>x.payer && x.payer!==data.payer);
  const title = zero ? ({reported:'Ausgleich ohne Überweisung',confirmed:'Ausgleich abgeschlossen',
    voided:'Ausgleich zurückgezogen'}[data.state] || 'Ausgleich') : {
    prepared:'Überweisung vorbereitet',
    reported:'Wartet auf Bestätigung',
    confirmed:'Sammelzahlung erledigt',
    voided:'Sammelzahlung aufgehoben'
  }[data.state] || 'Sammelzahlung';
  const button = (action,label,kind='subtle') =>
    `<button type="button" class="button ${kind}" data-fk-bulk-action="${action}">${esc(label)}</button>`;
  const prepared = data.state === 'prepared' && sender && !zero;
  const actions = zero ? (data.state === 'reported' ? (sender
    ? button('withdraw-zero','Ausgleich zurückziehen')
    : button('confirm','Verrechnung bestätigen','primary')) : '') : prepared
    ? button('report',`Ich habe ${amount} überwiesen`,'primary') +
      button('release','Nicht überwiesen · aufheben')
    : data.state === 'reported' && !sender
      ? button('confirm',offset?`${amount} erhalten & verrechnen`:`${amount} erhalten · bestätigen`,'primary') : '';

  show(title,`<div class="stack" data-fk-bulk-view>
    <div class="panel fk-payment-summary">
      <span class="small muted">${sender?'An':'Von'} ${esc(name(sender?data.recipient:data.payer))}</span>
      <strong class="sum">${amount}</strong>
      ${zero?'':`<span class="small muted">Verwendungszweck: ${esc(data.reference)}</span>`}
    </div>
    ${zero && data.state==='reported'?`<p class="small muted">${sender
      ? 'Kein Geld senden. Die andere Person bestätigt den Ausgleich.'
      : 'Kein Geld wurde angefordert. Bestätige, wenn die Posten stimmen.'}</p>`:''}
    ${!zero && data.state==='reported'?`<p class="small muted">${sender
      ? 'Nicht erneut überweisen. Die andere Person bestätigt den Eingang.'
      : 'Bestätige erst, wenn Betrag und Verwendungszweck auf deinem Konto stimmen.'}</p>`:''}
    ${prepared?'<div class="stack" data-fk-bulk-qr></div>':''}
    <details class="fk-payment-more"><summary>${data.items.length} ausgewählte Posten</summary>
      <div>${fkBulkItemList(data,ctx.actor)}</div>
    </details>
    ${fkPaymentNoteMarkup(data.payment_note)}
    ${prepared?fkPaymentNoteField():''}
    ${actions}<p class="small muted" role="status" data-fk-bulk-error></p>
  </div>`);

  const panel = modal.querySelector('[data-fk-bulk-view]');
  const error = panel.querySelector('[data-fk-bulk-error]');
  const controls = [...panel.querySelectorAll('[data-fk-bulk-action]')];
  const noteInput = panel.querySelector('textarea[name="payment_note"]');
  let busy = false;

  for (const b of controls) b.addEventListener('click',async () => {
    if (busy || !ctx.here(panel)) return;
    const action = b.dataset.fkBulkAction;
    if (action === 'release' && !window.confirm(
      'Nur aufheben, wenn sicher nichts überwiesen wurde. Einen gespeicherten GiroCode nicht mehr verwenden. Aufheben?'
    )) return;
    busy = true;
    controls.forEach(el => el.disabled = true);
    if(noteInput) noteInput.readOnly=true;
    error.textContent = '';
    try {
      const fresh = action==='withdraw-zero'
        ? await fkOffsetRpc(ctx,action,data.id)
        : await fkBulkRpc(ctx,action,data.id,action==='report'
          ? {note_arg:fkReadPaymentNote(noteInput?.value)} : {});
      if (ctx.here(panel)) fkShowBulk(fresh,ctx);
      await reload();
    } catch (e) {
      if (ctx.here(panel)) error.textContent = e?.code === 'P0001' ? e.message :
        'Aktion nicht bestätigt. Öffne die Sammelzahlung erneut. Nicht erneut überweisen.';
    } finally {
      busy = false;
      controls.forEach(el => el.disabled = false);
      if(noteInput) noteInput.readOnly=false;
    }
  });

  if (prepared) fkBulkQr(data,ctx,panel.querySelector('[data-fk-bulk-qr]'));
}

function fkBulkQr(data,ctx,panel) {
  const bank = data.bank;
  if (!bank) {
    panel.textContent = 'Bankverbindung geändert oder nicht verfügbar. Keinen alten GiroCode verwenden.';
    return;
  }
  panel.innerHTML = `<div class="panel stack" style="border:1px solid #f7c76a">
    <strong style="color:#f7c76a">Bankverbindung abgleichen</strong>
    <p class="small">${esc(bank.holder)} · ${esc(bank.iban.match(/.{1,4}/g).join(' '))}</p>
    <p class="small muted">Gleiche die IBAN direkt mit der Person ab und prüfe die Daten auch in der Banking-App.</p>
    <button type="button" class="button subtle">IBAN abgeglichen · GiroCode anzeigen</button>
    <p class="small muted" role="status"></p>
  </div>`;
  const button = panel.querySelector('button');
  const note = panel.querySelector('[role="status"]');
  button.addEventListener('click',async () => {
    if (button.disabled || !ctx.here(panel)) return;
    button.disabled = true;
    try {
      const fresh = await fkBulkRpc(ctx,'open',data.id);
      if (!ctx.here(panel)) return;
      if (fresh.state !== 'prepared' || fresh.amount !== data.amount ||
          fresh.reference !== data.reference || !fresh.bank ||
          ['revision','iban','holder'].some(k => fresh.bank[k] !== bank[k])) {
        note.textContent = 'Die Daten haben sich geändert. Öffne die Sammelzahlung erneut.';
        button.remove();
        return;
      }
      const euros = `${Math.floor(data.amount/100)}.${pad(data.amount%100)}`;
      const payload = ['BCD','002','1','SCT','',bank.holder,bank.iban,
        `EUR${euros}`,'','',data.reference].join('\n');
      const image = document.createElement('img');
      image.src = fkBankQrImage(payload);
      image.alt = 'GiroCode zur Sammelzahlung';
      image.style.cssText = 'display:block;width:100%;max-width:250px;height:auto;margin-inline:auto';
      const save = document.createElement('a');
      save.className = 'button primary';
      save.style.textAlign = 'center';
      save.href = image.src;
      save.download = 'familienkonto-sammelzahlung.png';
      save.textContent = 'GiroCode speichern';
      button.replaceWith(image,save);
    } catch {
      if (ctx.here(panel)) note.textContent = 'GiroCode nicht verfügbar. Bitte erneut versuchen.';
    } finally {
      button.disabled = false;
    }
  });
}

function fkDraftEditor(d, copy){
  if(!d) return;
  show(copy?'Entwurf duplizieren':'Entwurf bearbeiten',`<form class="stack" data-form="fk-tools-draft" data-id="${esc(d.id)}" data-copy="${copy}" data-request="${uid()}">
    <label class="field">Richtung<select name="side"><option value="pay" ${d.side==='pay'?'selected':''}>Ich zahle</option><option value="get" ${d.side==='get'?'selected':''}>Ich bekomme</option></select></label>
    ${fkFields(d.title,d.amount,d.due)}
    <label class="field">Wiederholung<select name="cadence">${[['once','Einmalig'],['month','Monatlich'],['year','Jährlich']].map(([v,label])=>`<option value="${v}" ${d.cadence===v?'selected':''}>${label}</option>`).join('')}</select></label>
    <label class="field" data-fk-count>Anzahl Termine<input name="instances" type="number" inputmode="numeric" min="2" value="${d.instances}" required></label>
    <p class="form-error" role="alert"></p><button class="button primary">${copy?'Kopie speichern':'Speichern'}</button>
  </form>`,{back:'fk-draft'});
  const f=modal.querySelector('form');
  const sync = () => {
    const count=f.elements.instances, c=f.elements.cadence.value;
    count.disabled=c==='once'; f.querySelector('[data-fk-count]').hidden=count.disabled;
    count.max=c==='year'?10:24;
    if(!count.disabled && (+count.value<2 || +count.value>+count.max)) count.value=2;
  };
  f.elements.cadence.addEventListener('change',sync); sync();
}

function fkFields(title='', amount=0, due=day()){
  return `<label class="field">Wofür?<input name="title" required maxlength="80" value="${esc(title)}"></label>
    <div class="split"><label class="field">Betrag in Euro<input name="amount" required inputmode="decimal" maxlength="10" value="${amount?amtInput(amount):''}"></label>
    <label class="field">Fällig am<input name="due" required type="date" min="1900-01-01" max="2099-12-31" value="${esc(due)}"></label></div>`;
}

function fkSplitShares(form){
  const total = cents(form.elements.amount.value);
  const rows = [...form.querySelectorAll('[data-fk-share]')];
  const chosen = rows.filter(r=>r.querySelector('input[type="checkbox"]').checked);
  if(!chosen.length) throw Error('Wähle mindestens ein Gruppenmitglied aus.');
  if(chosen.length>20) throw Error('Wähle höchstens 20 weitere Personen aus.');
  const ids = [me.id,...chosen.map(r=>r.dataset.fkShare)].sort();
  const result = Object.create(null);
  if(form.elements.mode.value==='equal'){
    if(total<ids.length) throw Error('Der Betrag ist für so viele Anteile zu klein.');
    ids.forEach((id,i)=>{result[id]=Math.floor(total/ids.length)+(i<total%ids.length?1:0);});
  }else{
    const own=form.querySelector('[data-fk-own]').value.trim();
    result[me.id]=/^0+(?:[,.]0{1,2})?$/.test(own)?0:cents(own);
    chosen.forEach(r=>{result[r.dataset.fkShare]=cents(r.querySelector('[data-fk-amount]').value);});
    if(Object.values(result).reduce((a,b)=>a+b,0)!==total) throw Error('Die Anteile müssen genau den Gesamtbetrag ergeben.');
  }
  return {total,shares:result};
}

function fkOpenSplit(){
  const people=members.filter(p=>p.active&&p.id!==me?.id);
  if(people.length < 2) return;
  show('Ausgabe aufteilen',`<form class="stack" data-form="fk-tools-split" data-request="${uid()}">
    <p class="small muted">Du hast bezahlt. Jede ausgewählte Person bekommt nur ihren eigenen Posten.</p>
    ${fkFields()}
    <label class="field">Aufteilung<select name="mode"><option value="equal">Gleich, inklusive dir</option><option value="custom">Eigene Anteile</option></select></label>
    <label class="field" data-fk-own-row hidden>Dein Anteil<input data-fk-own inputmode="decimal" maxlength="10" value="0,00" disabled></label>
    <fieldset class="fk-share-list"><legend>Wer macht mit?</legend>${people.map(p=>`<div data-fk-share="${esc(p.id)}"><label class="fk-share-choice"><input type="checkbox">${esc(p.name)}</label><label class="field" data-fk-custom-row hidden>Anteil in Euro<input data-fk-amount inputmode="decimal" maxlength="10" disabled></label></div>`).join('')}</fieldset>
    <p class="muted small" data-fk-preview aria-live="polite"></p><p class="form-error" role="alert"></p><button class="button primary">Ausgabe aufteilen</button>
  </form>`,{back:'fk-new-menu'});
  const f=modal.querySelector('form');
  const sync=()=>{
    const custom=f.elements.mode.value==='custom';
    f.querySelector('[data-fk-own-row]').hidden=!custom;
    f.querySelector('[data-fk-own]').disabled=!custom;
    f.querySelectorAll('[data-fk-share]').forEach(r=>{
      const visible=custom&&r.querySelector('input[type="checkbox"]').checked;
      r.querySelector('[data-fk-custom-row]').hidden=!visible;
      r.querySelector('[data-fk-amount]').disabled=!visible;
    });
    const preview=f.querySelector('[data-fk-preview]');
    try{
      const {shares}=fkSplitShares(f);
      preview.textContent=Object.entries(shares).map(([id,v])=>`${id===me.id?'Du':name(id)}: ${money(v)}`).join(' · ');
    }catch{ preview.textContent=''; }
  };
  f.addEventListener('input',sync); f.addEventListener('change',sync); sync();
}

function fkFuture(p, from=fkBerlinDay()){
  return !p.series_id || p.created_by!==me?.id ? [] : posts.filter(q=>q.series_id===p.series_id &&
    q.created_by===me.id && q.payer===p.payer && q.recipient===p.recipient &&
    q.due>=from && !q.cancelled && q.fk_payments.length===0);
}

function fkOpenSeries(p){
  const candidates=p?fkFuture(p).sort((a,b)=>a.due.localeCompare(b.due)):[];
  if(!candidates.length) return;
  show('Serienbetrag ändern',`<form class="stack" data-form="fk-tools-series" data-id="${esc(p.id)}">
    <p class="small muted">Vergangene, stornierte und bereits gemeldete Termine bleiben unverändert.</p>
    <label class="field">Ändern ab<input name="from" required type="date" min="${fkBerlinDay()}" max="2099-12-31" value="${candidates[0].due}"></label>
    <label class="field">Neuer Betrag in Euro<input name="amount" required inputmode="decimal" maxlength="10" value="${amtInput(candidates[0].amount)}"></label>
    <p class="form-error" role="alert"></p><button class="button primary">Serienbetrag speichern</button></form>`,{back:'fk-post'});
}

function fkPrimaryBankAction(p){
  return !demo && mine(p) && !finished(p) && !pending(p)
    ? btn('Mit GiroCode zahlen',`fk-bank-pay:${esc(p.id)}`,'primary')
    : '';
}

// Familienkonto: Serienstorno und ruhige Zahlungsauswahl
function fkOpenSeriesCancel(id) {
  const p = posts.find(x => x.id === id);
  if (!me?.active || !p?.series_id || p.created_by !== me.id) return;
  show('Serie stornieren', `<p class="small muted">${esc(p.title)}</p>
    <form class="stack" data-form="fk-tools-series-cancel" data-id="${esc(p.id)}">
      <label class="field">Welche Termine?<select name="scope">
        <option value="future">Nur künftige Termine (ab morgen)</option>
        <option value="all">Alle offenen Termine (auch heute und überfällig)</option>
      </select></label>
      <p class="small muted">Termine mit bestätigten Zahlungen oder laufenden Zahlungsvorgängen bleiben bestehen.</p>
      <p class="form-error" role="alert"></p>
      <button type="submit" class="button danger">Termine prüfen</button>
    </form>`, {back:'fk-post'});
}

async function fkSubmitSeriesCancel(form,input) {
  const group = familyId, actor = me?.id;
  const p = posts.find(x => x.id === form.dataset.id);
  const scope = input.get('scope');
  if (!p?.series_id || !me?.active || p.created_by !== actor || !['future','all'].includes(scope)) return;
  const current = () => form.isConnected && modal.open && me?.id === actor && familyId === group;
  const args = {family_arg:group,post_arg:p.id,scope_arg:scope};
  const eligibleRows = () => posts.filter(q => q.series_id === p.series_id && q.created_by === actor &&
    q.payer === p.payer && q.recipient === p.recipient && !q.cancelled &&
    (scope === 'all' || q.due > fkBerlinDay()) &&
    !q.fk_payments.some(x => x.status === 'pending' || x.status === 'confirmed'));
  const localRows = demo ? eligibleRows() : [];
  const ids = demo ? localRows.map(q => q.id) : await familyData('fk_cancel_series',args);
  if (!current()) return;
  if (!Array.isArray(ids)) throw Error('Termine konnten nicht geprüft werden.');
  if (!ids.length) {
    form.querySelector('.form-error').textContent = 'In dieser Auswahl gibt es keine stornierbaren Termine.';
    return;
  }
  const scopeLabel = scope==='all' ? 'auch heute fällige und überfällige Termine' : 'nur Termine ab morgen';
  const label = ids.length === 1 ? '1 Termin' : ids.length + ' Termine';
  if (!window.confirm(label + ' für „' + p.title + '“ stornieren (' + scopeLabel + ')?\n\n' +
    'Storniere keine Termine, für die bereits Geld gesendet, aber noch nicht gemeldet wurde.')) return;
  if (demo) localRows.forEach(q => { q.cancelled = true; });
  else await familyData('fk_cancel_series',{...args,expected_arg:ids});
  if (!current()) return;
  modal.close();
  info(label + ' storniert.');
  await reload();
}

function fkPostTools(p){
  const open=!finished(p)&&!pending(p);
  const items=[
    p.series_id && p.created_by===me?.id ? btn('Serie stornieren',`fk-series-cancel:${esc(p.id)}`,'subtle danger','aria-haspopup="dialog"') : '',
    open&&!mine(p)&&p.due<day()?btn('Erinnerung kopieren',`fk-copy-reminder:${p.id}`):'',
    fkFuture(p).length?btn('Serienbetrag ändern',`fk-series:${p.id}`):''].join('');
  return items?`<div class="fk-tool-actions">${items}</div>`:'';
}

async function fkCopyTool(id,button){
  const p=posts.find(x=>x.id===id);
  if(!p||finished(p)||pending(p)||button.disabled) return;
  const text = `Hi! Für „${p.title}“ sind noch ${money(available(p))} offen (fällig seit ${fullDay(p.due)}). Schau bei Gelegenheit ins Zahlungskonto: ${location.origin}${location.pathname}`;
  button.disabled=true;
  try{
    await fkInviteDeadline(navigator.clipboard.writeText(text),2000,'FK-KOPIEREN');
    if(modal.open&&button.isConnected){modal.querySelector('[data-fk-copy-fallback]')?.remove();fkInviteToast('Kopiert');}
  }catch{
    if(!modal.open||!button.isConnected) return;
    modal.querySelector('[data-fk-copy-fallback]')?.remove();
    const label=document.createElement('label'); label.className='field'; label.dataset.fkCopyFallback='';
    label.textContent='Gedrückt halten und kopieren';
    const field=document.createElement('textarea'); field.readOnly=true; field.rows=3; field.value=text;
    label.append(field); button.parentElement.after(label);
  }finally{button.disabled=false;}
}

async function fkOpenReminders(){
  if(demo||!me?.active) return;
  const actor=me.id;
  show('Erinnerungen','<p data-fk-mail-settings role="status">Wird geladen …</p>',{back:'profile'});
  const panel=modal.querySelector('[data-fk-mail-settings]');
  try{
    const enabled=await familyData('fk_weekly_opt');
    if(!panel.isConnected||!modal.open||me?.id!==actor) return;
    show('Erinnerungen',`<form class="stack" data-form="fk-tools-weekly">
      <label class="field">Wochenmail<select name="enabled"><option value="no" ${enabled?'':'selected'}>Aus</option><option value="yes" ${enabled?'selected':''}>An</option></select></label>
      <p class="form-error" role="alert"></p><button class="button primary">Speichern</button></form>`,{back:'profile'});
  }catch{if(panel.isConnected) panel.textContent='Erinnerungen konnten nicht geladen werden.';}
}

async function fkSubmitTool(form,input){
  const mode=form.dataset.form, id=form.dataset.id, request=form.dataset.request;
  const finish=async text=>{modal.close();await reload();info(text);};
  if(mode==='fk-tools-weekly'){
    await familyData('fk_weekly_opt',{on_arg:input.get('enabled')==='yes'});
    modal.close(); info('Erinnerungen gespeichert.'); return;
  }
  if(mode==='fk-tools-series-cancel')return fkSubmitSeriesCancel(form,input);
  if(mode==='fk-tools-series'){
    const p=posts.find(x=>x.id===id), from=input.get('from'), amount=cents(input.get('amount'));
    const rows=p?fkFuture(p,from).filter(q=>q.amount!==amount):[];
    if(!rows.length) throw Error('Keine änderbaren Termine mit anderem Betrag ab diesem Datum.');
    if(!window.confirm(`${rows.length} Serientermine ab ${fullDay(from)} auf ${money(amount)} ändern?`)) return;
    const n=demo?(rows.forEach(q=>q.amount=amount),rows.length):await fkTools('series',id,{from,amount});
    return finish(`${n} Serientermine geändert.`);
  }
  const title=String(input.get('title')??'').trim(), due=input.get('due');
  if(!title || /[\u0000-\u001f\u007f]/.test(title)) throw Error('Gib einen gültigen Zweck ein.');
  if(mode==='fk-tools-split'){
    const {total,shares}=fkSplitShares(form);
    if(demo){
      for(const [payer,amount] of Object.entries(shares)) if(payer!==me.id)
        demoPosts.push(sample(uid(),title,payer,me.id,amount,0,{due,created_by:me.id}));
    }else await fkTools('split',request,{title,due,total,shares});
    filter='all'; fkPerson=''; return finish('Ausgabe aufgeteilt.');
  }
  const d=fkDrafts?.find(x=>x.id===id);
  if(!d) throw Error('Der Entwurf ist nicht mehr verfügbar.');
  const cadence=input.get('cadence');
  const draft={title,due,amount:cents(input.get('amount')),side:input.get('side'),cadence,
    instances:cadence==='once'?1:Number(input.get('instances'))};
  if(form.dataset.copy==='true') return fkSaveDraft(form,draft);
  if(demo) Object.assign(d,draft);
  else await fkTools('draft-edit',id,{...draft,revision:d.revision});
  return finish('Entwurf gespeichert.');
}

// Familienkonto: wiederkehrende Posten gruppieren
function fkOverviewCards(rows, today) {
  if (filter === 'done') return rows.map(card).join('');

  const groups = new Map();
  const entries = [];
  for (const p of rows) {
    if (!p.series_id) {
      entries.push(p);
      continue;
    }
    const key = JSON.stringify([p.series_id, p.payer, p.recipient]);
    if (!groups.has(key)) {
      const group = [];
      groups.set(key, group);
      entries.push(group);
    }
    groups.get(key).push(p);
  }

  return entries.map(entry => {
    if (!Array.isArray(entry)) return card(entry);

    const first = entry[0]; // Die Übersicht sortiert bereits nach Fälligkeit.
    const overdue = entry.filter(p => p.due < today).length;
    const count = `${entry.length} ${entry.length === 1 ? 'offener Termin' : 'offene Termine'}`;
    const repeat = svg('<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15m-14 8-4 4 4 4m14-9v2a3 3 0 0 1-3 3H3"/>');
    return `<details class="fk-overview-series">
      <summary class="entry" data-fk-flow="${mine(first)?'out':'in'}">
        <span class="dot ${mine(first) ? '' : 'in'}" aria-hidden="true">${repeat}</span>
        <span class="meta">
          <strong>${esc(first.title)}</strong>
          <span class="sr-only">Wiederkehrender Posten. </span>
          <span class="small muted">${esc(direction(first))} · ${shortDay(first.due)}</span>
          <span class="status small${overdue ? ' late' : ''}">${count}${overdue ? ` · ${overdue} überfällig` : ''}</span>
        </span>
        <span class="amount fk-series-amount">
          <strong>${money(available(first))}</strong>
          <span class="fk-series-chevron" aria-hidden="true"></span>
        </span>
      </summary>
      <div class="list fk-series-terms">${entry.map(card).join('')}</div>
    </details>`;
  }).join('');
}

// Familienkonto: Zahlungsverlauf mit Notizen und Richtungs-Glow
function fkPaymentNoteField() {
  return `<label class="field fk-payment-note-field">Notiz an die andere Person
    <textarea name="payment_note" rows="2" maxlength="300" placeholder="z. B. Gerade per Echtzeitüberweisung gesendet"></textarea>
  </label>`;
}

function fkReadPaymentNote(raw) {
  const note = String(raw ?? '').trim();
  if (note.length > 300) throw Error('Die Notiz darf höchstens 300 Zeichen lang sein.');
  return note || null;
}

function fkPaymentNoteMarkup(note) {
  if (typeof note !== 'string' || !note.trim()) return '';
  return `<span class="fk-payment-note-copy small"><strong>Notiz zur Zahlung</strong><span>${esc(note)}</span></span>`;
}

function card(p){
  const overdue=p.due<day()&&!finished(p)&&!pending(p);
  const state=p.cancelled?'Storniert':finished(p)?'Erledigt':pending(p)?'Bestätigung offen':overdue?'Überfällig':p.due===day()?'Heute fällig':'Offen';
  return `<button type="button" class="entry"${finished(p)?'':' data-fk-flow="'+(mine(p)?'out':'in')+'"'} data-do="detail:${esc(p.id)}"><span class="dot ${mine(p)?'':'in'}" aria-hidden="true">${mine(p)?'↗':'↙'}</span><span class="meta"><strong>${esc(p.title)}</strong><span class="small muted">${esc(direction(p))} · ${shortDay(p.due)}</span></span><span class="amount"><strong>${money(finished(p)?p.amount:available(p))}</strong><span class="status small ${overdue?'late':finished(p)&&!p.cancelled?'done':''}">${state}${overdue&&pending(p)?'<span class="sr-only">, überfällig</span>':''}</span></span></button>`;
}
function openNew(back='close'){
  const choices=members.filter(x=>x.active&&x.id!==me.id);
  show('Neuer Posten',`<form class="stack" data-form="new">
    <label class="field">Richtung<select name="side"><option value="pay">Ich zahle</option><option value="get">Ich bekomme</option></select></label>
    <label class="field">Gruppenmitglied<select name="person"><option value="">Später zuteilen</option>${choices.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>
    <label class="field">Wofür?<input required maxlength="80" name="title" placeholder="z. B. Autoversicherung"></label>
    <div class="split"><label class="field">Betrag in Euro<input required name="amount" inputmode="decimal" maxlength="10" placeholder="0,00"></label><label class="field">Fällig am<input required name="due" type="date" value="${day()}" min="1900-01-01" max="2099-12-31"></label></div>
    <label class="field">Wiederholung<select name="cadence"><option value="once">Einmalig</option><option value="month">Monatlich</option><option value="year">Jährlich</option></select></label>
    <div id="series-fields" hidden><label class="field">Anzahl inklusive erstem Termin<input name="count" inputmode="numeric" type="number" disabled></label><p class="small muted">Alle Termine werden gleich angelegt. Fehlt der Kalendertag, gilt der letzte Tag des Monats.</p></div>
    <p class="form-error" role="alert"></p><button class="button primary" type="submit" data-fk-post-save>Als Entwurf speichern</button></form>`,{back,afterBack:fkDocHeaderIcon()});
  const form=modal.querySelector('form'); form.dataset.request=uid();
  fkBindNewFile(form);
  form.elements.person.addEventListener('change', () => {
    form.querySelector('[data-fk-post-save]').textContent =
      form.elements.person.value ? 'Posten speichern' : 'Als Entwurf speichern';
  });
  form.elements.cadence.addEventListener('change',()=>{
    const val=form.elements.cadence.value, count=form.elements.count; const yearly=val==='year';
    document.querySelector('#series-fields').hidden=val==='once'; count.disabled=val==='once'; count.min=2; count.max=yearly?10:24; count.value=yearly?3:12; count.required=!count.disabled;
  });
}
function openDetail(p) {
    const report = pending(p), rest = available(p), done = finished(p);
    const outgoing = mine(p);
    const state = p.cancelled ? 'Storniert' : done ? 'Erledigt' : report ? 'Bestätigung offen' : 'Offen';
    const amount = done ? p.amount : rest;
    const who = outgoing ? `An ${name(p.recipient)}` : `Von ${name(p.payer)}`;

    const options = fkPostTools(p);
    const reportIcon = outgoing && !done && !report
      ? fkActionIcon('check', `fk-open-report:${esc(p.id)}`, 'Schon überwiesen?') : '';
    const cancelPost = p.created_by === me.id && !done &&
      !p.fk_payments.some(x => x.status !== 'rejected')
      ? fkActionIcon('cancel', `cancel:${esc(p.id)}`, 'Posten stornieren') : '';
    const log = p.fk_payments.filter(x => x.status !== 'pending').map(x => `<div class="person small">
      <span>${x.bulk_id?'Sammelzahlung':x.settlement_id?'Verrechnet':x.status==='confirmed'?'Eingang bestätigt':'Nicht erhalten'}${fkPaymentNoteMarkup(x.payment_note)}</span><strong>${money(x.amount)}</strong>
    </div>`).join('');

    let actions = '';
    if (report?.bulk_id) {
      actions=btn('Sammelzahlung öffnen',`fk-bulk-open:${esc(report.bulk_id)}`,'primary');
    } else if (report && !p.cancelled) {
      actions = `<p class="small muted">${money(report.amount)} als gezahlt gemeldet.</p>${fkPaymentNoteMarkup(report.payment_note)}`;
      if (!outgoing) actions += `<form class="stack" data-form="decide" data-id="${esc(p.id)}" data-payment="${esc(report.id)}">
        <p class="form-error" role="alert"></p>
        <div class="split"><button class="button danger" type="submit" name="choice" value="no">Nicht erhalten</button>
        <button class="button primary" type="submit" name="choice" value="yes">Eingang bestätigen</button></div>
      </form>`;
    } else if (outgoing && !done) {
      const payButton = fkPrimaryBankAction(p);
    actions = payButton ? `<div class="fk-payment-actions">${payButton}</div>` : '';
    }

    show(p.title, `<p class="small muted">${esc(who)} · Fällig am ${fullDay(p.due)}${p.series_id?' · Serientermin':''}</p>
      <div class="panel fk-payment-summary">
        <div class="fk-payment-amount"><strong class="sum">${money(amount)}</strong><span class="small fk-payment-state">${state}</span>${reportIcon || cancelPost ? `<span class="fk-payment-icons">${reportIcon}${cancelPost}</span>` : ''}</div>
        ${!done && rest!==p.amount ? `<span class="small muted">Ursprünglich ${money(p.amount)}</span>` : ''}
      </div>
      ${actions}
      ${log ? `<details class="fk-payment-more"><summary>Zahlungsverlauf</summary><div>${log}</div></details>` : ''}
      ${options ? `<details class="fk-payment-more"><summary>Weitere Optionen</summary><div class="fk-tool-actions">${options}</div></details>` : ''}`,
      {afterBack:fkDocHeaderIcon()});
    fkBindSavedFiles(p);
  }

function fkOpenPaymentReport(id) {
    const p = posts.find(x => x.id === id);
    if (!p || !me?.active || !mine(p) || finished(p) || pending(p)) return;

    show('Zahlung melden', `<p class="small muted">${esc(p.title)} · An ${esc(name(p.recipient))}</p>
      <form class="stack" data-form="report" data-id="${esc(p.id)}" data-request="${uid()}">
        <label class="field">Überwiesener Betrag in Euro
          <input required name="amount" inputmode="decimal" maxlength="10" value="${amtInput(available(p))}">
        </label>
        ${fkPaymentNoteField()}
      <p class="form-error" role="alert"></p>
        <button class="button primary" type="submit">Zahlung melden</button>
      </form>`, {back:'fk-post'});
  }

const linkIcon = svg('<path d="M10 13a4 4 0 0 0 6 .4l4-4a4 4 0 0 0-5.7-5.7l-2 2m1.7 5.3a4 4 0 0 0-6-.4l-4 4a4 4 0 0 0 5.7 5.7l2-2"/>');
const chevron = svg('<path d="m9 6 6 6-6 6"/>');
const settingsRow = (title, secondary, action) => btn(`<span><strong>${esc(title)}</strong>${secondary?`<span class="small muted">${esc(secondary)}</span>`:''}</span>${chevron}`,action,'subtle fk-settings-row');
function openAccount(){
  if(!me?.active)return;
  const role=me.role==='admin'?'Admin':'Mitglied';
  const profile=`<button id="dialog-title" type="button" class="button fk-account-profile" data-do="profile" aria-label="${esc(me.name)} · ${role} · Kontoeinstellungen"><span class="fk-account-avatar">${personIcon}</span><span><strong>${esc(me.name)}</strong><span class="small muted">${role}</span></span></button>`;
  const familyEntry=demo?settingsRow(familyName,'Gruppenmitglieder','family'):settingsRow('Gruppen',familyName||'','families');
  show('',`<div class="fk-account-actions">${familyEntry}${fkAppMenu()}</div>
    ${demo?`<label class="field">Demo-Person wechseln<select id="demo-user">${demoPeople.filter(x=>x.active).map(x=>`<option ${x.id===me.id?'selected':''} value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>`:btn('Abmelden','logout','subtle danger fk-menu-item')}`,{variant:'account',leading:profile});
  modal.querySelector('#demo-user')?.addEventListener('change',e=>{ modal.close(); demoLoad(e.target.value); });
}
function canCreateFamily(){return !demo&&families.some(f=>f.role==='admin');}
function openFamilies(){
  if(!me?.active)return;
  if(demo)return openFamily();
  const rows=families.map(f=>settingsRow(f.name,f.id===familyId?'Aktive Gruppe':'',`family-switch:${f.id}`)).join('');
  const add=canCreateFamily()?btn('＋ Gruppe erstellen','family-create','primary'):'';
  show('Gruppen',`<div class="fk-account-actions">${rows}</div>${add}`,{back:'account'});
}
// Familienkonto: Familienleitung und Nachfolge

function fkOpenDemoFamily(){
  if(!me?.active)return;
  const admin=me.role==='admin';
  const invite=admin&&!demo&&familyName?btn(linkIcon,'invite','subtle fk-icon-button','aria-label="Einladungslink kopieren" title="Einladungslink kopieren"'):'';
  show(familyName||'Gruppenmitglieder',`<div class="fk-member-list" aria-label="Gruppenmitglieder">${members.map(x=>`<div class="person"><span><strong>${esc(x.name)}</strong><br><span class="small muted">${x.role==='admin'?'Admin':'Mitglied'}${x.id===me.id?' · Du':''}${x.active?'':' · Gesperrt'}</span></span>${admin&&x.role==='member'&&x.id!==me.id?btn(x.active?'Sperren':'Freigeben',`member:${esc(x.id)}`):''}</div>`).join('')}</div>`,{headerActions:invite,back:demo?'account':'families'});
}

function openFamily() {
  if (!me?.active) return;
  if (demo) return fkOpenDemoFamily();
  const actor = me.id, group = familyId;
  if (!group) return;
  const title = familyName || 'Gruppenmitglieder';
  const here = el => modal.open && el?.isConnected && me?.id === actor && familyId === group;
  show(title, '<div class="stack" data-fk-family-roles><p class="small muted" role="status">Mitglieder werden geladen …</p></div>', {back:'families'});
  const loading = modal.querySelector('[data-fk-family-roles]');

  void (async function loadRoster() {
    try {
      const [roster,leadership] = await Promise.all([
        fkInviteDeadline(familyData('fk_family_roster', {family_arg:group}), 8000, 'FK-ROSTER'),
        fkInviteDeadline(familyData('fk_leadership', {family_arg:group}), 8000, 'FK-LEADERSHIP')
      ]);
      if (!here(loading)) return;
      const self = Array.isArray(roster) ? roster.find(x => x.id === actor && x.active) : null;
      if (!self) {
        loading.textContent = 'Du hast keinen aktiven Zugang zu dieser Gruppe.';
        await reload();
        return;
      }
      // Auch nach einer automatischen Übergabe stimmt das Einladungs-Icon sofort.
      me = {...me, role:self.rank >= 1 ? 'admin' : 'member'};
      const invite = self.rank >= 1 ? btn(linkIcon,'invite','subtle fk-icon-button',
        'aria-label="Einladungslink kopieren" title="Einladungslink kopieren"') : '';
      show(title, `<div class="fk-member-list" aria-label="Gruppenmitglieder" data-fk-family-roles>
        ${roster.map(x => fkFamilyRoleRow(x,actor,leadership)).join('')}
        <p class="form-error" role="status" data-fk-family-role-status></p>
      </div>`, {headerActions:invite,back:'families'});
      fkBindFamilyRoles(modal.querySelector('[data-fk-family-roles]'), roster, group, here, leadership);
    } catch (error) {
      if (!here(loading)) return;
      loading.textContent = error?.code === 'PGRST202'
        ? 'Das Supabase-Update für Gruppenrollen fehlt.' : 'Mitglieder konnten nicht geladen werden.';
    }
  })();
}

function fkFamilyRoleSpec(action) {
  return ({
    admin: ['Zum Gruppenadmin machen', '<path d="m12 2 8 4v6c0 4-3 7-8 10-5-3-8-6-8-10V6l8-4Z"/><path d="M12 8v8m-4-4h8"/>'],
    transfer: ['Gruppenleitung übergeben', '<path d="m3 7 5 4 4-6 4 6 5-4-2 12H5L3 7Z"/>'],
    member: ['Adminrechte entfernen', '<path d="m12 2 8 4v6c0 4-3 7-8 10-5-3-8-6-8-10V6l8-4Z"/><path d="M8 12h8"/>'],
    remove: ['Aus der Gruppe entfernen', '<circle cx="8" cy="8" r="3"/><path d="M2 20v-1a6 6 0 0 1 12 0v1m3-9h5"/>'],
    restore: ['Gruppenzugang wiederherstellen', '<circle cx="8" cy="8" r="3"/><path d="M2 20v-1a6 6 0 0 1 12 0v1m3-9h5m-2.5-2.5v5"/>']
  })[action];
}

function fkFamilyRoleRow(x,actor,leadership) {
  const label = ['Mitglied','Gruppenadmin','Gruppenleitung'][x.rank] || 'Mitglied';
  const succession = x.id === leadership?.leader && (leadership.can_propose || leadership.round)
    ? `<button type="button" class="button subtle fk-icon-button fk-family-action-transfer" data-fk-family-succession
      aria-label="Nachfolge ansehen" title="Nachfolge ansehen">${svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')}</button>` : '';
  const actions = (x.actions || []).map(action => {
    const spec = fkFamilyRoleSpec(action);
    if (!spec) return '';
    const [title,path] = spec;
    return `<button type="button" class="button subtle fk-icon-button fk-family-action-${action}"
      data-fk-family-action="${action}" aria-label="${esc(title + ': ' + x.name)}" title="${esc(title)}">${svg(path)}</button>`;
  }).join('');
  return `<div class="person fk-family-role-row" data-fk-family-member="${esc(x.id)}">
    <div class="fk-family-role-name"><strong>${esc(x.name)}</strong><br>
      <span class="small muted">${x.removed ? 'Entfernt' : label + (x.active?'':' · Kein aktiver Zugang')}${x.id===actor?' · Du':''}</span>
    </div>${actions || succession ? `<div class="fk-family-role-icons">${succession}${actions}</div>`:''}
  </div>`;
}

function fkBindFamilyRoles(panel,roster,group,here,leadership) {
  panel.querySelector('[data-fk-family-succession]')?.addEventListener('click',()=>{
    if(here(panel) && !busy && !fetching && !replacingPage) fkOpenSuccession(roster,group,leadership,here);
  });
  const note = panel.querySelector('[data-fk-family-role-status]');
  const controls = [...panel.querySelectorAll('[data-fk-family-action]')];
  let busy = false;
  panel.addEventListener('click',async event => {
    const button = event.target.closest('button[data-fk-family-action]');
    if (!button || busy || fetching || replacingPage || !here(panel)) return;
    const user = roster.find(x => x.id === button.closest('[data-fk-family-member]')?.dataset.fkFamilyMember);
    const action = button.dataset.fkFamilyAction;
    if (!user?.actions.includes(action)) return;
    const [label] = fkFamilyRoleSpec(action);
    const question = `${user.name} · ${familyName || 'Diese Gruppe'}\n${label}?` +
      (action === 'remove' ? '\n\nKonto, Zahlungsverlauf und andere Gruppen bleiben erhalten.' :
       action === 'transfer' ? '\n\nDiese Person erhält die einzige Krone. Du bleibst Gruppenadmin.' : '');
    if (!window.confirm(question) || !here(panel)) return;
    busy = true;
    controls.forEach(b => b.disabled = true);
    note.textContent = '';
    try {
      await fkInviteDeadline(familyData('fk_family_manage', {
        family_arg:group,target_arg:user.id,action_arg:action,expected_arg:user.state
      }),12000,'FK-FAMILY-MANAGE');
      await reload();
      if (here(panel)) {
        openFamily();
        info(action === 'remove' ? 'Aus der Gruppe entfernt.' :
          action === 'restore' ? 'Gruppenzugang wiederhergestellt.' : 'Gruppenrolle geändert.');
      }
    } catch (error) {
      if (here(panel)) note.textContent = error?.code === 'FK-FAMILY-MANAGE'
        ? 'Keine Antwort erhalten. Öffne die Gruppenansicht erneut und prüfe den Stand.' : message(error);
    } finally {
      busy = false;
      controls.forEach(b => b.disabled = false);
    }
  });
}

function fkOpenSuccession(roster,group,status,here){
  const v=status.round;
  const leader=roster.find(x=>x.id===status.leader)?.name || 'Die Gruppenleitung';
  const candidate=roster.find(x=>x.id===v?.nominee)?.name || 'Gruppenmitglied';
  const action=(key,label,cls='subtle')=>`<button type="button" class="button ${cls}" data-fk-succession-action="${key}">${label}</button>`;
  const view=v ? `<strong>Vorgeschlagen: ${esc(candidate)}</strong>
    <p class="small muted">${v.count} von ${v.required} Gruppenadmins haben zugestimmt.</p>
    <p class="small muted">${v.deadline ? `Frist bis ${esc(new Date(v.deadline).toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Berlin'}))} (Berliner Zeit). Ein erneuter Login der Gruppenleitung stoppt die Übergabe.` :
      v.mail_failed ? 'Die Mailzustellung konnte nicht bestätigt werden. Es läuft keine Frist. Ihr könnt den Vorschlag zurückziehen und euch neu abstimmen.' :
      v.count < v.required ? 'Alle Gruppenadmins müssen demselben Vorschlag zustimmen.' :
      !v.accepted ? 'Die vorgeschlagene Person muss die Leitung noch annehmen.' :
      'Zustellung der Warnmail ausstehend. Erst danach beginnen die 14 Tage.'}</p>
    ${v.may_approve ? action('approve','Vorschlag bestätigen','primary') : ''}
    ${v.may_accept ? action('accept','Leitung annehmen','primary') : ''}
    ${v.may_stop ? action('stop','Leitung behalten','primary') : ''}
    ${v.may_withdraw ? action('withdraw','Vorschlag zurückziehen') : ''}` :
    `<p class="small muted">${esc(leader)} hat sich seit mindestens einem Monat nicht neu angemeldet. Einigt euch zuerst auf eine Person.</p>
      <label class="field">Neue Gruppenleitung<select data-fk-nominee><option value="">Bitte auswählen</option>
      ${roster.filter(x=>x.active && x.id!==status.leader).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>
      ${action('propose','Person vorschlagen & zustimmen','primary')}`;
  show('Gruppenleitung · Nachfolge',`<div class="stack" data-fk-succession>${view}
    <p class="small muted" role="status" data-fk-succession-status></p>
  </div>`,{back:'fk-family-roster'});
  const panel=modal.querySelector('[data-fk-succession]');
  const notice=panel.querySelector('[data-fk-succession-status]');
  const controls=[...panel.querySelectorAll('button,select')];
  let busy=false;
  panel.addEventListener('click',async e=>{
    const b=e.target.closest('[data-fk-succession-action]');
    if(!b || busy || !here(panel) || fetching || replacingPage) return;
    const choice=b.dataset.fkSuccessionAction;
    const nominee=panel.querySelector('[data-fk-nominee]')?.value;
    if(choice==='propose' && !nominee){notice.textContent='Wähle zuerst eine Person aus.';return;}
    const questions={propose:'Vorschlag speichern und für diese Person stimmen?',approve:'Dieser Person als neuer Gruppenleitung zustimmen?',
      accept:'Die Leitung übernehmen, falls die Frist ohne erneute Anmeldung abläuft?',stop:'Den Nachfolgevorschlag stoppen?',withdraw:'Den Vorschlag für alle zurückziehen?'};
    if(!window.confirm(questions[choice]) || !here(panel)) return;
    busy=true;
    controls.forEach(c=>c.disabled=true);
    try{
      await fkInviteDeadline(familyData('fk_leadership',{family_arg:group,action_arg:choice,
        target_arg:nominee || null,proposal_arg:v?.id || null}),10000,'FK-LEADERSHIP');
      if(here(panel)) {openFamily();info('Gespeichert.');}
    }catch(e){if(here(panel)) notice.textContent=message(e);}
    finally{busy=false;controls.forEach(c=>c.disabled=false);}
  });
}
function openCreateFamily(){
  if(!canCreateFamily())return;
  show('Gruppe erstellen',`<form class="stack" data-form="family-create"><label class="field">Gruppenname<input required name="name" maxlength="60" placeholder="z. B. Unsere Gruppe"></label><p class="form-error" role="alert"></p><button class="button primary" type="submit">Gruppe erstellen</button></form>`,{back:'families'});
}
function openProfile(){
  if(!me?.active)return;
  show('Kontoeinstellungen',`<div class="fk-account-actions">${settingsRow('Anzeigename',me.name,'profile-name')}${demo?'':`${settingsRow('E-Mail-Adresse',accountEmail,'profile-email')}${settingsRow('Passwort','','profile-password')}${settingsRow('Erinnerungen','','fk-reminders')}${settingsRow('Bankverbindung für Gruppen','','fk-shared-bank')}${settingsRow('Bankverbindung für diese Gruppe','','fk-bank-profile')}`}</div>`,{back:'account'});
  if(!demo){
    const address=modal.querySelector('[data-do="profile-email"] .small'), actor=me.id;
    if(address)client.auth.getUser().then(({data})=>{
      if(data.user?.id===actor&&me?.id===actor){accountEmail=data.user.email||'';if(address.isConnected)address.textContent=accountEmail;}
    }).catch(()=>{});
  }
}
function openProfileName(){
  if(!me?.active)return;
  show('Anzeigename',`<form class="stack" data-form="profile"><label class="field">Anzeigename<input required maxlength="50" name="name" autocomplete="nickname" value="${esc(me.name)}"></label><p class="form-error" role="alert"></p><button class="button primary" type="submit">Speichern</button></form>`,{back:'profile'});
}
let fkEmailRequest=null;
function openProfileEmail(){
  if(demo||!me?.active)return;
  if(fkEmailRequest?.actor===me.id && fkEmailRequest.until>Date.now())return showEmailCode(fkEmailRequest);
  fkEmailRequest=null;
  show('E-Mail-Adresse ändern',`<p class="muted small">Aktuell: <strong>${esc(accountEmail||'nicht verfügbar')}</strong></p>
    <form class="stack" data-form="profile-email">
      <label class="field">Neue E-Mail-Adresse<input required maxlength="254" name="email" type="email" autocomplete="off" autocapitalize="none"></label>
      <label class="field">Aktuelles Passwort<input required name="current-password" type="password" autocomplete="current-password"></label>
      <p class="muted small">Noch kein Passwort? Lege es zuerst in den Kontoeinstellungen fest.</p>
      <p class="form-error" role="alert"></p>
      <button class="button primary" type="submit">Code an neue Adresse senden</button>
    </form>`,{back:'profile'});
}
function showEmailCode(pending){
  show('Neue Adresse bestätigen',`<p class="muted small">Gib den Code aus der Mail an <strong>${esc(pending.address)}</strong> ein. Er gilt zehn Minuten. Schau auch im Spamordner nach.</p>
    <form class="stack" data-form="profile-email-confirm">
      <label class="field">Achtstelliger Code<input required name="email-code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" maxlength="8"></label>
      <p class="form-error" role="alert"></p>
      <button class="button primary" type="submit">E-Mail-Adresse speichern</button>
      ${btn('Neu anfordern','profile-email-restart')}
    </form>`,{back:'profile'});
}
async function changeEmail(body){
  const {data,error}=await client.functions.invoke('familienkonto-email-wechsel',{body});
  if(error){
    const detail=await error.context?.json?.().catch(()=>null);
    throw Error(detail?.message||(error.context?.status===404?'Die Edge Function für den E-Mail-Wechsel fehlt.':'Der E-Mail-Wechsel ist gerade nicht erreichbar.'));
  }
  return data;
}
function openProfilePassword(){
  if(demo||!me?.active)return;
  show('Passwort festlegen oder ändern',`<p class="muted small">Der Login per E-Mail-Code bleibt verfügbar.</p><form class="stack" data-form="profile-password"><label class="field">Neues Passwort<input required name="password" type="password" autocomplete="new-password" minlength="12"></label><label class="field">Neues Passwort wiederholen<input required name="repeat" type="password" autocomplete="new-password" minlength="12"></label><div class="stack" data-fk-password-nonce hidden><label class="field">Bestätigungscode<input name="nonce" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10" disabled></label>${btn('Code anfordern','password-code')}<p class="small muted" data-fk-nonce-status role="status"></p></div><p class="form-error" role="alert"></p><button class="button primary" type="submit">Passwort speichern</button></form>`,{back:'profile'});
}
function openPasswordLogin(address=''){
  root.innerHTML=shell(`<section class="panel login stack"><h1>Mit Passwort anmelden</h1><form class="stack" data-form="password-login"><label class="field">E-Mail-Adresse<input required name="email" type="email" autocomplete="username" maxlength="254" value="${esc(address)}"></label><label class="field">Passwort<input required name="password" type="password" autocomplete="current-password"></label><p class="form-error" role="alert"></p><button class="button primary" type="submit">Anmelden</button>${btn('Stattdessen E-Mail-Code','email')}</form></section>`);
}
const fkShareTokenPattern=/^v2-[0-9a-f]{64}$/;
const fkInviteCopyRetry = new WeakMap();

async function fkInviteDeadline(task, ms, code, onTimeout) {
  let timer;
  try {
    return await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(Object.assign(new Error(code), {code}));
        onTimeout?.();
      }, ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

function fkInviteToast(text, duration = 2000) {
  modal.querySelector('[data-fk-invite-toast]')?.remove();
  const notice = document.createElement('div');
  notice.dataset.fkInviteToast = '';
  notice.className = 'small';
  notice.setAttribute('role', 'status');
  notice.style.cssText = 'position:fixed;z-index:10;left:50%;bottom:calc(24px + env(safe-area-inset-bottom, 0px));transform:translateX(-50%);width:max-content;max-width:calc(100vw - 32px);box-sizing:border-box;padding:10px 16px;border-radius:14px;background:#222938;color:#fff;box-shadow:0 6px 24px #0006;text-align:center;pointer-events:none';
  modal.append(notice);
  requestAnimationFrame(() => { notice.textContent = text; });
  setTimeout(() => notice.remove(), duration);
}

async function openInvite(){
  if(demo || !me?.active || me.role !== 'admin' || !familyId) return;
  const current = familyId, actor = me.id;
  const button = modal.querySelector('[data-do="invite"]');
  if(!button || button.disabled) return;
  const stillOpen = () => modal.open && button.isConnected &&
    me?.id === actor && familyId === current;

  let url = fkInviteCopyRetry.get(button);
  const retry = !!url;
  const originalIcon = button.innerHTML;
  const originalLabel = button.getAttribute('aria-label');
  modal.querySelector('[data-fk-invite-toast]')?.remove();
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.setAttribute('aria-label', 'Einladungslink wird kopiert');
  button.innerHTML = svg('<circle cx="12" cy="12" r="9" opacity=".25"/><path d="M12 3a9 9 0 0 1 9 9"/>');
  if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    button.firstElementChild?.animate?.(
      [{transform:'rotate(0deg)'}, {transform:'rotate(360deg)'}],
      {duration:800, iterations:Infinity}
    );
  }

  try {
    if(!url) {
      const controller = new AbortController();
      const request = client.rpc('fk_group_link', {family_arg: current})
        .abortSignal(controller.signal);
      const {data, error} = await fkInviteDeadline(
        request, 10000, 'FK-LINK-ZEIT', () => controller.abort()
      );
      if(!stillOpen()) return;
      if(error) throw error;
      if(!fkShareTokenPattern.test(data ?? '')) throw Error('Ungültige Antwort');
      const target = new URL(location.pathname, location.origin);
      target.hash = 'einladung=' + data;
      url = target.href;
    }

    if(!stillOpen()) return;
    try {
      await fkInviteDeadline(navigator.clipboard.writeText(url), 2000, 'FK-KOPIEREN');
      fkInviteCopyRetry.delete(button);
      if(stillOpen()) {
        modal.querySelector('[data-fk-invite-manual]')?.remove();
        fkInviteToast('Kopiert');
      }
    } catch {
      if(!stillOpen()) return;
      fkInviteCopyRetry.set(button, url);
      modal.querySelector('[data-fk-invite-manual]')?.remove();
      const label = document.createElement('label');
      label.dataset.fkInviteManual = '';
      label.className = 'field small';
      label.textContent = 'Einladungslink: Gedrückt halten und Kopieren wählen.';
      const field = document.createElement('textarea');
      field.readOnly = true;
      field.rows = 3;
      field.spellcheck = false;
      field.style.cssText = 'width:100%;box-sizing:border-box;font:inherit;resize:none;user-select:text;-webkit-user-select:text;overflow-wrap:anywhere';
      field.value = url;
      label.append(field);
      const header = button.closest('.dialog-header');
      if(header) header.after(label);
      else modal.append(label);
    }
  } catch(error) {
    if(stillOpen()) {
      const code = /^[A-Z0-9-]{1,24}$/.test(error?.code ?? '') ? error.code : 'FK-LINK';
      fkInviteToast(`Link konnte nicht erstellt werden (${code}).`, 4000);
    }
  } finally {
    button.innerHTML = originalIcon;
    button.removeAttribute('aria-busy');
    if(originalLabel === null) button.removeAttribute('aria-label');
    else button.setAttribute('aria-label', originalLabel);
    button.disabled = false;
  }
}

function readInvitation(){
  const hash=location.hash;
  if(!hash.startsWith('#einladung='))return '';
  // Fragment mitsamt Geheimnis nicht in Adressleiste, Referrer oder lokalem Speicher behalten.
  history.replaceState(history.state,'',location.pathname+location.search);
  const token=hash.slice('#einladung='.length);
  return /^(?:v2-)?[0-9a-f]{64}$/.test(token)?token:'';
}
function showInvitation(session){
  const address=session.user.email??'';
  const shared=fkShareTokenPattern.test(inviteToken);
  root.innerHTML=shell(`<section class="panel login stack"><h1>Möchtest du der Gruppe beitreten?</h1>
    <p class="muted">Du bist als <strong>${esc(address)}</strong> angemeldet. ${shared?'Wähle einen Anzeigenamen für deine Gruppe.':'Die Einladung funktioniert nur mit der E-Mail-Adresse, für die sie erstellt wurde.'}</p>
    <form class="stack" data-form="invite-accept">
      ${shared?'<label class="field">Dein Anzeigename<input name="name" required maxlength="50" autocomplete="nickname" placeholder="z. B. Mama"></label>':''}
      <p class="form-error" role="alert"></p><button class="button primary" type="submit">Ja, beitreten</button>
    </form><div class="split">${btn('Jetzt nicht','ignore-invite')}${btn('Konto wechseln','switch-invite-account')}</div>
    </section>`);
}
function login(nextMessage=''){
  me=null; posts=[]; members=[]; fkDrafts=[]; fkPerson='';
  root.innerHTML=shell(`<section class="panel login stack"><p class="label">Privater Familienbereich</p><h1>${inviteToken?(email?'E-Mail bestätigen':'Konto einrichten'):'Anmelden'}</h1><p class="muted">${email?'Gib den Code aus deiner E-Mail ein. Schau auch im Spamordner nach.':inviteToken?(fkShareTokenPattern.test(inviteToken)?'Gib deine E-Mail-Adresse ein. Wir schicken dir einen Einmalcode. Hast du schon ein Konto, verwende dieselbe Adresse.':'Melde dich mit der E-Mail-Adresse an, für die du eingeladen wurdest.'):'Melde dich mit der E-Mail-Adresse an, die für dich eingerichtet wurde.'}</p>
    ${nextMessage?`<p class="notice neutral small">${esc(nextMessage)}</p>`:''}
    ${email?`<form class="stack" data-form="verify"><label class="field">Einmalcode für ${esc(email)}<input required name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" minlength="6" maxlength="10"></label><p class="form-error" role="alert"></p><button class="button primary" type="submit">${inviteToken?'Code bestätigen':'Anmelden'}</button><div class="split">${btn('Code erneut anfordern','resend')}${btn('Adresse ändern','email')}</div></form>`:`<form class="stack" data-form="email"><label class="field">E-Mail-Adresse<input required name="email" type="email" autocomplete="email" maxlength="254" placeholder="name@beispiel.de"></label><p class="form-error" role="alert"></p><button class="button primary" type="submit">Einmalcode anfordern</button>${!inviteToken?btn('Mit Passwort anmelden','password-login'):''}</form>`}</section>`);
}
function demoLoad(id=me?.id||'you'){
  me=demoPeople.find(x=>x.id===id&&x.active)||demoPeople[0]; members=demoPeople.slice();
  posts=demoPosts.filter(p=>p.payer===me.id||p.recipient===me.id);
  fkDrafts=demoDrafts.filter(d=>d.owner===me.id); render();
}
async function familyData(method,args){
  const {data,error}=await client.rpc(method,args);
  if(error)throw error;
  return data;
}
function rememberFamily(actor,id){
  try{if(id)localStorage.setItem(`fk-family-${config.url}-${actor}`,id);else localStorage.removeItem(`fk-family-${config.url}-${actor}`);}catch{}
}
function rememberedFamily(actor){
  try{return localStorage.getItem(`fk-family-${config.url}-${actor}`);}catch{return null;}
}
// Familienkonto: freiwillige IBAN-Einrichtung
const fkBankIntroSeen = new Set();

function fkClearBankIntro(session) {
    if (!session || session.user.id !== fkActor) fkBankIntroSeen.clear();
  }

async function fkMaybeBankIntro(actor, group, token) {
  if(fkContactSolo)return;
    const key = `${actor}:${group}`;
    const current = () => token === generation && me?.active &&
      me.id === actor && familyId === group && !inviteToken && !replacingPage;

    if (demo || !current() || modal.open || fkBankIntroSeen.has(key)) return;

    let bank;
    try {
      bank = await fkInviteDeadline(
        familyData('fk_bank_self', {family_arg: group}),
        8000, 'FK-BANK-INTRO'
      );
    } catch {
      return; // Bei einem Ladefehler nicht behaupten, dass die IBAN fehlt.
    }

    if(fkContactSolo || !current() || modal.open || fetching || document.hidden ||
        fkBankIntroSeen.has(key)) return;

    fkBankIntroSeen.add(key);
    if (bank !== null) return;
    const standard=await fkInviteDeadline(familyData('fk_bank_default_self'),4500,'FK-BANK-DEFAULT').catch(()=>null);
    if(standard || !current() || modal.open || fetching || fkSecondDialogOpen?.open || document.hidden) return;

    show('Bankverbindung hinterlegen', `<form class="stack" data-form="fk-bank-intro">
      <p class="small muted">Optional für <strong>${esc(familyName || 'diese Gruppe')}</strong>.
        Damit kann dir ein Gruppenmitglied Geld per GiroCode überweisen,
        wenn es dir einen offenen Betrag schuldet.</p>
      <label class="field">Kontoinhaber laut Bank
        <input required name="holder" maxlength="70" autocomplete="off">
      </label>
      <label class="field">IBAN
        <input required name="iban" maxlength="48" autocomplete="off"
          autocapitalize="characters" spellcheck="false">
      </label>
      <p class="form-error" role="alert"></p>
      <button class="button primary" type="submit">Bankverbindung speichern</button>
      ${btn('Später','close')}
    </form>`);
  }

async function fkSaveBankIntro(form, input) {
    const actor = me?.id, group = familyId;
    const current = () => form.isConnected && modal.open &&
      me?.active && me.id === actor && familyId === group;
    if (demo || !actor || !group || !current()) return;

    const holder = String(input.get('holder') ?? '').trim();
    const iban = String(input.get('iban') ?? '').trim();
    if (!holder || !iban) throw Error('Gib Kontoinhaber und IBAN ein.');

    const existing = await familyData('fk_bank_self', {family_arg: group});
    if (!current()) return;
    if (existing !== null) {
      modal.close();
      info('Es ist bereits eine Bankverbindung hinterlegt.');
      return;
    }

    await familyData('fk_bank_self', {
      family_arg: group, command_arg: 'save', holder_arg: holder, iban_arg: iban
    });
    if (current()) {
      modal.close();
      info('Bankverbindung gespeichert.');
    }
  }

async function load(session,preferredFamily){
  const token=++generation;
  fkClearBankIntro(session);
  fkContactSession(session);
  fkAttachSession(session);
  if(!session){fkEmailRequest=null;email='';accountEmail='';familyName=undefined;familyId=null;families=[];if(modal.open)modal.close();login();return;}
  const actor=session.user.id;
  accountEmail=session.user.email||'';
  const switching=!!preferredFamily&&preferredFamily!==familyId;
  if(me?.id!==actor||switching){
    me=null;members=[];posts=[];families=[];familyName=undefined;familyId=null;filter='all';fkPerson='';
    if(modal.open)modal.close();
    root.innerHTML=shell('<p class="panel muted" role="status">Deine Gruppe wird geladen …</p>');
  }
  if(inviteToken){me=null;members=[];posts=[];families=[];familyName=undefined;familyId=null;if(modal.open)modal.close();showInvitation(session);return;}
  try{
    const groups=await familyData('fk_group_list');
    if(token!==generation)return;
    const desired=preferredFamily||rememberedFamily(actor);
    const group=groups.find(x=>x.id===desired)||groups[0];
    if(!group){
      rememberFamily(actor,null);
      me=null;members=[];posts=[];families=[];familyName=undefined;familyId=null;
      if(modal.open)modal.close();
      root.innerHTML=shell(`<section class="panel login stack"><h1>Kein Gruppenzugang</h1><p class="muted">Du bist angemeldet, aber keiner Gruppe zugeordnet. Öffne einen Einladungslink oder wende dich an einen Gruppenadmin.</p>${fkAppMenu()}${btn('Abmelden','logout')}</section>`);
      return;
    }
    const people=await familyData('fk_group_people',{family_arg:group.id});
    if(token!==generation)return;
    const profile=people.find(x=>x.id===actor&&x.active);
    if(!profile)throw Error('Kein Gruppenzugang');
    const items=[];
    let after=null;
    for(;;){
      const page=await familyData('fk_group_posts',{family_arg:group.id,after_arg:after});
      if(token!==generation)return;
      items.push(...page);
      if(page.length<100)break;
      after=page.at(-1).id;
    }
    if(familyId!==group.id&&modal.open)modal.close();
    familyId=group.id; familyName=group.name;families=groups;
    rememberFamily(actor,group.id);
    const drafts=await fkDraftApi('list',group.id).catch(()=>null);
  if(token!==generation)return;
  fkDrafts=Array.isArray(drafts)?drafts:null;
  [me,members,posts]=[profile,people,items]; render();
    void fkMaybeBankIntro(actor, group.id, token).catch(() => {});
  }catch(err){
    if(token!==generation)return;
    [me,members,posts]=[null,[],[]]; families=[];familyId=null;familyName=undefined;
    if(modal.open)modal.close();
    root.innerHTML=shell(`<section class="panel login stack"><h1>Laden nicht möglich</h1><p class="muted">${err?.code==='PGRST202'?'Die Supabase-Migration für mehrere Gruppen fehlt.':'Prüfe deine Verbindung oder lade die Übersicht erneut.'}</p>${btn('Erneut laden','reload','primary')}${btn('Abmelden','logout')}</section>`);
  }
}

async function reload(preferredFamily){
  if(demo){demoLoad();return;}
  const {data,error}=await client.auth.getSession(); if(error) throw error; await load(data.session,preferredFamily);
}
async function rpc(name,args){ const {error}=await client.rpc(name,args); if(error)throw error; }
class FamilyInviteMailError extends Error{}
async function sendCode(address){
  const token=inviteToken;
  if(fkShareTokenPattern.test(token)){
    let response;
    try{
      response=await fetch(new URL('/functions/v1/familienkonto-link-mail',config.url),{
        method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey},
        body:JSON.stringify({token,email:address}),credentials:'omit',cache:'no-store',redirect:'error'
      });
    }catch{throw new FamilyInviteMailError('Der Einladungsversand ist nicht erreichbar. Versuche es erneut.');}
    const result=await response.json().catch(()=>null);
    if(!response.ok||result?.ok!==true){
      const detail=[400,410,429,502,503].includes(response.status)&&typeof result?.message==='string'?result.message:'';
      throw new FamilyInviteMailError(detail||(response.status===401||response.status===404?'Der Einladungsversand ist noch nicht eingerichtet.':'Der Code konnte nicht angefordert werden.'));
    }
    if(inviteToken!==token)return;
    email=address; login('Der Code wurde angefordert.'); return;
  }
  const {error}=await client.auth.signInWithOtp({email:address,options:{shouldCreateUser:false}});
  if(error&&!['otp_disabled','signup_disabled','user_not_found'].includes(error.code)) throw error;
  if(inviteToken!==token)return;
  email=address; login('Wenn für diese Adresse ein Konto existiert, wurde ein Code angefordert.');
}
function dueOn(base,index,cadence){
  const [y,m,d]=base.split('-').map(Number), month=m-1+index*(cadence==='year'?12:1);
  const last=new Date(y,month+1,0).getDate(); return iso(new Date(y,month,Math.min(d,last)));
}
async function submit(form,input,submitter){
  if(form.dataset.form==='email') { try{await sendCode(String(input.get('email')).trim().toLowerCase());}catch(e){if(e instanceof FamilyInviteMailError)throw e;throw Error(e.status===429?'Bitte warte kurz, bevor du erneut einen Code anforderst.':'Der Code konnte nicht angefordert werden. Bitte versuche es erneut.');} return; }
  if(form.dataset.form==='verify'){
    const {error}=await client.auth.verifyOtp({email,token:String(input.get('code')).trim(),type:'email'});
    if(error)throw Error('Der Code ist ungültig oder abgelaufen. Prüfe ihn oder fordere einen neuen an.');
    // SIGNED_IN lädt die Ansicht.
    return;
  }
  if(form.dataset.form==='password-login'){
    const {error}=await client.auth.signInWithPassword({email:String(input.get('email')).trim().toLowerCase(),password:String(input.get('password'))});
    if(error)throw Error(error.status===429?'Bitte warte kurz, bevor du es erneut versuchst.':'Anmeldung fehlgeschlagen. Prüfe E-Mail und Passwort oder nutze den E-Mail-Code.');
    return;
  }
  if(form.dataset.form==='family-create'){
    const label=String(input.get('name')??'').trim();
    if(!label)throw Error('Gib einen Gruppennamen ein.');
    const actor=me?.id;
    const created=(await fkGroupKindApi('create',{name_arg:label,kind_arg:form.elements.namedItem('group_type')?.value||null})).id;
    await reload(created); if(me?.id===actor&&familyId===created)openFamily(); return;
  }
  if(form.dataset.form==='profile-email'){
    const address=String(input.get('email')??'').trim().toLowerCase(), actor=me?.id;
    if(!actor||address===accountEmail.toLowerCase())throw Error('Gib eine andere E-Mail-Adresse ein.');
    form.elements.namedItem('current-password').value='';
    const result=await changeEmail({action:'start',email:address,password:String(input.get('current-password')??'')});
    if(typeof result?.request!=='string')throw Error('Der Code konnte nicht angefordert werden.');
    if(me?.id===actor){
      fkEmailRequest={actor,address,request:result.request,until:Date.now()+600000};
      if(form.isConnected)showEmailCode(fkEmailRequest);
    }
    return;
  }
  if(form.dataset.form==='profile-email-confirm'){
    const pending=fkEmailRequest;
    if(!pending||pending.actor!==me?.id)throw Error('Fordere zuerst einen neuen Code an.');
    const result=await changeEmail({action:'confirm',request:pending.request,code:String(input.get('email-code')??'')});
    if(result?.email!==pending.address)throw Error('Die Adresse konnte nicht gespeichert werden.');
    fkEmailRequest=null;
    await client.auth.refreshSession().catch(()=>{});
    if(me?.id===pending.actor){accountEmail=result.email;if(form.isConnected)openProfile();info('E-Mail-Adresse gespeichert.');}
    return;
  }
  if(form.dataset.form==='profile-password'){
    const password=String(input.get('password')??'');
    const nonce=String(input.get('nonce')??'').trim();
    if(password!==input.get('repeat'))throw Error('Die Passwörter stimmen nicht überein.');
    if(password.length<12)throw Error('Verwende mindestens zwölf Zeichen.');
    const {error}=await client.auth.updateUser({password,...(nonce?{nonce}:{})});
    if(error?.code==='reauthentication_needed'||error?.code==='reauthentication_not_valid'){
      form.querySelector('[data-fk-password-nonce]').hidden=false;
      throw Error(error.code==='reauthentication_needed'?'Fordere einen Bestätigungscode an und gib ihn hier ein.':'Der Bestätigungscode ist ungültig oder abgelaufen.');
    }
    if(error?.code==='weak_password')throw Error('Wähle ein stärkeres Passwort.');
    if(error?.code==='same_password')throw Error('Wähle ein anderes Passwort als bisher.');
    if(error)throw Error('Das Passwort konnte nicht gespeichert werden. Versuch es erneut.');
    if(form.isConnected){form.reset();openProfile();info('Passwort gespeichert.');} return;
  }
  if(form.dataset.form==='profile'){
    const label=String(input.get('name')??'').trim();
    if(!label)throw Error('Gib einen Anzeigenamen ein.');
    const actor=me?.id;
    if(demo)me.name=label;else await rpc('fk_rename_self',{name_arg:label});
    await reload(); if(me?.id===actor){openProfile(); info('Anzeigename gespeichert.');} return;
  }

  if(form.dataset.form==='invite-accept'){
    const token=inviteToken;
    if(!token)throw Error('Öffne deinen Einladungslink erneut.');
    if(!fkShareTokenPattern.test(token))throw Error('Bitte lass dir einen neuen Einladungslink schicken.');
    const label=String(input.get('name')??'').trim();
    if(!label)throw Error('Gib einen Anzeigenamen ein.');
    const joined=await familyData('fk_group_accept',{token_arg:token,name_arg:label});
    if(inviteToken===token)inviteToken='';
    await reload(joined); info('Willkommen im Zahlungskonto.'); return;
  }
  if(form.dataset.form==='fk-bank-intro')return fkSaveBankIntro(form,input);
  if(form.dataset.form==='fk-bank-profile')return fkSaveBankProfile(form,input,submitter);
  if(form.dataset.form.startsWith('fk-tools-'))return fkSubmitTool(form,input);
  if(form.dataset.form==='assign-draft')return fkSubmitDraft(form,input,submitter);
  if(form.dataset.form==='new'){
    const title=String(input.get('title')).trim(); if(!title)throw Error('Gib einen Zweck für den Posten ein.');
    const person=input.get('person'), paying=input.get('side')==='pay', cadence=input.get('cadence');
    const payer=paying?me.id:person, recipient=paying?person:me.id, amount=cents(input.get('amount')), due=input.get('due'), count=cadence==='once'?1:Number(input.get('count'));
    const attachment=fkNewFiles.get(form);
    if(!person && attachment)
      throw Error('Wähle zum Anhängen ein Gruppenmitglied oder entferne die Auswahl über das Upload-Icon.');
    if(!person)return fkSaveDraft(form,{title,side:paying?'pay':'get',amount,due,cadence,instances:count});
    const uploadContext={actor:me.id,group:familyId,request:form.dataset.request};
    const content=attachment ? await fkPrepareDocument(attachment) : null;
    if(me?.id!==uploadContext.actor || familyId!==uploadContext.group)
      throw Error('Das Konto oder die Gruppe wurde gewechselt.');
    if(demo){for(let i=0;i<count;i++) demoPosts.push({id:uid(),title,payer,recipient,amount,due:dueOn(due,i,cadence),created_by:me.id,cancelled:false,series_id:count>1?form.dataset.request:null,fk_payments:[]});}
    else await rpc('fk_group_create_post',{family_arg:familyId,req:form.dataset.request,title_arg:title,payer_arg:payer,recipient_arg:recipient,amount_arg:amount,due_arg:due,cadence_arg:cadence,count_arg:count});
    let uploaded=true;
    if(content){
      try { await fkUploadNewFile(uploadContext,content); }
      catch { uploaded=false; }
    }
    filter='all'; modal.close(); await reload();
    info(!uploaded ? 'Posten gespeichert. Upload nicht bestätigt. Prüfe den Anhang im Posten.' :
      count===1 ? (content?'Posten mit Anhang gespeichert.':'Posten gespeichert.') :
      (content?`${count} Termine gespeichert. Anhang am ersten Termin.`:`${count} Termine gespeichert.`));
    return;
  }
  const post=posts.find(p=>p.id===form.dataset.id); if(!post)throw Error('Der Posten ist nicht verfügbar.');
  if(form.dataset.form==='report'){
    const amount=cents(input.get('amount')); if(amount>available(post))throw Error('Der Betrag ist größer als der offene Rest.');
    const paymentNote = fkReadPaymentNote(input.get('payment_note'));
    if(demo) post.fk_payments.push({id:form.dataset.request,status:'pending',amount,payment_note:paymentNote});
    else await rpc('fk_group_report_with_note', {
      family_arg:familyId,post_arg:post.id,req:form.dataset.request,amount_arg:amount,note_arg:paymentNote
    });
    modal.close(); await reload(); info('Zahlung gemeldet.');
  }else if(form.dataset.form==='decide'){
    if(!submitter)return;
    const ok=submitter.value==='yes';
    if(demo)pending(post).status=ok?'confirmed':'rejected'; else await rpc('fk_group_decide',{family_arg:familyId,post_arg:post.id,payment_arg:form.dataset.payment,ok});
    modal.close(); await reload(); info(ok?'Eingang bestätigt.':'Als nicht erhalten markiert.');
  }
}
document.addEventListener('submit',async e=>{
  const form=e.target; if(!form.dataset.form)return; e.preventDefault(); if(fetching||replacingPage)return;
  const data=new FormData(form), buttons=[...form.querySelectorAll('button')];
  const errorBox=form.querySelector('.form-error'); errorBox.textContent='';
  fetching=true; buttons.forEach(b=>b.disabled=true);
  try{await submit(form,data,e.submitter);}catch(err){errorBox.textContent=err instanceof Error?err.message:message(err);}
  finally{fetching=false;buttons.forEach(b=>b.disabled=false);}
});
document.addEventListener('click',async e=>{
  const button=e.target.closest('button[data-do]'); if(!button)return;
  const [action,id]=button.dataset.do.split(':');
  if(fetching||replacingPage)return;
  if(action==='close'||action==='fk-back'||action==='fk-home'){
    if(modal.open && !fkMayLeaveDialog()) return;
    if(action==='fk-back' && (me?.active || id==='fk-solo-account')){
      if(id==='account') return openAccount();
      if(id==='families') return openFamilies();
      if(id==='fk-family-roster') return openFamily();
      if(id==='fk-new-menu') return fkNewMenu();
      if(id==='fk-draft')return fkOpenDraft(modal.querySelector('form')?.dataset.id);
      if(id==='fk-post'){
        const p=posts.find(x=>x.id===modal.querySelector('form')?.dataset.id);
        if(p)return openDetail(p);
      }
      if(id==='fk-bank-list'){
        const postId=modal.querySelector('[data-fk-bank-post]')?.dataset.fkBankPost;
        const p=posts.find(x=>x.id===postId);
        if(p && fkPayableTo(p.recipient).length) return fkOpenPersonPay(p.recipient,true);
      }
      if(id==='fk-bank-post'){
        const p=posts.find(x=>x.id===modal.querySelector('[data-fk-bank-post]')?.dataset.fkBankPost);
        if(p) return openDetail(p);
      }
      if(id==='profile') return openProfile();
      if(id==='fk-solo-account') return fkShowSoloAccount();
    }
    if(modal.open) modal.close();
    if(action==='fk-home' && me?.active){ fkPerson='';
      filter='all';
      render();
      window.scrollTo(0,0);
      root.querySelector('[data-do="fk-home"]')?.focus({preventScroll:true});
    }
    return;
  }
  if(action==='filter'){filter=id;render();root.querySelector(`[data-do="filter:${id}"]`)?.focus();return;}
  if(action==='fk-new-menu')return fkNewMenu();
  if(action==='new')return openNew(modal.open?'fk-new-menu':'close');
  if(action==='draft')return fkOpenDraft(id);
  if(action==='fk-split')return fkOpenSplit();
  if(action==='fk-reminders')return fkOpenReminders();
  if(action==='fk-bank-profile')return fkOpenBankProfile();
  if(action==='fk-shared-bank')return fkOpenSharedBank();
  if(action==='fk-solo-account')return fkShowSoloAccount();
  if(action==='fk-solo-book' && fkContactSolo)return fkOpenContactBook(null);
  if(action==='fk-bulk-open')return fkOpenBulk(id);
  if(action==='fk-series-cancel')return fkOpenSeriesCancel(id);
  if(action==='fk-person-pay')return fkOpenPersonPay(id);
  if(action==='fk-open-report')return fkOpenPaymentReport(id);
  if(action==='fk-bank-pay-list')return fkOpenBankPayment(id,true);
  if(action==='fk-bank-pay')return fkOpenBankPayment(id);
  if(action==='fk-edit-draft'||action==='fk-copy-draft'){
    if(fkMayLeaveDialog())return fkDraftEditor(fkDrafts?.find(d=>d.id===id),action==='fk-copy-draft');
    return;
  }
  if(action==='fk-series'){
    if(fkMayLeaveDialog())return fkOpenSeries(posts.find(p=>p.id===id));
    return;
  }
  if(action==='fk-copy-reminder')return fkCopyTool(id,button);
  if(action==='fk-admin'){if(!modal.querySelector('[data-fk-admin]')||fkMayLeaveDialog())return fkOpenAdmin();return;}
  if(action==='fk-mail')return fkOpenMail();
  if(action==='account')return openAccount();
  if(action==='family')return openFamily();
  if(action==='families')return openFamilies();
  if(action==='family-switch'){
    fkContactSolo=false;
    if(!families.some(f=>f.id===id))return;
    if(id===familyId)return openFamily();
    fetching=true;button.disabled=true;
    try{await reload(id);if(familyId===id)openFamily();}
    catch(error){info(message(error));}
    finally{fetching=false;button.disabled=false;}
    return;
  }
  if(action==='profile')return openProfile();
  if(action==='family-create')return openCreateFamily();
  if(action==='profile-name')return openProfileName();
  if(action==='profile-email-restart'){if(!fkMayLeaveDialog())return;fkEmailRequest=null;return openProfileEmail();}
  if(action==='profile-email')return openProfileEmail();
  if(action==='profile-password')return openProfilePassword();
  if(action==='password-login'&&!inviteToken)return openPasswordLogin(button.form?.elements.email.value||'');
  if(action==='invite')return openInvite();
  if(action==='detail'){const item=posts.find(x=>x.id===id);if(item)openDetail(item);return;}
  if(action==='email'){email='';login();return;}
  fetching=true; button.disabled=true;
  try{
    if(action==='reload')await reload();
    if(action==='ignore-invite'){inviteToken='';email='';await reload();}
    if(action==='switch-invite-account'){const {error}=await client.auth.signOut({scope:'local'});if(error)throw error;}
    if(action==='logout'){const {error}=await client.auth.signOut({scope:'local'});if(error)throw error;}
    if(action==='password-code'&&!demo&&me?.active){
      const form=button.form;
      const status=form.querySelector('[data-fk-nonce-status]');
      const {error}=await client.auth.reauthenticate();
      if(!form.isConnected)return;
      if(error){status.textContent='Code konnte nicht gesendet werden. Warte kurz und versuche es erneut.';return;}
      const field=form.elements.nonce;
      field.disabled=false; field.required=true; field.value=''; field.focus();
      status.textContent='Der Bestätigungscode wurde angefordert.';
    }
    if(action==='resend'){
      try{await sendCode(email);}catch(err){if(err instanceof FamilyInviteMailError){info(err.message);return;}throw err;}
    }
    if(action==='cancel'){
      const p=posts.find(x=>x.id===id); if(!p||!window.confirm(`„${p.title}“ stornieren? Bei einer Serie betrifft das nur diesen Termin.`))return;
      if(demo)p.cancelled=true;else await rpc('fk_group_cancel',{family_arg:familyId,post_arg:id});modal.close();await reload();info('Posten storniert.');
    }
    if(action==='member' && demo){
      const x=members.find(x=>x.id===id); if(!x||!window.confirm(`${x.name}: Zugang ${x.active?'sperren':'freigeben'}?`))return;
      if(demo)x.active=!x.active;else await rpc('fk_group_set_member',{family_arg:familyId,target:id,enabled:!x.active});modal.close();await reload();info('Zugang aktualisiert.');
    }
  }catch(error){info(action==='resend'&&error.status===429?'Warte kurz, bevor du noch einen Code anforderst.':message(error));}
  finally{fetching=false;button.disabled=false;}
});

// Nur die öffentliche Versionsnummer prüfen; keine Finanzdaten in einem Cache ablegen.
const currentRelease=document.querySelector('meta[name="fk-release"]')?.content;
let checkingRelease=false, releaseCheckAt=0, replacingPage=false;
const versionMayReload=()=>!document.hidden&&!!me?.active&&!modal.open&&!fetching&&!inviteToken&&!replacingPage;
async function checkRelease(){
  if(!currentRelease||document.hidden||!me?.active||checkingRelease||Date.now()<releaseCheckAt)return;
  checkingRelease=true;
  releaseCheckAt=Date.now()+12000;
  try{
    const request={cache:'no-store',credentials:'omit',redirect:'error'};
    const marker=new URL('./release.txt',location.href);
    marker.searchParams.set('check',String(Date.now()));
    const response=await fetch(marker,request);
    if(!response.ok)return;
    const release=(await response.text()).trim();
    if(!/^[a-f0-9]{12}-[0-9]+-[0-9]+$/.test(release)||release===currentRelease||!versionMayReload())return;
    const target=new URL(location.href);
    target.searchParams.set('fk_release',release);
    // Erst nachladen, wenn auch der HTML-Einstieg des neuen Deploys erreichbar ist.
    const next=await fetch(target,request);
    if(!next.ok||!(await next.text()).includes(`<meta name="fk-release" content="${release}">`)||!versionMayReload())return;
    replacingPage=true;
    location.replace(target.href);
  }catch{replacingPage=false;/* Offline oder Deployment noch nicht vollständig sichtbar. */}
  finally{checkingRelease=false;}
}
if(currentRelease&&!demo){
  setInterval(checkRelease,60000);
  document.addEventListener('visibilitychange',checkRelease);
  window.addEventListener('pageshow',checkRelease);
  modal.addEventListener('close',()=>{setTimeout(checkRelease,250);});
}

if(demo)demoLoad();
else {
  try{
    if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(config.url)||!/^sb_publishable_[\w-]+$/.test(config.publishableKey))throw Error('Config');
    const {createClient,fkQr}=await import('./vendor/supabase.mjs');
    fkQrEncoder=fkQr;
    client=createClient(config.url,config.publishableKey,{
      db:{schema:'familienkonto'},
      auth:{detectSessionInUrl:false,storageKey:`familienkonto-${new URL(config.url).host}-auth-v1`}
    });
    client.auth.onAuthStateChange((event,session)=>{
      if(event==='INITIAL_SESSION'||event==='SIGNED_OUT'||(event==='SIGNED_IN'&&session?.user.id!==fkActor))setTimeout(()=>load(session),0);
    });
  }catch{
    root.innerHTML=shell(`<section class="panel login stack"><h1>Einrichtung fehlt</h1><p class="muted">Prüfe Projektdaten in <code>config.js</code> und führe <code>npm run vendor</code> aus. Die genauen Schritte stehen in der README.</p></section>`);
  }
}

// Familienkonto: zufaelliger Hintergrund-Glow
;(() => {
  const start = () => {
    const body = document.body;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const glow = document.createElement('div');
    glow.className = 'fk-random-glow';
    glow.setAttribute('aria-hidden', 'true');

    const random = (min, max) => min + Math.random() * (max - min);
    const next = (axis, from) => {
      let value;
      do {
        value = random(axis.min, axis.max);
      } while (Math.abs(value - from) < (axis.max - axis.min) * .22);
      return value;
    };
    const axis = (min, max) => {
      const a = {min, max, from: random(min, max), age: 0, duration: random(70, 115)};
      a.to = next(a, a.from);
      return a;
    };
    const x = axis(14, 86);
    const y = axis(12, 85);
    const zoom = axis(.88, 1.12);

    function move(a, dt) {
      a.age += dt;
      if (a.age >= a.duration) {
        a.age -= a.duration;
        a.from = a.to;
        a.to = next(a, a.from);
        a.duration = random(70, 115);
      }
      const t = a.age / a.duration;
      const eased = t * t * (3 - 2 * t);
      return a.from + (a.to - a.from) * eased;
    }

    let frame = null;
    let last = null;

    function paint(dt) {
      const px = move(x, dt);
      const py = move(y, dt);
      const scale = move(zoom, dt);
      glow.style.transform =
        `translate3d(calc(${px}vw - 50%), calc(${py}vh - 50%), 0) scale(${scale})`;
    }

    function tick(now) {
      paint(last === null ? 0 : Math.min((now - last) / 1000, .1));
      last = now;
      frame = requestAnimationFrame(tick);
    }

    function sync() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      last = null;
      if (motion.matches) {
        glow.remove();
        body.classList.remove('fk-glow-ready');
        return;
      }
      if (!glow.isConnected) {
        paint(0);
        body.prepend(glow);
        body.classList.add('fk-glow-ready');
      }
      if (!document.hidden) frame = requestAnimationFrame(tick);
    }

    document.addEventListener('visibilitychange', sync);
    if (motion.addEventListener) motion.addEventListener('change', sync);
    else if (motion.addListener) motion.addListener(sync);
    sync();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, {once: true});
  } else {
    start();
  }
})();

// Familienkonto: App-Admin
let fkActor = null, fkState = null, fkPulseBusy = false;
const fkAdminApi = (command, data = {}) => familyData('fk_app_admin_ui', {
  command_arg: command, data_arg: data
});
const fkWhen = value => value ? new Date(value).toLocaleString('de-DE', {
  dateStyle:'short',timeStyle:'short'
}) : 'noch nie';
const fkPresence = u => {
  const online = !u.deleting && !u.blocked && !u.inactive &&
    !!u.seen && Date.now()-Date.parse(u.seen)<120000;
  const last = u.seen || u.signed;
  return `<span class="fk-presence-dot" data-online="${online}" aria-hidden="true"></span><span class="sr-only">${online?'Online':'Offline'}</span>${last?`<time datetime="${esc(last)}">${esc(fkWhen(last))}</time>`:'–'}`;
};
const fkAppMenu = () => demo ? '' :
  `<div data-fk-app-menu class="fk-account-actions">${fkAppItems()}</div>`;
function fkAppItems(){
  return (fkState?.admin ? settingsRow('Admin-Dashboard','Konten und Gruppen verwalten','fk-admin') : '') +
    (fkState?.mail ? settingsRow('E-Mail-Wechsel bestätigen',fkState.mail.email,'fk-mail') : '');
}
function fkAttachSession(session){
  const next = session?.user.id ?? null;
  if(next !== fkActor) fkState = null;
  fkActor = next;
  if(next) void fkPulse();
}
async function fkPulse(){
  const actor = fkActor;
  if(demo || !actor || document.hidden || fkPulseBusy) return;
  fkPulseBusy = true;
  try {
    const state = await fkAdminApi('pulse');
    if(fkActor !== actor || state.id !== actor) return;
    const oldMenu = fkAppItems();
    fkState = state;
    if(oldMenu !== fkAppItems()) document.querySelectorAll('[data-fk-app-menu]').forEach(el => {
      el.innerHTML = fkAppItems();
    });
    if(state.blocked && me?.id === actor) await reload();
  } catch {} finally { fkPulseBusy = false; }
}
setInterval(fkPulse,40000);
document.addEventListener('visibilitychange',fkPulse);

async function fkAdminEdge(body){
  const {data,error} = await client.functions.invoke('familienkonto-admin',{body});
  if(error){
    const detail = await error.context?.json?.().catch(() => null);
    throw Error(detail?.message || 'Die Admin-Funktion ist nicht erreichbar.');
  }
  return data;
}

const fkAdminGlyph = {
  ban:svg('<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>'),
  unban:svg('<path d="M5 12l4 4L19 6"/>'),
  delete:svg('<path d="M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7"/>')
};

async function fkOpenAdmin(){
  if(demo || !fkState?.admin) return;
  const actor = fkActor;
  show('Admin-Dashboard',`<div data-fk-admin class="stack" aria-label="Kontenübersicht"><p role="status">Konten werden geladen …</p></div>`,
    {back:'account',headerActions:btn(svg('<path d="M20 7v5h-5M4 17v-5h5M6 8a7 7 0 0 1 12-2l2 6M4 12l2 6a7 7 0 0 0 12-2"/>'),
    'fk-admin','subtle fk-icon-button','aria-label="Übersicht neu laden"')});
  const view = modal.querySelector('[data-fk-admin]');
  const here = () => view.isConnected && modal.open && fkActor === actor;
  let result;
  try { result = await fkAdminApi('list'); }
  catch { if(here()) view.textContent='Konten konnten nicht geladen werden.'; return; }
  if(!here()) return;

  const people = result.users;
  const edit = (key,label,value,locked=false) => {
    const mail = key==='mail-start';
    return `<form class="fk-admin-inline" data-kind="${key}">
      <input type="${mail?'email':'text'}" name="value" aria-label="${label}" placeholder="${label}" value="${esc(value)}" maxlength="${mail?254:50}" autocomplete="off" ${mail?'autocapitalize="none" spellcheck="false"':''} ${locked?'readonly':'required'}>
      ${locked?'':`<div class="split" data-fk-edit-actions hidden><button class="button primary" type="submit">${mail?'Code senden':'Speichern'}</button><button class="button" type="button" data-edit-cancel>Abbrechen</button></div>`}
    </form>`;
  };
  const icon = (key,label) => `<button type="button" class="button subtle danger fk-icon-button" data-command="${key}" title="${label}" aria-label="${label}">${fkAdminGlyph[key]}</button>`;
  view.innerHTML = `<label class="field">Konten suchen<input type="search" data-fk-search placeholder="Name, E-Mail oder Gruppe"></label>
    <p class="small muted" role="status" data-fk-admin-status></p>
    ${people.map(u => `<article class="panel stack" data-fk-account="${esc(u.id)}">
      ${u.admin || u.blocked || u.inactive
        ? `<div class="fk-admin-text"><strong>${esc(u.name || 'Ohne Profil')}</strong><br>${esc(u.email || '–')}</div>`
        : `<div class="fk-account-actions">${edit('rename','Anzeigename',u.name)}${edit('mail-start','E-Mail-Adresse',u.email,!u.confirmed)}</div>`}
      <p class="small muted" data-fk-presence>${fkPresence(u)}</p>
      <div class="fk-account-actions"><p class="small muted">${u.admin?'App-Admin · ':''}${!u.confirmed?'E-Mail unbestätigt · ':''}${u.groups.length?'Gruppen:':'Keine Gruppe'}</p>
        ${u.groups.map(g=>`<p class="small fk-admin-text">${esc(g.name)} · ${g.role==='admin'?'Gruppenadmin':'Mitglied'}${g.active?'':' · gesperrt'}</p>
          `).join('')}
      </div>
      ${u.admin || u.family_leader ? '' : `<div class="row">${u.deleting?'':u.blocked?icon('unban','App-Sperre aufheben'):icon('ban','App-Zugang sperren')}${icon('delete',u.deleting?'Löschung wiederholen':'Konto löschen')}</div>`}
    </article>`).join('')}
`;

  const status = view.querySelector('[data-fk-admin-status]');
  const search = view.querySelector('[data-fk-search]');
  status.textContent = `${people.length} Konten`;
  search.addEventListener('input', () => {
    const q = search.value.trim().toLocaleLowerCase('de-DE');
    view.querySelectorAll('[data-fk-account]').forEach((card,i) => {
      const u=people[i];
      card.hidden = ![u.name,u.email,...u.groups.map(g=>g.name)]
        .some(s=>String(s || '').toLocaleLowerCase('de-DE').includes(q));
    });
  });

  let busy = false;
  view.addEventListener('click', async e => {
    const b=e.target.closest('button'), card=b?.closest('[data-fk-account]');
    if(!card || busy) return;
    if(b.hasAttribute('data-edit-cancel')) {
      b.form.reset();
      b.form.querySelector('[data-fk-edit-actions]').hidden=true;
      b.form.elements.namedItem('value').focus();
      return;
    }
    const action=b.dataset.command;
    if(!action || !fkMayLeaveDialog()) return;
    if(action==='delete'){
      if(window.prompt('Login unwiderruflich entfernen? Zahlungen bleiben erhalten. Tippe LÖSCHEN ein.')!=='LÖSCHEN') return;
    } else if(!window.confirm((b.getAttribute('aria-label') || b.textContent.trim())+'?')) return;

    busy=true; b.disabled=true;
    try {
      const data={target:card.dataset.fkAccount,family:b.dataset.family};
      if(action==='delete') await fkAdminEdge({action,...data});
      else await fkAdminApi(action,data);
      if(here()) await fkOpenAdmin();
    } catch(error){ if(here()) status.textContent=error.message || 'Aktion fehlgeschlagen.'; }
    finally { busy=false; b.disabled=false; }
  });

  view.addEventListener('input', e => {
    const field=e.target, form=field.form;
    const actions=form?.querySelector('[data-fk-edit-actions]');
    if(actions && field.name==='value') actions.hidden=field.value===field.defaultValue;
  });

  view.addEventListener('submit', async e => {
    e.preventDefault();
    const form=e.target;
    const field=form.elements.namedItem('value');
    if(busy || !form.dataset.kind || !field || field.readOnly || field.value.trim()===field.defaultValue.trim()) return;
    busy=true;
    const button=form.querySelector('[type="submit"]'); button.disabled=true;
    const target=form.closest('[data-fk-account]').dataset.fkAccount;
    try {
      const value=form.elements.value.value.trim();
      if(form.dataset.kind==='rename'){
        await fkAdminApi('rename',{target,value});
        if(here()){
          field.defaultValue=value;
          field.value=value;
          form.querySelector('[data-fk-edit-actions]').hidden=true;
          const person=people.find(u=>u.id===target);
          if(person) person.name=value;
          status.textContent='Anzeigename gespeichert.';
        }
      } else {
        await fkAdminEdge({action:'mail-start',target,email:value});
        if(here()){ form.reset(); form.querySelector('[data-fk-edit-actions]').hidden=true; status.textContent='Code an die neue Adresse gesendet. Die alte bleibt bis zur Bestätigung aktiv.'; }
      }
    } catch(error){ if(here()) status.textContent=error.message || 'Änderung fehlgeschlagen.'; }
    finally { busy=false; button.disabled=false; }
  });

  const update = async () => {
    if(!here()) return;
    if(!document.hidden && !busy){
      try {
        const {users}=await fkAdminApi('list');
        if(!here()) return;
        for(const card of view.querySelectorAll('[data-fk-account]')){
          const u=users.find(x=>x.id===card.dataset.fkAccount);
          if(u) card.querySelector('[data-fk-presence]').innerHTML=fkPresence(u);
        }
      } catch {}
    }
    if(here()) setTimeout(update,45000);
  };
  setTimeout(update,45000);
}

function fkOpenMail(){
  const item=fkState?.mail, actor=fkActor;
  if(!item) return;
  show('Neue E-Mail bestätigen',`<p class="small muted">Gib den Code aus der Mail an ${esc(item.email)} ein.</p><form id="fk-admin-mail" class="stack"><label class="field">Achtstelliger Code<input required name="code" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" autocomplete="one-time-code"></label><p class="form-error" role="alert"></p><button class="button primary">Adresse bestätigen</button></form>`,{back:'account'});
  const form=modal.querySelector('#fk-admin-mail');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const button=form.querySelector('button');
    if(button.disabled) return;
    button.disabled=true;
    try {
      await fkAdminEdge({action:'mail-confirm',request:item.request,code:form.elements.code.value});
      if(fkActor!==actor) return;
      if(fkState) fkState.mail=null;
      if(form.isConnected) modal.close();
      await client.auth.refreshSession().catch(()=>{});
      await reload();
      info('Neue E-Mail-Adresse gespeichert.');
    } catch(error){ if(form.isConnected) form.querySelector('.form-error').textContent=error.message; }
    finally { button.disabled=false; }
  });
}

// Familienkonto: private Entwürfe
async function fkDraftApi(command, family, id = null, data = {}) {
  try {
    return await familyData('fk_group_drafts', {
      command_arg: command, family_arg: family, draft_arg: id, data_arg: data
    });
  } catch (error) {
    if (error?.code === 'PGRST202') throw Error('Die SQL-Erweiterung für Entwürfe fehlt noch.');
    throw Error(message(error));
  }
}

function fkDraftSection() {
  if (fkDrafts === null) return `<p class="small muted">Entwürfe konnten nicht geladen werden. ${btn('Erneut laden','reload')}</p>`;
  if (!fkDrafts.length) return '';
  return `<section class="section" aria-labelledby="fk-draft-title">
    <div class="section-head"><h2 id="fk-draft-title">Nicht zugeteilt</h2></div>
    <div class="list">${fkDrafts.map(d => `<button type="button" class="entry" data-do="draft:${esc(d.id)}">
      <span class="dot" aria-hidden="true">${d.side==='pay'?'↗':'↙'}</span>
      <span class="meta"><strong>${esc(d.title)}</strong><span class="small muted">${shortDay(d.due)}${d.instances>1?` · ${d.instances} Termine`:''}</span></span>
      <span class="amount"><strong>${money(d.amount)}</strong><span class="status small">Entwurf</span></span>
    </button>`).join('')}</div>
  </section>`;
}

function fkOpenDraft(id) {
  const d = fkDrafts?.find(d => d.id===id);
  if (!d || !me?.active) return;
  const choices = members.filter(p => p.active && p.id!==me.id);
  show(d.title, `<p class="muted">${d.side==='pay'?'Ich zahle':'Ich bekomme'} · ${money(d.amount)} · ${fullDay(d.due)}${d.instances>1?` · ${d.instances} Termine` : ''}</p>
    <form class="stack" data-form="assign-draft" data-id="${esc(d.id)}">
      ${choices.length ? `<label class="field">Gruppenmitglied<select name="person" required>
        <option value="">Bitte auswählen</option>${choices.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
      </select></label>` : '<p class="small muted">Sobald ein weiteres Gruppenmitglied beitritt, kannst du den Entwurf zuteilen.</p>'}
      <p class="form-error" role="alert"></p>
      ${choices.length?'<button class="button primary" type="submit" value="assign">Zuteilen</button>':''}
      <div class="fk-tool-actions">${btn('Bearbeiten',`fk-edit-draft:${d.id}`)}${btn('Duplizieren',`fk-copy-draft:${d.id}`)}</div>
      <button class="button subtle danger" type="submit" value="discard" formnovalidate>Entwurf löschen</button>
    </form>`);
}

async function fkSaveDraft(form, draft) {
  if (demo) {
    demoDrafts.push({...draft,id:form.dataset.request,owner:me.id});
  } else {
    await fkDraftApi('save',familyId,form.dataset.request,draft);
  }
  modal.close();
  await reload();
  info('Privater Entwurf gespeichert.');
}

async function fkSubmitDraft(form, input, submitter) {
  if (!submitter) return;
  const d = fkDrafts?.find(d => d.id===form.dataset.id);
  if (!d || !me?.active) throw Error('Der Entwurf ist nicht mehr verfügbar.');
  const discard = submitter.value==='discard';
  const person = input.get('person');
  if (discard) {
    if (!window.confirm(`„${d.title}“ als Entwurf löschen?`)) return;
  } else if (!members.some(p => p.active && p.id===person && p.id!==me.id)) {
    throw Error('Wähle ein aktives Gruppenmitglied aus.');
  }
  if (demo) {
    if (!discard) {
      const payer = d.side==='pay'?me.id:person, recipient = d.side==='pay'?person:me.id;
      for (let i=0;i<d.instances;i++) demoPosts.push(sample(uid(),d.title,payer,recipient,d.amount,0,{
        due:dueOn(d.due,i,d.cadence),created_by:me.id,series_id:d.instances>1?d.id:null
      }));
    }
    demoDrafts.splice(demoDrafts.indexOf(d),1);
  } else {
    await fkTools(discard?'draft-discard':'draft-assign',d.id,{revision:d.revision,person});
  }
  if (!discard) filter='all';
  modal.close();
  await reload();
  info(discard?'Entwurf gelöscht.':d.instances>1?'Termine zugeteilt.':'Posten zugeteilt.');
}

// Familienkonto: Posten-Dokumente mit Bildkompression
function fkNewMenu(){
  if(!me?.active) return;
  if(members.filter(p => p.active && p.id !== me.id).length < 2) return openNew();
  show('Posten anlegen', `<div class="fk-account-actions">
    ${settingsRow('Einzelposten','Jetzt oder später zuteilen','new')}
    ${settingsRow('Ausgabe aufteilen','Anteile für mehrere Personen','fk-split')}
  </div>`);
}

// Familienkonto: adaptive Dokumentkompression
const fkDocLimit = 5 * 1024 * 1024;
const fkDocSmall = 640 * 1024;

function fkDocDimensions(view, type){
  if(type==='image/png'){
    if(view.byteLength<33 || view.getUint32(8)!==13 || view.getUint32(12)!==0x49484452) return null;
    for(let i=8; i+8<=view.byteLength;){
      const chunk=view.getUint32(i+4);
      if(chunk===0x6163544c) return null; // Animierte PNGs nicht umwandeln.
      if(chunk===0x49444154) return [view.getUint32(16),view.getUint32(20)];
      i+=12+view.getUint32(i);
    }
    return null;
  }
  let size=null;
  for(let i=2; i+3<view.byteLength;){
    if(view.getUint8(i++)!==0xff) return null;
    while(i<view.byteLength && view.getUint8(i)===0xff) i++;
    if(i+2>=view.byteLength) return null;
    const m=view.getUint8(i++), n=view.getUint16(i);
    if(m===0xda) return size;
    if(n<2 || i+n>view.byteLength) return null;
    if(m===0xe2 && n>=6 && view.getUint32(i+2)===0x4d504600) return null;
    if(m>=0xc0 && m<=0xcf && ![0xc4,0xc8,0xcc].includes(m) && n>=8)
      size=[view.getUint16(i+5),view.getUint16(i+3)];
    i+=n;
  }
  return null;
}

async function fkPrepareDocument(file){
  const view=new DataView(await file.slice(0,file.size<=fkDocSmall?12:524288).arrayBuffer());
  const png=view.byteLength>=8 && view.getUint32(0)===0x89504e47 && view.getUint32(4)===0x0d0a1a0a;
  const jpg=view.byteLength>=3 && view.getUint16(0)===0xffd8 && view.getUint8(2)===0xff;
  const pdf=view.byteLength>=5 && view.getUint32(0)===0x25504446 && view.getUint8(4)===0x2d;
  if(!png&&!jpg&&!pdf) throw Error('Wähle eine PDF-, JPG- oder PNG-Datei.');

  const type=pdf?'application/pdf':png?'image/png':'image/jpeg';
  const original=file.slice(0,file.size,type);
  if(file.size<=fkDocSmall || (pdf && file.size<=fkDocLimit)) return original;
  if(pdf) throw Error('PDF zu groß (max. 5 MiB). Verwende eine kleinere PDF.');

  const size=fkDocDimensions(view,type);
  if(size?.every(n=>n>0 && n<=12000) && size[0]*size[1]<=25000000 &&
      file.size<=20*1024*1024 && typeof createImageBitmap==='function'){
    let image, canvas;
    try {
      image=await createImageBitmap(original,{imageOrientation:'from-image'});
      const long=Math.max(image.width,image.height), short=Math.min(image.width,image.height);
      const scale=Math.min(1,Math.max(2800/long,800/short));
      canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(image.width*scale));
      canvas.height=Math.max(1,Math.round(image.height*scale));
      const ctx=canvas.getContext('2d',png?{willReadFrequently:true}:undefined);
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(image,0,0,canvas.width,canvas.height);

      let alpha=false;
      for(let y=0; png && !alpha && y<canvas.height; y+=64){
        const data=ctx.getImageData(0,y,canvas.width,Math.min(64,canvas.height-y)).data;
        for(let i=3;i<data.length;i+=4) if(data[i]!==255){ alpha=true; break; }
      }

      const format=alpha?'image/png':'image/jpeg';
      const encode=q=>new Promise(resolve=>canvas.toBlob(resolve,format,q));
      const fit=b=>b?.type===format && b.size>0 && b.size<=fkDocLimit &&
        (file.size>fkDocLimit || b.size<=file.size*.88);
      const best=await encode(jpg ? .90 : .88);
      if(fit(best)) return best;
      if(!alpha && file.size>fkDocLimit){
        const smaller=await encode(jpg ? .86 : .84);
        if(fit(smaller)) return smaller;
      }
    } catch { /* Original verwenden, wenn es ins Limit passt. */ }
    finally {
      image?.close();
      if(canvas){canvas.width=0;canvas.height=0;}
    }
  }
  if(file.size<=fkDocLimit) return original;
  throw Error('Das Bild passt nicht unter 5 MiB. Wähle eine kleinere Aufnahme oder einen kleineren PDF-Scan.');
}

function fkDocsMarkup(){
  return demo?'':`<section class="stack" data-fk-docs aria-label="Dokumente">
    <div class="stack" data-fk-doc-list></div>
    <p class="small muted" data-fk-doc-status role="status">Wird geladen …</p>
  </section>`;
}

async function fkLoadDocs(post, panel, note=''){
  if(!panel || !familyId || !me?.active) return;
  const actor=me.id, group=familyId, prefix=`${group}/${post.id}`;
  const storage=client.storage.from('fk-post-docs');
  const here=()=>panel.isConnected && modal.open && me?.id===actor && familyId===group;
  const status=panel.querySelector('[data-fk-doc-status]');
  const list=panel.querySelector('[data-fk-doc-list]');
  const endings={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};
  const tell=text=>{status.textContent=text;status.hidden=!text;};

  const makeButton=(label,action,kind='subtle')=>{
    const b=document.createElement('button');
    b.type='button';
    b.className=`button ${kind}`;
    b.textContent=label;
    b.addEventListener('click',action);
    return b;
  };

  let rows;
  try {
    const {data,error}=await fkInviteDeadline(storage.list(prefix,{limit:10}),10000,'FK-DOC-LIST');
    if(error) throw error;
    rows=(data??[]).filter(x=>x.id && [post.payer,post.recipient].includes(x.name));
  } catch {
    if(here()){
      tell('Dokumente konnten nicht geladen werden.');
      list.replaceChildren(makeButton('Erneut laden',()=>fkLoadDocs(post,panel)));
    }
    return;
  }
  if(!here()) return;
  list.replaceChildren();
  tell(note);

  for(const row of rows){
    const own=row.name===actor, key=`${prefix}/${row.name}`;
    const wrap=document.createElement('div');
    wrap.className='row';
    const label=own?'Dein Dokument':`Dokument von ${name(row.name)}`;

    wrap.append(makeButton(`${label} herunterladen`,async e=>{
      const button=e.currentTarget;
      button.disabled=true;
      try {
        const {data,error}=await fkInviteDeadline(storage.download(key),20000,'FK-DOC-DOWNLOAD');
        if(error || !data) throw error || Error('Kein Dokument');
        if(!here()) return;
        const ext=endings[data.type.split(';')[0]] || endings[row.metadata?.mimetype] || 'bin';
        const url=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
        const a=document.createElement('a');
        a.href=url;
        a.download=`familienkonto-dokument.${ext}`;
        panel.append(a);
        try { a.click(); } finally {
          a.remove();
          setTimeout(()=>URL.revokeObjectURL(url),30000);
        }
      } catch {
        if(here()) tell('Download fehlgeschlagen. Bitte erneut versuchen.');
      } finally { button.disabled=false; }
    }));

    if(own) wrap.append(makeButton('Entfernen',async e=>{
      if(!window.confirm('Dein Dokument von diesem Posten entfernen?')) return;
      const button=e.currentTarget;
      button.disabled=true;
      try {
        const {error}=await fkInviteDeadline(storage.remove([key]),15000,'FK-DOC-DELETE');
        if(error) throw error;
        if(here()) await fkLoadDocs(post,panel);
      } catch {
        if(here()) tell('Löschen nicht bestätigt. Öffne den Posten erneut.');
      } finally { button.disabled=false; }
    },'subtle danger'));
    list.append(wrap);
  }

  if(rows.some(row=>row.name===actor)) return;

  const picker=document.createElement('input'); picker.dataset.fkSavedDocPicker='';
  picker.type='file';
  picker.accept='.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
  picker.hidden=true;
  const add=makeButton('Dokument hinzufügen',()=>picker.click());

  picker.addEventListener('change',async ()=>{
    const file=picker.files[0];
    picker.value='';
    if(!file || !here() || add.disabled) return;
    add.disabled=true;
    try {
      tell('Datei wird vorbereitet …');
      let content;
      try {
        content=await fkPrepareDocument(file);
      } catch(error){
        if(here()) tell(error?.message || 'Datei konnte nicht vorbereitet werden.');
        return;
      }

      if(!here()) return;
      tell('Dokument wird hochgeladen …');
      try {
        const {error}=await fkInviteDeadline(storage.upload(`${prefix}/${actor}`,content,{
          upsert:false,contentType:content.type,cacheControl:'0'
        }),30000,'FK-DOC-UPLOAD');
        if(error) throw error;
      } catch {
        if(here()) await fkLoadDocs(post,panel,'Upload nicht bestätigt. Prüfe, ob das Dokument angezeigt wird.');
        return;
      }

      if(here()){
        const size=new Intl.NumberFormat('de-DE').format(Math.max(1,Math.round(content.size/1024)));
        await fkLoadDocs(post,panel,`Dokument hochgeladen · ${size} KiB.`);
      }
    } finally { add.disabled=false; }
  });
  list.append(add,picker);
}

// Familienkonto: Upload im Dialogkopf
const fkNewFiles=new WeakMap();

function fkDocUploadGlyph(){
  return svg('<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>');
}

function fkDocHeaderIcon(){
  return demo?'':`<button type="button" class="button subtle fk-icon-button" data-fk-doc-icon
    aria-label="Dokument hochladen" title="Dokument hochladen">${fkDocUploadGlyph()}</button>`;
}

function fkBindNewFile(form){
  const button=modal.querySelector('[data-fk-doc-icon]');
  if(!button || !form) return;
  const picker=document.createElement('input');
  picker.type='file'; picker.hidden=true;
  picker.accept='.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
  form.before(picker);

  button.addEventListener('click',()=>{
    if(fetching || replacingPage) return;
    if(fkNewFiles.has(form)){
      if(!window.confirm('Ausgewähltes Dokument entfernen?')) return;
      fkNewFiles.delete(form);
      delete form.dataset.fkFileSelected;
      button.innerHTML=fkDocUploadGlyph();
      button.title='Dokument hochladen';
      button.setAttribute('aria-label',button.title);
      return;
    }
    picker.click();
  });
  picker.addEventListener('change',()=>{
    const file=picker.files[0];
    picker.value='';
    if(!file || !form.isConnected || !modal.open) return;
    fkNewFiles.set(form,file);
    form.dataset.fkFileSelected='';
    button.innerHTML=svg('<path d="m5 12 4 4L19 6"/>');
    button.title='Dokument ausgewählt – Auswahl entfernen';
    button.setAttribute('aria-label',button.title);
    fkInviteToast('Dokument ausgewählt');
  });
}

function fkBindSavedFiles(post){
  const button=modal.querySelector('[data-fk-doc-icon]');
  if(!button) return;

  modal.querySelector('.dialog-header').insertAdjacentHTML('afterend',fkDocsMarkup());
  const panel=modal.querySelector('[data-fk-docs]');
  panel.style.display='none';
  button.title='Dokumente';
  button.setAttribute('aria-label','Dokumente');
  button.setAttribute('aria-expanded','false');
  const toggle=showPanel=>{
    panel.style.display=showPanel?'':'none';
    button.setAttribute('aria-expanded',String(showPanel));
  };

  let ready=false;
  button.addEventListener('click',()=>{
    if(fetching || replacingPage) return;
    const picker=panel.querySelector('[data-fk-saved-doc-picker]');
    const hasAttachment=!!panel.querySelector('[data-fk-doc-list] .row');
    if(ready && picker && !hasAttachment && panel.style.display==='none'){
      // Im ursprünglichen Tipp öffnen, damit auch mobile Browser den Picker zulassen.
      picker.click();
      return;
    }
    toggle(panel.style.display==='none');
  });

  panel.addEventListener('change',e=>{
    if(!e.target.matches('[data-fk-saved-doc-picker]')) return;
    // Der Upload-Handler leert den Picker synchron. Status nur bei echter Auswahl zeigen.
    if(panel.querySelector('[data-fk-doc-list] button:disabled')) toggle(true);
  });
  void fkLoadDocs(post,panel).finally(()=>{ready=true;});
}

async function fkUploadNewFile({actor,group,request},content){
  const post=await fkInviteDeadline(familyData('fk_created_post_id',{
    family_arg:group,request_arg:request
  }),10000,'FK-DOC-POST');
  if(typeof post!=='string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(post) ||
      me?.id!==actor || familyId!==group) throw Error('Posten nicht verfügbar.');
  const {error}=await fkInviteDeadline(client.storage.from('fk-post-docs').upload(
    `${group}/${post}/${actor}`,content,{upsert:false,contentType:content.type,cacheControl:'0'}
  ),30000,'FK-DOC-UPLOAD');
  if(error) throw error;
}

// Familienkonto: GiroCode
function fkBankContext(){
  const actor=me?.id, group=familyId;
  return {group, same:()=>me?.id===actor && familyId===group};
}

async function fkOpenBankProfile(){
  if(demo || !me?.active || !familyId) return;
  const {group,same}=fkBankContext();
  show('Bankverbindung','<p data-fk-bank-loading role="status">Wird geladen …</p>',{back:'profile'});
  const loading=modal.querySelector('[data-fk-bank-loading]');
  try {
    const bank=await fkInviteDeadline(familyData('fk_bank_self',{family_arg:group}),10000,'FK-BANK');
    if(!same() || !loading.isConnected || !modal.open) return;
    show('Bankverbindung',`<form class="stack" data-form="fk-bank-profile">
      <p class="small muted">Gilt für ${esc(familyName)}. Nur wer dir einen offenen Posten schuldet, kann diese Daten zum Überweisen abrufen.</p>
      <label class="field">Kontoinhaber laut Bank<input name="holder" maxlength="70" value="${esc(bank?.holder)}" required></label>
      <label class="field">IBAN<input name="iban" maxlength="48" autocapitalize="characters" autocomplete="off" spellcheck="false" value="${esc(bank?.iban)}" required></label>
      <p class="form-error" role="alert"></p>
      <button class="button primary" type="submit" value="save">Speichern</button>
      ${bank?'<button class="button subtle danger" type="submit" value="remove" formnovalidate>Bankverbindung entfernen</button>':''}
    </form>`,{back:'profile'});
  } catch {
    if(loading.isConnected) loading.textContent='Bankverbindung konnte nicht geladen werden.';
  }
}

async function fkSaveBankProfile(form,input,submitter){
  const {group,same}=fkBankContext();
  const remove=submitter?.value==='remove';
  if(remove && !window.confirm('Bankverbindung für diese Gruppe entfernen?')) return;
  const args={family_arg:group,command_arg:remove?'remove':'save'};
  if(!remove){
    args.holder_arg=String(input.get('holder')??'').trim();
    args.iban_arg=String(input.get('iban')??'');
  }
  await familyData('fk_bank_self',args);
  if(same() && form.isConnected && modal.open){
    openProfile();
    fkInviteToast(remove?'Bankverbindung entfernt':'Bankverbindung gespeichert');
  }
}

function fkBankQrImage(payload){
  if(typeof fkQrEncoder!=='function') throw Error('QR-Modul nicht verfügbar.');
  const bytes=new TextEncoder().encode(payload);
  if(bytes.length>331) throw Error('Überweisungsdaten zu lang.');
  fkQrEncoder.stringToBytes=text=>Array.from(new TextEncoder().encode(text));
  const qr=fkQrEncoder(0,'M');
  qr.addData(payload,'Byte');
  qr.make();
  const n=qr.getModuleCount();
  if(n>69) throw Error('QR-Code zu groß.');
  const step=10, border=4;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=(n+2*border)*step;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#000';
  for(let r=0;r<n;r++) for(let c=0;c<n;c++)
    if(qr.isDark(r,c)) ctx.fillRect((c+border)*step,(r+border)*step,step,step);
  return canvas.toDataURL('image/png');
}

async function fkOpenBankPayment(id,fromList=false){
  const p=posts.find(x=>x.id===id);
  if(demo || !me?.active || !familyId || !p || !mine(p) || finished(p) || pending(p)) return;
  const {group,same}=fkBankContext();
  show('Überweisung vorbereiten',`<div class="stack" data-fk-bank-post="${esc(id)}"><p role="status">Wird geladen …</p></div>`,{back:fromList?'fk-bank-list':'fk-bank-post'});
  const panel=modal.querySelector('[data-fk-bank-post]');
  try {
    const bank=await fkInviteDeadline(familyData('fk_bank_for_post',{
      family_arg:group,post_arg:id
    }),10000,'FK-BANK');
    if(!same() || !panel.isConnected || !modal.open) return;
    if(!bank){
      panel.textContent='Keine Bankverbindung verfügbar oder der Posten ist nicht mehr offen.';
      return;
    }
    if(!Number.isSafeInteger(bank.amount) || bank.amount<=0) throw Error('Ungültiger Betrag.');
    const amount=`${Math.floor(bank.amount/100)}.${pad(bank.amount%100)}`;
    const purpose=String(bank.purpose??'').replace(/[\p{Cc}\u2028\u2029]/gu,' ').trim();
    const lines=['BCD','002','1','SCT','',bank.holder,bank.iban,`EUR${amount}`,'',''];
    const encoder=new TextEncoder();
    let reference='';
    for(const ch of purpose){
      const next=reference+ch;
      if(encoder.encode([...lines,next].join('\n')).length>331) break;
      reference=next;
    }

    panel.innerHTML=`<div class="panel stack">
      <div><span class="small muted">Empfänger</span><br><strong>${esc(bank.holder)}</strong></div>
      <div><span class="small muted">IBAN</span><br><strong>${esc(bank.iban.match(/.{1,4}/g).join(' '))}</strong></div>
      <div><span class="small muted">Betrag</span><br><strong>${money(bank.amount)}</strong></div>
      ${reference?`<div><span class="small muted">Verwendungszweck</span><br>${esc(reference)}</div>`:''}
    </div>`;
    const hint=document.createElement('p');
    hint.className='small muted';
    try {
      const image=fkBankQrImage((reference?[...lines,reference]:lines.slice(0,8)).join('\n'));
      const img=document.createElement('img');
      img.src=image;
      img.alt='GiroCode für diese Überweisung';
      img.style.cssText='display:block;width:100%;max-width:250px;height:auto;margin-inline:auto';
      const save=document.createElement('a');
      save.className='button primary';
      save.style.textAlign='center';
      save.href=image;
      save.download='familienkonto-girocode.png';
      save.textContent='QR-Code speichern';
      fkGuardBankQr({bank,p,group,same,panel,img,save});
      hint.textContent='Sobald der QR-Code sichtbar ist, kannst du ihn in deiner Banking-App scannen oder als Bild importieren. Prüfe Empfänger, IBAN und Betrag vor der Freigabe.';
    } catch {
      hint.textContent='Der QR-Code konnte nicht erstellt werden. Du kannst die Daten oben manuell übernehmen.';
    }
    panel.append(hint);
  } catch {
    if(panel.isConnected) panel.textContent='Überweisungsdaten konnten nicht geladen werden. Öffne den Posten erneut.';
  }
}

// Familienkonto: Bankverbindung abgleichen
function fkGuardBankQr({bank,p,group,same,panel,img,save}){
  const current=()=>same() && panel.isConnected && modal.open;
  const revision=bank.revision;
  const valid=typeof revision==='string' &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(revision);
  const key=`fk-bank-checked-v1:${config.url}:${me.id}:${group}:${p.recipient}`;
  let previous=null;
  try { previous=localStorage.getItem(key); } catch {}
  if(valid && previous===revision){
    panel.append(img,save);
    return;
  }

  const warning=document.createElement('div');
  warning.className='panel stack';
  warning.style.border='1px solid #f7c76a';
  const title=document.createElement('strong');
  title.style.color='#f7c76a';
  const text=document.createElement('p');
  text.className='small';
  text.setAttribute('role','status');
  warning.append(title,text);
  panel.prepend(warning);

  if(!valid){
    title.textContent='Bankverbindung kann nicht abgeglichen werden';
    text.textContent='QR-Code nicht verfügbar. Prüfe, ob das Supabase-Update ausgeführt wurde.';
    return;
  }

  title.textContent=bank.changed_at || previous
    ? 'Bankverbindung geändert'
    : 'Bankverbindung noch nicht abgeglichen';
  text.textContent='Gleiche Kontoinhaber und IBAN direkt mit der Person ab, z. B. per Anruf. Prüfe die Daten danach auch in deiner Banking-App.';

  const confirm=document.createElement('button');
  confirm.type='button';
  confirm.className='button subtle';
  confirm.textContent='IBAN direkt abgeglichen – QR-Code anzeigen';
  warning.append(confirm);

  confirm.addEventListener('click',async ()=>{
    if(!current() || confirm.disabled) return;
    confirm.disabled=true;
    text.textContent='Aktuelle Überweisungsdaten werden geprüft …';
    try{
      const fresh=await fkInviteDeadline(familyData('fk_bank_for_post',{
        family_arg:group,post_arg:p.id
      }),10000,'FK-BANK');
      if(!current()) return;
      if(!fresh || ['revision','holder','iban','amount','purpose'].some(k=>fresh[k]!==bank[k])){
        title.textContent='Überweisungsdaten haben sich geändert';
        text.textContent='Öffne die Überweisung erneut und prüfe die aktuellen Daten.';
        confirm.remove();
        return;
      }
      try { localStorage.setItem(key,revision); } catch {}
      const hint=panel.lastElementChild;
      if(hint?.tagName==='P') hint.before(img,save);
      else panel.append(img,save);
      warning.remove();
      save.focus({preventScroll:true});
    }catch{
      if(current()) text.textContent='Prüfung nicht möglich. Bitte versuche es erneut.';
    }finally{
      confirm.disabled=false;
    }
  });
}

// Familienkonto: Einzelbereich und vorgemerkte Kontakte
var fkContactActor, fkContactSolo, fkContactSelection, fkContactHistory;

function fkSpaceHead(action){
  const inside=!!(me?.active || fkContactActor) && !inviteToken;
  if(!inside) return `<header class="top"><div class="brand"><img src="./icon.svg" alt=""><strong>Zahlungskonto</strong></div>${action}</header>`;
  const label=fkContactSolo?'Einzeln':familyName||'Gruppen';
  const home=fkContactSolo?'data-fk-space="home"':'data-do="fk-home"';
  const switchGlyph=svg('<path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4"/>');
  const title=demo?`<strong class="fk-context-title">${esc(label)}</strong>`:
    `<button type="button" class="button subtle fk-context-switch" data-fk-space="switch"
      aria-label="Bereich wechseln: ${esc(label)}" aria-haspopup="dialog"><strong class="fk-context-title">${esc(label)}</strong>${switchGlyph}</button>`;
  return `<header class="top"><div class="fk-space-head fk-context-head">
    <button type="button" class="brand fk-home fk-context-logo" ${home} aria-label="Zur Zahlungsübersicht"><img src="./icon.svg" alt=""></button>${title}
  </div>${action}</header>`;
}
function fkContactSession(session){
  const id=session?.user?.id||null;
  if(id!==fkContactActor){fkContactSolo=false;fkContactSelection='';fkSoloFilter='all';}
  fkContactActor=id;
}
function fkContactRpc(action, group, id=null, data={}){
  return fkInviteDeadline(familyData('fk_contact_book',{action_arg:action,family_arg:group,id_arg:id,data_arg:data}),10000,'FK-CONTACT');
}
function fkContactContext(group){
  const actor=fkContactActor;
  return () => !!actor && actor===fkContactActor && (group===null ? fkContactSolo : !fkContactSolo && familyId===group && me?.active);
}
function fkPlus(label){
  const b=document.createElement('button');
  b.type='button';b.className='button subtle fk-icon-button fk-contact-plus';
  b.setAttribute('aria-label',label);b.title=label;b.innerHTML=svg('<path d="M12 5v14M5 12h14"/>');return b;
}
function fkContactError(error){
  if(error?.code==='PGRST202') return 'Das Supabase-Update für Kontakte fehlt noch.';
  return error instanceof Error ? fkUiCopy(error.message) : message(error);
}
function fkOpenSpacePicker(){
  if(!fkContactActor||demo||inviteToken) return;
  show('Bereich wechseln',`<div class="fk-account-actions" data-fk-spaces>
    <button type="button" class="button subtle fk-settings-row" data-fk-space="solo"><span><strong>Einzeln</strong><br><small class="small muted">Private Kontakte${fkContactSolo?' · Aktiv':''}</small></span>${chevron}</button>
    ${families.map(f=>`<button type="button" class="button subtle fk-settings-row" data-fk-space="${esc(f.id)}"><span>${esc(f.name)}${!fkContactSolo&&f.id===familyId?'<br><small class="small muted">Aktiv</small>':''}</span>${chevron}</button>`).join('')}
  </div>`);
  fkDecorateSpacePicker();
}
// Als separates Event registriert: bestehende data-do-Routen bleiben unverändert.
document.addEventListener('click', async event=>{
  const b=event.target.closest?.('[data-fk-space]');
  if(!b||b.disabled||fetching||replacingPage||!fkContactActor||inviteToken) return;
  const target=b.dataset.fkSpace;
  if(target==='switch') return fkOpenSpacePicker();
  if(target==='home'){
    fkContactSelection='';fkSoloFilter='all';return fkRenderSolo();
  }
  if(modal.open&&!fkMayLeaveDialog()) return;
  if(target==='solo'){
    if(modal.open)modal.close();fkContactSolo=true;return fkRenderSolo();
  }
  if(!families.some(f=>f.id===target))return;
  const wasSolo=fkContactSolo;
  if(modal.open)modal.close();fkContactSolo=false;
  try { await reload(target); }
  catch(e){fkContactSolo=wasSolo;if(wasSolo)fkRenderSolo();info(fkContactError(e));}
});

function fkContactTiles(rows){
  return `<div class="tiles" aria-label="Fällige Kontaktposten">${['pay','get'].map(side=>{
    const due=rows.filter(p=>p.side===side&&p.state==='open'&&p.due<=fkBerlinDay());
    return `<div class="tile ${side}"><strong class="direction">${side==='pay'?'↗ Du zahlst':'↙ Du bekommst'}</strong>
      <strong class="sum">${money(due.reduce((a,p)=>a+p.amount,0))}</strong>
      <span class="small muted">${due.length} ${due.length===1?'fälliger Posten':'fällige Posten'}</span></div>`;
  }).join('')}</div>`;
}
function fkContactRows(rows, contacts){
  const hit=new Map(contacts.map(c=>[c.id,c]));
  function card(p){
    const out=p.side==='pay', due=p.due<fkBerlinDay();
    const status=p.state==='open'?(due?'Überfällig':'Offen'):p.state==='paid'?'Manuell erfasst':'Storniert';
    return `<button type="button" class="entry" data-fk-contact-post="${esc(p.id)}" ${p.state==='open'?`data-fk-flow="${out?'out':'in'}"`:''}>
      <span class="dot ${out?'':'in'}" aria-hidden="true">${out?'↗':'↙'}</span>
      <span class="meta"><strong>${esc(p.title)}</strong><span class="small muted">${out?'An':'Von'} ${esc(hit.get(p.contact_id)?.name)} · ${shortDay(p.due)}</span></span>
      <span class="amount"><strong>${money(p.amount)}</strong><span class="small status${p.state==='open'&&due?' late':''}">${status}</span></span></button>`;
  }
  const seen=new Set();
  return rows.map(p=>{
    if(!p.series_id||p.state!=='open')return card(p);
    const key=p.contact_id+':'+p.series_id;
    if(seen.has(key))return '';
    seen.add(key);
    const terms=rows.filter(x=>x.contact_id===p.contact_id&&x.series_id===p.series_id&&x.state==='open');
    if(terms.length===1)return card(p);
    return `<details class="fk-overview-series"><summary class="entry"><span class="dot" aria-hidden="true">${svg('<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15m-14 8-4 4 4 4m14-9v2a3 3 0 0 1-3 3H3"/>')}</span>
      <span class="meta"><strong>${esc(p.title)}</strong><span class="small muted">${esc(hit.get(p.contact_id)?.name)} · ${shortDay(p.due)} · ${terms.length} Termine</span></span>
      <span class="amount fk-series-amount"><strong>${money(p.amount)}</strong><span class="fk-series-chevron" aria-hidden="true"></span></span></summary><div class="list fk-series-terms">${terms.map(card).join('')}</div></details>`;
  }).join('');
}
function fkBindContactRows(panel,group,book,refresh){
  panel.querySelectorAll('[data-fk-contact-post]').forEach(b=>b.addEventListener('click',()=>{
    const p=book.posts.find(x=>x.id===b.dataset.fkContactPost), c=book.contacts.find(x=>x.id===p?.contact_id);
    if(p&&c)fkOpenContactPost(group,c,p,refresh);
  }));
}
async function fkRenderSolo(cached=null){
  if(!fkContactActor||!fkContactSolo||inviteToken||demo)return;
  const here=fkContactContext(null);
  const account=me?.active?btn(personIcon,'account','subtle fk-icon-button','aria-label="Konto und Einstellungen"'):
    btn(personIcon,'fk-solo-account','subtle fk-icon-button','aria-label="Konto und Einstellungen"');
  let loadNode;
  try{
    let book=cached;
    if(!book){
      root.innerHTML=shell('<p class="panel muted" data-fk-solo-loading role="status">Einzeln wird geladen …</p>',account);
      loadNode=root.querySelector('[data-fk-solo-loading]');
      book=await fkContactRpc('list',null);
      if(!here()||!loadNode.isConnected)return;
    }
    const contacts=book.contacts.filter(c=>!c.archived), all=book.posts;
    const roster=book.contacts.filter(c=>!c.archived || all.some(p=>p.contact_id===c.id));
    if(!roster.some(c=>c.id===fkContactSelection))fkContactSelection='';
    const scoped=all.filter(p=>!fkContactSelection||p.contact_id===fkContactSelection);
    const rows=fkContactFilterRows(scoped,fkSoloFilter||'all');
    const filters=[['all','Offen'],['late','Überfällig'],['soon','30 Tage'],['pay','Ausgang'],['get','Eingang'],['done','Verlauf']];
    root.innerHTML=shell(`<h1 class="sr-only">Einzeln</h1>${fkContactTiles(scoped)}
      <section class="section" aria-label="Private Kontaktposten"><div class="fk-post-toolbar fk-compact-actions">
        <label class="field fk-compact-person"><span class="sr-only">Nach Kontakt filtern</span><select data-fk-solo-person><option value="">Alle</option>
          ${roster.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}${c.archived?' · archiviert':''}</option>`).join('')}</select></label>
        <span data-fk-solo-add></span>
        <label class="field fk-compact-filter"><span class="sr-only">Posten filtern</span><select data-fk-solo-filter>${filters.map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
        <button type="button" class="button primary" data-fk-solo-post>+ Posten</button>
      </div><div class="list" data-fk-solo-list>${rows.length?fkContactRows(rows,book.contacts):'<p class="panel empty muted">Keine passenden Posten.</p>'}</div></section>`,account);
    const person=root.querySelector('[data-fk-solo-person]'), state=root.querySelector('[data-fk-solo-filter]');
    person.value=fkContactSelection||'';state.value=fkSoloFilter||'all';
    const select=(el,key,apply)=>el.addEventListener('change',()=>{
      apply(el.value);void fkRenderSolo(book);root.querySelector(key)?.focus({preventScroll:true});
    });
    select(person,'[data-fk-solo-person]',v=>{fkContactSelection=v;});
    select(state,'[data-fk-solo-filter]',v=>{fkSoloFilter=v;});
    const add=fkPlus('Person hinzufügen');root.querySelector('[data-fk-solo-add]').replaceWith(add);
    add.addEventListener('click',()=>fkOpenContactPopup(null,()=>{void fkRenderSolo();}));
    root.querySelector('[data-fk-solo-post]').addEventListener('click',()=>fkOpenSoloPost(contacts));
    fkBindContactRows(root.querySelector('[data-fk-solo-list]'),null,book,()=>{void fkRenderSolo();});
  }catch(e){if(here()&&loadNode?.isConnected)loadNode.textContent=fkContactError(e);}
}
function fkContactFamilyPosts(panel){
  if(!panel||!familyId||!me?.active||demo||fkContactSolo)return;
  const group=familyId, here=fkContactContext(group), selected=fkPerson;
  fkContactRpc('list',group).then(book=>{
    if(!panel.isConnected||!here()||fkPerson!==selected)return;
    const select=root.querySelector('[data-fk-person]');
    const choices=book.contacts.filter(c=>!c.archived&&!c.linked);
    if(select){
      select.querySelectorAll('option[value^="contact:"]').forEach(o=>o.remove());
      if(choices.length)select.options[0].textContent='Alle';
      choices.forEach(c=>fkAddToSelect(select,c,group));
      select.value=selected;
      if(selected.startsWith('contact:') && select.value!==selected){fkPerson='';render();return;}
    }
    const source=selected.startsWith('contact:')?book.posts.filter(p=>p.contact_id===selected.slice(8)):
      selected?[]:book.posts;
    const rows=fkContactFilterRows(source,filter);
    if(selected.startsWith('contact:')){
      const old=root.querySelector('[data-fk-group-shared]');
      if(old){
        const t=document.createElement('template');t.innerHTML=fkContactTiles(source);
        old.replaceChildren(...t.content.firstElementChild.children);
      }
    }
    if(!rows.length){
      if(selected.startsWith('contact:'))panel.innerHTML='<p class="panel empty muted">Keine passenden Posten.</p>';
      else panel.replaceChildren();
      return;
    }
    panel.innerHTML=`<div class="section-head"><h2>Private Kontaktposten</h2></div><p class="small muted">Nur für dich sichtbar</p><div class="list">${fkContactRows(rows,book.contacts)}</div>`;
    fkBindContactRows(panel,group,book,()=>fkContactFamilyPosts(panel));
  }).catch(()=>{
    if(panel.isConnected&&here()&&selected.startsWith('contact:'))panel.textContent='Kontaktposten konnten nicht geladen werden.';
  });
}

function fkInlineContact(slot,group,added,defaults=null,editId=null,leave=null){
  const here=fkContactContext(group);
  const isEdit=!!editId, mailReadOnly=isEdit&&group!==null;
  const box=document.createElement('fieldset');
  box.className='stack fk-contact-fields';
  box.innerHTML=`<legend>${isEdit?'Kontakt bearbeiten':group?'Kontakt einladen':'Kontakt anlegen'}</legend>
    <label class="field">Name<input required data-fk-cn maxlength="50" value="${esc(defaults?.name)}" autocomplete="off"></label>
    <label class="field">E-Mail<input ${group&&!isEdit?'required':''} data-fk-ce type="email" maxlength="254" ${mailReadOnly?'readonly':''} value="${esc(defaults?.email)}" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
    <label class="field">IBAN<input data-fk-ci maxlength="48" value="${esc(defaults?.iban)}" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
    <label class="field">Kontoinhaber (falls abweichend)<input data-fk-ch maxlength="70" value="${esc(defaults?.holder===defaults?.name?'':defaults?.holder)}" autocomplete="off"></label>
    <p class="small muted">${group?(isEdit?'Die eingeladene Adresse bleibt gleich.':'Die Person erhält eine Einladung per E-Mail. Bis zum Beitritt ist sie ein Kontakt ohne Zugang.'):'Nur für dich sichtbar. Es wird keine Mail verschickt.'}</p>
    <p class="form-error" role="status" data-fk-cn-note></p>
    <div class="split"><button type="button" class="button primary" data-fk-cn-save>${group&&!isEdit?'Speichern & einladen':'Speichern'}</button><button type="button" class="button subtle" data-fk-cn-close>Schließen</button></div>`;
  slot.replaceChildren(box);
  const id=editId||uid(), save=box.querySelector('[data-fk-cn-save]'), close=box.querySelector('[data-fk-cn-close]');
  const error=box.querySelector('[data-fk-cn-note]');
  const live=()=>here()&&box.isConnected&&box.closest('dialog')?.open;
  const value=k=>box.querySelector(`[data-fk-c${k}]`).value.trim();
  if(leave)close.hidden=true;
  close.addEventListener('click',()=>{if(!save.disabled){if(leave)leave();else box.remove();}});
  save.addEventListener('click',async()=>{
    if(save.disabled||fetching||!live())return;
    const data={name:value('n'),email:value('e'),iban:value('i'),holder:value('h')};
    if(!box.querySelector('[data-fk-ce]').checkValidity()){box.querySelector('[data-fk-ce]').reportValidity();return;}
    if(!data.name||(group&&!isEdit&&!data.email)){error.textContent=group?'Gib Name und E-Mail ein.':'Gib einen Namen ein.';return;}
    save.disabled=true; close.disabled=true; fetching=true;error.textContent='';
    try{
      const saved=await fkContactRpc(isEdit?'edit':'create',group,id,data);
      let text=isEdit?'Kontakt aktualisiert.':'Kontakt gespeichert.';
      if(group&&!isEdit&&!saved?.sent){
        try {await fkSendContactInvite(id);text='Kontakt gespeichert · Einladung an Brevo übergeben.';}
        catch(e){text='Kontakt gespeichert. '+fkContactError(e);}
      }
      if(!live())return;
      box.remove();
      added({id,name:data.name});
      info(text);
    }catch(e){if(live())error.textContent=fkContactError(e);}
    finally{save.disabled=false;close.disabled=false;fetching=false;}
  });
  fkMarkRequiredLabels(box);
  box.querySelector('[data-fk-cn]').focus();
}
async function fkSendContactInvite(id){
  const {error}=await fkInviteDeadline(client.functions.invoke('familienkonto-kontakt-einladung',{body:{id}}),19000,'FK-CONTACT-MAIL');
  if(error){
    const detail=await error.context?.json?.().catch(()=>null);
    throw Error(detail?.message||'Einladungsversand nicht bestätigt. Du kannst es in der Gruppenliste erneut versuchen.');
  }
}
function fkAddToSelect(select,c,group){
  const value='contact:'+c.id;
  let opt=[...select.options].find(x=>x.value===value);
  if(!opt){opt=new Option(c.name+(group?' · vorgemerkt':''),value);select.add(opt);}
  return opt;
}
function fkBindContactPlus(form,group){
  const select=form.elements.namedItem('person');
  const label=select?.closest('label');
  if(!label) return;
  const here=fkContactContext(group);
  const current=()=>here() && form.isConnected && modal.open;
  if(group!==null)fkContactRpc('list',group).then(book=>{
    if(current())book.contacts.filter(c=>!c.linked&&!c.archived).forEach(c=>fkAddToSelect(select,c,group));
  }).catch(()=>{});
  if(group!==null&&me.role!=='admin') return;
  const row=document.createElement('div');row.className='fk-contact-select-row';
  label.before(row);row.append(label);
  const add=fkPlus(group?'Person einladen':'Person hinzufügen');row.append(add);
  add.addEventListener('click',()=>{
    if(!current()||fetching)return;
    fkOpenContactPopup(group,c=>{
      if(!current())return;
      select.value=fkAddToSelect(select,c,group).value;
      select.dispatchEvent(new Event('change',{bubbles:true}));
    });
  });
}
function fkEnhanceContactDialog(){
  if(demo||!fkContactActor||!modal.open)return;
  const form=modal.querySelector('form[data-form="new"]');
  if(form&&!fkContactSolo&&familyId){
    fkBindContactPlus(form,familyId);
    return;
  }
  const roster=modal.querySelector('.fk-member-list[data-fk-family-roles]');
  if(roster&&!fkContactSolo&&familyId)fkAttachContactRoster(roster,familyId);
}
function fkAttachContactRoster(roster,group){
  const here=fkContactContext(group);
  fkAddGroupKindPanel(roster,group);
  const panel=document.createElement('div');panel.className='stack fk-contact-roster';roster.append(panel);
  const redraw=()=>{
    void fkContactRpc('roster',group).then(rows=>{
      if(!here()||!panel.isConnected||!modal.open)return;
      panel.innerHTML=`${rows.length?'<h2>Vorgemerkt</h2>':''}<div class="stack" data-fk-roster-rows>
        ${rows.map(c=>`<div class="person fk-family-role-row"><div class="fk-family-role-name"><strong>${esc(c.name)}</strong><br><span class="small muted">${c.expired?'Einladung abgelaufen':c.sent?'Eingeladen · Beitritt offen':'Vorgemerkt · Versand nicht bestätigt'}</span></div>
          ${c.own&&me.role==='admin'?`<div class="fk-family-role-icons"><button type="button" class="button subtle fk-icon-button" data-fk-contact-mail="${esc(c.id)}" aria-label="Einladung senden" title="Einladung senden">${svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>')}</button>
          <button type="button" class="button subtle fk-icon-button" data-fk-contact-edit="${esc(c.id)}" aria-label="Kontakt verwalten" title="Kontakt verwalten">${svg('<path d="m4 16 10-10 4 4L8 20H4v-4Zm9-9 4 4"/>')}</button></div>`:''}</div>`).join('')}
        </div><div data-fk-roster-add></div>`;
      panel.querySelectorAll('[data-fk-contact-mail]').forEach(b=>b.addEventListener('click',async()=>{
        if(fetching||b.disabled||!window.confirm('Einladung erneut an dieselbe Adresse senden? Der alte Link wird ungültig.'))return;
        b.disabled=true;fetching=true;
        try{await fkSendContactInvite(b.dataset.fkContactMail);if(panel.isConnected){info('Einladung an Brevo übergeben.');redraw();}}
        catch(e){if(panel.isConnected)info(fkContactError(e));}
        finally{b.disabled=false;fetching=false;}
      }));
      panel.querySelectorAll('[data-fk-contact-edit]').forEach(b=>b.addEventListener('click',()=>fkManageContact(group,b.dataset.fkContactEdit,openFamily)));
      if(me.role==='admin'){
        const holder=panel.querySelector('[data-fk-roster-add]'), plus=fkPlus('Person einladen');
        holder.append(plus);
        plus.addEventListener('click',()=>{if(!fetching)fkOpenContactPopup(group,redraw);});
      }
    }).catch(()=>{if(panel.isConnected)panel.textContent='Vorgemerkte Kontakte konnten nicht geladen werden.';});
  };
  redraw();
}
async function fkOpenContactBook(group){
  const here=fkContactContext(group);
  if(!here())return;
  show('Private Personen','<div class="stack" data-fk-solo-book-panel></div>',{back:me?.active?'account':'fk-solo-account'});
  const panel=modal.querySelector('[data-fk-solo-book-panel]');
  const redraw=async()=>{
    try{
      const book=await fkContactRpc('list',group);
      if(!here()||!panel.isConnected)return;
      panel.innerHTML=`<div class="list">${book.contacts.filter(c=>!c.archived).map(c=>
        `<button type="button" class="button subtle fk-settings-row" data-fk-contact-edit="${esc(c.id)}"><span>${esc(c.name)}</span>${chevron}</button>`).join('')||'<p class="small muted">Noch keine Kontakte.</p>'}</div>`;
      const plus=fkPlus('Person hinzufügen');panel.append(plus);
      plus.addEventListener('click',()=>{if(!fetching)fkOpenContactPopup(group,()=>{void redraw();void fkRenderSolo();});});
      panel.querySelectorAll('[data-fk-contact-edit]').forEach(b=>b.addEventListener('click',()=>fkManageContact(group,b.dataset.fkContactEdit,()=>fkOpenContactBook(group))));
    }catch(e){if(panel.isConnected)panel.textContent=fkContactError(e);}
  };
  await redraw();
}
async function fkManageContact(group,id,back){
  const here=fkContactContext(group);
  if(!here()||fetching)return;
  show('Kontakt verwalten','<div class="stack" data-fk-manage-contact><p class="small muted">Wird geladen …</p></div>');
  const panel=modal.querySelector('[data-fk-manage-contact]');
  try{
    const c=await fkContactRpc('details',group,id);
    if(!here()||!panel.isConnected||!modal.open)return;
    const slot=document.createElement('div'), archive=document.createElement('button');
    archive.type='button';archive.className='button subtle danger';archive.textContent='Kontakt archivieren';
    panel.replaceChildren(slot,archive);
    fkInlineContact(slot,group,()=>{back();if(group===null)void fkRenderSolo();},c,id);
    archive.addEventListener('click',async()=>{
      if(fetching||!window.confirm('Kontakt archivieren? Alte Posten bleiben im Verlauf. Eine offene Einladung wird ungültig.'))return;
      fetching=true;archive.disabled=true;
      try{await fkContactRpc('archive',group,id);if(here()&&panel.isConnected){back();if(group===null)void fkRenderSolo();info('Kontakt archiviert.');}}
      catch(e){if(panel.isConnected)info(fkContactError(e));}
      finally{fetching=false;archive.disabled=false;}
    });
  }catch(e){if(panel.isConnected)panel.textContent=fkContactError(e);}
}
function fkOpenSoloPost(contacts){
  show('Neuer Posten',`<form class="stack" data-fk-solo-form data-request="${uid()}">
    <label class="field">Richtung<select name="side"><option value="pay">Ich zahle</option><option value="get">Ich bekomme</option></select></label>
    <label class="field">Kontakt<select name="person" required><option value="">Kontakt wählen</option>${contacts.map(c=>
      `<option value="contact:${esc(c.id)}" ${fkContactSelection===c.id||contacts.length===1?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label>
    ${fkFields()}<label class="field">Wiederholung<select name="cadence"><option value="once">Einmalig</option><option value="month">Monatlich</option><option value="year">Jährlich</option></select></label>
    <label class="field" data-fk-solo-count hidden>Termine<input name="instances" type="number" min="2" max="24" value="2" disabled required></label>
    <p class="form-error" role="alert"></p><button class="button primary" type="submit">Posten speichern</button></form>`);
  const form=modal.querySelector('form[data-fk-solo-form]');
  fkBindContactPlus(form,null);
  form.elements.cadence.addEventListener('change',()=>{
    const mode=form.elements.cadence.value, count=form.elements.instances;
    count.disabled=mode==='once';count.max=mode==='year'?10:24;
    count.closest('label').hidden=count.disabled;
    if(+count.value>+count.max)count.value=count.max;
  });
}
modal.addEventListener('submit',event=>{
  const form=event.target;
  const solo=!!form.matches?.('[data-fk-solo-form]');
  if(!solo && !form.matches?.('form[data-form="new"]'))return;
  const person=form.elements.namedItem('person')?.value||'';
  if(!solo&&!person.startsWith('contact:'))return;
  event.preventDefault();event.stopImmediatePropagation();
  if(fetching||!person.startsWith('contact:'))return;
  const group=solo?null:familyId;
  const here=fkContactContext(group), submit=event.submitter||form.querySelector('[type="submit"]');
  const live=()=>here()&&form.isConnected&&modal.open;
  if(!live())return;
  const notice=form.querySelector('.form-error');
  if(!solo&&form.hasAttribute('data-fk-file-selected')){
    if(notice)notice.textContent='Anhänge gehen nur bei echten Gruppenmitgliedern. Entferne den Anhang oder wähle ein Mitglied.';
    return;
  }
  void (async()=>{
    fetching=true;if(submit)submit.disabled=true;
    try{
      const data=new FormData(form);
      const cadence=String(data.get('cadence')||'once');
      const count=cadence==='once'?1:Number(data.get('instances')??data.get('count'));
      form.dataset.request ||= uid();
      await fkContactRpc('post',group,person.slice(8),{request:form.dataset.request,
        title:data.get('title'),side:data.get('side'),amount:cents(data.get('amount')),due:data.get('due'),cadence,count});
      if(!live())return;
      modal.close();info('Privater Kontaktposten gespeichert.');
      if(solo)void fkRenderSolo();else fkContactFamilyPosts(root.querySelector('[data-fk-family-contact-posts]'));
    }catch(e){if(live()&&notice)notice.textContent=fkContactError(e);}
    finally{fetching=false;if(submit)submit.disabled=false;}
  })();
},true);
function fkOpenContactPost(group,c,p,refresh){
  const here=fkContactContext(group);
  if(!here())return;
  const isOpen=p.state==='open', out=p.side==='pay';
  show(p.title,`<div class="stack" data-fk-contact-detail><p class="small muted">${out?'An':'Von'} ${esc(c.name)} · ${shortDay(p.due)}${group?' · Privater Kontaktposten':''}</p>
    <div class="panel fk-payment-summary"><strong class="sum">${money(p.amount)}</strong><span class="small muted">${isOpen?'Offen':p.state==='paid'?'Manuell erfasst':'Storniert'}</span></div>
    ${isOpen?`<div class="fk-payment-actions">${out?'<button type="button" class="button primary" data-fk-contact-qr>Mit GiroCode zahlen</button>':''}
      <button type="button" class="button subtle" data-fk-contact-update="paid">${out?'Schon überwiesen?':'Schon erhalten?'}</button>
      <details class="fk-payment-more"><summary>Weitere Optionen</summary><div class="stack">
        <button type="button" class="button subtle danger" data-fk-contact-update="cancelled">Posten stornieren</button>
        ${p.series_id?'<button type="button" class="button subtle danger" data-fk-contact-update="cancel-series">Künftige Serientermine stornieren</button>':''}
      </div></details></div>`:''}<div data-fk-contact-qr-panel></div><p class="form-error" role="status"></p></div>`);
  const panel=modal.querySelector('[data-fk-contact-detail]'), note=panel.querySelector('[role="status"]');
  const live=()=>here()&&panel.isConnected&&modal.open;
  panel.querySelectorAll('[data-fk-contact-update]').forEach(b=>b.addEventListener('click',async()=>{
    const action=b.dataset.fkContactUpdate;
    const question=action==='paid'?(out?'Hast du den ganzen Betrag überwiesen?':'Ist der ganze Betrag eingegangen?'):
      action==='cancel-series'?'Alle offenen Serientermine ab morgen stornieren?':'Diesen Kontaktposten stornieren?';
    if(fetching||!live()||!window.confirm(question))return;
    b.disabled=true;fetching=true;
    try{
      const result=await fkContactRpc(action,group,p.id,{scope:'future'});
      if(live()){modal.close();info(action==='cancel-series'?`${result} Termine storniert.`:action==='paid'?'Manuell erfasst.':'Posten storniert.');refresh();}
    }catch(e){if(live())note.textContent=fkContactError(e);}
    finally{b.disabled=false;fetching=false;}
  }));
  panel.querySelector('[data-fk-contact-qr]')?.addEventListener('click',async e=>{
    const button=e.currentTarget;
    if(button.disabled||fetching||!live())return;
    button.disabled=true;
    try{
      const bank=await fkContactRpc('bank',group,p.id);
      if(!live())return;
      const qr=panel.querySelector('[data-fk-contact-qr-panel]');
      if(!bank){qr.textContent='Keine IBAN gespeichert. Hinterlege sie im Kontakt, um einen GiroCode zu erstellen.';return;}
      qr.innerHTML=`<div class="panel stack fk-contact-bank"><strong>Manuell erfasste Bankverbindung</strong><p>${esc(bank.holder)} · ${esc(bank.iban.match(/.{1,4}/g).join(' '))}</p>
        <p class="small muted">Gleiche Empfänger und IBAN direkt mit der Person ab. Gib die Überweisung nur in deiner Banking-App frei.</p>
        <button type="button" class="button subtle" data-fk-contact-verified>Abgeglichen · GiroCode anzeigen</button></div>`;
      qr.querySelector('[data-fk-contact-verified]').addEventListener('click',async event=>{
        const confirm=event.currentTarget; if(confirm.disabled||!live())return;
        confirm.disabled=true;
        try{
          const fresh=await fkContactRpc('bank',group,p.id);
          if(!live()||!confirm.isConnected)return;
          if(!fresh||['holder','iban','amount','purpose'].some(k=>fresh[k]!==bank[k])){
            qr.textContent='Die Daten haben sich geändert. Öffne den GiroCode erneut.';return;
          }
          const base=['BCD','002','1','SCT','',bank.holder,bank.iban,`EUR${Math.floor(bank.amount/100)}.${pad(bank.amount%100)}`,'',''];
          let ref='';for(const ch of bank.purpose){
            const next=ref+ch;
            if(new TextEncoder().encode([...base,next].join('\n')).length>331)break;
            ref=next;
          }
          const url=fkBankQrImage([...base,ref].join('\n'));
          const img=document.createElement('img');img.src=url;img.alt='GiroCode';img.className='fk-contact-qr';
          const save=document.createElement('a');save.className='button primary';save.href=url;save.download='familienkonto-girocode.png';save.textContent='GiroCode speichern';
          confirm.replaceWith(img,save);
        }catch{if(live())note.textContent='GiroCode konnte nicht erstellt werden.';}
        finally{confirm.disabled=false;}
      });
    }catch(e2){if(live())note.textContent=fkContactError(e2);}
    finally{button.disabled=false;}
  });
}

// Familienkonto: kompakte Gruppen und private Standardbank
var fkSoloFilter, fkSecondDialogOpen;

function fkUiCopy(value){
  const verySpecific={
    'Super-Familienadmin':'Gruppenleitung','Super-Familienadmins':'Gruppenleitungen',
    'Familienadmins':'Gruppenadmins','Familienadmin':'Gruppenadmin',
    'Familienleitung':'Gruppenleitung','Familienmitgliedern':'Gruppenmitgliedern',
    'Familienmitglieder':'Gruppenmitglieder','Familienmitglied':'Gruppenmitglied',
    'Familienkontakt':'Gruppenkontakt','Familienkontakten':'Gruppenkontakten',
    'Familiennamen':'Gruppennamen','Familienname':'Gruppenname',
    'Familienzugangs':'Gruppenzugangs','Familienzugang':'Gruppenzugang',
    'Familienrolle':'Gruppenrolle','Familienrollen':'Gruppenrollen',
    'Familiensummen':'Gruppensummen','Familieneinkauf':'Gemeinsamer Einkauf',
    'Beispielfamilie':'Beispielgruppe','Familienkonto':'Zahlungskonto',
    'Familien':'Gruppen','Familie':'Gruppe','familien':'gruppen','familie':'gruppe'
  };
  return String(value).replace(/\b(?:Super-Familienadmins?|Familienadmins?|Familienleitung|Familienmitglied(?:ern|er)?|Familienkontakt(?:en)?|Familiennamen?|Familienzugangs?|Familienrollen?|Familiensummen|Familieneinkauf|Beispielfamilie|Familienkonto|Familien|Familie|familien|familie)\b/g,m=>verySpecific[m]);
}

function fkMarkRequiredLabels(scope){
  scope.querySelectorAll('label.field').forEach(label=>{
    const control=label.querySelector(':scope > input, :scope > select, :scope > textarea');
    if(!control?.required || label.querySelector('[data-fk-required]')) return;
    const node=[...label.childNodes].find(n=>n.nodeType===3 && n.textContent.trim());
    if(!node || node.textContent.trim().endsWith('*')) return;
    const text=document.createElement('span');
    text.textContent=node.textContent.trim();
    const star=document.createElement('span');
    star.dataset.fkRequired='';star.setAttribute('aria-hidden','true');star.textContent=' *';
    text.append(star);node.replaceWith(text);
  });
}

function fkSecondDialog(title){
  if(fkSecondDialogOpen || fetching || replacingPage) return null;
  const dialog=document.createElement('dialog');
  const trigger=document.activeElement;
  dialog.className='fk-second-dialog';
  dialog.setAttribute('aria-labelledby','fk-secondary-title');
  dialog.innerHTML=`<div class="stack"><div class="dialog-header"><h2 id="fk-secondary-title">${esc(title)}</h2>
    <div class="fk-dialog-actions"><button type="button" class="button subtle fk-icon-button" data-fk-second-back
    aria-label="Zurück" title="Zurück">${svg('<path d="M19 12H5m7-7-7 7 7 7"/>')}</button></div></div><div data-fk-second-body></div></div>`;
  document.body.append(dialog);
  fkSecondDialogOpen=dialog;
  const leave=()=>{
    if(fetching) return;
    const dirty=[...dialog.querySelectorAll('input,textarea,select')].some(e=>!e.readOnly && e.value!==e.defaultValue);
    if(!dirty || window.confirm('Ungespeicherte Eingaben verwerfen?')) dialog.close();
  };
  dialog.querySelector('[data-fk-second-back]').addEventListener('click',leave);
  dialog.addEventListener('cancel',e=>{e.preventDefault();leave();});
  const backdrop=e=>{
    if(e.target!==dialog) return false;
    const b=dialog.getBoundingClientRect();
    return e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom;
  };
  let outside=false;
  dialog.addEventListener('pointerdown',e=>{outside=e.isPrimary && e.button===0 && backdrop(e);});
  dialog.addEventListener('pointercancel',()=>{outside=false;});
  dialog.addEventListener('click',e=>{if(outside && backdrop(e))leave();outside=false;});
  dialog.addEventListener('close',()=>{
    if(fkSecondDialogOpen===dialog) fkSecondDialogOpen=null;
    dialog.remove();
    if(trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({preventScroll:true});
  },{once:true});
  try { dialog.showModal(); }
  catch(e){fkSecondDialogOpen=null;dialog.remove();throw e;}
  return {dialog,body:dialog.querySelector('[data-fk-second-body]'),leave};
}

function fkOpenContactPopup(group, afterSave){
  const here=fkContactContext(group);
  if(!here() || (group!==null && me?.role!=='admin')) return;
  const popup=fkSecondDialog(group?'Person einladen':'Person anlegen');
  if(!popup) return;
  fkInlineContact(popup.body,group,c=>{
    popup.dialog.close();
    if(here())afterSave?.(c);
  },null,null,popup.leave);
  fkMarkRequiredLabels(popup.body);
  popup.dialog.addEventListener('keydown',e=>{
    if(e.key==='Enter' && e.target.matches?.('input')){
      e.preventDefault();popup.body.querySelector('[data-fk-cn-save]')?.click();
    }
  });
}

function fkContactFilterRows(rows, key){
  const today=fkBerlinDay();
  const end=new Date(`${today}T12:00:00Z`);end.setUTCDate(end.getUTCDate()+29);
  const through=end.toISOString().slice(0,10);
  return rows.filter(p=>key==='done'?p.state!=='open':p.state==='open'&&
    (key==='late'?p.due<today:key==='soon'?p.due>=today&&p.due<=through:
     key==='pay'?p.side==='pay':key==='get'?p.side==='get':true));
}

function fkAddGroupToolbar(){
  const slot=root.querySelector('[data-fk-group-add]');
  if(!slot || !familyId || demo || me?.role!=='admin') return;
  const group=familyId, add=fkPlus('Person einladen');slot.replaceWith(add);
  add.addEventListener('click',()=>fkOpenContactPopup(group,()=>render()));
}

function fkGroupKindApi(action,args={}){
  return fkInviteDeadline(familyData('fk_group_kind',{action_arg:action,...args}),8000,'FK-GROUP-KIND');
}

function fkDecorateSpacePicker(){
  const panel=modal.querySelector('[data-fk-spaces]');
  if(!panel)return;
  const actor=fkContactActor;
  void fkGroupKindApi('list').then(rows=>{
    if(fkContactActor!==actor||!panel.isConnected||!modal.open)return;
    const types=new Map(rows.map(x=>[x.id,x.kind]));
    panel.querySelectorAll('button[data-fk-space]').forEach(b=>{
      const kind=types.get(b.dataset.fkSpace);
      if(!kind)return;
      const label=b.querySelector('span'), sub=document.createElement('small');
      sub.className='small muted';sub.textContent=kind;
      label.append(document.createElement('br'),sub);
    });
  }).catch(()=>{});
}

function fkGroupKindField(value=''){
  const field=document.createElement('label');field.className='field';
  field.innerHTML=`Gruppentyp<input name="group_type" maxlength="32" placeholder="z. B. WG, Reise oder Verein" value="${esc(value)}">`;
  return field;
}

function fkAddGroupKindPanel(roster,group){
  const here=fkContactContext(group), slot=document.createElement('div');
  slot.className='fk-kind-panel'; roster.prepend(slot);
  void fkGroupKindApi('list').then(rows=>{
    if(!here()||!slot.isConnected)return;
    const data=rows.find(x=>x.id===group);
    if(!data)return;
    if(data.kind){ const tag=document.createElement('span');tag.className='badge';tag.textContent=data.kind;slot.append(tag); }
    if(!data.can_edit)return;
    const b=document.createElement('button');b.type='button';b.className='button subtle';b.textContent='Gruppentyp ändern';slot.append(b);
    b.addEventListener('click',()=>{
      if(!here()||!slot.isConnected)return;
      const popup=fkSecondDialog('Gruppentyp ändern');if(!popup)return;
      const form=document.createElement('form');form.className='stack';
      form.append(fkGroupKindField(data.kind||''));
      form.insertAdjacentHTML('beforeend','<p class="form-error" role="alert"></p><button type="submit" class="button primary">Speichern</button>');
      popup.body.append(form);
      form.addEventListener('submit',async e=>{
        e.preventDefault();e.stopPropagation();if(fetching||!here())return;
        fetching=true;
        const submit=form.querySelector('button');submit.disabled=true;
        try{await fkGroupKindApi('save',{family_arg:group,kind_arg:form.elements.group_type.value});
          if(here()&&popup.dialog.open){popup.dialog.close();openFamily();info('Gruppentyp gespeichert.');}
        }catch(e){if(form.isConnected)form.querySelector('p').textContent=message(e);}
        finally{fetching=false;submit.disabled=false;}
      });
    });
  }).catch(()=>{});
}

function fkShowSoloAccount(){
  show('',`<div class="fk-account-actions">
    ${settingsRow('Bankverbindung für Gruppen','','fk-shared-bank')}
    ${settingsRow('Private Personen verwalten','','fk-solo-book')}
    ${btn('Abmelden','logout')}
  </div>`,{variant:'account',leading:'<h2 id="dialog-title" class="sr-only">Konto</h2>'});
}

async function fkOpenSharedBank(){
  const actor=fkContactActor;
  if(!actor||demo||inviteToken)return;
  const back=me?.active?'profile':'fk-solo-account';
  show('Bankverbindung für Gruppen','<p data-fk-default-bank>Wird geladen …</p>',{back});
  const loading=modal.querySelector('[data-fk-default-bank]');
  try{
    const bank=await fkInviteDeadline(familyData('fk_bank_default_self'),8000,'FK-BANK-DEFAULT');
    if(fkContactActor!==actor||!loading.isConnected||!modal.open)return;
    show('Bankverbindung für Gruppen',`<form class="stack" data-fk-default-bank-form>
      <p class="small muted">Nur wer dir in einer eurer Gruppen einen offenen Betrag schuldet, kann diese IBAN beim Bezahlen sehen. Eine dort separat gespeicherte IBAN hat Vorrang.</p>
      <label class="field">Kontoinhaber laut Bank<input name="holder" maxlength="70" value="${esc(bank?.holder)}" required autocomplete="off"></label>
      <label class="field">IBAN<input name="iban" maxlength="48" value="${esc(bank?.iban)}" required autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
      <p class="form-error" role="alert"></p><button class="button primary" type="submit" value="save">Für meine Gruppen speichern</button>
      ${bank?'<button class="button subtle danger" type="submit" value="remove" formnovalidate>Gruppenübergreifende IBAN entfernen</button>':''}
    </form>`,{back});
    const form=modal.querySelector('[data-fk-default-bank-form]');
    form.addEventListener('submit',async e=>{
      e.preventDefault();e.stopPropagation();
      if(fetching||fkContactActor!==actor)return;
      const remove=e.submitter?.value==='remove';
      if(remove&&!window.confirm('Gruppenübergreifende IBAN entfernen? Separat hinterlegte Bankverbindungen bleiben gültig.'))return;
      const args=remove?{action_arg:'remove'}:{action_arg:'save',holder_arg:form.elements.holder.value,iban_arg:form.elements.iban.value};
      const controls=[...form.querySelectorAll('button')];fetching=true;controls.forEach(b=>b.disabled=true);
      try {
        await fkInviteDeadline(familyData('fk_bank_default_self',args),10000,'FK-BANK-DEFAULT');
        if(form.isConnected&&modal.open&&fkContactActor===actor){modal.close();info(remove?'Standard-Bankverbindung entfernt.':'Standard-Bankverbindung gespeichert.');}
      }catch(e){if(form.isConnected)form.querySelector('[role="alert"]').textContent=message(e);}
      finally{fetching=false;controls.forEach(b=>b.disabled=false);}
    });
  }catch(e){if(loading.isConnected)loading.textContent=message(e);}
}
