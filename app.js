'use strict';

const APP_ID = 'pasokhbarg';
const STORE = 'pasokhbarg.exams';
const MAX_Q = 1000;       // سقف تعداد سؤال در یک آزمون
const MAX_NUM = 100000;   // بزرگ‌ترین شماره سؤال

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

/* ---------- ابزارها ---------- */
const fa = v => String(v).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const en = v => String(v)
  .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const pct = v => (v < 0 ? '−' : '') + fa(Math.abs(v).toFixed(1).replace('.', '٫')) + '٪';
const clockText = s => {
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return fa((h ? [h, m, x] : [m, x]).map(n => String(n).padStart(2, '0')).join(':'));
};

// ساخت عنصر؛ متن‌ها همیشه با textContent درج می‌شوند
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  node.append(...kids);
  return node;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  // داخل پنجره‌ی باز نمایش داده شود تا زیر آن پنهان نماند
  ($$('dialog[open]').pop() || document.body).append(t);
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}

function ask(title, text, value = null) {
  const dlg = $('#askDlg'), input = $('#askInput');
  $('#askTitle').textContent = title;
  $('#askText').textContent = text;
  input.hidden = value === null;
  input.value = value ?? '';
  dlg.returnValue = 'no';
  dlg.showModal();
  if (value !== null) input.select(); else $('#askYes').focus();
  return new Promise(resolve => dlg.addEventListener('close', () => {
    resolve(dlg.returnValue === 'yes' ? (value === null ? true : input.value) : null);
  }, { once: true }));
}

/* ---------- ذخیره‌سازی ---------- */
function loadStore() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
}
let store = loadStore();
let exam = null;

function persist() {
  try { localStorage.setItem(STORE, JSON.stringify(store)); }
  catch { toast('ذخیره خودکار انجام نشد؛ از آزمون خروجی JSON بگیرید.'); }
}
function save() {
  if (!exam) return;
  exam.updatedAt = new Date().toISOString();
  store[exam.id] = exam;
  persist();
}

/* ---------- شماره سؤال‌ها ---------- */
function makeRange(from, to) {
  const a = Number(en(from).trim()), b = Number(en(to).trim());
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1 || a > MAX_NUM || b > MAX_NUM)
    throw new Error('شماره‌ها باید عدد صحیح مثبت باشند.');
  if (b < a) throw new Error(`در بازه ${fa(a)} تا ${fa(b)} عدد پایان کوچک‌تر از شروع است.`);
  if (b - a >= MAX_Q) throw new Error(`هر آزمون حداکثر ${fa(MAX_Q)} سؤال دارد.`);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}
function unique(nums) {
  const list = [...new Set(nums)].sort((x, y) => x - y);
  if (!list.length) throw new Error('هنوز شماره‌ای وارد نشده است.');
  if (list.length > MAX_Q) throw new Error(`هر آزمون حداکثر ${fa(MAX_Q)} سؤال دارد.`);
  return list;
}
// ورودی دستی: «205، 207، 210-215»
function parseManual(text) {
  const clean = en(text).replace(/\s*(-|–|تا)\s*/g, '-');
  const parts = clean.split(/[\s,،;؛]+/).filter(Boolean);
  const nums = [];
  for (const p of parts) {
    const m = p.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) throw new Error(`«${p}» قابل تشخیص نیست.`);
    nums.push(...makeRange(m[1], m[2] ?? m[1]));
  }
  return unique(nums);
}

function createPicker(host) {
  let mode = 'range', ranges = [];
  const from = el('input', { inputmode: 'numeric', placeholder: '۲۰۰' });
  const to = el('input', { inputmode: 'numeric', placeholder: '۲۵۰' });
  const manual = el('textarea', { rows: '3', placeholder: '۲۰۵، ۲۰۷، ۲۱۰، ۲۱۵-۲۲۰' });
  const summary = el('p', { class: 'muted' });
  const info = el('p', { class: 'info' });

  const panes = {
    range: el('div', { class: 'two' }, el('label', {}, 'از سؤال', from), el('label', {}, 'تا سؤال', to)),
    manual: el('div', {}, el('label', {}, 'شماره‌ها را با فاصله یا ویرگول جدا کنید', manual)),
    multi: el('div', {},
      el('button', { type: 'button', class: 'btn wide', text: 'تعریف بازه‌ها', onclick: () =>
        openRanges(ranges, r => { ranges = r; refresh(); }) }),
      summary),
  };
  const labels = { range: 'بازه کلی', manual: 'ورود دستی', multi: 'پراکنده' };
  const tabs = el('div', { class: 'tabs' }, ...Object.keys(labels).map(k =>
    el('button', { type: 'button', 'data-mode': k, text: labels[k], onclick: () => { mode = k; refresh(); } })));

  function get() {
    if (mode === 'range') return unique(makeRange(from.value, to.value));
    if (mode === 'manual') return parseManual(manual.value);
    return unique(ranges.flatMap(([a, b]) => makeRange(a, b)));
  }
  function refresh() {
    $$('button', tabs).forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    for (const k in panes) panes[k].hidden = k !== mode;
    summary.textContent = ranges.map(([a, b]) => a === b ? fa(a) : `${fa(a)} تا ${fa(b)}`).join('  ،  ');
    const empty = mode === 'range' ? !from.value || !to.value
      : mode === 'manual' ? !manual.value.trim() : !ranges.length;
    info.className = 'info';
    info.textContent = '';
    if (empty) return;
    try { info.textContent = `تعداد سؤال‌ها: ${fa(get().length)}`; }
    catch (e) { info.textContent = e.message; info.classList.add('error'); }
  }
  [from, to, manual].forEach(i => i.addEventListener('input', refresh));
  host.replaceChildren(tabs, el('div', { class: 'picker-body' }, ...Object.values(panes), info));
  refresh();
  return { get, reset() { from.value = to.value = manual.value = ''; ranges = []; refresh(); } };
}

/* ---------- پنجره بازه‌های پراکنده ---------- */
let rangesDone = null;

function addRangeRow(a = '', b = '') {
  const from = el('input', { inputmode: 'numeric', value: a ? fa(a) : '' });
  const to = el('input', { inputmode: 'numeric', value: b ? fa(b) : '' });
  const row = el('div', { class: 'range-row' },
    el('label', {}, 'از', from), el('label', {}, 'تا', to),
    el('button', { type: 'button', class: 'btn danger', text: 'حذف', onclick: () => {
      row.remove();
      if (!$('#rangeRows').children.length) addRangeRow();
      rangeInfo();
    } }));
  row.addEventListener('input', rangeInfo);
  row.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); addRangeRow(); }
  });
  $('#rangeRows').append(row);
  if (!a) from.focus();
}
function readRows() {
  return $$('.range-row').map(r => $$('input', r).map(i => en(i.value).trim()))
    .filter(([a, b]) => a || b)
    .map(([a, b]) => {
      const nums = makeRange(a || b, b || a);
      return [nums[0], nums[nums.length - 1]];
    });
}
function rangeInfo() {
  const info = $('#rangeInfo');
  info.className = 'info';
  try {
    const r = readRows();
    info.textContent = r.length ? `مجموع سؤال‌ها: ${fa(unique(r.flatMap(([a, b]) => makeRange(a, b))).length)}` : '';
  } catch (e) { info.textContent = e.message; info.classList.add('error'); }
}
function openRanges(current, done) {
  rangesDone = done;
  $('#rangeRows').replaceChildren();
  $('#rangesDlg').showModal();
  if (current.length) current.forEach(([a, b]) => addRangeRow(a, b));
  else addRangeRow();
  rangeInfo();
}
$('#addRow').onclick = () => addRangeRow();
$('#rangesOk').onclick = () => {
  try {
    const r = readRows();
    if (r.length) unique(r.flatMap(([a, b]) => makeRange(a, b)));
    rangesDone(r);
    $('#rangesDlg').close();
  } catch (e) { toast(e.message); }
};

/* ---------- جابه‌جایی بین صفحه‌ها ---------- */
let view = 'home', paused = false, filter = 'all';

function show(name) {
  view = name;
  $$('dialog[open]').forEach(d => d.close());
  $$('.view').forEach(v => { v.hidden = v.id !== name + 'View'; });
  window.scrollTo(0, 0);
}
function goHome() { setPaused(false); exam = null; renderHistory(); show('home'); }

function openExam(id) {
  exam = store[id];
  if (exam.graded) return renderResult();
  openSheet();
}

/* ---------- پاسخ‌برگ ---------- */
function bubbleBlocks(host, numbers, data, flags) {
  const blocks = [];
  for (let i = 0; i < numbers.length; i += 10) {
    blocks.push(el('div', { class: 'block' }, ...numbers.slice(i, i + 10).map(n => {
      const opts = el('div', { class: 'opts' }, ...[1, 2, 3, 4].map(o => el('button', {
        type: 'button', class: 'opt', 'data-o': o, text: fa(o),
        'aria-pressed': String(data[n] === o), 'aria-label': `سؤال ${fa(n)} گزینه ${fa(o)}` })));
      const row = el('div', { class: 'q', 'data-n': n }, el('span', { class: 'num', text: fa(n) }), opts);
      if (flags) row.append(el('button', { type: 'button', class: 'flag', text: '⚑',
        'aria-label': 'نشان‌دار کردن', 'aria-pressed': String(!!flags[n]) }));
      return row;
    })));
  }
  host.replaceChildren(...blocks);
}

// انتخاب گزینه؛ کلیک دوباره آن را پاک می‌کند
function choose(row, option, data, toggle = true) {
  const n = row.dataset.n;
  if (!option || (toggle && data[n] === option)) delete data[n];
  else data[n] = option;
  $$('.opt', row).forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.o) === data[n])));
  save();
}
function toggleFlag(row) {
  const n = row.dataset.n;
  if (exam.flags[n]) delete exam.flags[n]; else exam.flags[n] = true;
  $('.flag', row).setAttribute('aria-pressed', String(!!exam.flags[n]));
  save();
}

function openSheet() {
  setPaused(false);
  filter = 'all';
  $$('#sheetFilter button').forEach(b => b.classList.toggle('on', b.dataset.f === 'all'));
  $('#sheetTitle').textContent = exam.title;
  bubbleBlocks($('#sheet'), exam.questions, exam.answers, exam.flags);
  updateStatus();
  show('sheet');
}
function updateStatus() {
  const total = exam.questions.length;
  const done = exam.questions.filter(n => exam.answers[n]).length;
  $('#sheetMeta').textContent = [exam.book, exam.subject, `${fa(done)} از ${fa(total)} پاسخ داده شده`].filter(Boolean).join(' • ');
  $('#floatCount').textContent = `${fa(done)} / ${fa(total)}`;
  $('#progressBar').style.width = (done / total * 100) + '%';
  $('#clock').textContent = clockText(exam.elapsed);
}
function applyFilter() {
  $$('#sheet .block').forEach(block => {
    $$('.q', block).forEach(row => {
      const n = row.dataset.n;
      row.hidden = (filter === 'blank' && !!exam.answers[n]) || (filter === 'flag' && !exam.flags[n]);
    });
    block.hidden = !$$('.q', block).some(r => !r.hidden);
  });
}
let focusBeforePause = null;
function setPaused(value) {
  if (value === paused) return;
  paused = value;
  if (value) focusBeforePause = document.activeElement;
  $('#paused').hidden = !value;
  // هنگام توقف، پشت پرده قابل کلیک و فوکوس نیست و جای اسکرول حفظ می‌شود
  $$('#sheetView > :not(.overlay), .topbar').forEach(n => { n.inert = value; });
  if (value) {
    $('#pausedClock').textContent = clockText(exam.elapsed);
    $('#resumeBtn').focus({ preventScroll: true });
    save();
  } else focusBeforePause?.focus({ preventScroll: true });
}

$('#sheet').addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const row = btn.closest('.q');
  if (btn.classList.contains('flag')) toggleFlag(row);
  else choose(row, Number(btn.dataset.o), exam.answers);
  updateStatus();
});
$('#sheetFilter').addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  filter = btn.dataset.f;
  $$('#sheetFilter button').forEach(b => b.classList.toggle('on', b === btn));
  applyFilter();
});
$('#pauseBtn').onclick = () => setPaused(true);
$('#resumeBtn').onclick = () => setPaused(false);

document.addEventListener('keydown', e => {
  if (view !== 'sheet' || $('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'KeyP') return setPaused(!paused);
  if (paused) return;
  const rows = $$('#sheet .q').filter(r => !r.hidden);
  if (!rows.length) return;
  const current = document.activeElement.closest('#sheet .q');
  const index = rows.indexOf(current);
  const focusRow = i => $('.opt', rows[Math.max(0, Math.min(i, rows.length - 1))]).focus();
  const key = en(e.key);
  if (['1', '2', '3', '4'].includes(key)) {
    e.preventDefault();
    const row = current || rows.find(r => !exam.answers[r.dataset.n]) || rows[0];
    choose(row, Number(key), exam.answers, false);
    updateStatus();
    focusRow(rows.indexOf(row) + 1);
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    focusRow(index < 0 ? 0 : index + (e.key === 'ArrowDown' ? 1 : -1));
  } else if (current && (e.code === 'KeyF')) {
    toggleFlag(current);
  } else if (current && (key === '0' || e.key === 'Backspace')) {
    choose(current, 0, exam.answers);
    updateStatus();
  }
});

setInterval(() => {
  if (view !== 'sheet' || paused || document.hidden || $('#keyDlg').open) return;
  exam.elapsed++;
  $('#clock').textContent = clockText(exam.elapsed);
  if (exam.elapsed % 5 === 0) save();
}, 1000);

/* ---------- ریست آزمون ---------- */
// زمان و پاسخ‌ها پاک می‌شوند؛ کلید و نشان‌ها باقی می‌مانند
async function resetExam(id) {
  const title = store[id].title;
  if (!await ask('ریست آزمون', `زمان «${title}» صفر و همه پاسخ‌های شما پاک شود؟ این کار برگشت‌پذیر نیست.`)) return false;
  // شیء تازه ساخته می‌شود تا نسخه داخل کارنامه‌های کلی دست نخورد
  store[id] = { ...store[id], answers: {}, elapsed: 0, graded: false, updatedAt: new Date().toISOString() };
  persist();
  return true;
}
$('#resetBtn').onclick = async () => {
  const id = exam.id;
  if (!await resetExam(id)) return;
  exam = store[id];
  openSheet();
  setPaused(true); // تایمر با زدن «ادامه» شروع می‌شود
  toast('آزمون ریست شد.');
};

/* ---------- افزودن سؤال ---------- */
const addPicker = createPicker($('#addPicker'));
$('#addBtn').onclick = () => { addPicker.reset(); $('#addDlg').showModal(); };
$('#addOk').onclick = () => {
  try {
    const merged = unique([...exam.questions, ...addPicker.get()]);
    const added = merged.length - exam.questions.length;
    exam.questions = merged;
    save();
    $('#addDlg').close();
    openSheet();
    toast(added ? `${fa(added)} سؤال اضافه شد.` : 'این سؤال‌ها از قبل در آزمون بودند.');
  } catch (e) { toast(e.message); }
};

/* ---------- پاسخ‌نامه کلیدی ---------- */
function keyInfo() {
  const n = exam.questions.filter(q => exam.key[q]).length;
  $('#keyInfo').className = 'info';
  $('#keyInfo').textContent = `کلید ${fa(n)} سؤال از ${fa(exam.questions.length)} وارد شده است.`;
}
function syncQuick() {
  // صفر به معنی «بدون کلید»
  const digits = exam.questions.map(q => exam.key[q] || 0).join('').replace(/0+$/, '');
  $('#quickKey').value = digits.replace(/(.{5})(?=.)/g, '$1 ');
}
function openKey() {
  bubbleBlocks($('#keySheet'), exam.questions, exam.key);
  syncQuick();
  keyInfo();
  $('#keyDlg').showModal();
}
$('#quickKey').addEventListener('input', () => {
  const raw = en($('#quickKey').value).replace(/[\s,،]/g, '');
  const invalid = /[^0-4\-]/.test(raw);
  const chars = raw.replace(/[^0-4\-]/g, '');
  exam.key = {};
  exam.questions.forEach((q, i) => { const v = Number(chars[i]); if (v) exam.key[q] = v; });
  save();
  bubbleBlocks($('#keySheet'), exam.questions, exam.key);
  keyInfo();
  if (invalid || chars.length > exam.questions.length) {
    $('#keyInfo').classList.add('error');
    $('#keyInfo').textContent = invalid ? 'فقط ارقام ۰ تا ۴ مجاز است.' : 'تعداد ارقام از تعداد سؤال‌ها بیشتر است.';
  }
});
$('#keySheet').addEventListener('click', e => {
  const btn = e.target.closest('.opt');
  if (!btn) return;
  choose(btn.closest('.q'), Number(btn.dataset.o), exam.key);
  syncQuick();
  keyInfo();
});
$('#finishBtn').onclick = openKey;
// بعد از ویرایش کلید، کارنامه به‌روز شود
$('#keyDlg').addEventListener('close', () => { if (view === 'result') renderResult(); });
$('#gradeBtn').onclick = async () => {
  const missing = exam.questions.filter(q => !exam.key[q]).length;
  if (missing === exam.questions.length) return toast('ابتدا کلید را وارد کنید.');
  if (missing && !await ask('کلید ناقص است', `${fa(missing)} سؤال کلید ندارد و در درصد حساب نمی‌شود. ادامه می‌دهید؟`)) return;
  exam.graded = true;
  save();
  $('#keyDlg').close();
  renderResult();
};

/* ---------- کارنامه ---------- */
// هر سطر: یک سؤال همراه آزمونی که به آن تعلق دارد
const rowsOf = e => (e.parts || [e]).flatMap(p => p.questions.map(q => ({ q, p })));
const statusOf = ({ q, p }) => !p.key[q] ? 'nokey' : !p.answers[q] ? 'blank'
  : p.answers[q] === p.key[q] ? 'correct' : 'wrong';

function score(rows, negative) {
  const s = { correct: 0, wrong: 0, blank: 0, nokey: 0 };
  rows.forEach(r => s[statusOf(r)]++);
  s.total = s.correct + s.wrong + s.blank;
  s.plain = s.total ? s.correct / s.total * 100 : 0;
  s.net = s.total ? (s.correct * 3 - s.wrong) / (s.total * 3) * 100 : 0;
  s.main = negative ? s.net : s.plain;
  return s;
}
const elapsedOf = e => (e.parts || [e]).reduce((sum, p) => sum + p.elapsed, 0);

// اگر آزمون اصلی هنوز در آرشیو است، نسخه به‌روز آن جایگزین می‌شود
function syncParts(m) {
  if (m.parts) m.parts = m.parts.map(p => store[p.id]?.graded ? store[p.id] : p);
}

function barRow(label, part) {
  const c = el('i', { class: 'c' }), w = el('i', { class: 'w' });
  c.style.width = (part.total ? part.correct / part.total * 100 : 0) + '%';
  w.style.width = (part.total ? part.wrong / part.total * 100 : 0) + '%';
  return el('div', { class: 'bar-row' },
    el('span', { text: label }), el('div', { class: 'bar' }, c, w), el('span', { text: pct(part.main) }));
}

function renderResult() {
  syncParts(exam);
  const merged = !!exam.parts;
  const rows = rowsOf(exam).sort((x, y) => x.q - y.q);
  const s = score(rows, exam.negative);
  const answered = s.correct + s.wrong;
  const time = elapsedOf(exam);
  const a = s.total ? s.correct / s.total * 360 : 0;
  const b = a + (s.total ? s.wrong / s.total * 360 : 0);

  const stat = (label, value, cls = '') => el('div', { class: 'stat' }, el('span', { class: 'muted', text: label }), el('b', { class: cls, text: value }));
  const donut = el('div', { class: 'donut' }, el('div', {},
    el('b', { text: pct(s.main) }),
    el('span', { class: 'muted', text: exam.negative ? 'با نمره منفی' : 'بدون نمره منفی' })));
  donut.style.background = `conic-gradient(var(--ok) 0 ${a}deg, var(--bad) ${a}deg ${b}deg, var(--line) ${b}deg)`;

  const about = merged ? [`ادغام ${fa(exam.parts.length)} آزمون`] : [exam.book, exam.subject];
  const head = el('div', { class: 'card' },
    el('h1', { text: 'کارنامه: ' + exam.title }),
    el('p', { class: 'muted', text: [...about, new Date(exam.createdAt).toLocaleDateString('fa-IR')].filter(Boolean).join(' • ') }),
    el('div', { class: 'score' }, donut, el('div', { class: 'stats' },
      stat('درست', fa(s.correct), 'ok'),
      stat('نادرست', fa(s.wrong), 'bad'),
      stat('نزده', fa(s.blank), 'warn'),
      stat('درصد بدون منفی', pct(s.plain)),
      stat('دقت در پاسخ‌داده‌ها', answered ? pct(s.correct / answered * 100) : '—'),
      stat('زمان کل', clockText(time)),
      stat('میانگین هر سؤال (ثانیه)', fa(Math.round(time / rows.length))),
      stat('سؤال‌های تصحیح‌شده', fa(s.total)))));

  const cards = [];
  if (merged) {
    cards.push(el('div', { class: 'card result-card' }, el('h2', { text: 'عملکرد هر آزمون' }),
      ...exam.parts.map(p => {
        const part = score(rowsOf(p), exam.negative);
        return el('div', { class: 'part' }, el('strong', { text: p.title }),
          el('div', { class: 'muted', text: `${fa(p.questions.length)} سؤال • درست ${fa(part.correct)} • نادرست ${fa(part.wrong)} • نزده ${fa(part.blank)} • زمان ${clockText(p.elapsed)}` }),
          barRow('', part));
      })));
  }

  // عملکرد در دسته‌های ده‌تایی
  const graded = rows.filter(r => statusOf(r) !== 'nokey');
  const bars = el('div', { class: 'card result-card' }, el('h2', { text: 'عملکرد در دسته‌های ده‌تایی' }));
  for (let i = 0; i < graded.length; i += 10) {
    const group = graded.slice(i, i + 10);
    bars.append(barRow(`${fa(group[0].q)} تا ${fa(group[group.length - 1].q)}`, score(group, exam.negative)));
  }
  cards.push(bars);

  const list = el('div', { class: 'review' });
  const names = { correct: 'درست', wrong: 'نادرست', blank: 'نزده', nokey: 'بدون کلید' };
  const fill = f => list.replaceChildren(...rows
    .filter(r => f === 'all' || (f === 'flag' ? r.p.flags[r.q] : statusOf(r) === f))
    .map(r => {
      const { q, p } = r, st = statusOf(r);
      const item = el('div', { class: 'item ' + st },
        el('b', { text: `سؤال ${fa(q)}${p.flags[q] ? ' ⚑' : ''} — ${names[st]}` }),
        el('div', { class: 'muted', text: `شما: ${p.answers[q] ? fa(p.answers[q]) : '—'}  |  کلید: ${p.key[q] ? fa(p.key[q]) : '—'}` }));
      if (merged) item.append(el('div', { class: 'muted', text: p.title }));
      return item;
    }));
  const tabs = el('div', { class: 'tabs no-print' }, ...[['all', 'همه'], ['wrong', 'نادرست'], ['blank', 'نزده'], ['correct', 'درست'], ['flag', 'نشان‌دار']]
    .map(([f, label]) => el('button', { type: 'button', text: label, class: f === 'all' ? 'on' : '', onclick: e => {
      $$('button', tabs).forEach(x => x.classList.toggle('on', x === e.currentTarget));
      fill(f);
    } })));
  fill('all');

  const action = (text, onclick, cls = '') => el('button', { type: 'button', class: 'btn ' + cls, text, onclick });
  const repeated = new Set(rows.map(r => r.q)).size < rows.length;
  const actions = el('div', { class: 'row result-card no-print' }, action('ذخیره JSON', saveJson));
  // مرور دوباره وقتی شماره‌ها تکراری باشند ممکن نیست
  if (!repeated) actions.append(action('مرور دوباره غلط‌ها و نزده‌ها', retry));
  if (!merged) actions.append(
    action('ویرایش کلید', openKey),
    action('ویرایش پاسخ‌های من', () => { exam.graded = false; save(); openSheet(); }));
  actions.append(action('چاپ / PDF', () => window.print()), action('بازگشت به خانه', goHome));

  $('#resultView').replaceChildren(head, actions, ...cards,
    el('div', { class: 'card result-card' }, el('h2', { text: 'مرور سؤال‌ها' }), tabs, list));
  show('result');
}

/* ---------- ادغام آزمون‌ها ---------- */
const picked = () => $$('#mergeList input:checked').map(i => store[i.value]).filter(Boolean);

function mergeInfo() {
  const parts = picked();
  const rows = parts.flatMap(rowsOf);
  const repeats = rows.length - new Set(rows.map(r => r.q)).size;
  $('#mergeInfo').textContent = parts.length
    ? `${fa(parts.length)} آزمون • ${fa(rows.length)} سؤال` + (repeats ? ` • ${fa(repeats)} شماره تکراری (هر بار جداگانه حساب می‌شود)` : '')
    : '';
}
$('#mergeBtn').onclick = () => {
  const singles = Object.values(store).filter(e => !e.parts)
    .sort((x, y) => x.questions[0] - y.questions[0]);
  if (singles.filter(e => e.graded).length < 2) return toast('برای ادغام حداقل دو آزمون تصحیح‌شده لازم است.');
  $('#mergeTitle').value = '';
  $('#mergeNegative').checked = true;
  $('#mergeList').replaceChildren(...singles.map(e => {
    const box = el('input', { type: 'checkbox', value: e.id });
    box.disabled = !e.graded;
    return el('label', { class: e.graded ? '' : 'off' }, box, el('div', {},
      el('strong', { text: e.title }),
      el('div', { class: 'muted', text: [e.book, e.subject, `${fa(e.questions.length)} سؤال`,
        e.graded ? 'درصد ' + pct(score(rowsOf(e), e.negative).main) : 'تصحیح نشده'].filter(Boolean).join(' • ') })));
  }));
  mergeInfo();
  $('#mergeDlg').showModal();
};
$('#mergeList').addEventListener('change', mergeInfo);
$('#mergeAll').onclick = () => {
  const boxes = $$('#mergeList input:not(:disabled)');
  const value = boxes.some(b => !b.checked);
  boxes.forEach(b => { b.checked = value; });
  mergeInfo();
};
$('#mergeOk').onclick = () => {
  const parts = picked();
  const title = $('#mergeTitle').value.trim();
  if (parts.length < 2) return toast('حداقل دو آزمون را انتخاب کنید.');
  if (!title) { $('#mergeTitle').focus(); return toast('برای کارنامه کلی یک عنوان بنویسید.'); }
  const { id, createdAt } = newExam({});
  exam = { app: APP_ID, version: 1, id, createdAt, title, graded: true,
    negative: $('#mergeNegative').checked, parts: structuredClone(parts) };
  save();
  $('#mergeDlg').close();
  renderResult();
};

function newExam(data) {
  return {
    app: APP_ID, version: 1,
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    createdAt: new Date().toISOString(),
    answers: {}, key: {}, flags: {}, elapsed: 0, graded: false,
    ...data,
  };
}
function retry() {
  const rows = rowsOf(exam).filter(r => ['wrong', 'blank'].includes(statusOf(r)));
  if (!rows.length) return toast('سؤال غلط یا نزده‌ای ندارید.');
  const first = (exam.parts || [exam])[0];
  const key = Object.fromEntries(rows.map(({ q, p }) => [q, p.key[q]]));
  exam = newExam({ title: (exam.title + ' (مرور)').slice(0, 80), book: first.book, subject: first.subject,
    negative: exam.negative, questions: unique(rows.map(r => r.q)), key });
  save();
  openSheet();
}

/* ---------- خروجی و ورودی JSON ---------- */
// آماده‌سازی داده یک آزمون برای فایل
function exportData(item) {
  syncParts(item);
  return { ...item, result: item.graded ? score(rowsOf(item), item.negative) : null };
}
async function download(title, defaultName, data) {
  const name = await ask(title, 'نام فایل را بنویسید:', defaultName);
  if (name === null) return;
  const safe = name.replace(/[\\/:*?"<>|]/g, '-').replace(/\.json$/i, '').trim() || 'exam';
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  el('a', { href: url, download: safe + '.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('فایل آماده دانلود شد.');
}
const saveExam = item => download('ذخیره آزمون', item.title, exportData(item));
function saveJson() {
  save();
  return saveExam(exam);
}
$$('[data-save]').forEach(b => { b.onclick = saveJson; });

$('#exportAll').onclick = () => {
  const exams = sorted().map(exportData);
  if (!exams.length) return toast('آرشیو خالی است.');
  const today = new Date().toLocaleDateString('fa-IR-u-nu-latn').replace(/\//g, '-');
  download('ذخیره کل آرشیو', `آرشیو ${today}`,
    { app: APP_ID, type: 'archive', version: 1, exportedAt: new Date().toISOString(), exams });
};

// فقط داده‌های معتبر از فایل پذیرفته می‌شود
function normalize(d) {
  if (d?.app === APP_ID && Array.isArray(d.parts)) {
    const parts = d.parts.map(p => normalize({ ...p, parts: undefined }));
    if (!parts.length) throw new Error('invalid');
    return {
      app: APP_ID, version: 1, parts, graded: true, negative: d.negative !== false,
      id: /^[a-z0-9]{6,30}$/.test(d.id) ? d.id : newExam({}).id,
      title: typeof d.title === 'string' && d.title ? d.title.slice(0, 80) : 'کارنامه کلی',
      createdAt: Number.isNaN(Date.parse(d.createdAt)) ? new Date().toISOString() : d.createdAt,
      updatedAt: new Date().toISOString(),
    };
  }
  if (!d || d.app !== APP_ID || !Array.isArray(d.questions)) throw new Error('invalid');
  const questions = unique(d.questions.filter(n => Number.isInteger(n) && n > 0 && n <= MAX_NUM));
  const pick = (obj, ok) => Object.fromEntries(questions.filter(q => ok(obj?.[q])).map(q => [q, obj[q]]));
  const option = v => [1, 2, 3, 4].includes(v);
  const text = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
  const date = v => Number.isNaN(Date.parse(v)) ? new Date().toISOString() : v;
  return {
    app: APP_ID, version: 1,
    id: /^[a-z0-9]{6,30}$/.test(d.id) ? d.id : newExam({}).id,
    title: text(d.title, 80) || 'آزمون', book: text(d.book, 60), subject: text(d.subject, 60),
    negative: d.negative !== false, graded: d.graded === true,
    createdAt: date(d.createdAt), updatedAt: date(d.updatedAt),
    elapsed: Number.isFinite(d.elapsed) && d.elapsed >= 0 ? Math.floor(d.elapsed) : 0,
    questions,
    answers: pick(d.answers, option), key: pick(d.key, option), flags: pick(d.flags, v => v === true),
  };
}
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const items = [];
  let failed = 0;
  for (const file of e.target.files) {
    try {
      const data = JSON.parse(await file.text());
      const list = data?.app === APP_ID && data.type === 'archive' ? data.exams : [data];
      for (const raw of list) {
        try { items.push(normalize(raw)); } catch { failed++; }
      }
    } catch { failed++; }
  }
  e.target.value = '';
  // برای همه موارد تکراری فقط یک بار پرسیده می‌شود
  const repeats = items.filter(i => store[i.id]).length;
  const replace = repeats > 0 && await ask('آزمون تکراری',
    `${fa(repeats)} آزمون در آرشیو هست. «تأیید» آن‌ها را جایگزین می‌کند و «انصراف» نسخه فعلی را نگه می‌دارد.`);
  let ok = 0;
  for (const item of items) {
    if (store[item.id] && !replace) continue;
    store[item.id] = item;
    ok++;
  }
  persist();
  renderHistory();
  toast(failed ? `${fa(failed)} مورد معتبر نبود. ${fa(ok)} آزمون بارگذاری شد.` : `${fa(ok)} آزمون بارگذاری شد.`);
};

/* ---------- آرشیو ---------- */
// ترتیب بر اساس زمان ساخت؛ جدیدترین بالا
const sorted = () => Object.values(store).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
const createdText = item => new Date(item.createdAt).toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' });
const emptyRow = () => el('li', { class: 'empty', text: 'هنوز آزمونی ثبت نشده است.' });

function renderHistory() {
  const items = sorted();
  $('#archiveCount').textContent = items.length ? `${fa(items.length)} آزمون` : 'هنوز آزمونی ندارید';
  $('#history').replaceChildren(...items.map(item => {
    syncParts(item);
    const count = rowsOf(item).length;
    const info = item.graded ? 'درصد ' + pct(score(rowsOf(item), item.negative).main) : 'نیمه‌کاره';
    const kind = item.parts ? `کارنامه کلی ${fa(item.parts.length)} آزمون • ` : '';
    return el('li', {},
      el('div', {}, el('strong', { text: item.title }),
        el('span', { class: 'muted', text: `${kind}${fa(count)} سؤال • ${info} • ${createdText(item)}` })),
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'btn small', text: item.graded ? 'کارنامه' : 'ادامه', onclick: () => openExam(item.id) }),
        // کارنامه کلی پاسخ‌برگ ندارد، پس ریست هم ندارد
        ...(item.parts ? [] : [el('button', { type: 'button', class: 'btn small', text: 'ریست', onclick: async () => {
          if (!await resetExam(item.id)) return;
          renderHistory();
          toast('آزمون ریست شد.');
        } })]),
        el('button', { type: 'button', class: 'btn small danger', text: 'حذف', onclick: async () => {
          if (!await ask('حذف آزمون', `«${item.title}» حذف شود؟`)) return;
          delete store[item.id];
          persist();
          renderHistory();
        } })));
  }));
  $('#exportList').replaceChildren(...items.map(item => el('li', {},
    el('div', {}, el('strong', { text: item.title }), el('span', { class: 'muted', text: createdText(item) })),
    el('button', { type: 'button', class: 'btn small', text: 'ذخیره JSON', onclick: () => saveExam(item) }))));
  if (!items.length) {
    $('#history').append(emptyRow());
    $('#exportList').append(emptyRow());
  }
}
$$('[data-open]').forEach(b => { b.onclick = () => { renderHistory(); $('#' + b.dataset.open).showModal(); }; });

/* ---------- شروع ---------- */
const setupPicker = createPicker($('#setupPicker'));
$('#newForm').addEventListener('submit', e => {
  e.preventDefault();
  let questions;
  try { questions = setupPicker.get(); } catch (err) { return toast(err.message); }
  exam = newExam({
    title: $('#title').value.trim() || `تست ${fa(questions[0])} تا ${fa(questions[questions.length - 1])}`,
    book: $('#book').value.trim(), subject: $('#subject').value.trim(),
    negative: $('#negative').checked, questions,
  });
  save();
  e.target.reset();
  setupPicker.reset();
  openSheet();
});

$$('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
$('#homeBtn').onclick = () => { save(); goHome(); };
window.addEventListener('pagehide', save);
// هماهنگی بین چند تب باز
window.addEventListener('storage', e => {
  if (e.key !== STORE) return;
  store = loadStore();
  if (view === 'home') renderHistory();
  else if (exam && store[exam.id]) exam = store[exam.id];
});

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#themeBtn').textContent = theme === 'dark' ? 'حالت روشن' : 'حالت تیره';
}
let savedTheme;
try { savedTheme = localStorage.getItem('pasokhbarg.theme'); } catch {}
setTheme(savedTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
$('#themeBtn').onclick = () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(theme);
  try { localStorage.setItem('pasokhbarg.theme', theme); } catch {}
};

renderHistory();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
