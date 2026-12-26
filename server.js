const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { exec } = require('child_process');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const { isCorrect, toTokens } = require('./judge');
const { make, countItems, logoList, LOGO_DIR } = require('./challenges');

const PORT = Number(process.env.PORT) || 3000;
const HOSTED = !!process.env.RENDER_EXTERNAL_URL;
// على الإنترنت: رمز من 6 أرقام يُكتب بريموت التلفاز. محلياً: مفتاح داخل الرابط
const HOST_KEY = process.env.HOST_KEY || (HOSTED ? String(crypto.randomInt(100000, 1000000)) : crypto.randomBytes(4).toString('hex'));
const PRICES = { ammo: 20, bomb: 30, shield: 20 };
const SPEED = Number(process.env.SPEED) || 1; // للتجربة فقط
const T = { countdown: 3000, turn: 10000, extra: 10000, open: 20000, wrong: 4000, fire: 6000, collect: 350, grace: 1500 };
for (const k of Object.keys(T)) T[k] /= SPEED;
const BANK = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions.json'), 'utf8'));
const COLORS = ['#ff4d6d', '#2f80ff', '#22b84f', '#ff9f1c'];
const TEAM_NAMES = ['الفريق الأحمر', 'الفريق الأزرق', 'الفريق الأخضر', 'الفريق البرتقالي'];
const AVATARS = ['🦅','🐺','🐅','🦁','🐉','🦂','🐍','🦈','🐂','🦏','🐎','🦉'];

let publicUrl = process.env.RENDER_EXTERNAL_URL || '';
let qr = '';
let G;

function newGame(settings, keep = []) {
  clearTimers();
  G = {
    phase: settings ? 'lobby' : 'setup',
    settings: settings || { mode: 'solo', teams: 2, rounds: 15, refill: 5, mix: 'mix' },
    players: new Map(), armed: false, deck: [], n: 0, q: null, qid: 0,
    queue: [], tried: new Set(), triedUnits: new Set(), golden: false, award: null, turn: null, log: [], winner: null, shot: null, endsAt: 0, note: '',
  };
  for (const p of keep) G.players.set(p.id, Object.assign(p, freshStats()));
}
const freshAids = () => ({ choices: true, time: true, pass: true });
const freshStats = () => ({ coins: 0, bombs: 0, shield: false, ally: null, requests: [], streak: 0, score: 0, milestone: 0, bullets: 1, strikes: 0, freezeNext: false, frozen: false, ready: false, aids: freshAids() });
const timers = {};
function clearTimers() { for (const k of Object.keys(timers)) { clearTimeout(timers[k]); delete timers[k]; } }
function later(name, ms, fn) { clearTimeout(timers[name]); timers[name] = setTimeout(() => { delete timers[name]; fn(); broadcast(); }, ms); }
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const used = new Set(); // لا تتكرر الأسئلة حتى ينتهي البنك
function buildDeck(n) {
  const mix = G.settings.mix;
  // منوّع: سؤالان ثم تحدٍّ
  const isChallenge = i => mix === 'challenges' || (mix === 'mix' && i % 3 === 2);
  const need = Array.from({ length: n }, (_, i) => i).filter(i => !isChallenge(i)).length;
  let pool = BANK.filter(q => !used.has(q.q));
  if (pool.length < need) { used.clear(); pool = [...BANK]; }
  pool = shuffle(pool);
  let kinds = [];
  return Array.from({ length: n }, (_, i) => {
    if (!isChallenge(i)) return { ...pool.pop(), kind: 'q', time: T.turn };
    if (!kinds.length) kinds = shuffle(Object.keys(make).filter(k => k !== 'logos' || logoList().length >= 8));
    const c = make[kinds.pop()]();
    c.memo /= SPEED; c.time /= SPEED;
    return c;
  });
}
const online = () => [...G.players.values()].filter(p => p.ws);
// المتحالفان (أو أعضاء الفريق) يُعاملان كشخص واحد
const unit = p => G.settings.mode === 'teams' ? 't' + p.team : p.ally ? [p.id, p.ally].sort().join('+') : p.id;
const eligible = p => p && p.ws && !p.frozen && !G.tried.has(p.id) && !G.triedUnits.has(unit(p));

function advance() {
  clearTimers();
  if (G.deck.length && G.n >= G.deck.length) { G.phase = 'end'; G.note = ''; return; }
  countdown();
}
function checkReady() {
  const list = online();
  const waiting = (G.phase === 'lobby' && G.armed) || G.phase === 'reveal';
  if (waiting && list.length && list.every(p => p.ready)) advance();
}
function countdown() {
  if (!G.deck.length) G.deck = buildDeck(G.settings.rounds);
  G.phase = 'countdown'; G.endsAt = Date.now() + T.countdown;
  later('phase', T.countdown, showQuestion);
}
function showQuestion() {
  G.q = G.deck[G.n++]; if (G.q.kind === 'q') used.add(G.q.q); G.qid++;
  G.golden = G.n % 5 === 0; G.award = null;
  for (const p of G.players.values()) p.requests = [];
  G.queue = []; G.tried = new Set(); G.triedUnits = new Set(); G.turn = null; G.log = []; G.winner = null; G.shot = null; G.note = '';
  for (const p of G.players.values()) { p.frozen = p.freezeNext; p.freezeNext = false; }
  // لو تجمّد الجميع معاً نلغي التجميد حتى لا يضيع السؤال
  if (!online().some(p => !p.frozen)) for (const p of G.players.values()) p.frozen = false;
  G.options = null;
  if (G.q.kind === 'q' || G.q.kind === 'digits') G.options = shuffle([G.q.answer, ...G.q.wrong]);
  if (G.q.kind === 'grid') G.options = shuffle([G.q.cell, ...shuffle([...Array(9).keys()].filter(i => i !== G.q.cell)).slice(0, 2)]);
  if (G.q.memo) { G.phase = 'memo'; G.endsAt = Date.now() + G.q.memo; later('phase', G.q.memo, openBuzz); }
  else openBuzz();
}
function openBuzz() {
  G.phase = 'open'; G.turn = null; G.endsAt = Date.now() + T.open;
  later('phase', T.open, () => reveal('انتهى الوقت ولم يضغط أحد'));
}
function buzz(p, rt) {
  if (!['open', 'turn', 'wrong'].includes(G.phase) || !eligible(p)) return;
  if (G.turn?.pid === p.id || G.queue.some(e => e.pid === p.id)) return;
  G.queue.push({ pid: p.id, rt: Math.max(0, Number(rt) || 0) });
  G.queue.sort((a, b) => a.rt - b.rt);
  // مهلة قصيرة حتى لا يظلم بطء الشبكة أحداً: الأسرع هو صاحب أقل زمن استجابة على جواله
  if (G.phase === 'open' && !timers.collect) { clearTimeout(timers.phase); later('collect', T.collect, nextTurn); }
}
function nextTurn() {
  while (G.queue.length) {
    const p = G.players.get(G.queue.shift().pid);
    if (eligible(p)) return startTurn(p);
  }
  if ([...G.players.values()].some(eligible)) return openBuzz();
  reveal('لم يعرف أحد الإجابة');
}
function startTurn(p, note = '') {
  clearTimeout(timers.phase);
  G.phase = 'turn'; G.note = note; G.turn = { pid: p.id, choices: false };
  G.queue = G.queue.filter(e => e.pid !== p.id);
  G.shot = null;
  G.endsAt = Date.now() + G.q.time;
  later('phase', G.q.time + T.grace, () => fail(p, null));
}
function markTried(p) { G.tried.add(p.id); G.triedUnits.add(unit(p)); }
function fail(p, said) {
  clearTimeout(timers.phase);
  markTried(p);
  // الأخطاء وانتهاء الوقت تُجمع معاً: ثلاثة = تجميد للسؤال التالي
  const kind = said === null ? 'missed' : 'wrong';
  const entry = { pid: p.id, said, kind, froze: false };
  if (said !== null) p.score -= 1;
  p.streak = 0;
  if (++p.strikes >= 3) { p.strikes = 0; p.freezeNext = true; entry.froze = true; }
  G.log.push(entry); G.shot = null;
  G.phase = 'wrong'; G.turn = null;
  G.note = (said === null ? `انتهى وقت ${p.name}` : `${p.name}: «${said}» إجابة خاطئة (-1)`) + (entry.froze ? ' — 🥶 مجمَّد في السؤال القادم!' : '');
  later('phase', T.wrong, nextTurn);
}
function addPoint(p) {
  // السؤال الذهبي (كل خامس سؤال) مضاعف، وثلاث إجابات متتالية تمنح مكافأة
  const pts = G.golden ? 2 : 1;
  p.streak += 1;
  const bonus = p.streak % 3 === 0 ? 15 : 0, coins = (G.golden ? 30 : 15) + bonus;
  p.score += pts; p.coins += coins;
  G.award = { pid: p.id, pts, coins };
  if (bonus) news('streak', `🔥 ${p.name} ثلاث إجابات متتالية! +${bonus} ذهبية`);
  const step = G.settings.refill;
  if (step > 0) {
    const m = Math.floor(p.score / step);
    if (m > p.milestone) { p.milestone = m; p.aids = freshAids(); p.refilled = G.qid; }
  }
  return `(+${pts} و 🪙${coins})`;
}
function reveal(note) {
  clearTimeout(timers.phase); clearTimeout(timers.collect); delete timers.collect;
  G.phase = 'reveal'; G.turn = null; G.queue = []; G.note = note; G.shot = null;
  for (const p of G.players.values()) p.ready = false;
}
function answer(p, text, alts, cell) {
  if (G.phase !== 'turn' || G.turn.pid !== p.id) return;
  const q = G.q;
  const tries = [text, ...(Array.isArray(alts) ? alts.slice(0, 5) : [])].filter(a => typeof a === 'string').map(a => a.trim().slice(0, 300)).filter(Boolean);
  let ok, said = tries[0];
  if (q.kind === 'grid') {
    if (!Number.isInteger(cell) || cell < 0 || cell > 8) return;
    ok = cell === q.cell; said = `المربع ${cell + 1}`;
  } else {
    if (!said) return;
    if (q.kind === 'q') { const r = tries.find(a => isCorrect(a, q)); ok = !!r; said = r || said; }
    else if (q.kind === 'digits') ok = said === q.code;
    else { const n = Math.max(...tries.map(a => countItems(a, q.items))); ok = n >= q.need; said = `${n} من ${q.need} المطلوبة`; }
  }
  if (ok) { const got = addPoint(p); G.winner = p.id; reveal(`أحسنت يا ${p.name}! ${got}`); }
  else fail(p, said);
}
// الحَكَم: قبول إجابة رفضها التعرف الصوتي
function override(pid) {
  if (!['wrong', 'open', 'turn', 'reveal'].includes(G.phase) || ['grid', 'digits'].includes(G.q.kind)) return;
  const i = G.log.findIndex(w => w.pid === pid && w.kind === 'wrong'), p = G.players.get(pid);
  if (i < 0 || !p) return;
  const won = G.award && G.players.get(G.award.pid);
  if (G.winner && won) { won.score -= G.award.pts; won.coins = Math.max(0, won.coins - G.award.coins); won.streak = 0; }
  // نلغي خصم وأخطاء هذه المحاولة وكل ما جاء بعدها
  for (const w of G.log.slice(i)) {
    const o = G.players.get(w.pid); if (!o) continue;
    if (w.kind === 'wrong') o.score += 1;
    if (w.froze) { o.freezeNext = false; o.strikes = 2; } else o.strikes = Math.max(0, o.strikes - 1);
  }
  addPoint(p); G.winner = p.id; G.log = [];
  reveal(`قرار الحكم: إجابة ${p.name} صحيحة`);
}
function news(kind, text, ids = []) {
  for (const c of [...hosts, ...sockets]) send(c, { t: 'news', kind, text, mine: ids.includes(c.pid) });
}
// رشاش: يعيق زر الإجابة بضع ثوانٍ، واللاعب الماهر يستطيع ضغطه
function shoot(p) {
  const target = G.phase === 'turn' && G.players.get(G.turn.pid);
  if (!target || !target.ws || target === p || p.frozen || G.shot || p.bullets < 1 || unit(target) === unit(p)) return;
  p.bullets -= 1; G.shot = { by: p.id, to: target.id };
  if (target.shield) { target.shield = false; return news('shield', `🛡️ درع ${target.name} صدّ رصاص ${p.name}!`, [p.id, target.id]); }
  const msg = { t: 'fire', by: p.name, to: target.name, ms: T.fire };
  send(target.ws, { ...msg, mine: true });
  send(p.ws, msg);
  for (const h of hosts) send(h, msg);
}
function unally(p) {
  const o = p.ally && G.players.get(p.ally);
  if (o) o.ally = null;
  p.ally = null;
  return o;
}
const between = () => G.phase === 'reveal' || G.phase === 'lobby';
function social(p, m) {
  const o = G.players.get(m.to);
  if (m.t === 'buy') {
    const cost = PRICES[m.item];
    if (!cost || p.coins < cost || (m.item === 'shield' && p.shield) || (m.item === 'bomb' && G.settings.mode === 'teams')) return;
    p.coins -= cost;
    if (m.item === 'ammo') p.bullets += 1; else if (m.item === 'bomb') p.bombs += 1; else p.shield = true;
    return;
  }
  if (G.settings.mode === 'teams' || !between()) return;
  if (m.t === 'ally') { // طلب تحالف
    if (!o || o === p || p.ally || o.ally || G.players.size < 3 || o.requests.includes(p.id)) return;
    o.requests.push(p.id);
    news('ask', `🤝 ${p.name} يعرض عليك التحالف`, [o.id]);
  } else if (m.t === 'allyReply') {
    if (!o || !p.requests.includes(o.id)) return;
    p.requests = p.requests.filter(id => id !== o.id);
    if (!m.ok || p.ally || o.ally) return;
    p.ally = o.id; o.ally = p.id; p.requests = []; o.requests = [];
    news('ally', `🤝 تحالف جديد: ${o.name} و ${p.name} أصبحا قوة واحدة!`, [p.id, o.id]);
  } else if (m.t === 'betray' && p.ally) { // الخيانة: يفك التحالف ويأخذ نصف ذهب الشريك
    const x = unally(p); if (!x) return;
    const loot = Math.floor(x.coins / 2);
    x.coins -= loot; p.coins += loot;
    news('betray', `🗡️ خيانة! ${p.name} غدر بـ ${x.name} وسرق ${loot} ذهبية`, [p.id, x.id]);
  } else if (m.t === 'bomb') {
    if (!o || !o.ally || p.bombs < 1 || o.id === p.id || o.ally === p.id) return;
    const b = G.players.get(o.ally);
    p.bombs -= 1;
    const guard = o.shield ? o : b.shield ? b : null;
    if (guard) { guard.shield = false; return news('shield', `🛡️ درع ${guard.name} أبطل قنبلة ${p.name}!`, [p.id, o.id, b.id]); }
    unally(o);
    news('bomb', `💣 ${p.name} فجّر تحالف ${o.name} و ${b.name}!`, [o.id, b.id]);
  }
}
function aid(p, type, to) {
  if (G.phase !== 'turn' || G.turn.pid !== p.id || !p.aids[type]) return;
  if (type === 'choices') { if (!G.options) return; p.aids.choices = false; G.turn.choices = true; }
  else if (type === 'time') {
    p.aids.time = false; G.endsAt += T.extra;
    later('phase', G.endsAt - Date.now() + T.grace, () => fail(p, null));
  } else if (type === 'pass') {
    const t = G.players.get(to);
    if (!t || t.id === p.id || !eligible(t)) return;
    p.aids.pass = false; G.tried.add(p.id); // المحوِّل لا يخسر ولا يربح
    startTurn(t, `${p.name} حوّل السؤال إلى ${t.name}`);
  }
}

const logos = () => logoList().map(({ file, name, img }) => ({ file, name, img }));
const safeName = s => String(s || '').replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30);
function logoAction(m, ws) {
  const existing = logoList().find(l => l.file === m.file);
  if (m.a === 'logoAdd') {
    const name = safeName(m.name), data = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(m.data || '');
    if (name && data) { fs.mkdirSync(LOGO_DIR, { recursive: true }); fs.writeFileSync(path.join(LOGO_DIR, name + '.png'), Buffer.from(data[1], 'base64')); }
  } else if (m.a === 'logoDel' && existing) fs.unlinkSync(path.join(LOGO_DIR, existing.file));
  else if (m.a === 'logoRename' && existing && safeName(m.name))
    fs.renameSync(path.join(LOGO_DIR, existing.file), path.join(LOGO_DIR, safeName(m.name) + path.extname(existing.file)));
  send(ws, { t: 'logos', logos: logos() });
}

function hostAction(m) {
  if (m.a === 'setup' && G.phase === 'setup') {
    const s = m.settings || {};
    const clamp = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d;
    newGame({ mode: s.mode === 'teams' ? 'teams' : 'solo', teams: clamp(s.teams, 2, 4, 2),
      rounds: clamp(s.rounds, 5, BANK.length, 15), refill: clamp(s.refill, 0, 100, 5), mix: ['mix', 'questions', 'challenges'].includes(s.mix) ? s.mix : 'mix' });
  } else if (m.a === 'arm' && G.phase === 'lobby') {
    const list = online();
    const teams = new Set(list.map(p => p.team));
    if (G.settings.mode === 'teams' ? teams.size < 2 : list.length < 2) return;
    G.armed = true; checkReady();
  } else if (m.a === 'force' && (G.phase === 'reveal' || (G.phase === 'lobby' && G.armed))) advance();
  else if (m.a === 'skip' && ['memo', 'open', 'turn', 'wrong'].includes(G.phase)) reveal('تم تخطي السؤال');
  else if (m.a === 'override') override(m.pid);
  else if (m.a === 'kick') { const p = G.players.get(m.pid); if (p) { p.ws?.close(4001); unally(p); G.players.delete(p.id); if (G.turn?.pid === p.id) nextTurn(); checkReady(); } }
  else if (m.a === 'again') newGame(G.settings, online());
  else if (m.a === 'reset') { for (const p of G.players.values()) p.ws?.close(4001); newGame(); }
}

function join(ws, m) {
  let p = [...G.players.values()].find(x => x.token === m.token);
  const teams = G.settings.mode === 'teams';
  if (!p) {
    if (G.phase === 'setup') return { error: 'انتظر حتى يجهّز المقدّم اللعبة', retry: true };
    const name = String(m.name || '').trim().slice(0, 16);
    if (!name) return { needName: true };
    if ([...G.players.values()].some(x => x.name === name)) return { error: 'هذا الاسم مستخدم، اختر اسماً آخر' };
    if (G.players.size >= (teams ? 24 : 12)) return { error: 'اكتمل عدد اللاعبين' };
    const team = teams ? Math.min(G.settings.teams - 1, Math.max(0, Number(m.team) || 0)) : 0;
    const usedAv = new Set([...G.players.values()].map(x => x.avatar));
    p = { id: crypto.randomUUID().slice(0, 8), token: String(m.token), name, team, signed: false, ...freshStats(),
      avatar: AVATARS.find(a => !usedAv.has(a)) || '🐟' };
    G.players.set(p.id, p);
  }
  if (p.ws && p.ws !== ws) p.ws.close(4000);
  p.ws = ws; ws.pid = p.id;
  return null;
}

function publicState() {
  const s = G.settings;
  const players = [...G.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.avatar, team: p.team, score: p.score,
    ready: p.ready, online: !!p.ws, coins: p.coins, bombs: p.bombs, shield: p.shield, ally: p.ally, signed: p.signed, streak: p.streak, aids: p.aids, bullets: p.bullets, strikes: p.strikes, frozen: p.frozen, freezeNext: p.freezeNext, refilled: p.refilled === G.qid && G.phase === 'reveal', tried: G.tried.has(p.id) || G.triedUnits.has(unit(p)) }));
  const show = ['memo', 'open', 'turn', 'wrong', 'reveal'].includes(G.phase);
  const q = show ? G.q : null;
  // لا نرسل ما يجب حفظه إلا أثناء العرض ثم عند كشف الإجابة
  const open = G.phase === 'memo' || G.phase === 'reveal';
  const stage = q && q.kind !== 'q' ? { kind: q.kind, need: q.need, cells: open ? q.cells : null, items: open ? q.items : null,
    code: open ? q.code : null, cell: G.phase === 'reveal' ? q.cell : null, choices: !!G.options } : null;
  return {
    phase: G.phase, settings: s, armed: G.armed, players, n: G.n, total: G.deck.length || s.rounds, qid: G.qid, note: G.note,
    teams: s.mode === 'teams' ? TEAM_NAMES.slice(0, s.teams).map((name, i) => ({ name, color: COLORS[i],
      score: players.filter(p => p.team === i).reduce((a, p) => a + p.score, 0) })) : [],
    question: q ? { text: G.phase === 'memo' ? q.intro : q.q, category: q.category, kind: q.kind } : null,
    stage,
    answer: G.phase === 'reveal' ? G.q.answer : null,
    turn: G.turn ? { pid: G.turn.pid, choices: G.turn.choices ? G.options : null } : null,
    queue: G.queue.map(e => e.pid),
    wrongs: G.log.filter(w => w.kind === 'wrong').map(w => ({ pid: w.pid, said: w.said })),
    shot: G.shot, golden: G.golden && show, prices: PRICES,
    remaining: Math.max(0, G.endsAt - Date.now()),
    url: publicUrl, speed: SPEED,
  };
}
let pinFails = 0, pinSince = 0;
const REACTIONS = ['👏', '😂', '😱', '🔥', '💀'];
const hosts = new Set();
const sockets = new Set();
function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcast() {
  const st = publicState();
  for (const ws of hosts) send(ws, { t: 'state', state: st, qr });
  for (const ws of sockets) {
    const p = ws.pid && G.players.get(ws.pid);
    if (p && p.ws === ws) {
      const mine = st.turn?.pid === p.id;
      send(ws, { t: 'state', requests: p.requests, me: p.id, buzzed: G.queue.some(e => e.pid === p.id), canBuzz: eligible(p),
        state: { ...st, url: '', turn: st.turn && { ...st.turn, choices: mine ? st.turn.choices : null } } });
    }
  }
}
const info = () => ({ t: 'info', phase: G.phase, mode: G.settings.mode, teams: TEAM_NAMES.slice(0, G.settings.teams), colors: COLORS });

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const file = { '/': 'player.html', '/host': 'host.html', '/tv': 'host.html', '/style.css': 'style.css', '/common.js': 'common.js', '/logo.svg': 'logo.svg' }[url.pathname];
  if (url.pathname.startsWith('/logos/')) {
    let name = ''; try { name = path.basename(decodeURIComponent(url.pathname)); } catch {}
    const full = path.join(__dirname, 'public', 'logos', name);
    const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' }[path.extname(name).toLowerCase()];
    if (!type || !fs.existsSync(full)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': type }); return fs.createReadStream(full).pipe(res);
  }
  if (!file) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] + '; charset=utf-8', 'Cache-Control': 'no-store' });
  fs.createReadStream(path.join(__dirname, 'public', file)).pipe(res);
});

const wss = new WebSocketServer({ server, maxPayload: 600000 });
wss.on('connection', ws => {
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'host') {
      // حماية الرمز من التخمين
      if (Date.now() - pinSince > 600000) { pinSince = Date.now(); pinFails = 0; }
      if (pinFails >= 30 || m.key !== HOST_KEY) { if (m.key) pinFails++; return send(ws, { t: 'denied', tried: !!m.key }); }
      hosts.add(ws);
      send(ws, { t: 'logos', logos: logos() });
    } else if (hosts.has(ws)) {
      if (String(m.a).startsWith('logo')) return logoAction(m, ws);
      hostAction(m);
    } else if (raw.length > 8192) return;
    else if (m.t === 'join') {
      sockets.add(ws);
      const err = join(ws, m);
      if (err) return send(ws, { ...info(), ...err });
    } else {
      const p = ws.pid && G.players.get(ws.pid);
      if (!p || p.ws !== ws) return;
      if (m.t === 'sign') p.signed = true;
      else if (m.t === 'ready' && p.signed && (G.phase === 'lobby' || G.phase === 'reveal')) { p.ready = true; checkReady(); }
      else if (['buy', 'ally', 'allyReply', 'betray', 'bomb'].includes(m.t)) social(p, m);
      else if (m.t === 'shoot' && m.qid === G.qid) shoot(p);
      else if (m.t === 'react') {
        if (REACTIONS.includes(m.e) && Date.now() - (p.reacted || 0) > 600) { p.reacted = Date.now(); for (const c of [...hosts, ...sockets]) send(c, { t: 'react', e: m.e, name: p.name }); }
        return;
      }
      else if (m.t === 'buzz' && m.qid === G.qid) buzz(p, m.rt);
      else if (m.t === 'answer' && m.qid === G.qid) answer(p, m.text, m.alts, m.cell);
      else if (m.t === 'aid') aid(p, m.type, m.to);
    }
    broadcast();
  });
  ws.on('close', () => {
    hosts.delete(ws); sockets.delete(ws);
    const p = ws.pid && G.players.get(ws.pid);
    if (p && p.ws === ws) { p.ws = null; checkReady(); }
    broadcast();
  });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 15000).unref();

async function setUrl(url) {
  publicUrl = url;
  qr = await QRCode.toDataURL(url, { margin: 1, width: 440 });
  broadcast();
}
function lanIp() {
  return Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address || 'localhost';
}
async function tunnel() {
  try {
    const { Tunnel, bin, install } = require('cloudflared');
    if (!fs.existsSync(bin)) { console.log('تنزيل أداة الرابط الآمن (مرة واحدة فقط)...'); await install(bin); }
    const t = Tunnel.quick(`http://localhost:${PORT}`);
    t.once('url', u => { console.log('رابط اللاعبين:', u); setUrl(u); });
    t.on('error', e => console.log('تعذّر الرابط الآمن:', e.message));
    process.on('SIGINT', () => { t.stop(); process.exit(); });
  } catch (e) { console.log('تعذّر الرابط الآمن، المايك لن يعمل على الجوالات:', e.message); }
}

newGame();
server.listen(PORT, async () => {
  await setUrl(publicUrl || `http://${lanIp()}:${PORT}`);
  const hostUrl = `${HOSTED ? publicUrl : `http://localhost:${PORT}`}/host#${HOST_KEY}`;
  console.log('\nشاشة التلفاز:\n' + hostUrl + '\n');
  if (HOSTED) console.log(`من متصفح التلفاز افتح ${publicUrl}/tv وأدخل الرمز: ${HOST_KEY}`);
  if (!HOSTED && !process.env.NO_TUNNEL) {
    tunnel();
    exec(process.platform === 'win32' ? `start msedge "${hostUrl}" || start "" "${hostUrl}"` : process.platform === 'darwin' ? `open "${hostUrl}"` : `xdg-open "${hostUrl}"`, () => {});
  }
});
