/* Realistic pacing simulation: a virtual clock advancing one real day per
   lesson, so SRS intervals (10min / 1d / 3d / 7d / 21d / 60d) actually apply
   instead of everything being force-expired. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const store = {};
global.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k,v)=>{store[k]=String(v);}, removeItem: k=>{delete store[k];} };
const fakeEl = { addEventListener(){}, classList:{add(){},remove(){},toggle(){},contains(){return false}},
  style:{setProperty(){}}, set innerHTML(v){}, get innerHTML(){return ""}, set textContent(v){}, get textContent(){return ""},
  focus(){}, select(){}, appendChild(){}, remove(){}, querySelector(){return null}, querySelectorAll(){return []}, dataset:{}, disabled:false, value:"" };
global.document = { getElementById: () => fakeEl, createElement: () => Object.create(fakeEl), addEventListener(){},
  documentElement:{setAttribute(){},getAttribute(){return "dark"}}, querySelectorAll: () => [] };
global.window = { matchMedia: () => ({ matches:false }) };

const realNow = Date.now;
let clock = realNow();
Date.now = () => clock;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "engine.js"), "utf8"), { filename: "engine.js" });

const DAY = 86400000;
function run(minNew, accuracy) {
  load(); S = blankState(); loadVocab();
  VOCAB_MIN_NEW = minNew;
  clock = realNow();
  const shape = [];
  let day = 0, introduced = 0;
  while (pendingNewVocab().length && day < 2000) {
    const L = buildVocabLesson("d" + day);
    shape.push([L.review.length, L.fresh.length]);
    introduced += L.fresh.length;
    /* Answer the day's slots. A wrong answer resets the streak, exactly as a
       real miss would, so review debt is earned rather than assumed. */
    lessonVocabAll(L).forEach((w, i) => {
      const right = ((i * 7919) % 100) < accuracy;
      gradeItem("vocab", w.id, right, right ? "" : "x");
    });
    clock += DAY;
    day++;
  }
  const mastered = words.filter(w => statusOf("vocab", w.id) === "mastered").length;
  return { days: day, shape, mastered, introduced };
}

function report(label, r) {
  const wk = n => { const s = r.shape.slice(n*7, n*7+7); if (!s.length) return "–";
    const nw = s.reduce((a,b)=>a+b[1],0)/s.length; return nw.toFixed(1); };
  console.log("\n" + label);
  console.log("  days to introduce all " + words.length + " words: " + r.days);
  console.log("  avg NEW words/day  wk1=" + wk(0) + "  wk2=" + wk(1) + "  wk4=" + wk(3) +
              "  wk8=" + wk(7) + "  wk12=" + wk(11));
  console.log("  first 10 days (review/new): " + r.shape.slice(0,10).map(s=>s[0]+"/"+s[1]).join("  "));
  console.log("  mastered by the end: " + r.mastered + "/" + words.length);
}

console.log("=== realistic pacing, one lesson per calendar day ===");
report("floor 6, 85% accuracy (current setting)", run(6, 85));
report("floor 6, 70% accuracy (more misses = more review debt)", run(6, 70));
report("floor 10, 85% accuracy", run(10, 85));
report("floor 15, 85% accuracy", run(15, 85));

/* The comparison above stops each floor on the day IT happens to finish
   introducing, which flatters the slow settings — they are judged after less
   elapsed time. This one holds the calendar fixed instead: same number of the
   learner's days, different pacing, so the columns are actually comparable. */
function runFixed(minNew, accuracy, horizon) {
  load(); S = blankState(); loadVocab();
  VOCAB_MIN_NEW = minNew;
  clock = realNow();
  let introducedOn = null;
  for (let day = 0; day < horizon; day++) {
    const L = buildVocabLesson("d" + day);
    lessonVocabAll(L).forEach((w, i) => {
      const right = ((i * 7919) % 100) < accuracy;
      gradeItem("vocab", w.id, right, right ? "" : "x");
    });
    if (introducedOn === null && !pendingNewVocab().length) introducedOn = day + 1;
    clock += DAY;
  }
  return {
    introducedOn,
    seen: words.filter(w => statusOf("vocab", w.id) !== "new").length,
    mastered: words.filter(w => statusOf("vocab", w.id) === "mastered").length
  };
}

console.log("\n\n=== same calendar, different floors (85% accuracy) ===");
console.log("  'introduced' = all " + 923 + " words met at least once");
[90, 180, 365].forEach(h => {
  console.log("\n  after " + h + " days:");
  console.log("    floor   met   mastered   all introduced by");
  [6, 8, 10, 12, 15].forEach(f => {
    const r = runFixed(f, 85, h);
    console.log("     " + String(f).padStart(2) + "    " + String(r.seen).padStart(4) +
      "     " + String(r.mastered).padStart(4) + "       " +
      (r.introducedOn ? "day " + r.introducedOn : "not yet"));
  });
});

console.log("\n=== a heavily flagged learner (Stage 5) ===");
(function () {
  load(); S = blankState(); loadVocab();
  VOCAB_MIN_NEW = 6;
  clock = realNow();
  /* 40 days of normal study, then flag 120 words for extra practice. */
  for (let day = 0; day < 40; day++) {
    const L = buildVocabLesson("d" + day);
    lessonVocabAll(L).forEach((w, i) => gradeItem("vocab", w.id, ((i * 7919) % 100) < 85, "x"));
    clock += DAY;
  }
  words.filter(w => statusOf("vocab", w.id) !== "new").slice(0, 120)
    .forEach(w => setFlag("vocab", w.id, true));
  const distinctFlagged = new Set();
  let scheduledServed = 0, newServed = 0;
  for (let day = 0; day < 14; day++) {
    const L = buildVocabLesson("f" + day);
    newServed += L.fresh.length;
    L.review.forEach(id => {
      if (isFlagged("vocab", id)) distinctFlagged.add(id); else scheduledServed++;
    });
    lessonVocabAll(L).forEach((w, i) => gradeItem("vocab", w.id, ((i * 7919) % 100) < 85, "x"));
    clock += DAY;
  }
  console.log("  120 words flagged, then 14 more days:");
  console.log("    distinct flagged words actually reached: " + distinctFlagged.size + "/120");
  console.log("    non-flagged due items still served:      " + scheduledServed);
  console.log("    new words still introduced:              " + newServed);
})();
