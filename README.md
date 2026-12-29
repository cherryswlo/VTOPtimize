# VTOPtimize

Less clicking on VTOP (VIT-AP). Log in with one click, then get around VTOP faster once you're in.

![The VTOPtimize bar above a Course Page: breadcrumbs, search, saved spots and download notes](docs/bar.png)

*Screenshot from the [practice copy of VTOP](#for-developers), so the names in it are made up.*

| The pain | What VTOPtimize does |
|---|---|
| Typing your ID, password and captcha every time | Fills them in and solves the captcha |
| Opening Gmail to copy the OTP | Reads the OTP from your college Gmail and enters it |
| Starting Course Page over to change one choice | Breadcrumbs: change just the course or the teacher |
| Finding the same class again and again | Saved spots: open it in one click, or automatically after login |
| Downloading every subject's notes by hand | One button for all your subjects, sorted into folders |
| Not knowing that "notes" live in "Course Page" | A search box that understands the words people actually use |

**[Set it up](#setup)** in 4 steps, about 2 minutes.

## What it does

### Login

Click the extension, or press **Alt+Shift+V**. It fills in your username and password and solves the captcha with
a small model that runs inside your browser (it reads 75 of our 76 real test captchas correctly). If the captcha guess is wrong, it tries again. If VTOP reports any
other problem, like a wrong password, it stops, to avoid locking your account.

### OTP

Sometimes VTOP emails you a one-time password (OTP). The extension fills it in for you, with nothing to set up:

- It uses the Gmail sign-in already in this browser, for your **@vitapstudent.ac.in** account.
- Not signed in to your college Gmail? A sign-in tab opens. Sign in, and it carries on.
- It waits up to 3 minutes for the email.
- **Leave the OTP email unopened.** The extension can only see unread mail.

If it can't find the code, you can still type it in yourself.

### The bar

Inside VTOP, a blue VTOPtimize bar sits above the page.

- **Breadcrumbs** on Course Page, like `Course Page › Fall 2026-27 › Data Structures ▾ › D1+TD1 · Teacher ▾`.
  Click a piece to change only that choice.
- **☆ Save this spot** keeps a class's materials page. **Saved spots** opens it again in one click. Mark one with ⌂
  and it opens by itself after you log in.
- **Download notes** gets every subject, or just one. It finds *your* teacher for each subject in your timetable,
  presses VTOP's own "Download ALL Materials" button, and saves the files in
  `Downloads/VTOPtimize/<semester>/<subject>/<teacher>/`. You get a report at the end, including who hasn't posted
  anything yet. If VTOP logs you out halfway, log in again and click **Resume**.
- **Search** (press `/`) takes what you mean: `notes`, `attendance`, `fees`, `hostel leave`. `dbms ppt` goes
  straight to your DBMS course. Small typos are fine.

### How well tested is it?

| Feature | Tested on |
|---|---|
| Login, captcha, OTP | Real VTOP |
| Breadcrumbs | Real VTOP |
| Saved spots, download notes, search | The practice copy only, so far |

If something doesn't work on the real site, please [open an issue](https://github.com/cherryswlo/VTOPtimize/issues).

## Setup

**1. Download**

[Download the ZIP](https://github.com/cherryswlo/VTOPtimize/archive/refs/heads/main.zip) and unzip it. You'll get a
folder called `VTOPtimize-main`.

Put that folder somewhere you won't delete it, like Documents. Chrome runs the extension from that folder.

**2. Add it to Chrome**

1. Copy `chrome://extensions` into your address bar and press Enter.
2. Turn on **Developer mode** (switch in the top right).
3. Click **Load unpacked** and select the `VTOPtimize-main` folder.

Using Edge or Brave? Use `edge://extensions` or `brave://extensions` instead. The steps are the same.

**3. Enter your login**

A sign-in page opens by itself. Enter your registration number and VTOP password, then click **Sign in**.

**4. Pin it**

Click the puzzle piece icon in the toolbar, then the pin next to **VTOPtimize**.

Done. Click the icon whenever you want to open VTOP.

## When your VTOP password changes

VTOP makes you pick a new password every few months. Usually there's nothing to do: if you change it on VTOP in this
browser, the extension notices, uses the new one at your next login, and saves it once that login works.

If it missed the change, VTOP rejects the old password and a box asks for the new one right there. Type it, press
Enter, and you're logged in.

You can also change it yourself: click **Settings** on the blue bar, or right-click the extension's icon and choose
**Options**.

*Tested on a pretend login page so far, not yet with a real VTOP password change.*

## Updating

1. [Download the ZIP](https://github.com/cherryswlo/VTOPtimize/archive/refs/heads/main.zip) again and unzip it.
2. Copy the new files into your existing extension folder, replacing the old ones.
3. Click the reload icon on the extension in `chrome://extensions`, then refresh VTOP.

Keep the folder's name and place the same. Chrome identifies the extension by its folder, so moving or renaming it
means entering your login again. That includes an older folder called `vtop-auto-login-main`: just keep using it.

## Privacy

- Your password, saved spots and course list are stored only in your browser, on your device. The password isn't
  encrypted, so don't use this on a shared computer.
- No servers of ours, no tracking. Unless you set up a backup OTP method, it only talks to VTOP, and to Gmail for
  the OTP.
- It notices a new password only when you type one on VTOP itself, and only for your registration number on the login
  page.
- In Gmail, it reads the list of unread emails (sender, subject and preview) and uses only VTOP's OTP email.
- All the code is in this repo.

## Good to know

- Works on Chrome, Edge and Brave, version 121 or newer. Firefox is untested.
- Student accounts only. It doesn't log in to employee or parent accounts.
- Doesn't work on phones, since mobile Chrome doesn't support extensions.
- You can turn off auto-login in the settings page.
- If VIT changes their captcha, the model may need retraining. See [`tools/captcha-model`](tools/captcha-model/README.md).

## For developers

There's no build step: edit a file, reload the extension, refresh VTOP.

| File | Job |
|---|---|
| `content.js` | Login: works out which screen it's on and does that step |
| `captcha-solver.js`, `captcha-model.js` | Read the captcha |
| `background.js` | Opens VTOP, reads the OTP from Gmail, puts downloads into folders |
| `breadcrumbs.js` | The bar, breadcrumbs and saved spots |
| `search.js`, `download-all.js` | The search box and "Download notes" |
| `page-bridge.js` | Calls VTOP's own "View" function from inside the page |
| `options.html`, `options.js` | The settings page |

`tools/mock-vtop` is a practice copy of VTOP with made-up data. It runs the extension's real bar, search and
download scripts, so you can try them without logging in:

```bash
python3 tools/mock-vtop/server.py
```

Then open http://localhost:8765/vtop/content. The test kit at the top can pretend you just logged in, slow VTOP
down, or expire the session.

## Disclaimer

This is an unofficial student project, not affiliated with or endorsed by VIT-AP. Use it on your own account only.

## License

[MIT](LICENSE)
