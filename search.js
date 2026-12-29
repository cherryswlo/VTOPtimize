// VTOPtimize: search VTOP by meaning (feature 5 in feat.md).
//
// VTOP has no search, and pages hide under names people don't guess ("notes" live in "Course Page").
// This adds a search box to the VTOPtimize bar. It looks in three places:
//   1. VTOP's own side menu, read automatically by breadcrumbs.js, so every page is findable by its name.
//   2. A hand-written list of the words people actually use for the common pages (MEANINGS below).
//   3. Your own courses: "dbms ppt" offers DBMS's materials straight away, with the teacher you last opened.
// It forgives small typos ("atendance") and matches word starts ("time" finds "Time Table").

(async function () {
  const V = await globalThis.VTOPtimizeReady;
  if (!V) return;

  // What people type, for the pages they look for most. Each entry matches VTOP's menu name with `page`.
  // Collect better words by asking classmates "what would you type to find X?" and add them here.
  const MEANINGS = [
    { page: /course\s*page/i, words: "notes ppt slides materials lecture files pdf download resources teacher faculty syllabus module reference" },
    { page: /time\s*table/i, words: "schedule timings classes today slot venue room period when where" },
    { page: /attendance/i, words: "present absent percentage percent bunk debar 75 classes attended" },
    { page: /marks/i, words: "cat quiz assignment internal score results test scores" },
    { page: /grade/i, words: "gpa cgpa result results final grades semester result transcript" },
    { page: /exam\s*schedule/i, words: "exam dates cat fat hall seat venue timetable exams" },
    { page: /calendar/i, words: "holidays dates semester start end events" },
    { page: /(fee|payment|receipt)/i, words: "pay fees dues money receipt bill online payment" },
    { page: /(leave|outing)/i, words: "hostel leave outing home permission go out weekend" },
    { page: /registration/i, words: "register courses add drop wishlist enroll ffcs" },
    { page: /curriculum|programme|program/i, words: "credits curriculum requirements degree plan" },
    { page: /profile/i, words: "my details address phone photo personal info" },
    { page: /(digital\s*assignment|assignment\s*upload|\bda\b)/i, words: "upload assignment submission da submit" },
    { page: /feedback/i, words: "feedback survey review rate teacher" },
    { page: /(spotlight|announcement|circular)/i, words: "news notices circulars announcements updates" },
    { page: /mess/i, words: "food mess menu dining" },
    { page: /library/i, words: "books library borrow due fine" },
    { page: /(proctor|mentor)/i, words: "proctor mentor counsellor advisor" },
    { page: /password/i, words: "change password reset login" },
  ];

  // Short names people use for courses, matched against the course title.
  const COURSE_NICKNAMES = [
    [/data\s*base/i, "dbms db"], [/operating\s*system/i, "os"], [/computer\s*network/i, "cn"],
    [/data\s*structure/i, "dsa ds"], [/design\s*and\s*analysis\s*of\s*algorithm/i, "daa"],
    [/theory\s*of\s*computation/i, "toc"], [/computer\s*organi[sz]ation/i, "coa"], [/software\s*engineering/i, "se"],
    [/artificial\s*intelligence/i, "ai"], [/machine\s*learning/i, "ml"], [/object\s*oriented/i, "oop oops"],
    [/compiler/i, "cd"], [/discrete/i, "dm"], [/probability|statistics/i, "ps stats"], [/linear\s*algebra/i, "la"],
  ];
  const MATERIAL_WORDS = new Set("notes ppt slides material materials pdf files lecture download resources".split(" "));

  const tokens = (s) => (s || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

  // How well one typed word matches one known word: 1 = same, less for a word start or a typo.
  function closeness(typed, known) {
    if (typed === known) return 1;
    if (typed.length >= 2 && known.startsWith(typed)) return 0.7;
    if (typed.length >= 4 && Math.abs(typed.length - known.length) <= 1 && editDistance(typed, known) <= 1) return 0.6;
    return 0;
  }
  function editDistance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }

  // Score a thing against the query. `fields` = [[words, weight], ...]. Every typed word adds its best match.
  function score(query, fields) {
    let total = 0, matched = 0;
    for (const t of tokens(query)) {
      let best = 0;
      for (const [words, weight] of fields) for (const w of words) best = Math.max(best, weight * closeness(t, w));
      if (best) matched++;
      total += best;
    }
    return matched ? total * (matched / tokens(query).length) : 0; // words that matched nothing pull it down
  }

  function latestSemester() {
    if (V.mem.current && V.mem.current.sem) return V.mem.current.sem;
    return Object.keys(V.mem.courses).sort().pop();
  }

  function search(query) {
    const results = [];
    const q = query.trim().toLowerCase();
    if (!q) return results;

    for (const p of V.mem.pages) {
      const extra = MEANINGS.filter((m) => m.page.test(p.label)).map((m) => m.words).join(" ");
      let s = score(q, [[tokens(p.label), 3], [tokens(extra), 2]]);
      if (p.label.toLowerCase().includes(q)) s += 3;
      if (s > 0) results.push({ s, label: p.label, hint: extra ? "Also known as: " + extra.split(" ").slice(0, 5).join(", ") : "VTOP page",
        go: () => V.run("Opening " + p.label + "…", () => V.openMenuPage(p.url, null, p.label)) });
    }

    const sem = latestSemester();
    const wantsMaterials = tokens(q).some((t) => MATERIAL_WORDS.has(t));
    for (const c of V.mem.courses[sem] || []) {
      const nick = COURSE_NICKNAMES.filter(([re]) => re.test(c.label)).map(([, n]) => n).join(" ");
      const titleWords = tokens(c.label).filter((w) => w.length > 2 || /\d/.test(w));
      const acronym = tokens(V.shortCourse(c.label).split("·")[0]).filter((w) => !/^(and|of|the|to|for|in|with)$/.test(w))
        .map((w) => w[0]).join("");
      let s = score(q.split(/\s+/).filter((t) => !MATERIAL_WORDS.has(t)).join(" "),
        [[titleWords, 3], [tokens(nick + " " + acronym), 3]]);
      if (!s) continue;
      s += wantsMaterials ? 3 : 1;
      const last = V.mem.last[sem + "|" + c.value];
      results.push({
        s,
        label: V.shortCourse(c.label) + ": materials",
        hint: last ? "Opens " + V.shortFac(last.facLabel) + "'s materials" : "Opens Course Page with this course picked",
        go: () => last ? V.jump(last) : V.run("Opening " + V.shortCourse(c.label) + "…", async () => {
          await V.openCoursePage();
          await V.choose("semesterSubId", sem, "");
          await V.choose("courseCode", c.value, c.label);
        }),
      });
    }

    for (const s of V.mem.saved) {
      const sc = score(q, [[tokens(s.courseLabel + " " + s.facLabel), 2]]);
      if (sc) results.push({ s: sc + 0.5, label: "★ " + V.spotName(s), hint: "Saved spot", go: () => V.jump(s) });
    }

    return results.sort((a, b) => b.s - a.s).slice(0, 8);
  }

  // ---------- The search box ----------

  const box = V.el("input", "search");
  box.type = "search";
  box.placeholder = "Search VTOP (press /)";
  box.title = "Try: notes, attendance, dbms ppt, fees, hostel leave";
  let results = [], active = 0;

  function show() {
    results = search(box.value);
    active = 0;
    if (!box.value.trim()) return V.closeMenu();
    const menu = V.showMenu(box, {
      title: results.length ? "Enter opens the first one" : "",
      items: results.length ? results.map((r) => ({ label: r.label, hint: r.hint, onClick: () => open(r) }))
        : [{ label: V.mem.pages.length ? "Nothing found. Try another word." : "Open VTOP's menu once so I can learn its pages." }],
    });
    highlight(menu);
  }
  function highlight(menu = box.getRootNode().querySelector(".menu")) {
    if (!menu) return;
    menu.querySelectorAll("button.item").forEach((b, i) => b.classList.toggle("active", i === active));
  }
  function open(r) {
    box.value = "";
    V.closeMenu();
    r.go();
  }

  box.addEventListener("input", show);
  box.addEventListener("focus", () => box.value && show());
  box.addEventListener("keydown", (e) => {
    e.stopPropagation(); // VTOP doesn't need to see what you type here
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length) active = (active + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length;
      highlight();
    } else if (e.key === "Enter" && results[active]) {
      open(results[active]);
    } else if (e.key === "Escape") {
      box.value = "";
      V.closeMenu();
      box.blur();
    }
  });

  // Press "/" anywhere on VTOP (outside a text box) to jump to search.
  document.addEventListener("keydown", (e) => {
    const t = e.target;
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
    e.preventDefault();
    box.focus();
  });

  V.tool(box, true);
})();
