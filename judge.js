// مقارنة الإجابة المنطوقة بالإجابة الصحيحة مع التسامح في الهمزات والتشكيل و"ال" والأرقام
const UNITS = { 'صفر':0,'واحد':1,'واحده':1,'اثنان':2,'اثنين':2,'اثنتين':2,'اثنتان':2,'تنين':2,'ثلاثه':3,'ثلاث':3,'تلاته':3,'تلات':3,
 'اربعه':4,'اربع':4,'خمسه':5,'خمس':5,'سته':6,'ست':6,'سبعه':7,'سبع':7,'ثمانيه':8,'ثماني':8,'ثمان':8,'تمانيه':8,'تمنيه':8,
 'احد':1,'احدي':1,'اثني':2,'الف':1000,
 'تسعه':9,'تسع':9,'عشره':10,'عشر':10 };
const TENS = { 'عشرين':20,'عشرون':20,'ثلاثين':30,'ثلاثون':30,'اربعين':40,'اربعون':40,'خمسين':50,'خمسون':50,'ستين':60,'ستون':60,
 'سبعين':70,'سبعون':70,'ثمانين':80,'ثمانون':80,'تسعين':90,'تسعون':90 };
const HUNDREDS = { 'مئه':100,'مايه':100,'ميه':100,'مائه':100,'مييه':100,'مئتين':200,'مئتان':200,'مائتين':200,'مائتان':200,'ميتين':200,
 'ثلاثمئه':300,'ثلاثمايه':300,'ثلاثمائه':300,'تسعمئه':900,'تسعمائه':900 };

function clean(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/₂/g, '2')
    .replace(/[^\p{L}\p{N}\- ]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
}
// بعد التنظيف تصير "مئة" = "مييه"
const H = {}; for (const [k, v] of Object.entries(HUNDREDS)) H[clean(k)] = v;

function toTokens(s) {
  const out = []; let num = null;
  const flush = () => { if (num !== null) { out.push(String(num)); num = null; } };
  for (let w of clean(s).split(' ')) {
    if (!w) continue;
    let bare = w, joined = false;
    if (num !== null && w.startsWith('و') && w !== 'واحد' && w !== 'واحده') { bare = w.slice(1); joined = true; }
    const v = H[bare] ?? TENS[bare] ?? UNITS[bare];
    if (v !== undefined) {
      if (num === null) num = v;
      else if (v === 100 && num < 10) num *= 100;
      else if (joined || (num >= 100 && v < 100) || (num < 10 && v >= 20)) num += v;
      else if (v === 10 && num < 10) num += 10;
      else { flush(); num = v; }
      continue;
    }
    flush();
    if (w.startsWith('ال') && w.length > 3) w = w.slice(2);
    out.push(w);
  }
  flush();
  return out;
}
const has = (hay, needle) => needle.length > 0 && (' ' + hay.join(' ') + ' ').includes(' ' + needle.join(' ') + ' ');

function isCorrect(said, question) {
  const s = toTokens(said);
  if (!s.length) return false;
  const good = [question.answer, ...(question.accept || [])].map(toTokens);
  if (!good.some(g => has(s, g))) return false;
  // من يذكر الخيار الخاطئ مع الصحيح لا تُحتسب له
  return !(question.wrong || []).map(toTokens).some(w => has(s, w) && !good.some(g => has(w, g) || has(g, w)));
}
module.exports = { isCorrect, toTokens };
