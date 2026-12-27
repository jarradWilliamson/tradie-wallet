// Tradie Wallet v2. Everything stays in this browser: ticket details and files live in IndexedDB.
const $ = i => document.getElementById(i), esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
// key, name used on files, words to look for in a recruiter's list or a file name, how long it usually lasts
const TYPES = [
  ['elec', 'Electrical Licence', /electric\w*\s*(worker'?s?\s*)?(licen[cs]e|lic\b)|a.?grade|licen[cs]ed? electrician/i],
  ['driver', 'Drivers Licence', /driv\w*'?s?\s*(licen[cs]e|lic\b)|\bC.?class\b/i],
  ['white', 'White Card', /white\s*card|construction induction|CPC(CWHS|WHS|COHS)/i],
  ['hrw', 'High Risk Work Licence', /high.?risk|\bHRWL?\b|\bEWP\b|elevat\w* work|boom.?(lift|type)/i],
  ['lvrcpr', 'LVR and CPR', /\bLVR\b.*\bCPR\b|\bCPR\b.*\bLVR\b/i, 'LVR and CPR usually need redoing every 12 months.'],
  ['lvr', 'Low Voltage Rescue', /\bLVR\b|low.?voltage.?rescue|UETDRMP/i, 'Usually needs redoing every 12 months.'],
  ['cpr', 'CPR', /\bCPR\b|HLTAID0?09|resus/i, 'Usually needs redoing every 12 months.'],
  ['first', 'First Aid', /first.?aid|HLTAID0?11|HLTAID0?03/i, 'Usually lasts 3 years, with CPR every 12 months.'],
  ['height', 'Working at Heights', /heights?\b|\bWAH\b|RIIWHS204/i],
  ['confined', 'Confined Space', /confined|RIIWHS202/i],
  ['gas', 'Gas Test Atmospheres', /gas.?test|test.?gas|atmospher|MSMWHS217/i],
  ['fire', 'Fire Attack', /fire.?(attack|exting|warden|fight|safety)|extinguisher/i],
  ['eeha', 'EEHA Hazardous Areas', /\bEEHA\b|hazardous.?area|UEE42/i],
  ['c3', 'Cert III Electrotechnology', /electrotech|cert\w*\.?\s*(iii|3)\b|trade (cert|qual)|UEE308/i],
  ['c4', 'Cert IV Instrumentation', /instrument|UEE404/i],
  ['fork', 'Forklift Licence', /fork.?lift/i], ['dog', 'Dogging', /dogging|dogman/i], ['rig', 'Rigging', /rigging|rigger/i], ['scaf', 'Scaffolding', /scaffold/i],
  ['police', 'Police Clearance', /police|criminal|national.?check/i],
  ['birth', 'Birth Certificate', /birth.?cert/i], ['citizen', 'Citizenship Certificate', /citizenship/i],
  ['rtw', 'Right to Work', /right.?to.?work|passport|\bvisa\b|work.?rights/i],
  ['med', 'Medical', /medical|fit.?(for|to).?work|drug|audio/i], ['ind', 'Site Induction', /induction/i], ['res', 'Resume', /resume|r[ée]sum[ée]|\bCV\b/i],
  ['other', 'Other', /$^/]];
const TY = Object.fromEntries(TYPES.map(t => [t[0], t]));
const guessType = s => (TYPES.find(t => t[2].test(String(s).replace(/[_-]+/g, ' '))) || TY.other)[0];

/* storage */
let dbp; const db = () => dbp ||= new Promise((y, n) => { const r = indexedDB.open('tradieWallet2', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => y(r.result); r.onerror = () => n(r.error); });
const tx = async (m, f) => { const d = await db(); return new Promise((y, n) => { const t = d.transaction('kv', m), q = f(t.objectStore('kv')); t.oncomplete = () => y(q && q.result); t.onerror = t.onabort = () => n(t.error); }); };
const get = k => tx('readonly', s => s.get(k)), put = (k, v) => tx('readwrite', s => s.put(v, k)), rm = k => tx('readwrite', s => { s.delete('th' + k); return s.delete(k); });
let S = { me: { name: '', phone: '', email: '', role: '' }, tickets: [], backup: 0 }, filter = 'all', urls = {};
const save = () => put('state', S);
const putFile = async (blob, name) => { const id = 'f' + uid(); await put(id, { type: blob.type, name, buf: await blob.arrayBuffer() }); return id; }; // buffers, because some iPhones lose stored blobs
const getBlob = async id => { const f = await get(id); return f && new Blob([f.buf], { type: f.type }); };
const urlOf = async id => urls[id] ||= URL.createObjectURL(await getBlob(id));

/* pictures of PDFs: page one is kept for the list, the rest are drawn when a ticket is opened */
let pjs; const pdfjs = () => pjs ||= import('./pdfview.js').then(m => { m.GlobalWorkerOptions.workerSrc = new URL('pdfview.worker.js', location.href).href; return m; }).catch(e => { pjs = null; throw e; });
async function pdfPages(id, width, max, each) { const f = await get(id); if (!f) return 0; const L = await pdfjs(), task = L.getDocument({ data: new Uint8Array(f.buf.slice(0)), isEvalSupported: false }), doc = await task.promise, n = Math.min(max, doc.numPages);
  try { for (let i = 1; i <= n; i++) { const p = await doc.getPage(i), v = p.getViewport({ scale: 1 }), vp = p.getViewport({ scale: width / v.width }), c = canvas(Math.round(vp.width), Math.round(vp.height)); await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; await each(await new Promise(r => c.toBlob(r, 'image/jpeg', .85)), i, doc.numPages); c.width = c.height = 0; } } finally { task.destroy(); } return n; }
const thumbs = {}; const thumb = id => thumbs[id] ||= (async () => { const k = 'th' + id, h = await get(k); if (h) return h.none ? '' : URL.createObjectURL(new Blob([h.buf], { type: 'image/jpeg' })); let u = ''; try { await pdfPages(id, 500, 1, async b => { await put(k, { buf: await b.arrayBuffer() }); u = URL.createObjectURL(b); }); } catch (e) { if (e && e.name === 'PasswordException') await put(k, { none: 1 }); else delete thumbs[id]; } return u; })();

/* dates */
const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }, day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const left = t => t.expiry ? Math.round((day(t.expiry) - today()) / 864e5) : null, nice = s => s ? day(s).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
// some papers never run out, so they shouldn't ask for dates. Can be switched either way on any ticket.
const kindOf = t => t.type === 'rtw' || t.type === 'other' ? ['birth', 'citizen'].find(k => TY[k][2].test(t.name)) || t.type : t.type;
const isID = t => ['birth', 'citizen', 'rtw'].includes(kindOf(t)); // identity papers only go in a pack when asked for
const undated = t => !t.expiry && (t.never ?? ['birth', 'citizen', 'res'].includes(kindOf(t)));
const ago = s => { const a = day(s), b = today(), d = Math.round((b - a) / 864e5); if (d < 0) return ''; if (d < 31) return d ? `${d} day${d === 1 ? '' : 's'} ago` : 'today'; const m = Math.max(1, (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() - (b.getDate() < a.getDate() ? 1 : 0)), y = Math.floor(m / 12), r = m % 12, w = (n, u) => n ? `${n} ${u}${n === 1 ? '' : 's'}` : ''; return [w(y, 'year'), w(r, 'month')].filter(Boolean).join(' ') + ' ago'; };
const stat = t => { const d = left(t); return undated(t) ? ['', kindOf(t) === 'res' ? 'No dates needed' : 'Doesn\'t expire'] : d === null ? t.issue ? ['', [`Issued ${nice(t.issue)}`, ago(t.issue)].filter(Boolean).join(', ')] : ['', t.guess ? 'Dates to check' : 'Add the issue date'] : d < 0 ? ['bad', `Expired ${nice(t.expiry)}`] : d <= 90 ? ['warn', d ? `Expires in ${d} day${d === 1 ? '' : 's'}` : 'Expires today'] : ['ok', `Good to ${nice(t.expiry)}`]; };
const safe = s => String(s).replace(/&/g, 'and').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();
const base = t => safe([S.me.name, t.name, t.expiry ? 'exp ' + nice(t.expiry) : ''].filter(Boolean).join(' - '));

/* home */
async function home() {
  const q = $('q').value.toLowerCase(), all = [...S.tickets].sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999')), l = all.filter(t => { const d = left(t); return (!q || (t.name + ' ' + t.num + ' ' + t.issuer).toLowerCase().includes(q)) && (filter === 'all' || d !== null && (filter === 'gone' ? d < 0 : d >= 0 && d <= 90)); });
  const soon = all.filter(t => { const d = left(t); return d !== null && d >= 0 && d <= 90; }).length, gone = all.filter(t => left(t) < 0 && left(t) !== null).length;
  $('sum').textContent = all.length ? `${all.length} ticket${all.length === 1 ? '' : 's'}${gone ? `, ${gone} expired` : ''}${soon ? `, ${soon} expiring in the next 90 days` : ''}${gone || soon ? '' : ', nothing running out in the next 90 days'}.` : 'Your tickets, ready to send.';
  $('none').hidden = !!all.length; $('filt').hidden = !all.length; $('bPack').disabled = !all.length;
  $('list').innerHTML = l.map(t => { const [c, w] = stat(t), f = t.files[0]; return `<li><button data-id="${t.id}"><span class="th" data-t="${f ? f.id : ''}">${!f ? 'No file' : f.kind === 'pdf' ? 'PDF' : ''}</span><span><b>${esc(t.name)}</b><span class="st ${c}">${w}</span>${t.files.some(f => f.raw) ? '<br><span class="m">Photo needs tidying</span>' : ''}</span></button></li>`; }).join('') || (all.length ? '<li class="m">Nothing here.</li>' : '');
  for (const t of l) { const f = t.files[0]; if (f) { const u = await (f.kind === 'pdf' ? thumb(f.id) : urlOf(f.id)).catch(() => ''), e = document.querySelector(`[data-t="${f.id}"]`); if (e && u) e.innerHTML = `<img src="${u}" alt="">`; } }
  tip(all);
}
let note = '';
function tip(all) {
  const T = $('tip'), old = !S.backup || Date.now() - S.backup > 30 * 864e5; let h = '';
  const raws = all.filter(t => t.files.some(f => f.raw));
  if (note) h = `<p><b class="ok">${esc(note)}</b>${raws.length ? ` ${raws.length} of them ${raws.length > 1 ? 'have' : 'has'} an old photo worth taking again.` : ''}</p><div class="row"><button data-act="ok">OK</button></div>`;
  else if (S.sample) h = '<p><b>These are sample tickets.</b> Have a play, then clear them and add your own.</p><div class="row"><button data-act="clear">Clear the samples</button></div>';
  else if (all.length && !S.me.name) h = '<p><b>Add your name</b> so your files get labelled properly.</p><div class="row"><button data-act="me">Add my name</button></div>';
  else if (all.some(t => t.guess)) { const G = all.filter(t => t.guess); h = `<p><b>${G.length} ticket${G.length > 1 ? 's have' : ' has'} dates to check.</b> The app read them off the PDF${G.length > 1 ? 's' : ''}. They\'re not saved until you say they\'re right.</p><div class="row"><button data-act="dates">Check ${esc(G[0].name)}</button></div>`; }
  else if (raws.length) h = `<p><b>${raws.length} old photo${raws.length > 1 ? 's' : ''} to check.</b> Take each one again, or keep it if it already looks good.</p><div class="row"><button data-act="next">Do the next one: ${esc(raws[0].name)}</button></div>`;
  else if (all.length > 2 && old) h = '<p><b>Keep a backup.</b> Your tickets are only saved on this device.</p><div class="row"><button data-act="backup">Save a backup</button></div>';
  T.innerHTML = h; T.hidden = !h;
}
const open = (t, h) => { $('dt').textContent = t; $('body').innerHTML = h; $('dE').hidden = true; dirty = null; $('dx').textContent = 'Close'; if (!$('dlg').open) $('dlg').showModal(); $('dt').focus({ preventScroll: true }); $('dlg').scrollTop = 0; };
const close = () => { $('dlg').close(); home(); };
let onBody = null, dirty = null; const act = f => onBody = f;

/* a saved ticket: view only. Changing anything goes through Edit */
async function view(t, note) {
  const [c, w] = stat(t), im = t.files.filter(f => f.kind === 'image'), side = f => f.shape === 'page' ? 'Page' : im.filter(x => x.shape !== 'page').indexOf(f) % 2 ? 'Back' : 'Front', D = [['Number', t.num], ['Issued by', t.issuer], ['Issued', nice(t.issue)], ['Expires', nice(t.expiry)]].filter(x => x[1]);
  open(t.name, `${note ? `<p class="ok"><b>${note}</b></p>` : ''}<p class="st ${c}" style="font-size:18px">${w}</p>${t.guess ? `<div class="note">${ask(t.guess)}</div>` : ''}${im.some(f => f.raw) ? '<div class="note"><p id="rw"><b>This is an old photo.</b> If it\'s a photo of a card, take it again and it\'ll come up much better. If it already looks good, keep it.</p><button class="go big" data-a="again">Take it again</button><button class="big" data-a="tidy1" id="t1">Tidy up this one instead</button><button class="big" data-a="keep">Keep it as it is</button></div>' : ''}${im.map(f => `<button class="pic" data-a="big" data-f="${f.id}"><img data-v="${f.id}" alt="${side(f)} of ${esc(t.name)}"><span>${side(f)}. Tap for full screen.</span></button>`).join('')}
  ${t.files.filter(f => f.kind === 'pdf').map(f => `<div id="p${f.id}"><p class="m">Drawing the certificate…</p></div>`).join('')}${t.files.length ? '' : '<p class="bad">No photo or PDF yet. Tap Edit to add one.</p>'}
  ${D.length ? `<dl>${D.map(x => `<dt>${x[0]}</dt><dd>${esc(x[1])}</dd>`).join('')}</dl>` : ''}${t.files.length ? '<div class="row"><button class="go" data-a="send">Send this one</button></div><p id="vm" class="m" aria-live="polite"></p>' : ''}`);
  $('dE').hidden = false; $('dE').onclick = () => edit(t);
  act(async b => { const a = b.dataset.a; if (a === 'big') full(b.querySelector('img').src);
    if (a === 'again') { ed = structuredClone(t); fresh = []; const old = ed.files.filter(f => f.raw), n = ed.files.length; ed.files = ed.files.filter(f => !f.raw); const k = ed.files.length, m = await shoot(); if (ed.files.length > k) { await commit(t); view(ed, 'Saved. The old photo has been replaced.'); } else { fresh = []; if (m) $('rw').textContent = m; } return; }
    if (a === 'dyes') { const { guess, ...r } = structuredClone(t); ed = { ...r, ...guess }; fresh = []; await commit(t); view(ed, 'Dates saved.'); return; }
    if (a === 'dno') { const { guess, ...r } = structuredClone(t); edit(t, { ...r, ...guess }); return; }
    if (a === 'keep') { ed = structuredClone(t); fresh = []; ed.files.forEach(f => { f.raw = false; }); await commit(t); view(ed, 'Kept as it is.'); return; }
    if (a === 'tidy1') { ed = structuredClone(t); const f = ed.files.find(f => f.raw), l = await tidyAll(await getBlob(f.id)); if (!l) return; const add = []; for (const r of l) add.push({ ...f, id: await putFile(r.blob, f.name), shape: r.shape, raw: false }); ed.files.splice(ed.files.indexOf(f), 1, ...add); await commit(t); view(ed, 'Saved.'); return; }
    if (b.dataset.a === 'send') { b.disabled = true; try { const r = await build([t], { one: false }); if (canShare(r.files)) await navigator.share({ files: asFiles(r.files) }); else for (const f of r.files) $('vm').textContent = await give(f); } catch (e) { if (e.name !== 'AbortError') $('vm').textContent = 'That didn\'t work. Try Send a pack instead.'; } b.disabled = false; } });
  for (const f of t.files) { if (f.kind === 'image') { const u = await urlOf(f.id).catch(() => ''), e = document.querySelector(`[data-v="${f.id}"]`); if (e && u) { e.src = u; if (f.raw) { await e.decode().catch(() => { }); if ($('t1') && halves(e.naturalHeight ? px(await bitmap(await getBlob(f.id)), 1200) : canvas(1, 1))) $('rw').innerHTML = '<b>The front and back are joined in one old photo.</b> Taking it again will be much sharper. If you haven\'t got the card on you, tidy this one up and the app will split it into front and back.'; } } continue; }
    const box = $('p' + f.id); let n = 0; try { await pdfPages(f.id, 1300, 12, async (b, i, all) => { if (!box.isConnected) throw 0; if (i === 1) box.innerHTML = ''; n = i; const e = document.createElement('button'); e.className = 'pic'; e.dataset.a = 'big'; e.innerHTML = `<img alt="Page ${i} of ${esc(t.name)}"><span>${all > 1 ? `Page ${i} of ${all}. ` : ''}Tap for full screen.</span>`; e.firstChild.src = URL.createObjectURL(b); box.append(e); }); } catch (e) { if (!n && box.isConnected) box.innerHTML = `<div class="note"><p><b>${esc(f.name)}</b></p><p>${e && e.name === 'PasswordException' ? 'This one needs a password to open, so it can\'t be shown here.' : 'This one can\'t be shown here.'} It\'ll still send fine.</p></div>`; } }
}
// full screen, turned sideways on an upright phone so a card fills the screen
async function full(u) { const i = $('bigI'), fit = () => { const W = innerWidth, H = innerHeight, r = i.naturalWidth / i.naturalHeight, t = r > 1.1 && H > W, a = t ? H : W, b = (t ? W : H) - 16, w = Math.min(a - 24, b * r); i.style.width = w + 'px'; i.style.maxWidth = 'none'; i.style.transform = `translate(-50%,-50%)${t ? ' rotate(90deg)' : ''}`; }; i.src = u; try { await i.decode(); } catch { } $('big').showModal(); fit(); onresize = () => $('big').open && fit(); $('bigB').onclick = () => $('big').close(); }

/* reading dates out of a PDF's own text. Anything unclear is left blank, and nothing is kept until the person says it's right. */
const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
function datesIn(s) { const out = [], add = (m, y, mo, d) => { y = +y; if (y < 100) y += 2000; const t = new Date(y, mo - 1, +d); if (y < 1970 || y > 2070 || t.getMonth() !== mo - 1 || t.getDate() !== +d) return; out.push({ at: m.index, end: m.index + m[0].length, v: iso(t) }); }, M = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*', mo = x => MON.indexOf(x.toLowerCase().slice(0, 3)) + 1;
  for (const m of s.matchAll(/(?<![\d\/.-])(\d{1,2})\s?([\/.-])\s?(\d{1,2})\s?\2\s?(\d{4}|\d{2})(?![\d\/-])/g)) add(m, m[4], +m[3], m[1]);
  for (const m of s.matchAll(/(?<![\d\/.-])(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) add(m, m[1], +m[2], m[3]);
  for (const m of s.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})(?:\\s?(?:st|nd|rd|th))?(?:\\s+day)?(?:\\s+of)?[\\s\\-\\/.,]*${M}[\\s\\-\\/.,]*(\\d{4}|\\d{2})(?!\\d)`, 'gi'))) add(m, m[3], mo(m[2]), m[1]);
  for (const m of s.matchAll(new RegExp(`\\b${M}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)`, 'gi'))) add(m, m[3], mo(m[1]), m[2]);
  return out.sort((a, b) => a.at - b.at); }
const KEYS = [['no', /birth|\bd\.?\s?o\.?\s?b\b|\bborn\b|print|version|\bpaid\b|invoice|receipt|\breview|accredit|registered (?:since|from)|commenc|start date|enrol/gi], ['x', /expir\w*|valid (?:to|until|till|thru|through)|\bvalid\b(?=\W*$)|current (?:to|until)|renew\w*|refresher|due date|next due/gi], ['i', /issue\w*/gi], ['c', /award\w*|complet\w*|attain\w*|assess\w*|conferred|achieved|date of (?:training|attendance|course)|(?:training|course) date|attended/gi], ['d', /\bdated?\b/gi]];
const label = s => { let best = -1, k = ''; for (const [n, r] of KEYS) for (const m of s.matchAll(r)) { const at = m.index + m[0].length, w = n === 'd' ? -1e3 : 0; if (at + w > best || !k) { best = at + w; k = n; } } return k; };
// rows: pieces of text with where they sit on the page, {s,x,w,y,h}, y going down
function readDates(pages) { const got = { x: new Set(), i: new Set(), c: new Set(), d: new Set() }; let bill = false;
  for (const P of pages) { if (P.some(p => /tax invoice|receipt/i.test(p.s))) bill = true; for (const p of P) { const D = datesIn(p.s); let from = 0; for (const [n, d] of D.entries()) { let k = label(p.s.slice(from, d.at).slice(-70)); from = d.end;
      if (!k && !n) { const lft = P.filter(o => o !== p && Math.abs(o.y - p.y) < p.h * .6 && o.x + o.w <= p.x + 2 && !datesIn(o.s).length).sort((a, b) => b.x - a.x)[0]; if (lft && p.x - lft.x - lft.w < p.h * 30) k = label(lft.s.slice(-70)); }
      if (!k) { const over = o => o !== p && Math.min(o.x + o.w, p.x + p.w) - Math.max(o.x, p.x) > -p.h && o.s.length < 45 && !datesIn(o.s).length, up = P.filter(o => over(o) && p.y - o.y > p.h * .5 && p.y - o.y < p.h * 3.2).sort((a, b) => b.y - a.y)[0], dn = P.filter(o => over(o) && o.y - p.y > p.h * .5 && o.y - p.y < p.h * 3.2).sort((a, b) => a.y - b.y)[0], a = up ? label(up.s) : '', b = dn ? label(dn.s) : ''; const G = k => k === 'c' || k === 'd' ? 'i' : k; k = a && b ? G(a) === G(b) ? a === 'i' ? a : b : a === 'd' ? b : b === 'd' ? a : 'no' : a || b; }
      if (got[k]) got[k].add(d.v); } } }
  const one = s => s.size === 1 ? [...s][0] : '', now = iso(today()); let issue = got.i.size ? one(got.i) : got.c.size ? one(got.c) : bill ? '' : one(got.d), expiry = one(got.x); if (issue > now) issue = ''; if (expiry && issue && expiry <= issue) issue = expiry = ''; return { issue, expiry }; }
async function pdfText(id) { const f = await get(id); if (!f) return []; const L = await pdfjs(), task = L.getDocument({ data: new Uint8Array(f.buf.slice(0)), isEvalSupported: false }), out = []; try { const doc = await task.promise; for (let i = 1; i <= Math.min(4, doc.numPages); i++) { const p = await doc.getPage(i), v = p.getViewport({ scale: 1 }), T = (await p.getTextContent()).items.filter(t => t.str && t.str.trim()).map(t => { const [x, y] = v.convertToViewportPoint(t.transform[4], t.transform[5]); return { s: t.str, x, y, w: t.width, h: Math.max(5, Math.hypot(t.transform[2], t.transform[3])) }; }).sort((a, b) => Math.abs(a.y - b.y) > 3 ? a.y - b.y : a.x - b.x), R = [];
      for (const t of T) { const l = R.find(r => Math.abs(r.y - t.y) < Math.max(2.5, t.h * .3) && t.x - r.x - r.w < t.h * 1.1 && t.x - r.x - r.w > -t.h); if (l) { l.s += (t.x - l.x - l.w > t.h * .12 ? ' ' : '') + t.s; l.w = t.x + t.w - l.x; l.h = Math.max(l.h, t.h); } else R.push({ ...t }); } out.push(R); } } finally { task.destroy(); } return out; }
// a suggestion only for the dates that are still blank
async function guessDates(t, id) { const g = readDates(await pdfText(id)), o = {}; if (g.issue && !t.issue && !(t.expiry && t.expiry <= g.issue)) o.issue = g.issue; if (g.expiry && !t.expiry && !(t.issue && g.expiry <= t.issue)) o.expiry = g.expiry; return o.issue || o.expiry ? o : null; }
const ask = g => `<p style="margin:0"><b>${g.issue && g.expiry ? 'Are these dates right?' : 'Is this date right?'}</b> Check ${g.issue && g.expiry ? 'them' : 'it'} against the certificate.</p>${g.issue ? `<p style="margin:8px 0 0">Issued <b>${nice(g.issue)}</b></p>` : ''}${g.expiry ? `<p style="margin:4px 0 0">Expires <b>${nice(g.expiry)}</b></p>` : ''}<div class="row"><button class="go" data-a="dyes">Yes, that's right</button><button data-a="dno">Change ${g.issue && g.expiry ? 'them' : 'it'}</button></div>`;
// quietly look through saved PDFs that are missing a date, once each
let looking = false, more = false; async function look() { if (looking) { more = true; return; } looking = true; let n = 0; try { for (const { id } of [...S.tickets]) { let t = S.tickets.find(x => x.id === id); if (t && undated(t)) { if (t.guess) { delete t.guess; n++; await save(); } continue; } const F = t && !t.looked && !S.sample && (!t.issue || !t.expiry) ? t.files.filter(f => f.kind === 'pdf') : []; if (!F.length) continue; let g = null; for (const f of F) { try { g = await guessDates(t, f.id); } catch (e) { if (!e || e.name !== 'PasswordException' && e.name !== 'InvalidPDFException') throw e; } if (g) break; } t = S.tickets.find(x => x.id === id); if (!t) continue; t.looked = true; if (undated(t)) g = null; if (g) { if (t.issue) delete g.issue; if (t.expiry) delete g.expiry; if (g.issue || g.expiry) { t.guess = g; n++; } } await save(); } } catch { } finally { looking = false; } if (n) home(); if (more) { more = false; look(); } }

// older wallets could label a PDF as a photo, so go by what the file really is
async function resort() { let n = 0; for (const t of S.tickets) for (const f of t.files) { if (f.kind !== 'image' || !f.raw) continue; const d = await get(f.id); if (!d || !new TextDecoder('latin1').decode(new Uint8Array(d.buf, 0, Math.min(1024, d.buf.byteLength))).includes('%PDF-')) continue; await put(f.id, { ...d, type: 'application/pdf' }); Object.assign(f, { kind: 'pdf', raw: false, locked: !!await locked(d.buf.slice(0)) }); n++; } if (n) await save(); }

// save an edited copy over the original and clear out files it no longer uses
async function commit(old) { const i = S.tickets.findIndex(x => x.id === ed.id); if (i < 0) S.tickets.push(ed); else S.tickets[i] = ed; await save(); for (const f of old ? old.files : []) if (!ed.files.some(x => x.id === f.id)) await rm(f.id); for (const id of fresh) if (!ed.files.some(x => x.id === id)) await rm(id); fresh = []; home(); }

/* one ticket */
let ed = null, fresh = [];
function edit(t, start) {
  ed = structuredClone(start || t || { id: uid(), type: '', name: '', num: '', issuer: '', issue: '', expiry: '', files: [] }); fresh = []; const isNew = !t;
  open(isNew ? 'Add a ticket' : 'Edit ticket', `<label>What is it?<select id="eT"><option value="">Choose one</option>${TYPES.map(x => `<option value="${x[0]}">${x[1]}</option>`).join('')}</select></label>
  <div style="margin-top:12px"><label>Name on the file<input id="eN" maxlength="100"></label></div>
  <h3>Photos or PDF</h3><p class="m">If you've got the original PDF, use that. For a card, lay it on something <b>dark and plain</b>, away from glare.</p>
  <ul class="files" id="eF"></ul><div class="row"><button class="go" data-a="shoot">Take a photo</button><label class="btn">Choose a photo or PDF<input class="hid" id="eU" type="file" accept="image/*,application/pdf" multiple></label></div><p id="eC" class="warn" aria-live="polite"></p>
  <label style="display:flex;align-items:center;gap:10px;margin-top:14px;min-height:44px;font-size:16px;color:var(--ink)"><input id="eV" type="checkbox" style="width:24px;height:24px;min-height:0;margin:0;flex:none;accent-color:#16233b"> This one doesn't expire</label><div id="eG" class="note" aria-live="polite" hidden></div><div class="two dts" id="eD"><label>Issued<input id="eI" type="date"></label><label>Expires<input id="eX" type="date"></label></div><p class="m" id="eH"></p>
  <div class="two"><label>Number<input id="eU2" maxlength="40"></label><label>Issued by<input id="eB" maxlength="60"></label></div>
  <div class="note"><p class="m" style="margin:0">Will be sent as</p><b id="eP" style="overflow-wrap:anywhere"></b></div>
  <div class="row"><button class="go" data-a="save">Save</button>${isNew ? '' : '<button class="del" data-a="del">Delete</button>'}</div>`);
  const m = { eN: 'name', eI: 'issue', eX: 'expiry', eU2: 'num', eB: 'issuer' }, up = () => { const nv = undated(ed); $('eV').checked = nv; $('eD').hidden = $('eH').hidden = nv; if (nv) $('eG').hidden = true; $('eP').textContent = (base({ ...ed, name: ed.name || 'Ticket' }) || 'Ticket') + '.pdf'; $('eH').textContent = (TY[ed.type] || [])[3] ? TY[ed.type][3] + ' Go by the date on the certificate.' : ''; };
  for (const k in m) { $(k).value = ed[m[k]] || ''; $(k).oninput = () => { ed[m[k]] = $(k).value; if (ed.guess && (k === 'eI' || k === 'eX')) { delete ed.guess[m[k]]; if (!ed.guess.issue && !ed.guess.expiry) delete ed.guess; asks(); } up(); }; }
  $('eV').onchange = () => { ed.never = $('eV').checked; if (ed.never) { ed.expiry = $('eX').value = ''; delete ed.guess; } up(); asks(); };
  $('eT').value = ed.type; $('eT').onchange = () => { const o = ed.type && TY[ed.type][1]; ed.type = $('eT').value; if (!ed.name || ed.name === o) { ed.name = ed.type && ed.type !== 'other' ? TY[ed.type][1] : ''; $('eN').value = ed.name; } up(); };
  $('eU').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; const had = ed.files.length; for (const f of fs) await addFile(f); files(); if (!ed.type && fs[0]) { const g = guessType(fs[0].name); if (g !== 'other') { $('eT').value = g; $('eT').onchange(); } } findDates(ed.files.slice(had)); };
  up(); files(); asks(); const first = JSON.stringify(start ? t : ed); dirty = () => JSON.stringify(ed) !== first; if (start) $('eI').scrollIntoView({ block: 'center' });
  act(async b => { const a = b.dataset.a;
    if (a === 'save') { if (!ed.name) { ed.name = ed.type && ed.type !== 'other' ? TY[ed.type][1] : 'Ticket'; } if (!ed.type) ed.type = guessType(ed.name); const i = S.tickets.findIndex(x => x.id === ed.id), was = i < 0 ? [] : S.tickets[i].files.map(f => f.id); if (i < 0) S.tickets.push(ed); else S.tickets[i] = ed; await save(); for (const id of [...was, ...fresh]) if (!ed.files.some(f => f.id === id)) await rm(id); fresh = []; home(); view(ed, 'Saved.'); }
    if (a === 'del') { if (b.dataset.sure) { S.tickets = S.tickets.filter(x => x.id !== ed.id); await save(); for (const f of ed.files) await rm(f.id); close(); } else { b.dataset.sure = 1; b.textContent = 'Tap again to delete'; } }
    if (a === 'dyes' || a === 'dno') { const g = ed.guess || {}; delete ed.guess; if (g.issue) $('eI').value = ed.issue = g.issue; if (g.expiry) $('eX').value = ed.expiry = g.expiry; asks(a === 'dyes' ? 'Dates filled in. Tap Save when you\'re done.' : 'Fix them below, then tap Save.'); up(); }
    if (a === 'shoot') await shoot();
    const i = +b.dataset.i; if (a === 'frm') { ed.files.splice(i, 1); files(); } if (a === 'tidy') { const f = ed.files[i], l = await tidyAll(await getBlob(f.id), f.raw ? null : { shape: f.shape }); if (l) { const add = []; for (const r of l) { const id = await putFile(r.blob, f.name); fresh.push(id); add.push({ ...f, id, shape: r.shape, raw: false }); } ed.files.splice(i, 1, ...add); files(); } }
    if (a === 'up' && i) { [ed.files[i - 1], ed.files[i]] = [ed.files[i], ed.files[i - 1]]; files(); } });
}
const asks = msg => { const e = $('eG'); if (!e) return; e.hidden = undated(ed) || !ed.guess && !msg; e.innerHTML = ed.guess ? ask(ed.guess) : msg ? `<p>${msg}</p>` : ''; };
async function findDates(l) { l = l.filter(f => f.kind === 'pdf'); if (!l.length || undated(ed) || ed.issue && ed.expiry) return; const me = ed; asks('Looking for the dates…'); let g = null; for (const f of l) { try { g = await guessDates(me, f.id); } catch { } if (g) break; } if (ed !== me || !$('eG')) return; me.looked = true; if (undated(me)) return asks(); if (g) { if (me.issue) delete g.issue; if (me.expiry) delete g.expiry; } if (g && (g.issue || g.expiry)) me.guess = g; asks(me.guess ? '' : 'Couldn\'t be sure of the dates on that one, so type them in below.'); }
async function files() {
  const L = $('eF'); if (!L) return; L.innerHTML = ed.files.map((f, i) => `<li><span class="th" data-e="${f.id}">${f.kind === 'pdf' ? 'PDF' : ''}</span><div><b style="overflow-wrap:anywhere">${f.kind === 'pdf' ? esc(f.name) : f.shape === 'page' ? 'Page' : ed.files.filter(x => x.kind === 'image' && x.shape !== 'page').indexOf(f) % 2 ? 'Back' : 'Front'}</b>${f.locked ? '<p class="m" style="margin:2px 0">Password-locked, so it\'ll be sent as its own file.</p>' : ''}<div class="row">${f.kind === 'image' ? `<button data-a="tidy" data-i="${i}">Tidy photo</button>` : ''}${i ? `<button data-a="up" data-i="${i}">Move up</button>` : ''}<button class="del" data-a="frm" data-i="${i}">Remove</button></div></div></li>`).join('');
  for (const f of ed.files) { const u = await (f.kind === 'pdf' ? thumb(f.id) : urlOf(f.id)).catch(() => ''), e = L.querySelector(`[data-e="${f.id}"]`); if (e && u) e.innerHTML = `<img src="${u}" alt="">`; }
}
const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
async function locked(buf) { try { await lib(); await PDFLib.PDFDocument.load(buf); return false; } catch (e) { return /encrypt/i.test(e.message || e) ? true : 'bad'; } }
async function addFile(f) {
  if (isPdf(f)) { const b = new Blob([f], { type: 'application/pdf' }), l = await locked(await f.arrayBuffer()), id = await putFile(b, f.name); fresh.push(id); ed.files.push({ id, kind: 'pdf', name: f.name, locked: !!l }); return; }
  const l = await tidyAll(f, ed.files.some(x => x.shape === 'card') ? { shape: 'card' } : null); for (const r of l || []) { const id = await putFile(r.blob, f.name); fresh.push(id); ed.files.push({ id, kind: 'image', name: f.name, shape: r.shape }); }
}

/* camera with a card-shaped frame */
let stream = null; const stopCam = () => { stream && stream.getTracks().forEach(t => t.stop()); stream = null; $('cv2').srcObject = null; };
document.addEventListener('visibilitychange', () => { if (document.hidden && $('cam').open) $('cX').click(); });
const place = (vw, vh) => { const r = $('cs').getBoundingClientRect(), g = $('cg').getBoundingClientRect(), k = Math.max(r.width / vw, r.height / vh), ox = (r.width - vw * k) / 2, oy = (r.height - vh * k) / 2; return { x: (g.left - r.left - ox) / k, y: (g.top - r.top - oy) / k, w: g.width / k, h: g.height / k }; }; // frame on screen -> frame in the picture
function grab(max) { const v = $('cv2'), G = place(v.videoWidth, v.videoHeight), p = Math.max(G.w, G.h) * .15, x = Math.max(0, G.x - p), y = Math.max(0, G.y - p), w = Math.min(v.videoWidth, G.x + G.w + p) - x, h = Math.min(v.videoHeight, G.y + G.h + p) - y, z = Math.min(1, max / Math.max(w, h)), c = canvas(Math.round(w * z), Math.round(h * z)); c.getContext('2d', { willReadFrequently: true }).drawImage(v, x, y, w, h, 0, 0, c.width, c.height); const a = (G.x - x) * z, b = (G.y - y) * z, r = a + G.w * z, d = b + G.h * z; return { canvas: c, quad: [[a, b], [r, b], [r, d], [a, d]] }; }
// tapping shakes the phone, so watch for a second and keep the sharpest picture
async function steady(stop) { const v = $('cv2'), G = place(v.videoWidth, v.videoHeight), w = Math.round(Math.min(790, G.w * .8)), h = Math.round(Math.min(500, G.h * .8)), t = canvas(w, h), x = t.getContext('2d', { willReadFrequently: true }); let best = null, top = -1; const t0 = performance.now();
  for (let i = 0; !stop() && (i < 3 || performance.now() - t0 < 1100); i++) { await new Promise(r => setTimeout(r, i ? 60 : 200)); if (stop()) break; const s = grab(3000), q = s.quad, k = s.canvas; x.drawImage(k, Math.max(0, (q[0][0] + q[1][0] - w) / 2), Math.max(0, (q[0][1] + q[3][1] - h) / 2), w, h, 0, 0, w, h); const n = Scan.sharp(x.getImageData(0, 0, w, h)); if (n > top) { if (best) best.canvas.width = 0; best = s; top = n; } else k.width = 0; }
  return best; }
const near = (q, g, tol = .13) => q && q.every((p, i) => Math.hypot(p[0] - g[i][0], p[1] - g[i][1]) < Math.hypot(g[1][0] - g[0][0], g[2][1] - g[1][1]) * tol);
function snap(side, shape) {
  return new Promise(async done => {
    const D = $('cam'), g = $('cg'); let timer, over = false; const end = v => { if (over) return; over = true; clearInterval(timer); removeEventListener('resize', lay); D.close(); done(v); };
    const lay = () => { const r = $('cs').getBoundingClientRect(), k = shape === 'card' ? 85.6 / 54 : 210 / 297, w = Math.min(r.width * .9, (r.height - 270) * k, 900); g.style.width = w + 'px'; g.style.height = w / k + 'px'; g.style.left = (r.width - w) / 2 + 'px'; g.style.top = Math.max(96, (r.height - w / k) / 2 - 20) + 'px'; $('cT').textContent = shape === 'page' ? 'Fit the page in the frame' : side === 'back' ? 'Now the back of the card' : 'Fit the front in the frame'; $('cP').textContent = shape === 'card' ? 'A4 page' : 'Card'; $('cP').hidden = side === 'back'; $('cK').hidden = side !== 'back'; };
    $('cX').onclick = () => end(null); $('cK').onclick = () => end('skip'); $('cP').onclick = () => { shape = shape === 'card' ? 'page' : 'card'; lay(); }; D.oncancel = e => { e.preventDefault(); end(null); }; $('cM').textContent = 'Starting the camera…'; $('cS').disabled = true; delete g.dataset.busy; g.className = ''; D.showModal(); lay(); addEventListener('resize', lay);
    try { stream ||= await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } }); if (over) return stopCam(); const v = $('cv2'); v.srcObject = stream; stream.getVideoTracks()[0].applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => { }); await v.play(); if (!v.videoWidth) await new Promise(r => v.onloadedmetadata = r); } catch (e) { stopCam(); return end({ none: e.name }); }
    $('cS').disabled = false; const tips = () => { const s = grab(420), q = Scan.detect(data(s.canvas)), ok = near(q, s.quad, .055), big = q && !ok && Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) > (s.quad[1][0] - s.quad[0][0]) * 1.06, small = q && !ok && Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) < (s.quad[1][0] - s.quad[0][0]) * .9; g.className = ok ? 'on' : ''; $('cM').textContent = ok ? 'That\'s it. Hold still and tap.' : big ? 'Move back a little.' : small ? 'Move a bit closer.' : 'Dark, plain background. Watch for glare.'; }; tips(); timer = setInterval(tips, 450);
    $('cS').onclick = async () => { if (g.dataset.busy) return; g.dataset.busy = 1; clearInterval(timer); $('cS').disabled = true; $('cM').textContent = 'Hold still…'; const s = await steady(() => over); if (!over) end({ ...s, shape }); };
  });
}
async function shoot() {
  const n = ed.files.filter(f => f.shape === 'card').length; let side = n % 2 ? 'back' : 'front', shape = n || !ed.files.length ? 'card' : 'page', msg = ''; if ($('eC')) $('eC').textContent = '';
  for (;;) { const s = await snap(side, shape); if (!s || s === 'skip') break;
    if (s.none) { msg = inClaude() ? 'The camera isn\'t available here. Use Choose a photo instead.' : s.none === 'NotAllowedError' ? 'The camera is blocked. Allow it for this app in your phone\'s settings, or use Choose a photo.' : 'Couldn\'t start the camera. Use Choose a photo instead.'; if ($('eC')) $('eC').textContent = msg; break; }
    const r = await tidy(null, s); if (!r) continue; const id = await putFile(r.blob, 'photo.jpg'); fresh.push(id); ed.files.push({ id, kind: 'image', name: 'photo.jpg', shape: r.shape }); files(); if (r.shape !== 'card' || side === 'back') break; side = 'back'; shape = 'card'; }
  stopCam(); return msg;
}

/* photo tidying */
const bitmap = async b => { const u = URL.createObjectURL(b), im = new Image(); im.src = u; try { await im.decode(); } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); } return im; };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const px = (im, max) => { const z = Math.min(1, max / Math.max(im.width, im.height)), c = canvas(Math.round(im.width * z), Math.round(im.height * z)); c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, c.width, c.height); return c; };
const data = c => c.getContext('2d').getImageData(0, 0, c.width, c.height);
// Older wallets joined the front and back into one tall picture. Find the join and hand back the two halves, or null if it's one photo.
function halves(im) { if (im.height < im.width * 1.7) return null; const s = canvas(120, Math.round(120 * im.height / im.width)); s.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, s.width, s.height); const { data: d, width: w, height: h } = data(s), jump = y => { let n = 0, l = 0, r = 0; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, j = i - 2 * w * 4; if (Math.max(Math.abs(d[i] - d[j]), Math.abs(d[i + 1] - d[j + 1]), Math.abs(d[i + 2] - d[j + 2])) > 14) { n++; if (x < 5) l++; if (x >= w - 5) r++; } } return l > 1 && r > 1 ? n / w : 0; }; // a join runs right to both edges; the edge of a card doesn't
  let at = h / 2, top = 0; for (let y = Math.round(h * .3); y < h * .7; y++) { const v = jump(y) - Math.abs(y / h - .5) * .5; if (v > top) { top = v; at = y - .5; } }
  const mid = Math.max(...[-1, 0, 1, 2].map(o => jump(Math.round(h / 2) + o))); if (mid > .35 || top < .6) at = h / 2; const cut = Math.round(at / h * im.height), piece = (y, n) => { const c = canvas(im.width, n); c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, y, im.width, n, 0, 0, im.width, n); return c; }, out = [piece(0, cut), piece(cut, im.height - cut)];
  return Math.max(top, mid) > .6 || out.every(c => Scan.detect(data(px(c, 480)))) ? out : null; }
// Tidies a picture. A joined one is done as front then back, and gives back both. Null means nothing should change.
async function tidyAll(blob, hint) { let two = null; try { two = halves(px(await bitmap(blob), 3000)); } catch { } if (!two) { const r = await tidy(blob, hint); return r && [r]; } const out = []; for (const [i, c] of two.entries()) { const r = await tidy(null, { pic: c, shape: 'card', side: i ? 'Back' : 'Front' }); if (!r) return null; out.push(r); } return out; }
function tidy(blob, hint) {
  return new Promise(async done => {
    let c, Q, found, shape, flat, cl = true, blobOut = null; const D = $('scan'), end = v => { D.close(); done(v); };
    const live = hint && hint.canvas; $('sx').textContent = live ? 'Retake' : 'Cancel'; try { c = live ? hint.canvas : hint && hint.pic ? hint.pic : px(await bitmap(blob), 3000); } catch { open('That photo won\'t open', '<p>Try a JPG or PNG, or take a screenshot of it and add that.</p>'); return done(null); }
    const find = () => { const sm = px(c, 480), q = Scan.detect(data(sm)), k = c.width / sm.width; found = !!q; Q = q ? q.map(p => [p[0] * k, p[1] * k]) : [[.1, .12], [.9, .12], [.9, .88], [.1, .88]].map(p => [p[0] * c.width, p[1] * c.height]); shape = Scan.guess(Q).shape; if (live) { found = near(Q, hint.quad); if (!found) Q = hint.quad.map(p => [...p]); } if (hint && hint.shape) shape = hint.shape;
      $('sm').textContent = (hint && hint.side ? `This old photo has both sides in it, so we'll do them one at a time. This is the ${hint.side.toLowerCase()}. ` : '') + (found ? 'Drag the yellow dots so they sit on the corners of the card.' : 'Couldn\'t find the card by itself. Drag the four yellow dots onto its corners, or retake it on something dark and plain.'); if (live && found) run(); else step(1); };
    const V = $('cv'), g = V.getContext('2d'); let k = 1, hold = -1;
    const draw = () => { const w = V.clientWidth || 340, r = Math.min(2, devicePixelRatio || 1), h = Math.min(innerHeight * .6, w * c.height / c.width); k = h / c.height * r; V.width = c.width * k; V.height = h * r; V.style.width = V.width / r + 'px'; V.style.margin = 'auto'; V.style.height = h + 'px';
      g.drawImage(c, 0, 0, V.width, V.height); const P = Q.map(p => [p[0] * k, p[1] * k]); g.fillStyle = '#0a122099'; g.beginPath(); g.rect(0, 0, V.width, V.height); P.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p)); g.closePath(); g.fill('evenodd'); g.strokeStyle = '#ffcc00'; g.lineWidth = 3 * r; g.beginPath(); P.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p)); g.closePath(); g.stroke();
      P.forEach(p => { g.beginPath(); g.arc(p[0], p[1], 11 * r, 0, 7); g.fillStyle = '#ffcc00'; g.fill(); g.lineWidth = 2 * r; g.strokeStyle = '#16233b'; g.stroke(); });
      if (hold >= 0) { const R = 52 * r, p = P[hold], x = p[0] < V.width / 2 ? V.width - R - 8 : R + 8, y = R + 8, z = 34 * r / k; g.save(); g.beginPath(); g.arc(x, y, R, 0, 7); g.fillStyle = '#000'; g.fill(); g.clip(); g.drawImage(c, Q[hold][0] - z, Q[hold][1] - z, 2 * z, 2 * z, x - R, y - R, 2 * R, 2 * R); g.strokeStyle = '#ffcc00'; g.lineWidth = r; g.beginPath(); g.moveTo(x - R, y); g.lineTo(x + R, y); g.moveTo(x, y - R); g.lineTo(x, y + R); g.stroke(); g.restore(); } };
    const at = e => { const b = V.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * c.width, (e.clientY - b.top) / b.height * c.height]; };
    // The corner keeps its distance from your finger, and the small roll as the finger lifts is ignored.
    let pid = null, off = [0, 0], trail = [];
    V.onpointerdown = e => { if (hold >= 0) return; const p = at(e); let m = 1e9, n = -1; Q.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < m) { m = d; n = i; } }); if (m > c.width * .2) return; hold = n; pid = e.pointerId; off = [Q[n][0] - p[0], Q[n][1] - p[1]]; trail = [[e.timeStamp, [...Q[n]]]]; V.setPointerCapture(pid); e.preventDefault(); draw(); };
    V.onpointermove = e => { if (hold < 0 || e.pointerId !== pid) return; const p = at(e); Q[hold] = [Math.max(0, Math.min(c.width - 1, p[0] + off[0])), Math.max(0, Math.min(c.height - 1, p[1] + off[1]))]; trail.push([e.timeStamp, [...Q[hold]]]); while (trail.length > 2 && e.timeStamp - trail[1][0] > 140) trail.shift(); draw(); };
    V.onpointerup = V.onpointercancel = e => { if (hold < 0 || e.pointerId !== pid) return; const was = trail.filter(t => e.timeStamp - t[0] >= 110).pop(), k2 = c.width / V.getBoundingClientRect().width; if (was && Math.hypot(was[1][0] - Q[hold][0], was[1][1] - Q[hold][1]) < 16 * k2) Q[hold] = was[1]; hold = -1; pid = null; draw(); };
    const step = n => { $('st').textContent = (hint && hint.side ? hint.side + ': ' : '') + (n === 1 ? hint && hint.side ? 'line it up' : 'Line it up' : hint && hint.side ? 'check it' : 'Check it'); D.querySelectorAll('details').forEach(d => d.open = false); D.scrollTop = 0; $('s1').hidden = n !== 1; $('s2').hidden = n !== 2; if (n === 1) draw(); };
    const show = async () => { const im = cl ? Scan.clean(flat, shape) : flat, o = canvas(im.width, im.height), x = o.getContext('2d'); x.putImageData(new ImageData(im.data, im.width, im.height), 0, 0);
      if (shape === 'card') { const f = canvas(o.width, o.height), y = f.getContext('2d'), r = Math.max(o.width, o.height) * .037; y.fillStyle = '#fff'; y.fillRect(0, 0, f.width, f.height); y.beginPath(); y.roundRect(1, 1, f.width - 2, f.height - 2, r); y.save(); y.clip(); y.drawImage(o, 0, 0); y.restore(); y.strokeStyle = '#b9c0cc'; y.lineWidth = 2; y.stroke(); x.drawImage(f, 0, 0); }
      blobOut = await new Promise(r => o.toBlob(r, 'image/jpeg', .88)); $('pv').src = URL.createObjectURL(blobOut); await $('pv').decode().catch(() => { }); $('sc').textContent = 'Clean up: ' + (cl ? 'on' : 'off'); $('sc').setAttribute('aria-pressed', cl); $('sk').textContent = shape === 'card' ? 'It\'s a page, not a card' : 'It\'s a card, not a page'; };
    const run = async () => { const G = Scan.guess(Q), [W, H] = Scan.size(shape, G.wide); $('sg').disabled = true; $('sg').textContent = 'Straightening it…'; await new Promise(r => setTimeout(r, 30)); flat = Scan.warp(data(c), Q, W, H); $('sg').disabled = false; $('sg').textContent = 'Yes, that\'s lined up'; const w = G.px < (shape === 'card' ? 850 : 1300) ? live ? 'Check you can read the small print. If you can\'t, use your normal camera, then Choose a photo.' : 'This photo is a bit small, so the writing may be hard to read. Get closer if you can.' : Scan.sharp(flat) < 90 ? 'This looks a bit blurry. Check you can read the numbers, or take it again.' : ''; $('sq').textContent = w; $('sq').hidden = !w; await show(); step(2); };
    $('sg').onclick = run; $('sb').onclick = () => step(1); $('su').onclick = () => end({ blob: blobOut, shape }); $('sx').onclick = () => end(null); D.oncancel = e => { e.preventDefault(); end(null); };
    $('sc').onclick = () => { cl = !cl; show(); }; $('st2').onclick = () => { flat = Scan.turn(flat); show(); }; $('sk').onclick = () => { shape = shape === 'card' ? 'page' : 'card'; run(); };
    $('sr').onclick = () => { const o = canvas(c.height, c.width), x = o.getContext('2d'); x.translate(o.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0); Q = Q.map(p => [c.height - p[1], p[0]]); Q = [Q[3], Q[0], Q[1], Q[2]]; c = o; draw(); };
    $('sf').onclick = () => { Q = [[0, 0], [c.width - 1, 0], [c.width - 1, c.height - 1], [0, c.height - 1]]; shape = 'page'; const L = Math.max(c.width, c.height), z = Math.min(1, 2200 / L), o = px(c, L * z); flat = data(o); $('sq').hidden = true; show().then(() => step(2)); };
    D.showModal(); $('st').focus({ preventScroll: true }); $('s1').hidden = $('s2').hidden = true; $('st').textContent = 'Straightening it…'; find();
  });
}

/* pdf + zip */
let libp; const lib = () => window.PDFLib ? Promise.resolve() : libp ||= new Promise((y, n) => { const s = document.createElement('script'); s.src = 'pdf-lib.min.js'; s.onload = y; s.onerror = () => { libp = null; n(new Error('PDF tools didn\'t load')); }; document.head.append(s); });
const ansi = s => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
async function build(list, { one, job }) {
  await lib(); const { PDFDocument, StandardFonts, rgb } = PDFLib, navy = rgb(.086, .137, .23), grey = rgb(.36, .4, .47), A = [595.28, 841.89], files = [], apart = [];
  const start = async t => { const d = await PDFDocument.create(); d.setTitle(ansi(t)); d.setAuthor(ansi(S.me.name)); d.setCreator('Tradie Wallet'); return { d, f: await d.embedFont(StandardFonts.Helvetica), b: await d.embedFont(StandardFonts.HelveticaBold) }; };
  const fit = (f, t, z, w) => { t = ansi(t); while (t.length > 4 && f.widthOfTextAtSize(t, z) > w) t = t.slice(0, -2).trimEnd() + (t.length > 6 ? '' : ''); return t; };
  const pages = async (D, t) => { const first = D.d.getPageCount(); const im = t.files.filter(f => f.kind === 'image'), cards = im.filter(f => f.shape !== 'page');
    if (cards.length) for (let i = 0; i < cards.length; i += 2) { const p = D.d.addPage(A), M = 56; let y = 770; p.drawText(fit(D.b, t.name, 22, 480), { x: M, y, size: 22, font: D.b, color: navy }); y -= 22; const l = [S.me.name, t.num && 'No. ' + t.num, t.issuer, t.expiry ? 'Expires ' + nice(t.expiry) : !undated(t) && t.issue && 'Issued ' + nice(t.issue)].filter(Boolean).join('   |   '); p.drawText(fit(D.f, l, 11, 480), { x: M, y, size: 11, font: D.f, color: grey }); y -= 26;
      for (const f of cards.slice(i, i + 2)) { const g = await D.d.embedJpg((await get(f.id)).buf), s = Math.min(340 / Math.max(g.width, g.height), 310 / g.height), w = g.width * s, h = g.height * s; p.drawImage(g, { x: (A[0] - w) / 2, y: y - h, width: w, height: h }); y -= h + 24; } }
    for (const f of t.files) { if (f.kind === 'image' && f.shape === 'page') { const b = (await get(f.id)), g = await D.d.embedJpg(b.buf), wide = g.width > g.height, [W, H] = wide ? [A[1], A[0]] : A, s = Math.min(W / g.width, H / g.height), p = D.d.addPage([W, H]); p.drawImage(g, { x: (W - g.width * s) / 2, y: (H - g.height * s) / 2, width: g.width * s, height: g.height * s }); }
      if (f.kind === 'pdf' && !f.locked) { const src = await PDFDocument.load((await get(f.id)).buf); (await D.d.copyPages(src, src.getPageIndices())).forEach(p => D.d.addPage(p)); } }
    return D.d.getPageCount() - first; };
  const nn = i => String(i + 1).padStart(2, '0') + ' ', num = list.length > 1;
  if (one) {
    const D = await start(`${S.me.name} - Tickets and licences`), rows = []; for (const t of list) { const at = D.d.getPageCount() + 2, n = await pages(D, t); rows.push([t, n ? at : null]); }
    const c = D.d.insertPage(0, A), M = 56; let y = 768; c.drawRectangle({ x: 0, y: 812, width: A[0], height: 30, color: navy }); c.drawRectangle({ x: 0, y: 807, width: A[0], height: 5, color: rgb(1, .8, 0) });
    y -= 12; c.drawText(fit(D.b, S.me.name || 'Tickets and licences', 28, 480), { x: M, y, size: 28, font: D.b, color: navy }); y -= 22; const l = [S.me.role, S.me.phone, S.me.email].filter(Boolean).join('   |   '); if (l) { c.drawText(fit(D.f, l, 11, 480), { x: M, y, size: 11, font: D.f, color: grey }); y -= 20; }
    c.drawText(fit(D.f, `Tickets and licences${job ? ' for ' + job : ''}, ${nice(iso(new Date()))}`, 13, 480), { x: M, y: y - 8, size: 13, font: D.f, color: navy }); y -= 44;
    const z = Math.min(26, (y - 60) / (list.length + 1)), fz = Math.min(12, z * .5); [['Ticket', M], ['Dates', 350], ['Page', 480]].forEach(([h, x]) => c.drawText(h, { x, y, size: fz, font: D.b, color: grey })); y -= 8; c.drawLine({ start: { x: M, y }, end: { x: 539, y }, thickness: 1, color: navy }); y -= z * .7;
    rows.forEach(([t, p], i) => { c.drawText(fit(D.f, `${i + 1}.  ${t.name}`, fz, 280), { x: M, y, size: fz, font: D.f, color: navy }); c.drawText(t.expiry ? 'Expires ' + nice(t.expiry) : undated(t) ? kindOf(t) === 'res' ? '-' : 'Doesn\'t expire' : t.issue ? 'Issued ' + nice(t.issue) : '-', { x: 350, y, size: fz, font: D.f, color: navy }); c.drawText(p ? String(p) : t.files.length ? 'Own file' : 'No file', { x: 480, y, size: fz, font: D.f, color: navy }); y -= z; });
    files.push({ name: safe(`${S.me.name || 'My'} - Tickets and licences${job ? ' - ' + job : ''}`) + '.pdf', blob: new Blob([await D.d.save()], { type: 'application/pdf' }) });
  } else for (const [i, t] of list.entries()) { const D = await start(base(t)); const only = t.files.length === 1 && t.files[0].kind === 'pdf' && !t.files[0].locked; if (only) { files.push({ name: (num ? nn(i) : '') + base(t) + '.pdf', blob: await getBlob(t.files[0].id) }); continue; } if (await pages(D, t)) files.push({ name: (num ? nn(i) : '') + base(t) + '.pdf', blob: new Blob([await D.d.save()], { type: 'application/pdf' }) }); }
  for (const [i, t] of list.entries()) { const lk = t.files.filter(f => f.locked); for (const [j, f] of lk.entries()) { files.push({ name: (num ? nn(i) : '') + base(t) + (lk.length > 1 ? ' ' + (j + 1) : '') + (!one && t.files.length > lk.length ? ' original' : '') + '.pdf', blob: await getBlob(f.id) }); apart.push(t.name); } }
  if (!one) files.sort((a, b) => a.name.localeCompare(b.name));
  return { files, apart, empty: list.filter(t => !t.files.length).map(t => t.name) };
}
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
async function zip(fs) { // plain store-only zip
  const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), out = [], cd = []; let at = 0, cs = 0; const E = new TextEncoder(), D = new Date(), dt = (D.getFullYear() - 1980) << 9 | (D.getMonth() + 1) << 5 | D.getDate(), tm = D.getHours() << 11 | D.getMinutes() << 5;
  for (const f of fs) { const b = new Uint8Array(await f.blob.arrayBuffer()), n = E.encode(f.name); let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ c >>> 8; c = (c ^ -1) >>> 0; const H = (sig, x) => { const v = new DataView(new ArrayBuffer(x ? 46 : 30)); let p = 0; const s = q => { v.setUint16(p, q, true); p += 2; }, l = q => { v.setUint32(p, q, true); p += 4; }; l(sig); if (x) s(20); s(20); s(0x800); s(0); s(tm); s(dt); l(c); l(b.length); l(b.length); s(n.length); s(0); if (x) { s(0); s(0); s(0); l(0); l(at); } return new Uint8Array(v.buffer); }; const h = H(0x04034b50), k = H(0x02014b50, 1); out.push(h, n, b); cd.push(k, n); at += h.length + n.length + b.length; cs += k.length + n.length; }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, fs.length, true); e.setUint16(10, fs.length, true); e.setUint32(12, cs, true); e.setUint32(16, at, true); return new Blob([...out, ...cd, e.buffer], { type: 'application/zip' });
}
/* handing files over: share sheet on a phone, otherwise a download */
const inClaude = () => !!(window.claude && window.claude.use); let dl;
async function give(f) { if (inClaude()) { dl ||= await window.claude.use('downloads'); if (!dl) return 'Saving isn\'t available in this view.'; try { await dl.save({ filename: f.name, data: f.blob }); return ''; } catch (e) { return e && e.code === 'declined' ? '' : 'That didn\'t save. Try again, or open this on a computer.'; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f.blob); a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return ''; }
const asFiles = fs => fs.map(f => new File([f.blob], f.name, { type: f.blob.type })), canShare = fs => { try { return !inClaude() && navigator.canShare && navigator.canShare({ files: asFiles(fs) }); } catch { return false; } };
const kb = n => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';

/* the pack */
let pick = new Set(), pk = { one: true, job: '', ask: '' };
// each line of the recruiter's list against the wallet
function match(txt) {
  return txt.split(/\n|;|•/).map(l => l.replace(/^[\s\d.)(*·-]+/, '').trim()).filter(l => l.length > 1).flatMap(l => /,/.test(l) && l.split(',').filter(p => guessType(p) !== 'other').length > 1 ? l.split(',').map(s => s.trim()) : [l]).map(l => {
    const ty = new Set(TYPES.filter(t => t[2].test(l)).map(t => t[0])); if (/work/i.test(l) && ty.has('rtw')) ty.add('birth').add('citizen'); if (ty.has('hrw')) ty.delete('height'); if (ty.has('lvr') || ty.has('cpr')) ty.add('lvrcpr'); if (ty.has('white')) ty.delete('ind'); if (ty.has('eeha') || ty.has('c4')) ty.delete('c3'); if (ty.has('elec')) ty.delete('c3');
    const w = l.toLowerCase().match(/[a-z]{4,}/g) || []; let got = S.tickets.filter(t => ty.has(kindOf(t)) || t.type === 'other' && t.name.toLowerCase().split(/\W+/).filter(x => x.length > 3).some(x => w.includes(x)));
    return { l, got, known: ty.size > 0 }; }).filter(m => m.known || m.got.length || m.l.length < 45 && !/[:?!]$|^(hi|hey|hello|dear|please|thanks|thank you|cheers|regards|kind|could you|can you|to |from |subject)\b/i.test(m.l)); }
function pack() {
  pick = new Set(S.tickets.filter(t => t.files.length && !isID(t)).map(t => t.id)); let step = null;
  const list = () => S.tickets.filter(t => pick.has(t.id)), view = () => {
    const M = pk.ask.trim() ? match(pk.ask) : null, miss = M ? M.filter(m => !m.got.length).map(m => m.l) : [], order = M ? [...new Set(M.flatMap(m => m.got))] : [], rest = S.tickets.filter(t => !order.includes(t)), all = [...order, ...rest]; step = all;
    $('pk').innerHTML = (miss.length ? `<div class="note"><p><b class="bad">You don't have:</b> ${miss.map(esc).join(', ')}</p></div>` : M && M.length ? '<div class="note"><p><b class="ok">You\'ve got everything on the list.</b></p></div>' : '') + `<ul class="ck">${all.map(t => { const [c, w] = stat(t); return `<li><label><input type="checkbox" data-c="${t.id}" ${pick.has(t.id) ? 'checked' : ''}><span><b>${esc(t.name)}</b><span class="st ${c}">${w}</span>${t.files.length ? '' : ' <span class="bad">No file added</span>'}</span></label></li>`; }).join('')}</ul>`; };
  open('Send a pack', `<label>What did they ask for? Paste their list and it'll tick the right ones<textarea id="pa" rows="4" placeholder="Electrical licence&#10;White card&#10;CPR and LVR"></textarea></label>
  <h3>What's going in</h3>${S.tickets.some(isID) ? '<p class="m">Birth certificates, passports and other ID stay unticked unless you tick them, or they\'re on the list you paste.</p>' : ''}<div id="pk"></div>
  <div style="margin:14px 0"><label>Job or company (goes on the front page)<input id="pj" maxlength="50"></label></div>
  <label>Send as<select id="po"><option value="1">One PDF with a front page and contents</option><option value="">Separate PDFs, each one named</option></select></label>
  <div class="row"><button class="go" data-a="make">Make the pack</button></div><div id="pr" aria-live="polite"></div>`);
  $('pa').value = pk.ask; $('pj').value = pk.job; $('po').value = pk.one ? '1' : ''; view(); $('pj').oninput = e => pk.job = e.target.value; $('po').onchange = e => pk.one = !!e.target.value;
  const again = () => { pk.ask = $('pa').value; if (pk.ask.trim()) { const m = match(pk.ask); pick = new Set(m.flatMap(x => x.got).map(t => t.id)); } else pick = new Set(S.tickets.filter(t => t.files.length && !isID(t)).map(t => t.id)); view(); $('pr').innerHTML = ''; }; $('pa').oninput = again; if (pk.ask) again();
  $('pk').onchange = e => { const id = e.target.dataset.c; if (id) { e.target.checked ? pick.add(id) : pick.delete(id); $('pr').innerHTML = ''; } };
  let made = null;
  act(async b => { const a = b.dataset.a;
    if (a === 'make') { const l = step.filter(t => pick.has(t.id)); if (!l.length) { $('pr').innerHTML = '<p class="bad">Tick at least one ticket first.</p>'; return; } b.disabled = true; b.textContent = 'Making it…'; try { made = await build(l, pk); made.l = l; } catch (e) { made = null; $('pr').innerHTML = `<p class="bad">That didn't work: ${esc(e.message)}. If one ticket is the problem, untick it and try again.</p>`; } b.disabled = false; b.textContent = 'Make the pack'; if (!made) return;
      const exp = l.filter(t => left(t) !== null && left(t) < 0).map(t => t.name), soon = l.filter(t => { const d = left(t); return d !== null && d >= 0 && d <= 60; }).map(t => `${t.name} (${nice(t.expiry)})`), tot = made.files.reduce((s, f) => s + f.blob.size, 0), sh = canShare(made.files);
      $('pr').innerHTML = `<h3>Ready to send</h3>${exp.length ? `<div class="note"><p><b class="bad">Expired:</b> ${esc(exp.join(', '))}</p></div>` : ''}${soon.length ? `<div class="note"><p><b class="warn">Running out soon:</b> ${esc(soon.join(', '))}. Worth telling them it's booked.</p></div>` : ''}${made.apart.length ? `<p>${esc(made.apart.join(', '))} ${made.apart.length > 1 ? 'are' : 'is'} password-locked, so it goes as its own file.</p>` : ''}${made.empty.length ? `<p class="bad">No file to send for ${esc(made.empty.join(', '))}.</p>` : ''}${tot > 18e6 ? '<p class="warn">This is big for an email. Send it in two goes.</p>' : ''}
      <ul class="names">${made.files.map((f, i) => `<li><span>${esc(f.name)} <span class="m">${kb(f.blob.size)}</span></span>${sh || made.files.length > 1 ? '' : `<button data-a="one" data-i="${i}">Save</button>`}</li>`).join('')}</ul>
      <div class="row">${sh ? '<button class="go" data-a="share">Share</button>' : ''}${made.files.length > 1 ? `<button ${sh ? '' : 'class="go"'} data-a="zip">Save them all in a zip</button>` : sh ? '<button data-a="one" data-i="0">Save</button>' : ''}<button data-a="msg">Copy a message to go with it</button></div><p id="pm" class="m"></p>`; $('pr').scrollIntoView({ block: 'start' }); }
    if (a === 'one') $('pm').textContent = await give(made.files[+b.dataset.i]);
    if (a === 'zip') $('pm').textContent = await give({ name: safe(`${S.me.name || 'My'} - Tickets and licences${pk.job ? ' - ' + pk.job : ''}`) + '.zip', blob: await zip(made.files) });
    if (a === 'share') try { await navigator.share({ files: asFiles(made.files) }); } catch (e) { if (e.name !== 'AbortError') $('pm').textContent = 'Sharing didn\'t work here. Save it instead.'; }
    if (a === 'msg') { const t = `Hi,\n\nMy tickets and licences are attached${pk.job ? ' for ' + pk.job : ''}:\n\n${made.l.map((t, i) => `${i + 1}. ${t.name}${t.expiry ? ' (expires ' + nice(t.expiry) + ')' : ''}`).join('\n')}\n\nLet me know if you need anything else.\n\nCheers,\n${S.me.name}${S.me.phone ? '\n' + S.me.phone : ''}`; try { await navigator.clipboard.writeText(t); $('pm').textContent = 'Copied. Paste it into your email.'; } catch { $('pm').innerHTML = `<textarea rows="8">${esc(t)}</textarea>`; } } });
}

/* adding lots */
function bulk() {
  open('Add lots at once', `<p>Pick every certificate and card photo you've got. The app works out what each one is from its file name, and you fix any it gets wrong.</p>
  <div class="row"><label class="btn go">Choose files<input class="hid" id="bu" type="file" accept="image/*,application/pdf" multiple></label></div><p id="bs" class="m" aria-live="polite"></p>
  <h3>Can't find them?</h3><p>Certificates are nearly always emailed as PDFs. Search each of your email accounts for these, one at a time:</p>
  <ul class="names">${['statement of attainment', 'certificate', 'your licence', 'white card', 'has:attachment certificate'].map(x => `<li><span>${x}</span><button data-a="cp" data-v="${x}">Copy</button></li>`).join('')}</ul>
  <p class="m">The last one is for Gmail and only shows emails with files attached. No luck? Ring whoever ran the course. They have to keep records, and can send it again.</p>`);
  $('bu').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; let n = 0; for (const f of fs) { $('bs').textContent = `Adding ${++n} of ${fs.length}…`; const ty = guessType(f.name), pdf = isPdf(f), nm = ty === 'other' ? safe(f.name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ')).slice(0, 60) || 'Ticket' : TY[ty][1]; let file;
      try { if (pdf) { const l = await locked(await f.arrayBuffer()); file = { id: await putFile(new Blob([f], { type: 'application/pdf' }), f.name), kind: 'pdf', name: f.name, locked: !!l }; } else { const c = px(await bitmap(f), 3000), b = await new Promise(r => c.toBlob(r, 'image/jpeg', .9)); file = { id: await putFile(b, f.name), kind: 'image', name: f.name, shape: 'page', raw: true }; } } catch { continue; }
      S.tickets.push({ id: uid(), type: ty, name: nm, num: '', issuer: '', issue: '', expiry: '', files: [file] }); }
    S.sample = false; await save(); close(); look(); };
  act(async b => { if (b.dataset.a === 'cp') { try { await navigator.clipboard.writeText(b.dataset.v); b.textContent = 'Copied'; } catch { b.textContent = 'Type it in'; } } });
}

/* details, reminders, backup */
function setup() {
  open('My details', `<div class="two"><label>Full name<input id="mN" autocomplete="name" maxlength="60"></label><label>Trade<input id="mR" maxlength="60" placeholder="Electrician"></label><label>Phone<input id="mP" type="tel" autocomplete="tel" maxlength="30"></label><label>Email<input id="mE" type="email" autocomplete="email" maxlength="80"></label></div><p class="m">Your name goes on every file. Your phone and email go on the front page of a pack.</p>
  <h3>Reminders</h3><p>Puts each expiry date in your phone's calendar, with a heads-up 60 days before.</p><div class="row"><button data-a="ics">Get calendar reminders</button></div>
  <h3>Backup</h3><p>Your tickets are only on this device. Save a backup somewhere safe, like iCloud or Google Drive. It holds copies of your licences, so don't leave it lying around.</p><div class="row"><button data-a="bk">Save a backup</button><label class="btn">Load a backup<input class="hid" id="mI" type="file" accept=".json,application/json"></label></div><p id="mm" class="m" aria-live="polite"></p>
  <h3>Start again</h3><div class="row"><button class="del" data-a="wipe">Delete everything</button></div>`);
  const m = { mN: 'name', mR: 'role', mP: 'phone', mE: 'email' }; for (const k in m) { $(k).value = S.me[m[k]] || ''; $(k).oninput = () => { S.me[m[k]] = $(k).value; save(); }; }
  $('mI').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('mm').textContent = 'Loading your tickets. This can take half a minute…'; $('mm').scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 50)); let m; try { m = await restore(f); } catch { m = 'That backup didn\'t load. Try it again.'; } if (/^(Loaded|Added)/.test(m)) { note = m; close(); scrollTo(0, 0); } else $('mm').textContent = m; };
  act(async b => { const a = b.dataset.a; if (a === 'bk') $('mm').textContent = await backup(); if (a === 'ics') $('mm').textContent = await ics();
    if (a === 'wipe') { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to delete everything'; return; } await tx('readwrite', s => s.clear()); S = { me: { name: '', phone: '', email: '', role: '' }, tickets: [], backup: 0, v1: true }; await save(); close(); } });
}
const b64 = b => new Promise(y => { const r = new FileReader; r.onload = () => y(r.result); r.readAsDataURL(b); });
async function backup() { const F = {}; for (const t of S.tickets) for (const f of t.files) F[f.id] = await b64(await getBlob(f.id)); const e = await give({ name: `Tradie Wallet backup ${iso(new Date())}.json`, blob: new Blob([JSON.stringify({ app: 'tradie-wallet', version: 2, state: S, files: F })], { type: 'application/json' }) }); if (!e) { S.backup = Date.now(); await save(); home(); } return e || 'Backup saved.'; }
const fromUrl = u => { const [h, d] = u.split(','), s = atob(d), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new Blob([b], { type: (h.match(/data:([^;,]+)/) || [])[1] || '' }); };
const D8 = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? v : '', str = (v, n = 60) => typeof v === 'string' ? v.slice(0, n) : '';
async function oldTickets(l) { const out = []; for (const c of l) { if (!c || !str(c.name)) continue; const t = { id: uid(), type: guessType(c.name), name: str(c.name, 100), num: '', issuer: str(c.issuer), issue: D8(c.issueDate), expiry: D8(c.expiryDate), files: [] }; if (c.file && /^data:(image|application\/pdf)/.test(c.file.data || '')) { const b = fromUrl(c.file.data), pdf = c.file.kind === 'pdf'; t.files.push({ id: await putFile(b, str(c.file.name, 120)), kind: pdf ? 'pdf' : 'image', name: str(c.file.name, 120), shape: 'page', raw: !pdf, locked: pdf && !!await locked(await b.arrayBuffer()) }); } out.push(t); } return out; }
async function restore(f) { let j; try { j = JSON.parse(await f.text()); } catch { return 'That isn\'t a Tradie Wallet backup.'; }
  if (j && Array.isArray(j.credentials)) { const o = await oldTickets(j.credentials); S.tickets.push(...o); S.sample = false; await save(); await resort(); home(); look(); return `Added ${o.length} tickets from your old wallet.`; }
  if (!j || j.version !== 2 || !j.state || !Array.isArray(j.state.tickets)) return 'That isn\'t a Tradie Wallet backup.'; let n = 0; if (S.sample) await clearSample();
  for (const t of j.state.tickets) { if (S.tickets.some(x => x.id === t.id)) continue; const fl = []; for (const x of Array.isArray(t.files) ? t.files : []) { const u = (j.files || {})[x.id]; if (/^data:(image\/|application\/pdf)/.test(u || '')) { const b = fromUrl(u), pdf = x.kind === 'pdf'; fl.push({ id: await putFile(b, str(x.name, 120)), kind: pdf ? 'pdf' : 'image', name: str(x.name, 120), shape: x.shape === 'page' ? 'page' : 'card', raw: !!x.raw, locked: pdf && !!await locked(await b.arrayBuffer()) }); } } S.tickets.push({ id: uid(), type: TY[t.type] ? t.type : 'other', name: str(t.name, 100) || 'Ticket', num: str(t.num), issuer: str(t.issuer), issue: D8(t.issue), expiry: D8(t.expiry), files: fl, ...(typeof t.never === 'boolean' ? { never: t.never } : {}) }); n++; }
  for (const k of ['name', 'phone', 'email', 'role']) S.me[k] ||= str((j.state.me || {})[k], 80); await save(); await resort(); home(); look(); return `Loaded ${n} ticket${n === 1 ? '' : 's'}.`; }
async function ics() { const e = [], q = s => ansi(s).replace(/([,;\\])/g, '\\$1'), d8 = d => iso(d).replace(/-/g, ''), st = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  for (const t of S.tickets) { const l = left(t); if (l === null || l < 0) continue; const X = day(t.expiry), ev = (d, s, k) => { const n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1); e.push('BEGIN:VEVENT', `UID:${t.id}-${k}@tradie-wallet`, `DTSTAMP:${st}`, `DTSTART;VALUE=DATE:${d8(d)}`, `DTEND;VALUE=DATE:${d8(n)}`, `SUMMARY:${q(s)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Ticket reminder', 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT'); }; if (l > 60) ev(new Date(X.getFullYear(), X.getMonth(), X.getDate() - 60), `Book your ${t.name} refresher (expires ${nice(t.expiry)})`, 'a'); ev(X, `${t.name} expires today`, 'b'); }
  if (!e.length) return 'Add some expiry dates first.'; return await give({ name: 'Ticket reminders.ics', blob: new Blob([['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tradie Wallet//EN', ...e, 'END:VCALENDAR'].join('\r\n') + '\r\n'], { type: 'text/calendar' }) }) || 'Open the file to add them to your calendar. If you change a date later, get them again.'; }

/* samples: plainly marked, no real designs */
async function sampleCard(title, lines, col, back) { const c = canvas(1600, 1009), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1600, 1009); g.beginPath(); g.roundRect(4, 4, 1592, 1001, 58); g.fillStyle = '#f4f6fa'; g.fill(); g.strokeStyle = '#b9c0cc'; g.lineWidth = 4; g.stroke(); g.save(); g.clip(); g.fillStyle = col; g.fillRect(0, 0, 1600, back ? 90 : 210); g.restore(); g.fillStyle = '#fff'; g.font = '700 86px Helvetica,Arial'; if (!back) g.fillText(title, 70, 138); g.fillStyle = '#1a2332'; g.font = '600 62px Helvetica,Arial'; lines.forEach((l, i) => g.fillText(l, back ? 90 : 560, (back ? 260 : 370) + i * 118)); if (!back) { g.fillStyle = '#ccd3df'; g.fillRect(80, 300, 380, 500); } g.fillStyle = '#b8262a'; g.font = '700 54px Helvetica,Arial'; g.fillText('SAMPLE ONLY', 1140, 940); return new Promise(r => c.toBlob(r, 'image/jpeg', .9)); }
async function samples() { const add = n => { const d = today(); d.setDate(d.getDate() + n); return iso(d); }, L = [['elec', 540, '#1d5fa8'], ['white', null, '#6c7686'], ['hrw', 900, '#8a5a12'], ['lvrcpr', 34, '#b3372f'], ['first', 700, '#1c7d49'], ['height', -12, '#5a3d99']]; S.me = { name: 'Alex Example', role: 'Electrician', phone: '0400 000 000', email: 'alex@example.com' };
  for (const [k, n, col] of L) { const x = n === null ? '' : add(n), nm = TY[k][1], f = [{ id: await putFile(await sampleCard(nm, ['Alex Example', 'No. 000000', x ? 'Expires ' + nice(x) : 'No expiry'], col), nm + '.jpg'), kind: 'image', name: nm, shape: 'card' }]; if (k === 'hrw') f.push({ id: await putFile(await sampleCard('', ['Classes: WP', 'Return to: Sample address'], col, 1), nm + ' back.jpg'), kind: 'image', name: nm, shape: 'card' }); S.tickets.push({ id: uid(), type: k, name: nm, num: '000000', issuer: 'Sample issuer', issue: '', expiry: x, files: f }); }
  S.sample = true; await save(); home(); }
async function clearSample() { for (const t of S.tickets) for (const f of t.files) await rm(f.id); S.tickets = []; S.me = { name: '', phone: '', email: '', role: '' }; S.sample = false; await save(); }

/* wiring */
$('body').addEventListener('click', e => { const b = e.target.closest('button'); if (b && onBody) onBody(b); });
const leave = async () => { if (dirty && dirty() && !$('dx').dataset.sure) { $('dx').dataset.sure = 1; $('dx').textContent = 'Close without saving?'; setTimeout(() => { delete $('dx').dataset.sure; if (dirty) $('dx').textContent = 'Close'; }, 4000); return; } delete $('dx').dataset.sure; for (const id of fresh) if (!S.tickets.some(t => t.files.some(f => f.id === id))) await rm(id); fresh = []; close(); };
$('dx').onclick = leave; $('dlg').oncancel = e => { e.preventDefault(); leave(); };
$('bSet').onclick = setup; $('bAdd').onclick = async () => { if (S.sample) { await clearSample(); await home(); } edit(); }; $('bBulk').onclick = $('bFind').onclick = async () => { if (S.sample) { await clearSample(); await home(); } bulk(); }; $('bPack').onclick = pack; $('bEx').onclick = samples; $('q').oninput = home;
$('filt').onclick = e => { const b = e.target.closest('button'); if (!b) return; filter = b.dataset.f; document.querySelectorAll('#filt button').forEach(x => x.setAttribute('aria-pressed', x === b)); home(); };
$('list').onclick = e => { const b = e.target.closest('button'); if (b) view(S.tickets.find(t => t.id === b.dataset.id)); };
$('tip').onclick = async e => { const a = e.target.dataset.act; if (a === 'clear') { await clearSample(); home(); } if (a === 'me') setup(); if (a === 'ok') { note = ''; home(); } if (a === 'dates') view([...S.tickets].sort((x, y) => (x.expiry || '9999').localeCompare(y.expiry || '9999')).find(t => t.guess)); if (a === 'next') view(S.tickets.filter(t => t.files.some(f => f.raw)).sort((x, y) => (x.expiry || '9999').localeCompare(y.expiry || '9999'))[0]); if (a === 'backup') { const m = await backup(); if (m !== 'Backup saved.') $('tip').textContent = m; } };
(async () => {
  try { S = { ...S, ...(await get('state') || {}) }; } catch { $('tip').hidden = false; $('tip').textContent = 'This browser won\'t let the wallet save anything. Private browsing does this. Open it in a normal window.'; }
  if (!S.v1) { try { const o = JSON.parse(localStorage.getItem('tradieWallet.credentials.v1') || '[]'); if (Array.isArray(o) && o.length) S.tickets.push(...await oldTickets(o)); S.v1 = true; await save(); } catch { } } // bring over tickets from the first version; the old copy is left alone
  await resort().catch(() => { });
  home(); look(); navigator.storage?.persist?.().catch(() => { });
  if (!inClaude() && isSecureContext && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
