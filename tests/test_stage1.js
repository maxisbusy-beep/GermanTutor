/* Stage 1 — daily lesson builder: vocab ramp + review selection. */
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
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "engine.js"), "utf8"), { filename: "engine.js" });

let fails = 0;
function check(name, cond, extra) {
  if (cond) console.log("  ok   " + name);
  else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + extra : "")); }
}
function fresh() { load(); S = blankState(); loadVocab(); }
/* Answer every fresh word in a lesson correctly and let its schedule elapse,
   which is what a completed day looks like to the builder. */
function completeLesson(L, correct) {
  lessonVocabAll(L).forEach(w => {
    gradeItem("vocab", w.id, correct !== false, "x");
    const r = peek("vocab", w.id); r.due = Date.now() - 1000;
  });
}

console.log("\n== slot arithmetic ==");
fresh();
let L = buildVocabLesson("2026-08-16");
check("a lesson is exactly 30 slots", L.review.length + L.fresh.length === 30,
  L.review.length + "r + " + L.fresh.length + "f");
check("day one is all new — nothing to review yet", L.review.length === 0 && L.fresh.length === 30);
check("slots field reports the cap", L.slots === 30);
check("build is pure — nothing persisted", Object.keys(S.lessons).length === 0);
check("fresh words come from the front of the sequence",
  L.fresh[0] === vocabOrder()[0].id && L.fresh[29] === vocabOrder()[29].id);

console.log("\n== the mix ramps as review debt builds ==");
fresh();
const mix = [];
for (let d = 0; d < 8; d++) {
  const day = buildVocabLesson("d" + d);
  mix.push(day.review.length + "/" + day.fresh.length);
  completeLesson(day);
}
console.log("     review/new by day: " + mix.join("  "));
check("day 1 is pure new material", mix[0] === "0/30");
check("review appears once earlier words fall due", parseInt(mix[1]) > 0, mix[1]);
check("review share grows over the first week",
  parseInt(mix[7]) >= parseInt(mix[1]), mix[1] + " -> " + mix[7]);
check("every day still totals 30",
  mix.every(m => m.split("/").reduce((a,b) => +a + +b, 0) === 30), mix.join(" "));

console.log("\n== new-word floor ==");
fresh();
/* Bury the learner in due review: everything seen, everything overdue. */
vocabOrder().slice(0, 400).forEach(w => {
  const r = rec("vocab", w.id); r.seen = true; r.streak = 1; r.due = Date.now() - 86400000;
});
L = buildVocabLesson("flood");
check("heavy review never starves new material", L.fresh.length >= VOCAB_MIN_NEW, L.fresh.length);
check("review takes the rest of the slots", L.review.length === 30 - VOCAB_MIN_NEW, L.review.length);
check("still exactly 30", L.review.length + L.fresh.length === 30);

console.log("\n== 923-word guarantee: spillover, no loss, no duplication ==");
fresh();
const total = words.length;
const servedCount = {}; let days = 0, guard = 0;
while (pendingNewVocab().length && guard++ < 400) {
  const day = buildVocabLesson("s" + days);
  day.fresh.forEach(id => { servedCount[id] = (servedCount[id] || 0) + 1; });
  completeLesson(day);
  days++;
}
check("every word is eventually introduced",
  Object.keys(servedCount).length === total, Object.keys(servedCount).length + "/" + total);
check("no word is served as new twice",
  Object.values(servedCount).every(n => n === 1),
  Object.entries(servedCount).filter(([,n]) => n > 1).slice(0,3).map(([k,n]) => k+"x"+n).join(", "));
check("no word is dropped", pendingNewVocab().length === 0);
console.log("     " + total + " words introduced over " + days + " days (schedule flexed from the old fixed 31)");
check("the schedule flexed longer than the old fixed 31 decks", days > 31, days);

console.log("\n== spillover specifically ==");
fresh();
/* Force review to eat slots on day 2 and confirm the displaced words are the
   exact ones that lead day 3 — not skipped, not reordered. */
const d1 = buildVocabLesson("x1");
completeLesson(d1);
const d2 = buildVocabLesson("x2");
const expectedNext = pendingNewVocab().slice(d2.fresh.length, d2.fresh.length + 5).map(w => w.id);
check("day 2 gave some slots to review", d2.review.length > 0, d2.review.length);
completeLesson(d2);
const d3 = buildVocabLesson("x3");
check("day 3 resumes exactly where day 2 stopped",
  d3.fresh.slice(0, 5).join(",") === expectedNext.join(","),
  d3.fresh.slice(0,3).join(",") + " vs " + expectedNext.slice(0,3).join(","));

console.log("\n== end of the course ==");
fresh();
vocabOrder().slice(0, words.length - 3).forEach(w => {
  const r = rec("vocab", w.id); r.seen = true; r.streak = 3; r.due = Date.now() + 9e8;
});
L = buildVocabLesson("tail");
check("floor shrinks to whatever new material is left", L.fresh.length === 3, L.fresh.length);
check("lesson is short rather than padded when nothing is due",
  L.review.length + L.fresh.length <= 30 && L.fresh.length === 3);
fresh();
vocabOrder().forEach(w => { const r = rec("vocab", w.id); r.seen = true; r.streak = 3; r.due = Date.now() + 9e8; });
L = buildVocabLesson("empty");
check("all mastered and nothing due yields an empty lesson, not a crash",
  L.fresh.length === 0 && L.review.length === 0);

console.log("\n== review ordering is inherited, not reinvented ==");
fresh();
const pool = vocabOrder().slice(0, 60);
pool.forEach(w => { const r = rec("vocab", w.id); r.seen = true; r.streak = 1; r.due = Date.now() - 60000; });
setFlag("vocab", pool[40].id, true);
gradeItem("vocab", pool[50].id, false, "typo");
findError("vocab", pool[50].id).due = Date.now() - 1000;
L = buildVocabLesson("order");
check("flagged item leads the review block", L.review[0] === pool[40].id, L.review[0]);
check("due error-journal item is second", L.review[1] === pool[50].id, L.review[1]);
check("selectReviewSlots respects the cap", selectReviewSlots("vocab", 4).length === 4);
check("a zero or negative cap yields nothing",
  selectReviewSlots("vocab", 0).length === 0 && selectReviewSlots("vocab", -3).length === 0);
check("reviewQueue itself is untouched and still unbounded", reviewQueue("vocab").length > 24,
  reviewQueue("vocab").length);

console.log("\n== freezing and persistence ==");
fresh();
const dk = dateKey();
const first = getVocabLesson(dk);
check("first call persists the lesson", !!S.lessons[dk] && !!S.lessons[dk].vocab);
const snapshot = first.fresh.join(",");
lessonVocabAll(first).slice(0, 10).forEach(w => gradeItem("vocab", w.id, true));
check("answering items does not reshuffle the frozen day",
  getVocabLesson(dk).fresh.join(",") === snapshot);
check("a second call returns the same object, not a rebuild",
  getVocabLesson(dk) === S.lessons[dk].vocab);
const projected = getVocabLesson("2099-01-01", false);
check("commit:false projects without writing", !!projected && !S.lessons["2099-01-01"]);
check("lesson survives a reload", (function () {
  save();
  const before = S.lessons[dk].vocab.fresh.join(",");
  load();
  return S.lessons[dk] && S.lessons[dk].vocab.fresh.join(",") === before;
})());

console.log("\n== resolving and progress ==");
fresh();
L = getVocabLesson(dateKey());
check("lessonVocabAll resolves every id", lessonVocabAll(L).length === 30);
check("progress starts at zero", vocabLessonProgress(L).done === 0);
lessonVocabAll(L).slice(0, 12).forEach(w => gradeItem("vocab", w.id, true));
let p = vocabLessonProgress(L);
check("progress tracks answered items", p.done === 12 && p.total === 30, p.done + "/" + p.total);
check("progress percentage is sane", p.pct === 40, p.pct);
lessonVocabAll(L).forEach(w => gradeItem("vocab", w.id, true));
check("a fully answered lesson reads 100%", vocabLessonProgress(L).pct === 100);
/* an id that vanished from the vocabulary must not break resolution */
L.fresh.push("kein-solches-wort");
check("unknown ids are dropped rather than throwing", lessonVocabAll(L).length === 30);

console.log("\n== no regression in the systems Stage 1 sits on ==");
fresh();
const w1 = vocabOrder()[0];
gradeItem("vocab", w1.id, true);
check("mastery still needs spaced exposures", statusOf("vocab", w1.id) !== "mastered");
peek("vocab", w1.id).due = Date.now() - 1000; gradeItem("vocab", w1.id, true);
peek("vocab", w1.id).due = Date.now() - 1000; gradeItem("vocab", w1.id, true);
check("three spaced corrects still master a word", statusOf("vocab", w1.id) === "mastered");
gradeItem("vocab", w1.id, false, "nope");
check("error journal still fires", !!findError("vocab", w1.id));
check("streak still counts today", currentStreak() === 1, currentStreak());
check("blankState carries the new lessons bag", JSON.stringify(blankState().lessons) === "{}");
/* Inverted in Stage 7: these guarded the old deck system while it still ran
   alongside the builder. It is gone now, and staying gone is the assertion. */
check("the deck system is gone",
  typeof currentDay === "undefined" && typeof itemsForDay === "undefined" &&
  typeof newItemsForDay === "undefined" && typeof dayIntroduced === "undefined");
fresh();
check("the sequence is what drives new material instead",
  pendingNewVocab().length === words.length && pendingNewVocab()[0].id === vocabOrder()[0].id);

console.log("\n" + (fails ? "FAILED: " + fails : "ALL PASS"));
process.exit(fails ? 1 : 0);
