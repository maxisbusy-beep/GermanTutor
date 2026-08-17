/* Stage 3 — grammar track: 1 new rule + due review, exhaustion, calendar wiring. */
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

const PAST = Date.now() - 1000, FUTURE = Date.now() + 9e8;

/* Pass every rule in a grammar lesson and let its schedule elapse — what a
   finished grammar day looks like to the builder the following morning. */
function completeGrammar(L, correct) {
  lessonGrammarAll(L).forEach(g => {
    gradeItem("grammar", g.id, correct !== false, "x");
    peek("grammar", g.id).due = PAST;
  });
}
/* Every rule seen once: introduced, but nowhere near mastered. */
function introduceAll(due) {
  GRAMMAR.forEach(g => {
    const r = rec("grammar", g.id);
    r.seen = true; r.streak = 1; r.due = due === undefined ? FUTURE : due;
  });
}
function masterAll(due) {
  GRAMMAR.forEach(g => {
    const r = rec("grammar", g.id);
    r.seen = true; r.streak = MASTER_AT; r.due = due === undefined ? FUTURE : due;
  });
}
function keyOffset(n) {
  const d = parseKey(dateKey());
  d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

console.log("\n== grammar slot arithmetic ==");
fresh();
let G = buildGrammarLesson("2026-08-16");
check("day one is exactly one new rule", G.fresh.length === 1, G.fresh.length);
check("day one has nothing to review yet", G.review.length === 0, G.review.length);
check("the new rule is the front of the sequence", G.fresh[0] === grammarOrder()[0].id, G.fresh[0]);
check("slots field reports the cap", G.slots === GRAMMAR_SLOTS);
check("the cap is 1 new + 4 due, as chosen", GRAMMAR_SLOTS === 5 && GRAMMAR_NEW === 1);
check("build is pure — nothing persisted", Object.keys(S.lessons).length === 0);

console.log("\n== the ramp, and the cap ==");
fresh();
const mix = [];
for (let d = 0; d < 12; d++) {
  const day = buildGrammarLesson("g" + d);
  mix.push(day.review.length + "/" + day.fresh.length);
  completeGrammar(day);
}
console.log("     review/new by day: " + mix.join("  "));
check("day 1 is the new rule alone", mix[0] === "0/1");
check("review appears once earlier rules fall due", parseInt(mix[1]) > 0, mix[1]);
check("one new rule every day while rules remain",
  mix.every(m => m.split("/")[1] === "1"), mix.join(" "));
check("no day ever exceeds the cap",
  mix.every(m => m.split("/").reduce((a, b) => +a + +b, 0) <= GRAMMAR_SLOTS), mix.join(" "));
check("review saturates at 4 once there is enough debt",
  parseInt(mix[11]) === GRAMMAR_SLOTS - 1, mix[11]);

console.log("\n== every rule introduced exactly once ==");
fresh();
const served = {}; let gdays = 0, guard = 0;
while (pendingNewGrammar().length && guard++ < 200) {
  const day = buildGrammarLesson("r" + gdays);
  day.fresh.forEach(id => { served[id] = (served[id] || 0) + 1; });
  completeGrammar(day);
  gdays++;
}
check("every rule is eventually introduced",
  Object.keys(served).length === GRAMMAR.length, Object.keys(served).length + "/" + GRAMMAR.length);
check("no rule is served as new twice", Object.values(served).every(n => n === 1),
  Object.entries(served).filter(([, n]) => n > 1).map(([k]) => k).join(", "));
check("no rule is dropped", pendingNewGrammar().length === 0);
check("one rule a day means exactly " + GRAMMAR.length + " days", gdays === GRAMMAR.length, gdays);
check("a fresh rule is never also in the review block",
  (function () {
    fresh();
    for (let i = 0; i < 10; i++) {
      const day = buildGrammarLesson("o" + i);
      if (day.fresh.some(id => day.review.indexOf(id) >= 0)) return false;
      completeGrammar(day);
    }
    return true;
  })());

console.log("\n== exhaustion: introduced vs mastered ==");
fresh();
check("message is empty while new rules remain", grammarExhaustion() === "");
introduceAll(FUTURE);
G = buildGrammarLesson("done-intro");
check("no new rule is offered once all are introduced", G.fresh.length === 0, G.fresh.length);
check("card reads INTRODUCED, not mastered",
  grammarExhaustion() === "All 30 rules introduced — review only.", grammarExhaustion());
masterAll(FUTURE);
check("card reads MASTERED once every rule is mastered",
  grammarExhaustion() === "All 30 rules mastered — review only.", grammarExhaustion());
G = buildGrammarLesson("all-mastered-quiet");
check("all mastered and nothing due yields an empty lesson, not a crash",
  G.fresh.length === 0 && G.review.length === 0);
/* the load-bearing half of the decision: mastery is not permanent */
gradeItem("grammar", GRAMMAR[7].id, false, "2/3");
check("one fumbled maintenance review reverts the message to INTRODUCED",
  grammarExhaustion() === "All 30 rules introduced — review only.", grammarExhaustion());
check("that rule is immediately due again", statusOf("grammar", GRAMMAR[7].id) !== "mastered");
G = buildGrammarLesson("after-slip");
check("and it comes back as review, with still no new rule",
  G.review.length === 1 && G.review[0] === GRAMMAR[7].id && G.fresh.length === 0,
  G.review.join(",") + " / " + G.fresh.join(","));

console.log("\n== review-only is not the same as finished ==");
fresh();
masterAll(PAST);
G = buildGrammarLesson("maintenance");
check("mastered rules still come back on the maintenance schedule",
  G.review.length === GRAMMAR_SLOTS, G.review.length);
check("and no new rule is invented to pad the day", G.fresh.length === 0);

console.log("\n== overflow waits its turn, nothing is lost ==");
fresh();
introduceAll(PAST);
check("all 30 rules are due", reviewQueue("grammar").length === GRAMMAR.length,
  reviewQueue("grammar").length);
G = buildGrammarLesson("flood");
check("only the cap is served", G.review.length === GRAMMAR_SLOTS, G.review.length);
check("the unserved 25 stay due rather than vanishing",
  reviewQueue("grammar").length === GRAMMAR.length, reviewQueue("grammar").length);
const tomorrowIfUntouched = buildGrammarLesson("flood2");
check("an untouched day rebuilds the same head of the queue",
  tomorrowIfUntouched.review.join(",") === G.review.join(","));

console.log("\n== review ordering is inherited, not reinvented ==");
fresh();
introduceAll(PAST);
setFlag("grammar", GRAMMAR[20].id, true);
gradeItem("grammar", GRAMMAR[25].id, false, "1/3");
findError("grammar", GRAMMAR[25].id).due = PAST;
G = buildGrammarLesson("order");
check("a flagged rule leads the review block", G.review[0] === GRAMMAR[20].id, G.review[0]);
check("a due error-journal rule is second", G.review[1] === GRAMMAR[25].id, G.review[1]);

console.log("\n== freezing and persistence ==");
fresh();
const dk = dateKey();
const firstG = getGrammarLesson(dk);
check("first call persists under bag.grammar", !!S.lessons[dk] && !!S.lessons[dk].grammar);
check("vocabulary and grammar share one day bag without colliding", (function () {
  const v = getVocabLesson(dk);
  return !!S.lessons[dk].vocab && !!S.lessons[dk].grammar &&
    S.lessons[dk].vocab !== S.lessons[dk].grammar && v.fresh.length === VOCAB_SLOTS;
})());
const gsnap = firstG.fresh.join(",");
gradeItem("grammar", firstG.fresh[0], true, "");
check("answering does not reshuffle the frozen day",
  getGrammarLesson(dk).fresh.join(",") === gsnap);
check("a second call returns the same object, not a rebuild",
  getGrammarLesson(dk) === S.lessons[dk].grammar);
check("commit:false projects without writing",
  !!getGrammarLesson("2099-02-02", false) && !S.lessons["2099-02-02"]);
check("lesson survives a reload", (function () {
  save();
  const before = S.lessons[dk].grammar.fresh.join(",");
  load();
  return S.lessons[dk] && S.lessons[dk].grammar && S.lessons[dk].grammar.fresh.join(",") === before;
})());

console.log("\n== resolving and progress ==");
fresh();
introduceAll(PAST);
G = getGrammarLesson(dateKey());
check("lessonGrammarAll resolves every id", lessonGrammarAll(G).length === GRAMMAR_SLOTS);
check("progress starts at zero", grammarLessonProgress(G).done === 0);
lessonGrammarAll(G).slice(0, 2).forEach(g => gradeItem("grammar", g.id, true, ""));
let gp = grammarLessonProgress(G);
check("progress tracks answered rules", gp.done === 2 && gp.total === 5, gp.done + "/" + gp.total);
check("progress percentage is sane", gp.pct === 40, gp.pct);
lessonGrammarAll(G).forEach(g => gradeItem("grammar", g.id, true, ""));
check("a fully answered lesson reads 100%", grammarLessonProgress(G).pct === 100);
G.fresh.push("gXX-keine-solche-regel");
check("unknown ids are dropped rather than throwing", lessonGrammarAll(G).length === GRAMMAR_SLOTS);

console.log("\n== the calendar now spans both tracks ==");
fresh();
const today = dateKey();
const VL = getVocabLesson(today), GL = getGrammarLesson(today);
check("a freshly built day reads Ready", lessonState(today) === "today", lessonState(today));
lessonVocabAll(VL).forEach(w => gradeItem("vocab", w.id, true));
check("vocabulary finished but grammar not is In progress",
  lessonState(today) === "partial", lessonState(today));
lessonGrammarAll(GL).forEach(g => gradeItem("grammar", g.id, true, ""));
check("both tracks finished reads Completed", lessonState(today) === "done", lessonState(today));
check("day progress sums the tracks",
  lessonDayProgress(today).total === VOCAB_SLOTS + 1, lessonDayProgress(today).total);
check("mastery spans both tracks", (function () {
  const m = lessonMastery(today);
  return m.total === VOCAB_SLOTS + 1;
})(), JSON.stringify(lessonMastery(today)));

console.log("\n== a Stage 2 save (vocabulary lesson only) still behaves ==");
fresh();
const oldDay = keyOffset(-3);
lessonBag(oldDay).vocab = buildVocabLesson(oldDay);
/* Was "Missed". A lesson record is written the moment the home screen renders
   it, so a past plan with nothing done proves only that the app was opened —
   it is "Not started", not a failure. */
check("a vocab-only past day with nothing done reads Not started",
  lessonState(oldDay) === "notstarted", lessonState(oldDay));
lessonVocabAll(S.lessons[oldDay].vocab).forEach(w => gradeItem("vocab", w.id, true));
check("finishing it reads Completed without a grammar lesson present",
  lessonState(oldDay) === "done", lessonState(oldDay));
check("a past date with no lesson at all still reads none",
  lessonState(keyOffset(-9)) === "none", lessonState(keyOffset(-9)));
check("a future date still reads future", lessonState(keyOffset(4)) === "future");

console.log("\n== no regression in Stage 1 ==");
fresh();
check("vocabulary wrappers still delegate to the generic layer", (function () {
  const L = buildVocabLesson("x");
  return lessonVocabAll(L).length === lessonAll("vocab", L).length &&
    lessonVocabAll(L).length === VOCAB_SLOTS &&
    vocabLessonProgress(L).total === lessonProgress("vocab", L).total;
})());
check("the word index is re-read, not captured at load", (function () {
  const L = buildVocabLesson("y");
  loadVocab();                       /* replaces wordById wholesale */
  return lessonVocabAll(L).length === VOCAB_SLOTS;
})());
check("grammar is registered in the shared track list",
  LESSON_TRACKS.indexOf("grammar") >= 0, LESSON_TRACKS.join(","));
check("the deck system is gone",
  typeof currentDay === "undefined" && typeof itemsForDay === "undefined" &&
  typeof newItemsForDay === "undefined" && typeof dayIntroduced === "undefined");
check("the single-rule entry point survives for the scenario decks",
  typeof openGrammarRule === "function" && typeof openGrammarLesson === "function");
check("it addresses a rule by id, not by day number", (function () {
  gSession.queue = []; gSession.qi = 0;
  openGrammarRule(GRAMMAR[3].id);
  return gSession.lesson && gSession.lesson.id === GRAMMAR[3].id;
})());
check("streak still counts today", currentStreak() === 0 || currentStreak() === 1, currentStreak());

console.log("\n" + (fails ? "FAILED: " + fails : "ALL PASS"));
process.exit(fails ? 1 : 0);
