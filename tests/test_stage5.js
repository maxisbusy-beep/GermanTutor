/* Stage 5 — flag overflow across all three tracks, and the settled pacing floor. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const fakeEl = { addEventListener(){}, classList:{add(){},remove(){},toggle(){},contains(){return false}},
  style:{setProperty(){}}, set innerHTML(v){}, get innerHTML(){return ""},
  set textContent(v){}, get textContent(){return ""}, focus(){}, select(){}, appendChild(){}, remove(){},
  querySelector(){return null}, querySelectorAll(){return []}, dataset:{}, disabled:false, value:"" };
global.document = { getElementById: () => fakeEl, createElement: () => Object.create(fakeEl),
  addEventListener(){}, documentElement:{setAttribute(){},getAttribute(){return "dark"}}, querySelectorAll: () => [] };
global.window = { matchMedia: () => ({ matches:false }), scrollTo(){} };

/* Virtual clock: rotation depends on when an item was last practised, so the
   suite drives time explicitly rather than racing the real millisecond. */
const realNow = Date.now;
let clock = realNow();
Date.now = () => clock;
const DAY = 86400000;
const past = () => clock - 1000;
const future = () => clock + 9e8;

vm.runInThisContext(fs.readFileSync(path.join(__dirname, "engine.js"), "utf8"), { filename: "engine.js" });

let fails = 0;
function check(name, cond, extra) {
  if (cond) console.log("  ok   " + name);
  else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + extra : "")); }
}
function fresh() { clock = realNow(); load(); S = blankState(); loadVocab(); }

/* Mark `n` items of a track as learned and overdue. */
function seedDue(track, items, n) {
  items.slice(0, n).forEach(it => {
    const r = rec(track, it.id);
    r.seen = true; r.streak = 1; r.due = past(); r.last = clock - DAY;
  });
}
function flagAll(track, items, n) {
  items.slice(0, n).forEach(it => setFlag(track, it.id, true));
}
function splitBlock(track, ids) {
  const f = ids.filter(id => isFlagged(track, id)).length;
  return { flagged: f, scheduled: ids.length - f, total: ids.length };
}
const capFor = limit => Math.max(1, Math.round(limit * FLAG_SHARE));

console.log("\n== the bug Stage 5 exists to fix ==");
fresh();
seedDue("vocab", vocabOrder(), 300);
flagAll("vocab", vocabOrder(), 150);
let L = buildVocabLesson("starve");
let s = splitBlock("vocab", L.review);
console.log("     review block: " + s.flagged + " flagged + " + s.scheduled + " scheduled");
check("flagged material no longer takes the whole block", s.scheduled > 0, s.scheduled);
check("genuinely due material still gets served", s.scheduled === 30 - VOCAB_MIN_NEW - s.flagged,
  s.scheduled);
check("flagged is capped at its share", s.flagged <= capFor(VOCAB_SLOTS - VOCAB_MIN_NEW),
  s.flagged + " > " + capFor(VOCAB_SLOTS - VOCAB_MIN_NEW));
check("the block is still completely full", s.total === VOCAB_SLOTS - VOCAB_MIN_NEW, s.total);
check("new words are untouched by the flag load", L.fresh.length === VOCAB_MIN_NEW, L.fresh.length);
check("the day is still exactly 30", L.review.length + L.fresh.length === VOCAB_SLOTS);

console.log("\n== the split holds in every track ==");
fresh();
seedDue("grammar", grammarOrder(), 30);
flagAll("grammar", grammarOrder(), 20);
let G = buildGrammarLesson("g");
let gs = splitBlock("grammar", G.review);
check("grammar: scheduled rules still reach the block", gs.scheduled > 0, gs.scheduled);
check("grammar: flagged capped at its share", gs.flagged <= capFor(GRAMMAR_SLOTS), gs.flagged);
check("grammar: block still full", gs.total === GRAMMAR_SLOTS, gs.total);

fresh();
seedDue("idiom", idiomOrder(), 80);
flagAll("idiom", idiomOrder(), 60);
let I = buildIdiomLesson("i");
let is = splitBlock("idiom", I.review);
check("idioms: scheduled phrases still reach the block", is.scheduled > 0, is.scheduled);
check("idioms: flagged capped at its share",
  is.flagged <= capFor(IDIOM_SLOTS - IDIOM_NEW), is.flagged);
check("idioms: block still full", is.total === IDIOM_SLOTS - IDIOM_NEW, is.total);
check("idioms: the four new phrases survive the flag load",
  I.fresh.length === IDIOM_NEW, I.fresh.length);

console.log("\n== new material is never displaced by flags ==");
fresh();
seedDue("vocab", vocabOrder(), 400);
flagAll("vocab", vocabOrder(), 400);
check("vocabulary keeps its floor even when everything seen is flagged",
  buildVocabLesson("v").fresh.length === VOCAB_MIN_NEW);
fresh();
seedDue("grammar", grammarOrder(), 29);
flagAll("grammar", grammarOrder(), 29);
G = buildGrammarLesson("g2");
check("grammar keeps its one new rule", G.fresh.length === GRAMMAR_NEW, G.fresh.length);
check("grammar's new rule is not one of the flagged ones",
  !isFlagged("grammar", G.fresh[0]));
fresh();
seedDue("idiom", idiomOrder(), 90);
flagAll("idiom", idiomOrder(), 90);
check("idioms keep their four new phrases",
  buildIdiomLesson("i2").fresh.length === IDIOM_NEW);

console.log("\n== flagging one track cannot starve another ==");
fresh();
const cleanG = JSON.stringify(buildGrammarLesson("base"));
const cleanI = JSON.stringify(buildIdiomLesson("base"));
seedDue("vocab", vocabOrder(), 500);
flagAll("vocab", vocabOrder(), 500);
check("grammar's day is byte-identical after 500 vocabulary flags",
  JSON.stringify(buildGrammarLesson("base")) === cleanG);
check("idioms' day is byte-identical after 500 vocabulary flags",
  JSON.stringify(buildIdiomLesson("base")) === cleanI);
check("vocabulary itself still yields a full day",
  (function () { const l = buildVocabLesson("v2"); return l.review.length + l.fresh.length === VOCAB_SLOTS; })());

fresh();
/* every track flagged to the hilt at once */
seedDue("vocab", vocabOrder(), 300); flagAll("vocab", vocabOrder(), 300);
seedDue("grammar", grammarOrder(), 30); flagAll("grammar", grammarOrder(), 30);
seedDue("idiom", idiomOrder(), 100); flagAll("idiom", idiomOrder(), 100);
const day = {
  v: buildVocabLesson("all"), g: buildGrammarLesson("all"), i: buildIdiomLesson("all")
};
check("all three tracks still build a full day simultaneously",
  day.v.review.length + day.v.fresh.length === VOCAB_SLOTS &&
  day.g.review.length + day.g.fresh.length === GRAMMAR_SLOTS &&
  day.i.review.length + day.i.fresh.length === IDIOM_SLOTS,
  [day.v, day.g, day.i].map(l => l.review.length + "+" + l.fresh.length).join(" / "));

console.log("\n== rotation: a long flag list is worked through, not resampled ==");
fresh();
seedDue("vocab", vocabOrder(), 200);
flagAll("vocab", vocabOrder(), 60);
const reached = new Set();
const firstDay = [];
for (let d = 0; d < 10; d++) {
  const day2 = buildVocabLesson("r" + d);
  day2.review.forEach(id => { if (isFlagged("vocab", id)) reached.add(id); });
  if (d === 0) day2.review.forEach(id => { if (isFlagged("vocab", id)) firstDay.push(id); });
  lessonVocabAll(day2).forEach(w => gradeItem("vocab", w.id, true));
  clock += DAY;
}
check("every one of the 60 flagged words is reached within 10 days",
  reached.size === 60, reached.size + "/60");
check("day 2 is not a repeat of day 1", (function () {
  fresh();
  seedDue("vocab", vocabOrder(), 200);
  flagAll("vocab", vocabOrder(), 60);
  const d1 = buildVocabLesson("x1");
  lessonVocabAll(d1).forEach(w => gradeItem("vocab", w.id, true));
  clock += DAY;
  const d2 = buildVocabLesson("x2");
  const f1 = d1.review.filter(id => isFlagged("vocab", id));
  const f2 = d2.review.filter(id => isFlagged("vocab", id));
  return f2.some(id => f1.indexOf(id) < 0);
})());

console.log("\n== unused capacity flows to the other side ==");
fresh();
/* many flagged, nothing else due at all */
seedDue("vocab", vocabOrder(), 40);
flagAll("vocab", vocabOrder(), 40);
L = buildVocabLesson("flagsonly");
check("with no scheduled work, flagged fills the whole block",
  L.review.length === VOCAB_SLOTS - VOCAB_MIN_NEW &&
  L.review.every(id => isFlagged("vocab", id)), L.review.length);
fresh();
/* many due, only a couple flagged */
seedDue("vocab", vocabOrder(), 200);
flagAll("vocab", vocabOrder(), 2);
L = buildVocabLesson("mostlydue");
s = splitBlock("vocab", L.review);
check("with few flags, scheduled work fills the rest",
  s.flagged === 2 && s.total === VOCAB_SLOTS - VOCAB_MIN_NEW, JSON.stringify(s));
check("the two flagged items still lead the block",
  isFlagged("vocab", L.review[0]) && isFlagged("vocab", L.review[1]));

console.log("\n== block integrity ==");
fresh();
seedDue("vocab", vocabOrder(), 300);
flagAll("vocab", vocabOrder(), 150);
L = buildVocabLesson("dupes");
check("no item appears twice in a review block",
  new Set(L.review).size === L.review.length, L.review.length - new Set(L.review).size);
check("no item is both new and review",
  !L.fresh.some(id => L.review.indexOf(id) >= 0));
check("an item that is flagged AND error-due is counted once", (function () {
  fresh();
  seedDue("vocab", vocabOrder(), 50);
  const id = vocabOrder()[10].id;
  setFlag("vocab", id, true);
  gradeItem("vocab", id, false, "x");
  findError("vocab", id).due = past();
  const l = buildVocabLesson("both");
  return l.review.filter(x => x === id).length === 1;
})());
check("a zero or negative cap still yields nothing",
  selectReviewSlots("vocab", 0).length === 0 && selectReviewSlots("vocab", -5).length === 0);
check("unflagging returns an item to ordinary scheduling", (function () {
  fresh();
  seedDue("vocab", vocabOrder(), 100);
  flagAll("vocab", vocabOrder(), 100);
  const before = buildVocabLesson("f1").review.filter(id => isFlagged("vocab", id)).length;
  vocabOrder().slice(0, 100).forEach(w => setFlag("vocab", w.id, false));
  const after = buildVocabLesson("f2").review.filter(id => isFlagged("vocab", id)).length;
  return before > 0 && after === 0;
})());
check("FLAG_SHARE is a half", FLAG_SHARE === 0.5);

console.log("\n== the settled pacing floor ==");
fresh();
check("VOCAB_MIN_NEW is 12", VOCAB_MIN_NEW === 12, VOCAB_MIN_NEW);
L = buildVocabLesson("day1");
check("day one is still exactly 30 slots", L.review.length + L.fresh.length === VOCAB_SLOTS);
check("day one is still all new", L.fresh.length === VOCAB_SLOTS && L.review.length === 0);
check("under saturation the floor is exactly what is guaranteed", (function () {
  fresh();
  seedDue("vocab", vocabOrder(), 500);
  const l = buildVocabLesson("sat");
  return l.fresh.length === VOCAB_MIN_NEW && l.review.length === VOCAB_SLOTS - VOCAB_MIN_NEW;
})());

console.log("\n== the 923-word guarantee survives the new floor ==");
fresh();
const served = {}; let days = 0, guard = 0;
while (pendingNewVocab().length && guard++ < 500) {
  const l = buildVocabLesson("s" + days);
  l.fresh.forEach(id => { served[id] = (served[id] || 0) + 1; });
  lessonVocabAll(l).forEach(w => {
    gradeItem("vocab", w.id, true);
    peek("vocab", w.id).due = past();
  });
  days++;
}
check("every word is still introduced exactly once",
  Object.keys(served).length === words.length &&
  Object.values(served).every(n => n === 1), Object.keys(served).length + "/" + words.length);
check("no word is dropped", pendingNewVocab().length === 0);
console.log("     " + words.length + " words over " + days + " days at floor " + VOCAB_MIN_NEW);
check("the higher floor finishes sooner than floor 6 did", days < 150, days);

console.log("\n== the guarantee holds even for a heavy flagger ==");
fresh();
const served2 = {}; let days2 = 0, guard2 = 0;
while (pendingNewVocab().length && guard2++ < 500) {
  const l = buildVocabLesson("h" + days2);
  l.fresh.forEach(id => { served2[id] = (served2[id] || 0) + 1; });
  lessonVocabAll(l).forEach(w => {
    gradeItem("vocab", w.id, true);
    peek("vocab", w.id).due = past();
  });
  /* flag a slice of everything met so far, every single day */
  vocabOrder().filter(w => statusOf("vocab", w.id) !== "new").slice(0, 200)
    .forEach(w => setFlag("vocab", w.id, true));
  clock += DAY;
  days2++;
}
check("every word is still introduced exactly once while flagging heavily",
  Object.keys(served2).length === words.length &&
  Object.values(served2).every(n => n === 1), Object.keys(served2).length + "/" + words.length);
check("a heavy flagger is not slowed to a crawl", days2 <= days + 5, days2 + " vs " + days);

console.log("\n== no regression in stages 1, 3 and 4 ==");
fresh();
check("review ordering still puts flagged first, then error-due", (function () {
  const pool = vocabOrder().slice(0, 60);
  seedDue("vocab", pool, 60);
  setFlag("vocab", pool[40].id, true);
  gradeItem("vocab", pool[50].id, false, "typo");
  findError("vocab", pool[50].id).due = past();
  const l = buildVocabLesson("order");
  return l.review[0] === pool[40].id && l.review[1] === pool[50].id;
})());
check("all three tracks are still registered",
  LESSON_TRACKS.join(",") === "vocab,grammar,idiom");
check("selectReviewSlots still respects an explicit cap",
  selectReviewSlots("vocab", 4).length === 4);
check("reviewQueue itself is still unbounded and untouched",
  reviewQueue("vocab").length > 4, reviewQueue("vocab").length);

console.log("\n" + (fails ? "FAILED: " + fails : "ALL PASS"));
process.exit(fails ? 1 : 0);
