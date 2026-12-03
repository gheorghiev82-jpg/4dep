// Документы 4 департамента — оболочка программы: вход, главная, пользователи, журнал.
'use strict';

const cfg = window.APP_CONFIG;
const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

const $view = document.getElementById('view');
const $top = document.getElementById('topbar');
const state = { me: null, sections: [], needPassword: false };

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3500);
}
function errText(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/Invalid login credentials/i.test(m)) return 'Неверная почта или пароль.';
  if (/row-level security/i.test(m)) return 'Нет прав на это действие.';
  if (/Password should be/i.test(m)) return 'Пароль слишком простой: нужно не меньше 8 символов.';
  return m;
}
const fmtTime = (iso) => new Date(iso).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
const isAdmin = () => state.me && state.me.role === 'admin' && state.me.active;
const isOwner = () => isAdmin() && state.me.is_owner;

// ---------- auth ----------
// Приглашение или сброс пароля: Supabase возвращает сюда с type=invite|recovery.
if (/type=(invite|recovery)/.test(location.hash + location.search)) state.needPassword = true;

sb.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') { state.needPassword = true; route(); }
  if (event === 'SIGNED_OUT') { state.me = null; route(); }
});

async function loadMe() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { state.me = null; return; }
  const { data, error } = await sb.from('profiles').select('*').eq('id', session.user.id).single();
  if (error) { state.me = null; throw error; }
  state.me = data;
  const s = await sb.from('sections').select('*').eq('active', true).order('sort');
  state.sections = s.data || [];
}

function viewLogin() {
  $top.hidden = true;
  $view.innerHTML = `
    <form class="card narrow" id="f">
      <div class="center"><img src="icon.svg" width="56" height="56" alt=""></div>
      <h1 class="center">Документы 4 департамента</h1>
      <label for="email">Почта</label>
      <input id="email" type="email" autocomplete="username" required>
      <label for="pw">Пароль</label>
      <input id="pw" type="password" autocomplete="current-password" required>
      <button class="primary" type="submit">Войти</button>
      <p class="center"><button type="button" class="link muted" id="forgot">Забыли пароль?</button></p>
      <p class="err" id="e"></p>
    </form>`;
  const f = document.getElementById('f');
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.pw.value });
    btn.disabled = false;
    if (error) { document.getElementById('e').textContent = errText(error); return; }
    route();
  };
  document.getElementById('forgot').onclick = async () => {
    const email = f.email.value.trim();
    if (!email) { document.getElementById('e').textContent = 'Введите почту, на неё придёт ссылка.'; return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    document.getElementById('e').textContent = error ? errText(error) : 'Если такая почта есть в программе, на неё пришла ссылка для нового пароля.';
  };
}

function viewSetPassword() {
  $top.hidden = true;
  $view.innerHTML = `
    <form class="card narrow" id="f">
      <h1 class="center">Придумайте пароль</h1>
      <p class="muted">Не меньше 8 символов. Этим паролем вы будете входить в программу.</p>
      <label for="p1">Новый пароль</label>
      <input id="p1" type="password" autocomplete="new-password" minlength="8" required>
      <label for="p2">Ещё раз</label>
      <input id="p2" type="password" autocomplete="new-password" minlength="8" required>
      <button class="primary" type="submit">Сохранить</button>
      <p class="err" id="e"></p>
    </form>`;
  const f = document.getElementById('f');
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    if (f.p1.value !== f.p2.value) { document.getElementById('e').textContent = 'Пароли не совпадают.'; return; }
    const { error } = await sb.auth.updateUser({ password: f.p1.value });
    if (error) { document.getElementById('e').textContent = errText(error); return; }
    state.needPassword = false;
    history.replaceState(null, '', location.pathname);
    toast('Пароль сохранён');
    route();
  };
}

// ---------- главная ----------
function viewHome() {
  const tiles = state.sections.map((s) => `
    <button class="tile" data-go="#/s/${esc(s.id)}"><b>${esc(s.title)}</b><small>${esc(s.source_sheet)}</small></button>`).join('');
  const admin = isAdmin() ? `
    <h2>Администрирование</h2>
    <div class="tiles">
      <button class="tile admin" data-go="#/users"><b>Пользователи</b><small>кто что видит и заполняет</small></button>
      <button class="tile admin" data-go="#/log"><b>Журнал</b><small>кто, когда, что изменил</small></button>
      <button class="tile admin" data-go="#/disc"><b>Расхождения</b><small>что не разобралось при переносе</small></button>
    </div>` : '';
  $view.innerHTML = `
    <h1>Разделы</h1>
    ${state.sections.length ? `<div class="tiles">${tiles}</div>` : '<p class="muted">Вам пока не открыт ни один раздел. Обратитесь к администратору.</p>'}
    ${admin}`;
}

function viewSection(id) {
  const s = state.sections.find((x) => x.id === id);
  if (!s) { $view.innerHTML = '<p class="muted">Раздел не найден или закрыт для вас.</p>'; return; }
  if (s.kind === 'requests') return viewRequests(s);
  if (s.kind === 'reference') return viewReference(s);
  $view.innerHTML = `<h1>${esc(s.title)}</h1><div class="card"><p class="muted">Раздел переносится из «${esc(s.source_sheet)}». Формы появятся на следующем этапе.</p></div>`;
}

const STATUS = { new: 'новая', open: 'в работе', done: 'выполнена', rejected: 'отказ' };
const fmtDate = (d) => (d ? d.split('-').reverse().join('.') : '');

const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

// Может ли текущий пользователь заполнять раздел (база всё равно проверяет сама).
async function canEditSection(s) {
  if (isAdmin()) return true;
  const { data } = await sb.from('section_access').select('level').eq('user_id', state.me.id).eq('section_id', s.id);
  return (data || []).some((x) => x.level === 'edit');
}

// Поля формы заявки: [колонка, подпись, тип]
const REQ_FIELDS = [
  ['number', '№ заявки', 'text'], ['submitted_at', 'Дата подачи', 'date'],
  ['place', 'Место (магазин, кабинет)', 'text'], ['submitted_by', 'Кто подал', 'text'],
  ['description', 'Описание', 'area'], ['executor', 'Исполнитель', 'text'],
  ['rzp', 'РЗП', 'text'], ['cost', 'Стоимость', 'num'],
  ['status', 'Статус', 'status'], ['resolved_at', 'Дата решения', 'date'], ['comment', 'Комментарий', 'area'],
];

async function viewRequests(s) {
  $view.innerHTML = `<h1>${esc(s.title)}</h1><p class="muted">Загрузка…</p>`;
  const [{ data, error }, canEdit] = await Promise.all([
    sb.from('requests').select('*').eq('section_id', s.id)
      .order('submitted_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(5000),
    canEditSection(s),
  ]);
  if (error) { $view.innerHTML = `<p class="err">${esc(errText(error))}</p>`; return; }
  $view.innerHTML = `<h1>${esc(s.title)}</h1>
    <div class="row" style="margin-bottom:12px">
      ${canEdit ? '<button class="primary" id="new" style="width:auto;margin:0">+ Новая заявка</button>' : ''}
      <input id="q" type="search" placeholder="Поиск: номер, место, описание, фамилия" style="flex:1;min-width:220px">
      <select id="st" style="width:auto"><option value="">все статусы</option>
        ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    </div>
    <p class="muted" id="cnt"></p>
    <div class="card" style="overflow-x:auto"><table>
      <thead><tr><th>№</th><th>Место</th><th>Кто подал</th><th>Описание</th><th>Подана</th><th>Решена</th><th>Исполнитель</th><th>Комментарий</th><th>Статус</th></tr></thead>
      <tbody id="rows"></tbody></table></div>
    <dialog id="dlg" class="card" style="max-width:560px;width:94vw"><form id="df"></form></dialog>`;
  const draw = () => {
    const q = document.getElementById('q').value.trim().toLowerCase();
    const st = document.getElementById('st').value;
    const list = data.filter((r) => (!st || r.status === st) &&
      (!q || [r.number, r.place, r.submitted_by, r.description, r.executor, r.comment, r.rzp].join(' ').toLowerCase().includes(q)));
    document.getElementById('cnt').textContent = `Заявок: ${list.length} из ${data.length}` +
      (list.length > 500 ? '. Показаны первые 500 — уточните поиск.' : '') + (canEdit ? ' Нажмите на заявку, чтобы изменить.' : '');
    document.getElementById('rows').innerHTML = list.slice(0, 500).map((r) => `<tr data-id="${r.id}"${canEdit ? ' class="click"' : ''}>
      <td>${esc(r.number)}</td><td>${esc(r.place)}</td><td>${esc(r.submitted_by)}</td><td>${esc(r.description)}</td>
      <td>${fmtDate(r.submitted_at)}</td><td>${fmtDate(r.resolved_at)}</td><td>${esc(r.executor)}</td>
      <td>${esc(r.comment)}</td><td>${STATUS[r.status] || esc(r.status)}</td></tr>`).join('');
  };
  document.getElementById('q').oninput = draw;
  document.getElementById('st').onchange = draw;
  draw();
  if (!canEdit) return;

  const dlg = document.getElementById('dlg'), df = document.getElementById('df');
  const nextNumber = () => {
    const nums = data.map((r) => parseInt(r.number, 10)).filter(Number.isFinite);
    return nums.length ? String(Math.max(...nums) + 1) : '1';
  };
  const openForm = (r) => {
    const v = r || { number: nextNumber(), submitted_at: today(), status: 'new' };
    const input = ([f, h, t]) => {
      const val = v[f] ?? '';
      const id = `r_${f}`;
      if (t === 'area') return `<label for="${id}">${h}</label><textarea id="${id}" name="${f}" rows="3" ${f === 'description' ? 'required' : ''}>${esc(val)}</textarea>`;
      if (t === 'status') return `<label for="${id}">${h}</label><select id="${id}" name="${f}">
        ${Object.entries(STATUS).map(([k, n]) => `<option value="${k}" ${val === k ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
      const type = t === 'num' ? 'number" step="any' : t;
      return `<label for="${id}">${h}</label><input id="${id}" name="${f}" type="${type}" value="${esc(val)}">`;
    };
    df.innerHTML = `<h2 style="margin-top:0">${r ? `Заявка № ${esc(r.number || '—')}` : 'Новая заявка'}</h2>
      <div class="form2">${REQ_FIELDS.map((f) => `<div class="${f[2] === 'area' ? 'wide' : ''}">${input(f)}</div>`).join('')}</div>
      <div class="row" style="margin-top:16px">
        <button class="primary" style="width:auto;margin:0" type="submit">Сохранить</button>
        <button type="button" class="ghost" id="dcancel">Отмена</button>
        ${r && isAdmin() ? '<button type="button" class="ghost danger" id="ddel" style="margin-left:auto">Удалить</button>' : ''}
      </div><p class="err" id="derr"></p>`;
    // Выполнена/отказ без даты решения — подставляем сегодня.
    const el = df.elements;
    el.status.onchange = () => { if (['done', 'rejected'].includes(el.status.value) && !el.resolved_at.value) el.resolved_at.value = today(); };
    document.getElementById('dcancel').onclick = () => dlg.close();
    const del = document.getElementById('ddel');
    if (del) del.onclick = async () => {
      if (!confirm(`Удалить заявку № ${r.number || ''}? Запись останется в журнале.`)) return;
      const res = await sb.from('requests').delete().eq('id', r.id);
      if (res.error) { document.getElementById('derr').textContent = errText(res.error); return; }
      dlg.close(); toast('Заявка удалена'); viewRequests(s);
    };
    df.onsubmit = async (ev) => {
      ev.preventDefault();
      const row = {};
      REQ_FIELDS.forEach(([f, , t]) => {
        const x = df.elements[f].value.trim();
        row[f] = x === '' ? null : t === 'num' ? Number(x) : x;
      });
      if (row.resolved_at && row.submitted_at && row.resolved_at < row.submitted_at) {
        document.getElementById('derr').textContent = 'Дата решения раньше даты подачи. Проверьте год.'; return;
      }
      const btn = df.querySelector('button[type=submit]'); btn.disabled = true;
      const res = r ? await sb.from('requests').update(row).eq('id', r.id)
        : await sb.from('requests').insert({ ...row, section_id: s.id });
      btn.disabled = false;
      if (res.error) { document.getElementById('derr').textContent = errText(res.error); return; }
      dlg.close(); toast(r ? 'Заявка сохранена' : 'Заявка добавлена'); viewRequests(s);
    };
    dlg.showModal();
  };
  document.getElementById('new').onclick = () => openForm(null);
  document.getElementById('rows').onclick = (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (tr) openForm(data.find((x) => String(x.id) === tr.dataset.id));
  };
}

// ---------- справочники ----------
// Каждая категория — своя таблица. Поле 'title' лежит в колонке title, остальные — в data (jsonb).
const REF_CATS = [
  { id: 'fox_monthly', title: 'Fox Cloud — ежемесячный счёт', vatTotal: true,
    fields: [['num', '№', 'num'], ['title', 'Предмет счёта'], ['amount', 'Сумма', 'num'], ['purpose', 'Назначение'], ['where', 'Где сейчас'], ['note', 'Примечание']] },
  { id: 'annual', title: 'Годовая оплата',
    fields: [['num', '№', 'num'], ['title', 'Предмет счёта'], ['amount', 'Сумма', 'num'], ['vat', 'НДС', 'num'], ['total', 'Всего', 'num'], ['note', 'Примечание']] },
  { id: 'antenna', title: 'Orange — антенны 4G в торговой сети',
    fields: [['title', 'Магазин'], ['phone', 'Номер']] },
  { id: 'purchase', title: 'Процедура закупки ТМЦ',
    fields: [['num', 'Шаг', 'num'], ['title', 'Что сделать']] },
];
const fmtNum = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 2 }));

async function viewReference(s) {
  $view.innerHTML = `<h1>${esc(s.title)}</h1><p class="muted">Загрузка…</p>`;
  const [r, acc] = await Promise.all([
    sb.from('reference_items').select('*').eq('section_id', s.id).order('id'),
    isAdmin() ? Promise.resolve({ data: [{ level: 'edit' }] })
      : sb.from('section_access').select('level').eq('user_id', state.me.id).eq('section_id', s.id),
  ]);
  if (r.error) { $view.innerHTML = `<p class="err">${esc(errText(r.error))}</p>`; return; }
  const canEdit = (acc.data || []).some((x) => x.level === 'edit');
  const val = (it, f) => (f === 'title' ? it.title : (it.data || {})[f]);
  const sortKey = (it) => { const n = Number((it.data || {}).num); return Number.isFinite(n) ? n : 1e9; };

  const block = (c) => {
    const items = r.data.filter((it) => it.category === c.id).sort((a, b) => sortKey(a) - sortKey(b) || a.id - b.id);
    const cell = (it, [f, , t]) => `<td${t === 'num' ? ' style="text-align:right;white-space:nowrap"' : ''}>${t === 'num' ? fmtNum(val(it, f)) : esc(val(it, f))}</td>`;
    const sum = items.reduce((a, it) => a + (Number((it.data || {}).amount) || 0), 0);
    const rest = `<td colspan="${c.fields.length - 3 + (canEdit ? 1 : 0)}"></td>`;
    const foot = c.vatTotal ? `<tr><td></td><td><b>Итого</b></td><td style="text-align:right"><b>${fmtNum(sum)}</b></td>${rest}</tr>
      <tr><td></td><td>НДС 20%</td><td style="text-align:right">${fmtNum(sum * 0.2)}</td>${rest}</tr>
      <tr><td></td><td><b>Всего к оплате</b></td><td style="text-align:right"><b>${fmtNum(sum * 1.2)}</b></td>${rest}</tr>` : '';
    return `<h2>${esc(c.title)}</h2>
      <div class="card" style="overflow-x:auto"><table>
        <tr>${c.fields.map(([, h, t]) => `<th${t === 'num' ? ' style="text-align:right"' : ''}>${esc(h)}</th>`).join('')}${canEdit ? '<th></th>' : ''}</tr>
        ${items.map((it) => `<tr>${c.fields.map((f) => cell(it, f)).join('')}${canEdit ? `<td style="white-space:nowrap">
          <button class="ghost small" data-edit="${it.id}">Изменить</button>
          ${isAdmin() ? `<button class="ghost small" data-del="${it.id}">Удалить</button>` : ''}</td>` : ''}</tr>`).join('')
          || `<tr><td colspan="${c.fields.length + 1}" class="muted">Пусто</td></tr>`}
        ${foot}
      </table>
      ${canEdit ? `<p><button class="ghost small" data-add="${c.id}">+ Добавить строку</button></p>` : ''}</div>`;
  };

  $view.innerHTML = `<h1>${esc(s.title)}</h1>
    <p class="muted">Перенесено из «Система отчетности Сис админа.xlsx».${canEdit ? '' : ' У вас доступ только на просмотр.'}</p>
    ${REF_CATS.map(block).join('')}
    <dialog id="dlg" class="card" style="max-width:520px;width:92vw"><form method="dialog" id="df"></form></dialog>`;

  const dlg = document.getElementById('dlg'), df = document.getElementById('df');
  const openForm = (c, it) => {
    df.innerHTML = `<h2 style="margin-top:0">${it ? 'Изменить строку' : 'Новая строка'} · ${esc(c.title)}</h2>
      ${c.fields.map(([f, h, t]) => `<label for="f_${f}">${esc(h)}</label>
        <input id="f_${f}" name="${f}" ${t === 'num' ? 'type="number" step="any"' : 'type="text"'} value="${esc(it ? val(it, f) ?? '' : '')}" ${f === 'title' ? 'required' : ''}>`).join('')}
      <div class="row" style="margin-top:16px"><button class="primary" style="width:auto;margin:0" value="ok">Сохранить</button>
        <button type="button" class="ghost" id="dcancel">Отмена</button></div><p class="err" id="derr"></p>`;
    document.getElementById('dcancel').onclick = () => dlg.close();
    df.onsubmit = async (ev) => {
      ev.preventDefault();
      const data = { ...((it && it.data) || {}) };
      let title = '';
      c.fields.forEach(([f, , t]) => {
        const v = df.elements[f].value.trim();
        if (f === 'title') { title = v; return; }
        if (v === '') delete data[f]; else data[f] = t === 'num' ? Number(v) : v;
      });
      const q = it ? sb.from('reference_items').update({ title, data }).eq('id', it.id)
        : sb.from('reference_items').insert({ section_id: s.id, category: c.id, title, data });
      const res = await q;
      if (res.error) { document.getElementById('derr').textContent = errText(res.error); return; }
      dlg.close(); toast('Сохранено'); viewReference(s);
    };
    dlg.showModal();
  };
  $view.querySelectorAll('button[data-add]').forEach((b) => b.onclick = () => openForm(REF_CATS.find((c) => c.id === b.dataset.add)));
  $view.querySelectorAll('button[data-edit]').forEach((b) => b.onclick = () => {
    const it = r.data.find((x) => String(x.id) === b.dataset.edit);
    openForm(REF_CATS.find((c) => c.id === it.category), it);
  });
  $view.querySelectorAll('button[data-del]').forEach((b) => b.onclick = async () => {
    const it = r.data.find((x) => String(x.id) === b.dataset.del);
    if (!confirm(`Удалить строку «${it.title}»? Запись останется в журнале.`)) return;
    const res = await sb.from('reference_items').delete().eq('id', it.id);
    toast(res.error ? errText(res.error) : 'Удалено'); if (!res.error) viewReference(s);
  });
}

async function viewDisc() {
  if (!isAdmin()) { location.hash = '#/'; return; }
  $view.innerHTML = '<h1>Расхождения при переносе</h1><p class="muted">Загрузка…</p>';
  const { data, error } = await sb.from('discrepancies').select('*').order('resolved').order('id');
  if (error) { $view.innerHTML = `<p class="err">${esc(errText(error))}</p>`; return; }
  const open = data.filter((d) => !d.resolved).length;
  $view.innerHTML = `<h1>Расхождения при переносе</h1>
    <p class="muted">Значения, которые не удалось разобрать однозначно. Открыто: ${open} из ${data.length}.
    Исправьте значение в заявке (или в исходной таблице) и отметьте строку решённой.</p>
    <div class="card" style="overflow-x:auto"><table>
      <tr><th>Где</th><th>Значение в таблице</th><th>Что не так</th><th>Решение</th></tr>
      ${data.map((d) => `<tr style="${d.resolved ? 'opacity:.5' : ''}">
        <td>${esc(d.source)}<br><span class="muted">${esc(d.location)}</span></td>
        <td>${esc(d.raw_value)}</td><td>${esc(d.note)}</td>
        <td>${d.resolved ? esc(d.resolution || 'решено')
          : `<div class="row"><input data-res="${d.id}" placeholder="Что сделано" style="min-width:160px"><button class="ghost small" data-ok="${d.id}">Решено</button></div>`}</td></tr>`).join('')}
    </table></div>`;
  $view.querySelectorAll('button[data-ok]').forEach((b) => b.onclick = async () => {
    const inp = $view.querySelector(`input[data-res="${b.dataset.ok}"]`);
    const r = await sb.from('discrepancies').update({ resolved: true, resolution: inp.value.trim() || 'решено' }).eq('id', b.dataset.ok);
    toast(r.error ? errText(r.error) : 'Отмечено'); if (!r.error) viewDisc();
  });
}

// ---------- пользователи ----------
async function viewUsers() {
  if (!isAdmin()) { location.hash = '#/'; return; }
  $view.innerHTML = '<h1>Пользователи</h1><p class="muted">Загрузка…</p>';
  const [p, a, all] = await Promise.all([
    sb.from('profiles').select('*').order('role').order('email'),
    sb.from('section_access').select('*'),
    sb.from('sections').select('*').order('sort'),
  ]);
  if (p.error || a.error || all.error) { $view.innerHTML = `<p class="err">${esc(errText(p.error || a.error || all.error))}</p>`; return; }
  let pending = [];
  if (isOwner()) {
    const d = await sb.from('default_access').select('*').order('email');
    const known = new Set(p.data.map((u) => u.email));
    const by = {};
    (d.data || []).filter((r) => !known.has(r.email)).forEach((r) => {
      by[r.email] ||= { email: r.email, full_name: null, role: 'employee', sections: [] };
      if (r.full_name) by[r.email].full_name = r.full_name;
      if (r.role === 'admin') by[r.email].role = 'admin';
      if (r.section_id) by[r.email].sections.push(r.section_id);
    });
    pending = Object.values(by);
  }
  const acc = {};
  a.data.forEach((r) => { (acc[r.user_id] ||= {})[r.section_id] = r.level; });
  const groups = [...new Set(all.data.map((s) => s.source_sheet))];

  const userCard = (u) => {
    const own = u.is_owner;
    const rights = u.role === 'admin'
      ? '<p class="muted">Администратор видит и заполняет все разделы.</p>'
      : `<div class="rights">${groups.map((g) => `<div class="grp">${esc(g)}</div>` + all.data.filter((s) => s.source_sheet === g).map((s) => {
          const v = (acc[u.id] || {})[s.id] || '';
          return `<span>${esc(s.title)}</span>
            <select data-u="${u.id}" data-s="${esc(s.id)}" aria-label="${esc(s.title)}">
              <option value="" ${v === '' ? 'selected' : ''}>нет доступа</option>
              <option value="view" ${v === 'view' ? 'selected' : ''}>смотреть</option>
              <option value="edit" ${v === 'edit' ? 'selected' : ''}>заполнять</option>
            </select>`;
        }).join('')).join('')}</div>`;
    const ownerCtl = isOwner() && !own ? `
      <div class="row">
        <select data-role="${u.id}" aria-label="Роль">
          <option value="employee" ${u.role === 'employee' ? 'selected' : ''}>сотрудник</option>
          <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>администратор</option>
        </select>
        <button class="ghost small" data-active="${u.id}" data-val="${u.active ? 'false' : 'true'}">${u.active ? 'Отключить' : 'Включить'}</button>
      </div>` : '';
    return `<div class="card user">
      <div class="user-head">
        <div><b>${esc(u.full_name || u.email)}</b><br><span class="muted">${esc(u.email)}</span>
          ${own ? ' <span class="badge">владелец</span>' : u.role === 'admin' ? ' <span class="badge">администратор</span>' : ''}
          ${u.active ? '' : ' <span class="badge off">отключён</span>'}</div>
        ${ownerCtl}
      </div>${rights}</div>`;
  };

  const pendingHtml = isOwner() ? `
    <h2>Допущены, но ещё не входили</h2>
    ${pending.length ? pending.map((x) => `<div class="card user"><div class="user-head">
        <div><b>${esc(x.full_name || x.email)}</b><br><span class="muted">${esc(x.email)}</span>
        ${x.role === 'admin' ? ' <span class="badge">администратор</span>' : ''}</div>
        <button class="ghost small" data-unpend="${esc(x.email)}">Убрать из списка</button></div>
        <p class="muted">${x.role === 'admin' ? 'Все разделы' : `Разделов: ${x.sections.length}`}. Права применятся при первом входе.</p></div>`).join('')
      : '<p class="muted">Нет.</p>'}
    <h2>Добавить сотрудника</h2>
    <form class="card" id="add">
      <label for="ne">Почта</label><input id="ne" type="email" required>
      <label for="nn">Имя</label><input id="nn" type="text" placeholder="Фамилия И. О.">
      <p class="muted">Разделы отметите в его карточке после первого входа. Затем отправьте приглашение в Supabase:
        Authentication → Users → Invite user, с той же почтой.</p>
      <button class="primary" type="submit">Добавить в список допуска</button>
    </form>` : '';

  $view.innerHTML = `<h1>Пользователи</h1>${p.data.map(userCard).join('')}${pendingHtml}`;

  $view.querySelectorAll('select[data-s]').forEach((sel) => sel.onchange = async () => {
    const user_id = sel.dataset.u, section_id = sel.dataset.s, level = sel.value;
    const r = level
      ? await sb.from('section_access').upsert({ user_id, section_id, level })
      : await sb.from('section_access').delete().match({ user_id, section_id });
    toast(r.error ? errText(r.error) : 'Сохранено');
  });
  $view.querySelectorAll('select[data-role]').forEach((sel) => sel.onchange = async () => {
    const r = await sb.from('profiles').update({ role: sel.value }).eq('id', sel.dataset.role);
    toast(r.error ? errText(r.error) : 'Роль изменена'); viewUsers();
  });
  $view.querySelectorAll('button[data-active]').forEach((b) => b.onclick = async () => {
    const r = await sb.from('profiles').update({ active: b.dataset.val === 'true' }).eq('id', b.dataset.active);
    toast(r.error ? errText(r.error) : (b.dataset.val === 'true' ? 'Доступ включён' : 'Доступ закрыт')); viewUsers();
  });
  $view.querySelectorAll('button[data-unpend]').forEach((b) => b.onclick = async () => {
    const r = await sb.from('default_access').delete().eq('email', b.dataset.unpend);
    toast(r.error ? errText(r.error) : 'Убран из списка'); viewUsers();
  });
  const add = document.getElementById('add');
  if (add) add.onsubmit = async (ev) => {
    ev.preventDefault();
    const r = await sb.from('default_access').insert({ email: add.ne.value.trim().toLowerCase(), full_name: add.nn.value.trim() || null });
    toast(r.error ? errText(r.error) : 'Добавлен. Теперь отправьте приглашение в Supabase.'); if (!r.error) viewUsers();
  };
}

// ---------- журнал ----------
async function viewLog() {
  if (!isAdmin()) { location.hash = '#/'; return; }
  $view.innerHTML = '<h1>Журнал</h1><p class="muted">Загрузка…</p>';
  const { data, error } = await sb.from('audit_log').select('*').order('id', { ascending: false }).limit(200);
  if (error) { $view.innerHTML = `<p class="err">${esc(errText(error))}</p>`; return; }
  const act = { INSERT: 'добавил', UPDATE: 'изменил', DELETE: 'удалил' };
  const diff = (o, n) => {
    if (!o || !n) return esc(JSON.stringify(n || o));
    return Object.keys(n).filter((k) => JSON.stringify(o[k]) !== JSON.stringify(n[k]) && !['updated_at', 'updated_by'].includes(k))
      .map((k) => `${esc(k)}: ${esc(JSON.stringify(o[k]))} → ${esc(JSON.stringify(n[k]))}`).join('<br>');
  };
  $view.innerHTML = `<h1>Журнал</h1><p class="muted">Последние 200 изменений. Записи журнала нельзя изменить или удалить.</p>
    <div class="card" style="overflow-x:auto"><table>
      <tr><th>Когда</th><th>Кто</th><th>Что</th><th>Было → стало</th></tr>
      ${data.map((r) => `<tr><td>${fmtTime(r.at)}</td><td>${esc(r.user_email || 'система')}</td>
        <td>${act[r.action] || esc(r.action)} · ${esc(r.table_name)}</td><td class="diff">${diff(r.old_data, r.new_data)}</td></tr>`).join('')}
    </table></div>`;
}

// ---------- роутер ----------
async function route() {
  if (state.needPassword) {
    const { data: { session } } = await sb.auth.getSession();
    if (session) return viewSetPassword();
  }
  try { await loadMe(); } catch (e) { toast(errText(e)); }
  if (!state.me) return viewLogin();
  if (!state.me.active) {
    await sb.auth.signOut();
    return toast('Ваш доступ к программе закрыт.');
  }
  $top.hidden = false;
  document.getElementById('who').textContent = state.me.full_name || state.me.email;
  const h = location.hash || '#/';
  if (h === '#/users') return viewUsers();
  if (h === '#/log') return viewLog();
  if (h === '#/disc') return viewDisc();
  if (h.startsWith('#/s/')) return viewSection(decodeURIComponent(h.slice(4)));
  viewHome();
}

document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) location.hash = go.dataset.go;
});
document.getElementById('btn-home').onclick = () => (location.hash = '#/');
document.getElementById('btn-logout').onclick = async () => { await sb.auth.signOut(); location.hash = '#/'; };
window.addEventListener('hashchange', () => { if (!/access_token|type=/.test(location.hash)) route(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
// Даём Supabase разобрать ссылку из письма, затем показываем экран.
setTimeout(route, 50);
