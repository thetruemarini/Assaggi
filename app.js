/*
  Assaggi tra amici
  Tutti i dati restano sul dispositivo (localStorage). Nessun server, nessun cloud.

  Struttura del file:
    1. Impostazioni
    2. Funzioni di utilità
    3. Dati: formato, esempi, migrazione dalle versioni vecchie, salvataggio
    4. Ricerche nei dati
    5. Viste: Piatti, Ristoranti, Amici e dati
    6. Pannelli: dettaglio piatto, modulo piatto, ristorante, rinomina
    7. Importa / esporta
    8. Avvisi con "Annulla"
    9. Navigazione e avvio
*/
'use strict';
(() => {

// ============================================================
// 1. Impostazioni
// ============================================================
const APP_VERSION = '4';
const STORAGE_KEY = 'assaggi.v1';   // nome storico: non cambiarlo, contiene i dati salvati
const SCHEMA_VERSION = 3;           // formato dei dati (v3 = chiavi leggibili, voti 1-10)
const MIN_SCORE = 1;
const MAX_SCORE = 10;
const SCORES = Array.from({ length: MAX_SCORE }, (_, i) => i + MIN_SCORE);   // [1..10]
const PERSON_COLORS = ['#1f3fbf', '#c2185b', '#2e7d32', '#e65100', '#6a1b9a', '#00838f', '#5d4037', '#ad1457'];


// ============================================================
// 2. Funzioni di utilità
// ============================================================
const $  = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const todayISO = () => new Date().toISOString().slice(0, 10);

/** Rende sicuro un testo prima di inserirlo nell'HTML. */
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const formatDate = iso => {
  try { return new Date(iso + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }); }
  catch { return iso; }
};

/** 7.5 → "7,5"; nessun voto → "–" */
const formatScore = score => score == null ? '–' : score.toFixed(1).replace('.', ',');

/** plural(1, 'voto', 'voti') → "1 voto" */
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

const clampScore = n => Math.min(MAX_SCORE, Math.max(MIN_SCORE, Math.round(Number(n) || MIN_SCORE)));

const average = numbers => numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null;


// ============================================================
// 3. Dati
// ============================================================
/*
  Formato (schemaVersion 3):
  {
    schemaVersion: 3,
    me: id della persona che sta votando su questo telefono,
    people:      [{ id, name, color }],
    restaurants: [{ id, name, city }],
    dishes:      [{ id, restaurantId, name, date, addedBy, isSample }],
    votes:       [{ dishId, personId, score (1-10), comment, updatedAt }]
  }
*/

function createSampleData() {
  const people = [
    { id: 'p1', name: 'Giulia', color: PERSON_COLORS[0] },
    { id: 'p2', name: 'Marco',  color: PERSON_COLORS[1] },
    { id: 'p3', name: 'Sara',   color: PERSON_COLORS[2] },
  ];
  const restaurants = [
    { id: 'r1', name: 'Trattoria da Enzo', city: 'Roma' },
    { id: 'r2', name: 'Osteria del Ponte', city: 'Bologna' },
  ];
  const dishes = [
    { id: 'd1', restaurantId: 'r1', name: 'Cacio e pepe',         date: '2026-11-14', addedBy: 'p1', isSample: true },
    { id: 'd2', restaurantId: 'r1', name: 'Carciofi alla giudia', date: '2026-11-14', addedBy: 'p2', isSample: true },
    { id: 'd3', restaurantId: 'r2', name: 'Tortellini in brodo',  date: '2026-11-28', addedBy: 'p3', isSample: true },
  ];
  const votes = [
    { dishId: 'd1', personId: 'p1', score: 9,  comment: 'Cremosa, pepe giusto. Da rifare.', updatedAt: 1 },
    { dishId: 'd1', personId: 'p2', score: 7,  comment: 'Un filo salata.',                  updatedAt: 2 },
    { dishId: 'd2', personId: 'p2', score: 10, comment: 'Croccanti fuori, teneri dentro.',  updatedAt: 3 },
    { dishId: 'd2', personId: 'p3', score: 6,  comment: '',                                 updatedAt: 4 },
    { dishId: 'd3', personId: 'p3', score: 8,  comment: 'Brodo ottimo, porzione piccola.',  updatedAt: 5 },
    { dishId: 'd3', personId: 'p1', score: 7,  comment: '',                                 updatedAt: 6 },
  ];
  return { schemaVersion: SCHEMA_VERSION, me: 'p1', people, restaurants, dishes, votes };
}

function createEmptyData() {
  const me = { id: newId(), name: 'Io', color: PERSON_COLORS[0] };
  return { schemaVersion: SCHEMA_VERSION, me: me.id, people: [me], restaurants: [], dishes: [], votes: [] };
}

/**
 * Porta dati di qualsiasi versione al formato attuale.
 *  - v1: chiavi brevi (rests, rid, did, pid, s, c, t) e voti da 1 a 5 → i voti vengono raddoppiati
 *  - v2: chiavi brevi e voti già da 1 a 10 (campo scale: 10)
 *  - v3: formato attuale
 * Restituisce null se il contenuto non sembra un salvataggio di questa app.
 */
function migrate(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.dishes) || !Array.isArray(raw.votes)) return null;

  const isCurrent = raw.schemaVersion === SCHEMA_VERSION;
  const scoreFactor = isCurrent || raw.scale === 10 ? 1 : 2;

  return {
    schemaVersion: SCHEMA_VERSION,
    me: raw.me,
    people: (raw.people ?? []).map(p => ({ id: p.id, name: String(p.name ?? ''), color: p.color || PERSON_COLORS[0] })),
    restaurants: (raw.restaurants ?? raw.rests ?? []).map(r => ({ id: r.id, name: String(r.name ?? ''), city: r.city ?? '' })),
    dishes: raw.dishes.map(d => ({
      id: d.id,
      restaurantId: d.restaurantId ?? d.rid,
      name: String(d.name ?? ''),
      date: d.date || todayISO(),
      addedBy: d.addedBy ?? d.by,
      isSample: Boolean(d.isSample ?? d.sample),
    })),
    votes: raw.votes.map(v => ({
      dishId: v.dishId ?? v.did,
      personId: v.personId ?? v.pid,
      score: clampScore((v.score ?? v.s) * scoreFactor),
      comment: v.comment ?? v.c ?? '',
      updatedAt: v.updatedAt ?? v.t ?? 0,
    })),
  };
}

function loadData() {
  try { return migrate(JSON.parse(localStorage.getItem(STORAGE_KEY))); }
  catch { return null; }
}

function saveData() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* spazio pieno o storage bloccato */ }
}

let data = loadData() ?? createSampleData();
if (!data.people.length) data.people.push(createEmptyData().people[0]);
if (!data.people.some(p => p.id === data.me)) data.me = data.people[0].id;
saveData();   // salva subito l'eventuale conversione dalle versioni vecchie


// ============================================================
// 4. Ricerche nei dati
// ============================================================
const findPerson     = id => data.people.find(p => p.id === id);
const findRestaurant = id => data.restaurants.find(r => r.id === id);
const findDish       = id => data.dishes.find(d => d.id === id);
const votesForDish   = dishId => data.votes.filter(v => v.dishId === dishId);
const myVoteForDish  = dishId => data.votes.find(v => v.dishId === dishId && v.personId === data.me);
const dishAverage    = dishId => average(votesForDish(dishId).map(v => v.score));
const currentName    = () => findPerson(data.me)?.name ?? '';

function faceHtml(person, missing = false) {
  if (!person) return '';
  return `<span class="face${missing ? ' missing' : ''}" style="background:${escapeHtml(person.color)}" title="${escapeHtml(person.name)}">`
       + `${escapeHtml(person.name.slice(0, 1).toUpperCase())}</span>`;
}


// ============================================================
// 5. Viste
// ============================================================
const ui = {
  view: 'piatti',
  search: '',
  restaurantFilter: '',
  sort: 'recenti',          // 'recenti' | 'voto' | 'da-votare'
};

function render() {
  $$('.tab').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.view === ui.view)));
  $('#add-dish').hidden = ui.view === 'amici';
  const views = { piatti: renderDishesView, ristoranti: renderRestaurantsView, amici: renderFriendsView };
  (views[ui.view] ?? renderDishesView)();
}

function renderPersonPicker() {
  $('#person-picker').innerHTML = data.people
    .map(p => `<option value="${escapeHtml(p.id)}"${p.id === data.me ? ' selected' : ''}>${escapeHtml(p.name)}</option>`)
    .join('');
}

// ----- Piatti -----
function renderDishesView() {
  const restaurantOptions = data.restaurants
    .map(r => `<option value="${escapeHtml(r.id)}"${r.id === ui.restaurantFilter ? ' selected' : ''}>${escapeHtml(r.name)}</option>`)
    .join('');

  $('#view').innerHTML = `
    <div class="tools">
      <input id="search" type="search" placeholder="Cerca un piatto o un ristorante" aria-label="Cerca" value="${escapeHtml(ui.search)}">
      <select id="restaurant-filter" aria-label="Filtra per ristorante">
        <option value="">Tutti i ristoranti</option>${restaurantOptions}
      </select>
      <select id="sort" aria-label="Ordina">
        <option value="recenti">Più recenti</option>
        <option value="voto">Voto più alto</option>
        <option value="da-votare">Da votare per me</option>
      </select>
    </div>
    <div id="sample-note"></div>
    <div id="dish-list"></div>`;

  $('#sort').value = ui.sort;
  $('#search').addEventListener('input', e => { ui.search = e.target.value; renderDishList(); });
  $('#restaurant-filter').addEventListener('change', e => { ui.restaurantFilter = e.target.value; renderDishList(); });
  $('#sort').addEventListener('change', e => { ui.sort = e.target.value; renderDishList(); });
  renderDishList();
}

function visibleDishes() {
  const term = ui.search.trim().toLowerCase();
  const list = data.dishes.filter(d => {
    if (ui.restaurantFilter && d.restaurantId !== ui.restaurantFilter) return false;
    const text = `${d.name} ${findRestaurant(d.restaurantId)?.name ?? ''}`.toLowerCase();
    return !term || text.includes(term);
  });

  const sorters = {
    recenti:     (a, b) => b.date.localeCompare(a.date),
    voto:        (a, b) => (dishAverage(b.id) ?? -1) - (dishAverage(a.id) ?? -1),
    'da-votare': (a, b) => Number(Boolean(myVoteForDish(a.id))) - Number(Boolean(myVoteForDish(b.id))),
  };
  return list.sort(sorters[ui.sort] ?? sorters.recenti);
}

function renderDishList() {
  const hasSamples = data.dishes.some(d => d.isSample);
  $('#sample-note').innerHTML = hasSamples
    ? `<p class="note">Questi sono piatti di esempio. <button class="btn link" id="clear-samples">Cancella gli esempi</button></p>`
    : '';
  $('#clear-samples')?.addEventListener('click', clearSamples);

  const dishes = visibleDishes();
  if (!dishes.length) {
    const nothingYet = !data.dishes.length;
    $('#dish-list').innerHTML = `<div class="empty">
      <strong>${nothingYet ? 'Nessun piatto ancora' : 'Nessun piatto trovato'}</strong>
      ${nothingYet ? 'Tocca “Aggiungi piatto” dopo la prossima cena.' : 'Prova a cambiare la ricerca o il filtro.'}
    </div>`;
    return;
  }

  $('#dish-list').innerHTML = `<div class="slip">${dishes.map(dishRowHtml).join('')}</div>`;
  $$('.dish').forEach(row => row.addEventListener('click', () => openDishDetail(row.dataset.id)));
}

function dishRowHtml(dish) {
  const votes = votesForDish(dish.id);
  const restaurantName = findRestaurant(dish.restaurantId)?.name ?? 'Ristorante eliminato';
  const faces = data.people
    .map(p => faceHtml(p, !votes.some(v => v.personId === p.id)))
    .join('');

  return `<button class="dish" data-id="${escapeHtml(dish.id)}">
    <span class="dish-name">${escapeHtml(dish.name)}</span>
    <span class="dish-score">
      <b>${formatScore(dishAverage(dish.id))}</b>
      <small>su ${MAX_SCORE} · ${plural(votes.length, 'voto', 'voti')}</small>
    </span>
    <span class="dish-meta">${escapeHtml(restaurantName)} · ${formatDate(dish.date)}
      <span class="faces">${faces}</span>
    </span>
  </button>`;
}

function clearSamples() {
  changeWithUndo('Esempi cancellati', () => {
    const sampleIds = new Set(data.dishes.filter(d => d.isSample).map(d => d.id));
    data.dishes = data.dishes.filter(d => !sampleIds.has(d.id));
    data.votes = data.votes.filter(v => !sampleIds.has(v.dishId));
    data.restaurants = data.restaurants.filter(r => data.dishes.some(d => d.restaurantId === r.id));
  });
}

// ----- Ristoranti -----
function renderRestaurantsView() {
  const rows = data.restaurants.map(r => {
    const dishes = data.dishes.filter(d => d.restaurantId === r.id);
    const ranked = dishes
      .map(d => ({ dish: d, avg: dishAverage(d.id) }))
      .filter(x => x.avg != null)
      .sort((a, b) => b.avg - a.avg);
    return { ...r, dishCount: dishes.length, avg: average(ranked.map(x => x.avg)), best: ranked[0]?.dish };
  }).sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));

  if (!rows.length) {
    $('#view').innerHTML = `<div class="empty"><strong>Nessun ristorante</strong>Si aggiungono insieme al primo piatto.</div>`;
    return;
  }

  $('#view').innerHTML = rows.map(r => {
    const details = [r.city, plural(r.dishCount, 'piatto', 'piatti'), r.best && `il migliore: ${r.best.name}`]
      .filter(Boolean).map(escapeHtml).join(' · ');
    return `<div class="card">
      <div><h3>${escapeHtml(r.name)}</h3><p>${details}</p></div>
      <div class="row">
        <span class="dish-name">${formatScore(r.avg)}</span>
        <button class="btn" data-show-dishes="${escapeHtml(r.id)}">Vedi piatti</button>
        <button class="btn link" data-edit-restaurant="${escapeHtml(r.id)}">Modifica</button>
      </div>
    </div>`;
  }).join('');

  $$('[data-show-dishes]').forEach(b => b.addEventListener('click', () => {
    ui.restaurantFilter = b.dataset.showDishes;
    goTo('piatti');
  }));
  $$('[data-edit-restaurant]').forEach(b => b.addEventListener('click', () => openRestaurantForm(b.dataset.editRestaurant)));
}

// ----- Amici e dati -----
function renderFriendsView() {
  const people = data.people.map(p => `
    <div class="card">
      <div class="row">${faceHtml(p)}<h3>${escapeHtml(p.name)}</h3></div>
      <p>${plural(data.votes.filter(v => v.personId === p.id).length, 'voto dato', 'voti dati')}</p>
      <div class="row">
        <button class="btn link" data-rename="${escapeHtml(p.id)}">Rinomina</button>
        ${data.people.length > 1 ? `<button class="btn link" data-remove="${escapeHtml(p.id)}">Rimuovi</button>` : ''}
      </div>
    </div>`).join('');

  $('#view').innerHTML = `
    <section class="section">
      <h2>Amici</h2>
      ${people}
      <form id="add-person" class="row" style="margin-top:14px">
        <input class="field" id="person-name" placeholder="Nome di un amico" aria-label="Nome nuovo amico" style="flex:1 1 200px">
        <button class="btn primary">Aggiungi amico</button>
      </form>
    </section>

    <section class="section">
      <h2>Condividi con gli amici</h2>
      <p>Tutto resta su questo dispositivo, senza cloud. Per mettere insieme i voti di più telefoni,
         copia i dati e mandali a un amico: lui li incolla qui sotto e l’app unisce piatti e voti senza cancellare i suoi.</p>
      <div class="row">
        <button class="btn primary" id="copy-data">Copia i miei dati</button>
        <label class="btn" style="margin:0;display:inline-flex;align-items:center">
          Importa da file<input type="file" id="import-file" accept=".json,.txt,application/json" hidden>
        </label>
      </div>
      <label for="import-text">Incolla i dati ricevuti</label>
      <textarea class="field" id="import-text" placeholder="Incolla qui il testo che ti hanno mandato"></textarea>
      <p class="error" id="import-error"></p>
      <button class="btn" id="import-data">Unisci i dati</button>
    </section>

    <section class="section">
      <h2>Backup</h2>
      <p>I dati vivono solo in questa app. Ogni tanto tocca “Copia i miei dati” e incollali in una nota:
         è il tuo backup. Per ripristinarlo, incollalo nel riquadro qui sopra.</p>
    </section>

    <section class="section">
      <h2>Ricomincia</h2>
      <p>Cancella tutto ciò che è salvato su questo dispositivo.</p>
      <button class="btn danger" id="wipe-data">Cancella tutto</button>
    </section>

    <p class="version">Versione ${APP_VERSION} · voti da ${MIN_SCORE} a ${MAX_SCORE}</p>`;

  $('#add-person').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('#person-name').value.trim();
    if (!name) return;
    data.people.push({ id: newId(), name, color: PERSON_COLORS[data.people.length % PERSON_COLORS.length] });
    saveData();
    refreshAll();
  });

  $$('[data-rename]').forEach(b => b.addEventListener('click', () => {
    const person = findPerson(b.dataset.rename);
    openRenameForm(person.name, newName => { person.name = newName; saveData(); refreshAll(); });
  }));

  $$('[data-remove]').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.remove;
    changeWithUndo('Amico rimosso', () => {
      data.people = data.people.filter(p => p.id !== id);
      data.votes = data.votes.filter(v => v.personId !== id);
      if (data.me === id) data.me = data.people[0].id;
    });
  }));

  $('#copy-data').addEventListener('click', copyData);
  $('#import-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    $('#import-text').value = await file.text();
    importData();
  });
  $('#import-data').addEventListener('click', importData);
  $('#wipe-data').addEventListener('click', () => {
    changeWithUndo('Tutto cancellato', () => { data = createEmptyData(); });
    goTo('piatti');
  });
}


// ============================================================
// 6. Pannelli
// ============================================================
let focusBeforeSheet = null;
let savedScrollY = 0;

const isSheetOpen = () => $('#sheet').classList.contains('open');

/*
  Blocca lo scorrimento della pagina sotto il pannello.
  Safari su iPhone ignora overflow:hidden sul body, quindi il body viene "fissato"
  nella posizione attuale e rimesso a posto alla chiusura.
*/
function lockPageScroll() {
  savedScrollY = window.scrollY;
  document.body.style.top = `-${savedScrollY}px`;
  document.body.classList.add('scroll-locked');
}

function unlockPageScroll() {
  document.body.classList.remove('scroll-locked');
  document.body.style.top = '';
  window.scrollTo(0, savedScrollY);
}

function openSheet(html) {
  if (!isSheetOpen()) {            // se un pannello è già aperto (es. da dettaglio a modifica) si sostituisce il contenuto
    focusBeforeSheet = document.activeElement;
    lockPageScroll();
    $('#sheet').classList.add('open');
  }
  const panel = $('#sheet-panel');
  panel.innerHTML = html;
  panel.scrollTop = 0;
  $$('[data-close-sheet]').forEach(b => b.addEventListener('click', closeSheet));
  setTimeout(() => panel.querySelector('input, textarea, button')?.focus({ preventScroll: true }), 30);
}

function closeSheet() {
  if (!isSheetOpen()) return;
  $('#sheet').classList.remove('open');
  unlockPageScroll();
  focusBeforeSheet?.focus?.({ preventScroll: true });
}

/** Pulsanti da 1 a 10. */
function scorePickerHtml(selected = 0) {
  const buttons = SCORES.map(n =>
    `<button type="button" class="score-btn" data-score="${n}" aria-pressed="${n <= selected}" aria-label="${n} su ${MAX_SCORE}">${n}</button>`);
  return `<div class="score-picker" role="group" aria-label="Voto da ${MIN_SCORE} a ${MAX_SCORE}">${buttons.join('')}</div>`;
}

function bindScorePicker(onChange) {
  $$('.score-btn').forEach(btn => btn.addEventListener('click', () => {
    const score = Number(btn.dataset.score);
    $$('.score-btn').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.score) <= score)));
    onChange(score);
  }));
}

function saveVote(dishId, score, comment) {
  data.votes = data.votes.filter(v => !(v.dishId === dishId && v.personId === data.me));
  data.votes.push({ dishId, personId: data.me, score: clampScore(score), comment, updatedAt: Date.now() });
}

// ----- Dettaglio piatto: voti di tutti + il mio voto -----
function openDishDetail(dishId) {
  const dish = findDish(dishId);
  if (!dish) return;
  const votes = votesForDish(dishId).sort((a, b) => b.updatedAt - a.updatedAt);
  const myVote = myVoteForDish(dishId);
  let score = myVote?.score ?? 0;

  const reviews = votes.map(v => {
    const person = findPerson(v.personId);
    if (!person) return '';
    return `<div class="review">
      ${faceHtml(person)}
      <strong>${escapeHtml(person.name)}</strong>
      <span class="review-score">${v.score}/${MAX_SCORE}</span>
      ${v.comment ? `<p>${escapeHtml(v.comment)}</p>` : ''}
    </div>`;
  }).join('') || '<p class="note">Nessun voto ancora.</p>';

  const info = [findRestaurant(dish.restaurantId)?.name, formatDate(dish.date), `aggiunto da ${findPerson(dish.addedBy)?.name ?? 'qualcuno'}`]
    .filter(Boolean).map(escapeHtml).join(' · ');

  openSheet(`
    <h2>${escapeHtml(dish.name)}</h2>
    <p class="note" style="margin-top:6px">${info}</p>
    <div class="big-score">${formatScore(dishAverage(dishId))}
      <span>su ${MAX_SCORE} · media di ${plural(votes.length, 'voto', 'voti')}</span></div>
    ${reviews}

    <form id="vote-form">
      <label>Il voto di ${escapeHtml(currentName())}</label>
      ${scorePickerHtml(score)}
      <label for="vote-comment">Commento</label>
      <textarea class="field" id="vote-comment" placeholder="Com’era?">${escapeHtml(myVote?.comment ?? '')}</textarea>
      <p class="error" id="vote-error"></p>
      <div class="row" style="justify-content:space-between;margin-top:10px">
        <button class="btn primary">${myVote ? 'Aggiorna voto' : 'Salva voto'}</button>
        <div class="row">
          <button type="button" class="btn link" id="edit-dish">Modifica piatto</button>
          <button type="button" class="btn link" id="delete-dish">Elimina piatto</button>
          <button type="button" class="btn link" data-close-sheet>Chiudi</button>
        </div>
      </div>
    </form>`);

  bindScorePicker(s => { score = s; });

  $('#vote-form').addEventListener('submit', e => {
    e.preventDefault();
    if (!score) { $('#vote-error').textContent = `Scegli un voto da ${MIN_SCORE} a ${MAX_SCORE}.`; return; }
    saveVote(dishId, score, $('#vote-comment').value.trim());
    saveData();
    closeSheet();
    showToast(myVote ? 'Voto aggiornato' : 'Voto salvato');
    render();
  });
  $('#edit-dish').addEventListener('click', () => openDishForm(dish));
  $('#delete-dish').addEventListener('click', () => {
    closeSheet();
    changeWithUndo('Piatto eliminato', () => {
      data.dishes = data.dishes.filter(d => d.id !== dishId);
      data.votes = data.votes.filter(v => v.dishId !== dishId);
    });
  });
}

// ----- Nuovo piatto / modifica piatto -----
function openDishForm(dish = null) {
  const isNew = !dish;
  const selectedRestaurant = dish?.restaurantId || ui.restaurantFilter || data.restaurants[0]?.id || '';
  let score = 0;

  const restaurantOptions = data.restaurants
    .map(r => `<option value="${escapeHtml(r.id)}"${r.id === selectedRestaurant ? ' selected' : ''}>${escapeHtml(r.name)}</option>`)
    .join('');

  openSheet(`
    <h2>${isNew ? 'Nuovo piatto' : 'Modifica piatto'}</h2>
    <form id="dish-form">
      <label for="dish-name">Piatto</label>
      <input class="field" id="dish-name" value="${escapeHtml(dish?.name ?? '')}" placeholder="Es. Amatriciana" autocomplete="off">

      <label for="dish-restaurant">Ristorante</label>
      <select class="field" id="dish-restaurant">
        ${restaurantOptions}
        <option value="__new"${data.restaurants.length ? '' : ' selected'}>+ Nuovo ristorante</option>
      </select>
      <div id="new-restaurant" hidden>
        <label for="new-restaurant-name">Nome del ristorante</label>
        <input class="field" id="new-restaurant-name" placeholder="Es. Osteria da Gino">
        <label for="new-restaurant-city">Città</label>
        <input class="field" id="new-restaurant-city" placeholder="Facoltativa">
      </div>

      <label for="dish-date">Data</label>
      <input class="field" type="date" id="dish-date" value="${escapeHtml(dish?.date ?? todayISO())}">

      ${isNew ? `
        <label>Il tuo voto (${escapeHtml(currentName())})</label>
        ${scorePickerHtml(0)}
        <label for="dish-comment">Commento</label>
        <textarea class="field" id="dish-comment" placeholder="Facoltativo"></textarea>` : ''}

      <p class="error" id="dish-error"></p>
      <div class="row" style="margin-top:10px">
        <button class="btn primary">${isNew ? 'Aggiungi piatto' : 'Salva modifiche'}</button>
        <button type="button" class="btn link" data-close-sheet>Annulla</button>
      </div>
    </form>`);

  const toggleNewRestaurant = () => { $('#new-restaurant').hidden = $('#dish-restaurant').value !== '__new'; };
  toggleNewRestaurant();
  $('#dish-restaurant').addEventListener('change', toggleNewRestaurant);
  if (isNew) bindScorePicker(s => { score = s; });

  $('#dish-form').addEventListener('submit', e => {
    e.preventDefault();
    const showError = msg => { $('#dish-error').textContent = msg; };

    const name = $('#dish-name').value.trim();
    if (!name) return showError('Scrivi il nome del piatto.');

    let restaurantId = $('#dish-restaurant').value;
    if (restaurantId === '__new') {
      const restaurantName = $('#new-restaurant-name').value.trim();
      if (!restaurantName) return showError('Scrivi il nome del ristorante.');
      restaurantId = findOrCreateRestaurant(restaurantName, $('#new-restaurant-city').value.trim());
    }
    const date = $('#dish-date').value || todayISO();

    if (isNew) {
      const id = newId();
      data.dishes.push({ id, restaurantId, name, date, addedBy: data.me, isSample: false });
      if (score) saveVote(id, score, $('#dish-comment').value.trim());
    } else {
      Object.assign(dish, { name, restaurantId, date, isSample: false });
    }

    saveData();
    closeSheet();
    showToast(isNew ? 'Piatto aggiunto' : 'Modifiche salvate');
    render();
  });

  setTimeout(() => $('#dish-name').focus(), 50);
}

/** Riusa un ristorante con lo stesso nome, altrimenti lo crea. Restituisce l'id. */
function findOrCreateRestaurant(name, city) {
  const existing = data.restaurants.find(r => r.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const restaurant = { id: newId(), name, city };
  data.restaurants.push(restaurant);
  return restaurant.id;
}

// ----- Ristorante -----
function openRestaurantForm(restaurantId) {
  const restaurant = findRestaurant(restaurantId);
  if (!restaurant) return;

  openSheet(`
    <h2>Modifica ristorante</h2>
    <form id="restaurant-form">
      <label for="restaurant-name">Nome</label>
      <input class="field" id="restaurant-name" value="${escapeHtml(restaurant.name)}">
      <label for="restaurant-city">Città</label>
      <input class="field" id="restaurant-city" value="${escapeHtml(restaurant.city)}">
      <div class="row" style="margin-top:14px">
        <button class="btn primary">Salva modifiche</button>
        <button type="button" class="btn link" id="delete-restaurant">Elimina ristorante e piatti</button>
        <button type="button" class="btn link" data-close-sheet>Annulla</button>
      </div>
    </form>`);

  $('#restaurant-form').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('#restaurant-name').value.trim();
    if (!name) return;
    restaurant.name = name;
    restaurant.city = $('#restaurant-city').value.trim();
    saveData();
    closeSheet();
    showToast('Modifiche salvate');
    render();
  });

  $('#delete-restaurant').addEventListener('click', () => {
    closeSheet();
    changeWithUndo('Ristorante eliminato', () => {
      const dishIds = new Set(data.dishes.filter(d => d.restaurantId === restaurantId).map(d => d.id));
      data.restaurants = data.restaurants.filter(r => r.id !== restaurantId);
      data.dishes = data.dishes.filter(d => !dishIds.has(d.id));
      data.votes = data.votes.filter(v => !dishIds.has(v.dishId));
      if (ui.restaurantFilter === restaurantId) ui.restaurantFilter = '';
    });
  });
}

// ----- Rinomina persona -----
function openRenameForm(currentValue, onSave) {
  openSheet(`
    <h2>Rinomina</h2>
    <form id="rename-form">
      <input class="field" id="rename-value" value="${escapeHtml(currentValue)}" aria-label="Nuovo nome" style="margin-top:14px">
      <div class="row" style="margin-top:14px">
        <button class="btn primary">Salva</button>
        <button type="button" class="btn link" data-close-sheet>Annulla</button>
      </div>
    </form>`);

  $('#rename-form').addEventListener('submit', e => {
    e.preventDefault();
    const value = $('#rename-value').value.trim();
    if (!value) return;
    onSave(value);
    closeSheet();
  });
  setTimeout(() => $('#rename-value').select(), 50);
}


// ============================================================
// 7. Importa / esporta
// ============================================================
async function copyData() {
  const { me, ...shareable } = data;   // "me" è personale di questo telefono: non si condivide
  const text = JSON.stringify(shareable);
  try {
    await navigator.clipboard.writeText(text);
    showToast('Dati copiati: incollali in un messaggio');
  } catch {
    $('#import-text').value = text;
    $('#import-text').select();
    showToast('Seleziona e copia il testo qui sotto');
  }
}

/** Unisce elementi con lo stesso id; per i doppioni decide `pick`. */
function mergeBy(current, incoming, keyOf, pick = existing => existing) {
  const byKey = new Map(current.map(item => [keyOf(item), item]));
  for (const item of incoming) {
    const key = keyOf(item);
    byKey.set(key, byKey.has(key) ? pick(byKey.get(key), item) : item);
  }
  return [...byKey.values()];
}

function importData() {
  const showError = msg => { $('#import-error').textContent = msg; };

  let parsed;
  try { parsed = JSON.parse($('#import-text').value); }
  catch { return showError('Il testo non è valido. Incolla esattamente ciò che ti hanno mandato.'); }

  const incoming = migrate(parsed);   // converte anche dati di amici con versioni vecchie (voti 1-5)
  if (!incoming) return showError('Questi non sembrano dati di Assaggi tra amici.');

  changeWithUndo('Dati uniti', () => {
    data.people      = mergeBy(data.people, incoming.people, p => p.id);
    data.restaurants = mergeBy(data.restaurants, incoming.restaurants, r => r.id);
    data.dishes      = mergeBy(data.dishes, incoming.dishes, d => d.id);
    data.votes       = mergeBy(data.votes, incoming.votes, v => `${v.dishId}|${v.personId}`,
                               (mine, theirs) => theirs.updatedAt > mine.updatedAt ? theirs : mine);   // vince il voto più recente
  });
  goTo('piatti');
}


// ============================================================
// 8. Avvisi con "Annulla"
// ============================================================
let undoSnapshot = null;
let toastTimer = null;

function showToast(message, snapshot = null) {
  undoSnapshot = snapshot;
  $('#toast-message').textContent = message;
  $('#toast-undo').hidden = !snapshot;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 5000);
}

/** Esegue una modifica, salva, aggiorna la vista e permette di annullarla. */
function changeWithUndo(message, change) {
  const snapshot = JSON.stringify(data);
  change();
  saveData();
  refreshAll();
  showToast(message, snapshot);
}

$('#toast-undo').addEventListener('click', () => {
  if (undoSnapshot) {
    data = JSON.parse(undoSnapshot);
    saveData();
    refreshAll();
  }
  $('#toast').classList.remove('show');
});


// ============================================================
// 9. Navigazione e avvio
// ============================================================
function refreshAll() {
  renderPersonPicker();
  render();
}

function goTo(view) {
  ui.view = view;
  try { history.replaceState(null, '', '#' + view); } catch { /* ignorato */ }
  render();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  // Quando arriva una versione nuova dell'app, ricarica una volta per mostrarla subito.
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register('sw.js').then(reg => reg.update()).catch(() => {});
}

$$('.tab').forEach(tab => tab.addEventListener('click', () => goTo(tab.dataset.view)));
$('#person-picker').addEventListener('change', e => { data.me = e.target.value; saveData(); render(); });
$('#add-dish').addEventListener('click', () => openDishForm());
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && isSheetOpen()) closeSheet(); });
// Un trascinamento sullo sfondo scuro non deve muovere nulla
$('#sheet').addEventListener('touchmove', e => { if (e.target.id === 'sheet') e.preventDefault(); }, { passive: false });
window.addEventListener('hashchange', () => {
  const view = location.hash.slice(1);
  if (view && view !== ui.view) { ui.view = view; render(); }
});

ui.view = location.hash.slice(1) || 'piatti';
refreshAll();
try { navigator.storage?.persist?.(); } catch { /* non supportato */ }
registerServiceWorker();

})();
