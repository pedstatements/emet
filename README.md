# Elentra Modified EPA Tracker (EMET)

A cross-browser userscript (Chrome & Firefox) that overlays your residency program's modified EPA completion criteria onto Elentra's CBME Learner Dashboard. Elentra's standard numbers and popovers remain untouched—your program's modified progress appears alongside them for quick review.

## Features

* **Main-page progress badges**: Shows modified entrusted assessments and Contextual Variable (CV) criteria next to Elentra's `X/Y` badge (`X/Y assmt · A/B CV`), color-coded **Red** (0 met), **Blue** (partial), **Green** (all met), or **Grey** (not yet scanned).

* **Stage completion summaries**: Displays a `Modified: X/Y met` pill in each stage header.

* **Popover breakdown**: Clicking any EPA opens a **Program Modified** summary at the top of the popover showing met (`✅`), unmet (`❌`), waived (`🚫 Removed`), and `Variety (X / 3+)` requirements, plus program notes (such as ITER alternatives).

* **Split EPA support**: Automatically handles multi-part EPAs (Part A / Part B / Part C), combining them on the main dashboard while showing each part separately in the popover.

* **Automatic & on-demand scanning**: Scans configured EPAs once per browser session (or every 24 hours), caches results per resident, and only re-fetches changed EPAs on refresh.

* **Hosted ruleset sync**: Connects to a hosted `.json` URL so program rule updates roll out automatically.

## Installation (for Reviewers)

### Step 1: Install Tampermonkey

* **Chrome / Edge**: Install [Tampermonkey](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo) from the Chrome Web Store.

  > **Chrome Note**: If scripts don't run after installing Tampermonkey, open `chrome://extensions`, click **Details** on Tampermonkey, and enable **Allow User Scripts** (or toggle **Developer mode** on in the top-right of `chrome://extensions`), then refresh Elentra.

* **Firefox**: Install [Tampermonkey](https://addons.mozilla.org/en-US/firefox/addon/tampermonkey/) from Firefox Add-ons.

### Step 2: Install the Userscript (1-Click)

1. Open the raw script link below in your browser:
   `https://raw.githubusercontent.com/pedstatements/emet/refs/heads/main/elentra-modified-epa-progress.user.js`

2. Tampermonkey will automatically open an installation screen—click **Install**.

### Step 3: Connect Your Program's Ruleset

1. Open any resident's CBME Learner Dashboard in Elentra (`.../assessments/learner/cbme?proxy_id=...`).

2. Click **⚙️ EPA Rules** in the bottom-right corner.

3. Under **Hosted Ruleset URL (Optional)**, paste your program's `.json` link (for UBC Pediatrics, use):
   `https://raw.githubusercontent.com/pedstatements/emet/refs/heads/main/elentra-epa-rules-course-270.json`

4. Click **↻ Sync Now**.

5. Check **Automatically check this URL for updates once per session / 24 hours**.

6. Click **Save Ruleset**—the dashboard will immediately scan and display your modified badges.

*(Alternatively, you can paste a provided JSON ruleset directly into the text box or click **📂 Load .json** to upload a local file.)*

## Using the Dashboard

* **Automatic scanning**: The first time you open a resident in a browser session (or after 24 hours), configured EPAs scan automatically in the background.

* **Manual refresh**: Click **↻ Scan EPAs** in the bottom-right corner to check any new or changed EPAs (**Shift+Click** to force a full rescan of all EPAs).

* **Stale indicator (`*`)**: An asterisk on a badge means Elentra's assessment count changed since your last scan—click **↻ Scan EPAs** or click the badge to refresh.

* **Built-in help**: Click **📖 Guide** in the bottom-right corner anytime for a Quick Guide and Detailed Guide.

## Using This With Other Royal College Specialties or Institutions

This script works on any Royal College CBD Elentra instance (`*.elentra.cloud`, `*.elentra.com`, or custom university Elentra domains) and isolates saved rules by site and `course_id`.

To build a ruleset for another program:

1. Open **⚙️ EPA Rules** → **Visual Editor (Developer)** (confirm the one-time prompt).

2. Click **↻ Capture All CVs** to pull standard requirements from Elentra, customize your numbers/waivers/`Variety` rules, and optionally enable `/cbme/report` variables (such as *Assessor Role*).

3. Click **Save Ruleset**, then switch to **Import / Export Ruleset** and click **⬇ Download .json** to host or share your program's file.

## Privacy

Everything runs 100% locally inside your browser using your existing Elentra session. No resident or assessment data is sent to any external server.
