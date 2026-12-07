# Elentra Modified EPA Tracker (EMET)

A cross-browser userscript (Chrome & Firefox) that overlays your residency program's modified EPA completion criteria onto Elentra's CBME Learner Dashboard. Elentra's standard numbers and popovers remain untouched—your program's modified progress appears alongside them for quick review.

## Features

- **Main-page progress badges**: Shows modified entrusted assessments and Contextual Variable (CV) criteria next to Elentra's `X/Y` badge (`X/Y assmt · A/B CV`), color-coded **Red** (0 met), **Blue** (partial), **Green** (all met), or **Grey** (not yet scanned).
- **Stage completion summaries**: Displays a `Modified: X/Y met` pill in each stage header.
- **Popover breakdown**: Clicking any EPA opens a **Program Modified** summary at the top of the popover showing met (`✅`), unmet (`❌`), waived (`🚫 Removed`), and `Variety (X / 3+)` requirements, plus program notes (such as ITER alternatives).
- **Split EPA support**: Automatically handles multi-part EPAs (Part A / Part B / Part C), combining them on the main dashboard while showing each part separately in the popover.
- **Automatic & on-demand scanning**: Scans configured EPAs once per browser session (or every 24 hours), caches results per resident, and only re-fetches changed EPAs on refresh.
- **Hosted ruleset sync**: Connects to a hosted `.json` URL so program rule updates roll out automatically.

## Installation (Step-by-Step for First-Time Users)

### Step 1: Install Tampermonkey

Tampermonkey is a free browser add-on that lets your browser run this helper script on Elentra.

**On Google Chrome (or Microsoft Edge):**
1. Open the [Tampermonkey Chrome Web Store page](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo).
2. Click the blue **Add to Chrome** button in the top-right.
<img width="590" height="199" alt="image" src="https://github.com/user-attachments/assets/820e4a3c-ef97-4820-be84-b68ea00b162f" />

3. In the pop-up window that appears, click **Add extension**.
<img width="231" height="134" alt="image" src="https://github.com/user-attachments/assets/c7ca45c2-ae02-4e36-9a3b-7bbae2e4cb50" />

4. You may see a Tampermonkey "Welcome" tab open—you can close that tab.

**On Mozilla Firefox:**
1. Open the [Tampermonkey Firefox Add-ons page](https://addons.mozilla.org/en-US/firefox/addon/tampermonkey/).
2. Click **Add to Firefox**, then click **Add** in the pop-up prompt. *(Firefox users can skip Step 2 and go straight to Step 3.)*

### Step 2: Allow User Scripts in Chrome (Required Once)

Recent versions of Chrome block userscripts by default until you flip one setting on Tampermonkey:

1. In the top-right corner of Chrome (next to the address bar), click the **puzzle-piece icon** (Extensions), then click **Manage Extensions** at the bottom of the menu.
   *(Alternatively, type `chrome://extensions` into Chrome's address bar and press **Enter**.)*
   
<img width="154" height="117" alt="image" src="https://github.com/user-attachments/assets/4b5c398a-44b5-40da-a57f-d372a28b92fc" /> <img width="167" height="190" alt="image" src="https://github.com/user-attachments/assets/8e892480-2c96-4009-b183-544ca6c2a022" />

3. Find the **Tampermonkey** card and click **Details**.
<img width="366" height="333" alt="image" src="https://github.com/user-attachments/assets/4a4c4c1d-43e4-4a03-a52d-15a74d6ef1e1" />

4. Scroll down until you see **Allow User Scripts** and click the toggle switch so it turns **blue (ON)**.
   - *If you don't see "Allow User Scripts"*: Go back one screen to the main Extensions page and turn on **Developer mode** using the toggle switch in the top-right corner.
<img width="376" height="136" alt="image" src="https://github.com/user-attachments/assets/1d94f2fc-f193-4c6a-b266-72a869c820b9" />


### Step 3: Add the Elentra Tracker Script (1-Click)

1. Click (or copy and paste into your browser's address bar) this link:
   [https://raw.githubusercontent.com/pedstatements/emet/refs/heads/main/elentra_modified_epa_progress.user.js](https://raw.githubusercontent.com/pedstatements/emet/refs/heads/main/elentra_modified_epa_progress.user.js)
2. A Tampermonkey installation tab will open automatically showing the script details.
3. Click the **Install** button (near the top-left of the page). The tab will close when done.
   - *If the link opens as plain text instead*: Click the **Tampermonkey** extension icon in your browser toolbar → **Dashboard** → **Utilities** tab → paste the link under **Install from URL** → **Install**.
<img width="557" height="285" alt="image" src="https://github.com/user-attachments/assets/f5d645d3-97b4-4161-a06b-1257e6e80eed" />


### Step 4: Connect Your Program's Ruleset

1. Open any resident's CBME Learner Dashboard in Elentra (`.../assessments/learner/cbme?proxy_id=...`) and refresh the page if it was already open.
2. Click **⚙️ EPA Rules** in the bottom-right corner of the screen.
<img width="521" height="284" alt="image" src="https://github.com/user-attachments/assets/48d784df-1fdd-4419-8190-d42d45555917" />

3. Under **Hosted Ruleset URL (Optional)**, paste your program's `.json` link.
4. Click **↻ Sync Now** (you should see a green message confirming the rules loaded).
5. Check the box for **Automatically check this URL for updates once per session / 24 hours**.
7. Click **Save Ruleset**—the dashboard will immediately scan and display your modified badges.
<img width="420" height="330" alt="image" src="https://github.com/user-attachments/assets/7cf5c3bf-6d41-4bf8-95fd-900d6bd75797" />

*(Alternatively, if someone sent you a `.json` file or text directly, paste the text into the box or click **📂 Load .json** to upload the file, then click **Save Ruleset**.)*

## Using the Dashboard

- **Automatic scanning**: The first time you open a resident in a browser session (or after 24 hours), configured EPAs scan automatically in the background.
- **Manual refresh**: Click **↻ Scan EPAs** in the bottom-right corner to check any new or changed EPAs (**Shift+Click** to force a full rescan of all EPAs).
- **Stale indicator (`*`)**: An asterisk on a badge means Elentra's assessment count changed since your last scan—click **↻ Scan EPAs** or click the badge to refresh.
- **Built-in help**: Click **📖 Guide** in the bottom-right corner anytime for a Quick Guide and Detailed Guide.

## Using This With Other Royal College Specialties or Institutions

This script works on any Royal College CBD Elentra instance (`*.elentra.cloud`, `*.elentra.com`, or custom university Elentra domains) and isolates saved rules by site and `course_id`.

To build a ruleset for another program:

1. Open **⚙️ EPA Rules** → **Visual Editor (Developer)** (confirm the one-time prompt).
2. Click **↻ Capture All CVs** to pull standard requirements from Elentra, customize your numbers/waivers/`Variety` rules, and optionally enable `/cbme/report` variables (such as *Assessor Role*).
3. Click **Save Ruleset**, then switch to **Import / Export Ruleset** and click **⬇ Download .json** to host or share your program's file.

## Privacy

Everything runs 100% locally inside your browser using your existing Elentra session. No resident or assessment data is sent to any external server.
