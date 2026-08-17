/* Stage 6 — v2 -> v3 migration, and 14-day expiry of never-started lessons.
   This is the first stage that touches SAVED DATA, so most of the suite is
   about what MUST NOT change: mastery, review schedules, streaks, the error
   journal and day counts all have to survive the upgrade byte for byte. */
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

/* Virtual clock — expiry is measured in days, so the suite drives the date. */
const realNow = Date.now;
let clock = realNow();
Date.now = () => clock;
const DAY = 86400000;

vm.runInThisContext(fs.readFileSync(path.join(__dirname, "engine.js"), "utf8"), { filename: "engine.js" });

let fails = 0;
function check(name, cond, extra) {
  if (cond) console.log("  ok   " + name);
  else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + extra : "")); }
}
function wipe() { Object.keys(store).forEach(k => delete store[k]); }
function daysAgoKey(n) { return dateKey(new Date(clock - n * DAY)); }

/* ---- a realistic v2 save, written straight to the v2 key -----------------
   Shaped exactly like blankState() was before this stage: v:2, no `lessons`
   key at all, history recorded as deck NUMBERS per date. */
function writeV2Save() {
  const vocabIds = [], grammarIds = [], idiomIds = [];
  /* Deck 1 and deck 2 of each track, resolved the old way. */
  [1, 2].forEach(n => {
    legacyDeckItems("vocab", n).forEach(it => vocabIds.push(it.id));
    legacyDeckItems("grammar", n).forEach(it => grammarIds.push(it.id));
    legacyDeckItems("idiom", n).forEach(it => idiomIds.push(it.id));
  });
  const v2 = {
    v: 2,
    vocab: {}, grammar: {}, idiom: {},
    errors: [
      { track: "vocab", id: vocabIds[0], at: clock - 3 * DAY, due: clock - DAY, hits: 2 },
      { track: "grammar", id: grammarIds[0], at: clock - 2 * DAY, due: clock + DAY, hits: 1 }
    ],
    days: {
      [daysAgoKey(40)]: { a: 30, c: 26, w: 4, m: 5,
        decks: { vocab: [1], grammar: [1], idiom: [1] }, tracks: { vocab: true, grammar: true, idiom: true } },
      [daysAgoKey(39)]: { a: 22, c: 20, w: 2, m: 3,
        decks: { vocab: [2], grammar: [], idiom: [2] }, tracks: { vocab: true, idiom: true } },
      /* Activity but no deck — a pure review day under the old system. */
      [daysAgoKey(38)]: { a: 11, c: 9, w: 2, m: 1,
        decks: { vocab: [], grammar: [], idiom: [] }, tracks: { vocab: true } }
    },
    writing: [{ at: clock - 5 * DAY, text: "Ich habe einen Hund." }],
    stories: { s1: { seen: true } },
    assessments: [{ at: clock - 7 * DAY, score: 0.8 }],
    settings: { apiKey: "sk-secret", model: "claude-opus-5", tts: false, theme: "light" },
    custom: ""
  };
  /* Give every deck-1/deck-2 item a real, varied SRS record. */
  const seed = (track, ids) => ids.forEach((id, i) => {
    v2[track][id] = {
      streak: i % 4, last: clock - (i + 1) * DAY, due: clock + (i % 5) * DAY,
      flagged: i % 7 === 0, wrong: i % 3, seen: true
    };
  });
  seed("vocab", vocabIds); seed("grammar", grammarIds); seed("idiom", idiomIds);
  localStorage.setItem("wortschatz.v2", JSON.stringify(v2));
  return { v2, vocabIds, grammarIds, idiomIds };
}

/* =======================================================================
   1. A real v2 save loads, upgrades, and loses nothing
   ======================================================================= */
console.log("\n== a v2 save with no `lessons` key loads cleanly ==");
wipe();
clock = realNow();
load(); S = blankState(); loadVocab();          /* prime word day-stamps */
const seedData = writeV2Save();
load();                                          /* the real thing under test */

check("the v2 blob was found and adopted", Object.keys(S.vocab).length === seedData.vocabIds.length,
  Object.keys(S.vocab).length);
check("state is now version 3", S.v === 3, S.v);
check("a lessons bag exists", S.lessons && typeof S.lessons === "object");

console.log("\n== nothing carried over was altered ==");
let identical = true, firstBad = "";
["vocab", "grammar", "idiom"].forEach(tr => {
  Object.keys(seedData.v2[tr]).forEach(id => {
    const a = seedData.v2[tr][id], b = S[tr][id];
    if (!b || JSON.stringify(a) !== JSON.stringify(b)) { identical = false; firstBad = firstBad || (tr + ":" + id); }
  });
});
check("every SRS record survives byte for byte", identical, firstBad);
check("mastery counts are unchanged",
  overallMastery("vocab").mastered ===
    seedData.vocabIds.filter(id => seedData.v2.vocab[id].streak >= 3).length);
check("the error journal survives", S.errors.length === 2, S.errors.length);
check("error-journal due dates survive", S.errors[0].due === seedData.v2.errors[0].due);
check("day counts survive", S.days[daysAgoKey(40)].a === 30 && S.days[daysAgoKey(40)].c === 26);
check("streak flags survive", S.days[daysAgoKey(39)].tracks.vocab === true);
check("old deck history is kept, not deleted",
  S.days[daysAgoKey(40)].decks.vocab.join() === "1");
check("writing history survives", S.writing.length === 1);
check("assessments survive", S.assessments.length === 1);
check("settings survive", S.settings.theme === "light" && S.settings.tts === false);
check("flags survive the upgrade",
  seedData.vocabIds.filter(id => isFlagged("vocab", id)).length ===
  seedData.vocabIds.filter(id => seedData.v2.vocab[id].flagged).length);

console.log("\n== the v2 blob is left untouched as a rollback ==");
check("the v2 key still holds the original save",
  JSON.parse(localStorage.getItem("wortschatz.v2")).v === 2);
check("v3 was written to its own key", !!localStorage.getItem("wortschatz.v3"));
check("the v3 blob is the upgraded one", JSON.parse(localStorage.getItem("wortschatz.v3")).v === 3);

/* =======================================================================
   2. Old deck history became lesson records
   ======================================================================= */
console.log("\n== past days now render natively ==");
const dk40 = daysAgoKey(40), dk39 = daysAgoKey(39), dk38 = daysAgoKey(38);
check("a day with three decks got three lesson records",
  S.lessons[dk40] && S.lessons[dk40].vocab && S.lessons[dk40].grammar && S.lessons[dk40].idiom);
check("a day with two decks got exactly two",
  S.lessons[dk39] && S.lessons[dk39].vocab && S.lessons[dk39].idiom && !S.lessons[dk39].grammar);
check("a day with no decks got no lesson", !S.lessons[dk38]);
check("the converted lesson holds the deck's actual words",
  S.lessons[dk40].vocab.fresh.join() === legacyDeckItems("vocab", 1).map(w => w.id).join());
check("converted lessons are marked legacy", S.lessons[dk40].vocab.legacy === true);
check("converted lessons have no review block", S.lessons[dk40].vocab.review.length === 0);
check("a converted day reads as history, not as work to do",
  lessonState(dk40) === "done" || lessonState(dk40) === "partial", lessonState(dk40));
check("a converted day is never 'missed'", lessonState(dk40) !== "missed");
check("a converted day is never 'expired'", lessonState(dk40) !== "expired");
check("a day with activity but no deck stays 'none' for the legacy view",
  lessonState(dk38) === "none", lessonState(dk38));
check("the converted day resolves back to real items",
  lessonAll("vocab", S.lessons[dk40].vocab).length === legacyDeckItems("vocab", 1).length);
check("mastery on a converted day is live, not frozen",
  lessonMastery(dk40).total > 0 && lessonMastery(dk40).pct !== null, JSON.stringify(lessonMastery(dk40)));
check("converted days cannot be practised", lessonDayProgress(dk40).legacy === true);

console.log("\n== the upgrade is not run twice ==");
const beforeCount = JSON.stringify(S.lessons);
check("re-running the upgrade on a v3 state writes nothing", upgradeState() === 0);
check("lessons are unchanged by a second pass", JSON.stringify(S.lessons) === beforeCount);
load();
check("a second load leaves the lessons alone", JSON.stringify(S.lessons) === beforeCount);
check("a second load does not re-read the v2 blob", S.v === 3);

/* =======================================================================
   3. Expiry — derived, narrow, and destroys nothing
   ======================================================================= */
console.log("\n== a never-started day expires after 14 days ==");
wipe();
load(); S = blankState(); loadVocab();
function plantLesson(dk, doneItems) {
  /* A committed lesson for a past date, as if it had been opened that day. */
  const L = buildVocabLesson(dk);
  L.built = parseKey(dk).getTime();
  lessonBag(dk).vocab = L;
  (doneItems || []).forEach(id => {
    const r = rec("vocab", id);
    r.seen = true; r.streak = 1; r.last = clock; r.due = clock + DAY;
  });
  return L;
}
/* These three used to expect 'missed'. plantLesson() plants exactly what
   rendering the home screen plants — getLesson() commits by default — so
   "a lesson exists for that date" never meant the learner intended to study
   and failed. Opening the app was enough to earn a red calendar cell. The
   untouched state is now 'notstarted'; expiry below is deliberately unchanged,
   because whether a day can still be picked up is a separate question. */
check("day 1 ago, untouched, is 'notstarted'",
  (plantLesson(daysAgoKey(1)), lessonState(daysAgoKey(1))) === "notstarted", lessonState(daysAgoKey(1)));
S = blankState(); loadVocab();
check("exactly 14 days ago is still 'notstarted'",
  (plantLesson(daysAgoKey(14)), lessonState(daysAgoKey(14))) === "notstarted", lessonState(daysAgoKey(14)));
S = blankState(); loadVocab();
check("15 days ago has expired",
  (plantLesson(daysAgoKey(15)), lessonState(daysAgoKey(15))) === "expired", lessonState(daysAgoKey(15)));
S = blankState(); loadVocab();
check("100 days ago has expired",
  (plantLesson(daysAgoKey(100)), lessonState(daysAgoKey(100))) === "expired");
check("LESSON_EXPIRY_DAYS is 14", LESSON_EXPIRY_DAYS === 14);
check("'Expired' has a label", LESSON_STATE_LABEL.expired === "Expired");

console.log("\n== a partly-done day never expires ==");
S = blankState(); loadVocab();
let Lp = plantLesson(daysAgoKey(60));
/* Answer one single item of it, long after the fact. */
let one = Lp.fresh[0];
let r1 = rec("vocab", one); r1.seen = true; r1.streak = 1; r1.last = clock; r1.due = clock + DAY;
check("a 60-day-old day with one answer is 'partial', not 'expired'",
  lessonState(daysAgoKey(60)) === "partial", lessonState(daysAgoKey(60)));
check("it still counts as started", lessonDayProgress(daysAgoKey(60)).done > 0);

console.log("\n== a completed day stays completed forever ==");
S = blankState(); loadVocab();
let Ld = plantLesson(daysAgoKey(200));
lessonAll("vocab", Ld).forEach(it => {
  const r = rec("vocab", it.id);
  r.seen = true; r.streak = 3; r.last = clock; r.due = clock + 7 * DAY;
});
check("a 200-day-old finished day reads 'done'", lessonState(daysAgoKey(200)) === "done",
  lessonState(daysAgoKey(200)));

console.log("\n== expiry destroys nothing ==");
S = blankState(); loadVocab();
const Lx = plantLesson(daysAgoKey(30));
const plannedIds = Lx.fresh.slice();
check("the expired day is still on record", !!S.lessons[daysAgoKey(30)].vocab);
check("its word list is intact", S.lessons[daysAgoKey(30)].vocab.fresh.join() === plannedIds.join());
check("none of its words were consumed",
  plannedIds.every(id => statusOf("vocab", id) === "new"));
check("its words still lead the pending queue",
  pendingNewVocab().slice(0, plannedIds.length).map(w => w.id).join() === plannedIds.join());
check("they are still offered in a fresh lesson today",
  buildVocabLesson(dateKey()).fresh.indexOf(plannedIds[0]) >= 0);
check("today is unaffected by an expired day", lessonState(dateKey()) === "today",
  lessonState(dateKey()));
check("the streak helper still sees the day's activity or lack of it",
  dayHadActivity(daysAgoKey(30)) === false);

/* NOTE for future suites: the virtual clock overrides Date.now, but dateKey()
   builds today from `new Date()`, which the override does not touch. So the
   clock cannot be used to move "today" — test date-relative behaviour by
   moving the lesson's date, or the window, instead. */
console.log("\n== expiry is derived, never written ==");
S = blankState(); loadVocab();
const dkEdge = daysAgoKey(15);
plantLesson(dkEdge);
const snapshot = JSON.stringify(S.lessons);
check("15 days ago is expired", lessonState(dkEdge) === "expired", lessonState(dkEdge));
check("asking the question wrote nothing", JSON.stringify(S.lessons) === snapshot);
const realWindow = LESSON_EXPIRY_DAYS;
LESSON_EXPIRY_DAYS = 60;
check("widening the window brings the same record back as 'notstarted'",
  lessonState(dkEdge) === "notstarted", lessonState(dkEdge));
check("the record itself never changed", JSON.stringify(S.lessons) === snapshot);
LESSON_EXPIRY_DAYS = realWindow;
check("restoring the window expires it again", lessonState(dkEdge) === "expired");
check("still nothing written", JSON.stringify(S.lessons) === snapshot);

/* =======================================================================
   4. Importing an old backup blob
   ======================================================================= */
console.log("\n== an old backup blob converts on import ==");
wipe();
load(); S = blankState(); loadVocab();
const backup = JSON.parse(JSON.stringify(seedData.v2));
backup.settings.apiKey = "";                    /* exports strip the key */
S = Object.assign(blankState(), backup);
S.settings = Object.assign(blankState().settings, backup.settings || {});
S.v = backup.v || 2;
loadVocab();
const madeOnImport = upgradeState();
check("importing a v2 backup converts its past days", madeOnImport === 2, madeOnImport);
check("the imported state is version 3", S.v === 3);
check("an imported past day renders natively", !!(S.lessons[dk40] && S.lessons[dk40].vocab));
check("importing does not lose SRS records",
  Object.keys(S.vocab).length === Object.keys(seedData.v2.vocab).length);
check("re-importing the same blob converts nothing further", upgradeState() === 0);

/* =======================================================================
   5. Nothing from earlier stages regressed
   ======================================================================= */
console.log("\n== no regression in stages 1-5 ==");
wipe();
load(); S = blankState(); loadVocab();
const L1 = buildVocabLesson(dateKey());
check("a fresh day is still 30 slots", L1.review.length + L1.fresh.length === VOCAB_SLOTS);
check("a fresh day is still all new", L1.review.length === 0);
check("the pacing floor is untouched", VOCAB_MIN_NEW === 12);
check("flag share is untouched", FLAG_SHARE === 0.5);
check("all three tracks still register", LESSON_TRACKS.join() === "vocab,grammar,idiom");
check("grammar is still 1 new + 4 due", GRAMMAR_SLOTS === 5 && GRAMMAR_NEW === 1);
check("idioms are still 4 new + 8 due", IDIOM_SLOTS === 12 && IDIOM_NEW === 4);
check("a blank state saves and reloads identically",
  (save(), load(), S.v === 3 && Object.keys(S.lessons).length === 0));

console.log("\n== a save with no prior data at all ==");
wipe();
load();
check("a first-ever run starts blank", S.v === 3 && Object.keys(S.vocab).length === 0);
check("no spurious lessons were invented", Object.keys(S.lessons).length === 0);
check("today is still ready to start", lessonState(dateKey()) === "today");

/* =======================================================================
   6. A finished day keeps the result it earned
   The calendar used to tint each cell with LIVE mastery, so the same
   completed day measured 0% on the day, then 14%, 49% and 66% over the
   following week as its words climbed the SRS ladder. It now reads S.days,
   which is stamped at answer time and never rewritten.
   ======================================================================= */
console.log("\n== a day's recorded result does not drift ==");
wipe();
load(); S = blankState(); loadVocab();
const today6 = dateKey();
const TL = getVocabLesson(today6);
/* Answer the day: three deliberate misses out of 30. */
lessonAll("vocab", TL).forEach((w, i) => gradeItem("vocab", w.id, i % 10 !== 0, "x"));
const earned = dayOutcome(today6);
check("the day records every answer", earned.attempts === VOCAB_SLOTS, earned.attempts);
check("accuracy is what was actually answered", earned.acc === 90, earned.acc);
check("mastery is legitimately still 0 on day one",
  overallMastery("vocab").mastered === 0, overallMastery("vocab").mastered);
check("a good first day is therefore NOT 0% on the calendar", earned.acc === 90);
check("but the words are visibly somewhere", trackCounts("vocab").started === VOCAB_SLOTS,
  JSON.stringify(trackCounts("vocab")));
/* Now drag every one of those words up to mastered, as a week of review would. */
lessonAll("vocab", TL).forEach(w => {
  const r = rec("vocab", w.id);
  r.seen = true; r.streak = MASTER_AT; r.last = clock; r.due = clock + 7 * DAY;
});
check("mastery moved on", overallMastery("vocab").mastered === VOCAB_SLOTS);
check("the day's recorded accuracy did NOT move with it",
  dayOutcome(today6).acc === 90, dayOutcome(today6).acc);
check("nor did its answer count", dayOutcome(today6).attempts === VOCAB_SLOTS);

console.log("\n== opening the app is not studying ==");
S = blankState(); loadVocab();
const planned = daysAgoKey(3);
lessonBag(planned).vocab = buildVocabLesson(planned);   /* what rendering home does */
check("a planned-but-untouched past day is not blamed",
  lessonState(planned) === "notstarted", lessonState(planned));
check("and it left no activity behind", dayHadActivity(planned) === false);
check("so it carries no colour on the calendar", dayOutcome(planned).acc === null);

console.log(fails ? "\n" + fails + " FAILURE(S)" : "\nALL PASS");
process.exit(fails ? 1 : 0);
