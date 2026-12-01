const $ = id => document.getElementById(id);
const DATA_DIR = 'data';   // thư mục chứa các tệp .json (mỗi tệp = một bài học) và .csv
const KEY = 'quiz_state_v4', LEGACY = 'quiz_state_v3', META = 'quiz_meta_v1', TKEY = 'quiz_theme';
const REQ = ['question','topic','answer_A','answer_B','answer_C','answer_D','correct_answer','reason'];
const LET = ['A','B','C','D'];

let data = [], Q = {}, S = null, palFilter = 'all', lessons = [], libWarns = [], lesson = null, ready = null, openTok = 0;   // Q: mã hash câu hỏi -> câu hỏi

/* ---------- Tiện ích ---------- */
function hashText(str){                       // cyrb53: đủ nhanh, không cần HTTPS
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++){
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + ':' + str.length;
}
function parseCSV(t, warns){
  t = t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = t.split('\n', 1)[0];
  const D = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0]; // Excel VN hay lưu dấu ;
  const rows = []; let r = [], f = '', q = false;
  for (let i = 0; i < t.length; i++){
    const c = t[i];
    if (q){
      if (c === '"' && t[i+1] === '"'){ f += '"'; i++; }
      else if (c === '"') q = false;
      else f += c;
    } else if (c === '"') q = true;
    else if (c === D) { r.push(f); f = ''; }
    else if (c === '\n') { r.push(f); rows.push(r); r = []; f = ''; }
    else f += c;
  }
  if (f || r.length){ r.push(f); rows.push(r); }
  if (q) warns.push('Tệp CSV có dấu nháy kép (") không được đóng, các dòng phía sau có thể bị gộp vào một ô.');
  const h = rows.shift().map(x => { const t = x.trim(); return REQ.find(r => r.toLowerCase() === t.toLowerCase()) || t; });
  const miss = REQ.filter(x => !h.includes(x));
  if (miss.length) throw Error('Thiếu cột: ' + miss.join(', '));
  const body = rows.filter(x => x.some(v => v.trim()));
  const badCols = []; body.forEach((x, i) => { if (x.length !== h.length) badCols.push(i + 2); });
  if (badCols.length) warns.push('Số cột khác dòng tiêu đề ở ' + badCols.length + ' hàng (ví dụ hàng ' + badCols.slice(0, 5).join(', ') + ').');
  return body.map(x => Object.fromEntries(h.map((k, i) => [k, (x[i] || '').trim()])));
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function shuffle(a){ for (let i = a.length-1; i > 0; i--){ const j = Math.floor(Math.random()*(i+1)); [a[i],a[j]] = [a[j],a[i]]; } return a; }
function fmt(s){                              // escape, bảo vệ công thức, bảng markdown, **đậm**, `code`, <br>
  let t = esc(s);
  const maths = [];
  const hold = m => { maths.push(m); return '\uE000' + (maths.length - 1) + '\uE001'; };
  t = t.replace(/\$\$[\s\S]+?\$\$/g, hold)
       .replace(/\\\[[\s\S]+?\\\]/g, hold)
       .replace(/\\\([\s\S]+?\\\)/g, hold)
       .replace(/\\\$/g, '\uE002')                      // \$ là ký hiệu đô la thường
       .replace(/\$(?:\\.|[^$\\\n])+\$/g, hold)
       .replace(/&lt;br\s*\/?&gt;/gi, '<br>');
  const inl = x => x.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const PIPE = '\uE003';
  const cells = l => l.trim().replace(/\\\|/g, PIPE).replace(/^\||\|$/g, '').split('|').map(c => c.trim().split(PIPE).join('|'));
  const isRow = l => /^\s*\|/.test(l);
  const isSep = l => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l);
  const lines = t.split('\n');
  let out = '', i = 0;
  while (i < lines.length){
    if (isRow(lines[i]) && i + 1 < lines.length && isSep(lines[i+1])){
      const head = cells(lines[i]);
      const al = cells(lines[i+1]).map(c => c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left');
      const td = (tag, c, k) => '<' + tag + ' style="text-align:' + (al[k] || 'left') + '">' + inl(c) + '</' + tag + '>';
      let h = '<div class="tbl"><table><thead><tr>' + head.map((c, k) => td('th', c, k)).join('') + '</tr></thead><tbody>';
      i += 2;
      while (i < lines.length && isRow(lines[i])){
        h += '<tr>' + cells(lines[i]).map((c, k) => td('td', c, k)).join('') + '</tr>'; i++;
      }
      out += h + '</tbody></table></div>';
    } else { out += inl(lines[i]) + (i < lines.length - 1 ? '\n' : ''); i++; }
  }
  return out
    .replace(/\uE000(\d+)\uE001/g, (_, k) => maths[+k].replace(/\uE002/g, () => '\\$'))
    .replace(/\uE002/g, () => '<span class="dollar">$</span>');
}
const norm = v => {
  const c = String(v).trim().toUpperCase().replace(/^(ANSWER|ĐÁP ÁN)[_\s:-]*/, '').charAt(0);
  return c && '1234'.includes(c) ? LET[+c - 1] : c;
};
const rightOf = id => norm(Q[id].correct_answer);
const topicOf = x => x.topic || 'Không có chủ đề';

/* ---------- Lưu trữ ---------- */
const skey = () => KEY + ':' + lesson.id;      // mỗi bài học có kho tiến độ riêng
function loadSaved(k){ try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function save(){
  try { localStorage.setItem(skey(), JSON.stringify(S)); saveMeta(); } catch {}
}
function saveMeta(){                             // số liệu tóm tắt để hiện trên thẻ bài học ở trang chủ
  let ok = 0, bad = 0;
  data.forEach(x => { const a = S.answers[x._k]; if (a && a.checked){ if (a.sel === norm(x.correct_answer)) ok++; else bad++; } });
  localStorage.setItem(META + ':' + lesson.id, JSON.stringify({ total: data.length, ok, bad }));
}
/* Mỗi câu hỏi có mã hash riêng = hash(câu hỏi + chủ đề + 4 đáp án). Trạng thái trả lời lưu theo mã này. */
function qKey(x){ return hashText([x.question, x.topic, x.answer_A, x.answer_B, x.answer_C, x.answer_D].join('\u0001')); }
function assignKeys(){                          // câu giống hệt nhau được thêm hậu tố #2, #3...
  const seen = {}; Q = {};
  data.forEach(x => { const h = qKey(x); seen[h] = (seen[h] || 0) + 1; x._k = seen[h] > 1 ? h + '#' + seen[h] : h; Q[x._k] = x; });
}
function cleanAnswer(a){ return a && LET.includes(a.sel) ? { sel: a.sel, checked: !!a.checked } : null; }
function freshState(){ return { v: 3, mode: 'random', filter: 'all', order: [], pos: 0, answers: {}, keys: [] }; }
function sync(){                                // đối chiếu tiến độ đã lưu với bài học hiện tại theo mã hash
  const all = data.map(x => x._k), allSet = new Set(all), prev = S.keys || [], prevSet = new Set(prev);
  const first = !prev.length;
  const added = first ? 0 : all.filter(k => !prevSet.has(k)).length;
  const removed = first ? 0 : prev.filter(k => !allSet.has(k)).length;
  let dropped = 0;
  Object.keys(S.answers).forEach(k => {         // câu bị xóa/sửa thì xóa trạng thái; câu trùng hash thì giữ nguyên
    const a = cleanAnswer(S.answers[k]);
    if (!allSet.has(k) || !a){ delete S.answers[k]; dropped++; } else S.answers[k] = a;
  });
  const prevKey = S.order[S.pos];
  const want = all.filter(k => S.filter === 'all' || topicOf(Q[k]) === S.filter), wantSet = new Set(want);
  if (S.mode === 'seq') S.order = want;
  else {
    const kept = [...new Set(S.order)].filter(k => wantSet.has(k)), keptSet = new Set(kept);
    S.order = kept.concat(shuffle(want.filter(k => !keptSet.has(k))));
  }
  const i = S.order.indexOf(prevKey);
  S.pos = i >= 0 ? i : Math.max(0, Math.min(S.pos, S.order.length));
  S.keys = all;
  return { first, added, removed, dropped };
}
function showNotice(msg){
  const el = $('noticeText'), n = $('notice'), cur = n.classList.contains('hidden') ? [] : el.textContent.split('\n');
  if (cur.includes(msg)) return;
  el.textContent = cur.concat(msg).join('\n');
  n.classList.remove('hidden');
}
function clearNotice(){ $('notice').classList.add('hidden'); $('noticeText').textContent = ''; }
window.onKatexFail = () => {
  showNotice('Không tải được KaTeX (cần Internet), công thức sẽ hiện dạng văn bản.');
};

/* ---------- Trạng thái câu hỏi ---------- */
function stateOf(id){
  const a = S.answers[id];
  if (!a || !a.checked) return 'todo';
  return a.sel === rightOf(id) ? 'ok' : 'bad';
}
function counts(){
  const c = { todo: 0, ok: 0, bad: 0 };
  S.order.forEach(id => c[stateOf(id)]++);
  return c;
}
function buildOrder(){
  let ids = data.filter(x => S.filter === 'all' || topicOf(x) === S.filter).map(x => x._k);
  if (S.mode === 'random') shuffle(ids);
  S.order = ids; S.pos = 0;
}

/* ---------- Render ---------- */
function renderStats(){
  const c = counts(), total = S.order.length, done = c.ok + c.bad;
  $('nTodo').textContent = c.todo; $('nOk').textContent = c.ok; $('nBad').textContent = c.bad;
  $('score').textContent = 'Đúng ' + c.ok + '/' + done + ' câu đã làm';
  $('bar').style.width = (total ? done / total * 100 : 0) + '%';
  $('sub').textContent = 'Đã làm ' + done + '/' + total + ' câu';
}
function renderPalette(){
  const grid = $('grid'); let html = '', shown = 0;
  S.order.forEach((id, i) => {
    const st = stateOf(id);
    if (palFilter !== 'all' && palFilter !== st) return;
    shown++;
    html += '<button class="cell ' + st + (i === S.pos ? ' cur' : '') + '" data-i="' + i + '" title="' +
      esc(Q[id].question.slice(0, 80)) + '" aria-label="Câu ' + (i+1) + '">' + (i+1) + '</button>';
  });
  grid.innerHTML = html;
  $('gridEmpty').classList.toggle('hidden', shown > 0);
  const cur = grid.querySelector('.cur'), pn = $('panel');   // chỉ cuộn trong bảng, không làm trang nhảy
  if (cur && pn.scrollHeight > pn.clientHeight){
    const pr = pn.getBoundingClientRect(), cr = cur.getBoundingClientRect();
    if (cr.top < pr.top) pn.scrollTop -= pr.top - cr.top + 8;
    else if (cr.bottom > pr.bottom) pn.scrollTop += cr.bottom - pr.bottom + 8;
  }
}
function renderQuestion(){
  const total = S.order.length;
  if (!total){ $('qcard').classList.add('hidden'); $('summary').classList.add('hidden');
    $('counter').textContent = 'Không có câu hỏi'; return; }
  if (S.pos >= total){ renderSummary(); return; }

  $('summary').classList.add('hidden'); $('qcard').classList.remove('hidden');
  const id = S.order[S.pos], x = Q[id], a = S.answers[id] || {}, right = rightOf(id), done = !!a.checked;
  $('counter').textContent = 'Câu ' + (S.pos + 1) + ' / ' + total;
  $('topic').textContent = topicOf(x);
  $('question').innerHTML = fmt(x.question) || '<span class="muted">(Câu hỏi trống)</span>';
  $('answers').innerHTML = LET.filter(l => x['answer_' + l]).map(l => {
    let cls = 'answer';
    if (done){ if (l === right) cls += ' correct'; else if (l === a.sel) cls += ' wrong'; }
    else if (a.sel === l) cls += ' selected';
    return '<button class="' + cls + '" data-l="' + l + '"' + (done ? ' disabled' : '') + '><span class="letter">' + l +
      '</span><span class="txt">' + fmt(x['answer_' + l]) + '</span></button>';
  }).join('');

  $('warn').classList.toggle('hidden', !!(LET.includes(right) && x['answer_' + right]));
  const fb = $('feedback');
  if (done){
    const ok = a.sel === right;
    fb.className = 'feedback ' + (ok ? 'ok' : 'bad');
    fb.innerHTML = '<b class="res">' + (ok ? 'Chính xác' : 'Chưa đúng, đáp án đúng là ' + esc(right)) + '</b>' +
      (x.reason ? 'Giải thích: ' + fmt(x.reason) : '');
  } else fb.className = 'feedback hidden';

  $('check').classList.toggle('hidden', done);
  $('skip').classList.toggle('hidden', done);
  $('next').classList.toggle('hidden', !done);
  $('prev').disabled = S.pos === 0;
  typeset();
}
function typeset(){
  if (!window.renderMathInElement || !S || $('qcard').classList.contains('hidden')) return;
  renderMathInElement($('qcard'), {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '\\[', right: '\\]', display: true },
      { left: '\\(', right: '\\)', display: false },
      { left: '$', right: '$', display: false }
    ],
    throwOnError: false
  });
}
function renderSummary(){
  const c = counts(), total = S.order.length, done = c.ok + c.bad;
  $('qcard').classList.add('hidden');
  const s = $('summary'); s.classList.remove('hidden');
  $('counter').textContent = 'Kết quả';
  const pct = done ? Math.round(c.ok / done * 100) : 0;
  s.innerHTML = '<h2>' + (c.todo ? 'Bạn đã đi hết danh sách' : 'Hoàn thành') + '</h2>' +
    '<div class="muted">Đúng ' + c.ok + '/' + done + ' câu đã làm (' + pct + '%)</div>' +
    '<div class="sumgrid"><div><b>' + c.todo + '</b>Chưa làm</div><div><b style="color:var(--ok)">' + c.ok +
    '</b>Đúng</div><div><b style="color:var(--bad)">' + c.bad + '</b>Sai</div></div>' +
    '<div class="actions" style="margin-top:0"><button class="btn" id="sPrev">Xem lại câu cuối</button><div class="grp">' +
    (c.todo ? '<button class="btn primary" id="sTodo">Làm câu chưa làm</button>' : '') +
    (c.bad ? '<button class="btn primary" id="sBad">Làm lại câu sai</button>' : '') +
    '<button class="btn" id="sAll">Làm lại tất cả</button></div></div>';
  $('sPrev').onclick = () => go(total - 1);
  if ($('sTodo')) $('sTodo').onclick = () => goFirst('todo');
  if ($('sBad')) $('sBad').onclick = () => { S.order.forEach(id => { if (stateOf(id) === 'bad') delete S.answers[id]; }); goFirst('todo'); };
  $('sAll').onclick = restart;
}
function render(){ renderStats(); renderPalette(); renderQuestion(); }

/* ---------- Điều hướng & hành động ---------- */
function go(p){ S.pos = Math.max(0, Math.min(p, S.order.length)); save(); render(); closeList(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
function goFirst(st){ const i = S.order.findIndex(id => stateOf(id) === st); go(i < 0 ? 0 : i); }
function curId(){ return S.order[S.pos]; }
function select(l){
  const id = curId(); if (id === undefined) return;
  const a = S.answers[id];
  if (a && a.checked) return;
  S.answers[id] = { sel: l, checked: false };
  save(); renderQuestion();
}
function check(){
  const id = curId(), a = S.answers[id];
  if (!a || !a.sel) return alert('Hãy chọn một đáp án.');
  a.checked = true; save(); render();
}
function restart(){
  const n = S.order.filter(id => S.answers[id]).length;
  if (n && !confirm('Xóa tiến độ của ' + S.order.length + ' câu đang hiển thị và làm lại?')) return;
  S.order.forEach(id => delete S.answers[id]);
  buildOrder(); save(); render();
}
function openList(){ $('panel').classList.add('open'); $('overlay').classList.add('show'); }
function closeList(){ $('panel').classList.remove('open'); $('overlay').classList.remove('show'); }

/* ---------- Sự kiện ---------- */
$('answers').onclick = e => { const b = e.target.closest('.answer'); if (b){ select(b.dataset.l); } };
$('check').onclick = check;
$('next').onclick = () => go(S.pos + 1);
$('skip').onclick = () => go(S.pos + 1);
$('prev').onclick = () => go(S.pos - 1);
$('grid').onclick = e => { const b = e.target.closest('.cell'); if (b) go(+b.dataset.i); };
$('chips').onclick = e => {
  const b = e.target.closest('.chip'); if (!b) return;
  palFilter = b.dataset.f;
  document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === b));
  renderPalette();
};
$('restart').onclick = restart;
$('mode').onchange = () => { S.mode = $('mode').value; buildOrder(); save(); render(); };
$('filter').onchange = () => { S.filter = $('filter').value; buildOrder(); save(); render(); };
$('openList').onclick = openList; $('closeList').onclick = closeList; $('overlay').onclick = closeList;
$('noticeClose').onclick = clearNotice;
document.addEventListener('keydown', e => {
  if (!S || !data.length || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!$('modal').classList.contains('hidden')) return;
  if (e.target.matches('select')) return;
  const k = e.key.toUpperCase();
  if ('ABCD'.includes(k) && k.length === 1) select(k);
  else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON'){
    const id = curId(), a = S.answers[id];
    if (a && a.checked) go(S.pos + 1); else if (a && a.sel) check();
  }
  else if (e.key === 'ArrowRight') go(S.pos + 1);
  else if (e.key === 'ArrowLeft') go(S.pos - 1);
  else if (e.key === 'Escape') closeList();
});

/* ---------- Hộp thoại, xuất/nhập tiến độ ---------- */
function ask(title, bodyHtml, buttons){
  return new Promise(res => {
    $('mTitle').textContent = title; $('mBody').innerHTML = bodyHtml;
    const box = $('mBtns'); box.innerHTML = '';
    const done = v => { $('modal').classList.add('hidden'); document.removeEventListener('keydown', onKey, true); res(v); };
    const onKey = e => { if (e.key === 'Escape'){ e.stopPropagation(); done(null); } };
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || ''); el.textContent = b.label; el.onclick = () => done(b.value);
      box.appendChild(el);
    });
    document.addEventListener('keydown', onKey, true);
    $('modal').classList.remove('hidden');
    const pri = box.querySelector('.primary') || box.lastChild; if (pri) pri.focus();
  });
}
function exportProgress(){
  const answers = {};
  Object.keys(S.answers).forEach(k => { const a = cleanAnswer(S.answers[k]); if (a && Q[k]) answers[k] = a; });
  const n = Object.keys(answers).length;
  const payload = { app: 'quiz-progress', version: 1, lesson: lesson.id, exportedAt: new Date().toISOString(), totalQuestions: data.length, answers };
  const d = new Date(), p = x => String(x).padStart(2, '0');
  const name = 'tien-do-' + lesson.id.replace(/[\\/:*?"<>|\s]+/g, '_') + '-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  showNotice('Đã xuất ' + n + ' câu đã trả lời ra file ' + name + '.');
}
async function importProgress(file){
  let obj;
  try { obj = JSON.parse(await file.text()); } catch { return showNotice('File "' + file.name + '" không phải JSON hợp lệ.'); }
  if (!obj || obj.app !== 'quiz-progress' || !obj.answers || typeof obj.answers !== 'object')
    return showNotice('File "' + file.name + '" không phải file tiến độ do trang này xuất ra.');
  const incoming = {}; let match = 0, skip = 0;
  Object.keys(obj.answers).forEach(k => {
    const a = cleanAnswer(obj.answers[k]);
    if (a && Q[k]){ incoming[k] = a; match++; } else skip++;
  });
  if (!match) return showNotice('Không có câu nào trong file "' + file.name + '" khớp với bài học hiện tại (' + skip + ' câu bị bỏ qua).');
  const have = Object.keys(S.answers).length;
  const info = '<p>File <b>' + esc(file.name) + '</b> có ' + (match + skip) + ' câu đã trả lời: <b>' + match +
    '</b> câu khớp với bài học hiện tại' + (skip ? ', ' + skip + ' câu không khớp sẽ bị bỏ qua' : '') + '.</p>' + (obj.lesson && obj.lesson !== lesson.id ? '<p class="muted">Lưu ý: file này được xuất từ bài "' + esc(obj.lesson) + '".</p>' : '');
  let mode;
  if (have){
    mode = await ask('Nhập tiến độ', info +
      '<p>Hiện đang có <b>' + have + '</b> câu đã trả lời. <b>Bạn có muốn xóa lịch sử trả lời hiện tại trước khi nhập không?</b></p>' +
      '<p class="muted">Giữ và gộp: câu trùng lấy theo file, các câu khác giữ nguyên.</p>',
      [{ label: 'Hủy', value: null }, { label: 'Giữ và gộp', value: 'merge' }, { label: 'Xóa rồi nhập', value: 'replace', cls: 'primary' }]);
  } else {
    mode = await ask('Nhập tiến độ', info, [{ label: 'Hủy', value: null }, { label: 'Nhập', value: 'replace', cls: 'primary' }]);
  }
  if (!mode || !S) return;
  if (mode === 'replace') S.answers = incoming; else Object.assign(S.answers, incoming);
  save(); render(); closeList();
  showNotice('Đã nhập ' + match + ' câu trả lời (' + (mode === 'replace' ? 'đã xóa lịch sử cũ' : 'gộp với lịch sử cũ') + ').');
}
$('exportBtn').onclick = exportProgress;
$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importProgress(f); };

/* ---------- Giao diện sáng/tối (không bị reset khi data.csv đổi) ---------- */
function setTheme(t){
  document.documentElement.dataset.theme = t;
  $('theme').textContent = t === 'dark' ? 'Sáng' : 'Tối';
  try { localStorage.setItem(TKEY, t); } catch {}
}
let t0 = null; try { t0 = localStorage.getItem(TKEY); } catch {}
setTheme(t0 || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
$('theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

/* ---------- Thư viện bài học: quét thư mục, mỗi .json là một bài ---------- */
const pick = (o, ks) => { for (const k of ks){ if (o && o[k] != null && String(o[k]).trim() !== '') return String(o[k]).trim(); } return ''; };
async function dirListing(base){                // đọc trang liệt kê thư mục của server (python http.server, nginx, Apache...)
  const names = [];
  const r = await fetch(base, { cache: 'no-store' });
  if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) return names;
  const html = await r.text(), re = /href\s*=\s*["']([^"']+)["']/gi; let m;
  while ((m = re.exec(html))){
    try {
      const u = new URL(m[1].replace(/&amp;/g, '&'), r.url);
      if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) continue;
      const rel = decodeURIComponent(u.pathname.slice(base.pathname.length));
      if (rel && !rel.includes('/') && /\.json$/i.test(rel)) names.push(rel);
    } catch {}
  }
  return names;
}
async function scanLessons(){
  const base = new URL(DATA_DIR + '/', location.href), MAN = ['lessons.json', 'index.json', 'manifest.json'];
  const files = new Set(), warns = [];
  try { (await dirListing(base)).forEach(f => files.add(f)); } catch {}
  for (const m of MAN){                         // dự phòng: tệp danh sách cho server không liệt kê được thư mục
    try {
      const r = await fetch(new URL(m, base), { cache: 'no-store' });
      if (!r.ok) continue;
      const j = await r.json(), arr = Array.isArray(j) ? j : (j.files || j.lessons || []);
      arr.forEach(f => { if (typeof f === 'string') files.add(f); });
    } catch {}
  }
  MAN.forEach(m => files.delete(m));
  const list = [...files].filter(f => /\.json$/i.test(f) && !f.split('/').includes('..'));
  const res = await Promise.allSettled(list.map(async f => {
    const url = new URL(f, base), r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw Error('HTTP ' + r.status);
    const j = await r.json(), csv = pick(j, ['csv', 'csv_path', 'csvPath', 'file', 'data']);
    if (!csv) throw Error('thiếu trường "csv"');
    const cover = pick(j, ['cover', 'image', 'thumbnail', 'anh_bia', 'cover_image']), id = f.replace(/\.json$/i, '');
    const ord = pick(j, ['order', 'thu_tu']);
    return { id, file: f, title: pick(j, ['title', 'name', 'ten']) || id, summary: pick(j, ['summary', 'description', 'tom_tat', 'tomtat']),
      csvUrl: new URL(csv, url).href, coverUrl: cover ? new URL(cover, url).href : '', order: ord !== '' && !isNaN(+ord) ? +ord : null };
  }));
  const out = [];
  res.forEach((r, i) => { if (r.status === 'fulfilled') out.push(r.value); else warns.push('Bỏ qua ' + list[i] + ': ' + (r.reason && r.reason.message || r.reason)); });
  out.sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.title.localeCompare(b.title, 'vi'));
  return { lessons: out, warns };
}
function startScan(){ ready = scanLessons().then(r => { lessons = r.lessons; libWarns = r.warns; }); return ready; }

const metaOf = id => { try { return JSON.parse(localStorage.getItem(META + ':' + id)); } catch { return null; } };
const hue = str => { let h = 0; for (const c of str) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
function renderHome(){
  const qy = $('search').value.trim().toLowerCase(), msg = $('homeMsg');
  const items = lessons.filter(l => !qy || (l.title + ' ' + l.summary).toLowerCase().includes(qy));
  $('sub').textContent = lessons.length + ' bài học';
  $('lessons').innerHTML = items.map(l => {
    const m = metaOf(l.id), done = m ? m.ok + m.bad : 0, pct = m && m.total ? done / m.total * 100 : 0;
    const prog = m ? '<div class="progress"><i style="width:' + pct + '%"></i></div>Đã làm ' + done + '/' + m.total + ', đúng ' + m.ok : 'Chưa học';
    return '<a class="lesson" href="#bai=' + encodeURIComponent(l.id) + '">' +
      '<div class="cover" style="--h:' + hue(l.title) + '"><span>' + esc(([...l.title][0] || '?').toUpperCase()) + '</span>' +
      (l.coverUrl ? '<img loading="lazy" alt="" src="' + esc(l.coverUrl) + '">' : '') + '</div>' +
      '<div class="lbody"><h3>' + esc(l.title) + '</h3>' + (l.summary ? '<p class="sum">' + esc(l.summary) + '</p>' : '') +
      '<div class="lprog">' + prog + '</div></div></a>';
  }).join('');
  $('lessons').querySelectorAll('.cover img').forEach(i => { i.onerror = () => i.remove(); });
  if (!lessons.length){
    msg.innerHTML = '<h2>Chưa tìm thấy bài học nào trong thư mục <code>' + esc(DATA_DIR) + '/</code></h2>' +
      '<p>Mỗi bài học là một tệp .json, ví dụ <code>' + esc(DATA_DIR) + '/bai-1.json</code>:</p>' +
      '<pre>{\n  "title": "Tên tài liệu",\n  "summary": "Tóm tắt ngắn",\n  "cover": "bai-1.png",\n  "csv": "bai-1.csv"\n}</pre>' +
      '<p class="muted">Đường dẫn tính từ vị trí tệp .json. Nếu server không liệt kê được thư mục, tạo thêm <code>' + esc(DATA_DIR) +
      '/lessons.json</code> chứa danh sách tên tệp: <code>["bai-1.json", "bai-2.json"]</code>. Cần chạy bằng local server, ví dụ <code>python -m http.server</code>.</p>';
    msg.classList.remove('hidden');
  } else if (!items.length){ msg.innerHTML = 'Không có bài học nào khớp với từ khóa.'; msg.classList.remove('hidden'); }
  else msg.classList.add('hidden');
}
function showHome(){
  openTok++; S = null; lesson = null; data = []; Q = {};
  document.body.classList.add('home'); closeList();
  $('quiz').classList.add('hidden'); $('loading').classList.add('hidden'); $('home').classList.remove('hidden');
  $('title').textContent = 'Thư viện bài học'; document.title = 'Thư viện bài học';
  clearNotice(); libWarns.forEach(showNotice);
  renderHome();
}
async function openLesson(id){
  const tok = ++openTok;
  await ready; if (tok !== openTok) return;
  const l = lessons.find(x => x.id === id);
  document.body.classList.remove('home'); closeList(); clearNotice();
  $('home').classList.add('hidden'); $('quiz').classList.add('hidden');
  const box = $('loading'); box.classList.remove('hidden');
  const fail = msg => { $('sub').textContent = 'Lỗi'; box.innerHTML = '<h2>Không thể mở bài học</h2><p>' + esc(msg) +
    '</p><p><a class="btn" href="#">Về thư viện</a></p>'; };
  if (!l){ S = null; lesson = null; return fail('Không tìm thấy bài học "' + id + '".'); }
  S = null; data = []; Q = {}; lesson = l;
  $('title').textContent = l.title; document.title = l.title + ' - Ôn tập trắc nghiệm'; $('sub').textContent = 'Đang tải...';
  box.textContent = 'Đang tải ' + l.title + '...';
  try {
    const r = await fetch(l.csvUrl, { cache: 'no-store' });
    if (!r.ok) throw Error('Không tìm thấy tệp CSV: ' + l.csvUrl);
    const text = await r.text(); if (tok !== openTok) return;
    const warns = [];
    if (text.includes('\uFFFD')) warns.push('Tệp CSV có ký tự lỗi (�), hãy lưu file với mã hóa UTF-8.');
    const rows = parseCSV(text, warns);
    if (!rows.length) throw Error('Tệp CSV không có câu hỏi nào.');
    data = rows; assignKeys();

    const saved = loadSaved(skey());
    if (saved && saved.v === 3 && saved.answers && typeof saved.answers === 'object' && Array.isArray(saved.order)) S = Object.assign(freshState(), saved);
    else {                                       // lần đầu mở bài: nhận lại đáp án khớp hash từ kho cũ (bản một tệp data.csv)
      S = freshState();
      const lg = loadSaved(LEGACY);
      if (lg && lg.answers && typeof lg.answers === 'object'){ S.answers = lg.answers; S.mode = lg.mode === 'seq' ? 'seq' : 'random'; S.filter = lg.filter || 'all'; }
    }
    const topics = [...new Set(data.map(topicOf))];
    if (S.filter !== 'all' && !topics.includes(S.filter)) S.filter = 'all';
    if (S.mode !== 'seq') S.mode = 'random';
    const sy = sync();
    $('filter').innerHTML = '<option value="all">Tất cả</option>' + topics.map(x => '<option value="' + esc(x) + '">' + esc(x) + '</option>').join('');
    $('filter').value = S.filter; $('mode').value = S.mode;
    palFilter = 'all'; document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.f === 'all'));
    save();

    box.classList.add('hidden'); $('quiz').classList.remove('hidden');
    render(); window.scrollTo(0, 0);

    const list = arr => arr.slice(0, 5).map(n => n + 2).join(', ') + (arr.length > 5 ? '...' : '');
    const noAns = [], noQ = [], few = [];
    data.forEach((x, i) => {
      const a = norm(x.correct_answer);
      if (!LET.includes(a) || !x['answer_' + a]) noAns.push(i);
      if (!x.question) noQ.push(i);
      if (LET.filter(k => x['answer_' + k]).length < 2) few.push(i);
    });
    if (noAns.length) warns.push(noAns.length + ' câu thiếu đáp án đúng hợp lệ (hàng ' + list(noAns) + ').');
    if (noQ.length) warns.push(noQ.length + ' câu có nội dung câu hỏi trống (hàng ' + list(noQ) + ').');
    if (few.length) warns.push(few.length + ' câu có dưới 2 đáp án (hàng ' + list(few) + ').');
    if (!sy.first && (sy.added || sy.removed || sy.dropped))
      showNotice('Đã đồng bộ với tệp CSV: thêm ' + sy.added + ' câu mới, bỏ ' + sy.removed + ' câu đã xóa/sửa (xóa ' + sy.dropped +
        ' trạng thái trả lời tương ứng). Các câu giữ nguyên nội dung vẫn giữ trạng thái đã trả lời.');
    warns.forEach(showNotice);
    if (window._kf) window.onKatexFail();
  } catch (e){ if (tok === openTok){ S = null; fail(e.message); } }
}

/* ---------- Điều hướng bằng hash: #bai=<mã bài> ---------- */
async function route(){
  await ready;
  const m = location.hash.match(/^#bai=(.+)$/);
  if (m) openLesson(decodeURIComponent(m[1])); else showHome();
}
window.addEventListener('hashchange', route);
$('search').oninput = renderHome;
$('rescan').onclick = async () => {
  const b = $('rescan'); b.disabled = true;
  await startScan(); b.disabled = false;
  if (!lesson) showHome();
};
startScan().then(route);
