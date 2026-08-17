/* Stage 4 — Redewendungen: 4 new a day in frequency order, due review behind. */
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
/* showView() scrolls the page, so the drill tests below need these stubs. */
global.window = { matchMedia: () => ({ matches:false }), scrollTo(){} };
global.scrollTo = () => {};
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "engine.js"), "utf8"), { filename: "engine.js" });

let fails = 0;
function check(name, cond, extra) {
  if (cond) console.log("  ok   " + name);
  else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + extra : "")); }
}
function fresh() { load(); S = blankState(); loadVocab(); }

const PAST = Date.now() - 1000, FUTURE = Date.now() + 9e8;

function completeIdioms(L, correct) {
  lessonIdiomAll(L).forEach(i => {
    gradeItem("idiom", i.id, correct !== false, "x");
    peek("idiom", i.id).due = PAST;
  });
}
function introduceAllIdioms(due) {
  IDIOMS.forEach(i => {
    const r = rec("idiom", i.id);
    r.seen = true; r.streak = 1; r.due = due === undefined ? FUTURE : due;
  });
}
function masterAllIdioms(due) {
  IDIOMS.forEach(i => {
    const r = rec("idiom", i.id);
    r.seen = true; r.streak = MASTER_AT; r.due = due === undefined ? FUTURE : due;
  });
}
function keyOffset(n) {
  const d = parseKey(dateKey());
  d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

console.log("\n== idiom slot arithmetic ==");
fresh();
let I = buildIdiomLesson("2026-08-16");
check("day one is exactly four new phrases", I.fresh.length === 4, I.fresh.length);
check("day one has nothing to review yet", I.review.length === 0, I.review.length);
check("the cap is 4 new + 8 due, as chosen", IDIOM_SLOTS === 12 && IDIOM_NEW === 4);
check("slots field reports the cap", I.slots === IDIOM_SLOTS);
check("build is pure — nothing persisted", Object.keys(S.lessons).length === 0);

console.log("\n== frequency order is the sequence ==");
fresh();
check("phrases come from the front of the stored order",
  I.fresh.join(",") === idiomOrder().slice(0, 4).map(i => i.id).join(","), I.fresh.join(","));
check("that front is the most common phrases, i001 first",
  I.fresh[0] === "i001" && idiomById["i001"].phrase === "Das ist mir Wurst.", I.fresh[0]);
check("the stored array is untouched, not re-sorted",
  idiomOrder() === IDIOMS && IDIOMS[0].id === "i001");

console.log("\n== the ramp, and the cap ==");
fresh();
const mix = [];
for (let d = 0; d < 10; d++) {
  const day = buildIdiomLesson("i" + d);
  mix.push(day.review.length + "/" + day.fresh.length);
  completeIdioms(day);
}
console.log("     review/new by day: " + mix.join("  "));
check("day 1 is the four new phrases alone", mix[0] === "0/4");
check("review appears once earlier phrases fall due", parseInt(mix[1]) > 0, mix[1]);
check("four new every day while phrases remain",
  mix.every(m => m.split("/")[1] === "4"), mix.join(" "));
check("no day ever exceeds the cap",
  mix.every(m => m.split("/").reduce((a, b) => +a + +b, 0) <= IDIOM_SLOTS), mix.join(" "));
check("review saturates at 8 once there is enough debt",
  parseInt(mix[9]) === IDIOM_SLOTS - IDIOM_NEW, mix[9]);

console.log("\n== every phrase introduced exactly once ==");
fresh();
const served = {}; let idays = 0, guard = 0;
while (pendingNewIdioms().length && guard++ < 400) {
  const day = buildIdiomLesson("p" + idays);
  day.fresh.forEach(id => { served[id] = (served[id] || 0) + 1; });
  completeIdioms(day);
  idays++;
}
check("every phrase is eventually introduced",
  Object.keys(served).length === IDIOMS.length, Object.keys(served).length + "/" + IDIOMS.length);
check("no phrase is served as new twice", Object.values(served).every(n => n === 1),
  Object.entries(served).filter(([, n]) => n > 1).map(([k]) => k).join(", "));
check("no phrase is dropped", pendingNewIdioms().length === 0);
check("four a day means exactly " + (IDIOMS.length / IDIOM_NEW) + " days",
  idays === IDIOMS.length / IDIOM_NEW, idays);
check("a fresh phrase is never also in the review block", (function () {
  fresh();
  for (let i = 0; i < 10; i++) {
    const day = buildIdiomLesson("d" + i);
    if (day.fresh.some(id => day.review.indexOf(id) >= 0)) return false;
    completeIdioms(day);
  }
  return true;
})());

console.log("\n== exhaustion: introduced vs mastered ==");
fresh();
check("message is empty while new phrases remain", idiomExhaustion() === "");
introduceAllIdioms(FUTURE);
I = buildIdiomLesson("done-intro");
check("no new phrase is offered once all are introduced", I.fresh.length === 0, I.fresh.length);
check("card reads INTRODUCED, not mastered",
  idiomExhaustion() === "All 100 phrases introduced — review only.", idiomExhaustion());
masterAllIdioms(FUTURE);
check("card reads MASTERED once every phrase is mastered",
  idiomExhaustion() === "All 100 phrases mastered — review only.", idiomExhaustion());
I = buildIdiomLesson("quiet");
check("all mastered and nothing due yields an empty lesson, not a crash",
  I.fresh.length === 0 && I.review.length === 0);
gradeItem("idiom", IDIOMS[42].id, false, "x");
check("one fumbled maintenance review reverts the message to INTRODUCED",
  idiomExhaustion() === "All 100 phrases introduced — review only.", idiomExhaustion());
I = buildIdiomLesson("after-slip");
check("and it comes back as review, with still no new phrase",
  I.review.length === 1 && I.review[0] === IDIOMS[42].id && I.fresh.length === 0,
  I.review.join(",") + " / " + I.fresh.join(","));

console.log("\n== the shared exhaustion helper serves both tracks ==");
fresh();
check("grammar still reads rules, idioms read phrases", (function () {
  GRAMMAR.forEach(g => { const r = rec("grammar", g.id); r.seen = true; r.streak = 1; r.due = FUTURE; });
  introduceAllIdioms(FUTURE);
  return grammarExhaustion() === "All 30 rules introduced — review only." &&
    idiomExhaustion() === "All 100 phrases introduced — review only.";
})(), grammarExhaustion() + " | " + idiomExhaustion());
check("the two tracks are independent", (function () {
  fresh();
  introduceAllIdioms(FUTURE);
  return idiomExhaustion() !== "" && grammarExhaustion() === "";
})());

console.log("\n== overflow waits its turn, nothing is lost ==");
fresh();
introduceAllIdioms(PAST);
check("all 100 phrases are due", reviewQueue("idiom").length === IDIOMS.length,
  reviewQueue("idiom").length);
I = buildIdiomLesson("flood");
check("only the cap is served", I.review.length === IDIOM_SLOTS, I.review.length);
check("no new phrase is squeezed out — there are none left", I.fresh.length === 0);
check("the unserved 88 stay due rather than vanishing",
  reviewQueue("idiom").length === IDIOMS.length, reviewQueue("idiom").length);

console.log("\n== new phrases keep their four slots under heavy review ==");
fresh();
/* half the phrases learned and all overdue, half still unseen */
IDIOMS.slice(0, 50).forEach(i => { const r = rec("idiom", i.id); r.seen = true; r.streak = 1; r.due = PAST; });
I = buildIdiomLesson("pressure");
check("heavy review never starves new material", I.fresh.length === IDIOM_NEW, I.fresh.length);
check("review takes the rest of the slots", I.review.length === IDIOM_SLOTS - IDIOM_NEW, I.review.length);
check("still exactly the cap", I.review.length + I.fresh.length === IDIOM_SLOTS);

console.log("\n== review ordering is inherited, not reinvented ==");
fresh();
introduceAllIdioms(PAST);
setFlag("idiom", IDIOMS[70].id, true);
gradeItem("idiom", IDIOMS[80].id, false, "x");
findError("idiom", IDIOMS[80].id).due = PAST;
I = buildIdiomLesson("order");
check("a flagged phrase leads the review block", I.review[0] === IDIOMS[70].id, I.review[0]);
check("a due error-journal phrase is second", I.review[1] === IDIOMS[80].id, I.review[1]);

console.log("\n== freezing and persistence ==");
fresh();
const dk = dateKey();
const firstI = getIdiomLesson(dk);
check("first call persists under bag.idiom", !!S.lessons[dk] && !!S.lessons[dk].idiom);
check("all three tracks share one day bag without colliding", (function () {
  getVocabLesson(dk); getGrammarLesson(dk);
  const b = S.lessons[dk];
  return !!b.vocab && !!b.grammar && !!b.idiom &&
    b.vocab !== b.grammar && b.grammar !== b.idiom &&
    b.vocab.fresh.length === VOCAB_SLOTS && b.grammar.fresh.length === GRAMMAR_NEW &&
    b.idiom.fresh.length === IDIOM_NEW;
})());
const isnap = firstI.fresh.join(",");
gradeItem("idiom", firstI.fresh[0], true, "");
check("answering does not reshuffle the frozen day",
  getIdiomLesson(dk).fresh.join(",") === isnap);
check("a second call returns the same object, not a rebuild",
  getIdiomLesson(dk) === S.lessons[dk].idiom);
check("commit:false projects without writing",
  !!getIdiomLesson("2099-03-03", false) && !S.lessons["2099-03-03"]);
check("lesson survives a reload", (function () {
  save();
  const before = S.lessons[dk].idiom.fresh.join(",");
  load();
  return S.lessons[dk] && S.lessons[dk].idiom && S.lessons[dk].idiom.fresh.join(",") === before;
})());

console.log("\n== resolving and progress ==");
fresh();
introduceAllIdioms(PAST);
I = getIdiomLesson(dateKey());
check("lessonIdiomAll resolves every id", lessonIdiomAll(I).length === IDIOM_SLOTS);
check("progress starts at zero", idiomLessonProgress(I).done === 0);
lessonIdiomAll(I).slice(0, 3).forEach(i => gradeItem("idiom", i.id, true, ""));
let ip = idiomLessonProgress(I);
check("progress tracks answered phrases", ip.done === 3 && ip.total === 12, ip.done + "/" + ip.total);
check("progress percentage is sane", ip.pct === 25, ip.pct);
lessonIdiomAll(I).forEach(i => gradeItem("idiom", i.id, true, ""));
check("a fully answered lesson reads 100%", idiomLessonProgress(I).pct === 100);
I.fresh.push("iXXX-keine-solche-wendung");
check("unknown ids are dropped rather than throwing", lessonIdiomAll(I).length === IDIOM_SLOTS);

console.log("\n== the calendar now spans all three tracks ==");
fresh();
const today = dateKey();
const VL = getVocabLesson(today), GL = getGrammarLesson(today), IL = getIdiomLesson(today);
check("a freshly built day reads Ready", lessonState(today) === "today", lessonState(today));
check("day progress sums all three tracks",
  lessonDayProgress(today).total === VOCAB_SLOTS + GRAMMAR_NEW + IDIOM_NEW,
  lessonDayProgress(today).total);
lessonVocabAll(VL).forEach(w => gradeItem("vocab", w.id, true));
lessonGrammarAll(GL).forEach(g => gradeItem("grammar", g.id, true, ""));
check("two tracks done and phrases outstanding is still In progress",
  lessonState(today) === "partial", lessonState(today));
lessonIdiomAll(IL).forEach(i => gradeItem("idiom", i.id, true, ""));
check("all three finished reads Completed", lessonState(today) === "done", lessonState(today));
check("mastery spans all three tracks",
  lessonMastery(today).total === VOCAB_SLOTS + GRAMMAR_NEW + IDIOM_NEW,
  JSON.stringify(lessonMastery(today)));

console.log("\n== older saves still behave ==");
fresh();
const old2 = keyOffset(-4);
lessonBag(old2).vocab = buildVocabLesson(old2);
/* Was "Missed" — see the note in test_stage3.js. */
check("a Stage 2 vocab-only past day still reads Not started",
  lessonState(old2) === "notstarted", lessonState(old2));
const old3 = keyOffset(-5);
lessonBag(old3).vocab = buildVocabLesson(old3);
lessonBag(old3).grammar = buildGrammarLesson(old3);
lessonAll("vocab", S.lessons[old3].vocab).forEach(w => gradeItem("vocab", w.id, true));
lessonAll("grammar", S.lessons[old3].grammar).forEach(g => gradeItem("grammar", g.id, true, ""));
check("a Stage 3 day with no idiom lesson can still read Completed",
  lessonState(old3) === "done", lessonState(old3));
check("a past date with no lesson at all still reads none",
  lessonState(keyOffset(-11)) === "none", lessonState(keyOffset(-11)));

console.log("\n== the drill runs the lesson, not a day-stamped deck ==");
fresh();
introduceAllIdioms(PAST);
I = getIdiomLesson(dateKey());
const poolIds = lessonIdiomAll(I).map(i => i.id);
openIdiom(lessonIdiomAll(I), "Today's phrases");
check("the session pool is the lesson", idiomPool().length === IDIOM_SLOTS, idiomPool().length);
check("picking never leaves the pool", (function () {
  for (let n = 0; n < 40; n++) {
    const it = idiomPickNext();
    if (!it) return true;
    if (poolIds.indexOf(it.id) < 0) return false;
    gradeItem("idiom", it.id, true, "");
    peek("idiom", it.id).due = FUTURE;
  }
  return true;
})());
check("the session ends rather than looping forever", idiomPickNext() === null);
check("finishing the pool completes the lesson", idiomLessonProgress(I).pct === 100,
  idiomLessonProgress(I).pct);
/* Stage 7 removed the day-stamped fallback: the session no longer picks its
   own material under any circumstances. */
check("a session opened with no pool is empty rather than inventing a deck", (function () {
  fresh();
  openIdiom();
  return idiomPool().length === 0 && idiomPickNext() === null;
})());

console.log("\n== no regression in stages 1 and 3 ==");
fresh();
check("all three tracks are registered",
  LESSON_TRACKS.join(",") === "vocab,grammar,idiom", LESSON_TRACKS.join(","));
check("vocabulary is untouched by Stage 4",
  buildVocabLesson("z").fresh.length === VOCAB_SLOTS);
check("grammar is untouched by Stage 4",
  buildGrammarLesson("z").fresh.length === GRAMMAR_NEW);
check("the deck system is gone",
  typeof currentDay === "undefined" && typeof itemsForDay === "undefined" &&
  typeof newItemsForDay === "undefined" && typeof dayIntroduced === "undefined");
check("both idiom entry points exist",
  typeof openIdiom === "function" && typeof openIdiomLesson === "function");

console.log("\n" + (fails ? "FAILED: " + fails : "ALL PASS"));
process.exit(fails ? 1 : 0);
