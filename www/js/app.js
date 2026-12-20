/* Scadenze & Garanzie Casa — logica app (vanilla JS, offline-first) */
'use strict';

// ==================== COSTANTI & UTILITY ====================
const PRO_PRODUCT_ID = 'scadenze_pro_lifetime';
const FREE_LIMITS = { containers: 1, items: 10, photosPerItem: 1 };
const PRIVACY_URL = 'https://www.ariachiaraweb.it/app/privacy-policy';
const CAT_LABEL = { manutenzione: 'Manutenzione', scadenza: 'Scadenza', garanzia: 'Garanzia', spesa_comune: 'Spesa comune' };
const TIPO_LABEL = { immobile: 'Immobile', veicolo: 'Veicolo', condominio: 'Condominio', altro: 'Altro' };
const TIPO_ICON = { immobile: '🏠', veicolo: '🚗', condominio: '🏢', altro: '📦' };
const TEMPLATES = [
  { n: 'Revisione caldaia', cat: 'manutenzione', ric: 12 }, { n: 'Bollo auto', cat: 'scadenza', ric: 12 },
  { n: 'Assicurazione', cat: 'scadenza', ric: 12 }, { n: 'Revisione auto', cat: 'scadenza', ric: 24 },
  { n: 'Garanzia elettrodomestico', cat: 'garanzia', ric: 24 }, { n: 'Pulizia filtri clima', cat: 'manutenzione', ric: 6 },
  { n: 'Spesa scale', cat: 'spesa_comune', ric: 0 }
];
const TAB_TITLE = { home: 'Scadenze', beni: 'Beni', archivio: 'Archivio e spese', impostazioni: 'Impostazioni' };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const fmtEur = (n) => (Number(n) || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => toISO(new Date());
const parseISO = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDate = (s) => (s ? s.split('-').reverse().join('/') : '—');
const daysUntil = (s) => Math.round((parseISO(s) - parseISO(todayISO())) / 86400000);
function addMonthsISO(s, months) {
  const d = parseISO(s); const day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toISO(d);
}

function isNativeApp() {
  try { return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()); }
  catch (e) { return false; }
}
function getCapPlugin(name) { return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null; }
function isCancelError(err) {
  const msg = String((err && (err.message || err.errorMessage)) || err || '').toLowerCase();
  return (err && err.name === 'AbortError') || msg.includes('cancel');
}

let toastTimer;
function toast(msg, isErr) {
  const t = $('toast'); t.textContent = msg; t.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 3200);
}

// ==================== DATABASE (IndexedDB via idb-keyval) ====================
const stores = {
  containers: idbKeyval.createStore('scadenze-containers', 'kv'),
  items: idbKeyval.createStore('scadenze-items', 'kv'),
  attachments: idbKeyval.createStore('scadenze-attachments', 'kv'),
  settings: idbKeyval.createStore('scadenze-settings', 'kv')
};
const DEFAULT_SETTINGS = { proUnlocked: false, intestazionePdf: '', ultimoBackup: null, notificheAttive: false, avvisoGiornoStesso: true };
const state = { containers: [], items: [], attachments: [], settings: { ...DEFAULT_SETTINGS } };

async function loadAll() {
  state.containers = await idbKeyval.values(stores.containers);
  state.items = await idbKeyval.values(stores.items);
  state.attachments = await idbKeyval.values(stores.attachments);
  state.settings = { ...DEFAULT_SETTINGS, ...((await idbKeyval.get('main', stores.settings)) || {}) };
  state.containers.sort((a, b) => String(a.dataCreazione).localeCompare(String(b.dataCreazione)));
}
const saveSettings = () => idbKeyval.set('main', state.settings, stores.settings);
const putContainer = (c) => idbKeyval.set(c.id, c, stores.containers);
const putItem = (i) => idbKeyval.set(i.id, i, stores.items);
const putAttachment = (a) => idbKeyval.set(a.id, a, stores.attachments);

// ==================== PIANO FREE / PRO & PAYWALL ====================
const isPro = () => Boolean(state.settings.proUnlocked);
const attsOf = (itemId) => state.attachments.filter((a) => a.itemId === itemId);

// Adatta il paywall allo stato della licenza: se già PRO niente prezzo né pulsanti d'acquisto
function updatePaywallUI() {
  const pro = isPro();
  $('paywall-title').textContent = pro ? 'Versione PRO attiva ⭐' : 'Passa a PRO ⭐';
  ['paywall-price', 'pw-buy', 'pw-restore', 'pw-notnow'].forEach((id) => $(id).classList.toggle('hidden', pro));
  $('pw-close').classList.toggle('hidden', !pro);
}
function showPaywall(reason) {
  $('paywall-reason').textContent = isPro() ? 'Hai già la versione PRO. Grazie! Ecco cosa è incluso:' : (reason || '');
  updatePaywallUI();
  openModal('modal-paywall');
}
// Ritorna true se l'utente è PRO; altrimenti mostra il paywall e ritorna false
function requirePro(reason) {
  if (isPro()) return true;
  showPaywall(reason);
  return false;
}

// ==================== MODALI & NAVIGAZIONE ====================
function openModal(id) { $(id).classList.add('open'); }
function closeModal(id) { $(id).classList.remove('open'); }

function switchTab(tab) {
  document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + tab));
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('screen-title').textContent = TAB_TITLE[tab];
  $('main').scrollTop = 0;
  renderAll();
}

// ==================== LOGICA SCADENZE ====================
function severity(item) {
  if (!item.dataScadenza || item.completata) return { cls: 'none', label: item.completata ? 'Completata' : 'Senza scadenza', badge: 'b-gray', days: null };
  const d = daysUntil(item.dataScadenza);
  if (d < 0) return { cls: 'red', label: `Scaduta da ${-d} gg`, badge: 'b-red', days: d };
  if (d === 0) return { cls: 'red', label: 'Scade oggi', badge: 'b-red', days: d };
  if (d <= 7) return { cls: 'orange', label: `Tra ${d} gg`, badge: 'b-orange', days: d };
  if (d <= 30) return { cls: 'amber', label: `Tra ${d} gg`, badge: 'b-amber', days: d };
  return { cls: 'green', label: `Tra ${d} gg`, badge: 'b-green', days: d };
}
const containerName = (id) => (state.containers.find((c) => c.id === id) || {}).nome || '—';
const itemYear = (i) => (i.dataAcquistoOIntervento || i.dataScadenza || '').slice(0, 4);
const containerStats = (cid) => {
  const its = state.items.filter((i) => i.containerId === cid);
  return { count: its.filter((i) => i.dataScadenza && !i.completata).length, total: its.reduce((s, i) => s + (Number(i.importo) || 0), 0), items: its };
};

// ==================== RENDER ====================
function itemRow(it, showContainer) {
  const sv = severity(it);
  return `<div class="item sev-${sv.cls}" data-item="${esc(it.id)}">
    <div class="body"><div class="t">${esc(it.titolo)}</div>
      <div class="small muted">${esc(CAT_LABEL[it.categoria] || '')}${showContainer ? ' · ' + esc(containerName(it.containerId)) : ''}${it.dataScadenza ? ' · ' + fmtDate(it.dataScadenza) : ''}${it.importo ? ' · ' + fmtEur(it.importo) : ''}</div>
${sv.days !== null && sv.days <= 30 ? `<div class="snz"><button data-action="snooze" data-id="${esc(it.id)}" data-days="7">Posticipa +7 gg</button><button data-action="snooze" data-id="${esc(it.id)}" data-days="30">+30 gg</button></div>` : ''}</div>
    <span class="badge ${sv.badge}">${esc(sv.label)}</span></div>`;
}

function renderHome() {
  const sel = $('home-filter'); const cur = sel.value;
  sel.innerHTML = '<option value="">Tutti i contenitori</option>' + state.containers.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
  sel.value = state.containers.some((c) => c.id === cur) ? cur : '';
  const year = String(new Date().getFullYear());
  const all = state.items;
  const active = all.filter((i) => i.dataScadenza && !i.completata);
  $('kpi-expired').textContent = active.filter((i) => daysUntil(i.dataScadenza) < 0).length;
  $('kpi-soon').textContent = active.filter((i) => { const d = daysUntil(i.dataScadenza); return d >= 0 && d <= 30; }).length;
  $('kpi-spent').textContent = fmtEur(all.filter((i) => itemYear(i) === year).reduce((s, i) => s + (Number(i.importo) || 0), 0));
  $('kpi-spent-label').textContent = 'Spese ' + year;
  $('home-list').classList.toggle('hidden', calView !== 'list'); $('cal-box').classList.toggle('hidden', calView !== 'cal');
  document.querySelectorAll('#home-view button').forEach((b) => b.classList.toggle('on', b.dataset.view === calView));
  if (calView === 'cal') renderCalendar();
  const list = active.filter((i) => !sel.value || i.containerId === sel.value).sort((a, b) => a.dataScadenza.localeCompare(b.dataScadenza));
  $('home-list').innerHTML = list.length ? list.map((i) => itemRow(i, !sel.value)).join('')
    : `<div class="empty">${state.containers.length ? 'Nessuna scadenza attiva.<br/>Tocca <b>+</b> per aggiungerne una.' : 'Benvenuto! Crea il tuo primo contenitore (casa, auto, condominio) dalla scheda <b>Beni</b>.'}</div>`;
}

function renderBeni() {
  $('beni-list').innerHTML = state.containers.length ? state.containers.map((c) => {
    const st = containerStats(c.id);
    return `<div class="card" data-cont="${esc(c.id)}">
      <div class="row between"><div class="row" style="cursor:pointer" data-action="edit-container" data-id="${esc(c.id)}"><span style="font-size:1.6rem">${TIPO_ICON[c.tipo] || '📦'}</span>
        <div><b>${esc(c.nome)}</b><div class="small muted">${esc(TIPO_LABEL[c.tipo] || '')}</div></div></div>
        <button class="btn sec sm" data-action="edit-container" data-id="${esc(c.id)}">Modifica</button></div>
      <div class="grid2 mt small"><div><span class="muted">Scadenze attive</span><br/><b>${st.count}</b></div><div><span class="muted">Totale speso</span><br/><b>${fmtEur(st.total)}</b></div></div>
      ${c.note ? `<p class="small muted">${esc(c.note)}</p>` : ''}
      <div class="row wrap mt">
        <button class="btn sm" data-action="export-container" data-id="${esc(c.id)}">Esporta PDF Riepilogo</button>
        <button class="btn sec sm" data-action="share-text" data-id="${esc(c.id)}">💬 Condividi testo / WhatsApp</button>
        <button class="btn sec sm" data-action="ics-container" data-id="${esc(c.id)}">📅 Aggiungi al Calendario</button>
        ${c.tipo === 'condominio' ? `<button class="btn sec sm" data-action="open-rip" data-id="${esc(c.id)}">Ripartizione Spese</button>` : ''}
      </div></div>`;
  }).join('') : '<div class="empty">Nessun contenitore. Creane uno con il pulsante qui sopra.</div>';
}

function renderArchivio() {
  const years = [...new Set(state.items.map(itemYear).filter(Boolean))].sort().reverse();
  const ysel = $('arc-year'); const cur = ysel.value;
  ysel.innerHTML = '<option value="">Tutti gli anni</option>' + years.map((y) => `<option>${y}</option>`).join('');
  ysel.value = years.includes(cur) ? cur : '';
  const q = $('arc-search').value.trim().toLowerCase(); const cat = $('arc-cat').value; const yr = ysel.value;
  const list = state.items.filter((i) => {
    if (cat && i.categoria !== cat) return false;
    if (yr && itemYear(i) !== yr) return false;
    if (!q) return true;
    return [i.titolo, i.fornitore, i.note, containerName(i.containerId), CAT_LABEL[i.categoria]].join(' ').toLowerCase().includes(q);
  }).sort((a, b) => (b.dataAcquistoOIntervento || b.dataScadenza || '').localeCompare(a.dataAcquistoOIntervento || a.dataScadenza || ''));
  $('arc-sum').textContent = fmtEur(list.reduce((s, i) => s + (Number(i.importo) || 0), 0));
  $('arc-list').innerHTML = list.length ? list.map((i) => itemRow(i, true)).join('') : '<div class="empty">Nessun risultato.</div>';
}

function renderSettings() {
  const pro = isPro();
  $('plan-badge').textContent = pro ? '⭐ PRO' : 'FREE';
  $('plan-badge').setAttribute('aria-label', pro ? 'Versione PRO attiva' : 'Piano Free: scopri PRO');
  $('btn-unlock-pro').classList.toggle('hidden', pro);
  $('set-restore').classList.toggle('sm', pro);
  updatePaywallUI();
  $('plan-badge').classList.toggle('pro', pro);
  $('license-status').textContent = pro ? 'Licenza PRO attiva: tutte le funzioni sono sbloccate. Grazie!'
    : `Piano Free: ${FREE_LIMITS.containers} contenitore, ${FREE_LIMITS.items} schede, ${FREE_LIMITS.photosPerItem} foto per scheda. PRO: 5,99 € una tantum.`;
  $('sim-box').classList.toggle('hidden', isNativeApp());
  $('sim-select').value = pro ? 'pro' : 'free';
  $('set-notif').checked = Boolean(state.settings.notificheAttive) && pro;
  $('set-same').checked = state.settings.avvisoGiornoStesso !== false;
  $('app-version').textContent = window.APP_VERSION ? `v${window.APP_VERSION.name} (build ${window.APP_VERSION.code})` : '';
  $('set-header').value = state.settings.intestazionePdf || '';
  $('last-backup').textContent = state.settings.ultimoBackup ? 'Ultimo backup: ' + new Date(state.settings.ultimoBackup).toLocaleString('it-IT') : 'Nessun backup eseguito.';
}

function renderAll() { renderHome(); renderBeni(); renderArchivio(); renderSettings(); }

// ==================== CONTENITORI ====================
function openContainerForm(id) {
  const c = state.containers.find((x) => x.id === id);
  if (!c && !isPro() && state.containers.length >= FREE_LIMITS.containers) {
    return showPaywall('Il piano Free permette 1 solo contenitore. Passa a PRO per averne quanti vuoi.');
  }
  $('cont-title').textContent = c ? 'Modifica contenitore' : 'Nuovo contenitore';
  $('c-id').value = c ? c.id : '';
  $('c-nome').value = c ? c.nome : '';
  $('c-tipo').value = c ? c.tipo : 'immobile';
  $('c-note').value = c ? c.note || '' : '';
  $('btn-del-cont').classList.toggle('hidden', !c);
  openModal('modal-container');
}

async function saveContainer() {
  const nome = $('c-nome').value.trim();
  if (!nome) return toast('Inserisci un nome', true);
  const id = $('c-id').value;
  let c = state.containers.find((x) => x.id === id);
  if (!c) {
    if (!isPro() && state.containers.length >= FREE_LIMITS.containers) return showPaywall('Il piano Free permette 1 solo contenitore.');
    c = { id: uid(), dataCreazione: new Date().toISOString() }; state.containers.push(c);
  }
  Object.assign(c, { nome, tipo: $('c-tipo').value, note: $('c-note').value.trim() });
  await putContainer(c);
  closeModal('modal-container'); renderAll(); toast('Contenitore salvato');
}

async function deleteContainer() {
  const id = $('c-id').value; const c = state.containers.find((x) => x.id === id); if (!c) return;
  const its = state.items.filter((i) => i.containerId === id);
  if (!confirm(`Eliminare "${c.nome}" e le sue ${its.length} schede (con allegati)?`)) return;
  for (const it of its) await removeItem(it.id, true);
  await idbKeyval.del(id, stores.containers);
  state.containers = state.containers.filter((x) => x.id !== id);
  closeModal('modal-container'); renderAll(); await rescheduleNotifications(); toast('Contenitore eliminato');
}

// ==================== SCHEDE ====================
let formAtts = []; // allegati della scheda in modifica: {id, blobBase64, etichetta, data}

function openItemForm(id) {
  const it = state.items.find((x) => x.id === id);
  if (!it) {
    if (!state.containers.length) { toast('Crea prima un contenitore (es. Casa Principale)'); return openContainerForm(); }
    if (!isPro() && state.items.length >= FREE_LIMITS.items) {
      return showPaywall(`Il piano Free permette fino a ${FREE_LIMITS.items} schede. Passa a PRO per schede illimitate.`);
    }
  }
  $('item-title').textContent = it ? 'Modifica scheda' : 'Nuova scheda';
  $('f-id').value = it ? it.id : '';
  $('f-container').innerHTML = state.containers.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
  const homeSel = $('home-filter').value;
  $('f-container').value = it ? it.containerId : (homeSel || state.containers[0].id);
  $('f-titolo').value = it ? it.titolo : '';
  $('f-categoria').value = it ? it.categoria : 'scadenza';
  $('f-acq').value = it ? it.dataAcquistoOIntervento || '' : todayISO();
  $('f-scad').value = it ? it.dataScadenza || '' : '';
  $('f-ric').value = it ? String(it.ricorrenzaMesi || 0) : '0';
  const nd = it ? Number(it.notificaGiorniPrima) || 30 : 30;
  $('f-notif').value = [7, 15, 30].includes(nd) ? String(nd) : 'custom';
  $('f-notif-custom').value = [7, 15, 30].includes(nd) ? '' : nd;
  $('f-notif-custom').classList.toggle('hidden', $('f-notif').value !== 'custom');
  $('f-same').checked = it && it.avvisoGiornoStesso !== undefined ? Boolean(it.avvisoGiornoStesso) : state.settings.avvisoGiornoStesso !== false;
  $('tpl-wrap').classList.toggle('hidden', Boolean(it));
  $('tpl-chips').innerHTML = TEMPLATES.map((t, i) => `<button type="button" class="btn sec sm" style="white-space:nowrap" data-action="tpl" data-idx="${i}">${esc(t.n)}</button>`).join('');
  $('btn-ics').classList.toggle('hidden', !it || !it.dataScadenza);
  $('f-importo').value = it && it.importo ? it.importo : '';
  $('f-fornitore').value = it ? it.fornitore || '' : '';
  $('f-note').value = it ? it.note || '' : '';
  formAtts = it ? attsOf(it.id).map((a) => ({ ...a })) : [];
  renderThumbs();
  $('btn-del-item').classList.toggle('hidden', !it);
  $('btn-done').classList.toggle('hidden', !it || !it.dataScadenza);
  openModal('modal-item');
}

function renderThumbs() {
  $('f-thumbs').innerHTML = formAtts.map((a, idx) => `<div class="thumb"><img src="${a.blobBase64}" alt="" /><span>${esc(a.etichetta)}</span>
    <button type="button" data-action="rm-att" data-idx="${idx}" aria-label="Rimuovi">✕</button></div>`).join('');
}

// Comprime l'immagine via Canvas (max 1280px sul lato lungo) e ritorna una data URL JPEG
function compressImage(file, maxSide = 1280, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      const r = Math.min(1, maxSide / Math.max(img.width, img.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.width * r); cv.height = Math.round(img.height * r);
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url); resolve(cv.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Immagine non valida')); };
    img.src = url;
  });
}

function pickPhoto() {
  if (!isPro() && formAtts.length >= FREE_LIMITS.photosPerItem) {
    return showPaywall('Il piano Free permette 1 sola foto per scheda. Con PRO ne alleghi quante vuoi.');
  }
  $('f-att-file').click();
}

async function onPhotoChosen(ev) {
  const file = ev.target.files && ev.target.files[0]; ev.target.value = '';
  if (!file) return;
  if (!isPro() && formAtts.length >= FREE_LIMITS.photosPerItem) return showPaywall('Il piano Free permette 1 sola foto per scheda.');
  try {
    const blobBase64 = await compressImage(file);
    formAtts.push({ id: uid(), blobBase64, etichetta: $('f-att-label').value, data: todayISO() });
    renderThumbs();
  } catch (e) { toast('Impossibile leggere l\'immagine', true); }
}

async function saveItem() {
  const titolo = $('f-titolo').value.trim();
  if (!titolo) return toast('Inserisci un titolo', true);
  const id = $('f-id').value;
  let it = state.items.find((x) => x.id === id);
  if (!it) {
    if (!isPro() && state.items.length >= FREE_LIMITS.items) return showPaywall(`Il piano Free permette fino a ${FREE_LIMITS.items} schede.`);
    it = { id: uid() }; state.items.push(it);
  }
  if (!isPro() && formAtts.length > FREE_LIMITS.photosPerItem) formAtts = formAtts.slice(0, FREE_LIMITS.photosPerItem);
  Object.assign(it, {
    containerId: $('f-container').value, titolo, categoria: $('f-categoria').value,
    dataAcquistoOIntervento: $('f-acq').value || '', dataScadenza: $('f-scad').value || '',
    ricorrenzaMesi: Number($('f-ric').value), notificaGiorniPrima: readNotifDays(), avvisoGiornoStesso: $('f-same').checked,
    importo: $('f-importo').value ? Number($('f-importo').value) : 0,
    fornitore: $('f-fornitore').value.trim(), note: $('f-note').value.trim(), completata: Boolean(it.completata && it.dataScadenza === $('f-scad').value)
  });
  await putItem(it);
  await syncAttachments(it.id);
  closeModal('modal-item'); renderAll(); await rescheduleNotifications(); toast('Scheda salvata');
}

async function syncAttachments(itemId) {
  const keep = new Set(formAtts.map((a) => a.id));
  for (const old of attsOf(itemId)) if (!keep.has(old.id)) await idbKeyval.del(old.id, stores.attachments);
  state.attachments = state.attachments.filter((a) => a.itemId !== itemId);
  for (const a of formAtts) { const rec = { id: a.id, itemId, blobBase64: a.blobBase64, etichetta: a.etichetta, data: a.data }; await putAttachment(rec); state.attachments.push(rec); }
}

async function removeItem(id, silent) {
  for (const a of attsOf(id)) await idbKeyval.del(a.id, stores.attachments);
  state.attachments = state.attachments.filter((a) => a.itemId !== id);
  await idbKeyval.del(id, stores.items);
  state.items = state.items.filter((i) => i.id !== id);
  if (!silent) { renderAll(); await rescheduleNotifications(); }
}

async function deleteItem() {
  const id = $('f-id').value; const it = state.items.find((x) => x.id === id); if (!it) return;
  if (!confirm(`Eliminare "${it.titolo}"?`)) return;
  await removeItem(id); closeModal('modal-item'); toast('Scheda eliminata');
}

// Segna come fatta: se ricorrente rinnova la scadenza, altrimenti la marca come completata
async function doneItem() {
  const it = state.items.find((x) => x.id === $('f-id').value); if (!it || !it.dataScadenza) return;
  if (it.ricorrenzaMesi > 0) {
    let next = addMonthsISO(it.dataScadenza, it.ricorrenzaMesi);
    while (next <= todayISO()) next = addMonthsISO(next, it.ricorrenzaMesi);
    it.dataAcquistoOIntervento = todayISO(); it.dataScadenza = next; it.completata = false;
    toast('Rinnovata: prossima scadenza ' + fmtDate(next));
  } else { it.completata = true; toast('Segnata come completata'); }
  await putItem(it); closeModal('modal-item'); renderAll(); await rescheduleNotifications();
}

// ==================== NOTIFICHE LOCALI (PRO) ====================
async function rescheduleNotifications() {
  const LN = getCapPlugin('LocalNotifications');
  if (!isNativeApp() || !LN) return;
  try {
    const pending = await LN.getPending();
    if (pending && pending.notifications && pending.notifications.length) await LN.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    if (!isPro() || !state.settings.notificheAttive) return;
    const perm = await LN.checkPermissions();
    if (!perm || perm.display !== 'granted') return;
    const now = Date.now(); const notifications = []; let n = 1;
    for (const it of state.items) {
      if (!it.dataScadenza || it.completata) continue;
      const days = Number(it.notificaGiorniPrima) || 30;
      const before = parseISO(it.dataScadenza); before.setDate(before.getDate() - days); before.setHours(9, 0, 0, 0);
      const same = parseISO(it.dataScadenza); same.setHours(9, 0, 0, 0);
      const sameOn = it.avvisoGiornoStesso !== undefined ? Boolean(it.avvisoGiornoStesso) : state.settings.avvisoGiornoStesso !== false;
      const plan = [{ at: before, body: `${it.titolo} scade il ${fmtDate(it.dataScadenza)} (tra ${days} giorni) — ${containerName(it.containerId)}` }];
      if (sameOn) plan.push({ at: same, body: `Oggi scade: ${it.titolo} (${containerName(it.containerId)})` });
      for (const p of plan) {
        if (p.at.getTime() <= now) continue;
        notifications.push({ id: n++, title: 'Scadenza in arrivo', body: p.body, schedule: { at: p.at, allowWhileIdle: true }, isExactNotification: false });
      }
    }
    if (notifications.length) await LN.schedule({ notifications });
  } catch (e) { console.warn('Notifiche locali non pianificate:', e); }
}

async function toggleNotifications(on) {
  if (on && !requirePro('Le notifiche automatiche di scadenza sono una funzione PRO.')) { $('set-notif').checked = false; return; }
  const LN = getCapPlugin('LocalNotifications');
  if (on && isNativeApp() && LN) {
    try {
      let perm = await LN.checkPermissions();
      if (!perm || perm.display !== 'granted') perm = await LN.requestPermissions();
      if (!perm || perm.display !== 'granted') { $('set-notif').checked = false; return toast('Permesso notifiche negato', true); }
    } catch (e) { $('set-notif').checked = false; return toast('Notifiche non disponibili', true); }
  }
  state.settings.notificheAttive = on; await saveSettings();
  await rescheduleNotifications();
  toast(on ? 'Notifiche attivate' : 'Notifiche disattivate');
}

// ==================== CONDIVISIONE FILE (nativa / browser) ====================
async function shareFile(fileName, data, isBase64, mime, title) {
  if (isNativeApp()) {
    const FS = getCapPlugin('Filesystem'); const Share = getCapPlugin('Share');
    if (!FS || !Share) throw new Error('Plugin Filesystem/Share non disponibili');
    const opts = { path: fileName, data, directory: 'CACHE', recursive: true };
    if (!isBase64) opts.encoding = 'utf8';
    const w = await FS.writeFile(opts);
    const uri = (w && w.uri) || (await FS.getUri({ path: fileName, directory: 'CACHE' })).uri;
    try { await Share.share({ title, files: [uri], dialogTitle: title }); return true; }
    catch (e) { if (isCancelError(e)) return false; throw e; }
  }
  const blob = isBase64 ? new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mime }) : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000); return true;
}

// ==================== REPORT / PDF ====================
let previewContainerId = null;

function reportData(c) {
  const items = state.items.filter((i) => i.containerId === c.id)
    .sort((a, b) => (a.dataScadenza || '9999').localeCompare(b.dataScadenza || '9999'));
  return { items, total: items.reduce((s, i) => s + (Number(i.importo) || 0), 0) };
}

// Ripartizione in centesimi: l'ultimo condòmino assorbe l'arrotondamento
function computeRipartizione(total, cfg) {
  const cents = Math.round(total * 100);
  let rows;
  if (cfg.mode === 'millesimi') {
    const tot = cfg.quote.reduce((s, q) => s + (Number(q.mill) || 0), 0);
    rows = cfg.quote.map((q) => ({ nome: q.nome || 'Quota', mill: Number(q.mill) || 0, w: tot > 0 ? (Number(q.mill) || 0) / tot : 0 }));
  } else {
    const n = Math.max(1, Number(cfg.n) || 1);
    rows = Array.from({ length: n }, (_, i) => ({ nome: `Quota ${i + 1}`, mill: null, w: 1 / n }));
  }
  let used = 0;
  rows.forEach((r, i) => {
    r.cents = i === rows.length - 1 && rows.some((x) => x.w > 0) ? cents - used : Math.round(cents * r.w);
    used += r.cents; r.importo = r.cents / 100;
  });
  return rows;
}

function ripConfigOf(c, year) {
  const cfg = c.ripartizione || { mode: 'uguali', n: 2, quote: [{ nome: 'Condòmino 1', mill: 500 }, { nome: 'Condòmino 2', mill: 500 }] };
  return { ...cfg, anno: year || cfg.anno || '' };
}
function ripSpese(c, year) {
  return state.items.filter((i) => i.containerId === c.id && i.categoria === 'spesa_comune' && (!year || itemYear(i) === year));
}

function previewHtml(c) {
  const { items, total } = reportData(c);
  let html = `<div class="watermark">ANTEPRIMA — PDF completo con PRO</div><b>${esc(c.nome)}</b> <span class="muted small">(${esc(TIPO_LABEL[c.tipo])})</span>
    <table class="rep mt"><tr><th>Titolo</th><th>Cat.</th><th>Scad.</th><th class="n">Importo</th></tr>` +
    items.map((i) => `<tr><td>${esc(i.titolo)}</td><td>${esc(CAT_LABEL[i.categoria])}</td><td>${fmtDate(i.dataScadenza)}</td><td class="n">${i.importo ? fmtEur(i.importo) : ''}</td></tr>`).join('') +
    `<tr><th colspan="3">Totale</th><th class="n">${fmtEur(total)}</th></tr></table>`;
  if (c.tipo === 'condominio' && c.ripartizione) {
    const cfg = ripConfigOf(c); const sp = ripSpese(c, cfg.anno); const tot = sp.reduce((s, i) => s + (Number(i.importo) || 0), 0);
    html += `<p class="small"><b>Ripartizione spese comuni${cfg.anno ? ' ' + cfg.anno : ''}</b> — totale ${fmtEur(tot)}</p><table class="rep">` +
      computeRipartizione(tot, cfg).map((r) => `<tr><td>${esc(r.nome)}${r.mill != null ? ` (${r.mill}‰)` : ''}</td><td class="n">${fmtEur(r.importo)}</td></tr>`).join('') + '</table>';
  }
  return html;
}

function buildPdf(c) {
  const { jsPDF } = window.jspdf; const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 14; let y = 18;
  const header = (state.settings.intestazionePdf || '').trim();
  const ensure = (h) => { if (y + h > 282) { doc.addPage(); y = 18; } };
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text('Riepilogo scadenze e garanzie', M, y); y += 7;
  if (header) { doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.splitTextToSize(header, W - 2 * M).forEach((l) => { doc.text(l, M, y); y += 5; }); }
  doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.text(`${c.nome} (${TIPO_LABEL[c.tipo]})`, M, y); y += 5;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text('Generato il ' + fmtDate(todayISO()), M, y); y += 8;
  const cols = [M, M + 62, M + 92, M + 118, W - M]; // titolo, categoria, scadenza, fornitore, importo (allineato a destra)
  const head = () => { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setFillColor(226, 232, 240); doc.rect(M, y - 4, W - 2 * M, 6, 'F');
    doc.text('Titolo', cols[0] + 1, y); doc.text('Categoria', cols[1], y); doc.text('Scadenza', cols[2], y); doc.text('Fornitore', cols[3], y); doc.text('Importo', cols[4] - 1, y, { align: 'right' }); y += 6; };
  head(); doc.setFont('helvetica', 'normal');
  const { items, total } = reportData(c);
  items.forEach((i) => {
    const t = doc.splitTextToSize(i.titolo, 58); const f = doc.splitTextToSize(i.fornitore || '', 42); const h = Math.max(t.length, f.length) * 4.2 + 2;
    if (y + h > 282) { doc.addPage(); y = 18; head(); doc.setFont('helvetica', 'normal'); }
    doc.setFontSize(9); doc.text(t, cols[0] + 1, y); doc.text(CAT_LABEL[i.categoria] || '', cols[1], y); doc.text(fmtDate(i.dataScadenza), cols[2], y);
    doc.text(f, cols[3], y); if (i.importo) doc.text(fmtEur(i.importo), cols[4] - 1, y, { align: 'right' });
    y += h; doc.setDrawColor(226, 232, 240); doc.line(M, y - 3, W - M, y - 3);
  });
  ensure(10); doc.setFont('helvetica', 'bold'); doc.text('Totale', cols[0] + 1, y + 2); doc.text(fmtEur(total), cols[4] - 1, y + 2, { align: 'right' }); y += 10;
  if (c.tipo === 'condominio' && c.ripartizione) {
    const cfg = ripConfigOf(c); const tot = ripSpese(c, cfg.anno).reduce((s, i) => s + (Number(i.importo) || 0), 0);
    ensure(24); doc.setFontSize(12); doc.text(`Ripartizione spese comuni${cfg.anno ? ' ' + cfg.anno : ''}`, M, y); y += 6;
    doc.setFontSize(9); doc.setFont('helvetica', 'normal');
    doc.text(`Totale da ripartire: ${fmtEur(tot)} — ${cfg.mode === 'millesimi' ? 'per millesimi' : 'quote uguali'}`, M, y); y += 6;
    computeRipartizione(tot, cfg).forEach((r) => { ensure(6); doc.text(r.nome + (r.mill != null ? ` (${r.mill}‰)` : ''), M + 1, y); doc.text(fmtEur(r.importo), W - M - 1, y, { align: 'right' }); y += 5.5; });
  }
  return doc;
}

async function sharePdfFor(c) {
  if (!requirePro('Esportazione e condivisione del PDF completo sono funzioni PRO.')) return;
  try {
    const b64 = buildPdf(c).output('datauristring').split(',')[1];
    const name = `Riepilogo_${c.nome.replace(/[^a-z0-9]+/gi, '_')}_${todayISO()}.pdf`;
    if (await shareFile(name, b64, true, 'application/pdf', 'Riepilogo ' + c.nome)) toast('PDF pronto');
  } catch (e) { console.warn(e); toast('Errore nella creazione del PDF', true); }
}

function exportContainer(id) {
  const c = state.containers.find((x) => x.id === id); if (!c) return;
  if (isPro()) return sharePdfFor(c);
  previewContainerId = id; $('preview-body').innerHTML = previewHtml(c); openModal('modal-preview');
}

// ==================== RIPARTIZIONE SPESE CONDOMINIALI ====================
let ripContainerId = null; let ripQuote = [];

function openRipartizione(id) {
  const c = state.containers.find((x) => x.id === id); if (!c) return;
  ripContainerId = id; const cfg = ripConfigOf(c);
  const years = [...new Set(state.items.filter((i) => i.containerId === id && i.categoria === 'spesa_comune').map(itemYear).filter(Boolean))].sort().reverse();
  $('rip-year').innerHTML = '<option value="">Tutti gli anni</option>' + years.map((y) => `<option>${y}</option>`).join('');
  $('rip-year').value = years.includes(cfg.anno) ? cfg.anno : '';
  document.querySelector(`input[name=rip-mode][value=${cfg.mode}]`).checked = true;
  $('rip-n').value = cfg.n || 2; ripQuote = cfg.quote.map((q) => ({ ...q }));
  $('rip-sub').textContent = c.nome + ' — somma delle "Spese comuni"';
  renderRip(); openModal('modal-rip');
}
const ripMode = () => document.querySelector('input[name=rip-mode]:checked').value;
function ripCfg() { return { mode: ripMode(), n: Math.max(1, parseInt($('rip-n').value, 10) || 1), quote: ripQuote, anno: $('rip-year').value }; }

function renderRip() {
  const c = state.containers.find((x) => x.id === ripContainerId); if (!c) return;
  const cfg = ripCfg(); $('rip-uguali').classList.toggle('hidden', cfg.mode !== 'uguali'); $('rip-mill').classList.toggle('hidden', cfg.mode !== 'millesimi');
  $('rip-rows').innerHTML = ripQuote.map((q, i) => `<div class="row mt"><input data-rq="${i}" data-f="nome" value="${esc(q.nome)}" placeholder="Nome" />
    <input data-rq="${i}" data-f="mill" type="number" inputmode="decimal" value="${esc(q.mill)}" placeholder="‰" style="max-width:90px" />
    <button class="x" data-action="rip-del" data-idx="${i}">✕</button></div>`).join('');
  renderRipResult();
}
function renderRipResult() {
  const c = state.containers.find((x) => x.id === ripContainerId); if (!c) return;
  const cfg = ripCfg();
  const tot = ripSpese(c, cfg.anno).reduce((s, i) => s + (Number(i.importo) || 0), 0);
  const sumMill = ripQuote.reduce((s, q) => s + (Number(q.mill) || 0), 0);
  $('rip-result').innerHTML = `<div class="row between"><b>Totale da ripartire</b><b>${fmtEur(tot)}</b></div>
    ${cfg.mode === 'millesimi' ? `<p class="small ${sumMill === 1000 ? 'muted' : ''}" style="${sumMill === 1000 ? '' : 'color:var(--amber)'}">Somma millesimi: ${sumMill}${sumMill === 1000 ? '' : ' (attesi 1000)'}</p>` : ''}
    <table class="rep">${computeRipartizione(tot, cfg).map((r) => `<tr><td>${esc(r.nome)}${r.mill != null ? ` (${r.mill}‰)` : ''}</td><td class="n">${fmtEur(r.importo)}</td></tr>`).join('')}</table>`;
}

async function saveRip() {
  const c = state.containers.find((x) => x.id === ripContainerId); if (!c) return false;
  c.ripartizione = ripCfg(); c.ripartizione.quote = ripQuote.map((q) => ({ ...q })); await putContainer(c); toast('Configurazione salvata'); return true;
}

// ==================== MODELLI RAPIDI, POSTICIPA ====================
function readNotifDays() {
  if ($('f-notif').value !== 'custom') return Number($('f-notif').value);
  return Math.min(365, Math.max(1, parseInt($('f-notif-custom').value, 10) || 30));
}
function applyTemplate(idx) {
  const t = TEMPLATES[idx]; if (!t) return;
  $('f-titolo').value = t.n; $('f-categoria').value = t.cat; $('f-ric').value = String(t.ric);
  $('f-scad').focus();
}
async function snoozeItem(id, days) {
  const it = state.items.find((x) => x.id === id); if (!it || !it.dataScadenza) return;
  const d = parseISO(it.dataScadenza); d.setDate(d.getDate() + days);
  it.dataScadenza = toISO(d); it.completata = false; await putItem(it);
  renderAll(); await rescheduleNotifications(); toast(`Posticipata al ${fmtDate(it.dataScadenza)}`);
}

// ==================== CALENDARIO MENSILE ====================
let calView = 'list'; let calMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1); let calDay = '';
function renderCalendar() {
  const filt = $('home-filter').value;
  const its = state.items.filter((i) => i.dataScadenza && (!filt || i.containerId === filt));
  const y = calMonth.getFullYear(); const m = calMonth.getMonth();
  $('cal-title').textContent = calMonth.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const first = (new Date(y, m, 1).getDay() + 6) % 7; const dim = new Date(y, m + 1, 0).getDate();
  let h = ['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((d) => `<div class="cal-h">${d}</div>`).join('') + '<div></div>'.repeat(first);
  const today = todayISO();
  for (let d = 1; d <= dim; d++) {
    const iso = `${y}-${pad(m + 1)}-${pad(d)}`;
    const colors = [...new Set(its.filter((i) => i.dataScadenza === iso).map((i) => (i.completata ? 'green' : iso < today ? 'red' : 'amber')))];
    h += `<button type="button" class="cal-d${iso === today ? ' today' : ''}${iso === calDay ? ' sel' : ''}" data-action="cal-day" data-day="${iso}">${d}<span class="dots">${colors.map((c) => `<i class="dot ${c}"></i>`).join('')}</span></button>`;
  }
  $('cal-grid').innerHTML = h;
  const dayItems = calDay ? its.filter((i) => i.dataScadenza === calDay) : [];
  $('cal-day-list').innerHTML = !calDay ? '<div class="empty small">Tocca un giorno per vedere le schede.</div>'
    : `<div class="small muted" style="margin-bottom:6px">${fmtDate(calDay)}</div>` + (dayItems.length ? dayItems.map((i) => itemRow(i, !filt)).join('') : '<div class="empty small">Nessuna scadenza in questo giorno.</div>');
}

// ==================== CALENDARIO .ICS (RFC 5545) ====================
const icsEsc = (t) => String(t || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function icsFold(line) { const out = []; let r = line; while (r.length > 60) { out.push(r.slice(0, 60)); r = ' ' + r.slice(60); } out.push(r); return out.join('\r\n'); }
function buildIcs(items) {
  const now = new Date(); const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ymd = (iso) => iso.replace(/-/g, '');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ariachiara Web//Scadenze e Garanzie Casa//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const it of items) {
    if (!it.dataScadenza) continue;
    const next = parseISO(it.dataScadenza); next.setDate(next.getDate() + 1);
    const desc = [CAT_LABEL[it.categoria], containerName(it.containerId), it.fornitore && 'Fornitore: ' + it.fornitore, it.importo && 'Importo: ' + fmtEur(it.importo), it.note].filter(Boolean).join(' — ');
    L.push('BEGIN:VEVENT', `UID:${it.id}@scadenzecasa.ariachiaraweb.it`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(it.dataScadenza)}`, `DTEND;VALUE=DATE:${ymd(toISO(next))}`,
      `SUMMARY:${icsEsc(it.titolo)}`, `DESCRIPTION:${icsEsc(desc)}`, 'TRANSP:TRANSPARENT');
    L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(it.titolo)}`, `TRIGGER:-P${Number(it.notificaGiorniPrima) || 30}D`, 'END:VALARM');
    L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc('Oggi: ' + it.titolo)}`, 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(icsFold).join('\r\n') + '\r\n';
}
// Fallback: scarica/condivide un file .ics (browser con più schede, oppure se il prompt nativo non è disponibile)
async function exportIcs(items, name) {
  const list = items.filter((i) => i.dataScadenza);
  if (!list.length) return toast('Nessuna scadenza da esportare', true);
  try { if (await shareFile(name + '.ics', buildIcs(list), false, 'text/calendar', 'Scadenze — Calendario')) toast('File calendario pronto'); }
  catch (e) { console.warn(e); toast('Errore nella creazione del file .ics', true); }
}

// "Aggiungi al Calendario": su Android apre l'editor evento di sistema (Intent ACTION_INSERT, nessun permesso calendario).
function calendarDescription(it) {
  return [CAT_LABEL[it.categoria], containerName(it.containerId), it.fornitore && 'Fornitore: ' + it.fornitore, it.importo && 'Importo: ' + fmtEur(it.importo), it.note].filter(Boolean).join('\n');
}
async function addToCalendar(it) {
  if (!it || !it.dataScadenza) return toast('La scheda non ha una data di scadenza', true);
  const title = '[Scadenze Casa] ' + it.titolo;
  const Cal = getCapPlugin('CapacitorCalendar');
  if (isNativeApp() && Cal) {
    const start = parseISO(it.dataScadenza); start.setHours(9, 0, 0, 0); // evento alle 09:00 del giorno di scadenza
    try {
      await Cal.createEventWithPrompt({ title, description: calendarDescription(it), startDate: start.getTime(), endDate: start.getTime() + 3600000, isAllDay: false,
        alerts: [(Number(it.notificaGiorniPrima) || 30) * 1440, 0] });
      closeModal('modal-calpick'); return;
    } catch (e) { console.warn('Prompt calendario non riuscito, uso .ics:', e); }
    return exportIcs([it], 'scadenza-' + it.titolo.replace(/[^a-z0-9]+/gi, '_'));
  }
  if (!isNativeApp()) { // browser: Google Calendar (evento giornata intera)
    const next = parseISO(it.dataScadenza); next.setDate(next.getDate() + 1);
    const url = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) +
      '&dates=' + it.dataScadenza.replace(/-/g, '') + '/' + toISO(next).replace(/-/g, '') + '&details=' + encodeURIComponent(calendarDescription(it));
    window.open(url, '_blank', 'noopener'); return;
  }
  return exportIcs([it], 'scadenza-' + it.titolo.replace(/[^a-z0-9]+/gi, '_'));
}
// Dalle schede dei contenitori: elenco delle scadenze attive da aggiungere una per volta
function openCalPick(containerId) {
  const c = state.containers.find((x) => x.id === containerId); if (!c) return;
  const list = state.items.filter((i) => i.containerId === c.id && i.dataScadenza && !i.completata).sort((a, b) => a.dataScadenza.localeCompare(b.dataScadenza));
  if (!list.length) return toast('Nessuna scadenza attiva da aggiungere', true);
  if (list.length === 1) return addToCalendar(list[0]);
  $('calpick-list').innerHTML = list.map((i) => `<div class="item sev-${severity(i).cls}" data-action="cal-add" data-id="${esc(i.id)}"><div class="body"><div class="t">${esc(i.titolo)}</div><div class="small muted">${fmtDate(i.dataScadenza)}</div></div><span class="badge b-gray">📅</span></div>`).join('');
  $('calpick-all').dataset.id = c.id; openModal('modal-calpick');
}

// ==================== CONDIVISIONE TESTUALE / WHATSAPP ====================
async function shareText(text, title) {
  const Share = getCapPlugin('Share');
  if (isNativeApp() && Share) {
    try { await Share.share({ title, text, dialogTitle: title }); } catch (e) { if (!isCancelError(e)) { console.warn(e); toast('Condivisione non riuscita', true); } }
    return;
  }
  if (navigator.share) { try { await navigator.share({ title, text }); return; } catch (e) { if (isCancelError(e)) return; } }
  try { await navigator.clipboard.writeText(text); toast('Testo copiato negli appunti'); } catch (e) { toast('Impossibile copiare il testo', true); }
}
function containerText(c) {
  const act = state.items.filter((i) => i.containerId === c.id && i.dataScadenza && !i.completata).sort((a, b) => a.dataScadenza.localeCompare(b.dataScadenza));
  const soon = act.filter((i) => daysUntil(i.dataScadenza) <= 60).slice(0, 15);
  const lines = [`${TIPO_ICON[c.tipo] || '📦'} *${c.nome}* (${TIPO_LABEL[c.tipo]})`, '', '📅 *Scadenze imminenti*'];
  if (!soon.length) lines.push('Nessuna scadenza nei prossimi 60 giorni ✅');
  soon.forEach((i) => { const d = daysUntil(i.dataScadenza); lines.push(`• ${i.titolo} — ${fmtDate(i.dataScadenza)} (${d < 0 ? 'scaduta da ' + -d + ' gg ⚠️' : d === 0 ? 'oggi ⚠️' : 'tra ' + d + ' gg'})${i.importo ? ' — ' + fmtEur(i.importo) : ''}`); });
  lines.push('', `💶 Totale speso: ${fmtEur(containerStats(c.id).total)}`, '', '_Scadenze & Garanzie Casa_');
  return lines.join('\n');
}
function ripText(c) {
  const cfg = ripCfg(); const tot = ripSpese(c, cfg.anno).reduce((s, i) => s + (Number(i.importo) || 0), 0);
  const lines = [`🏢 *${c.nome}*`, `*Ripartizione spese comuni${cfg.anno ? ' ' + cfg.anno : ''}*`, `Totale da ripartire: ${fmtEur(tot)} (${cfg.mode === 'millesimi' ? 'per millesimi' : 'quote uguali'})`, '', '💶 *Quote da versare*'];
  computeRipartizione(tot, cfg).forEach((r) => lines.push(`• ${r.nome}${r.mill != null ? ' (' + r.mill + '‰)' : ''}: ${fmtEur(r.importo)}`));
  lines.push('', '_Scadenze & Garanzie Casa_');
  return lines.join('\n');
}

// ==================== BACKUP / RIPRISTINO (PRO) ====================
async function exportBackup() {
  if (!requirePro('Backup e ripristino locale JSON sono funzioni PRO.')) return;
  const payload = { app: 'scadenze-garanzie-casa', version: 1, exportedAt: new Date().toISOString(),
    containers: state.containers, items: state.items, attachments: state.attachments, settings: { intestazionePdf: state.settings.intestazionePdf, notificheAttive: state.settings.notificheAttive } };
  try {
    if (await shareFile(`scadenze-backup-${todayISO()}.json`, JSON.stringify(payload), false, 'application/json', 'Backup Scadenze & Garanzie')) {
      state.settings.ultimoBackup = new Date().toISOString(); await saveSettings(); renderSettings(); toast('Backup esportato');
    }
  } catch (e) { console.warn(e); toast('Errore durante il backup', true); }
}

async function importBackup(ev) {
  const file = ev.target.files && ev.target.files[0]; ev.target.value = ''; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'scadenze-garanzie-casa' || !Array.isArray(data.containers) || !Array.isArray(data.items)) throw new Error('formato');
    if (!confirm(`Ripristinare il backup? Verranno SOSTITUITI i dati attuali (${data.containers.length} contenitori, ${data.items.length} schede).`)) return;
    for (const k of ['containers', 'items', 'attachments']) await idbKeyval.clear(stores[k]);
    for (const c of data.containers) await putContainer(c);
    for (const i of data.items) await putItem(i);
    for (const a of data.attachments || []) await putAttachment(a);
    if (data.settings) Object.assign(state.settings, { intestazionePdf: data.settings.intestazionePdf || '', notificheAttive: Boolean(data.settings.notificheAttive) });
    await saveSettings(); await loadAll(); renderAll(); await rescheduleNotifications(); toast('Backup ripristinato');
  } catch (e) { toast('File di backup non valido', true); }
}

// ==================== ACQUISTO PRO (Google Play Billing) ====================
let billingBusy = false;
const purchases = () => getCapPlugin('NativePurchases');
const isProTx = (tx) => tx && tx.productIdentifier === PRO_PRODUCT_ID && (tx.purchaseState === undefined || tx.purchaseState === null || String(tx.purchaseState) === '1' || String(tx.purchaseState).toUpperCase() === 'PURCHASED');

async function setPro(on, closePaywall) {
  state.settings.proUnlocked = Boolean(on); await saveSettings();
  if (closePaywall) closeModal('modal-paywall');
  renderAll(); await rescheduleNotifications();
}

async function syncProFromStore() {
  const NP = purchases(); if (!isNativeApp() || !NP) return null;
  try {
    const res = await NP.getPurchases({ productType: 'inapp' });
    const list = (res && res.purchases) || [];
    for (const p of list) if (isProTx(p) && p.isAcknowledged === false && p.purchaseToken) { try { await NP.acknowledgePurchase({ purchaseToken: p.purchaseToken }); } catch (e) { /* ignora */ } }
    const owned = list.some(isProTx);
    if (owned !== isPro()) await setPro(owned);
    return owned;
  } catch (e) { console.warn('Verifica acquisti non riuscita:', e); return null; }
}

async function loadPrice() {
  const NP = purchases(); if (!isNativeApp() || !NP) return;
  try { const r = await NP.getProduct({ productIdentifier: PRO_PRODUCT_ID, productType: 'inapp' }); if (r && r.product && r.product.priceString) $('pro-price').textContent = r.product.priceString; }
  catch (e) { /* prezzo di default */ }
}

async function buyPro() {
  if (!isNativeApp()) { // MOCK di debug: solo fuori da Android nativo
    if (confirm('[DEBUG] Simulare l\'acquisto PRO da 5,99 €?')) { await setPro(true, true); toast('PRO attivato (simulazione) ⭐'); }
    return;
  }
  const NP = purchases(); if (!NP) return toast('Google Play Billing non disponibile', true);
  if (billingBusy) return; billingBusy = true;
  try {
    const tx = await NP.purchaseProduct({ productIdentifier: PRO_PRODUCT_ID, productType: 'inapp', quantity: 1, isConsumable: false, autoAcknowledgePurchases: true });
    if (isProTx(tx) || (await syncProFromStore())) { await setPro(true, true); toast('PRO attivato! ⭐'); }
    else toast('Pagamento in attesa di conferma da Google Play');
  } catch (e) {
    const msg = String((e && (e.message || e.code)) || e).toLowerCase();
    if (msg.includes('cancel')) toast('Acquisto annullato');
    else if (msg.includes('already') || msg.includes('owned')) { (await syncProFromStore()) ? (closeModal('modal-paywall'), toast('Acquisto ripristinato ⭐')) : toast('Usa "Ripristina Acquisti"', true); }
    else toast('Errore durante l\'acquisto. Riprova più tardi.', true);
  } finally { billingBusy = false; }
}

async function restorePurchases() {
  if (!isNativeApp()) return toast('Ripristino disponibile solo su Android (usa il simulatore Free/PRO)', true);
  const NP = purchases(); if (!NP) return toast('Google Play Billing non disponibile', true);
  toast('Verifica acquisti su Google Play…');
  try { await NP.restorePurchases(); } catch (e) { /* si verifica comunque */ }
  const owned = await syncProFromStore();
  if (owned === true) { closeModal('modal-paywall'); toast('Acquisto PRO ripristinato ⭐'); }
  else if (owned === false) toast('Nessun acquisto PRO trovato per questo account', true);
  else toast('Impossibile contattare Google Play', true);
}

// ==================== EVENTI ====================
function openPrivacy() {
  const B = getCapPlugin('Browser');
  if (isNativeApp() && B) B.open({ url: PRIVACY_URL }); else window.open(PRIVACY_URL, '_blank', 'noopener');
}

const actions = {
  'open-pro': () => showPaywall('Sblocca tutte le funzioni con un pagamento unico.'),
  'tpl': (el) => applyTemplate(Number(el.dataset.idx)),
  'snooze': (el) => snoozeItem(el.dataset.id, Number(el.dataset.days)),
  'cal-prev': () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); calDay = ''; renderCalendar(); },
  'cal-next': () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); calDay = ''; renderCalendar(); },
  'cal-day': (el) => { calDay = el.dataset.day; renderCalendar(); },
  'ics-item': () => addToCalendar(state.items.find((x) => x.id === $('f-id').value)),
  'ics-container': (el) => openCalPick(el.dataset.id),
  'cal-add': (el) => addToCalendar(state.items.find((x) => x.id === el.dataset.id)),
  'ics-all': (el) => { const c = state.containers.find((x) => x.id === el.dataset.id); if (c) exportIcs(state.items.filter((i) => i.containerId === c.id && !i.completata), 'scadenze-' + c.nome.replace(/[^a-z0-9]+/gi, '_')); },
  'share-text': (el) => { const c = state.containers.find((x) => x.id === el.dataset.id); if (c) shareText(containerText(c), c.nome); },
  'rip-text': () => { const c = state.containers.find((x) => x.id === ripContainerId); if (c) shareText(ripText(c), 'Ripartizione ' + c.nome); },
  'new-container': () => openContainerForm(),
  'edit-container': (el) => openContainerForm(el.dataset.id),
  'save-container': saveContainer, 'delete-container': deleteContainer,
  'new-item': () => openItemForm(),
  'save-item': saveItem, 'delete-item': deleteItem, 'done-item': doneItem,
  'pick-photo': pickPhoto,
  'rm-att': (el) => { formAtts.splice(Number(el.dataset.idx), 1); renderThumbs(); },
  'export-container': (el) => exportContainer(el.dataset.id),
  'preview-share': () => { const c = state.containers.find((x) => x.id === previewContainerId); if (c) sharePdfFor(c); },
  'open-rip': (el) => openRipartizione(el.dataset.id),
  'rip-add': () => { ripQuote.push({ nome: 'Condòmino ' + (ripQuote.length + 1), mill: 0 }); renderRip(); },
  'rip-del': (el) => { ripQuote.splice(Number(el.dataset.idx), 1); renderRip(); },
  'rip-save': saveRip,
  'rip-pdf': async () => { if (!requirePro('La tabella di ripartizione spese nel PDF è una funzione PRO.')) return; if (await saveRip()) sharePdfFor(state.containers.find((x) => x.id === ripContainerId)); },
  'save-header': async () => { if (!requirePro('L\'intestazione PDF personalizzata è una funzione PRO.')) return; state.settings.intestazionePdf = $('set-header').value.trim(); await saveSettings(); toast('Intestazione salvata'); },
  'backup': exportBackup,
  'restore-backup': () => { if (requirePro('Backup e ripristino locale JSON sono funzioni PRO.')) $('backup-file').click(); },
  'buy': buyPro, 'restore': restorePurchases, 'privacy': openPrivacy
};

function bindEvents() {
  document.addEventListener('click', (e) => {
    const close = e.target.closest('[data-close]'); if (close) return closeModal(close.dataset.close);
    if (e.target.classList && e.target.classList.contains('modal')) return closeModal(e.target.id);
    const act = e.target.closest('[data-action]');
    if (act && actions[act.dataset.action]) return actions[act.dataset.action](act);
    const tab = e.target.closest('[data-tab]'); if (tab) return switchTab(tab.dataset.tab);
    const row = e.target.closest('[data-item]'); if (row) openItemForm(row.dataset.item);
  });
  $('home-filter').addEventListener('change', renderHome);
  ['arc-search', 'arc-cat', 'arc-year'].forEach((id) => $(id).addEventListener('input', renderArchivio));
  $('f-att-file').addEventListener('change', onPhotoChosen);
  $('f-notif').addEventListener('change', () => $('f-notif-custom').classList.toggle('hidden', $('f-notif').value !== 'custom'));
  $('set-same').addEventListener('change', async (e) => { state.settings.avvisoGiornoStesso = e.target.checked; await saveSettings(); await rescheduleNotifications(); toast('Impostazione salvata'); });
  document.querySelectorAll('#home-view button').forEach((b) => b.addEventListener('click', () => { calView = b.dataset.view; renderHome(); }));
  $('backup-file').addEventListener('change', importBackup);
  $('set-notif').addEventListener('change', (e) => toggleNotifications(e.target.checked));
  $('sim-select').addEventListener('change', async (e) => { if (!isNativeApp()) { await setPro(e.target.value === 'pro'); toast('Simulazione: ' + (isPro() ? 'PRO' : 'Free')); } });
  $('rip-year').addEventListener('input', renderRipResult); $('rip-n').addEventListener('input', renderRipResult);
  document.querySelectorAll('input[name=rip-mode]').forEach((r) => r.addEventListener('change', renderRip));
  $('rip-rows').addEventListener('input', (e) => { const t = e.target; if (t.dataset.rq === undefined) return; ripQuote[+t.dataset.rq][t.dataset.f] = t.dataset.f === 'mill' ? Number(t.value) : t.value; renderRipResult(); });
  // Scroll automatico al focus di input/textarea (tastiera Android)
  document.addEventListener('focusin', (e) => { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) setTimeout(() => e.target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300); });
  // Nessun scroll sui canvas (touch-action: none + preventDefault)
  document.addEventListener('touchmove', (e) => { if (e.target.tagName === 'CANVAS') e.preventDefault(); }, { passive: false });
}
// ==================== AVVIO ====================
function runSplash() {
  const sp = $('splash'); if (!sp) return;
  const SS = getCapPlugin('SplashScreen'); if (isNativeApp() && SS) SS.hide({ fadeOutDuration: 200 }).catch(() => {});
  setTimeout(() => { sp.classList.add('fade'); setTimeout(() => sp.remove(), 500); }, 2000);
}
async function init() {
  runSplash();
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* ignora */ }
  await loadAll(); bindEvents(); renderAll();
  if (isNativeApp()) { await syncProFromStore(); loadPrice(); }
  rescheduleNotifications();
}
init().catch((e) => { console.error(e); toast('Errore di avvio: ' + e.message, true); });
