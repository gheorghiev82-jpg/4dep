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
  if (s.kind === 'checklist') return viewChecklist(s);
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

// ---------- чек-листы с баллами (сис админ, хоз отдел) ----------
// Описание задач — checklist_defs.def (как в старой таблице), отметки — checklist_marks.
// Месяц начинается с первого понедельника: дни до него относятся к прошлому месяцу.
// Подтверждает или отклоняет руководитель (администратор программы); баллы — только за подтверждённое.
const CL_MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const CL_WEEKS = ['Первая', 'Вторая', 'Третья', 'Четвертая', 'Пятая'];
const DAY = 86400000;
const CL_C = { rel: ['#fff4e5', '#f79009'], prep: ['#fef7c3', '#eaaa08'], done: ['#dcfae6', '#17b26a'], off: ['#f2f4f7', '#e4e7ec'], opt: ['#ffffff', '#d0d5dd'], rej: ['#fee4e2', '#f04438'] };
const VAL_ST = [['Состояние хорошее', '#dcfae6', '#17b26a'], ['Состояние изношено', '#fef7c3', '#eaaa08'], ['Требуется ремонт', '#fee4e2', '#f04438']];
const tzToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Chisinau' }).format(new Date());   // ГГГГ-ММ-ДД по Кишинёву
const uD = (y, m, d) => Date.UTC(y, m - 1, d);
const isoD = (t) => new Date(t).toISOString().slice(0, 10);
const tMs = (t) => Date.parse(t + 'T00:00:00Z');
const firstMon = (y, m) => 1 + ((8 - new Date(uD(y, m, 1)).getUTCDay()) % 7);
const ymOf = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const ymShift = (ym, k) => { let y = +ym.slice(0, 4), m = +ym.slice(5, 7) + k; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return ymOf(y, m); };
function clCurYm(t) { let y = +t.slice(0, 4), m = +t.slice(5, 7); if (+t.slice(8, 10) < firstMon(y, m)) { m--; if (!m) { m = 12; y--; } } return ymOf(y, m); }
function clStart(ym) { const y = +ym.slice(0, 4), m = +ym.slice(5, 7); return uD(y, m, firstMon(y, m)); }
function clWeeks(ym) {
  const start = clStart(ym), n = Math.round((clStart(ymShift(ym, 1)) - start) / DAY / 7);
  const f = (t) => { const s = isoD(t); return s.slice(8, 10) + '.' + s.slice(5, 7); };
  return Array.from({ length: n }, (_, w) => `${CL_WEEKS[w]} (${f(start + w * 7 * DAY)}–${f(start + (w * 7 + 6) * DAY)})`);
}
const clN = (x) => String(Math.round((+x || 0) * 100) / 100).replace('.', ',');
const clCol = (it, c) => (!it.rel ? CL_C.off : CL_C[c.st] || (it.opt ? CL_C.opt : CL_C.rel));
const clMark = (c) => ({ rej: ' ❌', done: ' ✅', prep: ' ⏳' }[c.st] || '');
const clWho = (c) => (c.at ? ' · ' + fmtTime(c.at) : '') + (c.by ? ' · ' + c.by : '');
const clTip = (c) => (c.st === 'rej' ? 'Отказано' + (c.note ? ': ' + c.note : '') : c.st === 'done' ? 'Подтверждено' + clWho(c) : c.st === 'prep' ? 'Ждёт подтверждения' + clWho(c) : '');
const sty = (k) => `background:${k[0]};border-color:${k[1]}`;
const clDate = (s) => { const m = String(s || '').match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/); if (!m) return null; let y = +m[3]; if (y < 100) y += 2000; return uD(y, +m[2], +m[1]); };
const clDays = (s, t) => { const d = clDate(s); return d == null ? null : Math.round((tMs(t) - d) / DAY); };
const dotDate = (t) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
const clClean = (v) => String(v || '').trim().replace(/\|/g, '/');
const decP = (v) => { const p = String(v || '').split(' | '); return p.length < 2 ? { dl: '', ch: String(v || ''), lk: '', wk: '' } : { dl: p[0] || '', ch: p[1] || '', lk: p[2] || '', wk: p[3] || '' }; };   // срок | выбор | коррекция руководителя | неделя
const decV = (o) => [o.dl || '', o.ch || '', o.lk || '', o.wk || ''].join(' | ');
function valParse(c) {                                      // валера: «дата химчистки | фактическая | состояние | замена рук | след. замена рук»
  const own = !!c.val, p = String(c.val || c.prev || '').split(' | ');
  const o = p.length === 4 ? { pd: p[0] || '', fd: p[2] || '', st: '', hz: '', hn: '' } : { pd: p[0] || '', fd: p[1] || '', st: p[2] || '', hz: p[3] || '', hn: p[4] || '' };
  if (!own && o.fd) { o.pd = o.fd; o.fd = ''; }             // с прошлой чистки: её фактическая дата становится предыдущей
  return o;
}

// Расчёт месяца: какие задачи нужны, ячейки (недели, выезды), баллы.
function clModel(defs, marks, ym, t, mixed) {
  const st = {}, pv = {}, pvm = {}, subs = {};
  marks.forEach((r) => {
    if (r.period === ym || r.period === 'cyc') { st[r.key] = r; if (r.key.includes('~')) subs[r.key] = r; }
    else if (r.value && r.period < ym && (!pvm[r.key] || r.period >= pvm[r.key])) { pv[r.key] = r.value; pvm[r.key] = r.period; }
  });
  const m = +ym.slice(5, 7), weeks = clWeeks(ym), td = tMs(t);
  let total = 0, earned = 0, left = 0, nTotal = 0, nDone = 0;
  const cellOf = (key, label) => { const s = st[key] || {}; return { key, label, st: s.status || '', val: s.value || '', note: s.note || '', by: s.by_email || '', at: s.marked_at || '', prev: pv[key] || '' }; };
  const items = defs.map((it) => {
    if (it.sec) return { sec: it.sec, note: it.note || '' };
    if (it.cyc || it.cycYm) {                               // по датам: последний срок, окно которого (за 30 дней) уже началось
      const ty = +t.slice(0, 4), cand = [];
      if (it.cycYm) it.cycYm.forEach((s) => cand.push(uD(+s.slice(0, 4), +s.slice(5, 7), 1)));
      else [ty + 1, ty, ty - 1].forEach((Y) => [].concat(it.cyc).forEach((mm) => cand.push(uD(Y, mm, 1))));
      cand.sort((x, z) => z - x);
      let S = cand.find((s0) => s0 - 30 * DAY <= td), off = false;
      if (S == null) { S = cand[cand.length - 1]; off = true; }
      const cy = isoD(S).slice(0, 7), c = cellOf(`${it.id}@${cy}`, '');
      c.phase = c.st === 'done' ? 'done' : off ? 'off' : td < S ? 'soon' : td < S + 30 * DAY ? 'now' : 'late';
      if (c.phase !== 'done' && c.phase !== 'off') { nTotal++; left++; }
      return { ...it, p: 0, t: it.t + (it.cyc && !it.floors ? ' ' + cy.slice(0, 4) : ' — срок: ' + CL_MONTHS[+cy.slice(5, 7) - 1].toLowerCase() + ' ' + cy.slice(0, 4)),
        rel: true, cyc: true, week: false, period: 'cyc', cells: [c] };
    }
    const rel = it.ym ? it.ym.includes(ym) : it.m == null ? true : [].concat(it.m).includes(m);
    const keys = it.n ? Array.from({ length: it.n }, (_, i) => [`${it.id}#${i + 1}`, it.nlab ? it.nlab[i] : `${it.nl || ''} ${i + 1}`])
      : (!it.wd && !it.wk) ? [[it.id, '']] : weeks.map((lb, w) => [`${it.id}#${w + 1}`, lb]);
    const cells = keys.map(([k, lb]) => {
      const c = cellOf(k, lb);
      if (rel && !it.opt) {
        nTotal++; if (c.st === 'done') nDone++; else left++;
        const pp = it.pPer != null ? (it.p || 0) * (parseInt(String(c.val).split(' | ')[it.pPer], 10) || 0) : (it.p || 0);   // баллы × количество
        total += it.pPer != null && !pp ? (it.p || 0) : pp; if (c.st === 'done') earned += pp;
      }
      return c;
    });
    return { ...it, p: it.p || 0, rel, period: ym, week: !!(it.wd || it.wk || it.n), cells };
  });
  const r2 = (x) => Math.round(x * 100) / 100;
  return { items, subs, total: r2(total), earned: r2(earned), left, nTotal, nDone, ym, mixed };
}

// ---- куски экрана ----
function clBB(a, it, c, has, nar) {                         // руководитель: «Подтвердить» / «Отказано» с причиной; остальным — статус
  const done = c.st === 'done', rej = c.st === 'rej', k = esc(c.key), n = nar ? ' nar' : '';
  if (!(a.boss && it.rel)) {
    const bx = done ? ['#17b26a', '#dcfae6', '✅ Подтверждено'] : rej ? ['#f04438', '#fee4e2', '❌ Отказано' + (c.note ? `<br><small>${esc(c.note)}</small>` : '')]
      : has ? ['#d0d5dd', '#fff', '⏳ Ждёт подтверждения'] : ['#d0d5dd', '#fff', '—'];
    return `<div class="cl-st${n}${rej ? ' r' : ''}" style="border-color:${bx[0]};background:${bx[1]}">${bx[2]}</div>`;
  }
  if (done) return `<button type="button" class="cl-st${n}" data-a="boss" data-k="${k}" data-s="prep" title="Снять подтверждение">↺ Вернуть</button>`;
  if (a.ui.rej === c.key) return `<span class="cl-rej${n}"><input id="clrejt" class="cl-in bad0" placeholder="Причина отказа" value="${esc(c.note)}">
    <span class="cl-inl"><button type="button" class="cl-red" data-a="rejsend">Отказать</button><button type="button" data-a="rejcancel" title="Отмена">✕</button></span></span>`;
  const can = has || rej;
  return `<span class="cl-bb${n}"><button type="button" class="cl-ok" data-a="boss" data-k="${k}" data-s="done" title="Подтвердить"${has ? '' : ' disabled'}>${nar ? '✓' : '✓ Подтвердить'}</button>` +
    `<button type="button" class="cl-no${rej ? ' on' : ''}" data-a="rejopen" data-k="${k}" title="${esc(rej ? 'Отказано: ' + c.note + ' — нажмите, чтобы изменить причину' : 'Отказать (с причиной)')}"${can ? '' : ' disabled'}>${nar ? '✕' : '✕ Отказано'}</button></span>`;
}
const clOff = (a, it, c) => a.ro || !it.rel || (!a.boss && c.st === 'done');
function clPair(a, it, c) {                                 // строка без недель: слева — исполнитель, справа — руководитель
  const done = c.st === 'done', has = c.st === 'prep' || (c.st !== 'rej' && !!String(c.val).trim()), off = clOff(a, it, c), k = esc(c.key);
  const flds = it.ins || (it.inp2 ? [it.inp, it.inp2] : null);
  let tech;
  if (flds) {
    const pv = String(c.val).split(' | ');
    if (!c.val && c.prev && it.carry) pv[it.carry[1]] = String(c.prev).split(' | ')[it.carry[0]] || '';   // «было» = «в этом месяце» прошлого месяца
    const mm = it.match && pv[it.match[0]] && pv[it.match[1]] && String(pv[it.match[0]]).trim() !== String(pv[it.match[1]]).trim();
    tech = flds.map((lb, q) => {
      const bad = mm && q === it.match[1];
      return `<input class="cl-in${q > 0 ? ' num' : ''}${bad ? ' bad' : ''}" data-c="multi" data-k="${k}" value="${esc(pv[q] || '')}" placeholder="${esc(lb)}"
        title="${esc(bad ? 'Количество фото не совпадает с количеством магазинов' : q === 1 && it.sub ? it.sub : lb)}"${q > 0 ? ' inputmode="numeric"' : ''}${off ? ' disabled' : ''}>`;
    }).join('');
  } else if (it.inp) tech = `<input class="cl-in" data-c="val" data-k="${k}" value="${esc(c.val)}" placeholder="${esc(it.inp)}" title="${esc(it.inp)}"${off ? ' disabled' : ''}>`;
  else tech = `<button type="button" class="cl-do${has || done ? ' on' : ''}" data-a="tap" data-k="${k}"${off ? ' disabled' : ''}>${has || done ? '✓ Выполнено' : 'Выполнено?'}</button>`;
  return `<span class="cl-pair">${tech}${clBB(a, it, c, has, false)}</span>`;
}
function clFund(a, it, c) {                                 // сумма фонда; меньше нормы — красным и № РЗП (5 цифр)
  const p = String(c.val).split(' | '), sum = p[0] || '', rzp = p[1] || '', off = clOff(a, it, c), k = esc(c.key);
  const n = parseFloat(sum.replace(',', '.').replace(/[^\d.]/g, '')), low = sum !== '' && !isNaN(n) && n < it.low, okR = /^\d{5}$/.test(rzp);
  let h = `<input class="cl-in${low ? ' bad' : ''}" data-c="fund" data-f="s" data-k="${k}" value="${esc(sum)}" placeholder="Сумма" inputmode="decimal"${off ? ' disabled' : ''}>`;
  if (low) h += `<div class="cl-warn">Меньше ${it.low} — отклонение! Укажите № РЗП</div>
    <input class="cl-in ${okR ? 'good' : 'bad'}" data-c="fund" data-f="r" data-k="${k}" value="${esc(rzp)}" placeholder="№ РЗП (5 цифр)" maxlength="5" inputmode="numeric"${off ? ' disabled' : ''}>`;
  return h;
}
function clReqList(a, it, c, off) {                         // заявки недели: мастер просит отменить (с причиной), руководитель решает
  const k = esc(c.key), lines = String(c.val).split('\n').map((l) => l.trim()).filter(Boolean);
  const ta = (rows) => `<textarea class="cl-ta" rows="${rows}" data-c="val" data-k="${k}" placeholder="${esc(it.inp)}"${off ? ' disabled' : ''}>${esc(c.val)}</textarea>`;
  if (!lines.some((l) => /^\d+/.test(l))) return ta(3);
  if (a.ui.edit[c.key]) return ta(Math.min(14, lines.length + 1)) + `<button type="button" class="cl-sm" data-a="editlist" data-k="${k}" data-v="0">✓ Готово</button>`;
  let h = '<div class="cl-reqs">';
  lines.forEach((l) => {
    const m = l.match(/^(\d+)/), sk = m ? `${c.key}~${m[1]}` : '', s = (m && a.subs[sk]) || {}, st = s.status || '', ek = esc(sk);
    let ctl = '', info = '';
    if (m && it.rel && !a.ro) {
      const ed = a.ui.reqEd;
      if (ed && ed.k === sk) {
        const lbl = ed.st === 'prep' ? 'Отправить' : ed.st === 'done' ? 'Подтвердить отмену' : 'Оставить заявку';
        ctl = `<span class="cl-inl"><input id="clreqcm" class="cl-in" style="width:190px" placeholder="${ed.st === 'prep' ? 'Причина отмены' : ed.st === 'done' ? 'Комментарий (необязательно)' : 'Комментарий'}">
          <button type="button" class="${ed.st === 'done' ? 'cl-okf' : 'cl-red'}" data-a="reqsend">${lbl}</button><button type="button" data-a="reqcancel" title="Отмена">✕</button></span>`;
      } else if (a.boss) {
        if (st === 'done' || st === 'rej') ctl = `<button type="button" data-a="req" data-k="${ek}" data-s="" title="Снять решение">↺</button>`;
        else {
          const dis = st === 'prep' ? '' : ' disabled title="Мастер ещё не просил отменить"';
          ctl = `<button type="button" class="cl-okf" data-a="reqopen" data-k="${ek}" data-s="done"${dis}>✓ Подтвердить отмену</button> <button type="button" class="cl-no" data-a="reqopen" data-k="${ek}" data-s="rej"${dis}>✕ Оставить заявку</button>`;
        }
      } else if (c.st !== 'done') {
        if (st === 'prep') ctl = `<button type="button" data-a="req" data-k="${ek}" data-s="">↺ Не отменять</button>`;
        else if (st !== 'done') ctl = `<button type="button" class="cl-no" data-a="reqopen" data-k="${ek}" data-s="prep">✕ Отменить</button>`;
      }
    }
    if (m) {
      const mc = s.value ? ' · причина: ' + esc(s.value) : '', bc = s.note ? ' · руководитель: ' + esc(s.note) : '';
      info = st === 'prep' ? `<br><small class="w">⏳ мастер просит отменить${mc}</small>` : st === 'done' ? `<br><small class="g">🚫 отмена подтверждена${mc}${bc}</small>`
        : st === 'rej' ? `<br><small class="r">❌ заявка оставлена${mc}${bc}</small>` : '';
    }
    h += `<div class="cl-req ${st}"><span class="t"><span${st === 'done' ? ' class="strike"' : ''}>${esc(l)}</span>${info}</span><span>${ctl}</span></div>`;
  });
  h += '</div>';
  if (!off) h += `<button type="button" class="cl-sm" data-a="editlist" data-k="${k}" data-v="1">✏️ Изменить список</button>`;
  return h;
}
function clRatChip(a, x) {                                  // травля грызунов внутри недели заявок
  const c = x.cells[0], p = decP(c.val), dd = clDate(p.dl), nd = dd == null ? null : Math.round((dd - tMs(a.t)) / DAY);
  const k = c.st === 'rej' ? CL_C.rej : clCol(x, c);
  const cnt = c.st === 'done' || nd == null ? '' : nd < 0 ? ' · просрочено на ' + (-nd) + ' дн.' : nd === 0 ? ' · сегодня последний день' : ' · осталось ' + nd + ' дн.';
  return `<span class="cl-chip${nd != null && nd <= 0 && c.st !== 'done' ? ' r' : ''}" style="${sty(k)}" title="Действия — в строке «Травля грызунов» ниже">🐀 Травля грызунов до ${esc(p.dl.slice(0, 5))}${p.ch ? ' · ' + esc(p.ch) : ''}${cnt}${clMark(c)}</span>`;
}
function clDec(a, it, pb) {                                 // травля по факту: «Запустить?» со сроком до 15 дней; «Не требуется» / «Требуется» / подтверждение
  const dc = it.cells[0], dp = decP(dc.val), dl = dp.dl, launched = !!dl, ch = dp.ch, k = esc(dc.key);
  const canE = !a.ro && it.rel && dc.st !== 'done' && (a.boss || dp.lk !== '1');
  const kk = dc.st === 'rej' ? CL_C.rej : !launched ? CL_C.opt : clCol(it, dc);
  let stt = !launched ? 'Не запущено' + (dp.lk === '1' && !a.boss ? ' · изменить может только руководитель' : '')
    : dc.st === 'done' ? '✅ Подтверждено' + (ch ? `: <b>${esc(ch)}</b>` : '') : dc.st === 'rej' && dc.note ? `<b class="r">❌ Отказано: ${esc(dc.note)}</b>`
    : dc.st === 'rej' ? '<b class="r">❗ Руководитель: требуется — травлю нужно провести</b>' : ch ? `⏳ Мастер: <b>${esc(ch)}</b> — ждёт подтверждения` : '⏳ Запущено — травля до срока';
  if (launched && dp.lk === '1') stt += ' <small>· срок задан руководителем</small>';
  if (launched && dp.wk) stt += ` <small>· входит в «Заявки в работе», ${esc(dp.wk)}-я неделя</small>`;
  let left;
  if (a.ui.decEd === dc.key) {
    const t0 = tMs(a.t), cur = clDate(dl);
    left = `<span class="cl-inl"><small>до</small><input type="date" id="cldecdl" class="cl-in" style="width:150px" min="${a.t}" max="${isoD(t0 + 15 * DAY)}" value="${cur != null ? isoD(cur) : isoD(t0 + 15 * DAY)}">
      <button type="button" class="cl-yel" data-a="declaunch" data-k="${k}">Запустить</button><button type="button" data-a="deccancel" title="Отмена">✕</button></span>`;
  } else if (!launched) left = `<button type="button" class="cl-yel" data-a="decedit" data-k="${k}"${canE ? '' : ' disabled'}>Запустить?</button>`;
  else {
    const dd = clDate(dl), nd = dd == null ? null : Math.round((dd - tMs(a.t)) / DAY);
    left = `<span class="cl-inl"><button type="button" class="cl-yel soft" data-a="decedit" data-k="${k}" title="${canE ? 'Изменить срок' : 'Срок задан руководителем'}"${canE ? '' : ' disabled'}>⏱ до ${esc(dl.slice(0, 5))}${canE ? ' ✎' : ''}</button>` +
      (dc.st === 'done' ? '' : `<span class="cl-cnt ${nd != null && nd <= 0 ? 'r' : nd != null && nd <= 3 ? 'w' : ''}">${nd == null ? '—' : nd < 0 ? 'просрочено на ' + (-nd) + ' дн.' : nd === 0 ? 'сегодня последний день' : 'осталось ' + nd + ' дн.'}</span>`) + '</span>';
  }
  let act = '';
  if (launched) {
    const canT = canE && !a.boss, nOn = ch === 'Не требуется' && dc.st !== 'done';
    act = `<button type="button" class="${nOn ? 'cl-yel soft' : ''}" data-a="decch" data-k="${k}" data-v="${nOn ? '' : 'Не требуется'}"${canT ? '' : ' disabled'}>Не требуется</button>`;
    const reqOn = !a.ro && it.rel && a.boss && dc.st === 'prep' && ch === 'Не требуется';
    act += ` <button type="button" class="cl-no" data-a="decreq" data-k="${k}"${reqOn ? '' : ' disabled'}>Требуется</button>`;
    if (it.rel && a.boss) act += (dc.st === 'rej' && ch === 'Требуется' && !dc.note) ? ` <button type="button" data-a="boss" data-k="${k}" data-s="prep">↺ Вернуть</button>` : ' ' + clBB(a, it, dc, dc.st === 'prep', false);
  }
  return `<div class="cl-row" style="${sty(kk)}">${pb}${left}<span class="t">${esc(it.t)}<br><small>${stt}</small></span><span class="cl-inl">${act}</span></div>`;
}
function clCyc(a, it, pb) {                                 // по датам (фасад, фильтры): серым — ещё не время, жёлтым — в месяце, красным — просрочено
  const yc = it.cells[0], ph = yc.phase, ydone = yc.st === 'done', fls = it.floors, fvv = String(yc.val).split(' | '), k = esc(yc.key);
  const hasD = fls ? fls.every((x, q) => String(fvv[q] || '').trim()) : !!String(yc.val).trim(), anyD = fls ? fls.some((x, q) => String(fvv[q] || '').trim()) : hasD;
  const cl = yc.st === 'rej' ? ['#fee4e2', '#f04438', '#b42318'] : (ydone || ph === 'off') ? ['#f2f4f7', '#e4e7ec', '#667085'] : hasD ? ['#fef7c3', '#eaaa08', '#101828']
    : ph === 'late' ? ['#fee4e2', '#f04438', '#b42318'] : ph === 'now' ? ['#fef7c3', '#eaaa08', '#101828'] : ['#ffffff', '#d0d5dd', '#101828'];
  const wd = fls ? 'даты замены' : 'дату мойки';
  const nt = yc.st === 'rej' ? `<b>❌ Отказано руководителем${yc.note ? ': ' + esc(yc.note) : ''}</b> — исправьте и внесите заново`
    : ydone ? '✅ Подтверждено руководителем' + (hasD && !fls ? ': ' + esc(yc.val) : '') : ph === 'off' ? 'Ещё не время'
    : hasD ? '⏳ ' + (fls ? 'Даты замены внесены' : 'Дата мойки внесена: ' + esc(yc.val)) + ' — ждёт подтверждения'
    : ph === 'late' ? `<b>❗ Просрочено — внесите ${wd}${fls && anyD ? ' по всем этажам' : ''}</b>` : ph === 'now' ? (fls ? 'Замена в этом месяце' : 'Мойка в этом месяце') : 'Меньше 30 дней до начала месяца';
  const off = a.ro || (ydone && !a.boss);
  const inputs = fls ? fls.map((lb, q) => `<label class="cl-lb">${esc(lb)}<input class="cl-in" style="width:110px" data-c="multi" data-k="${k}" value="${esc(fvv[q] || '')}" placeholder="дата замены"${off ? ' disabled' : ''}></label>`).join('')
    : `<input class="cl-in" style="width:130px" data-c="val" data-k="${k}" value="${esc(yc.val)}" placeholder="${esc(it.inp || 'Дата')}"${off ? ' disabled' : ''}>`;
  return `<div class="cl-row" style="background:${cl[0]};border-color:${cl[1]};color:${cl[2]}">${pb}<span class="t">${esc(it.t)}<br><small>${nt}</small></span>
    <span class="cl-inl">${inputs}${a.boss ? clBB(a, it, yc, hasD, false) : ''}</span></div>`;
}
function clValera(a, it, pb) {                              // валеры: дата химчистки → дней без чистки, замена рук, состояние
  const vc = it.cells[0], vp = valParse(vc), off = clOff(a, it, vc), dd = clDays(vp.pd, a.t), k = esc(vc.key);
  const sc = VAL_ST.find((x) => x[0] === vp.st), dn0 = clDays(vp.hn, a.t), dn = dn0 == null ? null : -dn0;
  const lb = (t, inner) => `<label class="cl-lb">${t}${inner}</label>`;
  const inp = (f, v) => `<input class="cl-in" data-c="vsave" data-f="${f}" data-k="${k}" value="${esc(v)}" placeholder="дд.мм.гггг"${off ? ' disabled' : ''}>`;
  const stSel = a.ui.own[vc.key]
    ? `<input class="cl-in" data-c="vsave" data-f="st" data-k="${k}" value="${sc ? '' : esc(vp.st)}" placeholder="Свой вариант — впишите"${off ? ' disabled' : ''}>`
    : `<select class="cl-in" data-c="vsave" data-f="st" data-k="${k}"${off ? ' disabled' : ''} style="${sc ? `background:${sc[1]};border-color:${sc[2]};font-weight:600` : vp.st ? 'background:#eff8ff;border-color:#53b1fd;font-weight:600' : ''}">
        <option value="">— выберите —</option>${VAL_ST.map((x) => `<option${x[0] === vp.st ? ' selected' : ''}>${x[0]}</option>`).join('')}
        ${vp.st && !sc ? `<option selected value="${esc(vp.st)}">${esc(vp.st)}</option>` : ''}<option value="__own">✏️ Свой вариант…</option></select>`;
  return `<div class="cl-row col" style="${sty(CL_C.opt)}${it.rel ? '' : ';color:#98a2b3'}" title="${esc(clTip(vc))}">
    <div class="cl-line">${pb}<span class="t">${esc(it.t)}${vc.st === 'rej' && vc.note ? `<br><small class="r">❌ Отказано: ${esc(vc.note)}</small>` : ''}</span>${clMark(vc)}</div>
    <div class="cl-vgrid">${lb('Дата химчистки', inp('pd', vp.pd))}${lb('Дней без чистки', `<div class="cl-box${dd != null && dd > 60 ? ' bad' : ''}">${dd == null ? '—' : dd}</div>`)}
      ${lb('Дата замены рук', inp('hz', vp.hz))}${lb('След. замена рук', inp('hn', vp.hn))}
      ${lb('Дней до замены', `<div class="cl-box${dn != null && dn <= 0 ? ' bad' : ''}" title="Красным — наступил день замены рук">${dn == null ? '—' : dn}</div>`)}${lb('Состояние', stSel)}</div></div>`;
}
function clFl(a, it, pb) {                                  // несколько полей в одной строке (РЗП на химчистку)
  const fc = it.cells[0], fk = clCol(it, fc), fv = String(fc.val || fc.prev || '').split(' | '), off = clOff(a, it, fc), k = esc(fc.key);
  const conf = it.fconf ? `<div class="cl-lb">Подтверждение руководителя${a.items.some((x) => x.grp === it.id) ? ' (вместе со всеми валерами выше)' : ''}<div>${clBB(a, it, fc, !!String(fv[it.fl.length - 1] || '').trim(), true)}</div></div>` : '';
  return `<div class="cl-row col" style="${sty(fk)}${it.rel ? '' : ';color:#98a2b3'}" title="${esc(clTip(fc))}">
    <div class="cl-line">${pb}<span class="t">${esc(it.t)}${fc.st === 'rej' && fc.note ? `<br><small class="r">❌ Отказано: ${esc(fc.note)}</small>` : ''}</span>${clMark(fc)}${a.boss && it.rel && !it.fconf ? clBB(a, it, fc, fc.st === 'prep' || (fc.st !== 'rej' && !!fc.val), false) : ''}</div>
    <div class="cl-fgrid" style="grid-template-columns:repeat(${it.fl.length + (it.fconf ? 1 : 0)},minmax(0,1fr))">${it.fl.map((lb, q) => `<label class="cl-lb">${esc(lb)}<input class="cl-in" data-c="multi" data-k="${k}" value="${esc(fv[q] || '')}"${off ? ' disabled' : ''}></label>`).join('')}${conf}</div></div>`;
}
function clArea(a, it) {                                    // заявки по неделям + вложенные задачи недели (травля, фонд) — баллы за неделю общие
  let h = `<div class="cl-area"><b>${esc(it.t)}</b><div class="cl-note">Заявки — по одной в строке, начиная с номера. Мастер может попросить отменить заявку — руководитель подтверждает или отказывает.</div>`;
  const subs = a.items.filter((x) => x.in === it.id);
  it.cells.forEach((c, ci) => {
    const k = clCol(it, c), off = clOff(a, it, c), wk = ci + 1;
    const rat = a.items.find((x) => x.dec && x.cells && +decP(x.cells[0].val).wk === wk && decP(x.cells[0].val).dl);
    const subP = subs.some((x) => x.cells[ci] && x.cells[ci].st === 'prep') || !!(rat && rat.cells[0].st === 'prep');
    const chips = subs.map((x) => {
      const q = x.cells[ci]; if (!q) return '';
      const qk = clCol(x, q), qo = clOff(a, x, q);
      if (x.low) return `<span class="cl-chip fund" style="${sty(qk)}"><span>💰 ${esc(x.t)}${clMark(q)}:</span>${clFund(a, x, q)}</span>`;
      return `<button type="button" class="cl-chip" style="${sty(qk)}" data-a="tap" data-k="${esc(q.key)}" title="${esc(clTip(q) || 'Нажмите, когда сделано')}"${qo ? ' disabled' : ''}>${q.st === 'prep' || q.st === 'done' ? '☑ ' : '☐ '}${esc(x.t)}${clMark(q)}</button>`;
    }).join('');
    h += `<div class="cl-wkrow"><div class="cl-wkcol"><button type="button" class="cl-wk" style="${sty(k)}" data-a="tap" data-k="${esc(c.key)}" title="${esc(clTip(c))}"${off ? ' disabled' : ''}>${esc(c.label)}${clMark(c)}<br><small>баллы: </small><b>${it.p ? clN(it.p) : '—'}</b></button>` +
      (it.rel && (a.boss || c.st === 'rej') ? clBB(a, it, c, c.st === 'prep' || subP || (c.st !== 'rej' && !!c.val), true) : '') + '</div>' +
      `<div class="cl-wkbody">${clReqList(a, it, c, off)}${chips || rat ? `<div class="cl-chips">${chips}${rat ? clRatChip(a, rat) : ''}</div>` : ''}</div></div>`;
  });
  return h + '</div>';
}
function clGrid(a, it, pb) {                                // недели / выезды — ровной сеткой
  let h = `<div class="cl-grid" style="grid-template-columns:44px minmax(150px,220px) repeat(${it.cells.length},minmax(0,1fr))">${pb}<span class="t${it.inp || it.low || it.trip ? ' top' : ''}${it.rel ? '' : ' dim'}">${esc(it.t)}</span>`;
  it.cells.forEach((c, ci) => {
    const k = clCol(it, c), kk = esc(c.key);
    if (it.trip) {                                          // выезд: нажатие ставит сегодняшнюю дату, ниже — магазин
      const p = String(c.val).split(' | '), dt = p[0] || '', shp = p[1] || '', off = a.ro || !it.rel || c.st === 'done';
      h += `<div class="cl-cell"><button type="button" class="cl-wk" style="${sty(k)}" data-a="trip" data-k="${kk}" title="${esc(clTip(c))}"${off ? ' disabled' : ''}><b>${esc(c.label)}</b><br><small>${dt ? esc(dt) : 'нажмите — дата'}</small>${clMark(c)}</button>
        <input class="cl-in" data-c="trip" data-k="${kk}" value="${esc(shp)}" placeholder="Магазин / город"${off ? ' disabled' : ''}>${clBB(a, it, c, !!dt, true)}</div>`;
      return;
    }
    const off = clOff(a, it, c), lm = String(c.label).match(/^(\S+) \((.+)\)$/);
    const lab = lm ? `<b>${ci + 1} неделя</b><br><small>${esc(lm[2])}</small>` : `<b>${esc(c.label)}</b>`;
    h += `<div class="cl-cell"><button type="button" class="cl-wk" style="${sty(k)}" data-a="tap" data-k="${kk}" title="${esc(clTip(c))}"${off ? ' disabled' : ''}>${lab}${clMark(c)}</button>` +
      (it.low ? clFund(a, it, c) : it.inp ? `<input class="cl-in" data-c="val" data-k="${kk}" value="${esc(c.val)}" placeholder="${esc(it.inp)}"${off ? ' disabled' : ''}>` : '') +
      (it.rel && (a.boss || c.st === 'rej') ? clBB(a, it, c, c.st === 'prep' || (c.st !== 'rej' && !!c.val), true) : '') + '</div>';
  });
  return h + '</div>';
}
function clHelp(a) {                                        // «Как начисляются баллы» — строится из самого чек-листа
  let sec = '', out = '', list = '';
  const flush = () => { if (list) out += `<div class="cl-sec">${esc(sec)}</div><ul>${list}</ul>`; list = ''; };
  a.items.forEach((it) => {
    if (it.sec) { flush(); sec = it.sec; return; }
    if (!it.p || it.in || it.opt || it.info) return;
    const p = clN(it.p), t = esc(String(it.t).replace(/\s*\([^)]*балл[^)]*\)\s*$/i, '').replace(/\s*\(\d+([.,]\d+)?\s*(за|\+)[^)]*\)\s*$/i, ''));
    let rule;
    if (it.area) rule = p + ' за каждую неделю — одной суммой за всё: заявки, травлю и фонд этой недели';
    else if (it.trip) rule = p + ' за каждый выезд (до ' + it.cells.length + ' в месяц)';
    else if (it.pPer != null) { const fl = it.ins || [it.inp, it.inp2]; rule = p + ' × «' + esc(String(fl[it.pPer] || 'количество').toLowerCase()) + '»'; }
    else if (it.week) rule = p + ' за каждую неделю';
    else rule = p + ' за выполнение в месяце';
    list += `<li>${t} — <b>${rule}</b></li>`;
  });
  flush();
  return `<h2 style="margin-top:0">Как начисляются баллы</h2><ul>
    <li>Баллы начисляются <b>только после подтверждения руководителя</b> (✓). Пока задача жёлтая — она ждёт проверки, баллов ещё нет.</li>
    <li><b class="r">✕ Отказано</b> — баллы не начисляются; причина в комментарии. Исправьте и отметьте снова — руководитель проверит ещё раз.</li>
    <li>Где баллы зависят от количества (фото, магазины) — считается число, которое вписано и подтверждено. Количество фото должно совпадать с количеством точек / магазинов.</li>
    ${a.mixed ? `<li><b>Заявки недели:</b> баллы даются за неделю целиком — все заявки выполнены (или их отмена подтверждена руководителем), травля отмечена, сумма фонда вписана. Не можете выполнить заявку — «✕ Отменить» с причиной.</li>
    <li><b>Травля грызунов</b> (по факту наличия): после «Запустить?» она привязывается к текущей неделе заявок и входит в её баллы.</li>` : ''}
    <li>Строки «для информации» баллов не дают.</li></ul>
    <h3>Все задачи с баллами</h3>${out}
    <p style="font-size:17px">Максимум за месяц: <b>${clN(a.total)}</b> · Подтверждено сейчас: <b>${clN(a.earned)}</b>.</p>
    <button type="button" class="primary" data-a="helpclose">Закрыть</button>`;
}

async function viewChecklist(s) {
  $view.innerHTML = `<h1>${esc(s.title)}</h1><p class="muted">Загрузка…</p>`;
  const [d, canEdit] = await Promise.all([
    sb.from('checklist_defs').select('def').eq('section_id', s.id).eq('active', true).order('sort'),
    canEditSection(s),
  ]);
  if (d.error) { $view.innerHTML = `<h1>${esc(s.title)}</h1><p class="err">${esc(errText(d.error))}</p>`; return; }
  const defs = (d.data || []).map((r) => r.def);
  if (!defs.length) return viewTasks(s);                     // без месячных задач — список задач (открытие магазинов, хоз план)
  const boss = isAdmin(), t = tzToday(), curYm = clCurYm(t), mixed = s.id === 'daily_hoz1';
  const ui = { ym: curYm, busy: false, rej: null, reqEd: null, edit: {}, decEd: null, own: {}, marks: [], A: null };
  $view.innerHTML = `<h1>${esc(s.title)}</h1><div id="cl" class="card"><p class="muted">Загрузка…</p></div><dialog id="clhelp" class="card" style="max-width:760px;width:94vw"></dialog>`;
  const root = document.getElementById('cl');

  const load = async () => {
    const [a1, a2] = await Promise.all([
      sb.from('checklist_marks').select('period,key,status,value,note,by_email,marked_at').eq('section_id', s.id).in('period', [ui.ym, 'cyc']),
      sb.from('checklist_marks').select('period,key,value').eq('section_id', s.id).lt('period', ui.ym).gte('period', ymShift(ui.ym, -12))
        .not('value', 'is', null).order('period', { ascending: false }).limit(1000),
    ]);
    if (a1.error || a2.error) { toast(errText(a1.error || a2.error)); return false; }
    ui.marks = [...a1.data, ...a2.data];
    return true;
  };
  const draw = () => {
    const A = ui.A = clModel(defs, ui.marks, ui.ym, t, mixed);
    const ro = !canEdit || (!boss && ui.ym < ymShift(curYm, -1));   // сотрудник правит текущий и прошлый месяц
    const a = { ...A, boss: boss && !ro, ro, ui, t };
    const sum = mixed ? `Выполнено: ${A.nDone} из ${A.nTotal} · Баллы: ${clN(A.earned)} из ${clN(A.total)}` : `Баллы: ${clN(A.earned)} из ${clN(A.total)}`;
    let h = `<div class="cl-head"><div class="cl-nav"><button type="button" data-a="prev" title="Прошлый месяц">◀</button>
        <b>${CL_MONTHS[+ui.ym.slice(5, 7) - 1]} ${ui.ym.slice(0, 4)}</b><button type="button" data-a="next" title="Следующий месяц"${ui.ym >= curYm ? ' disabled' : ''}>▶</button>
        ${ui.ym !== curYm ? '<button type="button" data-a="cur">текущий месяц</button>' : ''}</div>
      <div class="cl-sum"><b>${sum}</b><button type="button" class="cl-help" data-a="help">ℹ️ Как начисляются баллы</button></div></div>
      <div class="cl-legend"><span style="${sty(CL_C.rel)}">нужно в этом месяце</span><span style="${sty(CL_C.prep)}">ждёт подтверждения</span><span style="${sty(CL_C.done)}">подтверждено</span><span style="${sty(CL_C.rej)}">отказано</span></div>
      <p class="cl-hint">${ro ? (canEdit ? 'Этот месяц уже закрыт — только просмотр.' : 'Только просмотр.')
        : a.boss ? 'Вы руководитель: нажатие на задачу отмечает её подтверждённой, повторное — снимает. «✕ Отказано» — с причиной.'
        : 'Нажмите на задачу или впишите данные, когда она сделана, — она станет жёлтой. Зелёной её отмечает руководитель.'}</p>`;
    if (!A.left && A.total) h += '<div class="cl-alldone">✅ Все задачи месяца выполнены.</div>';
    A.items.forEach((it) => {
      if (it.in) return;                                    // рисуется внутри своей недели
      if (it.sec) { h += `<div class="cl-sec">${esc(it.sec)}</div>${it.note ? `<div class="cl-note">${esc(it.note)}</div>` : ''}`; return; }
      const pb = it.p ? `<span class="cl-pts" title="баллы">${clN(it.p)}</span>` : '<span class="cl-pts empty"></span>';
      if (it.dec) { h += clDec(a, it, pb); return; }
      if (it.cyc) { h += clCyc(a, it, pb); return; }
      if (it.info) { h += `<div class="cl-row" style="${sty(CL_C.opt)};color:#475467">${pb}<span class="t">ℹ️ ${esc(it.t)} <small>(для информации)</small></span></div>`; return; }
      if (it.valera) { h += clValera(a, it, pb); return; }
      if (it.fl) { h += clFl(a, it, pb); return; }
      if (!it.week) {
        const c = it.cells[0];
        h += `<div class="cl-row" style="${sty(clCol(it, c))}${it.rel ? '' : ';color:#98a2b3'}" title="${esc(clTip(c))}">${pb}<span class="t">${esc(it.t)}${it.sub ? `<br><small class="muted">${esc(it.sub)}</small>` : ''}${c.st === 'rej' && c.note ? `<br><small class="r">❌ Отказано: ${esc(c.note)}</small>` : ''}</span>${clPair(a, it, c)}</div>`;
        return;
      }
      h += it.area ? clArea(a, it) : clGrid(a, it, pb);
    });
    h += `<div class="cl-total"><b>Итого подтверждено руководителем</b><b>${clN(A.earned)} из ${clN(A.total)} баллов${mixed ? ` · задач ${A.nDone} из ${A.nTotal}` : ''}</b></div>`;
    root.innerHTML = h;
  };
  const reload = async () => { await load(); draw(); };

  // ---- запись ----
  const find = (key) => { let r = null; ui.A.items.forEach((it) => (it.cells || []).forEach((c) => { if (c.key === key) r = { it, c }; })); return r; };
  const setLocal = (row) => {
    const i = ui.marks.findIndex((m) => m.period === row.period && m.key === row.key);
    const m = { ...(i >= 0 ? ui.marks[i] : {}), ...row, by_email: state.me.email, marked_at: new Date().toISOString() };
    if (i >= 0) ui.marks[i] = m; else ui.marks.push(m);
  };
  const write = async (rows) => {
    rows = rows.map((r) => ({ ...r, value: r.value || null, note: ['done', 'rej'].includes(r.status) ? r.note || null : null }));
    rows.forEach(setLocal); ui.busy = true; draw();
    const res = await sb.from('checklist_marks').upsert(rows.map((r) => ({ section_id: s.id, ...r })), { onConflict: 'section_id,period,key' });
    if (res.error) toast(errText(res.error));
    await load(); ui.busy = false; draw();
  };
  const cellRow = (f, status, value, note) => {
    let v = value == null ? f.c.val : value;
    if (f.it.dec && boss) { const p = String(v || '').split(' | '); if (p.length >= 2) { while (p.length < 3) p.push(''); p[2] = '1'; v = p.join(' | '); } }   // травля: после руководителя мастер срок не меняет
    return { key: f.c.key, period: f.it.period, status, value: v, note: status === 'rej' ? (note == null ? f.c.note : note) : null };
  };
  const cascade = (f, status, note) => {                    // решение руководителя по неделе переносится на вложенные задачи (травля, фонд, валеры)
    const { it, c } = f, ci = it.cells.indexOf(c), wk = +String(c.key).split('#')[1], out = [];
    const from = status === 'done' || status === 'rej' ? ['prep', 'rej', 'done'] : status === 'prep' ? ['done', 'rej'] : [];
    ui.A.items.filter((x) => x.cells && (x.in === it.id || x.grp === it.id || (it.area && x.dec && +decP(x.cells[0].val).wk === wk))).forEach((x) => {
      const sc = x.dec ? x.cells[0] : x.cells[ci];
      if (!sc || sc.st === status || (!from.includes(sc.st) && !(x.grp && status === 'done' && !sc.st && sc.val))) return;
      out.push({ key: sc.key, period: x.period, status, value: sc.val, note: status === 'rej' ? note : null });
    });
    return out;
  };
  const bossMark = (key, status, value, note) => {
    const f = find(key); if (!f) return;
    const row = cellRow(f, status, value, note);
    write([row, ...cascade(f, status, row.note)]);
  };
  const tap = (key) => {
    const f = find(key); if (!f || !f.it.rel || f.it.grp) return;   // валеры подтверждаются кнопкой в строке РЗП
    const c = f.c;
    if (boss) return bossMark(key, c.st === 'done' ? 'prep' : 'done');
    if (c.st === 'done') return;
    write([cellRow(f, c.st === 'prep' ? '' : 'prep')]);
  };
  const setVal = (key, v) => {                              // ввод данных: у сотрудника задача становится «ждёт подтверждения»
    const f = find(key); if (!f || !f.it.rel) return;
    if (!boss && f.c.st === 'done') { draw(); return; }
    const st = (!boss && f.c.st === 'rej') ? 'prep' : f.c.st || (boss ? '' : 'prep');
    write([cellRow(f, st, v)]);
  };
  const q = (key, extra = '') => root.querySelectorAll(`[data-k="${CSS.escape(key)}"]${extra}`);

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
    const k = b.dataset.k, act = b.dataset.a;
    if (act === 'prev' || act === 'next' || act === 'cur') { ui.ym = act === 'cur' ? curYm : ymShift(ui.ym, act === 'prev' ? -1 : 1); ui.rej = ui.reqEd = ui.decEd = null; root.innerHTML = '<p class="muted">Загрузка…</p>'; reload(); return; }
    if (act === 'help') { const dl = document.getElementById('clhelp'); dl.innerHTML = clHelp(ui.A); dl.querySelector('[data-a=helpclose]').onclick = () => dl.close(); dl.showModal(); return; }
    if (ui.busy) return;
    if (act === 'tap') tap(k);
    else if (act === 'boss') bossMark(k, b.dataset.s);
    else if (act === 'rejopen') { ui.rej = k; draw(); const x = document.getElementById('clrejt'); if (x) x.focus(); }
    else if (act === 'rejcancel') { ui.rej = null; draw(); }
    else if (act === 'rejsend') rejSend();
    else if (act === 'editlist') { ui.edit[k] = b.dataset.v === '1'; draw(); }
    else if (act === 'reqopen') { ui.reqEd = { k, st: b.dataset.s }; draw(); const x = document.getElementById('clreqcm'); if (x) x.focus(); }
    else if (act === 'reqcancel') { ui.reqEd = null; draw(); }
    else if (act === 'reqsend') reqSend();
    else if (act === 'req') write([{ key: k, period: ui.ym, status: b.dataset.s, value: '', note: null }]);
    else if (act === 'trip') {
      const f = find(k); if (!f) return;
      const p = String(f.c.val).split(' | '), dt = p[0] ? '' : dotDate(t), shp = p[1] || '';
      if (!dt && !shp) write([cellRow(f, '', '')]); else setVal(k, dt + (shp ? ' | ' + shp : ''));
    }
    else if (act === 'decedit') { ui.decEd = k; draw(); }
    else if (act === 'deccancel') { ui.decEd = null; draw(); }
    else if (act === 'declaunch') {
      const f = find(k), x = document.getElementById('cldecdl'); if (!f || !x) return;
      const m = String(x.value).match(/^(\d{4})-(\d{2})-(\d{2})$/), n = m ? Math.round((uD(+m[1], +m[2], +m[3]) - tMs(t)) / DAY) : -1;
      if (n < 0 || n > 15) { x.classList.add('bad'); x.title = 'Срок — от сегодня до 15 дней'; return; }
      const p = decP(f.c.val); p.dl = `${m[3]}.${m[2]}.${m[1]}`; if (boss) p.lk = '1';
      if (!p.wk) p.wk = String(Math.max(1, Math.min(clWeeks(ui.ym).length, Math.floor((tMs(t) - clStart(ui.ym)) / DAY / 7) + 1)));   // привязка к текущей неделе заявок
      ui.decEd = null;
      write([cellRow(f, f.c.st === 'done' ? 'done' : (f.c.st || 'prep'), decV(p))]);
    }
    else if (act === 'decch') { const f = find(k); if (!f) return; const p = decP(f.c.val); p.ch = b.dataset.v; write([cellRow(f, 'prep', decV(p))]); }
    else if (act === 'decreq') { const f = find(k); if (!f) return; const p = decP(f.c.val); p.ch = 'Требуется'; p.lk = '1'; bossMark(k, 'rej', decV(p)); }
  });
  const rejSend = () => {
    const x = document.getElementById('clrejt'), txt = x ? x.value.trim() : '', k = ui.rej;
    if (!txt) { if (x) { x.classList.add('bad'); x.placeholder = 'Напишите причину отказа'; x.focus(); } return; }
    ui.rej = null;
    if (k.includes('~')) write([{ key: k, period: ui.ym, status: 'rej', value: (ui.A.subs[k] || {}).value || '', note: txt }]);
    else bossMark(k, 'rej', null, txt);
  };
  const reqSend = () => {                                   // отмена отдельной заявки: причина мастера — в value, комментарий руководителя — в note
    const ed = ui.reqEd, x = document.getElementById('clreqcm'), txt = x ? x.value.trim() : '';
    if (!ed) return;
    if (!txt && ed.st !== 'done') { if (x) { x.classList.add('bad'); x.placeholder = ed.st === 'prep' ? 'Напишите причину отмены' : 'Напишите комментарий'; x.focus(); } return; }
    ui.reqEd = null;
    const old = ui.A.subs[ed.k] || {};
    write([{ key: ed.k, period: ui.ym, status: ed.st, value: ed.st === 'prep' ? txt : old.value || '', note: ed.st === 'prep' ? null : txt }]);
  };
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || ui.busy) return;
    if (e.target.id === 'clrejt') { e.preventDefault(); rejSend(); }
    if (e.target.id === 'clreqcm') { e.preventDefault(); reqSend(); }
  });
  root.addEventListener('change', (e) => {
    const el = e.target.closest('[data-c]'); if (!el) return;
    const k = el.dataset.k, kind = el.dataset.c;
    if (kind === 'val') setVal(k, el.value.trim());
    else if (kind === 'multi') setVal(k, [...q(k, '[data-c="multi"]')].map((x) => clClean(x.value)).join(' | '));
    else if (kind === 'fund') {
      const sm = q(k, '[data-f="s"]')[0], rz = q(k, '[data-f="r"]')[0];
      setVal(k, (sm ? sm.value.trim() : '') + (rz && rz.value.trim() ? ' | ' + rz.value.trim().replace(/\D/g, '') : ''));
    } else if (kind === 'trip') {
      const f = find(k); if (!f) return;
      setVal(k, (String(f.c.val).split(' | ')[0] || '') + ' | ' + clClean(el.value));
    } else if (kind === 'vsave') {
      if (el.tagName === 'SELECT' && el.value === '__own') { ui.own[k] = 1; draw(); const x = q(k, '[data-f="st"]')[0]; if (x) x.focus(); return; }
      const f = find(k); if (!f) return;
      const g = (fl) => { const x = q(k, `[data-f="${fl}"]`)[0]; return x ? clClean(x.value) : ''; };
      if (el.tagName === 'INPUT' && el.dataset.f === 'st' && !el.value.trim()) ui.own[k] = 0;
      setVal(k, [g('pd'), valParse(f.c).fd, g('st'), g('hz'), g('hn')].join(' | '));
    }
  });

  if (await load()) draw(); else root.innerHTML = '<p class="err">Не удалось загрузить отметки.</p>';
}

// ---------- списки задач (открытие магазинов, хоз план) ----------
// Таблица project_tasks: этап, задача, результат, ответственный, исполнитель, сроки, статус, комментарий.
const TASK_ST = { new: ['не взята в работу', '#f2f4f7', '#98a2b3'], work: ['в работе', '#fef7c3', '#eaaa08'], done: ['выполнено', '#dcfae6', '#17b26a'], na: ['нет необходимости', '#ffffff', '#d0d5dd'] };
const TASK_FIELDS = [
  ['task', 'Задача', 'area'], ['product', 'Результат / пояснение', 'area'], ['grp', 'Этап (раздел)', 'text'], ['status', 'Статус', 'status'],
  ['responsible', 'Ответственный', 'text'], ['executor', 'Исполнитель', 'text'],
  ['plan_date', 'Срок план', 'date'], ['fact_date', 'Срок факт', 'date'], ['comment', 'Комментарий', 'area'],
];
const stBadge = (st) => { const x = TASK_ST[st] || TASK_ST.new; return `<span class="tk-st" style="background:${x[1]};border-color:${x[2]}">${x[0]}</span>`; };

async function viewTasks(s) {
  $view.innerHTML = `<h1>${esc(s.title)}</h1><p class="muted">Загрузка…</p>`;
  const [r, canEdit] = await Promise.all([
    sb.from('project_tasks').select('*').eq('section_id', s.id).order('sort').order('id'),
    canEditSection(s),
  ]);
  if (r.error) { $view.innerHTML = `<h1>${esc(s.title)}</h1><p class="err">${esc(errText(r.error))}</p>`; return; }
  const data = r.data || [], t = tzToday();
  const tasks = data.filter((x) => !x.is_note);
  const late = (x) => x.plan_date && x.plan_date < t && (x.status === 'new' || x.status === 'work');
  const cnt = (st) => tasks.filter((x) => x.status === st).length, nLate = tasks.filter(late).length;
  $view.innerHTML = `<h1>${esc(s.title)}</h1>
    <div class="tk-sum">Всего задач: <b>${tasks.length}</b> · ${stBadge('done')} <b>${cnt('done')}</b> · ${stBadge('work')} <b>${cnt('work')}</b> · ${stBadge('new')} <b>${cnt('new')}</b> · ${stBadge('na')} <b>${cnt('na')}</b>
      ${nLate ? ` · <span class="tk-late">просрочено: <b>${nLate}</b></span>` : ''}</div>
    <div class="row" style="margin:10px 0 12px">
      ${canEdit ? '<button class="primary" id="tknew" style="width:auto;margin:0">+ Задача</button>' : ''}
      <input id="tkq" type="search" placeholder="Поиск: задача, исполнитель, комментарий" style="flex:1;min-width:220px">
      <select id="tkst" style="width:auto"><option value="">все статусы</option><option value="open">не выполненные</option>
        ${Object.entries(TASK_ST).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>
    </div>
    <div class="card" style="overflow-x:auto"><table class="tk">
      <thead><tr><th>Задача</th><th>Ответственный</th><th>Исполнитель</th><th>План</th><th>Факт</th><th>Статус</th><th>Комментарий</th></tr></thead>
      <tbody id="tkrows"></tbody></table></div>
    ${canEdit ? '<p class="muted">Нажмите на задачу, чтобы изменить статус, сроки или комментарий.</p>' : ''}
    <dialog id="tkdlg" class="card" style="max-width:600px;width:94vw"><form id="tkf"></form></dialog>`;
  const draw = () => {
    const q = document.getElementById('tkq').value.trim().toLowerCase(), st = document.getElementById('tkst').value;
    const ok = (x) => x.is_note ? !q && !st
      : (!st || (st === 'open' ? (x.status === 'new' || x.status === 'work') : x.status === st)) &&
        (!q || [x.task, x.product, x.responsible, x.executor, x.comment, x.grp].join(' ').toLowerCase().includes(q));
    let h = '', g = undefined;
    data.filter(ok).forEach((x) => {
      if ((x.grp || '') !== g) { g = x.grp || ''; if (g) h += `<tr class="tk-grp"><td colspan="7">${esc(g)}</td></tr>`; }
      if (x.is_note) { h += `<tr data-id="${x.id}"${canEdit ? ' class="click"' : ''}><td colspan="7" class="tk-note">ℹ️ ${esc(x.task)}</td></tr>`; return; }
      h += `<tr data-id="${x.id}" class="${canEdit ? 'click ' : ''}tk-${x.status}">
        <td><b>${esc(x.task)}</b>${x.product ? `<br><small class="muted">${esc(x.product)}</small>` : ''}</td>
        <td>${esc(x.responsible)}</td><td>${esc(x.executor).replace(/, /g, '<br>')}</td>
        <td class="${late(x) ? 'tk-late' : ''}">${fmtDate(x.plan_date)}</td><td>${fmtDate(x.fact_date)}</td>
        <td>${stBadge(x.status)}</td><td>${esc(x.comment)}</td></tr>`;
    });
    document.getElementById('tkrows').innerHTML = h || '<tr><td colspan="7" class="muted">Ничего не найдено.</td></tr>';
  };
  document.getElementById('tkq').oninput = draw;
  document.getElementById('tkst').onchange = draw;
  draw();
  if (!canEdit) return;

  const dlg = document.getElementById('tkdlg'), f = document.getElementById('tkf');
  const openForm = (x) => {
    const v = x || { status: 'new', grp: (data.filter((y) => !y.is_note).slice(-1)[0] || {}).grp || '' };
    const note = x && x.is_note;
    const fields = note ? [['task', 'Пояснение', 'area'], ['grp', 'Этап (раздел)', 'text']] : TASK_FIELDS;
    const inp = ([k, lb, ty]) => {
      const val = v[k] ?? '', id = `tk_${k}`;
      if (ty === 'area') return `<label for="${id}">${lb}</label><textarea id="${id}" name="${k}" rows="${k === 'task' ? 3 : 2}"${k === 'task' ? ' required' : ''}>${esc(val)}</textarea>`;
      if (ty === 'status') return `<label for="${id}">${lb}</label><select id="${id}" name="${k}">${Object.entries(TASK_ST).map(([kk, n]) => `<option value="${kk}"${val === kk ? ' selected' : ''}>${n[0]}</option>`).join('')}</select>`;
      return `<label for="${id}">${lb}</label><input id="${id}" name="${k}" type="${ty}" value="${esc(val)}"${k === 'grp' ? ' list="tkgrps"' : ''}>`;
    };
    const grps = [...new Set(data.map((y) => y.grp).filter(Boolean))];
    f.innerHTML = `<h2 style="margin-top:0">${x ? (note ? 'Пояснение' : 'Задача') : 'Новая задача'}</h2>
      <div class="form2">${fields.map((fl) => `<div class="${fl[2] === 'area' ? 'wide' : ''}">${inp(fl)}</div>`).join('')}</div>
      <datalist id="tkgrps">${grps.map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
      ${x && x.updated_at ? `<p class="muted" style="font-size:13px">Изменено: ${fmtTime(x.updated_at)}</p>` : ''}
      <div class="row" style="margin-top:16px">
        <button class="primary" style="width:auto;margin:0" type="submit">Сохранить</button>
        <button type="button" class="ghost" id="tkcancel">Отмена</button>
        ${x && isAdmin() ? '<button type="button" class="ghost danger" id="tkdel" style="margin-left:auto">Удалить</button>' : ''}
      </div><p class="err" id="tkerr"></p>`;
    const el = f.elements;
    if (el.status) el.status.onchange = () => { if (el.status.value === 'done' && !el.fact_date.value) el.fact_date.value = t; };   // выполнено — факт сегодня
    document.getElementById('tkcancel').onclick = () => dlg.close();
    const del = document.getElementById('tkdel');
    if (del) del.onclick = async () => {
      if (!confirm('Удалить эту строку? Запись останется в журнале.')) return;
      const res = await sb.from('project_tasks').delete().eq('id', x.id);
      if (res.error) { document.getElementById('tkerr').textContent = errText(res.error); return; }
      dlg.close(); toast('Удалено'); viewTasks(s);
    };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const row = {};
      fields.forEach(([k]) => { const val = el[k].value.trim(); row[k] = val === '' ? null : val; });
      if (row.status === 'done' && !row.fact_date) row.fact_date = t;
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      const res = x ? await sb.from('project_tasks').update(row).eq('id', x.id)
        : await sb.from('project_tasks').insert({ ...row, section_id: s.id, sort: Math.max(0, ...data.map((y) => y.sort)) + 10 });
      btn.disabled = false;
      if (res.error) { document.getElementById('tkerr').textContent = errText(res.error); return; }
      dlg.close(); toast(x ? 'Сохранено' : 'Задача добавлена'); viewTasks(s);
    };
    dlg.showModal();
  };
  document.getElementById('tknew').onclick = () => openForm(null);
  document.getElementById('tkrows').onclick = (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (tr) openForm(data.find((y) => String(y.id) === tr.dataset.id));
  };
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
