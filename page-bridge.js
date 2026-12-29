// VTOPtimize page bridge. Runs inside VTOP's own page (Chrome calls this the "main world"), because the
// extension's other scripts live in a sealed-off copy of the page and can't call VTOP's own functions.
//
// It does one job: when breadcrumbs.js asks, it calls the function behind a Course Page "View" button
// with the three values that button would use (semester id, faculty id, class id). That opens a class's
// materials directly, without going through the four dropdowns.

(function () {
  const NAME = /^[A-Za-z_$][\w$]*$/;
  const VALUE = /^[\w-]+$/;

  document.addEventListener("vtoptimize:view", (e) => {
    let req;
    try {
      req = JSON.parse(e.detail);
    } catch {
      return;
    }
    const ok =
      typeof req.fn === "string" && NAME.test(req.fn) && typeof window[req.fn] === "function" &&
      Array.isArray(req.args) && req.args.length === 3 && req.args.every((a) => typeof a === "string" && VALUE.test(a));
    // Answer first: VTOP's function only starts loading the page and returns straight away.
    document.dispatchEvent(new CustomEvent("vtoptimize:view-result", { detail: JSON.stringify({ id: req.id, ok }) }));
    if (ok) window[req.fn](...req.args);
  });
})();
