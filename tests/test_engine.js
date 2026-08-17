/* Headless harness: stub just enough browser surface to exercise the engine. */
const fs = require("fs");
const path = require("path");
const dir = __dirname;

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
global.document = {
  getElementById: () => fakeEl,
  createElement: () => Object.create(fakeEl),
  addEventListener(){},
  documentElement: { setAttribute(){}, getAttribute(){return "dark"} },
  querySelectorAll: () => []
};
global.window = { matchMedia: () => ({ matches:false }) };

const vm = require("vm");
const src = fs.readFileSync(path.join(dir, "engine.js"), "utf8");
vm.runInThisContext(src, { filename: "engine.js" });

let fails = 0;
function check(name, cond, extra) {
  if (cond) { console.log("  ok   " + name); }
  else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + extra : "")); }
}

console.log("\n== data integrity ==");
load();
check("vocab parsed", words.length > 900, words.length);
console.log("     words: " + words.length);
check("grammar lessons", GRAMMAR.length === 30, GRAMMAR.length);
check("idioms", IDIOMS.length === 100, IDIOMS.length);
check("grammar days are 1..30 contiguous",
  GRAMMAR.every((g,i)=>g.day===i+1));
const idiomDays = {};
IDIOMS.forEach(i => idiomDays[i.day] = (idiomDays[i.day]||0)+1);
check("idioms are 4 per day for 25 days",
  Object.keys(idiomDays).length === 25 && Object.values(idiomDays).every(n=>n===4),
  JSON.stringify(idiomDays));

const dupes = {}; let dupCount = 0;
words.forEach(w => { if (dupes[w.id]) dupCount++; dupes[w.id]=1; });
check("no duplicate word ids", dupCount === 0, dupCount);

const badLevel = words.filter(w => !["A1","A2","B1"].includes(w.level));
check("all levels valid", badLevel.length === 0, badLevel.length);

/* Stage 7 removed deck numbers. What survives — and what the lesson builder
   now stands on — is the introduction ORDER: deterministic, stable across
   reloads, and rising through the CEFR levels. */
console.log("\n== introduction sequence ==");
const d1 = vocabOrder().slice(0, 30);
check("the first 30 in sequence are all A1", d1.every(w=>w.level==="A1"));
check("vocabOrder is the whole word list", vocabOrder().length === words.length);
const before = words.map((w,i) => i + ":" + w.id).join("|");
loadVocab();
const after = words.map((w,i) => i + ":" + w.id).join("|");
check("the sequence is deterministic across reloads", before === after);
let lastRank = -1, monotonic = true;
vocabOrder().forEach(w => {
  const r = LEVEL_RANK[w.level];
  if (r < lastRank) monotonic = false;
  lastRank = Math.max(lastRank, r);
});
check("the sequence progresses A1 -> A2 -> B1", monotonic);

/* The migration keeps its own frozen copy of the old chunking rule, because
   it has to read v2 saves long after the live deck code is gone. */
console.log("\n== the frozen v2 deck reader ==");
check("legacy deck 1 is the first 30 of the sequence",
  legacyDeckItems("vocab", 1).map(w=>w.id).join() === vocabOrder().slice(0,30).map(w=>w.id).join());
check("legacy deck 2 is the next 30",
  legacyDeckItems("vocab", 2).map(w=>w.id).join() === vocabOrder().slice(30,60).map(w=>w.id).join());
check("legacy decks are 30 long", legacyDeckItems("vocab", 5).length === 30);
check("a deck past the end is empty", legacyDeckItems("vocab", 9999).length === 0);
check("grammar decks still resolve from the curriculum's own day field",
  legacyDeckItems("grammar", 1).length === 1 && legacyDeckItems("grammar", 1)[0].day === 1);
check("idiom decks still resolve to 4 a day", legacyDeckItems("idiom", 1).length === 4);

console.log("\n== spaced repetition ==");
const w1 = vocabOrder()[0];
check("starts as new", statusOf("vocab", w1.id) === "new");
check("stage 1 = multiple choice", stageOf("vocab", w1.id) === 1);

gradeItem("vocab", w1.id, true);
check("after 1st correct -> learning", statusOf("vocab", w1.id) === "review" || statusOf("vocab", w1.id) === "learning", statusOf("vocab", w1.id));
check("streak is 1", peek("vocab", w1.id).streak === 1);
check("stage advances to type-English", stageOf("vocab", w1.id) === 2);
const due1 = peek("vocab", w1.id).due;
check("next exposure is ~10 min out, not instant", due1 - Date.now() > 9*60*1000 && due1 - Date.now() <= 10*60*1000);

// grinding in one sitting must NOT reach mastery
gradeItem("vocab", w1.id, true);
gradeItem("vocab", w1.id, true);
gradeItem("vocab", w1.id, true);
check("cannot grind to mastered in one session", statusOf("vocab", w1.id) !== "mastered", peek("vocab",w1.id).streak);

// simulate the schedule actually elapsing
const r1 = peek("vocab", w1.id);
r1.due = Date.now() - 1000;                 // 10-min gap elapsed
gradeItem("vocab", w1.id, true);
check("2nd spaced correct -> streak 2", r1.streak === 2, r1.streak);
check("next gap is ~1 day", r1.due - Date.now() > 23*3600*1000);
r1.due = Date.now() - 1000;                 // +1 day elapsed
gradeItem("vocab", w1.id, true);
check("3rd spaced correct -> Mastered", statusOf("vocab", w1.id) === "mastered", r1.streak);
check("mastered word returns for maintenance in ~3 days", r1.due - Date.now() > 2.5*24*3600*1000);

// a wrong answer knocks it back and logs an error
gradeItem("vocab", w1.id, false, "wrong guess");
check("wrong answer resets streak", peek("vocab", w1.id).streak === 0);
check("wrong answer drops out of mastered", statusOf("vocab", w1.id) === "learning");
check("wrong answer lands in the error journal", !!findError("vocab", w1.id));
check("error journal keeps what was typed", findError("vocab", w1.id).wrong === "wrong guess");
// two clean answers retire the entry
gradeItem("vocab", w1.id, true);
peek("vocab", w1.id).due = Date.now() - 1000;
gradeItem("vocab", w1.id, true);
check("two clean answers retire the error entry", !findError("vocab", w1.id));

/* The unlock rule ("a day opens once the one before it was introduced") went
   with the decks. Its replacement is simply that anything not yet met stays at
   the front of the queue, whether it was answered right, wrong, or not at all. */
console.log("\n== progression through the sequence ==");
S = blankState(); loadVocab();
check("everything starts unmet", pendingNewVocab().length === words.length);
vocabOrder().slice(0,30).forEach(w => gradeItem("vocab", w.id, true));
check("answering removes words from the pending queue",
  pendingNewVocab().length === words.length - 30);
check("the queue now leads with word 31",
  pendingNewVocab()[0].id === vocabOrder()[30].id);
const notMastered = vocabOrder().slice(0,30).filter(w => statusOf("vocab", w.id) !== "mastered").length;
check("met is not the same as mastered", notMastered === 30, notMastered);
S = blankState(); loadVocab();
vocabOrder().slice(0,30).forEach(w => gradeItem("vocab", w.id, false, "x"));
check("a wrong answer still counts as met",
  pendingNewVocab().length === words.length - 30);

console.log("\n== review queue merging ==");
S = blankState(); loadVocab();
const pool = vocabOrder().slice(0, 30);
pool.forEach(w => gradeItem("vocab", w.id, true));   // all due in 10 min, none due now
check("nothing due immediately after answering", reviewQueue("vocab").length === 0, reviewQueue("vocab").length);
setFlag("vocab", pool[5].id, true);
check("a flagged word enters the queue regardless of due date", reviewQueue("vocab")[0].id === pool[5].id);
peek("vocab", pool[9].id).due = Date.now() - 5*60*1000;   // overdue
const q = reviewQueue("vocab");
check("flagged outranks merely overdue", q[0].id === pool[5].id && q.indexOf(pool[9]) > 0);
gradeItem("vocab", pool[12].id, false, "oops");
check("a fresh mistake is scheduled for tomorrow, not re-asked instantly",
  findError("vocab", pool[12].id).due - Date.now() > 23*3600*1000);
findError("vocab", pool[12].id).due = Date.now() - 1000;   // its schedule comes round
const q2 = reviewQueue("vocab");
check("a due error-journal entry outranks overdue but not flagged",
  q2[0].id === pool[5].id && q2[1].id === pool[12].id, q2.slice(0,3).map(x=>x.id).join(","));
// mastered + flagged still surfaces
const mw = pool[20];
const rm = peek("vocab", mw.id); rm.streak = 3; rm.due = Date.now() + 99*86400000;
setFlag("vocab", mw.id, true);
check("you can flag an already-mastered word and it comes back",
  statusOf("vocab", mw.id) === "mastered" && reviewQueue("vocab").some(x => x.id === mw.id));

console.log("\n== calendar + streak ==");
S = blankState(); loadVocab();
const dk = dateKey();
/* The calendar reads a date's LESSON now, not its deck history. */
const todayL = getVocabLesson(dk);
const todayItems = lessonVocabAll(todayL);
todayItems.slice(0,10).forEach(w => {
  const r = rec("vocab", w.id); r.seen = true; r.streak = 3; r.due = Date.now()+1000;
});
const dm = lessonMastery(dk);
check("calendar % is computed live from current statuses",
  dm.pct === Math.round(10/todayItems.length*100), dm.pct);
todayItems.slice(10,20).forEach(w => {
  const r = rec("vocab", w.id); r.seen = true; r.streak = 3; r.due = Date.now()+1000;
});
check("calendar % rises as review continues, not frozen",
  lessonMastery(dk).pct === Math.round(20/todayItems.length*100), lessonMastery(dk).pct);
check("a date with no lesson has nothing to measure",
  lessonMastery("1999-01-01") === null);

noteTrackTouched("vocab");
check("touching a track marks the day", S.days[dk].tracks.vocab === true);
check("streak counts today", currentStreak() === 1, currentStreak());
const y = new Date(Date.now() - 86400000);
S.days[dateKey(y)] = { a:1,c:1,w:0,m:0,tracks:{grammar:true} };
check("streak spans days and any track keeps it alive", currentStreak() === 2, currentStreak());
const gap = new Date(Date.now() - 3*86400000);
S.days[dateKey(gap)] = { a:1,c:1,w:0,m:0,tracks:{idiom:true} };
check("a gap breaks the streak", currentStreak() === 2, currentStreak());
check("dayEntry no longer creates deck arrays", S.days[dk].decks === undefined);

console.log("\n== CEFR placement ==");
S = blankState(); loadVocab();
check("starts at A1.1", cefrPlacement().level === "A1.1", cefrPlacement().level);
words.filter(w=>w.level==="A1").forEach(w => { const r = rec("vocab", w.id); r.seen=true; r.streak=3; });
GRAMMAR.slice(0,8).forEach(g => { const r = rec("grammar", g.id); r.seen=true; r.streak=3; });
check("all A1 words + 8 rules -> A2.1", cefrPlacement().level === "A2.1", cefrPlacement().level);
check("placement names what is missing next", /A2 words|grammar rules/.test(cefrPlacement().need), cefrPlacement().need);

console.log("\n== scenario + collocation wiring ==");
S = blankState(); loadVocab();
let scEmpty = [];
SCENARIOS.forEach(sc => {
  const ids = {};
  words.forEach(w => { if (sc.themes.indexOf(w.theme) >= 0) ids[w.id] = 1; });
  (sc.extra||[]).forEach(id => { if (wordById[id]) ids[id] = 1; });
  const n = Object.keys(ids).length;
  if (n < 8) scEmpty.push(sc.id + "=" + n);
});
check("every scenario deck resolves to a real word set", scEmpty.length === 0, scEmpty.join(","));
const badExtra = [];
SCENARIOS.forEach(sc => (sc.extra||[]).forEach(id => { if (!wordById[id]) badExtra.push(sc.id+":"+id); }));
check("no scenario references a missing word id", badExtra.length === 0, badExtra.slice(0,8).join(", "));
const badIdiomRef = [];
SCENARIOS.forEach(sc => (sc.idioms||[]).forEach(id => { if (!IDIOMS.some(i=>i.id===id)) badIdiomRef.push(sc.id+":"+id); }));
check("no scenario references a missing idiom", badIdiomRef.length === 0, badIdiomRef.join(", "));
const badGramRef = [];
SCENARIOS.forEach(sc => (sc.grammar||[]).forEach(id => { if (!GRAMMAR.some(g=>g.id===id)) badGramRef.push(sc.id+":"+id); }));
check("no scenario references a missing grammar rule", badGramRef.length === 0, badGramRef.join(", "));
const badColl = Object.keys(COLLOCATIONS).filter(id => !wordById[id]);
check("collocations attach to real words", badColl.length === 0, badColl.join(", "));

console.log("\n== grammar exercise integrity ==");
const gProblems = [];
GRAMMAR.forEach(g => {
  if (!g.items || g.items.length < 3) gProblems.push(g.id + " too few items");
  (g.items||[]).forEach((it,i) => {
    if (it.type === "blank") {
      if (!it.options.includes(it.answer)) gProblems.push(g.id+"["+i+"] answer not among options");
      if (new Set(it.options).size !== it.options.length) gProblems.push(g.id+"["+i+"] duplicate options");
      if (it.text.indexOf("___") < 0) gProblems.push(g.id+"["+i+"] no gap marker");
    } else if (it.type === "order") {
      if (!it.solution || it.solution.length < 3) gProblems.push(g.id+"["+i+"] bad solution");
    } else gProblems.push(g.id+"["+i+"] unknown type "+it.type);
  });
  if (!g.produce || !g.produce.prompt) gProblems.push(g.id + " missing production prompt");
  if (!g.examples || g.examples.length < 3) gProblems.push(g.id + " too few examples");
});
check("every grammar item is well-formed", gProblems.length === 0, gProblems.slice(0,6).join(" | "));

console.log("\n== idiom integrity ==");
const iProblems = [];
IDIOMS.forEach(it => {
  ["phrase","literal","meaning","example","exampleEn","register"].forEach(f => {
    if (!it[f]) iProblems.push(it.id + " missing " + f);
  });
  if (!["colloquial","neutral","formal","Bavarian"].includes(it.register)) iProblems.push(it.id+" bad register "+it.register);
  const cz = clozeFor(it.phrase);
  if (!cz.word || cz.word.length < 2) iProblems.push(it.id + " cloze picks nothing usable");
});
check("every idiom is well-formed and clozeable", iProblems.length === 0, iProblems.slice(0,6).join(" | "));
const meanings = IDIOMS.map(i=>i.meaning);
check("idiom meanings are unique (multiple choice stays fair)",
  new Set(meanings).size === meanings.length,
  meanings.length - new Set(meanings).size);
const phrases = IDIOMS.map(i=>i.phrase);
check("idiom phrases are unique", new Set(phrases).size === phrases.length);

console.log("\n== answer checking ==");
const hund = wordById["der hund"];
check("exact German accepted", checkGerman("der Hund", hund).ok);
check("article omitted still accepted, with a nudge", checkGerman("Hund", hund).ok && !!checkGerman("Hund", hund).note);
check("wrong article rejected with a hint", !checkGerman("das Hund", hund).ok && !!checkGerman("das Hund", hund).note);
check("umlaut typed as ae accepted", checkGerman("die Tuer", wordById["die tür"]).ok);
const machen = wordById["machen"];
check("either English alternative accepted", checkEnglish("to do", machen) && checkEnglish("make", machen));
check("nonsense rejected", !checkEnglish("banana", machen));

console.log("\n== v1 migration ==");
store["wortschatz.v1"] = JSON.stringify({
  progress: { "der hund": { stage: 4, right: 3, wrong: 0, flagged: true },
              "die frau": { stage: 2, right: 1, wrong: 1 } },
  history: { "2026-08-01": { attempts: 12, correct: 10, wrong: 2, mastered: 3 } },
  custom: "der Test|test|A1"
});
/* The v1 fallback only runs when NO newer save exists, so clear every key
   the loader checks before it — v3 first, then v2. */
delete store["wortschatz.v3"];
delete store["wortschatz.v2"];
load();
check("v1 mastered word survives as mastered", statusOf("vocab","der hund") === "mastered", statusOf("vocab","der hund"));
check("v1 flag survives", isFlagged("vocab","der hund"));
check("v1 mid-progress word survives", peek("vocab","die frau").streak === 1);
check("v1 history survives", !!S.days["2026-08-01"] && S.days["2026-08-01"].a === 12);
check("v1 custom words survive", !!wordById["der test"]);

console.log("\n" + (fails ? "FAILED: " + fails : "ALL PASS"));
process.exit(fails ? 1 : 0);
