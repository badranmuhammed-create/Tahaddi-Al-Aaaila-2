// تحديات الذاكرة
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { toTokens } = require('./judge');

const pick = (a, n) => { const c = [...a]; const out = []; while (out.length < n && c.length) out.push(c.splice(crypto.randomInt(c.length), 1)[0]); return out; };

const SHAPES = [['🍌','الموز'],['🍎','التفاح'],['🚗','السيارة'],['⚽','الكرة'],['🔑','المفتاح'],['⌚','الساعة'],['✈️','الطائرة'],['🎸','الغيتار'],
  ['📷','الكاميرا'],['☂️','المظلة'],['🍉','البطيخ'],['🚲','الدراجة'],['💎','الألماس'],['🔔','الجرس'],['🕯️','الشمعة'],['⚓','المرساة'],['🍇','العنب'],['🎩','القبعة'],['✂️','المقص'],['🔦','المصباح اليدوي']];
const NAMES = ['أحمد','سارة','خالد','ليلى','عمر','نور','يوسف','مريم','كريم','هدى','سامر','رنا','طارق','دينا','ماهر','سلمى','وليد','ريم','فادي','هبة','جمال','لينا','باسل','أمل','رامي','ياسمين','زياد','سمير'];
// الشعارات: صور يرفعها المقدّم إلى public/logos (اسم الملف = اسم الشعار)
const LOGO_DIR = path.join(__dirname, 'public', 'logos');
const logoList = () => (fs.existsSync(LOGO_DIR) ? fs.readdirSync(LOGO_DIR) : []).filter(f => /\.(png|jpe?g|webp|svg)$/i.test(f))
  .map(f => ({ file: f, name: f.replace(/\.[^.]+$/, ''), img: '/logos/' + encodeURIComponent(f) }));

const make = {
  grid() {
    const cells = pick(SHAPES, 9), cell = crypto.randomInt(9), [e, n] = cells[cell];
    return { kind: 'grid', category: 'تحدي المواقع', intro: 'احفظوا أماكن الأشكال!', memo: 7000, time: 10000,
      cells: cells.map(c => c[0]), cell, q: `أين كان ${n}؟`, answer: `${e} في المربع رقم ${cell + 1}` };
  },
  names() {
    const items = pick(NAMES, 10).map(name => ({ name }));
    return { kind: 'names', category: 'تحدي الأسماء', intro: 'احفظوا الأسماء العشرة!', memo: 15000, time: 30000,
      items, need: 7, q: 'اذكر سبعة من الأسماء العشرة', answer: items.map(i => i.name).join('، ') };
  },
  logos() {
    const items = pick(logoList(), 8);
    return { kind: 'logos', category: 'تحدي الشعارات', intro: 'احفظوا أسماء الشعارات!', memo: 12000, time: 25000,
      items, need: 5, q: 'اذكر خمسة من الشعارات التي ظهرت', answer: items.map(i => i.name).join('، ') };
  },
  digits() {
    const code = Array.from({ length: 6 }, () => crypto.randomInt(10)).join('');
    const swap = s => { const a = [...s]; const i = crypto.randomInt(5); a[i + 1] = String((+a[i + 1] + 1 + crypto.randomInt(8)) % 10); return a.join(''); };
    const w1 = swap(code); let w2 = swap(code); while (w2 === w1) w2 = swap(code);
    return { kind: 'digits', category: 'تحدي الشيفرة', intro: 'احفظوا الشيفرة السرية!', memo: 5000, time: 12000,
      code, wrong: [w1, w2], q: 'أدخلوا الشيفرة السرية', answer: code };
  },
};

const loose = t => t.replace(/ا$/, 'ه');
function countItems(said, items) {
  const s = toTokens(said).map(loose);
  const words = new Set([...s, ...s.filter(w => w.startsWith('و')).map(w => w.slice(1))]);
  const joined = ' ' + s.join(' ') + ' ';
  const packed = s.join('');
  return items.filter(i => {
    const t = toTokens(i.name).map(loose), name = t.join('');
    // الأسماء المركبة تُقبل بمسافة أو بدونها (كوكا كولا / كوكاكولا)
    return words.has(name) || (t.length > 1 && joined.includes(' ' + t.join(' ') + ' ')) || (name.length >= 6 && packed.includes(name));
  }).length;
}
module.exports = { make, countItems, pick, logoList, LOGO_DIR };
