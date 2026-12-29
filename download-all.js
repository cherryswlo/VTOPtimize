// VTOPtimize: download all your notes in one click (feature 4 in feat.md).
//
// Each teacher's materials page on VTOP already has a "Download ALL Materials" button. What's new here:
//   - every subject at once, with *your own* teacher picked for each (read from your timetable, where
//     each class has its class id; Course Page lists every teacher, so it can't tell which one is yours),
//   - files saved into folders: Downloads/VTOPtimize/<semester>/<course>/<teacher>/ (background.js does this),
//   - a short report at the end: "DBMS: 1 file ✓ · OS: teacher hasn't posted anything yet",
//   - polite to VTOP (one subject at a time, a pause in between), and if VTOP logs you out halfway it
//     remembers where it stopped: log in again and click "Resume".

(async function () {
  const V = await globalThis.VTOPtimizeReady;
  if (!V) return;

  const KEY = "notesDownload";
  const PAUSE_MS = 2500; // between subjects
  // The saved state of a run (in the extension's storage, so it survives being logged out):
  //   { sem, semLabel, courses: [{ value, label }], next: index of the next course, results: [{ label, text, ok }],
  //     finished: true/false }
  let job = (await chrome.storage.local.get(KEY))[KEY] || null;
  const saveJob = () => chrome.storage.local.set({ [KEY]: job });
  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => ({ ok: false }));

  // ---------- Working out the semester, your courses and your teachers ----------

  // Open Course Page and pick the semester (the newest one if we don't know which). Learns your courses.
  async function openSemester(sem) {
    await V.openCoursePage();
    const sel = document.getElementById("semesterSubId");
    if (!sem) sem = ([...sel.options].find((o) => o.value) || {}).value;
    if (!sem) throw new Error("Course Page shows no semesters");
    await V.choose("semesterSubId", sem, sem);
    await V.waitFor(() => {
      const c = document.getElementById("courseCode");
      return c && [...c.options].some((o) => o.value);
    }, 10000);
    const p = V.readPage();
    if (p.kind === "picker") V.learnFromPicker(p);
    if (!(V.mem.courses[sem] || []).length) throw new Error("Course Page shows no courses for this semester");
    return { sem, semLabel: p.kind === "picker" && p.sem.selectedOptions[0] ? p.sem.selectedOptions[0].text.trim() : sem };
  }

  // Your class ids for a semester, read from VTOP's timetable. A class id is the semester id plus a few
  // digits (AP2026272 → AP2026272000307), so we look for those anywhere on the page instead of relying on
  // the table's exact layout. Answers an empty set if the timetable can't be read.
  async function myClassIds(sem) {
    const page = V.mem.pages.find((p) => /time\s*table/i.test(p.label) || /timetable/i.test(p.url));
    if (!page) return new Set();
    const id = new RegExp("\\b" + sem.replace(/[^\w]/g, "") + "\\d{3,}\\b", "g");
    // Look at each piece of text on its own: the page's whole text glues table cells together.
    const found = () => {
      const ids = new Set();
      const root = V.area();
      if (!root) return ids;
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) for (const m of walk.currentNode.nodeValue.match(id) || []) ids.add(m);
      return ids;
    };
    try {
      // Wait for the timetable itself: the page on screen now may show a class id too.
      const before = V.area() && V.area().firstElementChild;
      await V.openMenuPage(page.url, () => {
        const now = V.area() && V.area().firstElementChild;
        return now && now !== before && (document.getElementById("semesterSubId") || found().size);
      }, "Time Table");
      if (document.getElementById("semesterSubId")) await V.choose("semesterSubId", sem, sem);
      return (await V.waitFor(() => (found().size ? found() : null), 15000)) || new Set();
    } catch (err) {
      V.log("couldn't read the timetable:", err);
      return new Set();
    }
  }

  // All classes we know of for a course (from earlier visits to Course Page).
  const knownClasses = (sem, course) =>
    Object.entries(V.mem.classes).filter(([k]) => k.startsWith(sem + "|" + course + "|")).flatMap(([, v]) => v);

  // Find your class for one course: from the timetable if possible, else the teacher you last opened.
  async function myClass(sem, course, mine) {
    let classes = knownClasses(sem, course.value);
    if (mine.size && !classes.some((c) => mine.has(c.classId))) {
      // Not seen yet: pick the course on Course Page so VTOP lists its classes, and learn them.
      await V.openCoursePage();
      await V.choose("semesterSubId", sem, sem);
      await V.choose("courseCode", course.value, course.label);
      await V.waitFor(() => V.classRows(V.area()).length, 10000);
      await V.sleep(500);
      const p = V.readPage();
      if (p.kind === "picker") V.learnFromPicker(p);
      classes = knownClasses(sem, course.value);
    }
    const fromTimetable = classes.find((c) => mine.has(c.classId));
    if (fromTimetable) return { spot: fromTimetable, how: "your timetable" };
    const last = V.mem.last[sem + "|" + course.value];
    if (last) return { spot: last, how: "the teacher you last opened" };
    return null;
  }

  // ---------- Downloading one teacher's materials ----------

  const isDownloadAll = (b) => /download\s*all/i.test(V.labelOf(b));

  async function downloadClass(job, spot) {
    await V.openClass(spot);
    await V.sleep(800); // let the file list finish drawing
    const button = V.clickables(V.area()).find(isDownloadAll);
    if (!button) return { files: 0, tried: false };

    // Tell background.js which folder this teacher's files go in, then press VTOP's own button.
    const folder = ["VTOPtimize", V.shortSem(job.semLabel), V.shortCourse(spot.courseLabel), V.shortFac(spot.facLabel)].join("/");
    const since = Date.now();
    await send({ type: "notesFolder", folder });
    button.click();

    // Wait for Chrome to start the file. VTOP zips everything first, which can take a while.
    for (let t = 0; t < 45000; t += 1000) {
      const r = await send({ type: "notesDownloadsSince", since });
      const files = (r && r.files) || [];
      if (files.length) {
        await V.sleep(2000); // in case VTOP sends more than one file
        const again = await send({ type: "notesDownloadsSince", since });
        return { files: ((again && again.files) || files).length, tried: true };
      }
      await V.sleep(1000);
    }
    return { files: 0, tried: true };
  }

  // ---------- Running a whole job ----------

  async function runJob(say) {
    const total = job.courses.length;
    say(`Finding your teachers in the timetable…`);
    const mine = await myClassIds(job.sem);
    V.log(mine.size ? `timetable: ${mine.size} classes are yours` : "timetable gave no class ids; using the teachers you last opened");
    while (job.next < total) {
      const course = job.courses[job.next];
      const name = V.shortCourse(course.label);
      say(`Notes ${job.next + 1}/${total}: ${name}…`);
      const found = await myClass(job.sem, course, mine);
      let result;
      if (!found) {
        result = { label: name, ok: false, text: "couldn't tell which teacher is yours (open their materials once, then try again)" };
      } else {
        const fac = V.shortFac(found.spot.facLabel);
        const r = await downloadClass(job, found.spot); // throws if VTOP logged us out: the job stays resumable
        if (!r.files && !r.tried) result = { label: name, ok: false, text: `${fac} hasn't posted anything yet` };
        else if (!r.files) result = { label: name, ok: false, text: `${fac}: VTOP sent no file (try their page by hand)` };
        else result = { label: name, ok: true, text: `${r.files} file${r.files > 1 ? "s" : ""} from ${fac} ✓`, how: found.how };
      }
      job.results.push(result);
      job.next++;
      await saveJob();
      if (job.next < total) await V.sleep(PAUSE_MS);
    }
    job.finished = true;
    await saveJob();
    await send({ type: "notesFolder", folder: "" });
    showReport();
  }

  async function start(onlyCourse) {
    const ok = await V.run("Getting your course list…", async (say) => {
      let sem = V.mem.current && V.mem.current.sem;
      const s = await openSemester(sem);
      const courses = V.mem.courses[s.sem].filter((c) => !onlyCourse || c.value === onlyCourse);
      job = { sem: s.sem, semLabel: s.semLabel, courses, next: 0, results: [], finished: false };
      await saveJob();
      await runJob(say);
    });
    if (!ok && job && !job.finished) V.log("download stopped; it can be resumed");
  }

  const resume = () => V.run("Resuming…", (say) => runJob(say));

  // ---------- The button and the report ----------

  function showReport() {
    if (!job) return;
    const ok = job.results.filter((r) => r.ok).length;
    V.showMenu(button, {
      title: `${V.shortSem(job.semLabel)}: notes from ${ok} of ${job.courses.length} subjects` +
        (job.finished ? " · saved in Downloads/VTOPtimize" : ` · stopped after ${job.next}`),
      items: job.results.map((r) => ({ label: r.label + ": " + r.text, hint: r.how ? "Teacher from " + r.how : "" }))
        .concat(job.finished ? [] : [{ label: "Resume from " + V.shortCourse(job.courses[job.next].label), onClick: resume }]),
    });
  }

  function openMenu() {
    const sem = V.mem.current && V.mem.current.sem;
    const courses = (sem && V.mem.courses[sem]) || [];
    const items = [];
    if (job && !job.finished) {
      items.push({ label: `Resume (${job.next} of ${job.courses.length} done)`, hint: "Carries on where it stopped", onClick: resume });
    }
    items.push({
      label: "All my subjects" + (sem ? " (" + V.shortSem(V.mem.current.semLabel) + ")" : ""),
      hint: "Your own teacher for each, into Downloads/VTOPtimize/…",
      onClick: () => start(),
    });
    for (const c of courses) {
      items.push({ label: "Just " + V.shortCourse(c.label), onClick: () => start(c.value) });
    }
    if (job && job.results.length) items.push({ label: "Show the last report", onClick: () => setTimeout(showReport) });
    V.showMenu(button, { title: "Download notes", items });
  }

  const button = V.actionButton("Download notes ▾", "Download every subject's materials from your own teachers",
    () => (V.menuIsFor(button) ? V.closeMenu() : openMenu()));
  V.tool(button);

  // Logged out halfway through? After logging in again, offer to carry on.
  if (job && !job.finished && V.freshLogin) {
    V.log("an unfinished notes download is waiting");
    setTimeout(openMenu, 1500);
  }
})();
