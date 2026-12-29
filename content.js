// VTOPtimize (auto login part) - runs on every vtop.vitap.ac.in/vtop/* page.
// It works out which screen we're on (landing, login form, OTP) and does that screen's step.

(async function () {
  const settings = await chrome.storage.local.get(["username", "password", "autoLogin", "maybePassword"]);
  if (!settings.username || !settings.password) return;
  await noticeNewPassword(settings);
  if (settings.autoLogin === false) return;

  const $ = (sel) => document.querySelector(sel);
  const visible = (el) => !!el && el.offsetParent !== null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (...a) => console.log("[VAL]", ...a);

  // Stops us retrying forever if something goes wrong (wrong password, etc.).
  function allowAttempt(step, max = 2, windowMs = 60000) {
    const key = "val_" + step;
    const now = Date.now();
    const recent = JSON.parse(sessionStorage.getItem(key) || "[]").filter((t) => now - t < windowMs);
    if (recent.length >= max) return false;
    recent.push(now);
    sessionStorage.setItem(key, JSON.stringify(recent));
    return true;
  }

  function banner(text, isError = false) {
    let el = document.getElementById("val-banner");
    if (!el) {
      el = document.createElement("div");
      el.id = "val-banner";
      el.style.cssText =
        "position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:999999;" +
        "padding:8px 14px;border-radius:6px;font:14px system-ui,sans-serif;color:#fff;" +
        "box-shadow:0 2px 8px rgba(0,0,0,.3)";
      document.body.appendChild(el);
    }
    el.style.background = isError ? "#c0392b" : "#2563eb";
    el.textContent = "VTOPtimize: " + text;
    return el;
  }

  // Same red message, plus a way to settings.
  function loginProblem(text) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Settings";
    b.style.cssText = "margin-left:12px;padding:4px 10px;border:0;border-radius:4px;background:#fff;color:#962626;" +
      "font:500 14px system-ui,sans-serif;cursor:pointer";
    b.addEventListener("click", () => chrome.runtime.sendMessage({ type: "openSettings" }));
    banner(text, true).append(b);
  }

  // VTOP refused the saved password, which nearly always means you changed it. Ask for the new one right
  // here. Answers the new password once you've typed it.
  function askNewPassword(vtopSaid) {
    const old = document.getElementById("val-banner");
    if (old) old.remove();
    const host = document.createElement("div");
    host.id = "vtoptimize-password";
    const shadow = host.attachShadow({ mode: "closed" }); // keeps VTOP's styles and scripts out of it
    shadow.innerHTML = `<style>
      :host { all: initial; position: fixed; inset: 0; z-index: 999999; display: flex; justify-content: center;
        align-items: flex-start; padding: 12vh 16px 16px; background: rgba(0,0,0,.45); }
      form { width: 340px; padding: 24px; border-radius: 10px; background: #fff; color: #1c1c1e;
        box-shadow: 0 12px 32px rgba(0,0,0,.25); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
      h2 { margin: 0 0 4px; font-size: 18px; font-weight: 600; }
      p { margin: 0; color: #66666b; }
      .labels { display: flex; justify-content: space-between; margin: 20px 0 6px; }
      label { font-weight: 500; }
      input { box-sizing: border-box; width: 100%; height: 38px; padding: 0 10px; font: inherit; color: inherit;
        background: #fff; border: 1px solid #c4c4c9; border-radius: 6px; }
      input:focus { outline: 2px solid #185fa5; outline-offset: -1px; }
      button { font: inherit; cursor: pointer; }
      button:focus-visible { outline: 2px solid #185fa5; outline-offset: 2px; }
      .go { width: 100%; height: 38px; margin-top: 12px; border: 0; border-radius: 6px; background: #185fa5; color: #fff; font-weight: 500; }
      .go:hover { background: #124b84; }
      .link { padding: 0; border: 0; background: none; color: #66666b; }
      .link:hover { color: #1c1c1e; text-decoration: underline; text-underline-offset: 3px; }
      .foot { display: flex; justify-content: space-between; margin-top: 16px; }
    </style>
    <form role="dialog" aria-modal="true" aria-labelledby="t"><h2 id="t">Did your VTOP password change?</h2><p class="said"></p>
      <div class="labels"><label for="p">New password</label><button type="button" class="link show">Show</button></div>
      <input id="p" type="password" autocomplete="off">
      <button class="go">Save and log in</button>
      <div class="foot"><button type="button" class="link settings">Settings</button>
        <button type="button" class="link close">Not now</button></div>
    </form>`;
    const q = (sel) => shadow.querySelector(sel);
    const input = q("input");
    q(".said").textContent = "VTOP says: " + vtopSaid; // plain text, never HTML
    for (const type of ["keydown", "keypress", "keyup", "input"]) host.addEventListener(type, (e) => e.stopPropagation());
    document.body.appendChild(host);
    input.focus();
    return new Promise((resolve) => {
      const finish = (value) => { host.remove(); resolve(value); };
      q("form").addEventListener("submit", (e) => {
        e.preventDefault();
        if (e.isTrusted && input.value.trim()) finish(input.value.trim());
        else input.focus();
      });
      q(".show").addEventListener("click", (e) => {
        input.type = input.type === "password" ? "text" : "password";
        e.target.textContent = input.type === "password" ? "Show" : "Hide";
        input.focus();
      });
      q(".settings").addEventListener("click", () => chrome.runtime.sendMessage({ type: "openSettings" }));
      q(".close").addEventListener("click", () => finish(""));
      q("form").addEventListener("keydown", (e) => { if (e.key === "Escape") finish(""); });
    });
  }

  function setValue(input, value) {
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // ---- Screen 1: landing page with Student / Employee / Parent buttons ----
  const studentForm = $("#stdForm");
  if (studentForm && !$("#vtopLoginForm")) {
    if (!allowAttempt("landing", 12, 120000)) return;
    banner("opening student login…");
    studentForm.submit();
    return;
  }

  // ---- Screen 3: OTP box. VTOP asks for it after inactivity or from a new IP address. ----
  const otpInput = $("#securityOtpCode");
  if (visible(otpInput)) {
    await handleOtp(otpInput);
    return;
  }

  // ---- Screen 2: username / password / captcha form ----
  const loginForm = $("#vtopLoginForm");
  if (loginForm && visible($("#username"))) {
    await handleLogin(loginForm);
  }

  async function handleOtp(otpInput) {
    if (!allowAttempt("otp", 3, 180000)) {
      banner("OTP didn't work automatically. Type it from your email.", true);
      return;
    }
    banner("waiting for the OTP email…");
    // The OTP was sent when we submitted the password. If we don't know when, look back 3 minutes
    // (VTOP OTPs expire after 180 seconds).
    const since = Number(sessionStorage.getItem("val_submittedAt")) || Date.now() - 180000;
    const tried = new Set();
    for (let round = 0; round < 2; round++) {
      let res;
      try {
        // Up to ~3 minutes (the OTP's lifetime), which leaves time to sign in to Gmail if needed.
        res = await chrome.runtime.sendMessage({ type: "getOtp", since, timeoutMs: 170000 });
      } catch (err) {
        res = { ok: false, error: String(err) };
      }
      if (!res || !res.ok) {
        banner((res && res.error) || "couldn't read the OTP. Type it from your email.", true);
        otpInput.focus();
        return;
      }
      if (tried.has(res.otp)) break; // no newer OTP than the one that was rejected
      tried.add(res.otp);
      // Remember any message already on screen, so only a new one counts as a rejection.
      const errBefore = (($("#otpErrorMsg") || {}).textContent || "").trim();
      setValue(otpInput, res.otp);
      log("OTP read from email:", JSON.stringify(res.otp));
      banner("OTP " + res.otp + " entered, verifying…");
      const verifyBtn = [...document.querySelectorAll("#otpContent button, #otpContent input[type=button]")].find(
        (b) => /submitSecurityOtp/.test(b.getAttribute("onclick") || "") || /verify|submit/i.test(b.textContent || b.value || "")
      );
      if (verifyBtn) verifyBtn.click();
      else otpInput.dispatchEvent(new KeyboardEvent("keypress", { key: "Enter", bubbles: true }));

      // Success navigates away. If VTOP rejects it, it shows a new #otpErrorMsg. VTOP can be
      // slow, so give it up to 20 seconds before deciding.
      let vtopSaid = "";
      for (let i = 0; i < 80; i++) {
        await sleep(250);
        const err = $("#otpErrorMsg");
        const text = err && visible(err) ? err.textContent.trim() : "";
        if (text && text !== errBefore) {
          vtopSaid = text;
          log("OTP rejected:", text);
          break;
        }
      }
      if (!visible(otpInput)) return;
      banner("tried OTP \"" + res.otp + "\"" + (vtopSaid ? ", VTOP said: " + vtopSaid : ", no answer from VTOP") +
        ". Looking for a newer one…", true);
      await sleep(3000);
    }
    banner("OTP didn't work automatically. Type it from your email.", true);
    otpInput.focus();
  }

  async function handleLogin(loginForm) {
    // If VTOP is showing an error, decide whether it's safe to try again.
    const errorEl = [...document.querySelectorAll('span.text-danger[role="alert"], .alert-danger, span[role="alert"]')]
      .find((el) => el.textContent.trim() && !el.closest("#otpContent"));
    const errorText = errorEl ? errorEl.textContent.trim() : "";
    if (errorText) log("VTOP error on page:", errorText);
    // Only a wrong captcha is safe to retry. Any other error (wrong password, locked, "max fail
    // attempts reached", or wording we've never seen) stops here so we can't get the account locked.
    const captchaOnly = /captcha/i.test(errorText) &&
      !/password|credential|locked|blocked|disabled|attempt/i.test(errorText);
    const locked = /locked|blocked|disabled|attempt/i.test(errorText);
    const maybe = settings.maybePassword;
    if (errorText && !captchaOnly && !locked && /password|credential|invalid/i.test(errorText)) {
      if (maybe && maybe.triedAt) {
        // The password we saw you type on VTOP's change page wasn't it. Go back to the saved one.
        await chrome.storage.local.remove("maybePassword");
        settings.maybePassword = null;
      } else {
        const password = await askNewPassword(errorText);
        if (!password) return;
        await chrome.storage.local.set({ password, passwordSavedAt: Date.now() });
        await chrome.storage.local.remove("maybePassword");
        settings.password = password;
        settings.maybePassword = null;
      }
    } else if (errorText && !captchaOnly) {
      loginProblem("VTOP says: " + errorText.replace(/[.\s]+$/, "") + ".");
      return;
    }

    // VTOP randomly shows one of two login versions: Google reCAPTCHA or its own picture captcha.
    // Only the picture one can be filled automatically, so reload until that one appears.
    const captchaBox = $("#captchaStr");
    if (!visible(captchaBox)) {
      if (!allowAttempt("refresh", 10, 120000)) {
        banner("the picture captcha didn't show up after 10 reloads. Try again in a minute.", true);
        return;
      }
      banner("waiting for the picture-captcha version of the page…");
      location.href = "/vtop/open/page";
      return;
    }

    if (!allowAttempt("login", 5)) {
      loginProblem("login didn't go through after 5 tries. Stopping so we don't lock your account.");
      return;
    }

    setValue($("#username"), settings.username);
    const changed = settings.maybePassword && settings.maybePassword.from === "change page" ? settings.maybePassword : null;
    const filled = changed ? changed.value : settings.password;
    setValue($("#password"), filled);

    banner("reading the captcha…");
    const answer = await solveCaptcha();
    if (answer) {
      setValue(captchaBox, answer);
    } else {
      banner("couldn't read the captcha this time. Type it and press Enter.", true);
      captchaBox.focus();
    }

    // Submit once the captcha box has 6 characters (auto-filled, or typed by you).
    let leaving = false;
    window.addEventListener("beforeunload", () => (leaving = true));
    while (captchaBox.value.trim().length < 6) {
      await sleep(300);
      if (leaving) return; // you submitted it yourself
    }
    await sleep(400);
    if (leaving || sessionStorage.getItem("val_submittedFor") === location.href + captchaBox.value) return;
    sessionStorage.setItem("val_submittedFor", location.href + captchaBox.value);
    sessionStorage.setItem("val_submittedAt", String(Date.now()));
    // Logging in with the password we filled: forget anything half-typed earlier, so it can't get saved.
    const ours = $("#password").value === filled;
    if (ours && !changed) await chrome.storage.local.remove("maybePassword");
    if (ours && changed) await chrome.storage.local.set({ maybePassword: { ...changed, triedAt: Date.now() } });
    banner("logging in…");
    HTMLFormElement.prototype.submit.call(loginForm);
  }

  // Reads the captcha. If the model isn't sure, asks VTOP for a new picture (that's free: VTOP
  // just swaps the image) instead of submitting a likely-wrong answer.
  async function solveCaptcha() {
    const MIN_CONFIDENCE = 0.8;
    const MAX_PICTURES = 6;
    const findImg = () => $("#captchaBlock img") || $('img[src^="data:image"][aria-describedby="button-addon2"]');
    const waitForImg = async (oldSrc) => {
      for (let i = 0; i < 40; i++) {
        const img = findImg();
        if (img && img.complete && img.naturalWidth > 0 && img.src !== oldSrc) return img;
        await sleep(150);
      }
      return null;
    };

    let img = await waitForImg(null);
    let fallback = "";
    for (let n = 1; img && n <= MAX_PICTURES; n++) {
      let r = { text: "", confidence: 0 };
      try {
        r = VALCaptcha.read(img);
      } catch (e) {
        console.error("[VAL] captcha read failed:", e);
      }
      log(`captcha #${n}: "${r.text}" confidence ${r.confidence.toFixed(2)}`);
      if (r.text.length === 6 && r.confidence >= MIN_CONFIDENCE) return r.text;
      fallback = r.text.length === 6 ? r.text : "";
      if (n === MAX_PICTURES) break;
      const refresh = $("#button-addon2") || $('[onclick*="loadCaptcha"]');
      if (!refresh) break;
      banner(`captcha unclear, getting a new one (${n}/${MAX_PICTURES - 1})…`);
      const oldSrc = img.src;
      refresh.click();
      img = await waitForImg(oldSrc);
    }
    // Nothing confident: use the last guess for the current picture. A wrong captcha only
    // brings the login page back, and we try again.
    return fallback;
  }

  // ---- Noticing a new password by itself ----
  // Two ways you'd type one on VTOP: in the login form, or twice on a "change password" page. We keep it
  // aside as `maybePassword`, and it only replaces the saved one after a login with it has worked.
  async function noticeNewPassword(settings) {
    const FRESH_MS = 15 * 60000; // leaves time for the OTP
    const maybe = settings.maybePassword;
    if (location.pathname === "/vtop/content" && maybe) {
      const loggedInWithIt = maybe.from === "login form" ? maybe.at : maybe.triedAt;
      if (loggedInWithIt && Date.now() - loggedInWithIt < FRESH_MS) {
        await chrome.storage.local.set({ password: maybe.value, passwordSavedAt: Date.now() });
        await chrome.storage.local.remove("maybePassword");
        settings.password = maybe.value;
        settings.maybePassword = null;
        const el = banner("saved your new VTOP password.");
        setTimeout(() => el.remove(), 6000);
      }
    }

    const keep = (value, from) => {
      if (value === settings.password) return chrome.storage.local.remove("maybePassword");
      settings.maybePassword = { value, from, at: Date.now() };
      return chrome.storage.local.set({ maybePassword: settings.maybePassword });
    };
    // isTrusted = really you typing or clicking, not a script (ours included).
    document.addEventListener("input", (e) => {
      const user = document.querySelector("#vtopLoginForm #username");
      if (!e.isTrusted || !user || !e.target.matches("#vtopLoginForm #password")) return;
      const sameUser = user.value.trim().toLowerCase() === settings.username.toLowerCase();
      const typed = e.target.value.trim();
      if (sameUser && typed) keep(typed, "login form");
      else chrome.storage.local.remove("maybePassword");
    }, true);
    const lookForChange = (e) => {
      if (!e.isTrusted || document.querySelector("#vtopLoginForm")) return;
      if (e.type === "keydown" ? e.key !== "Enter" : !e.target.closest("button, a, input[type=button], input[type=submit]")) return;
      const typed = [...document.querySelectorAll("input[type=password]")].filter((i) => i.offsetParent).map((i) => i.value.trim());
      const twice = typed.find((v, i) => v && typed.indexOf(v) !== i); // "new" and "confirm new" match
      if (twice) keep(twice, "change page");
    };
    document.addEventListener("click", lookForChange, true);
    document.addEventListener("keydown", lookForChange, true);
  }
})();
