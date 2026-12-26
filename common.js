const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const esc = (s) => String(s != null ? s : "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function connect(onOpen, onMsg) {
  const net = { send: (o) => {
    var _a;
    return ((_a = net.ws) == null ? void 0 : _a.readyState) === 1 && net.ws.send(JSON.stringify(o));
  } };
  const open = () => {
    net.ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host);
    net.ws.onopen = () => {
      document.body.classList.remove("offline");
      onOpen(net);
    };
    net.ws.onmessage = (e) => onMsg(JSON.parse(e.data), net);
    net.ws.onclose = (e) => {
      if (e.code === 4e3) return;
      document.body.classList.add("offline");
      if (e.code === 4001) {
        setTimeout(() => location.reload(), 2e3);
        return;
      }
      setTimeout(open, 1200);
    };
  };
  open();
  return net;
}
let actx;
function unlockAudio() {
  actx || (actx = new (window.AudioContext || window.webkitAudioContext)());
  actx.resume();
}
addEventListener("pointerdown", unlockAudio);
function beep(freq, dur = 0.15, delay = 0, type = "triangle") {
  if (!actx) return;
  const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + delay;
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.25, t);
  g.gain.exponentialRampToValueAtTime(1e-3, t + dur);
  o.connect(g).connect(actx.destination);
  o.start(t);
  o.stop(t + dur);
}
const sfx = {
  tick: () => beep(660, 0.12),
  go: () => beep(990, 0.35),
  buzz: () => beep(220, 0.3, 0, "square"),
  gun: () => gunshot(),
  coin: () => [988, 1319, 1568].forEach((f, i) => beep(f, 0.12, i * 0.07, "square")),
  boom: () => {
    noise(1.1, 500, 0.9);
    beep(55, 0.7, 0, "sawtooth");
  },
  good: () => [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.2, i * 0.11)),
  bad: () => [300, 200].forEach((f, i) => beep(f, 0.3, i * 0.2, "sawtooth"))
};
function noise(dur, cutoff, vol = 0.6) {
  if (!actx) return;
  const buf = actx.createBuffer(1, actx.sampleRate * dur, actx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  const src = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  src.buffer = buf;
  f.type = "lowpass";
  f.frequency.value = cutoff;
  g.gain.value = vol;
  src.connect(f).connect(g).connect(actx.destination);
  src.start();
}
(function scene() {
  const el = document.createElement("div");
  el.id = "scene";
  el.innerHTML = Array.from({ length: 28 }, (_, i) => `<i style="left:${(i * 37 + 5) % 100}%;width:${2 + i % 3}px;animation-duration:${6 + i % 7}s;animation-delay:-${i * 1.7 % 11}s"></i>`).join("");
  document.body.prepend(el);
})();
let gunBuf;
function gunshot() {
  if (!actx) return;
  if (!gunBuf) {
    const n = actx.sampleRate * 0.35;
    gunBuf = actx.createBuffer(1, n, actx.sampleRate);
    const d = gunBuf.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const t = i / actx.sampleRate;
      d[i] = (Math.random() * 2 - 1) * (Math.exp(-t * 55) + 0.22 * Math.exp(-t * 11)) + Math.sin(2 * Math.PI * (150 - 260 * t) * t) * Math.exp(-t * 28) * 0.9;
    }
  }
  const play = (delay, vol, cutoff) => {
    const src = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
    src.buffer = gunBuf;
    src.playbackRate.value = 0.92 + Math.random() * 0.16;
    f.type = "lowpass";
    f.frequency.value = cutoff;
    g.gain.value = vol;
    src.connect(f);
    f.connect(g);
    g.connect(actx.destination);
    src.start(actx.currentTime + delay);
  };
  play(0, 0.8, 5200);
  play(0.11, 0.18, 1100);
}
const fx = (() => {
  const cv = document.createElement("canvas");
  cv.id = "fx";
  document.body.appendChild(cv);
  const g = cv.getContext("2d");
  let parts = [], tracers = [], flashes = [], running = false;
  const fit = () => {
    cv.width = innerWidth;
    cv.height = innerHeight;
  };
  addEventListener("resize", fit);
  fit();
  const rnd = (a, b) => a + Math.random() * (b - a);
  const HOT = ["#fff7d6", "#ffd257", "#ff9a1f", "#ff5a00"];
  function spark(x, y, n, speed, life, colors) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 6.28), v = rnd(speed * 0.15, speed);
      parts.push({ k: "spark", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, c: colors[i % colors.length], s: rnd(1.5, 3.5), life: rnd(0.3, 1) * life, age: 0 });
    }
  }
  function smoke(x, y, n, size) {
    for (let i = 0; i < n; i++) parts.push({ k: "smoke", x, y, vx: rnd(-1.2, 1.2), vy: rnd(-2, -0.4), s: rnd(size * 0.5, size), life: rnd(0.6, 1.3), age: 0 });
  }
  function glow(x, y, r, a) {
    const q = g.createRadialGradient(x, y, 0, x, y, r);
    q.addColorStop(0, `rgba(255,240,190,${a})`);
    q.addColorStop(0.35, `rgba(255,150,30,${a * 0.7})`);
    q.addColorStop(1, "rgba(255,80,0,0)");
    g.fillStyle = q;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function loop() {
    g.clearRect(0, 0, cv.width, cv.height);
    g.globalCompositeOperation = "source-over";
    parts = parts.filter((p) => (p.age += 0.016) < p.life);
    for (const p of parts) {
      if (p.k === "smoke") {
        p.x += p.vx;
        p.y += p.vy;
        p.s += 0.9;
        g.globalAlpha = 0.22 * (1 - p.age / p.life);
        g.fillStyle = "#9aa0a8";
        g.beginPath();
        g.arc(p.x, p.y, p.s, 0, 7);
        g.fill();
      } else if (p.k === "shell") {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.6;
        p.r += p.vr;
        g.globalAlpha = 1;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.r);
        g.fillStyle = "#d9a441";
        g.fillRect(-9, -3.5, 18, 7);
        g.fillStyle = "#8a6420";
        g.fillRect(5, -3.5, 4, 7);
        g.restore();
      }
    }
    g.globalCompositeOperation = "lighter";
    for (const p of parts) if (p.k === "spark") {
      const px = p.x, py = p.y;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.38;
      p.vx *= 0.97;
      g.globalAlpha = 1 - p.age / p.life;
      g.strokeStyle = p.c;
      g.lineWidth = p.s;
      g.beginPath();
      g.moveTo(px - p.vx, py - p.vy);
      g.lineTo(p.x, p.y);
      g.stroke();
    }
    g.globalAlpha = 1;
    tracers = tracers.filter((t) => (t.t += 0.2) < 1.25);
    for (const t of tracers) {
      const a = Math.max(0, t.t - 0.3), b = Math.min(1, t.t);
      const at = (k) => [t.x0 + (t.x1 - t.x0) * k, t.y0 + (t.y1 - t.y0) * k];
      g.strokeStyle = "rgba(255,200,80,.9)";
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(...at(a));
      g.lineTo(...at(b));
      g.stroke();
      g.strokeStyle = "#fff";
      g.lineWidth = 2;
      g.stroke();
    }
    flashes = flashes.filter((f) => (f.a -= 0.14) > 0);
    for (const f of flashes) glow(f.x, f.y, f.r * (1.4 - f.a * 0.4), f.a);
    g.globalCompositeOperation = "source-over";
    running = parts.length + tracers.length + flashes.length > 0;
    if (running) requestAnimationFrame(loop);
    else g.clearRect(0, 0, cv.width, cv.height);
  }
  const start = () => {
    if (!running) {
      running = true;
      requestAnimationFrame(loop);
    }
  };
  const quake = (ms) => {
    const a = document.getElementById("app");
    a.classList.add("quake");
    clearTimeout(a.qt);
    a.qt = setTimeout(() => a.classList.remove("quake"), ms);
  };
  const flash = () => {
    if ($(".damage")) return;
    const d = document.createElement("div");
    d.className = "damage";
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 500);
  };
  return {
    shot(x, y) {
      const x0 = cv.width * (Math.random() < 0.5 ? -0.02 : 1.02), y0 = cv.height * rnd(0.7, 1);
      tracers.push({ x0, y0, x1: x, y1: y, t: 0 });
      flashes.push({ x: x0, y: y0, r: 170, a: 1 }, { x, y, r: 80, a: 1 });
      spark(x, y, 34, 15, 0.8, HOT);
      smoke(x, y, 2, 16);
      parts.push({ k: "shell", x: x0 < 0 ? 30 : cv.width - 30, y: y0, vx: (x0 < 0 ? 1 : -1) * rnd(3, 8), vy: rnd(-14, -8), r: 0, vr: rnd(-0.5, 0.5), life: 1.3, age: 0 });
      sfx.gun();
      flash();
      quake(220);
      if (navigator.vibrate) navigator.vibrate(60);
      start();
    },
    explode(x, y) {
      flashes.push({ x, y, r: 420, a: 1.3 });
      spark(x, y, 220, 26, 1.7, HOT);
      smoke(x, y, 26, 50);
      sfx.boom();
      flash();
      quake(900);
      if (navigator.vibrate) navigator.vibrate([300, 80, 300]);
      start();
    }
  };
})();
function floatEmoji(e, name) {
  const d = document.createElement("div");
  d.className = "float";
  d.style.left = 5 + Math.random() * 80 + "%";
  d.innerHTML = `${e}<small>${esc(name)}</small>`;
  document.body.append(d);
  setTimeout(() => d.remove(), 2600);
}
function barrage(ms) {
  const id = setInterval(() => fx.shot(innerWidth * (0.08 + Math.random() * 0.84), innerHeight * (0.15 + Math.random() * 0.75)), 100);
  const stop = () => {
    clearInterval(id);
    clearTimeout(t);
  };
  const t = setTimeout(stop, ms);
  return stop;
}
const logoHtml = (i) => `<img src="${esc(i.img)}" alt="">`;
function stageHtml(S, pickable) {
  const t = S.stage;
  if (!t) return "";
  if (t.kind === "grid") return `<div class="grid">${Array.from({ length: 9 }, (_, i) => `<button class="cell ${t.cell === i ? "right" : ""}" data-cell="${i}" ${pickable && (!pickable.only || pickable.only.includes(i)) ? "" : "disabled"}><small>${i + 1}</small>${t.cells ? t.cells[i] : ""}</button>`).join("")}</div>`;
  if (t.kind === "names" && t.items) return `<div class="tags">${t.items.map((i) => `<span>${esc(i.name)}</span>`).join("")}</div>`;
  if (t.kind === "logos" && t.items) return `<div class="logos">${t.items.map((i) => `<figure>${logoHtml(i)}<figcaption>${esc(i.name)}</figcaption></figure>`).join("")}</div>`;
  if (t.kind === "digits" && t.code) return `<div class="code" dir="ltr">${[...t.code].map((d) => `<span>${d}</span>`).join("")}</div>`;
  return "";
}
function confetti(n = 80) {
  const colors = ["#ffb020", "#ff6a00", "#ffe08a", "#fff", "#d0142c"];
  for (let i = 0; i < n; i++) {
    const c = document.createElement("u");
    c.className = "confetti";
    c.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % 5]};animation-delay:${Math.random() * 0.5}s;animation-duration:${1.6 + Math.random()}s`;
    document.body.append(c);
    setTimeout(() => c.remove(), 3200);
  }
}
function standings(S) {
  if (S.teams.length) return S.teams.map((t, i) => ({ name: t.name, score: t.score, coins: null, ids: S.players.filter((p) => p.team === i).map((p) => p.id), icon: "" }));
  const seen = {}, out = [];
  for (const p of S.players) {
    if (seen[p.id]) continue;
    const a = p.ally && S.players.find((x) => x.id === p.ally);
    seen[p.id] = true;
    if (a) seen[a.id] = true;
    out.push(a ? { name: `${p.name} 🤝 ${a.name}`, score: p.score + a.score, ids: [p.id, a.id], icon: p.avatar + a.avatar } : { name: p.name, score: p.score, ids: [p.id], icon: p.avatar });
  }
  return out.sort((x, y) => y.score - x.score);
}
const rankNo = (list, x) => 1 + list.filter((o) => o.score > x.score).length;
const medal = (n) => ["🥇", "🥈", "🥉"][n - 1] || n;
function fingerprint(seed, color = "#ffc24a") {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const r = () => (h = Math.imul(h, 1664525) + 1013904223 >>> 0) / 4294967296;
  const k1 = 2 + Math.floor(r() * 3), f1 = r() * 6.28, f2 = r() * 6.28;
  let paths = "";
  for (let i = 1; i <= 13; i++) {
    let d = "";
    for (let j = 0; j <= 72; j++) {
      const a = j / 72 * Math.PI * 2, w = 1 + 0.05 * Math.sin(k1 * a + f1 + i * 0.25) + 0.025 * Math.sin(7 * a + f2 + i);
      d += `${j ? "L" : "M"}${(60 + Math.cos(a) * i * 4.1 * w).toFixed(1)} ${(78 + Math.sin(a) * i * 5.6 * w - (13 - i) * 1.3).toFixed(1)}`;
    }
    paths += `<path d="${d}" stroke-dasharray="${(14 + r() * 60).toFixed(0)} ${(2 + r() * 5).toFixed(0)}" stroke-dashoffset="${(r() * 90).toFixed(0)}"/>`;
  }
  return `<svg class="print" viewBox="0 0 120 160" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round">${paths}</svg>`;
}
function newsBanner(m) {
  const d = document.createElement("div");
  d.className = "news " + m.kind;
  d.textContent = m.text;
  $$(".news").forEach((n) => n.remove());
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 4200);
  if (m.kind === "bomb") {
    fx.explode(innerWidth / 2, innerHeight / 2);
  } else if (m.kind === "betray") {
    sfx.bad();
  } else if (m.kind === "ally" || m.kind === "ask") sfx.go();
  else if (m.kind === "shield") sfx.buzz();
  else sfx.coin();
}
function coinRain(n = 28) {
  for (let i = 0; i < n; i++) {
    const c = document.createElement("u");
    c.className = "coin";
    c.style.left = Math.random() * 100 + "%";
    c.style.animationDelay = Math.random() * 0.7 + "s";
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 2800);
  }
}
