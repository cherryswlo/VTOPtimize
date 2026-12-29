const statusEl = document.getElementById("status");

function show(text, kind = "", el = statusEl) {
  el.textContent = text;
  el.className = "status " + kind;
}

function appsScript() {
  return `// VTOPtimize - returns the newest VTOP login OTP from this Gmail.

function doGet(e) {
  var threads = GmailApp.search('from:noreply.sdc@vitap.ac.in subject:"VTOP Login OTP" newer_than:1d', 0, 5);
  var best = null;
  var since = Number((e && e.parameter && e.parameter.since) || 0);
  threads.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      var time = m.getDate().getTime();
      if (time < since - 20000) return;
      var text = m.getPlainBody();
      // The code can mix letters, digits and symbols, so take the whole word after the label.
      var match = /Your One-Time Password\\s+(\\S{4,16})\\s+(?:⏱|Expires)/i.exec(text) ||
        /One-Time Password\\s*(?:is\\b)?\\s*:?\\s*(\\S{4,16})/i.exec(text) || /\\b(\\d{6})\\b/.exec(text);
      if (match && (!best || time > best.time)) best = { otp: match[1], time: time };
    });
  });
  return ContentService.createTextOutput(JSON.stringify({ ok: true, otp: best ? best.otp : null }))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
}

// --- detect which OTP method is available ---
async function detectMethod() {
  const res = await chrome.runtime.sendMessage({ type: "getOtpMethod" });
  return (res && res.ok && res.method) || "script";
}

// --- your login: first time = a sign-in form, afterwards = a list of settings ---
const $ = (id) => document.getElementById(id);

async function load() {
  const saved = await chrome.storage.local.get([
    "username", "password", "passwordSavedAt", "autoLogin", "otpUrl",
    "gmailAddress", "clientId", "clientSecret",
  ]);
  for (const id of ["otpUrl", "gmailAddress", "clientId", "clientSecret"]) $(id).value = saved[id] || "";
  $("autoLogin").checked = saved.autoLogin !== false;
  const ready = !!(saved.username && saved.password);
  $("firstRun").hidden = ready;
  $("settings").hidden = !ready;
  if (!ready) $("username").value = saved.username || "";
  $("usernameInfo").textContent = saved.username || "";
  $("passwordInfo").textContent = passwordAge(saved.passwordSavedAt);
  return ready;
}

function passwordAge(savedAt) {
  if (!savedAt) return "Saved";
  const days = Math.floor((Date.now() - savedAt) / 86400000);
  return "Changed " + (days < 1 ? "today" : days === 1 ? "yesterday" : days + " days ago");
}

const savePassword = (password) =>
  chrome.storage.local.set({ password, passwordSavedAt: Date.now() })
    .then(() => chrome.storage.local.remove("maybePassword")); // what you type here beats anything noticed on VTOP

$("firstRun").onsubmit = async (e) => {
  e.preventDefault();
  const username = $("username").value.trim(), password = $("password").value.trim();
  if (!username || !password) {
    $("firstStatus").textContent = username ? "Enter your password." : "Enter your registration number.";
    $(username ? "password" : "username").focus();
    return;
  }
  await chrome.storage.local.set({ username });
  await savePassword(password);
  $("password").value = "";
  await load();
  await chrome.runtime.sendMessage({ type: "openVtop" });
};

// "Change" swaps a row for its text box; Save and Cancel swap it back.
function editRow(id, on, message = "") {
  const row = $(id), form = row.querySelector(".edit"), box = form.querySelector("input");
  row.querySelector(".view").hidden = on;
  form.hidden = !on;
  show(message, message ? "bad" : "", form.querySelector(".status"));
  box.value = on && id === "usernameRow" ? $("usernameInfo").textContent : "";
  hidePasswords();
  if (on) box.focus();
}
document.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => editRow(b.dataset.edit, true)));
document.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = () => {
  editRow(b.dataset.cancel, false);
  $(b.dataset.cancel).querySelector("[data-edit]").focus();
}));

for (const [id, empty, save] of [
  ["passwordRow", "Type your new password.", savePassword],
  ["usernameRow", "Type your registration number.", (username) => chrome.storage.local.set({ username })],
]) {
  $(id).querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const value = $(id).querySelector(".edit input").value.trim();
    if (!value) return show(empty, "bad", $(id).querySelector(".edit .status"));
    await save(value);
    await load();
    editRow(id, false);
    if (id === "passwordRow") $("passwordInfo").textContent = "New password saved";
    $(id).querySelector("[data-edit]").focus();
  };
}

document.querySelectorAll("[data-show]").forEach((b) => (b.onclick = () => {
  const box = $(b.dataset.show), hidden = box.type === "password";
  box.type = hidden ? "text" : "password";
  b.textContent = hidden ? "Hide" : "Show";
}));
function hidePasswords() {
  document.querySelectorAll("[data-show]").forEach((b) => { $(b.dataset.show).type = "password"; b.textContent = "Show"; });
}

$("autoLogin").onchange = (e) => chrome.storage.local.set({ autoLogin: e.target.checked });

async function saveAll() {
  const data = {}; // only the backup OTP settings; the login has its own Save button
  const otpUrlEl = document.getElementById("otpUrl");
  if (otpUrlEl) data.otpUrl = otpUrlEl.value.trim();
  const gmailEl = document.getElementById("gmailAddress");
  if (gmailEl) data.gmailAddress = gmailEl.value.trim();
  const cidEl = document.getElementById("clientId");
  if (cidEl) data.clientId = cidEl.value.trim();
  const csEl = document.getElementById("clientSecret");
  if (csEl) data.clientSecret = csEl.value.trim();
  await chrome.storage.local.set(data);
}

// --- status display ---
async function refreshStatus() {
  const res = await chrome.runtime.sendMessage({ type: "gmailStatus" });
  if (!res.ok) {
    show(res.error || "Could not check Gmail status.", "bad");
    return;
  }
  if (res.connected) {
    const detail = res.email ? res.email : (res.note || "connected");
    show("Gmail connected: " + detail + ". You're all set!", "ok");
    if (res.method === "identity") {
      document.getElementById("disconnectIdentity").hidden = false;
      document.getElementById("testIdentity").hidden = false;
    }
  } else if (res.method === "identity") {
    show("Click 'Connect Gmail' to link your college email.");
  } else {
    const { otpUrl } = await chrome.storage.local.get("otpUrl");
    if (res.error) show(res.error, "bad");
    else if (otpUrl) show("OTP script URL saved. Click 'Save & Test' to verify it works.");
    else show("No backup method set up (not needed if the automatic method above says Ready).");
  }
}

// --- setup layout based on available method ---
async function setupLayout() {
  const method = await detectMethod();

  if (method === "identity") {
    document.getElementById("identityPane").hidden = false;
    document.getElementById("scriptPane").hidden = true;
    document.getElementById("manualOAuthPane").hidden = true;
  } else {
    document.getElementById("identityPane").hidden = true;
    document.getElementById("scriptPane").hidden = false;
    document.getElementById("manualOAuthPane").hidden = false;
  }
}

// --- test OTP ---
async function testOtp(el = statusEl) {
  if (!(el instanceof HTMLElement)) el = statusEl;
  show("Checking your email for a VTOP OTP from the last 24 hours…", "", el);
  const res = await chrome.runtime.sendMessage({ type: "testOtp" });
  if (res.ok && res.otp) {
    show("Working! Latest VTOP OTP found: " + res.otp, "ok", el);
  } else if (res.ok || /arrive in time/i.test(res.error || "")) {
    show("Connected, but no unread VTOP OTP email in the last 24 hours. That's fine — it'll work at your next login.", "ok", el);
  } else {
    show("Test failed: " + (res.error || "unknown error"), "bad", el);
  }
}

// --- event handlers ---

document.getElementById("copyScript").onclick = async () => {
  await navigator.clipboard.writeText(appsScript());
  show("Script copied! Paste it into script.google.com (step 2 above).", "ok");
};

document.getElementById("saveScript").onclick = async () => {
  await saveAll();
  const { otpUrl } = await chrome.storage.local.get("otpUrl");
  if (!otpUrl) {
    show("Paste the Web app URL first.", "bad");
    return;
  }
  await testOtp();
};

document.getElementById("connectIdentity").onclick = async () => {
  show("Opening Gmail sign-in…");
  const res = await chrome.runtime.sendMessage({ type: "connectGmail" });
  if (res.ok) {
    show("Gmail connected!", "ok");
    document.getElementById("disconnectIdentity").hidden = false;
    document.getElementById("testIdentity").hidden = false;
    await testOtp();
  } else {
    show(res.error || "Connection failed.", "bad");
  }
};

document.getElementById("disconnectIdentity").onclick = async () => {
  await chrome.runtime.sendMessage({ type: "disconnectGmail" });
  document.getElementById("disconnectIdentity").hidden = true;
  document.getElementById("testIdentity").hidden = true;
  show("Gmail disconnected.");
};

document.getElementById("testIdentity").onclick = testOtp;

document.getElementById("connectManual").onclick = async () => {
  await saveAll();
  const { clientId } = await chrome.storage.local.get("clientId");
  if (!clientId) {
    show("Enter the OAuth Client ID first.", "bad");
    return;
  }
  show("Opening Google sign-in…");
  // Manual OAuth uses the old PKCE flow
  const res = await chrome.runtime.sendMessage({ type: "connectGmail" });
  if (!res.ok) show(res.error, "bad");
  else show("A Google sign-in tab opened. Pick your college account and allow access.");
};

document.getElementById("disconnectManual").onclick = async () => {
  await chrome.runtime.sendMessage({ type: "disconnectGmail" });
  refreshStatus();
};

// --- automatic inbox-feed method ---
async function refreshFeedStatus() {
  const el = $("feedStatus");
  show("Checking…", "", el);
  const res = await chrome.runtime.sendMessage({ type: "feedStatus" });
  const college = res && res.ok && res.college;
  $("gmailSignIn").hidden = !!college;
  $("testFeed").hidden = !college;
  if (college) show("Reads it from " + college, "", el);
  else show("Sign in to your @vitapstudent.ac.in Gmail so it can read the code", "", el);
  return !!college;
}

$("testFeed").onclick = async () => {
  if (await refreshFeedStatus()) await testOtp($("feedStatus"));
};
$("gmailSignIn").onclick = () => chrome.tabs.create({ url: "https://mail.google.com/" });
// Coming back from signing in: look again.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("gmailSignIn").hidden) refreshFeedStatus();
});

// --- init ---
// #connected / #error in the address = back from Google's sign-in (backup method).
function readAddress() {
  if (!$("firstRun").hidden) return $("username").focus();
  if (location.hash === "#connected" || location.hash === "#error") {
    $("backupPane").open = true;
    statusEl.scrollIntoView({ block: "center" });
  }
}
window.addEventListener("hashchange", readAddress);

refreshFeedStatus();
setupLayout().then(load).then(() => { readAddress(); return refreshStatus(); });
