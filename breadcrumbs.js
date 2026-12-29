// VTOPtimize: the bar above VTOP's pages, breadcrumbs and saved spots (feature 3 in feat.md).
//
// VTOP's Course Page is four dropdowns (semester → course → slot → faculty), then a table of classes with
// a "View" button each. View opens that class's materials and throws the dropdowns away. VTOP's own
// "Go Back" brings them back blank, except the semester.
//
// This script adds a bar above the page that shows where you are:
//     Course Page › Fall 2026-27 › Data Structures and Algorithms ▾ › D1+TD1 · Asha Example ▾
// Click a piece to change just that choice. The trick: a View button only needs three values (semester id,
// faculty id, class id). We remember them as you browse, and page-bridge.js can open any class in one step.
//
// "Save this spot" keeps such a class in a list, and one saved spot can open by itself after you log in.
//
// The bar is also home to the other features. search.js and download-all.js add their buttons through
// the small toolkit at the bottom of this file (window.VTOPtimize).

let markReady;
globalThis.VTOPtimizeReady = new Promise((r) => (markReady = r)); // the other files wait for this

(async function () {
  if (location.pathname !== "/vtop/content") return; // only inside logged-in VTOP

  const COURSE_PAGE = "academics/common/StudentCoursePage";
  const STORE_KEY = "courseNav";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (...a) => console.log("[VTOPtimize]", ...a);

  // What we remember between visits (kept in the extension's storage, on this computer only):
  //   viewFn   name of VTOP's function behind "View". It's a scrambled name, so we learn it, not hard-code it.
  //   courses  { semesterId: [{ value, label }] }   your registered courses in each semester
  //   classes  { "sem|course|slot": [spot, ...] }   every class (teacher) listed for a course and slot
  //   last     { "sem|course": spot }               the class you last opened for each course
  //   current  spot                                  the class you opened most recently
  //   saved    [spot, ...]                           your saved spots
  //   home     classId                               the saved spot to open after logging in
  //   pages    [{ url, label }]                      VTOP's menu, for search.js
  // A "spot" is { sem, semLabel, course, courseLabel, slot, slotLabel, fac, facLabel, classId }.
  const mem = Object.assign(
    { viewFn: "", courses: {}, classes: {}, last: {}, current: null, saved: [], home: "", pages: [] },
    (await chrome.storage.local.get(STORE_KEY))[STORE_KEY]
  );
  const save = () => chrome.storage.local.set({ [STORE_KEY]: mem });

  // ---------- Reading VTOP's page ----------

  // The middle of the screen, where VTOP swaps pages in and out.
  const area = () => document.getElementById("page-wrapper") || document.getElementById("b5-pagewrapper");

  // A View button's onclick looks like:  javascript: someScrambledName('AP2026272','70123','AP2026272000307');
  const VIEW_CALL = /^\s*(?:javascript:)?\s*([A-Za-z_$][\w$]*)\s*\(\s*'([\w-]+)'\s*,\s*'([\w-]+)'\s*,\s*'([\w-]+)'\s*\)\s*;?\s*$/;
  function parseView(btn) {
    const m = (btn.getAttribute("onclick") || "").match(VIEW_CALL);
    return m && { fn: m[1], sem: m[2], fac: m[3], classId: m[4] };
  }

  const options = (sel) => [...sel.options].filter((o) => o.value).map((o) => ({ value: o.value, label: o.text.trim() }));
  const chosenText = (sel) => (sel.selectedOptions[0] ? sel.selectedOptions[0].text.trim() : "");
  const clickables = (root) => [...root.querySelectorAll("button, input[type=button], input[type=submit], a")];
  const labelOf = (b) => (b.textContent || b.value || "").replace(/\s+/g, " ").trim();

  // The table whose first row has a "Class Id" column: the class list (dropdown page) or the
  // one-row header on the materials page. Returns its rows with a get("column name") helper.
  function classRows(root) {
    for (const table of root.querySelectorAll("table")) {
      const rows = [...table.rows];
      const head = rows.find((r) => /class\s*id/i.test(r.textContent));
      if (!head) continue;
      const names = [...head.cells].map((c) => c.textContent.trim().toLowerCase());
      return rows
        .filter((r) => r !== head && r.cells.length === head.cells.length)
        .map((r) => ({ row: r, get: (name) => (r.cells[names.indexOf(name)] || { textContent: "" }).textContent.trim() }));
    }
    return [];
  }

  // Which screen of Course Page we're on, if any.
  function readPage() {
    const root = area();
    if (!root) return { kind: "none" };
    const sem = root.querySelector("#semesterSubId");
    const course = root.querySelector("#courseCode");
    const slot = root.querySelector("#slotId");
    if (sem && course && slot) return { kind: "picker", root, sem, course, slot };
    const goBack = clickables(root).some((b) => /go\s*back/i.test(labelOf(b)));
    const row = goBack && classRows(root)[0];
    if (row && row.get("class id")) {
      return {
        kind: "materials",
        root,
        header: {
          classId: row.get("class id"),
          courseLabel: [row.get("course code"), row.get("course title")].filter(Boolean).join(" - "),
          slotLabel: row.get("slot"),
          facLabel: row.get("faculty"),
        },
      };
    }
    return { kind: "other", root };
  }

  // On the dropdown screen: remember your course list and the classes VTOP lists.
  function learnFromPicker(p) {
    const sem = p.sem.value;
    if (!sem) return;
    let changed = false;
    const courses = options(p.course);
    if (courses.length && JSON.stringify(courses) !== JSON.stringify(mem.courses[sem])) {
      mem.courses[sem] = courses;
      changed = true;
    }
    const course = p.course.value;
    if (course) {
      // VTOP lists classes as soon as a course is picked (all slots), or for one slot once a slot is
      // picked. The table writes a slot as "D1/TD1", the slot dropdown as "D1+TD1": match them up.
      const norm = (s) => s.replace(/\s+/g, "").replace(/\+/g, "/").toUpperCase();
      const slotFor = (rowSlot) => options(p.slot).find((o) => norm(o.label) === norm(rowSlot));
      const bySlot = {};
      for (const r of classRows(p.root)) {
        const btn = r.row.querySelector("button, input[type=button], a");
        const v = btn && parseView(btn);
        const slot = slotFor(r.get("slot"));
        if (!v || v.sem !== sem || !slot) continue;
        if (mem.viewFn !== v.fn) {
          mem.viewFn = v.fn;
          changed = true;
        }
        (bySlot[slot.value] = bySlot[slot.value] || []).push({
          sem, semLabel: chosenText(p.sem), course, courseLabel: chosenText(p.course),
          slot: slot.value, slotLabel: slot.label, fac: v.fac, facLabel: r.get("faculty"), classId: v.classId,
        });
      }
      for (const [slot, spots] of Object.entries(bySlot)) {
        const key = [sem, course, slot].join("|");
        if (JSON.stringify(spots) !== JSON.stringify(mem.classes[key])) {
          mem.classes[key] = spots;
          changed = true;
        }
      }
    }
    if (changed) save();
  }

  // VTOP's side menu: every page you can open, with the name VTOP loads it by. search.js uses this.
  function learnMenu() {
    const seen = new Set();
    const pages = [];
    for (const a of document.querySelectorAll("a[data-url]")) {
      const url = a.getAttribute("data-url");
      const label = labelOf(a);
      if (!url || !label || seen.has(url) || /^(#|javascript)/i.test(url)) continue;
      seen.add(url);
      pages.push({ url, label });
    }
    if (pages.length && JSON.stringify(pages) !== JSON.stringify(mem.pages)) {
      mem.pages = pages;
      save();
    }
  }

  const findSpot = (classId) =>
    Object.values(mem.classes).flat().find((s) => s.classId === classId);

  function setCurrent(spot) {
    mem.current = spot;
    mem.last[spot.sem + "|" + spot.course] = spot;
    save();
  }

  // When you click a View button yourself, remember which class you opened.
  document.addEventListener("click", (e) => {
    const btn = e.target.closest && e.target.closest("button, input[type=button], a");
    const v = btn && parseView(btn);
    if (!v) return;
    const p = readPage();
    if (p.kind !== "picker") return;
    learnFromPicker(p);
    const spot = findSpot(v.classId);
    if (spot) setCurrent(spot);
  }, true);

  // ---------- Moving around VTOP for you ----------

  async function waitFor(check, ms) {
    for (let t = 0; t < ms; t += 200) {
      const found = check();
      if (found) return found;
      await sleep(200);
    }
    return null;
  }

  // Open a page from VTOP's side menu, by the name VTOP loads it by. `ready` says when it has arrived.
  async function openMenuPage(url, ready, name) {
    const link = await waitFor(() => document.querySelector(`a.systemMainMenu[data-url="${CSS.escape(url)}"]`) ||
      document.querySelector(`a[data-url="${CSS.escape(url)}"]`), 5000);
    if (!link) throw new Error(`couldn't find ${name} in VTOP's menu`);
    link.click();
    if (ready && !(await waitFor(ready, 15000))) {
      throw new Error(`VTOP didn't open ${name}. If you were logged out, log in and try again`);
    }
  }

  async function openCoursePage() {
    const old = document.getElementById("semesterSubId");
    await openMenuPage(COURSE_PAGE, () => {
      const s = document.getElementById("semesterSubId");
      return s && s !== old;
    }, "Course Page");
  }

  // Pick a value in one of the dropdowns, waiting for VTOP to fill that dropdown first.
  const STEP = { semesterSubId: "semester", courseCode: "course", slotId: "slot" };
  async function choose(id, value, label) {
    const sel = await waitFor(() => {
      const s = document.getElementById(id);
      return s && [...s.options].some((o) => o.value === value) ? s : null;
    }, 10000);
    if (!sel) throw new Error(`stopped at the ${STEP[id] || id} step: "${label}" isn't in VTOP's list`);
    if (sel.value === value) return;
    sel.value = value;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Open Course Page and redo the dropdowns up to a step ("semester", "course" or "slot").
  async function goToStep(spot, upto) {
    await openCoursePage();
    await choose("semesterSubId", spot.sem, spot.semLabel);
    if (upto === "semester") return;
    await choose("courseCode", spot.course, spot.courseLabel);
    if (upto === "course") return;
    await choose("slotId", spot.slot, spot.slotLabel);
  }

  // Ask page-bridge.js to call VTOP's View function. Answers true if VTOP's function was there to call.
  function callView(spot) {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const finish = (ok) => {
        document.removeEventListener("vtoptimize:view-result", onResult);
        clearTimeout(timer);
        resolve(ok);
      };
      const onResult = (e) => {
        let r;
        try {
          r = JSON.parse(e.detail);
        } catch {
          return;
        }
        if (r.id === id) finish(!!r.ok);
      };
      const timer = setTimeout(() => finish(false), 1000);
      document.addEventListener("vtoptimize:view-result", onResult);
      document.dispatchEvent(new CustomEvent("vtoptimize:view", {
        detail: JSON.stringify({ id, fn: mem.viewFn, args: [spot.sem, spot.fac, spot.classId] }),
      }));
    });
  }

  const materialsOpen = (classId) => {
    const p = readPage();
    return p.kind === "materials" && p.header.classId === classId;
  };

  // Open one class's materials. Fast way first (one call), then the slow way (the dropdowns, like a person).
  async function openClass(spot) {
    if (materialsOpen(spot.classId)) return;
    if (mem.viewFn) {
      // VTOP only defines the View function once Course Page has been opened, so open it if needed.
      let called = await callView(spot);
      if (!called) {
        await openCoursePage();
        called = await callView(spot);
      }
      if (called && (await waitFor(() => materialsOpen(spot.classId), 15000))) return;
      log("direct jump didn't work, going through the dropdowns");
    }
    if (!spot.course || !spot.slot) throw new Error("not enough is known about this class to find it again");
    await goToStep(spot, "slot");
    const btn = await waitFor(() => clickables(area())
      .find((b) => (parseView(b) || {}).classId === spot.classId), 10000);
    if (!btn) throw new Error(`stopped at the teacher step: ${shortFac(spot.facLabel)} isn't listed for ${spot.slotLabel}`);
    btn.click();
    if (!(await waitFor(() => materialsOpen(spot.classId), 15000))) throw new Error("VTOP didn't open the materials page");
  }

  // ---------- Short names for the bar ----------

  const shortSem = (s) => (s || "").replace(/\s*semester\s*/i, " ").trim();
  const shortFac = (s) => (s || "").replace(/^\d+\s*-\s*/, "").replace(/\s*-\s*[A-Z]+$/, "").trim();
  function shortCourse(s) {
    const parts = (s || "").split(" - ");
    return parts.length >= 3 ? parts.slice(1, -1).join(" - ") + " · " + parts[parts.length - 1]
      : parts.length === 2 ? parts[1] : s || "";
  }
  const spotName = (s) => shortCourse(s.courseLabel) + " · " + shortFac(s.facLabel);

  // ---------- The bar ----------

  let busy = false, status = "", isError = false, menuOpen = false, menuAnchor = null;

  const host = document.createElement("div");
  host.id = "vtoptimize-bar";
  host.dataset.version = chrome.runtime.getManifest().version; // lets you check which version is running
  const shadow = host.attachShadow({ mode: "open" }); // keeps VTOP's styles and ours apart
  shadow.innerHTML = `<style>
    :host { all: initial; display: block; position: relative; z-index: 1000; font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
    .bar { position: relative; display: flex; align-items: center; flex-wrap: wrap; gap: 4px; margin: 0 0 8px;
      padding: 6px 12px; background: #eaf2fd; border: 1px solid #b9d3f5; border-radius: 6px; color: #0c447c; }
    .brand { font-size: 11px; font-weight: 600; color: #185fa5; margin-right: 8px; }
    .main, .tools { display: contents; }
    .sep { color: #85b7eb; }
    button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
    input { font: inherit; }
    .crumb { padding: 2px 5px; border-radius: 4px; max-width: 32ch; overflow: hidden; text-overflow: ellipsis;
      white-space: nowrap; text-decoration: underline; text-underline-offset: 3px; }
    .crumb:hover { background: #d4e6fb; }
    .crumb.plain { cursor: default; text-decoration: none; }
    .crumb.plain:hover { background: none; }
    .crumb.here { font-weight: 600; }
    .bar.busy .crumb, .bar.busy .action { pointer-events: none; opacity: .6; }
    .spacer { flex: 1; }
    .status { color: #185fa5; }
    .status.error { color: #a32d2d; }
    .action { padding: 3px 10px; border: 1px solid #85b7eb; border-radius: 4px; background: #fff; white-space: nowrap; }
    .action:hover { background: #f4f9ff; }
    .search { width: 200px; padding: 3px 8px; border: 1px solid #85b7eb; border-radius: 4px; background: #fff; color: #2c2c2a; }
    .menu { position: absolute; top: 100%; margin-top: 2px; min-width: 260px; max-width: 420px; max-height: 380px; overflow: auto;
      padding: 4px 0; background: #fff; border: 1px solid #b4b2a9; border-radius: 6px; color: #2c2c2a;
      box-shadow: 0 4px 16px rgba(0,0,0,.15); }
    .menu-title { padding: 4px 12px; font-size: 11px; color: #888780; }
    .row { display: flex; align-items: stretch; }
    .item { display: block; flex: 1; min-width: 0; padding: 6px 12px; text-align: left; }
    button.item:hover, .item.active { background: #f1efe8; }
    .item.current { color: #185fa5; font-weight: 600; }
    .item.text { cursor: default; }
    .mini { padding: 0 8px; color: #5f5e5a; }
    .mini:hover { background: #f1efe8; color: #0c447c; }
    .mini.on { color: #185fa5; font-weight: 600; }
    .hint { display: block; font-size: 11px; font-weight: 400; color: #5f5e5a; }
  </style><div class="bar"><span class="brand">VTOPtimize</span><span class="main"></span><span class="tools"></span></div>`;
  const bar = shadow.querySelector(".bar");
  const main = shadow.querySelector(".main");
  const tools = shadow.querySelector(".tools");

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text; // textContent, never innerHTML: VTOP's text is shown as plain text
    return e;
  }

  function actionButton(label, tip, onClick) {
    const b = el("button", "action", label);
    b.title = tip || label;
    b.addEventListener("click", (e) => { e.stopPropagation(); onClick(e); });
    return b;
  }

  // A crumb: plain text, a link (onClick), or a switcher (menu = { title, items: [...] }, see showMenu).
  function crumb(label, { onClick, menu, here, tip } = {}) {
    const b = el("button", "crumb" + (here ? " here" : "") + (onClick || menu ? "" : " plain"), label + (menu ? " ▾" : ""));
    b.title = tip || label;
    if (onClick) b.addEventListener("click", onClick);
    if (menu) b.addEventListener("click", (e) => { e.stopPropagation(); menuAnchor === b ? closeMenu() : showMenu(b, menu); });
    return b;
  }

  // A drop-down list under `anchor`. menu = { title, items: [{ label, hint, current, onClick,
  // extras: [{ label, tip, on, onClick }] }] }. An item without onClick is shown as plain text.
  function showMenu(anchor, menu) {
    closeMenu();
    const box = el("div", "menu");
    const a = anchor.getBoundingClientRect(), b = bar.getBoundingClientRect();
    box.style.left = Math.max(0, Math.min(a.left - b.left, b.width - 300)) + "px";
    if (menu.title) box.append(el("div", "menu-title", menu.title));
    for (const it of menu.items) {
      const row = el("div", "row");
      const item = el(it.onClick ? "button" : "div", "item" + (it.current ? " current" : "") + (it.onClick ? "" : " text"),
        (it.current ? "✓ " : "") + it.label);
      if (it.hint) item.append(el("span", "hint", it.hint));
      if (it.onClick) item.addEventListener("click", () => { closeMenu(); it.onClick(); });
      row.append(item);
      for (const x of it.extras || []) {
        const m = el("button", "mini" + (x.on ? " on" : ""), x.label);
        m.title = x.tip || "";
        m.addEventListener("click", (e) => { e.stopPropagation(); x.onClick(); });
        row.append(m);
      }
      box.append(row);
    }
    bar.append(box);
    menuOpen = true;
    menuAnchor = anchor;
    return box;
  }
  function closeMenu() {
    const m = shadow.querySelector(".menu");
    if (m) m.remove();
    menuOpen = false;
    menuAnchor = null;
    if (m) setTimeout(render); // catch up on anything that changed while the menu was open
  }
  document.addEventListener("click", (e) => { if (menuOpen && !e.composedPath().includes(host)) closeMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

  // Run a move, showing progress and, if it fails, where it stopped. The task can call
  // say("…") to update the progress text. Answers true if it finished.
  async function run(what, task) {
    if (busy) return false;
    busy = true; status = what; isError = false;
    render();
    let ok = true;
    try {
      await task((text) => { status = text; render(); });
      status = "";
    } catch (err) {
      log(err);
      status = "Couldn't finish: " + err.message + ".";
      isError = true;
      ok = false;
    }
    busy = false;
    render();
    return ok;
  }

  const jump = (spot) => run(`Opening ${spotName(spot)}…`, async () => {
    await openClass(spot);
    setCurrent(spot);
  });
  const step = (spot, upto, what) => run(what, () => goToStep(spot, upto));

  // ---------- Saved spots ----------

  const isSaved = (classId) => mem.saved.some((s) => s.classId === classId);
  function toggleSaved(spot) {
    if (isSaved(spot.classId)) {
      mem.saved = mem.saved.filter((s) => s.classId !== spot.classId);
      if (mem.home === spot.classId) mem.home = "";
    } else {
      mem.saved.push({ ...spot });
    }
    save();
    render();
  }
  function setHome(classId) {
    mem.home = mem.home === classId ? "" : classId;
    save();
  }

  function openSaved() {
    const items = mem.saved.map((s) => ({
      label: spotName(s),
      hint: shortSem(s.semLabel) + " · " + s.slotLabel + (mem.home === s.classId ? " · opens after you log in" : ""),
      onClick: () => jump(s),
      extras: [
        { label: "⌂", on: mem.home === s.classId, tip: "Open this one by itself after you log in",
          onClick: () => { setHome(s.classId); openSaved(); } },
        { label: "✕", tip: "Remove from saved spots", onClick: () => { toggleSaved(s); openSaved(); } },
      ],
    }));
    showMenu(savedButton, {
      title: items.length ? "Saved spots (⌂ = open after login)" : "Nothing saved yet",
      items: items.length ? items : [{ label: "Open a class's materials on Course Page, then click “☆ Save this spot”." }],
    });
  }
  const savedButton = actionButton("Saved spots ▾", "Classes you saved: one click opens them",
    () => (menuAnchor === savedButton ? closeMenu() : openSaved()));
  const settingsButton = actionButton("Settings", "Change your saved VTOP password and other settings",
    () => chrome.runtime.sendMessage({ type: "openSettings" }));
  tools.append(savedButton, settingsButton); // other files' buttons go in just before Settings

  // ---------- Breadcrumbs ----------

  function crumbsForMaterials(h) {
    // Use what we remember about this class if it's the one on screen; otherwise only what the page shows.
    const known = (mem.current && mem.current.classId === h.classId && mem.current) || findSpot(h.classId);
    const spot = known || { classId: h.classId, courseLabel: h.courseLabel, slotLabel: h.slotLabel, facLabel: h.facLabel };
    if (known && (!mem.current || mem.current.classId !== known.classId)) setCurrent(known);
    const out = [crumb("Course Page", { onClick: () => run("Opening Course Page…", openCoursePage), tip: "Start Course Page from the top" })];
    if (!spot.sem) {
      out.push(crumb(h.courseLabel, { here: true }), crumb(h.slotLabel + " · " + shortFac(h.facLabel), { here: true }));
      return out;
    }
    out.push(crumb(shortSem(spot.semLabel), {
      onClick: () => step(spot, "semester", "Opening " + shortSem(spot.semLabel) + "…"),
      tip: "Back to the course list for " + spot.semLabel,
    }));

    const courses = mem.courses[spot.sem] || [];
    out.push(crumb(shortCourse(spot.courseLabel), {
      tip: spot.courseLabel,
      menu: courses.length > 1 && {
        title: "Switch course, keep " + shortSem(spot.semLabel),
        items: courses.map((c) => {
          const last = mem.last[spot.sem + "|" + c.value];
          return {
            label: shortCourse(c.label),
            current: c.value === spot.course,
            hint: last ? "Opens " + shortFac(last.facLabel) + "'s materials again" : "Then pick a slot and teacher",
            onClick: () => last ? jump(last)
              : step({ ...spot, course: c.value, courseLabel: c.label }, "course", "Opening " + shortCourse(c.label) + "…"),
          };
        }),
      },
    }));

    const classes = mem.classes[[spot.sem, spot.course, spot.slot].join("|")] || [];
    out.push(crumb(spot.slotLabel + " · " + shortFac(spot.facLabel), {
      here: true,
      tip: spot.facLabel,
      menu: {
        title: "Switch teacher in " + spot.slotLabel,
        items: classes.map((c) => ({
          label: shortFac(c.facLabel),
          current: c.classId === spot.classId,
          onClick: () => c.classId !== spot.classId && jump(c),
        })).concat({
          label: "Another slot…",
          hint: "Back to the slot list for this course",
          onClick: () => step(spot, "course", "Opening the slot list…"),
        }),
      },
    }));
    out.spot = spot;
    return out;
  }

  const renderHooks = [];

  function render() {
    if (menuOpen) return; // don't close a menu you're using
    learnMenu();
    const p = readPage();
    const root = area();
    if (p.kind === "none") {
      host.style.display = "none";
      return;
    }
    host.style.display = "";
    if (root && host.nextElementSibling !== root) root.before(host); // sits just above the part VTOP swaps

    let parts = [];
    if (p.kind === "materials") parts = crumbsForMaterials(p.header);
    else if (p.kind === "picker") {
      learnFromPicker(p);
      parts.push(crumb("Course Page", { here: true }));
    }

    bar.className = "bar" + (busy ? " busy" : "");
    main.replaceChildren();
    parts.forEach((c, i) => {
      if (i) main.append(el("span", "sep", "›"));
      main.append(c);
    });
    main.append(el("span", "spacer"));
    if (status) main.append(el("span", "status" + (isError ? " error" : ""), status));
    else if (p.kind === "materials" && parts.spot) {
      const s = parts.spot;
      const saved = isSaved(s.classId);
      main.append(actionButton(saved ? "★ Saved" : "☆ Save this spot",
        saved ? "Click to remove it from your saved spots" : "Keep this class in “Saved spots”: one click opens it later",
        () => toggleSaved(s)));
    } else if (p.kind === "picker" && mem.current) {
      main.append(actionButton("Back to " + spotName(mem.current), "Open the class you last viewed", () => jump(mem.current)));
    }
    for (const hook of renderHooks) hook(p);
  }

  // Redraw whenever VTOP changes the page (it never reloads it, it swaps the middle part).
  let pending = 0;
  new MutationObserver(() => {
    clearTimeout(pending);
    pending = setTimeout(render, 150);
  }).observe(document.body, { childList: true, subtree: true });
  render();

  // ---------- Right after logging in: open your "home" saved spot ----------
  //
  // content.js writes the time it submitted the login form into this tab's sessionStorage. If that's
  // recent and we haven't acted on it yet, this page load is the first one after logging in.
  const nav = performance.getEntriesByType("navigation")[0];
  const submittedAt = Number(sessionStorage.getItem("val_submittedAt")) || 0;
  const handled = Number(sessionStorage.getItem("vtoptimize_landedFor")) || 0;
  const freshLogin = (!nav || nav.type === "navigate") &&
    ((submittedAt > handled && Date.now() - submittedAt < 10 * 60000) || /\/vtop\/(login|doLogin)/i.test(document.referrer));
  sessionStorage.setItem("vtoptimize_landedFor", String(submittedAt || Date.now()));
  const home = freshLogin && mem.home && mem.saved.find((s) => s.classId === mem.home);

  // ---------- The toolkit the other files use ----------

  markReady({
    mem, save, log, sleep, waitFor, el, area, readPage, clickables, labelOf, classRows,
    openMenuPage, openCoursePage, choose, openClass, learnFromPicker, findSpot, setCurrent,
    shortSem, shortFac, shortCourse, spotName,
    run, jump, showMenu, closeMenu, actionButton,
    isBusy: () => busy,
    menuIsFor: (node) => menuAnchor === node,
    freshLogin,
    tool: (node, first) => (first ? tools.prepend(node) : settingsButton.before(node)), // put a button/box on the bar
    onRender: (fn) => renderHooks.push(fn),
    render,
  });

  if (home) {
    log("fresh login: opening your home spot", spotName(home));
    await waitFor(() => document.querySelector(`a[data-url="${COURSE_PAGE}"]`), 15000);
    jump(home);
  }
})();
