// ==UserScript==
// @name         Elentra Modified EPA Tracker (EMET)
// @namespace    https://elentra.com/
// @version      1.09
// @updateURL    https://raw.githubusercontent.com/pedstatements/emet/refs/heads/main/elentra_modified_epa_progress.user.js
// @downloadURL  https://raw.githubusercontent.com/pedstatements/emet/refs/heads/main/elentra_modified_epa_progress.user.js
// @description  Displays program-specific modified Royal College EPA completion criteria inside Elentra's CBME Learner Dashboard popover and as color-coded badges next to X/Y (Chrome & Firefox).
// @author       You
// @match        https://*.elentra.cloud/assessments/learner/cbme?proxy_id=*
// @match        https://*.elentra.com/assessments/learner/cbme?proxy_id=*
// @include      /^https?:\/\/[^\/]+\/.*assessments\/learner\/cbme\?.*proxy_id=/
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      raw.githubusercontent.com
// @connect      gist.githubusercontent.com
// @connect      github.com
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    if (!/\/assessments\/learner\/cbme\/?$/.test(window.location.pathname)) return;
    if (!new URLSearchParams(window.location.search).has('proxy_id')) return;

    /**
     * =========================================================================
     * 1. SELECTOR CONFIGURATION (Matched to ubc.elentra.cloud CBME Dashboard)
     * =========================================================================
     */
    const SELECTORS = {
        progressBlock: 'span.epa-progress-block[data-epa], .js-epa-progress-block[data-epa]',
        popover: '.popover.objective-progress-popover, .popover[role="tooltip"]',
        popoverTitle: '.popover-title, .popover-header',
        popoverBody: '.popover-content, .popover-body',
        popoverScrollArea: 'div[id^="js-popover-content-"]',
        requirementLi: 'li',
        badge: 'span.badge'
    };

    /**
     * =========================================================================
     * 2. DEFAULT MODIFIED PROGRAM RULES (Empty by default — user-defined only)
     * =========================================================================
     * mode: 'number' | 'variety' | 'waived'
     */
    const DEFAULT_PROGRAM_RULES = {};

    function getCourseIdFromPage() {
        const pickerVal = document.querySelector('#cbme-course-picker')?.value;
        const hiddenVal = document.querySelector('#course-id')?.value;
        const blockVal = document.querySelector('span.epa-progress-block[data-course-id]')?.getAttribute('data-course-id');
        return pickerVal || hiddenVal || blockVal || 'default';
    }

    function getBaseUrlOrigin() {
        try {
            if (typeof unsafeWindow !== 'undefined' && unsafeWindow.ENTRADA_URL) {
                return String(unsafeWindow.ENTRADA_URL).replace(/\/+$/, '');
            }
        } catch (_) { /* ignore */ }
        if (window.ENTRADA_URL) return String(window.ENTRADA_URL).replace(/\/+$/, '');
        return window.location.origin;
    }

    let activeCourseId = getCourseIdFromPage();
    function getScopePrefix() {
        return `emep_${window.location.host}_course_${activeCourseId}`;
    }
    let RULES_STORAGE_KEY = `${getScopePrefix()}_rules_v2`;
    let CACHE_STORAGE_KEY = `${getScopePrefix()}_cache_v2`;
    let SCHEMA_STORAGE_KEY = `${getScopePrefix()}_cvs_v2`;
    let LAST_EPA_STORAGE_KEY = `${getScopePrefix()}_last_epa_v2`;
    let REPORT_VARS_STORAGE_KEY = `${getScopePrefix()}_report_vars_v2`;
    let REMOTE_URL_STORAGE_KEY = `${getScopePrefix()}_remote_url_v2`;
    let REMOTE_AUTO_STORAGE_KEY = `${getScopePrefix()}_remote_auto_v2`;
    const DEV_CONFIRMED_STORAGE_KEY = 'emep_dev_editor_confirmed_v1';
    const SCRIPT_VERSION = '1.09';
    const VERSION_STORAGE_KEY = 'emep_last_script_version_v1';
    const IGNORED_REPORT_SECTIONS = [
        /^Milestones$/i,
        /^Based on this observation of resident performance overall:?$/i,
        /^Feedback to Resident and Competence Committee$/i,
        /^Concerns$/i,
        /^Have feedback about this form\?/i
    ];

    function storageGet(key, fallback) {
        try {
            if (typeof GM_getValue === 'function') {
                const saved = GM_getValue(key, null);
                if (saved) return JSON.parse(saved);
            }
        } catch (e) {
            console.warn('[Elentra Modified EPA] GM_getValue failed, falling back to localStorage:', e);
        }
        try {
            const local = localStorage.getItem(key);
            if (local) return JSON.parse(local);
        } catch (_) { /* ignore */ }
        return fallback;
    }

    function storageSet(key, value) {
        const serialized = JSON.stringify(value);
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(key, serialized);
            }
        } catch (e) {
            console.warn('[Elentra Modified EPA] GM_setValue failed:', e);
        }
        try {
            localStorage.setItem(key, serialized);
        } catch (_) { /* ignore */ }
    }

    let programRules = storageGet(RULES_STORAGE_KEY, structuredClone(DEFAULT_PROGRAM_RULES));
    let evalCache = storageGet(CACHE_STORAGE_KEY, {});
    let discoveredCvs = storageGet(SCHEMA_STORAGE_KEY, {});
    let discoveredReportVars = storageGet(REPORT_VARS_STORAGE_KEY, {});
    let remoteRulesetUrl = storageGet(REMOTE_URL_STORAGE_KEY, '');
    let remoteAutoSync = Boolean(storageGet(REMOTE_AUTO_STORAGE_KEY, false));
    let lastClickedEpaCode = null;
    let isScanning = false;

    function syncScopeForCourse(forceReload = false) {
        const detected = getCourseIdFromPage();
        if (!forceReload && detected === activeCourseId) return false;
        activeCourseId = detected;
        const prefix = getScopePrefix();
        RULES_STORAGE_KEY = `${prefix}_rules_v2`;
        CACHE_STORAGE_KEY = `${prefix}_cache_v2`;
        SCHEMA_STORAGE_KEY = `${prefix}_cvs_v2`;
        LAST_EPA_STORAGE_KEY = `${prefix}_last_epa_v2`;
        REPORT_VARS_STORAGE_KEY = `${prefix}_report_vars_v2`;
        REMOTE_URL_STORAGE_KEY = `${prefix}_remote_url_v2`;
        REMOTE_AUTO_STORAGE_KEY = `${prefix}_remote_auto_v2`;
        programRules = storageGet(RULES_STORAGE_KEY, structuredClone(DEFAULT_PROGRAM_RULES));
        evalCache = storageGet(CACHE_STORAGE_KEY, {});
        discoveredCvs = storageGet(SCHEMA_STORAGE_KEY, {});
        discoveredReportVars = storageGet(REPORT_VARS_STORAGE_KEY, {});
        remoteRulesetUrl = storageGet(REMOTE_URL_STORAGE_KEY, '');
        remoteAutoSync = Boolean(storageGet(REMOTE_AUTO_STORAGE_KEY, false));
        pruneOldCache();
        return true;
    }

    function getPageJQuery() {
        try {
            if (typeof unsafeWindow !== 'undefined' && unsafeWindow.jQuery) {
                return unsafeWindow.jQuery;
            }
        } catch (_) { /* ignore */ }
        return window.jQuery || null;
    }

    function triggerPageClick(el) {
        if (!el) return;
        const jq = getPageJQuery();
        if (jq) {
            jq(el).trigger('click');
            return;
        }
        const win = (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window);
        el.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            view: win
        }));
    }

    function getProxyIdFromPage() {
        const params = new URLSearchParams(window.location.search);
        return params.get('proxy_id') ||
            document.querySelector(SELECTORS.progressBlock)?.getAttribute('data-proxy-id') ||
            'default';
    }

    function normalizeSubMode(sub) {
        if (sub.mode) return sub.mode;
        if (sub.waived || sub.required === 0) return 'waived';
        return 'number';
    }

    function getRuleSummaryCounts(rule) {
        if (!rule) return { assmtRequired: 0, cvTotal: 0 };
        const assmtRequired = typeof rule.totalRequired === 'number' ? rule.totalRequired : 0;
        let cvTotal = 0;
        if ((typeof rule.minAssessors === 'number' && rule.minAssessors > 0) || rule.minAssessorsMode === 'variety') {
            cvTotal += 1;
        }
        if (Array.isArray(rule.subrequirements)) {
            cvTotal += rule.subrequirements.filter((s) => normalizeSubMode(s) !== 'waived').length;
        }
        return { assmtRequired, cvTotal };
    }

    /**
     * =========================================================================
     * 3. STYLES (Self-contained, works in Chrome & Firefox)
     * =========================================================================
     */
    function injectStyles() {
        if (document.getElementById('emep-styles')) return;
        const style = document.createElement('style');
        style.id = 'emep-styles';
        style.textContent = `
            .emep-inline-badge {
                display: inline-block;
                margin-left: 6px;
                padding: 2px 6px;
                border-radius: 4px;
                font-size: 11px;
                font-weight: 700;
                line-height: 1.3;
                vertical-align: middle;
                white-space: nowrap;
                flex-shrink: 0;
                cursor: pointer;
                user-select: none;
                color: #fff;
            }
            .emep-status-red { background: #dc3545; }
            .emep-status-blue { background: #0d6efd; }
            .emep-status-green { background: #198754; }
            .emep-status-pending { background: #6c757d; opacity: 0.85; }
            .emep-stage-summary {
                display: inline-block;
                margin-left: 8px;
                padding: 2px 8px;
                border-radius: 12px;
                font-size: 11px;
                font-weight: 700;
                line-height: 1.35;
                vertical-align: middle;
                white-space: nowrap;
                flex-shrink: 0;
                color: #fff;
                pointer-events: none;
            }
            .emep-panel {
                margin: 0 0 12px 0;
                padding: 10px 12px;
                border: 1px solid #bfdbfe;
                border-left: 4px solid #0d6efd;
                background: #f4f8ff;
                border-radius: 4px;
                font-size: 12px;
                line-height: 1.4;
                color: #1f2937;
            }
            .emep-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 8px;
                font-weight: 700;
                color: #0b5ed7;
                margin-bottom: 6px;
            }
            .emep-badge {
                display: inline-block;
                padding: 2px 8px;
                border-radius: 10px;
                font-size: 11px;
                font-weight: 700;
                color: #fff;
                white-space: nowrap;
            }
            .emep-badge-pass { background: #198754; }
            .emep-badge-partial { background: #0d6efd; }
            .emep-badge-warn { background: #d97706; }
            .emep-badge-fail { background: #dc3545; }
            .emep-list { list-style: none; margin: 0; padding: 0; }
            .emep-row {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 8px;
                padding: 3px 0;
                border-bottom: 1px dashed #dbeafe;
            }
            .emep-row:last-child { border-bottom: none; }
            .emep-row-waived { color: #6b7280; text-decoration: line-through; }
            .emep-waived-tag { font-size: 11px; color: #6b7280; font-style: italic; }
            .emep-note {
                margin-top: 6px;
                padding: 4px 6px;
                background: #fffbeb;
                border-left: 3px solid #f59e0b;
                font-size: 11px;
                color: #78350f;
            }
            .emep-scan-toast {
                position: fixed;
                bottom: 62px;
                right: 18px;
                z-index: 99991;
                background: #ffffff;
                border: 1px solid #bfdbfe;
                border-left: 4px solid #198754;
                border-radius: 8px;
                padding: 8px 12px;
                box-shadow: 0 6px 20px rgba(0, 0, 0, 0.16);
                font-family: system-ui, -apple-system, sans-serif;
                font-size: 12px;
                color: #1e293b;
                min-width: 230px;
            }
            .emep-scan-toast-row {
                display: flex;
                align-items: center;
                gap: 8px;
                font-weight: 600;
            }
            .emep-scan-progress-track {
                margin-top: 6px;
                height: 5px;
                background: #e2e8f0;
                border-radius: 999px;
                overflow: hidden;
            }
            .emep-scan-progress-fill {
                height: 100%;
                width: 0%;
                background: #198754;
                transition: width 0.15s ease;
            }
            .emep-floating-bar {
                position: fixed;
                bottom: 18px;
                right: 18px;
                z-index: 99990;
                display: flex;
                gap: 8px;
            }
            .emep-floating-btn {
                background: #0d6efd;
                color: #fff;
                border: none;
                border-radius: 20px;
                padding: 8px 14px;
                font-size: 12px;
                font-weight: 600;
                cursor: pointer;
                box-shadow: 0 3px 10px rgba(0, 0, 0, 0.2);
            }
            .emep-floating-btn:hover { background: #0b5ed7; }
            .emep-floating-btn-secondary { background: #198754; }
            .emep-floating-btn-secondary:hover { background: #157347; }
            .emep-floating-btn:disabled { opacity: 0.65; cursor: wait; }
            .emep-modal-backdrop {
                position: fixed;
                inset: 0;
                background: rgba(0, 0, 0, 0.45);
                z-index: 99999;
                display: flex;
                align-items: center;
                justify-content: center;
            }
            .emep-modal {
                background: #fff;
                width: min(820px, 94vw);
                max-height: 88vh;
                display: flex;
                flex-direction: column;
                border-radius: 8px;
                box-shadow: 0 10px 30px rgba(0, 0, 0, 0.25);
                overflow: hidden;
                font-family: system-ui, -apple-system, sans-serif;
            }
            .emep-modal-header {
                padding: 12px 16px;
                background: #f8fafc;
                border-bottom: 1px solid #e2e8f0;
                display: flex;
                justify-content: space-between;
                align-items: center;
                font-weight: 700;
            }
            .emep-modal-tabs {
                display: flex;
                gap: 6px;
                padding: 8px 16px 0;
                background: #f8fafc;
                border-bottom: 1px solid #e2e8f0;
            }
            .emep-tab {
                padding: 6px 12px;
                border: 1px solid transparent;
                border-bottom: none;
                border-radius: 6px 6px 0 0;
                background: transparent;
                cursor: pointer;
                font-size: 12px;
                font-weight: 600;
                color: #475569;
            }
            .emep-tab.active {
                background: #fff;
                border-color: #e2e8f0;
                color: #0d6efd;
                margin-bottom: -1px;
                padding-bottom: 7px;
            }
            .emep-modal-body {
                padding: 14px 16px;
                overflow-y: auto;
                font-size: 13px;
            }
            .emep-form-row {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
                align-items: center;
                margin-bottom: 12px;
            }
            .emep-form-row label {
                font-weight: 600;
                font-size: 12px;
                color: #334155;
            }
            .emep-input, .emep-select {
                padding: 5px 8px;
                border: 1px solid #cbd5e1;
                border-radius: 4px;
                font-size: 12px;
                background: #fff;
            }
            .emep-input-num { width: 64px; }
            .emep-epa-pills {
                display: flex;
                flex-wrap: wrap;
                gap: 5px;
                margin-bottom: 12px;
                padding: 8px 10px;
                background: #f8fafc;
                border: 1px solid #e2e8f0;
                border-radius: 6px;
            }
            .emep-epa-pill {
                padding: 4px 9px;
                border-radius: 14px;
                border: 1px solid #cbd5e1;
                background: #fff;
                color: #334155;
                font-size: 12px;
                font-weight: 600;
                cursor: pointer;
                line-height: 1.2;
            }
            .emep-epa-pill:hover { background: #e2e8f0; }
            .emep-epa-pill.modified {
                border-color: #f59e0b;
                background: #fffbeb;
                color: #92400e;
            }
            .emep-cv-row-modified {
                background: #fffbeb;
            }
            .emep-input-modified {
                border-color: #f59e0b !important;
                background: #fffbeb !important;
                font-weight: 700;
            }
            .emep-mod-tag {
                display: inline-block;
                padding: 1px 6px;
                border-radius: 10px;
                font-size: 10px;
                font-weight: 700;
                background: #fef3c7;
                color: #92400e;
                border: 1px solid #fcd34d;
                margin-left: 4px;
                white-space: nowrap;
            }
            .emep-std-hint {
                font-size: 11px;
                color: #64748b;
                margin-left: 3px;
            }
            .emep-epa-pill.configured { border-color: #86efac; background: #f0fdf4; color: #166534; }
            .emep-epa-pill.active {
                background: #0d6efd !important;
                border-color: #0d6efd !important;
                color: #fff !important;
            }
            .emep-cv-table {
                width: 100%;
                border-collapse: collapse;
                margin-bottom: 10px;
                font-size: 12px;
            }
            .emep-cv-table th {
                text-align: left;
                padding: 6px 8px;
                background: #f1f5f9;
                border-bottom: 1px solid #cbd5e1;
                font-weight: 700;
                color: #334155;
            }
            .emep-cv-table td {
                padding: 6px 8px;
                border-bottom: 1px solid #e2e8f0;
                vertical-align: middle;
            }
            .emep-modal textarea {
                width: 100%;
                min-height: 280px;
                font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
                font-size: 12px;
                padding: 10px;
                border: 1px solid #cbd5e1;
                border-radius: 4px;
                box-sizing: border-box;
            }
            .emep-modal-footer {
                padding: 10px 16px;
                background: #f8fafc;
                border-top: 1px solid #e2e8f0;
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 8px;
            }
            .emep-btn {
                padding: 6px 12px;
                border-radius: 4px;
                border: 1px solid #cbd5e1;
                background: #fff;
                cursor: pointer;
                font-size: 12px;
                font-weight: 600;
            }
            .emep-btn:hover { background: #f1f5f9; }
            .emep-btn-primary { background: #0d6efd; color: #fff; border-color: #0d6efd; }
            .emep-btn-primary:hover { background: #0b5ed7; }
            .emep-btn-danger { color: #dc3545; border-color: #fecaca; }
        `;
        document.head.appendChild(style);
    }

    /**
     * =========================================================================
     * 4. PARSING & EVALUATION LOGIC (Matched to Elentra's Popover DOM)
     * =========================================================================
     */
    function extractEpaCode(text) {
        if (!text) return null;
        const match = text.match(/\b([DFCP]\d{1,2}[A-Z]?)\b/i);
        return match ? match[1].toUpperCase() : null;
    }

    function getSubCodesForBase(baseCode) {
        const prefix = baseCode.toUpperCase();
        const matches = Object.keys(programRules).filter((k) =>
            k === prefix || new RegExp(`^${prefix}[A-Z]$`).test(k)
        );
        return filterSplitBaseCodes(matches);
    }

    function findProgressBlockByEpa(epaCode) {
        if (!epaCode) return null;
        const base = epaCode.toUpperCase().replace(/[A-Z]$/, '');
        return Array.from(document.querySelectorAll(SELECTORS.progressBlock))
            .find((b) => b.getAttribute('data-epa')?.toUpperCase() === base) || null;
    }

    document.addEventListener('click', (event) => {
        const block = event.target.closest(SELECTORS.progressBlock);
        if (block) {
            lastClickedEpaCode = block.getAttribute('data-epa').toUpperCase();
        }
    }, true);

    function getOwnLiText(li) {
        const clone = li.cloneNode(true);
        clone.querySelectorAll('ul, span.badge').forEach((el) => el.remove());
        return clone.textContent.replace(/\s+/g, ' ').trim();
    }

    function parseMetricsFromContainer(containerEl) {
        const listItems = Array.from(containerEl.querySelectorAll(SELECTORS.requirementLi));
        const parsed = [];
        const groupMap = {};

        function addToGroup(catName, metInc, totalInc) {
            const key = catName.trim();
            if (!key) return;
            if (!groupMap[key]) {
                groupMap[key] = {
                    className: 'emep-cv-group',
                    text: `Group: ${key}`,
                    current: 0,
                    standardRequired: 0,
                    parts: 0
                };
            }
            groupMap[key].current += metInc;
            groupMap[key].standardRequired += totalInc;
            groupMap[key].parts += 1;
        }

        for (const li of listItems) {
            const directBadge = Array.from(li.children).find((el) => el.matches(SELECTORS.badge));
            if (directBadge) {
                const ratioMatch = directBadge.textContent.trim().match(/^(\d+)\s*\/\s*(\d+)$/);
                if (!ratioMatch) continue;

                const ownText = getOwnLiText(li);
                const cur = parseInt(ratioMatch[1], 10);
                const req = parseInt(ratioMatch[2], 10);

                const listMatch = ownText.match(/from the following\s+(.+?)\s+list:/i);
                let category = null;
                if (listMatch) {
                    category = `__spread__:${listMatch[1].trim()}`;
                } else {
                    const parentLi = li.parentElement?.closest('li');
                    if (parentLi) {
                        const strongs = Array.from(parentLi.querySelectorAll(':scope > strong'));
                        const catName = strongs.length ? strongs[strongs.length - 1].textContent.trim() : '';
                        if (catName) category = catName;
                    }
                }

                parsed.push({
                    className: li.className || '',
                    category,
                    text: ownText,
                    current: cur,
                    standardRequired: req
                });

                // Also contribute "Collect N different ... from the following <Category> list:"
                // to the unified Group: <Category> total
                if (listMatch) {
                    const nestedUl = Array.from(li.children).find((el) => el.tagName === 'UL');
                    const childCount = nestedUl
                        ? Array.from(nestedUl.children).filter((el) => el.tagName === 'LI').length
                        : req;
                    addToGroup(listMatch[1], cur, childCount);
                }
                continue;
            }

            // Aggregate parent CV groups (e.g. "Collect the following Age observation(s):")
            const nestedUl = Array.from(li.children).find((el) => el.tagName === 'UL');
            if (nestedUl) {
                const childLis = Array.from(nestedUl.children).filter((el) => el.tagName === 'LI');
                let distinctMet = 0;
                let childCount = 0;
                for (const child of childLis) {
                    const cBadge = Array.from(child.children).find((el) => el.matches(SELECTORS.badge));
                    const cMatch = cBadge?.textContent.trim().match(/^(\d+)\s*\/\s*(\d+)$/);
                    if (cMatch) {
                        childCount += 1;
                        if (parseInt(cMatch[1], 10) > 0) distinctMet += 1;
                    }
                }
                if (childCount > 0) {
                    const strongs = Array.from(li.querySelectorAll(':scope > strong'));
                    const catName = strongs.length ? strongs[strongs.length - 1].textContent.trim() : getOwnLiText(li);
                    addToGroup(catName, distinctMet, childCount);
                }
            }
        }

        // Include unified Group: <Category> entries when they span >1 item or >1 part
        Object.keys(groupMap).forEach((k) => {
            const g = groupMap[k];
            if (g.standardRequired > 1 || g.parts > 1) {
                parsed.push({
                    className: g.className,
                    category: `__group__:${k}`,
                    text: g.text,
                    current: g.current,
                    standardRequired: g.standardRequired
                });
            }
        });

        return parsed;
    }

    function parsePopoverSections(popoverEl, fallbackBaseCode) {
        const body = popoverEl.querySelector(SELECTORS.popoverBody) || popoverEl;
        const absContainer = body.querySelector('div[position="absolute"]') || body;
        const candidateDivs = Array.from(absContainer.children).filter(
            (el) => el.tagName === 'DIV' && (el.querySelector('h2') || el.querySelector(SELECTORS.requirementLi))
        );

        if (candidateDivs.length <= 1) {
            const rows = parseMetricsFromContainer(body);
            if (rows.length === 0) return [];
            const formSpan = body.querySelector('strong + span');
            const code = extractEpaCode(formSpan?.textContent) || fallbackBaseCode;
            return [{ code, rows }];
        }

        const sections = [];
        for (const sec of candidateDivs) {
            const rows = parseMetricsFromContainer(sec);
            if (rows.length === 0) continue;
            const formSpan = sec.querySelector('strong + span');
            const code = extractEpaCode(formSpan?.textContent) ||
                extractEpaCode(sec.textContent) ||
                fallbackBaseCode;
            if (code) sections.push({ code, rows });
        }
        return sections;
    }

    function saveDiscoveredSchema(epaCode, parsedRows) {
        if (!epaCode || !parsedRows.length) return;
        discoveredCvs[epaCode] = parsedRows.map((r) => ({
            className: r.className,
            text: r.text,
            standardRequired: r.standardRequired
        }));
        storageSet(SCHEMA_STORAGE_KEY, discoveredCvs);
    }

    function evaluateAgainstRule(epaCode, parsedRows) {
        const rule = programRules[epaCode];
        if (!rule) return null;

        const results = [];

        const minAssessmentsRow = parsedRows.find((r) =>
            r.className.includes('progress-requirement-minimum-assessments') ||
            /Minimum Assessments/i.test(r.text)
        );
        if (minAssessmentsRow) {
            const req = typeof rule.totalRequired === 'number'
                ? rule.totalRequired
                : minAssessmentsRow.standardRequired;
            results.push({
                label: 'Minimum Assessments',
                mode: req === 0 ? 'waived' : 'number',
                current: minAssessmentsRow.current,
                required: req,
                met: req === 0 ? true : minAssessmentsRow.current >= req
            });
        }

        const minAssessorsRow = parsedRows.find((r) =>
            r.className.includes('progress-requirement-minimum-assessors') ||
            /Minimum Assessors/i.test(r.text)
        );
        if (minAssessorsRow && (typeof rule.minAssessors === 'number' || rule.minAssessorsMode === 'variety')) {
            const mode = rule.minAssessorsMode || (rule.minAssessors === 0 ? 'waived' : 'number');
            const req = mode === 'variety'
                ? (typeof rule.minAssessors === 'number' && rule.minAssessors > 0 ? rule.minAssessors : 3)
                : (typeof rule.minAssessors === 'number' ? rule.minAssessors : minAssessorsRow.standardRequired);
            results.push({
                label: mode === 'variety' ? 'Variety of assessors' : 'Minimum Assessors',
                category: '__assessors__',
                mode,
                current: minAssessorsRow.current,
                required: req,
                met: mode === 'waived' ? true : minAssessorsRow.current >= req
            });
        }

        if (Array.isArray(rule.subrequirements)) {
            for (const sub of rule.subrequirements) {
                const mode = normalizeSubMode(sub);
                let matchedRow = null;
                if (sub.match) {
                    try {
                        const regex = new RegExp(sub.match, 'i');
                        matchedRow = parsedRows.find((r) => regex.test(r.text));
                    } catch (_) {
                        matchedRow = parsedRows.find((r) => r.text.toLowerCase().includes(sub.match.toLowerCase()));
                    }
                }
                const reportChecked = parsedRows.some((r) => r.className === 'emep-report-checked');
                const current = matchedRow ? matchedRow.current : (reportChecked && rule.useReportData ? 0 : null);
                const req = mode === 'variety'
                    ? (typeof sub.required === 'number' && sub.required > 0 ? sub.required : 3)
                    : (typeof sub.required === 'number' ? sub.required : 1);

                let met = null;
                if (mode === 'waived') {
                    met = true;
                } else if (current !== null) {
                    met = current >= req;
                }

                results.push({
                    label: sub.label,
                    category: matchedRow?.category || matchedRow?.reportSection || null,
                    isGroup: /^Group:/i.test(sub.label || '') || /^Group:/i.test(sub.match || ''),
                    mode,
                    current,
                    required: req,
                    met
                });
            }
        }

        const activeCriteria = results.filter((r) => r.mode !== 'waived');
        const knownActive = activeCriteria.filter((r) => r.met !== null);
        const metCount = knownActive.filter((r) => r.met).length;
        const allMet = activeCriteria.length > 0 && metCount === activeCriteria.length;

        const assmtRow = results.find((r) => r.label === 'Minimum Assessments');
        const cvRows = activeCriteria.filter((r) => r.label !== 'Minimum Assessments');
        const cvMet = cvRows.filter((r) => r.met === true).length;

        const assmtCurrent = assmtRow && typeof assmtRow.current === 'number' ? assmtRow.current : 0;
        const assmtRequired = assmtRow && typeof assmtRow.required === 'number'
            ? assmtRow.required
            : (typeof rule.totalRequired === 'number' ? rule.totalRequired : 0);

        const remByCategory = {};
        cvRows.forEach((r, idx) => {
            const cur = typeof r.current === 'number' ? r.current : 0;
            const rem = Math.max(0, (r.required || 0) - cur);
            if (rem > 0) {
                const catKey = r.category || `__row_${idx}__`;
                remByCategory[catKey] = (remByCategory[catKey] || 0) + rem;
            }
        });
        const cvAssessmentsNeeded = Math.max(0, ...Object.values(remByCategory));
        const rawAssmtNeeded = Math.max(0, assmtRequired - assmtCurrent);
        const effectiveRemaining = Math.max(rawAssmtNeeded, cvAssessmentsNeeded);
        const effectiveAssmtCompleted = Math.max(0, assmtRequired - effectiveRemaining);

        return {
            epaCode,
            rule,
            results,
            metCount,
            totalActive: activeCriteria.length,
            allMet,
            assmtCurrent,
            assmtRequired,
            effectiveAssmtCompleted,
            cvMet,
            cvTotal: cvRows.length
        };
    }

    /**
     * =========================================================================
     * 5. MAIN PAGE INLINE BADGES (Red = 0, Blue = Partial, Green = Complete)
     * =========================================================================
     */
    function renderMainPageBadges() {
        const blocks = document.querySelectorAll(SELECTORS.progressBlock);

        blocks.forEach((block) => {
            const baseCode = block.getAttribute('data-epa')?.toUpperCase();
            const subCodes = baseCode ? sortEpaCodes(getSubCodesForBase(baseCode)) : [];
            if (!baseCode || subCodes.length === 0) {
                const next = block.nextElementSibling;
                if (next && next.classList.contains('emep-inline-badge')) next.remove();
                return;
            }

            const proxyId = block.getAttribute('data-proxy-id') || getProxyIdFromPage();
            const dataTotal = parseInt(block.getAttribute('data-total') || '0', 10);

            let badge = block.nextElementSibling;
            if (!badge || !badge.classList.contains('emep-inline-badge')) {
                badge = document.createElement('span');
                badge.className = 'emep-inline-badge';
                badge.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    lastClickedEpaCode = baseCode;
                    const link = block.querySelector('a') || block;
                    triggerPageClick(link);
                });
                block.insertAdjacentElement('afterend', badge);
            }

            const fallbackCounts = subCodes.reduce((acc, c) => {
                const s = getRuleSummaryCounts(programRules[c]);
                acc.assmtRequired += s.assmtRequired;
                acc.cvTotal += s.cvTotal;
                return acc;
            }, { assmtRequired: 0, cvTotal: 0 });

            const notesList = subCodes
                .map((c) => programRules[c]?.notes ? `${c}: ${programRules[c].notes}` : '')
                .filter(Boolean);
            const ruleNote = notesList.length ? ` (${notesList.join(' | ')})` : '';

            const formatBadgeText = (assmtCur, assmtReq, cvMet, cvTot, suffix = '') => {
                const assmtStr = `${assmtCur}/${assmtReq} assmt`;
                return cvTot > 0
                    ? `${assmtStr} · ${cvMet}/${cvTot} CV${suffix}`
                    : `${assmtStr}${suffix}`;
            };

            if (dataTotal === 0) {
                badge.className = 'emep-inline-badge emep-status-red';
                badge.textContent = formatBadgeText(0, fallbackCounts.assmtRequired, 0, fallbackCounts.cvTotal);
                badge.title = `Program modified: 0 assessments, 0/${fallbackCounts.cvTotal} CV criteria met${ruleNote}`;
                return;
            }

            const cachedParts = subCodes.map((c) => ({ code: c, data: evalCache[`${proxyId}:${c}`] }));
            const errorPart = cachedParts.find((p) => p.data && p.data.error);
            if (errorPart) {
                badge.className = 'emep-inline-badge emep-status-red';
                badge.textContent = '⚠️ Error';
                badge.title = `Error evaluating ${errorPart.code}: ${errorPart.data.error} — Shift+Click "↻ Scan EPAs" to retry`;
                return;
            }

            const allCached = cachedParts.every((p) => p.data && typeof p.data.assmtRequired === 'number');

            if (allCached) {
                const assmtCur = cachedParts.reduce((sum, p) => sum + (p.data.assmtCurrent || 0), 0);
                const assmtReq = cachedParts.reduce((sum, p) => sum + (p.data.assmtRequired || 0), 0);
                const cvMet = cachedParts.reduce((sum, p) => sum + (p.data.cvMet || 0), 0);
                const cvTot = cachedParts.reduce((sum, p) => sum + (p.data.cvTotal || 0), 0);
                const isStale = cachedParts.some((p) => p.data.dataTotal !== dataTotal);

                let colorClass = 'emep-status-blue';
                if (assmtCur === 0 && cvMet === 0) colorClass = 'emep-status-red';
                else if (assmtCur >= assmtReq && cvMet >= cvTot) colorClass = 'emep-status-green';

                const breakdown = cachedParts.length > 1
                    ? ` (${cachedParts.map((p) => `${p.code}: ${p.data.assmtCurrent}/${p.data.assmtRequired} assmt, ${p.data.cvMet}/${p.data.cvTotal} CV`).join('; ')})`
                    : '';
                const staleMark = isStale ? '*' : '';
                badge.className = `emep-inline-badge ${colorClass}`;
                badge.textContent = formatBadgeText(assmtCur, assmtReq, cvMet, cvTot, staleMark);
                badge.title = (isStale
                    ? 'Assessment count changed since last check — click to refresh'
                    : `Program modified: ${assmtCur}/${assmtReq} assessments, ${cvMet}/${cvTot} CV criteria met${breakdown}`) + ruleNote;
            } else {
                badge.className = 'emep-inline-badge emep-status-pending';
                badge.textContent = formatBadgeText('?', fallbackCounts.assmtRequired, '?', fallbackCounts.cvTotal);
                badge.title = `Click here or click "Scan EPAs" to evaluate modified criteria${ruleNote}`;
            }
        });

        renderStageSummaries();
    }

    function renderStageSummaries() {
        document.querySelectorAll('.stage-container').forEach((stageEl) => {
            const headerEl = stageEl.querySelector('h2') || stageEl.querySelector('.stage-toggle');
            if (!headerEl) return;

            const blocks = Array.from(stageEl.querySelectorAll(SELECTORS.progressBlock)).filter((b) => {
                const code = b.getAttribute('data-epa')?.toUpperCase();
                return code && getSubCodesForBase(code).length > 0;
            });

            let pill = headerEl.querySelector('.emep-stage-summary');
            if (blocks.length === 0) {
                if (pill) pill.remove();
                return;
            }

            if (!pill) {
                pill = document.createElement('span');
                pill.className = 'emep-stage-summary';
                headerEl.appendChild(pill);
            }

            let completeCount = 0;
            let evaluatedCount = 0;
            let errorCount = 0;
            let stageAssmtEff = 0;
            let stageAssmtReq = 0;

            blocks.forEach((block) => {
                const baseCode = block.getAttribute('data-epa')?.toUpperCase();
                const subCodes = getSubCodesForBase(baseCode);
                const proxyId = block.getAttribute('data-proxy-id') || getProxyIdFromPage();
                const dataTotal = parseInt(block.getAttribute('data-total') || '0', 10);

                const fallbackAssmtReq = subCodes.reduce((s, c) => s + getRuleSummaryCounts(programRules[c]).assmtRequired, 0);

                if (dataTotal === 0) {
                    evaluatedCount += 1;
                    stageAssmtReq += fallbackAssmtReq;
                    return;
                }

                const cachedParts = subCodes.map((c) => evalCache[`${proxyId}:${c}`]);
                if (cachedParts.some((d) => d && d.error)) {
                    errorCount += 1;
                    stageAssmtReq += fallbackAssmtReq;
                } else if (cachedParts.every((d) => d && typeof d.assmtRequired === 'number')) {
                    evaluatedCount += 1;
                    const assmtCur = cachedParts.reduce((s, d) => s + (d.assmtCurrent || 0), 0);
                    const assmtReq = cachedParts.reduce((s, d) => s + (d.assmtRequired || 0), 0);
                    const effCompleted = cachedParts.reduce((s, d) => {
                        if (typeof d.effectiveAssmtCompleted === 'number') return s + d.effectiveAssmtCompleted;
                        return s + Math.min(d.assmtCurrent || 0, d.assmtRequired || 0);
                    }, 0);
                    const cvMet = cachedParts.reduce((s, d) => s + (d.cvMet || 0), 0);
                    const cvTot = cachedParts.reduce((s, d) => s + (d.cvTotal || 0), 0);

                    stageAssmtReq += assmtReq;
                    stageAssmtEff += effCompleted;

                    if (assmtCur >= assmtReq && cvMet >= cvTot) {
                        completeCount += 1;
                    }
                } else {
                    // Unscanned EPAs count as 0/Y toward stage assessment total
                    stageAssmtReq += fallbackAssmtReq;
                }
            });

            const total = blocks.length;
            const pending = total - evaluatedCount;
            const epaPct = total > 0 ? Math.round((completeCount / total) * 100) : 0;
            const assmtPct = stageAssmtReq > 0 ? Math.round((stageAssmtEff / stageAssmtReq) * 100) : 0;

            let statusCls = 'emep-status-blue';
            if (evaluatedCount === 0) {
                statusCls = 'emep-status-pending';
            } else if (pending === 0 && completeCount === total) {
                statusCls = 'emep-status-green';
            } else if (pending === 0 && completeCount === 0 && stageAssmtEff === 0) {
                statusCls = 'emep-status-red';
            }

            if (errorCount > 0) statusCls = 'emep-status-red';
            const errSuffix = errorCount > 0 ? ` · ⚠️ ${errorCount} error` : '';
            const pendSuffix = pending > 0 && errorCount === 0 ? ` · ${pending} pending` : (pending > errorCount ? ` · ${pending - errorCount} pending` : '');
            pill.className = `emep-stage-summary ${statusCls}`;
            pill.textContent = `Modified: ${completeCount}/${total} (${epaPct}%) · ${stageAssmtEff}/${stageAssmtReq} minimum assmt (${assmtPct}%)${errSuffix}${pendSuffix}`;
            pill.title = `EPAs met: ${completeCount}/${total} (${epaPct}%) | Effective assessments complete (accounting for unfinished CVs): ${stageAssmtEff}/${stageAssmtReq} (${assmtPct}%)${errorCount > 0 ? ` | ⚠️ ${errorCount} EPA(s) failed to evaluate — Shift+Click "Scan EPAs" to retry` : ''}`;
        });
    }

    /**
     * =========================================================================
     * 6. POPOVER INJECTION
     * =========================================================================
     */
    async function enhancePopover(popoverEl) {
        if (!popoverEl) return;

        const scrollArea = popoverEl.querySelector(SELECTORS.popoverScrollArea) ||
            popoverEl.querySelector(SELECTORS.popoverBody) ||
            popoverEl;

        const existingPanel = scrollArea.querySelector('.emep-panel');
        if (existingPanel) return;

        const titleEl = popoverEl.querySelector(SELECTORS.popoverTitle);
        const baseEpaCode = extractEpaCode(titleEl?.textContent) || lastClickedEpaCode;
        if (!baseEpaCode) return;

        const sections = parsePopoverSections(popoverEl, baseEpaCode);
        if (sections.length === 0) return;

        sections.forEach((sec) => saveDiscoveredSchema(sec.code, sec.rows));

        const block = findProgressBlockByEpa(baseEpaCode);
        const proxyId = block?.getAttribute('data-proxy-id') || getProxyIdFromPage();
        const dataTotal = parseInt(block?.getAttribute('data-total') || '0', 10);

        const configuredSections = sections.filter((sec) => Boolean(programRules[sec.code]));

        if (configuredSections.length === 0) {
            const codesLabel = sections.map((s) => s.code).join(' / ');
            const panel = document.createElement('div');
            panel.className = 'emep-panel';
            panel.innerHTML = `
                <div class="emep-header">
                    <span>Program Modified (${escapeHtml(codesLabel)})</span>
                    <span class="emep-badge emep-badge-warn">Not configured</span>
                </div>
                <div class="emep-note">
                    CVs captured! Click "⚙️ EPA Rules" and select <strong>${escapeHtml(codesLabel)}</strong> to customize.
                </div>
            `;
            scrollArea.prepend(panel);
            return;
        }

        // Prepend in reverse order so Section 1 appears above Section 2
        const wrapper = document.createDocumentFragment();
        const baseEpaForCache = baseEpaCode.replace(/[A-Z]$/, '');
        const hasCachedReport = Boolean(getCachedSessionReportMetrics(proxyId, baseEpaForCache, dataTotal));
        const needsReport = dataTotal > 0 && !hasCachedReport && sections.some((sec) => programRules[sec.code]?.useReportData === true);
        let loadingPanel = null;
        if (needsReport) {
            loadingPanel = document.createElement('div');
            loadingPanel.className = 'emep-panel emep-loading-panel';
            loadingPanel.innerHTML = `
                <div class="emep-header">
                    <span>Program Modified (${escapeHtml(baseEpaCode)})</span>
                    <span class="emep-badge emep-badge-partial">Loading...</span>
                </div>
                <div style="text-align:center;padding:8px 0;">
                    <img src="https://cdn.elentra.cloud/images/loading_med.gif" alt="Loading..." style="height:72px;width:auto;display:inline-block;">
                </div>
            `;
            scrollArea.prepend(loadingPanel);
        }

        let reportResult = null;
        try {
        for (const sec of sections) {
            let evaluation = evaluateAgainstRule(sec.code, sec.rows);
            if (evaluation && evaluation.rule.useReportData === true && dataTotal > 0) {
                if (reportResult === null) {
                    reportResult = await fetchReportMetricsForBlock(block, true, false);
                }
                if (reportResult.error) {
                    evalCache[`${proxyId}:${sec.code}`] = {
                        error: reportResult.error,
                        dataTotal,
                        scriptVersion: SCRIPT_VERSION,
                        updatedAt: Date.now()
                    };
                    const errPanel = document.createElement('div');
                    errPanel.className = 'emep-panel';
                    errPanel.style.borderLeftColor = '#dc3545';
                    errPanel.style.background = '#fef2f2';
                    errPanel.innerHTML = `
                        <div class="emep-header" style="color:#b91c1c;">
                            <span>Program Modified (${escapeHtml(sec.code)})</span>
                            <span class="emep-badge emep-badge-fail">⚠️ Error</span>
                        </div>
                        <div class="emep-note" style="background:#fee2e2;border-left-color:#dc3545;color:#7f1d1d;">
                            Could not load <code>/cbme/report</code> (${escapeHtml(reportResult.error)}). Results may be inaccurate — Shift+Click <strong>↻ Scan EPAs</strong> or verify directly in Elentra.
                        </div>
                    `;
                    wrapper.appendChild(errPanel);
                    continue;
                }
                const repRows = [
                    ...reportResult.metrics,
                    { className: 'emep-report-checked', text: '', current: 0, standardRequired: 0 }
                ];
                evaluation = evaluateAgainstRule(sec.code, [...sec.rows, ...repRows]);
            }
            const panel = document.createElement('div');
            panel.className = 'emep-panel';

            if (!evaluation) {
                panel.innerHTML = `
                    <div class="emep-header">
                        <span>Program Modified (${escapeHtml(sec.code)})</span>
                        <span class="emep-badge emep-badge-warn">Not configured</span>
                    </div>
                `;
                wrapper.appendChild(panel);
                continue;
            }

            evalCache[`${proxyId}:${sec.code}`] = {
                metCount: evaluation.metCount,
                totalActive: evaluation.totalActive,
                assmtCurrent: evaluation.assmtCurrent,
                assmtRequired: evaluation.assmtRequired,
                effectiveAssmtCompleted: evaluation.effectiveAssmtCompleted,
                cvMet: evaluation.cvMet,
                cvTotal: evaluation.cvTotal,
                dataTotal,
                scriptVersion: SCRIPT_VERSION,
                updatedAt: Date.now()
            };

            let statusClass = 'emep-badge-partial';
            if (evaluation.metCount === 0) statusClass = 'emep-badge-fail';
            else if (evaluation.allMet) statusClass = 'emep-badge-pass';

            const statusText = evaluation.allMet
                ? `Met (${evaluation.metCount}/${evaluation.totalActive})`
                : `${evaluation.metCount}/${evaluation.totalActive} criteria met`;

            const rowsHtml = evaluation.results
                .filter((r) => !(r.mode === 'waived' && r.isGroup))
                .map((r) => {
                    if (r.mode === 'waived') {
                        return `
                            <li class="emep-row">
                                <span class="emep-row-waived">🚫 ${escapeHtml(r.label)}</span>
                                <span class="emep-waived-tag">Removed</span>
                            </li>
                        `;
                    }
                    const icon = r.met === true ? '✅' : r.met === false ? '❌' : '⚪';
                    const countStr = r.mode === 'variety'
                        ? `Variety (${r.current !== null ? r.current : '?'} / ${r.required}+)`
                        : `${r.current !== null ? r.current : '?'} / ${r.required}`;
                    return `
                        <li class="emep-row">
                            <span>${icon} ${escapeHtml(r.label)}</span>
                            <strong>${escapeHtml(countStr)}</strong>
                        </li>
                    `;
                })
                .join('');

            const noteHtml = evaluation.rule.notes
                ? `<div class="emep-note">📝 ${escapeHtml(evaluation.rule.notes)}</div>`
                : '';

            panel.innerHTML = `
                <div class="emep-header">
                    <span>Program Modified (${escapeHtml(sec.code)})</span>
                    <span class="emep-badge ${statusClass}">${statusText}</span>
                </div>
                <ul class="emep-list">${rowsHtml}</ul>
                ${noteHtml}
            `;
            wrapper.appendChild(panel);
        }

        storageSet(CACHE_STORAGE_KEY, evalCache);
        renderMainPageBadges();
        if (loadingPanel && loadingPanel.parentNode) {
            loadingPanel.replaceWith(wrapper);
            loadingPanel = null;
        } else {
            scrollArea.prepend(wrapper);
        }
        } catch (err) {
            console.error('[EMEP v1.09] Popover evaluation error:', err);
            const errPanel = document.createElement('div');
            errPanel.className = 'emep-panel';
            errPanel.style.borderLeftColor = '#dc3545';
            errPanel.style.background = '#fef2f2';
            errPanel.innerHTML = `
                <div class="emep-header" style="color:#b91c1c;">
                    <span>Program Modified (${escapeHtml(baseEpaCode)})</span>
                    <span class="emep-badge emep-badge-fail">⚠️ Error</span>
                </div>
                <div class="emep-note" style="background:#fee2e2;border-left-color:#dc3545;color:#7f1d1d;">
                    Evaluation error: ${escapeHtml(err?.message || 'Unknown error')}. Please verify requirements manually in Elentra.
                </div>
            `;
            if (loadingPanel && loadingPanel.parentNode) {
                loadingPanel.replaceWith(errPanel);
                loadingPanel = null;
            } else {
                scrollArea.prepend(errPanel);
            }
        } finally {
            if (loadingPanel && loadingPanel.parentNode) {
                loadingPanel.remove();
            }
        }
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    /**
     * =========================================================================
     * 7. ONE-CLICK SCANNER & SINGLE-EPA CV FETCHER
     * =========================================================================
     */
    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function closeOpenPopover() {
        const closeBtn = document.querySelector(SELECTORS.popover)?.querySelector('a.close, button.close');
        if (closeBtn) triggerPageClick(closeBtn);
    }

    function parseObjectiveProgressJson(json, fallbackBaseCode) {
        if (!json || json.status !== 'success' || !Array.isArray(json.data)) return [];

        return json.data.map((item, idx) => {
            const candidateText = [
                ...(Array.isArray(item.titles) ? item.titles : []),
                ...(Array.isArray(item.form_titles) ? item.form_titles : []),
                ...(Array.isArray(item.forms) ? item.forms.map((f) => f?.title || f?.name || '') : [])
            ].join(' ');
            const splitMatch = candidateText.match(/\b([DFCP]\d{1,2}[A-Z])\b/i);
            let code = splitMatch ? splitMatch[1].toUpperCase() : (extractEpaCode(candidateText) || fallbackBaseCode);
            if (json.data.length > 1 && code === fallbackBaseCode) {
                code = `${fallbackBaseCode}${String.fromCharCode(65 + idx)}`;
            }
            const rows = [];
            const groupMap = {};

            const addToGroup = (catName, metInc, totalInc) => {
                const key = (catName || '').trim();
                if (!key) return;
                if (!groupMap[key]) {
                    groupMap[key] = {
                        className: 'emep-cv-group',
                        text: `Group: ${key}`,
                        current: 0,
                        standardRequired: 0,
                        parts: 0
                    };
                }
                groupMap[key].current += metInc;
                groupMap[key].standardRequired += totalInc;
                groupMap[key].parts += 1;
            };

            if (item.minimum_assessments) {
                rows.push({
                    className: 'progress-requirement-minimum-assessments',
                    text: 'Minimum Assessments',
                    current: Number(item.minimum_assessments.progress || 0),
                    standardRequired: Number(item.minimum_assessments.requirement || 0)
                });
            }

            if (item.minimum_assessors) {
                rows.push({
                    className: 'progress-requirement-minimum-assessors',
                    text: 'Minimum Assessors',
                    current: Number(item.minimum_assessors.progress || 0),
                    standardRequired: Number(item.minimum_assessors.requirement || 0)
                });
            }

            const cvs = Array.isArray(item.contextual_variables) ? item.contextual_variables : [];
            for (const cv of cvs) {
                const catTitle = cv.title || '';
                const responses = Array.isArray(cv.responses) ? cv.responses : [];

                if (cv.type === 'spread') {
                    const req = Number(cv.number_of_spread_responses || 0);
                    const cur = Number(cv.progress || 0);
                    rows.push({
                        className: '',
                        category: `__spread__:${catTitle.trim()}`,
                        text: `Collect ${req} different observation(s) from the following ${catTitle} list:`,
                        current: cur,
                        standardRequired: req
                    });
                    addToGroup(catTitle, cur, responses.length || req);
                } else {
                    let distinctMet = 0;
                    let childCount = 0;
                    for (const resp of responses) {
                        const cur = Number(resp.progress || 0);
                        const req = Number(resp.minimum_responses || 0);
                        rows.push({
                            className: '',
                            category: catTitle.trim() || null,
                            text: `${req} ${resp.name || ''}`.trim(),
                            current: cur,
                            standardRequired: req
                        });
                        childCount += 1;
                        if (cur > 0) distinctMet += 1;
                    }
                    if (childCount > 0) {
                        addToGroup(catTitle, distinctMet, childCount);
                    }
                }
            }

            Object.keys(groupMap).forEach((k) => {
                const g = groupMap[k];
                if (g.standardRequired > 1 || g.parts > 1) {
                    rows.push({
                        className: g.className,
                        category: `__group__:${k}`,
                        text: g.text,
                        current: g.current,
                        standardRequired: g.standardRequired
                    });
                }
            });

            return { code, rows };
        }).filter((sec) => sec.code && sec.rows.length > 0);
    }

    function parseReportHtmlSections(htmlText) {
        const doc = new DOMParser().parseFromString(htmlText, 'text/html');
        const sections = {};

        doc.querySelectorAll('.collapsible-card').forEach((card) => {
            const table = card.querySelector(':scope > .collapsible-card-body > .assessment-report-node > table');
            if (!table) return;

            const rawTitle = card.querySelector(':scope > .collapsible-card-heading .accordion-title')?.textContent || '';
            const sectionTitle = rawTitle.replace(/^\s*\d+\.[\s\u00a0]*/, '').replace(/\s+/g, ' ').trim();
            if (!sectionTitle) return;
            if (IGNORED_REPORT_SECTIONS.some((re) => re.test(sectionTitle))) return;

            const rows = Array.from(table.querySelectorAll('tr'));
            if (rows.length === 0) return;

            if (!sections[sectionTitle]) sections[sectionTitle] = {};

            // Case 1: Horizontal 2-row table (headers in row 0, counts in row 1)
            const r0Cells = Array.from(rows[0].querySelectorAll('td, th'));
            const r1Cells = rows[1] ? Array.from(rows[1].querySelectorAll('td, th')) : [];
            const isHorizontalCounts = rows.length === 2 &&
                r0Cells.length === r1Cells.length &&
                r1Cells.every((c) => /^\d+$/.test(c.textContent.trim()));

            if (isHorizontalCounts) {
                for (let i = 0; i < r0Cells.length; i++) {
                    const label = r0Cells[i].textContent.replace(/\s+/g, ' ').trim();
                    const val = parseInt(r1Cells[i].textContent.trim(), 10);
                    if (label && !Number.isNaN(val)) {
                        sections[sectionTitle][label] = (sections[sectionTitle][label] || 0) + val;
                    }
                }
                return;
            }

            // Case 2: Vertical 2-column table (e.g. Condition or Form Objectives)
            rows.forEach((tr) => {
                const cells = Array.from(tr.querySelectorAll('td'));
                if (cells.length !== 2) return;
                const label = cells[0].textContent.replace(/\s+/g, ' ').trim();
                const val = parseInt(cells[1].textContent.trim(), 10);
                if (label && !Number.isNaN(val)) {
                    sections[sectionTitle][label] = (sections[sectionTitle][label] || 0) + val;
                }
            });
        });

        return sections;
    }

    function decodeBase64Utf8(b64) {
        const cleaned = String(b64 || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
        const binStr = atob(cleaned);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) {
            bytes[i] = binStr.charCodeAt(i);
        }
        return new TextDecoder('utf-8').decode(bytes);
    }

    function parseFormPreviewOptions(htmlText) {
        const doc = new DOMParser().parseFromString(htmlText, 'text/html');
        const sections = {};

        doc.querySelectorAll('.form-item').forEach((item) => {
            const h3 = item.querySelector('h3');
            const rawTitle = h3 ? h3.textContent : '';
            const sectionTitle = rawTitle
                .replace(/^\s*\d+\.[\s\u00a0]*/, '')
                .replace(/\s*\*\s*$/, '')
                .replace(/\s+/g, ' ')
                .trim();
            if (!sectionTitle) return;
            if (IGNORED_REPORT_SECTIONS.some((re) => re.test(sectionTitle))) return;

            const options = [];
            const selects = item.querySelectorAll('select');
            if (selects.length > 0) {
                selects.forEach((sel) => {
                    sel.querySelectorAll('option').forEach((opt) => {
                        const val = (opt.getAttribute('value') || '').trim();
                        const label = opt.textContent.replace(/\s+/g, ' ').trim();
                        if (!val || !label || /^--\s*please select\s*--$/i.test(label)) return;
                        options.push(label);
                    });
                });
            } else {
                item.querySelectorAll('input[type="radio"], input[type="checkbox"]').forEach((inp) => {
                    let label = '';
                    if (inp.id) {
                        const lbl = item.querySelector(`label[for="${CSS.escape(inp.id)}"]`);
                        if (lbl) label = lbl.textContent;
                    }
                    if (!label) {
                        const parentLbl = inp.closest('label');
                        if (parentLbl) label = parentLbl.textContent;
                    }
                    if (!label) {
                        const cell = inp.closest('td, li, div');
                        if (cell) label = cell.textContent;
                    }
                    label = label.replace(/\s+/g, ' ').trim();
                    if (!label) {
                        const nextCell = inp.closest('tr')?.querySelector('td:nth-child(2), th');
                        if (nextCell) label = nextCell.textContent.replace(/\s+/g, ' ').trim();
                    }
                    if (label) options.push(label);
                });
            }

            if (options.length > 0) {
                if (!sections[sectionTitle]) sections[sectionTitle] = {};
                options.forEach((opt) => {
                    if (sections[sectionTitle][opt] === undefined) {
                        sections[sectionTitle][opt] = 0;
                    }
                });
            }
        });

        return sections;
    }

    async function discoverReportVariablesForBlock(block) {
        const proxyId = block?.getAttribute('data-proxy-id') || getProxyIdFromPage();
        const courseId = block?.getAttribute('data-course-id') || getCourseIdFromPage();
        const objectiveId = block?.getAttribute('data-objective-id');
        if (!proxyId || !courseId || !objectiveId) {
            return { sections: {}, error: 'Missing learner/objective ID' };
        }

        const mergedSections = {};
        let lastHttpError = null;
        const mergeSections = (parsedSec) => {
            Object.keys(parsedSec || {}).forEach((secName) => {
                if (!mergedSections[secName]) mergedSections[secName] = {};
                Object.keys(parsedSec[secName]).forEach((opt) => {
                    mergedSections[secName][opt] = (mergedSections[secName][opt] || 0) + (parsedSec[secName][opt] || 0);
                });
            });
        };

        try {
            const breakdownUrl = `${getBaseUrlOrigin()}/assessments?section=api-assessments&method=get-assessment-breakdown-data&proxy_id=${encodeURIComponent(proxyId)}&course_id=${encodeURIComponent(courseId)}&objective_id=${encodeURIComponent(objectiveId)}&objective_set_id=1&filters%5Bproxy_id%5D=${encodeURIComponent(proxyId)}&filters%5Binclude_deleted_form_objective%5D=true&limit=1000&pinned_only=false`;
            const res = await fetch(breakdownUrl, { credentials: 'same-origin' });
            if (!res.ok) return { sections: {}, error: `Breakdown HTTP ${res.status}` };
            const json = await res.json();
            if (json.status !== 'success' || !Array.isArray(json.data)) {
                return { sections: {}, error: 'Invalid breakdown response' };
            }

            // Collect form IDs across all breakdown entries (even 0-count ones) and DOM wrappers
            const formIdMap = {};
            json.data.forEach((item) => {
                if (!item) return;
                Object.values(item.form_ids || {}).forEach((id) => {
                    if (id !== null && id !== undefined && String(id).trim()) {
                        formIdMap[String(id).trim()] = true;
                    }
                });
            });
            document.querySelectorAll(`.list-assessment-wrapper[data-objective-id="${CSS.escape(objectiveId)}"]`).forEach((wrap) => {
                const rawIds = wrap.getAttribute('data-form-ids');
                if (!rawIds) return;
                try {
                    const parsedIds = JSON.parse(rawIds);
                    if (Array.isArray(parsedIds)) {
                        parsedIds.forEach((id) => {
                            if (id !== null && id !== undefined && String(id).trim()) {
                                formIdMap[String(id).trim()] = true;
                            }
                        });
                    }
                } catch (_) { /* ignore */ }
            });

            // 1. Fetch full form templates via get-form-preview (discovers 0-count options like unselected Conditions)
            const formIds = Object.keys(formIdMap);
            for (const formId of formIds) {
                try {
                    const previewUrl = `${getBaseUrlOrigin()}/assessments?section=api-assessments&method=get-form-preview&form_id=${encodeURIComponent(formId)}`;
                    const pRes = await fetch(previewUrl, { credentials: 'same-origin' });
                    if (pRes.ok) {
                        const pJson = await pRes.json();
                        if (pJson && pJson.status === 'success' && typeof pJson.data === 'string' && pJson.data.trim()) {
                            const html = decodeBase64Utf8(pJson.data);
                            mergeSections(parseFormPreviewOptions(html));
                        }
                    } else {
                        lastHttpError = `Form preview HTTP ${pRes.status}`;
                    }
                } catch (previewErr) {
                    lastHttpError = previewErr?.message || 'Form preview failed';
                    console.warn('[EMEP v1.09] Form preview fetch failed for form_id=' + formId, previewErr);
                }
            }

            // 2. Also merge observed /cbme/report sections for any items with assessments
            for (const item of json.data) {
                if (!item || Number(item.number_of_assessments || 0) === 0) continue;
                const params = [`target_type=proxy_id`, `target_id=${encodeURIComponent(proxyId)}`, `objective_id=${encodeURIComponent(objectiveId)}`];
                Object.values(item.form_ids || {}).forEach((id) => params.push(`form_ids[]=${encodeURIComponent(id)}`));
                Object.values(item.rating_scale_ids || {}).forEach((id) => params.push(`rating_scale_ids[]=${encodeURIComponent(id)}`));
                Object.values(item.progress || {}).forEach((id) => params.push(`progress_ids[]=${encodeURIComponent(id)}`));

                const reportUrl = `${getBaseUrlOrigin()}/cbme/report?${params.join('&')}`;
                const repRes = await fetch(reportUrl, { credentials: 'same-origin' });
                if (repRes.ok) {
                    const html = await repRes.text();
                    mergeSections(parseReportHtmlSections(html));
                } else if (!lastHttpError) {
                    lastHttpError = `Report HTTP ${repRes.status}`;
                }
            }

            if (Object.keys(mergedSections).length === 0) {
                return {
                    sections: {},
                    error: lastHttpError || (formIds.length === 0
                        ? 'No form IDs found for this EPA on this learner (try scanning on a learner with at least 1 assessment for this EPA).'
                        : 'Could not extract any variables from the form template or /cbme/report.')
                };
            }

            return { sections: mergedSections, error: null };
        } catch (err) {
            console.warn('[EMEP v1.09] Variable discovery failed:', err);
            return { sections: {}, error: err?.message || 'Variable discovery failed' };
        }
    }

    function getReportMetricsSessionKey(proxyId, baseCode) {
        return `emep_repmetrics_v1_${proxyId}_course_${activeCourseId}_${baseCode}`;
    }

    function getCachedSessionReportMetrics(proxyId, baseCode, dataTotal) {
        try {
            const raw = sessionStorage.getItem(getReportMetricsSessionKey(proxyId, baseCode));
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || parsed.dataTotal !== dataTotal) return null;
            if (Date.now() - (parsed.fetchedAt || 0) >= 24 * 60 * 60 * 1000) return null;
            return Array.isArray(parsed.metrics) ? parsed.metrics : null;
        } catch (_) {
            return null;
        }
    }

    function setCachedSessionReportMetrics(proxyId, baseCode, dataTotal, metrics) {
        try {
            sessionStorage.setItem(
                getReportMetricsSessionKey(proxyId, baseCode),
                JSON.stringify({ dataTotal, metrics, fetchedAt: Date.now() })
            );
        } catch (_) { /* ignore */ }
    }

    function clearSessionReportMetricsCache() {
        try {
            const prefix = `emep_repmetrics_v1_`;
            const toRemove = [];
            for (let i = 0; i < sessionStorage.length; i++) {
                const k = sessionStorage.key(i);
                if (k && k.startsWith(prefix)) toRemove.push(k);
            }
            toRemove.forEach((k) => sessionStorage.removeItem(k));
        } catch (_) { /* ignore */ }
    }

    async function fetchReportMetricsForBlock(block, entrustedOnly = true, forceRefresh = false) {
        const baseCode = block?.getAttribute('data-epa')?.toUpperCase();
        const proxyId = block?.getAttribute('data-proxy-id') || getProxyIdFromPage();
        const dataTotal = parseInt(block?.getAttribute('data-total') || '0', 10);

        if (entrustedOnly && !forceRefresh && baseCode) {
            const cached = getCachedSessionReportMetrics(proxyId, baseCode, dataTotal);
            if (cached) {
                return { metrics: cached, sections: {}, fromCache: true };
            }
        }

        const courseId = block?.getAttribute('data-course-id') || getCourseIdFromPage();
        const objectiveId = block?.getAttribute('data-objective-id');
        if (!proxyId || !courseId || !objectiveId) return { metrics: [], sections: {}, error: 'Missing learner/objective ID' };

        try {
            const breakdownUrl = `${getBaseUrlOrigin()}/assessments?section=api-assessments&method=get-assessment-breakdown-data&proxy_id=${encodeURIComponent(proxyId)}&course_id=${encodeURIComponent(courseId)}&objective_id=${encodeURIComponent(objectiveId)}&objective_set_id=1&filters%5Bproxy_id%5D=${encodeURIComponent(proxyId)}&filters%5Binclude_deleted_form_objective%5D=true&limit=1000&pinned_only=false`;
            const res = await fetch(breakdownUrl, { credentials: 'same-origin' });
            if (!res.ok) return { metrics: [], sections: {}, error: `Breakdown HTTP ${res.status}` };
            const json = await res.json();
            if (json.status !== 'success' || !Array.isArray(json.data)) return { metrics: [], sections: {}, error: 'Invalid breakdown response' };

            const mergedSections = {};
            for (const item of json.data) {
                if (!item || Number(item.number_of_assessments || 0) === 0) continue;
                const params = [`target_type=proxy_id`, `target_id=${encodeURIComponent(proxyId)}`, `objective_id=${encodeURIComponent(objectiveId)}`];
                Object.values(item.form_ids || {}).forEach((id) => params.push(`form_ids[]=${encodeURIComponent(id)}`));
                Object.values(item.rating_scale_ids || {}).forEach((id) => params.push(`rating_scale_ids[]=${encodeURIComponent(id)}`));
                Object.values(item.progress || {}).forEach((id) => params.push(`progress_ids[]=${encodeURIComponent(id)}`));

                if (entrustedOnly) {
                    const tallied = Array.isArray(item.tallied_responses) ? item.tallied_responses : [];
                    if (tallied.length > 0) {
                        const entrustedIds = [];
                        tallied.forEach((tr) => {
                            if (/^[45]\b/.test((tr.text || '').trim()) && Number(tr.value || 0) > 0) {
                                Object.values(tr.iresponse_ids || {}).forEach((id) => entrustedIds.push(id));
                            }
                        });
                        if (entrustedIds.length === 0) continue;
                        entrustedIds.forEach((id) => params.push(`iresponse_ids[]=${encodeURIComponent(id)}`));
                    }
                }

                const reportUrl = `${getBaseUrlOrigin()}/cbme/report?${params.join('&')}`;
                const repRes = await fetch(reportUrl, { credentials: 'same-origin' });
                if (!repRes.ok) return { metrics: [], sections: {}, error: `Report HTTP ${repRes.status}` };
                const html = await repRes.text();
                const parsedSec = parseReportHtmlSections(html);
                Object.keys(parsedSec).forEach((secName) => {
                    if (!mergedSections[secName]) mergedSections[secName] = {};
                    Object.keys(parsedSec[secName]).forEach((opt) => {
                        mergedSections[secName][opt] = (mergedSections[secName][opt] || 0) + parsedSec[secName][opt];
                    });
                });
            }

            const metrics = [];
            Object.keys(mergedSections).forEach((secName) => {
                Object.keys(mergedSections[secName]).forEach((opt) => {
                    metrics.push({
                        className: 'emep-report-metric',
                        reportSection: secName,
                        text: opt,
                        current: mergedSections[secName][opt],
                        standardRequired: 0
                    });
                });
            });

            if (entrustedOnly && baseCode) {
                setCachedSessionReportMetrics(proxyId, baseCode, dataTotal, metrics);
            }
            return { metrics, sections: mergedSections, fromCache: false, error: null };
        } catch (err) {
            console.warn('[EMEP v1.09] Report fetch failed:', err);
            return { metrics: [], sections: {}, error: err?.message || 'Report fetch failed' };
        }
    }

    async function fetchObjectiveProgressApi(block, forceRefresh = false) {
        const baseCode = block?.getAttribute('data-epa')?.toUpperCase();
        const proxyId = block?.getAttribute('data-proxy-id') || getProxyIdFromPage();
        const courseId = block?.getAttribute('data-course-id') || getCourseIdFromPage();
        const objectiveId = block?.getAttribute('data-objective-id');
        const dataTotal = parseInt(block?.getAttribute('data-total') || '0', 10);

        if (!baseCode || !proxyId || !courseId || !objectiveId) return false;

        const recordBlockError = (msg) => {
            getSubCodesForBase(baseCode).forEach((sc) => {
                evalCache[`${proxyId}:${sc}`] = {
                    error: msg,
                    dataTotal,
                    scriptVersion: SCRIPT_VERSION,
                    updatedAt: Date.now()
                };
            });
        };

        try {
            const url = `${getBaseUrlOrigin()}/assessments?section=api-learner-progress-dashboard&method=get-learner-objective-progress&proxy_id=${encodeURIComponent(proxyId)}&course_id=${encodeURIComponent(courseId)}&objective_id=${encodeURIComponent(objectiveId)}`;
            const res = await fetch(url, { credentials: 'same-origin' });
            if (!res.ok) {
                recordBlockError(`HTTP ${res.status}`);
                return false;
            }
            const json = await res.json();
            const sections = parseObjectiveProgressJson(json, baseCode);
            if (sections.length === 0) {
                recordBlockError('Empty EPA progress response');
                return false;
            }

            let reportResult = null;
            let hadError = false;
            for (const sec of sections) {
                saveDiscoveredSchema(sec.code, sec.rows);
                let evaluation = evaluateAgainstRule(sec.code, sec.rows);
                if (evaluation && evaluation.rule.useReportData === true && dataTotal > 0) {
                    if (reportResult === null) {
                        reportResult = await fetchReportMetricsForBlock(block, true, forceRefresh);
                    }
                    if (reportResult.error) {
                        evalCache[`${proxyId}:${sec.code}`] = {
                            error: reportResult.error,
                            dataTotal,
                            scriptVersion: SCRIPT_VERSION,
                            updatedAt: Date.now()
                        };
                        hadError = true;
                        continue;
                    }
                    const repRows = [
                        ...reportResult.metrics,
                        { className: 'emep-report-checked', text: '', current: 0, standardRequired: 0 }
                    ];
                    evaluation = evaluateAgainstRule(sec.code, [...sec.rows, ...repRows]);
                }
                if (evaluation) {
                    evalCache[`${proxyId}:${sec.code}`] = {
                        metCount: evaluation.metCount,
                        totalActive: evaluation.totalActive,
                        assmtCurrent: evaluation.assmtCurrent,
                        assmtRequired: evaluation.assmtRequired,
                        effectiveAssmtCompleted: evaluation.effectiveAssmtCompleted,
                        cvMet: evaluation.cvMet,
                        cvTotal: evaluation.cvTotal,
                        dataTotal,
                        scriptVersion: SCRIPT_VERSION,
                        updatedAt: Date.now()
                    };
                }
            }

            return !hadError;
        } catch (err) {
            console.warn(`[EMEP v1.09] API fetch failed for ${baseCode}:`, err);
            recordBlockError(err?.message || 'API request failed');
            return false;
        }
    }

    async function fetchPopoverForEpa(epaCode) {
        const baseCode = epaCode.replace(/[A-Z]$/, '');
        const block = findProgressBlockByEpa(baseCode);
        if (!block) return false;

        // Fast path: direct background JSON API fetch
        const apiOk = await fetchObjectiveProgressApi(block);
        if (apiOk) {
            storageSet(CACHE_STORAGE_KEY, evalCache);
            renderMainPageBadges();
            return true;
        }

        // Fallback: simulate popover click
        closeOpenPopover();
        await sleep(100);

        const link = block.querySelector('a') || block;
        lastClickedEpaCode = baseCode;
        triggerPageClick(link);

        for (let attempt = 0; attempt < 30; attempt++) {
            await sleep(100);
            const popover = document.querySelector(SELECTORS.popover);
            const titleCode = extractEpaCode(popover?.querySelector(SELECTORS.popoverTitle)?.textContent);
            if (popover && titleCode === baseCode && parseMetricsFromContainer(popover).length > 0) {
                enhancePopover(popover);
                closeOpenPopover();
                return true;
            }
        }
        return false;
    }

    function sortBlocksByEpaOrder(blocks) {
        const stageOrder = { D: 1, F: 2, C: 3, P: 4 };
        const parseParts = (c) => {
            const m = (c || '').match(/^([A-Z])(\d+)([A-Z]*)$/i);
            return m
                ? [stageOrder[m[1].toUpperCase()] || 9, parseInt(m[2], 10), m[3].toUpperCase()]
                : [9, 999, c || ''];
        };
        return blocks.sort((a, b) => {
            const [sa, na, xa] = parseParts(a.getAttribute('data-epa'));
            const [sb, nb, xb] = parseParts(b.getAttribute('data-epa'));
            if (sa !== sb) return sa - sb;
            if (na !== nb) return na - nb;
            return xa.localeCompare(xb);
        });
    }

    function showScanToast(currentCode, done, total) {
        let toast = document.getElementById('emep-scan-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'emep-scan-toast';
            toast.className = 'emep-scan-toast';
            toast.innerHTML = `
                <div class="emep-scan-toast-row">
                    <img src="https://cdn.elentra.cloud/images/loading_med.gif" alt="" style="height:22px;width:auto;">
                    <span id="emep-scan-toast-text">Scanning EPAs...</span>
                </div>
                <div class="emep-scan-progress-track">
                    <div class="emep-scan-progress-fill" id="emep-scan-progress-fill"></div>
                </div>
            `;
            document.body.appendChild(toast);
        }
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        const textEl = document.getElementById('emep-scan-toast-text');
        const fillEl = document.getElementById('emep-scan-progress-fill');
        if (textEl) textEl.textContent = `Scanning ${currentCode || 'EPAs'} (${done}/${total})...`;
        if (fillEl) fillEl.style.width = `${pct}%`;
    }

    function hideScanToast() {
        document.getElementById('emep-scan-toast')?.remove();
    }

    async function runBatchedBlocks(blocks, onProgress, forceRefresh = false) {
        const sortedBlocks = sortBlocksByEpaOrder([...blocks]);
        const concurrency = 4;
        let completed = 0;
        let errorCount = 0;
        for (let i = 0; i < sortedBlocks.length; i += concurrency) {
            const batch = sortedBlocks.slice(i, i + concurrency);
            await Promise.all(batch.map(async (b) => {
                const code = b.getAttribute('data-epa')?.toUpperCase();
                if (!code) return;
                const ok = await fetchObjectiveProgressApi(b, forceRefresh);
                if (!ok) errorCount += 1;
                completed += 1;
                if (onProgress) onProgress(code, completed, sortedBlocks.length);
            }));
            renderMainPageBadges();
        }
        storageSet(CACHE_STORAGE_KEY, evalCache);
        return errorCount;
    }

    function isBlockCacheFresh(block) {
        const baseCode = block.getAttribute('data-epa')?.toUpperCase();
        const proxyId = block.getAttribute('data-proxy-id') || getProxyIdFromPage();
        const dataTotal = parseInt(block.getAttribute('data-total') || '0', 10);
        const subCodes = baseCode ? getSubCodesForBase(baseCode) : [];
        if (subCodes.length === 0) return true;
        return subCodes.every((c) => {
            const cached = evalCache[`${proxyId}:${c}`];
            return cached &&
                !cached.error &&
                cached.scriptVersion === SCRIPT_VERSION &&
                typeof cached.assmtRequired === 'number' &&
                cached.dataTotal === dataTotal;
        });
    }

    async function scanConfiguredEpas(isAuto = false, forceFull = false) {
        if (isScanning) return;
        const scanBtn = document.getElementById('emep-scan-btn');
        const configuredBlocks = sortBlocksByEpaOrder(
            Array.from(document.querySelectorAll(SELECTORS.progressBlock)).filter((b) => {
                const code = b.getAttribute('data-epa')?.toUpperCase();
                const total = parseInt(b.getAttribute('data-total') || '0', 10);
                return code && getSubCodesForBase(code).length > 0 && total > 0;
            })
        );

        if (configuredBlocks.length === 0) {
            renderMainPageBadges();
            if (!isAuto && Object.keys(programRules).length === 0) {
                openRulesModal();
                return;
            }
            if (!isAuto && scanBtn) {
                scanBtn.textContent = 'No configured EPAs > 0';
                setTimeout(() => { scanBtn.textContent = '↻ Scan EPAs'; }, 2000);
            }
            return;
        }

        const blocksToScan = forceFull
            ? configuredBlocks
            : configuredBlocks.filter((b) => !isBlockCacheFresh(b));

        if (blocksToScan.length === 0) {
            markSessionAutoScanned();
            renderMainPageBadges();
            if (!isAuto && scanBtn) {
                scanBtn.textContent = '✓ Up to date';
                setTimeout(() => { scanBtn.textContent = '↻ Scan EPAs'; }, 1800);
            }
            return;
        }

        isScanning = true;
        const firstCode = blocksToScan[0].getAttribute('data-epa')?.toUpperCase() || '';
        showScanToast(firstCode, 0, blocksToScan.length);
        if (scanBtn) {
            scanBtn.disabled = true;
            scanBtn.textContent = `↻ Scanning (0/${blocksToScan.length})...`;
        }

        const scanErrors = await runBatchedBlocks(blocksToScan, (code, done, total) => {
            showScanToast(code, done, total);
            if (scanBtn) scanBtn.textContent = `↻ Scanning ${code} (${done}/${total})...`;
        }, forceFull);

        markSessionAutoScanned();
        renderMainPageBadges();
        hideScanToast();
        isScanning = false;
        if (scanBtn) {
            scanBtn.disabled = false;
            if (scanErrors > 0) {
                scanBtn.textContent = `⚠️ ${scanErrors} error(s)`;
                setTimeout(() => { scanBtn.textContent = '↻ Scan EPAs'; }, 5000);
            } else {
                scanBtn.textContent = '↻ Scan EPAs';
            }
        }
    }

    async function captureAllStandardCvs(onProgress) {
        const blocks = Array.from(document.querySelectorAll(SELECTORS.progressBlock));
        await runBatchedBlocks(blocks, onProgress);
        return blocks.length;
    }

    /**
     * =========================================================================
     * 8. VISUAL EPA RULES EDITOR MODAL (With Advanced JSON Tab)
     * =========================================================================
     */

    function sortEpaCodes(codes) {
        const stageOrder = { D: 1, F: 2, C: 3, P: 4 };
        const parseParts = (c) => {
            const m = c.match(/^([A-Z])(\d+)([A-Z]*)$/i);
            return m
                ? [stageOrder[m[1].toUpperCase()] || 9, parseInt(m[2], 10), m[3].toUpperCase()]
                : [9, 999, c];
        };
        return codes.sort((a, b) => {
            const [sa, na, xa] = parseParts(a);
            const [sb, nb, xb] = parseParts(b);
            if (sa !== sb) return sa - sb;
            if (na !== nb) return na - nb;
            return xa.localeCompare(xb);
        });
    }

    function sortRulesObject(rulesObj) {
        const sorted = {};
        sortEpaCodes(Object.keys(rulesObj || {})).forEach((k) => {
            sorted[k] = rulesObj[k];
        });
        return sorted;
    }

    function filterSplitBaseCodes(codes) {
        const hasSplit = {};
        codes.forEach((c) => {
            const m = c.match(/^([DFCP]\d{1,2})[A-Z]$/i);
            if (m) hasSplit[m[1].toUpperCase()] = true;
        });
        return codes.filter((c) => !hasSplit[c.toUpperCase()]);
    }

    function getAllPageEpaCodes() {
        const seen = {};
        Object.keys(programRules).forEach((c) => { seen[c] = true; });
        Object.keys(discoveredCvs).forEach((c) => { seen[c] = true; });
        document.querySelectorAll(SELECTORS.progressBlock).forEach((b) => {
            const code = b.getAttribute('data-epa')?.toUpperCase();
            if (code) seen[code] = true;
        });
        document.querySelectorAll('.list-set-item-title').forEach((el) => {
            const code = extractEpaCode(el.textContent);
            if (code) seen[code] = true;
        });
        return sortEpaCodes(filterSplitBaseCodes(Object.keys(seen)));
    }

    function buildDraftRuleFromDiscovered(epaCode) {
        const schema = discoveredCvs[epaCode] || [];
        let totalRequired = null;
        let minAssessors = null;
        const subrequirements = [];

        for (const row of schema) {
            if (row.className.includes('progress-requirement-minimum-assessments') || /Minimum Assessments/i.test(row.text)) {
                totalRequired = row.standardRequired;
            } else if (row.className.includes('progress-requirement-minimum-assessors') || /Minimum Assessors/i.test(row.text)) {
                minAssessors = row.standardRequired;
            } else {
                const cleanLabel = row.text
                    .replace(/^Collect\s+\d+\s+different\s+observation\(s\)\s+from\s+the\s+following\s+/i, '')
                    .replace(/\s+list:$/i, '')
                    .replace(/^\d+\s+/, '')
                    .trim();
                const safeRegex = cleanLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                subrequirements.push({
                    match: safeRegex,
                    label: cleanLabel || row.text,
                    mode: 'number',
                    required: row.standardRequired,
                    standardRequired: row.standardRequired
                });
            }
        }

        return {
            label: `${epaCode}`,
            totalRequired,
            minAssessors,
            notes: '',
            subrequirements
        };
    }

    function getBaselineForEpa(epaCode) {
        const schema = discoveredCvs[epaCode] || [];
        let total = null;
        let assessors = null;
        const subs = [];

        for (const row of schema) {
            if (row.className.includes('progress-requirement-minimum-assessments') || /Minimum Assessments/i.test(row.text)) {
                total = row.standardRequired;
            } else if (row.className.includes('progress-requirement-minimum-assessors') || /Minimum Assessors/i.test(row.text)) {
                assessors = row.standardRequired;
            } else {
                subs.push(row);
            }
        }
        return { total, assessors, subs };
    }

    function getSubBaseline(epaCode, sub) {
        if (typeof sub.standardRequired === 'number') return sub.standardRequired;
        const base = getBaselineForEpa(epaCode);
        if (!sub.match) return null;
        try {
            const re = new RegExp(sub.match, 'i');
            const hit = base.subs.find((r) => re.test(r.text));
            return hit ? hit.standardRequired : null;
        } catch (_) {
            return null;
        }
    }

    function isSubModified(epaCode, sub) {
        const mode = normalizeSubMode(sub);
        if (mode !== 'number') return true;
        const std = getSubBaseline(epaCode, sub);
        if (std === null) return true; // custom rule not in baseline
        return sub.required !== std;
    }

    function isRuleModified(epaCode, rule) {
        if (!rule) return false;
        if (rule.notes && rule.notes.trim().length > 0) return true;
        const base = getBaselineForEpa(epaCode);
        if (base.total !== null && typeof rule.totalRequired === 'number' && rule.totalRequired !== base.total) return true;
        if (base.assessors !== null && typeof rule.minAssessors === 'number' && rule.minAssessors !== base.assessors) return true;
        if (rule.minAssessorsMode === 'variety') return true;
        if (Array.isArray(rule.subrequirements)) {
            if (rule.subrequirements.some((s) => isSubModified(epaCode, s))) return true;
        }
        return false;
    }

    function openRulesModal() {
        if (document.getElementById('emep-modal-backdrop')) return;

        let workingRules = structuredClone(programRules);
        const initialRulesSnapshot = JSON.stringify(sortRulesObject(programRules));
        let workingRemoteUrl = remoteRulesetUrl || '';
        let workingRemoteAuto = Boolean(remoteAutoSync);
        let syncedFromRemote = false;

        function disconnectHostedRuleset(reasonText) {
            syncedFromRemote = false;
            if (!workingRemoteUrl && !workingRemoteAuto) return;
            workingRemoteUrl = '';
            workingRemoteAuto = false;
            const urlInput = document.getElementById('emep-remote-url-input');
            const autoChk = document.getElementById('emep-remote-auto-chk');
            const remoteStatus = document.getElementById('emep-remote-status');
            if (urlInput) urlInput.value = '';
            if (autoChk) autoChk.checked = false;
            if (remoteStatus && reasonText) {
                remoteStatus.style.color = '#92400e';
                remoteStatus.textContent = reasonText;
            }
        }
        const allCodes = getAllPageEpaCodes();
        let selectedCode = storageGet(LAST_EPA_STORAGE_KEY, null);
        let activeTab = 'json';
        let devConfirmed = Boolean(storageGet(DEV_CONFIRMED_STORAGE_KEY, false));

        const backdrop = document.createElement('div');
        backdrop.id = 'emep-modal-backdrop';
        backdrop.className = 'emep-modal-backdrop';
        backdrop.innerHTML = `
            <div class="emep-modal" role="dialog" aria-modal="true" aria-label="Program Modified EPA Rules">
                <div class="emep-modal-header">
                    <span>Program Modified EPA Rules (v1.07)</span>
                    <button type="button" class="emep-btn" id="emep-close-x">✕</button>
                </div>
                <div class="emep-modal-tabs">
                    <button type="button" class="emep-tab active" data-tab="json">Import / Export Ruleset</button>
                    <button type="button" class="emep-tab" data-tab="visual">Visual Editor (Developer)</button>
                    <button type="button" class="emep-tab" data-tab="edit-guide">How to Edit Rules</button>
                </div>
                <div class="emep-modal-body" id="emep-modal-body"></div>
                <div class="emep-modal-footer">
                    <button type="button" class="emep-btn" id="emep-reset-btn">Clear All Rules</button>
                    <div style="display:flex;gap:8px;">
                        <button type="button" class="emep-btn" id="emep-cancel-btn">Cancel</button>
                        <button type="button" class="emep-btn emep-btn-primary" id="emep-save-btn">Save Ruleset</button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(backdrop);
        const modalBody = document.getElementById('emep-modal-body');

        function renderVisualTab() {
            const rule = selectedCode ? workingRules[selectedCode] : null;
            const codeMap = {};
            allCodes.forEach((c) => { codeMap[c] = true; });
            Object.keys(workingRules).forEach((c) => { codeMap[c] = true; });
            const currentCodes = sortEpaCodes(filterSplitBaseCodes(Object.keys(codeMap)));

            let editorHtml = '';
            if (!selectedCode) {
                editorHtml = `
                    <div style="padding:24px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:6px;text-align:center;color:#64748b;">
                        Select an EPA pill above to view or edit its modified requirements.
                    </div>
                `;
            } else if (!rule) {
                const hasDiscovered = Boolean(discoveredCvs[selectedCode]?.length);
                editorHtml = `
                    <div style="padding:16px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:6px;text-align:center;">
                        <p style="margin:0 0 10px 0;">No modified rules configured for <strong>${escapeHtml(selectedCode)}</strong> yet.</p>
                        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
                            <button type="button" class="emep-btn emep-btn-primary" id="emep-load-cvs-btn">
                                ${hasDiscovered ? `Load Captured CVs for ${escapeHtml(selectedCode)}` : `Fetch Standard CVs from Elentra (${escapeHtml(selectedCode)})`}
                            </button>
                            <button type="button" class="emep-btn" id="emep-create-blank-btn">Start Blank Rule</button>
                        </div>
                    </div>
                `;
            } else {
                const subs = Array.isArray(rule.subrequirements) ? rule.subrequirements : [];
                const base = getBaselineForEpa(selectedCode);
                const totalMod = base.total !== null && typeof rule.totalRequired === 'number' && rule.totalRequired !== base.total;
                const assMod = (base.assessors !== null && typeof rule.minAssessors === 'number' && rule.minAssessors !== base.assessors) || rule.minAssessorsMode === 'variety';

                const rowsHtml = subs.map((sub, idx) => {
                    const mode = normalizeSubMode(sub);
                    const stdVal = getSubBaseline(selectedCode, sub);
                    const mod = isSubModified(selectedCode, sub);
                    const modTag = mod
                        ? `<span class="emep-mod-tag">${mode === 'waived' ? 'Removed' : mode === 'variety' ? 'Variety' : stdVal === null ? 'Custom' : `Was ${stdVal}`}</span>`
                        : '';
                    return `
                        <tr data-idx="${idx}" class="${mod ? 'emep-cv-row-modified' : ''}">
                            <td><input type="text" class="emep-input emep-sub-label" value="${escapeHtml(sub.label || '')}" style="width:100%;" placeholder="Display label"></td>
                            <td><input type="text" class="emep-input emep-sub-match" value="${escapeHtml(sub.match || '')}" style="width:100%;" placeholder="Keyword / regex"></td>
                            <td>
                                <select class="emep-select emep-sub-mode ${mode !== 'number' ? 'emep-input-modified' : ''}">
                                    <option value="number" ${mode === 'number' ? 'selected' : ''}>Require #</option>
                                    <option value="variety" ${mode === 'variety' ? 'selected' : ''}>Variety</option>
                                    <option value="waived" ${mode === 'waived' ? 'selected' : ''}>Remove (Waive)</option>
                                </select>
                            </td>
                            <td>
                                <div style="display:flex;align-items:center;">
                                    <input type="number" min="0" class="emep-input emep-input-num emep-sub-req ${mod && mode !== 'waived' ? 'emep-input-modified' : ''}"
                                        value="${typeof sub.required === 'number' ? sub.required : 1}"
                                        ${mode === 'waived' ? 'disabled' : ''}>
                                    ${modTag}
                                </div>
                            </td>
                            <td><button type="button" class="emep-btn emep-btn-danger emep-sub-del" title="Delete row">✕</button></td>
                        </tr>
                    `;
                }).join('');

                editorHtml = `
                    <div class="emep-form-row">
                        <div>
                            <label>Total Assessments: </label>
                            <input type="number" min="0" id="emep-total-req" class="emep-input emep-input-num ${totalMod ? 'emep-input-modified' : ''}"
                                value="${typeof rule.totalRequired === 'number' ? rule.totalRequired : ''}" placeholder="Std">
                            ${base.total !== null ? `<span class="emep-std-hint">(Std: ${base.total})</span>` : ''}
                        </div>
                        <div>
                            <label>Min Assessors: </label>
                            <input type="number" min="0" id="emep-min-assessors" class="emep-input emep-input-num ${assMod ? 'emep-input-modified' : ''}"
                                value="${typeof rule.minAssessors === 'number' ? rule.minAssessors : ''}" placeholder="Std">
                            ${base.assessors !== null ? `<span class="emep-std-hint">(Std: ${base.assessors})</span>` : ''}
                        </div>
                        <div>
                            <label>Assessors Mode: </label>
                            <select id="emep-assessors-mode" class="emep-select ${rule.minAssessorsMode === 'variety' ? 'emep-input-modified' : ''}">
                                <option value="number" ${rule.minAssessorsMode !== 'variety' ? 'selected' : ''}>Require #</option>
                                <option value="variety" ${rule.minAssessorsMode === 'variety' ? 'selected' : ''}>Variety</option>
                            </select>
                        </div>
                    </div>

                    <table class="emep-cv-table">
                        <thead>
                            <tr>
                                <th style="width:26%;">Requirement Label</th>
                                <th style="width:24%;">Matches Popover Text</th>
                                <th style="width:18%;">Action</th>
                                <th style="width:22%;">Min # / Baseline</th>
                                <th style="width:10%;"></th>
                            </tr>
                        </thead>
                        <tbody id="emep-cv-tbody">${rowsHtml}</tbody>
                    </table>

                    <div class="emep-form-row" style="justify-content:space-between;">
                        <div style="display:flex;gap:8px;">
                            <button type="button" class="emep-btn" id="emep-add-sub-btn">+ Add CV / Combined Rule</button>
                            <button type="button" class="emep-btn" id="emep-refresh-cvs-btn">↻ Re-fetch Standard CVs</button>
                        </div>
                        <button type="button" class="emep-btn emep-btn-danger" id="emep-delete-epa-btn">Delete ${escapeHtml(selectedCode)} Rule</button>
                    </div>

                    <div style="margin:10px 0;padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                            <label style="display:flex;align-items:center;gap:6px;margin:0;cursor:pointer;font-weight:600;font-size:12px;color:#334155;">
                                <input type="checkbox" id="emep-use-report-chk" ${rule.useReportData ? 'checked' : ''}>
                                Query /cbme/report for additional variables (e.g., Assessor Role, Basis of Observation)
                            </label>
                            ${rule.useReportData ? `<button type="button" class="emep-btn" id="emep-fetch-report-vars-btn">↻ Scan /cbme/report Variables</button>` : ''}
                        </div>
                        <div id="emep-report-vars-picker" style="margin-top:8px;"></div>
                    </div>

                    <div>
                        <label style="display:block;font-weight:600;font-size:12px;margin-bottom:4px;">
                            Program Notes / Comments (e.g., "ITERs can be used instead"):
                        </label>
                        <input type="text" id="emep-epa-notes" class="emep-input" style="width:100%;"
                            value="${escapeHtml(rule.notes || '')}" placeholder="Optional note shown in popover & tooltip">
                    </div>
                `;
            }

            modalBody.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <span style="font-weight:600;font-size:12px;color:#334155;">Select EPA (✎ = modified, ✓ = baseline):</span>
                    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                        <button type="button" class="emep-btn" id="emep-capture-all-btn" title="Scan every EPA on this page once to capture its standard CVs">↻ Capture All CVs</button>
                        <input type="text" id="emep-custom-epa-input" class="emep-input" placeholder="e.g. F5" style="width:68px;text-transform:uppercase;">
                        <button type="button" class="emep-btn" id="emep-add-custom-epa-btn">+ Add</button>
                    </div>
                </div>
                <div class="emep-epa-pills" id="emep-epa-pills"></div>
                ${editorHtml}
            `;

            const pillsContainer = modalBody.querySelector('#emep-epa-pills');
            if (pillsContainer) {
                for (let i = 0; i < currentCodes.length; i++) {
                    const code = currentCodes[i];
                    const ruleObj = workingRules[code];
                    const isCfg = Boolean(ruleObj);
                    const isMod = isCfg && isRuleModified(code, ruleObj);
                    const isAct = code === selectedCode;
                    const pill = document.createElement('button');
                    pill.type = 'button';
                    pill.className = `emep-epa-pill${isMod ? ' modified' : (isCfg ? ' configured' : '')}${isAct ? ' active' : ''}`;
                    pill.setAttribute('data-epa-code', code);
                    pill.textContent = `${isMod ? '✎ ' : (isCfg ? '✓ ' : '')}${code}`;
                    pill.style.cssText = 'display:inline-block !important;visibility:visible !important;opacity:1 !important;';
                    pill.addEventListener('click', () => {
                        syncVisualToWorking();
                        selectedCode = code;
                        storageSet(LAST_EPA_STORAGE_KEY, selectedCode);
                        renderVisualTab();
                    });
                    pillsContainer.appendChild(pill);
                }
            }

            document.getElementById('emep-add-custom-epa-btn').addEventListener('click', () => {
                const raw = document.getElementById('emep-custom-epa-input').value.trim().toUpperCase();
                if (!raw) return;
                syncVisualToWorking();
                selectedCode = raw;
                storageSet(LAST_EPA_STORAGE_KEY, selectedCode);
                if (!allCodes.includes(raw)) allCodes.push(raw);
                renderVisualTab();
            });

            document.getElementById('emep-capture-all-btn').addEventListener('click', async (e) => {
                const btn = e.target;
                btn.disabled = true;
                backdrop.style.opacity = '0.25';
                await captureAllStandardCvs((code, idx, total) => {
                    btn.textContent = `Capturing ${code} (${idx}/${total})...`;
                });
                // Auto-populate draft rules for any newly captured EPA that isn't configured yet
                Object.keys(discoveredCvs).forEach((code) => {
                    if (!workingRules[code] && discoveredCvs[code]?.length) {
                        workingRules[code] = buildDraftRuleFromDiscovered(code);
                    }
                });
                backdrop.style.opacity = '1';
                renderVisualTab();
            });

            document.getElementById('emep-load-cvs-btn')?.addEventListener('click', async (e) => {
                const btn = e.target;
                if (!discoveredCvs[selectedCode]?.length) {
                    btn.disabled = true;
                    btn.textContent = `Fetching ${selectedCode}...`;
                    await fetchPopoverForEpa(selectedCode);
                }
                workingRules[selectedCode] = buildDraftRuleFromDiscovered(selectedCode);
                renderVisualTab();
            });

            document.getElementById('emep-create-blank-btn')?.addEventListener('click', () => {
                workingRules[selectedCode] = { label: selectedCode, totalRequired: null, minAssessors: null, notes: '', subrequirements: [] };
                renderVisualTab();
            });

            document.getElementById('emep-refresh-cvs-btn')?.addEventListener('click', async (e) => {
                const btn = e.target;
                btn.disabled = true;
                btn.textContent = 'Fetching...';
                await fetchPopoverForEpa(selectedCode);
                workingRules[selectedCode] = buildDraftRuleFromDiscovered(selectedCode);
                renderVisualTab();
            });

            const reportPicker = document.getElementById('emep-report-vars-picker');
            if (reportPicker && workingRules[selectedCode]?.useReportData) {
                const baseCode = selectedCode.replace(/[A-Z]$/, '');
                const cachedSections = discoveredReportVars[selectedCode] || discoveredReportVars[baseCode] || null;
                if (!cachedSections || Object.keys(cachedSections).length === 0) {
                    const scanErr = discoveredReportVars[`__err_${selectedCode}`];
                    reportPicker.innerHTML = scanErr
                        ? `<span style="font-size:11px;color:#b91c1c;">⚠️ ${escapeHtml(scanErr)}</span>`
                        : `<span style="font-size:11px;color:#64748b;">Click "↻ Scan /cbme/report Variables" to discover all form options available for ${escapeHtml(selectedCode)} (including unobserved options).</span>`;
                } else {
                    const existingMatches = {}; (workingRules[selectedCode].subrequirements || []).forEach((s) => { existingMatches[(s.match || '').toLowerCase()] = true; });
                    let optgroupsHtml = '';
                    Object.keys(cachedSections).forEach((secName) => {
                        const opts = Object.keys(cachedSections[secName]);
                        if (opts.length > 0) {
                            optgroupsHtml += `<optgroup label="${escapeHtml(secName)}">`;
                            opts.forEach((o) => {
                                const already = existingMatches[o.toLowerCase()];
                                optgroupsHtml += `<option value="${escapeHtml(secName)}|||${escapeHtml(o)}">${escapeHtml(secName)}: ${escapeHtml(o)}${already ? ' (in table)' : ''}</option>`;
                            });
                            optgroupsHtml += `</optgroup>`;
                        }
                    });
                    if (!optgroupsHtml) {
                        reportPicker.innerHTML = `<span style="font-size:11px;color:#166534;">All discovered /cbme/report variables are already in the table.</span>`;
                    } else {
                        reportPicker.innerHTML = `
                            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                                <select id="emep-report-var-select" class="emep-select" style="flex:1;min-width:220px;">${optgroupsHtml}</select>
                                <button type="button" class="emep-btn emep-btn-primary" id="emep-add-report-var-btn">+ Add Variable</button>
                            </div>
                        `;
                        document.getElementById('emep-add-report-var-btn').addEventListener('click', () => {
                            const val = document.getElementById('emep-report-var-select').value;
                            if (!val) return;
                            const [secName, optLabel] = val.split('|||');
                            syncVisualToWorking();
                            const safeRegex = optLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                            workingRules[selectedCode].subrequirements.push({
                                label: `${optLabel} (${secName})`,
                                match: safeRegex,
                                mode: 'number',
                                required: 1
                            });
                            renderVisualTab();
                        });
                    }
                }
            }

            document.getElementById('emep-use-report-chk')?.addEventListener('change', async (e) => {
                syncVisualToWorking();
                const targetCode = selectedCode;
                workingRules[targetCode].useReportData = e.target.checked;
                if (e.target.checked) {
                    const baseCode = targetCode.replace(/[A-Z]$/, '');
                    if (!discoveredReportVars[targetCode] && !discoveredReportVars[baseCode]) {
                        const block = findProgressBlockByEpa(baseCode);
                        if (block) {
                            const rep = await discoverReportVariablesForBlock(block);
                            if (Object.keys(rep.sections).length > 0) {
                                discoveredReportVars[targetCode] = rep.sections;
                                storageSet(REPORT_VARS_STORAGE_KEY, discoveredReportVars);
                                delete discoveredReportVars[`__err_${targetCode}`];
                            } else if (rep.error) {
                                discoveredReportVars[`__err_${targetCode}`] = rep.error;
                            }
                        }
                    }
                }
                if (!document.getElementById('emep-modal-overlay') || selectedCode !== targetCode) return;
                renderVisualTab();
            });

            document.getElementById('emep-fetch-report-vars-btn')?.addEventListener('click', async (e) => {
                syncVisualToWorking();
                const targetCode = selectedCode;
                const btn = e.target;
                btn.disabled = true;
                btn.textContent = 'Scanning form & /cbme/report...';
                const baseCode = targetCode.replace(/[A-Z]$/, '');
                const block = findProgressBlockByEpa(baseCode);
                if (block) {
                    const rep = await discoverReportVariablesForBlock(block);
                    if (Object.keys(rep.sections).length > 0) {
                        discoveredReportVars[targetCode] = rep.sections;
                        storageSet(REPORT_VARS_STORAGE_KEY, discoveredReportVars);
                        delete discoveredReportVars[`__err_${targetCode}`];
                    } else if (rep.error) {
                        discoveredReportVars[`__err_${targetCode}`] = rep.error;
                    }
                } else {
                    discoveredReportVars[`__err_${targetCode}`] = `Could not find EPA "${baseCode}" on the current dashboard.`;
                }
                if (!document.getElementById('emep-modal-overlay') || selectedCode !== targetCode) return;
                renderVisualTab();
            });

            document.getElementById('emep-add-sub-btn')?.addEventListener('click', () => {
                syncVisualToWorking();
                workingRules[selectedCode].subrequirements.push({ match: '', label: 'New requirement', mode: 'number', required: 1 });
                renderVisualTab();
            });

            document.getElementById('emep-delete-epa-btn')?.addEventListener('click', () => {
                delete workingRules[selectedCode];
                renderVisualTab();
            });

            modalBody.querySelectorAll('.emep-sub-mode, .emep-sub-req, #emep-total-req, #emep-min-assessors, #emep-assessors-mode, #emep-epa-notes').forEach((el) => {
                el.addEventListener('change', (e) => {
                    if (e.target.classList.contains('emep-sub-mode') && e.target.value === 'variety') {
                        const reqInput = e.target.closest('tr')?.querySelector('.emep-sub-req');
                        if (reqInput) reqInput.value = '3';
                    }
                    if (e.target.id === 'emep-assessors-mode' && e.target.value === 'variety') {
                        const assInput = document.getElementById('emep-min-assessors');
                        if (assInput) assInput.value = '3';
                    }
                    syncVisualToWorking();
                    renderVisualTab();
                });
            });

            modalBody.querySelectorAll('.emep-sub-del').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    syncVisualToWorking();
                    const idx = parseInt(e.target.closest('tr').getAttribute('data-idx'), 10);
                    workingRules[selectedCode].subrequirements.splice(idx, 1);
                    renderVisualTab();
                });
            });
        }

        function syncVisualToWorking() {
            const rule = workingRules[selectedCode];
            if (!rule || activeTab !== 'visual') return;

            const totalVal = document.getElementById('emep-total-req')?.value;
            const minAssVal = document.getElementById('emep-min-assessors')?.value;
            if (totalVal !== undefined) rule.totalRequired = totalVal === '' ? null : parseInt(totalVal, 10);
            if (minAssVal !== undefined) rule.minAssessors = minAssVal === '' ? null : parseInt(minAssVal, 10);

            const assMode = document.getElementById('emep-assessors-mode')?.value;
            if (assMode) rule.minAssessorsMode = assMode;

            const useRepChk = document.getElementById('emep-use-report-chk');
            if (useRepChk) rule.useReportData = useRepChk.checked;

            const notesEl = document.getElementById('emep-epa-notes');
            if (notesEl) rule.notes = notesEl.value;

            if (JSON.stringify(sortRulesObject(workingRules)) !== initialRulesSnapshot) {
                disconnectHostedRuleset('Disconnected from hosted ruleset (manual edit detected).');
            }
            const rows = modalBody.querySelectorAll('#emep-cv-tbody tr');
            if (rows.length > 0 || document.getElementById('emep-cv-tbody')) {
                const prevSubs = rule.subrequirements || [];
                rule.subrequirements = Array.from(rows).map((tr, i) => ({
                    label: tr.querySelector('.emep-sub-label').value.trim(),
                    match: tr.querySelector('.emep-sub-match').value.trim(),
                    mode: tr.querySelector('.emep-sub-mode').value,
                    required: parseInt(tr.querySelector('.emep-sub-req').value || '0', 10),
                    standardRequired: prevSubs[i]?.standardRequired
                }));
            }
        }

        function renderJsonTab() {
            modalBody.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
                    <p style="margin:0;flex:1;min-width:220px;">Paste your program's JSON ruleset below (or load a <code>.json</code> file) and click <strong>Save Ruleset</strong>.</p>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        <input type="file" id="emep-import-file-input" accept=".json,application/json" style="display:none;">
                        <button type="button" class="emep-btn" id="emep-upload-json-btn">📂 Load .json</button>
                        <button type="button" class="emep-btn" id="emep-download-json-btn">⬇ Download .json</button>
                        <button type="button" class="emep-btn" id="emep-copy-json-btn">📋 Copy</button>
                    </div>
                </div>
                <textarea id="emep-rules-textarea" spellcheck="false" placeholder="Paste your program's JSON ruleset here..."></textarea>
                <div id="emep-rules-error" style="color:#dc3545;margin-top:6px;font-size:12px;"></div>
                <div style="margin-top:12px;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;">
                    <div style="font-weight:600;font-size:12px;color:#334155;margin-bottom:6px;">Hosted Ruleset URL (Optional)</div>
                    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                        <input type="url" id="emep-remote-url-input" class="emep-input" style="flex:1;min-width:220px;"
                            value="${escapeHtml(workingRemoteUrl)}" placeholder="https://.../epa-rules.json">
                        <button type="button" class="emep-btn" id="emep-sync-now-btn">↻ Sync Now</button>
                    </div>
                    <label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;color:#475569;cursor:pointer;">
                        <input type="checkbox" id="emep-remote-auto-chk" ${workingRemoteAuto ? 'checked' : ''}>
                        Automatically check this URL for updates once per session / 24 hours
                    </label>
                    <div id="emep-remote-status" style="margin-top:4px;font-size:11px;color:#64748b;"></div>
                </div>
            `;
            const ta = document.getElementById('emep-rules-textarea');
            const errEl = document.getElementById('emep-rules-error');
            const urlInput = document.getElementById('emep-remote-url-input');
            const autoChk = document.getElementById('emep-remote-auto-chk');
            const remoteStatus = document.getElementById('emep-remote-status');
            ta.value = JSON.stringify(sortRulesObject(workingRules), null, 2);

            ta.addEventListener('input', () => {
                disconnectHostedRuleset('Disconnected from hosted ruleset (manual edit detected).');
            });
            urlInput.addEventListener('input', () => { workingRemoteUrl = urlInput.value.trim(); });
            autoChk.addEventListener('change', () => { workingRemoteAuto = autoChk.checked; });

            document.getElementById('emep-sync-now-btn').addEventListener('click', async (e) => {
                const syncBtn = e.target;
                const url = urlInput.value.trim();
                if (!url) {
                    remoteStatus.style.color = '#dc3545';
                    remoteStatus.textContent = 'Enter a hosted .json URL first.';
                    return;
                }
                workingRemoteUrl = url;
                syncBtn.disabled = true;
                syncBtn.textContent = 'Syncing...';
                remoteStatus.style.color = '#475569';
                remoteStatus.textContent = 'Fetching ruleset...';
                try {
                    const fetched = await fetchHostedRuleset(url);
                    workingRules = fetched;
                    syncedFromRemote = true;
                    ta.value = JSON.stringify(workingRules, null, 2);
                    errEl.textContent = '';
                    remoteStatus.style.color = '#166534';
                    remoteStatus.textContent = `✓ Loaded ${Object.keys(fetched).length} EPA rules. Click "Save Ruleset" to apply.`;
                } catch (err) {
                    remoteStatus.style.color = '#dc3545';
                    remoteStatus.textContent = `Sync failed: ${err.message}`;
                } finally {
                    syncBtn.disabled = false;
                    syncBtn.textContent = '↻ Sync Now';
                }
            });

            document.getElementById('emep-copy-json-btn').addEventListener('click', (e) => {
                navigator.clipboard?.writeText(ta.value).then(() => {
                    e.target.textContent = '✓ Copied!';
                    setTimeout(() => { e.target.textContent = '📋 Copy'; }, 1500);
                }).catch(() => {
                    ta.select();
                    document.execCommand('copy');
                });
            });

            document.getElementById('emep-download-json-btn').addEventListener('click', () => {
                try {
                    const parsed = JSON.parse(ta.value);
                    const pretty = JSON.stringify(sortRulesObject(parsed), null, 2);
                    const blob = new Blob([pretty], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `elentra-epa-rules-course-${activeCourseId}.json`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                    errEl.textContent = '';
                } catch (err) {
                    errEl.textContent = `Cannot export invalid JSON: ${err.message}`;
                }
            });

            const fileInput = document.getElementById('emep-import-file-input');
            document.getElementById('emep-upload-json-btn').addEventListener('click', () => fileInput.click());
            fileInput.addEventListener('change', (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                    try {
                        const parsed = JSON.parse(String(reader.result || ''));
                        workingRules = sortRulesObject(parsed);
                        disconnectHostedRuleset('Disconnected from hosted ruleset (local file loaded).');
                        ta.value = JSON.stringify(workingRules, null, 2);
                        errEl.style.color = '#166534';
                        errEl.textContent = `Loaded "${file.name}". Click "Save Ruleset" to apply.`;
                    } catch (err) {
                        errEl.style.color = '#dc3545';
                        errEl.textContent = `Invalid JSON file: ${err.message}`;
                    }
                };
                reader.readAsText(file);
                fileInput.value = '';
            });
        }

        function renderDevWarning() {
            modalBody.innerHTML = `
                <div style="padding:18px;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;">
                    <h4 style="margin:0 0 8px 0;color:#92400e;">Developer Mode Warning</h4>
                    <p style="margin:0 0 10px 0;color:#78350f;">
                        The <strong>Visual Editor</strong> is intended only for users who know what they are doing and want to modify or build a program ruleset.
                        If you are reviewing residents using a provided ruleset, you do not need this tab.
                    </p>
                    <p style="margin:0 0 14px 0;color:#78350f;">
                        <strong>Recommendation:</strong> Back up your current ruleset first using <strong>Copy Ruleset</strong> on the <em>Import / Export Ruleset</em> tab before making changes.
                    </p>
                    <div style="display:flex;gap:8px;justify-content:flex-end;">
                        <button type="button" class="emep-btn" id="emep-dev-cancel-btn">Back to Import / Export</button>
                        <button type="button" class="emep-btn emep-btn-primary" id="emep-dev-confirm-btn">I Understand, Open Visual Editor</button>
                    </div>
                </div>
            `;
            document.getElementById('emep-dev-cancel-btn').addEventListener('click', () => {
                activeTab = 'json';
                backdrop.querySelectorAll('.emep-tab').forEach((b) => {
                    b.classList.toggle('active', b.getAttribute('data-tab') === 'json');
                });
                renderJsonTab();
            });
            document.getElementById('emep-dev-confirm-btn').addEventListener('click', () => {
                devConfirmed = true;
                storageSet(DEV_CONFIRMED_STORAGE_KEY, true);
                renderVisualTab();
            });
        }

        function renderEditGuideTab() {
            modalBody.innerHTML = `
                <div style="line-height:1.55;font-size:13px;color:#1e293b;">
                    <h4 style="margin:0 0 6px 0;color:#0b5ed7;">Step-by-Step: Building or Modifying a Program Ruleset</h4>
                    <p style="margin:0 0 10px 0;">
                        Use the <strong>Visual Editor (Developer)</strong> tab to create or adjust modified EPA requirements without writing JSON by hand.
                        Always back up your existing ruleset first using <strong>📋 Copy Ruleset</strong> on the <em>Import / Export Ruleset</em> tab.
                    </p>

                    <h5 style="margin:12px 0 4px 0;color:#0f172a;">Step 1: Unlock &amp; Load Baseline CVs from Elentra</h5>
                    <ol style="margin:0 0 10px 18px;padding:0;">
                        <li>Open a learner's dashboard that shows all stages (or expand the stages you need).</li>
                        <li>Switch to <strong>Visual Editor (Developer)</strong> and confirm the one-time warning.</li>
                        <li>Click <strong>↻ Capture All CVs</strong> near the top-right of the pill bar. This queries Elentra's standard requirements for every EPA on the page and populates baseline rules for any unconfigured EPA (already-configured EPAs are left untouched).</li>
                        <li>Alternatively, click any individual EPA pill (e.g., <code>C1</code> or <code>F1A</code>) and click <strong>Fetch Standard CVs from Elentra</strong> (or <strong>Start Blank Rule</strong>).</li>
                    </ol>

                    <h5 style="margin:12px 0 4px 0;color:#0f172a;">Step 2: Modify Top-Level Assessment &amp; Assessor Counts</h5>
                    <ul style="margin:0 0 10px 18px;padding:0;">
                        <li><strong>Total Assessments</strong>: Enter your program's modified minimum assessments (shown with <code>(Std: N)</code> beside it for reference). Leave blank to keep Elentra's standard count, or set to <code>0</code> if waived.</li>
                        <li><strong>Min Assessors &amp; Assessors Mode</strong>: Enter the required number of distinct assessors. Set <strong>Assessors Mode</strong> to <code>Require #</code> for a fixed count, or <code>Variety</code> to require a general variety (defaults to 3).</li>
                    </ul>

                    <h5 style="margin:12px 0 4px 0;color:#0f172a;">Step 3: Edit Contextual Variables (CVs) in the Table</h5>
                    <p style="margin:0 0 6px 0;">Each row in the table represents a Contextual Variable or sub-requirement:</p>
                    <ul style="margin:0 0 10px 18px;padding:0;">
                        <li><strong>Requirement Label</strong>: Clean display name shown inside the popover's <em>Program Modified</em> summary.</li>
                        <li><strong>Matches Popover Text</strong>: Case-insensitive keyword or regex matched against Elentra's requirement text (e.g., <code>Condition</code>, <code>direct</code>, <code>faculty supervisor</code>).</li>
                        <li><strong>Action</strong>:
                            <ul style="margin:4px 0 4px 16px;padding:0;">
                                <li><code>Require #</code> — Requires at least <strong>Min #</strong> observations/items (standard behavior with an optional lower or higher number).</li>
                                <li><code>Variety</code> — Marks the requirement complete once <strong>3 different</strong> items in that category have at least 1 observation (automatically sets <strong>Min #</strong> to <code>3</code>, which you can adjust).</li>
                                <li><code>Remove (Waive)</code> — Waives the standard requirement. Normal CVs appear crossed out as <em>Removed</em> in the popover; generated <code>Group: ...</code> rows are hidden in the popover while staying editable here.</li>
                            </ul>
                        </li>
                        <li><strong><code>Group: &lt;Category&gt;</code> Rows</strong>: Automatically generated when Elentra lists multiple individual sub-items under a category (such as <em>Age</em> or <em>Clinical Presentation</em>), combining both <em>"from the following list"</em> and <em>"specific observations"</em> into one distinct-item count. Use <code>Group: Age</code> set to <code>Variety</code> and set the individual age rows to <code>Remove (Waive)</code> when your program only requires a variety of ages.</li>
                        <li><strong>✕ (Delete Row)</strong>: Permanently removes the row from your rule (unlike <em>Remove (Waive)</em>, deleted rows won't appear as waived in the popover).</li>
                    </ul>

                    <h5 style="margin:12px 0 4px 0;color:#0f172a;">Step 4: Spot Modified Rules at a Glance</h5>
                    <ul style="margin:0 0 10px 18px;padding:0;">
                        <li><strong>EPA Pills</strong>: <span style="background:#fffbeb;border:1px solid #f59e0b;color:#92400e;padding:1px 6px;border-radius:10px;font-size:11px;font-weight:700;">✎ C2</span> = modified from Elentra's baseline; <span style="background:#f0fdf4;border:1px solid #86efac;color:#166534;padding:1px 6px;border-radius:10px;font-size:11px;font-weight:700;">✓ C1</span> = matches baseline.</li>
                        <li><strong>Row Highlights</strong>: Changed rows highlight in amber with tags like <code>Was 2</code>, <code>Removed</code>, <code>Variety</code>, or <code>Custom</code>.</li>
                    </ul>

                    <h5 style="margin:12px 0 4px 0;color:#0f172a;">Step 5: Add Extra Variables from <code>/cbme/report</code> (Optional)</h5>
                    <p style="margin:0 0 6px 0;">
                        By default, the script only evaluates variables present in the EPA's standard popover. If your program requires a variable that Elentra doesn't track on that EPA's summary plan (such as <em>Assessor Role: faculty supervisor</em> on a specific EPA):
                    </p>
                    <ol style="margin:0 0 10px 18px;padding:0;">
                        <li>Check <strong>Query /cbme/report for additional variables</strong> for that specific EPA (leave unchecked on other EPAs to keep scanning fast).</li>
                        <li>Click <strong>↻ Scan /cbme/report Variables</strong> to pull all available form options (including 0-count options not yet observed for this learner) from the program's Elentra form template.</li>
                        <li>Select the variable from the dropdown (e.g., <code>Assessor Role: faculty supervisor</code>) and click <strong>+ Add Variable</strong>, then set its <strong>Min #</strong>.</li>
                    </ol>

                    <h5 style="margin:12px 0 4px 0;color:#0f172a;">Step 6: Split EPAs (A / B / C), Notes, Saving &amp; Hosting</h5>
                    <ul style="margin:0;padding:0 0 0 18px;">
                        <li><strong>Split EPAs</strong>: EPAs with multiple parts (e.g., <code>F1A</code>/<code>F1B</code> or <code>C2A</code>/<code>C2B</code>) are configured as separate pills and automatically combined into one badge on the main dashboard.</li>
                        <li><strong>Program Notes</strong>: Add alternative completion notes (e.g., <em>"Alternative: Rotation ITERs or simulation"</em>) in the notes field; they appear in both the popover and the main-page badge tooltip.</li>
                        <li><strong>Save &amp; Auto-Scan</strong>: Click <strong>Save Ruleset</strong> (rules are automatically sorted in stage order and immediately trigger a fresh scan of the current dashboard). <strong>Clear All Rules</strong> asks for confirmation before clearing.</li>
                        <li><strong>Hosted Ruleset Auto-Disconnect</strong>: If you manually edit or clear rules, any linked <strong>Hosted Ruleset URL</strong> is automatically disconnected so your local changes won't be overwritten by auto-sync.</li>
                        <li><strong>Share or Host</strong>: On the <strong>Import / Export Ruleset</strong> tab, click <strong>📋 Copy</strong> or <strong>⬇ Download .json</strong> to share the file directly, or host the <code>.json</code> file on GitHub Raw so colleagues can link it via <strong>Hosted Ruleset URL</strong> for automatic updates.</li>
                    </ul>
                </div>
            `;
        }

        backdrop.querySelectorAll('.emep-tab').forEach((tabBtn) => {
            tabBtn.addEventListener('click', () => {
                const targetTab = tabBtn.getAttribute('data-tab');
                if (targetTab === activeTab) return;

                if (activeTab === 'visual') {
                    if (devConfirmed) syncVisualToWorking();
                } else if (activeTab === 'json') {
                    try {
                        workingRules = JSON.parse(document.getElementById('emep-rules-textarea').value);
                    } catch (err) {
                        document.getElementById('emep-rules-error').textContent = `Invalid JSON: ${err.message}`;
                        return;
                    }
                }

                activeTab = targetTab;
                backdrop.querySelectorAll('.emep-tab').forEach((b) => b.classList.remove('active'));
                tabBtn.classList.add('active');
                if (activeTab === 'visual') {
                    if (devConfirmed) renderVisualTab();
                    else renderDevWarning();
                } else if (activeTab === 'edit-guide') {
                    renderEditGuideTab();
                } else {
                    renderJsonTab();
                }
            });
        });

        const close = () => backdrop.remove();
        document.getElementById('emep-close-x').addEventListener('click', close);
        document.getElementById('emep-cancel-btn').addEventListener('click', close);
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) close();
        });

        document.getElementById('emep-reset-btn').addEventListener('click', () => {
            if (!window.confirm('Clear all modified EPA rules for this program?')) return;
            workingRules = structuredClone(DEFAULT_PROGRAM_RULES);
            disconnectHostedRuleset('Disconnected from hosted ruleset (rules cleared).');
            if (activeTab === 'visual') {
                if (devConfirmed) renderVisualTab();
                else renderDevWarning();
            } else if (activeTab === 'json') {
                renderJsonTab();
            }
        });

        document.getElementById('emep-save-btn').addEventListener('click', () => {
            if (activeTab === 'visual') {
                if (devConfirmed) syncVisualToWorking();
            } else if (activeTab === 'json') {
                try {
                    workingRules = JSON.parse(document.getElementById('emep-rules-textarea').value);
                } catch (err) {
                    document.getElementById('emep-rules-error').textContent = `Invalid JSON: ${err.message}`;
                    return;
                }
                const urlEl = document.getElementById('emep-remote-url-input');
                const autoEl = document.getElementById('emep-remote-auto-chk');
                if (urlEl) workingRemoteUrl = urlEl.value.trim();
                if (autoEl) workingRemoteAuto = autoEl.checked;
            }

            programRules = sortRulesObject(workingRules);
            if (!syncedFromRemote && JSON.stringify(programRules) !== initialRulesSnapshot) {
                workingRemoteUrl = '';
                workingRemoteAuto = false;
            }
            remoteRulesetUrl = workingRemoteUrl;
            remoteAutoSync = workingRemoteAuto;
            storageSet(RULES_STORAGE_KEY, programRules);
            storageSet(REMOTE_URL_STORAGE_KEY, remoteRulesetUrl);
            storageSet(REMOTE_AUTO_STORAGE_KEY, remoteAutoSync);
            evalCache = {};
            storageSet(CACHE_STORAGE_KEY, evalCache);
            clearSessionReportMetricsCache();
            document.querySelectorAll('.emep-panel').forEach((el) => el.remove());
            document.querySelectorAll(SELECTORS.popover).forEach(enhancePopover);
            renderMainPageBadges();
            close();
            if (Object.keys(programRules).length > 0) {
                scanConfiguredEpas(false, true);
            }
        });

        renderJsonTab();
    }

    function openGuideModal() {
        if (document.getElementById('emep-guide-backdrop')) return;

        const backdrop = document.createElement('div');
        backdrop.id = 'emep-guide-backdrop';
        backdrop.className = 'emep-modal-backdrop';
        backdrop.innerHTML = `
            <div class="emep-modal" role="dialog" aria-modal="true" aria-label="Elentra Modified EPA Tracker Guide" style="width:min(720px,94vw);">
                <div class="emep-modal-header">
                    <span>User Guide — Modified EPA Progress Tracker</span>
                    <button type="button" class="emep-btn" id="emep-guide-close-x">✕</button>
                </div>
                <div class="emep-modal-tabs">
                    <button type="button" class="emep-tab active" data-guide-tab="quick">Quick Guide</button>
                    <button type="button" class="emep-tab" data-guide-tab="details">Detailed Guide</button>
                </div>
                <div class="emep-modal-body" id="emep-guide-body" style="line-height:1.55;"></div>
                <div class="emep-modal-footer" style="justify-content:flex-end;">
                    <button type="button" class="emep-btn emep-btn-primary" id="emep-guide-close-btn">Close</button>
                </div>
            </div>
        `;

        document.body.appendChild(backdrop);
        const guideBody = document.getElementById('emep-guide-body');

        function renderQuickGuide() {
            guideBody.innerHTML = `
                <h4 style="margin:0 0 6px 0;color:#0b5ed7;">1. Importing Your Program's Ruleset (One-Time Setup)</h4>
                <ol style="margin:0 0 14px 18px;padding:0;">
                    <li>Click <strong>⚙️ EPA Rules</strong> in the bottom-right corner.</li>
                    <li><strong>Hosted URL (Recommended if provided)</strong>: Paste your program's <code>.json</code> link into <strong>Hosted Ruleset URL</strong>, click <strong>↻ Sync Now</strong>, and check <strong>Automatically check this URL for updates once per session / 24 hours</strong>.</li>
                    <li><strong>Or Manual Import</strong>: Paste the provided JSON into the text box (or click <strong>📂 Load .json</strong>).</li>
                    <li>Click <strong>Save Ruleset</strong>—your rules are saved for all residents in this program and the page scans automatically.</li>
                </ol>

                <h4 style="margin:0 0 6px 0;color:#0b5ed7;">2. Reviewing a Resident's EPAs</h4>
                <ul style="margin:0 0 14px 18px;padding:0;">
                    <li>The dashboard auto-scans once per browser session (or after 24 hours). Click <strong>↻ Scan EPAs</strong> anytime to refresh new/changed EPAs, or <strong>Shift+Click</strong> to force a full rescan.</li>
                    <li>Each stage header shows a <strong>Modified: X/Y met</strong> summary pill, and clicking any EPA's <strong>X/Y</strong> link or badge opens the <strong>Program Modified</strong> breakdown.</li>
                </ul>

                <h4 style="margin:0 0 6px 0;color:#0b5ed7;">3. Main-Page Badge &amp; Stage Colors</h4>
                <ul style="margin:0 0 14px 18px;padding:0;list-style:none;">
                    <li style="margin-bottom:4px;"><span class="emep-inline-badge emep-status-red" style="margin-left:0;cursor:default;">0/5 assmt · 0/3 CV</span> — No modified assessments or CV criteria met yet.</li>
                    <li style="margin-bottom:4px;"><span class="emep-inline-badge emep-status-blue" style="margin-left:0;cursor:default;">4/5 assmt · 2/3 CV</span> — In progress (some criteria met, not all).</li>
                    <li style="margin-bottom:4px;"><span class="emep-inline-badge emep-status-green" style="margin-left:0;cursor:default;">5/5 assmt · 3/3 CV</span> — All modified assessment and CV criteria are met.</li>
                    <li style="margin-bottom:4px;"><span class="emep-inline-badge emep-status-pending" style="margin-left:0;cursor:default;">?/5 assmt · ?/3 CV</span> — Not yet evaluated for this resident (click <strong>↻ Scan EPAs</strong> or the badge).</li>
                    <li><strong>*</strong> next to a badge means the resident's assessment count changed since the last scan—click <strong>↻ Scan EPAs</strong> to refresh.</li>
                </ul>

                <h4 style="margin:0 0 6px 0;color:#0b5ed7;">4. Popover Symbols</h4>
                <ul style="margin:0;padding:0;list-style:none;">
                    <li>✅ Requirement met</li>
                    <li>❌ Requirement not yet met</li>
                    <li>🚫 <s>Requirement</s> <em>Removed</em> — Standard requirement waived by your program</li>
                    <li><strong>Variety (X / 3+)</strong> — Distinct observations across a category (met at 3+ different items)</li>
                    <li>📝 Program note (such as ITER alternatives or special rules)</li>
                </ul>
            `;
        }

        function renderDetailedGuide() {
            guideBody.innerHTML = `
                <h4 style="margin:0 0 6px 0;color:#0b5ed7;">Overview</h4>
                <p style="margin:0 0 12px 0;">
                    This tool overlays your residency program's modified EPA completion criteria onto Elentra's standard CBME Learner Dashboard.
                    Elentra's built-in progress numbers and standard requirement popovers remain untouched—your program's modified progress appears alongside them for quick comparison.
                </p>

                <h4 style="margin:0 0 6px 0;color:#0b5ed7;">1. Importing &amp; Storing Your Program Ruleset</h4>
                <ol style="margin:0 0 12px 18px;padding:0;">
                    <li>Open any resident's CBME Learner Dashboard (<code>.../assessments/learner/cbme?proxy_id=...</code>) and click <strong>⚙️ EPA Rules</strong> in the bottom-right floating bar.</li>
                    <li><strong>Option A — Hosted Ruleset URL (Recommended for automatic updates)</strong>: Paste your program's provided <code>.json</code> URL (e.g., a GitHub Raw link) into <strong>Hosted Ruleset URL (Optional)</strong>, click <strong>↻ Sync Now</strong> to load it, and check <strong>Automatically check this URL for updates once per session / 24 hours</strong>.</li>
                    <li><strong>Option B — Copy/Paste or File Upload</strong>: Paste the JSON text directly into the box, or click <strong>📂 Load .json</strong> to select a downloaded <code>.json</code> file.</li>
                    <li>Click <strong>Save Ruleset</strong>. The script immediately runs a fresh scan of the current dashboard so badges populate right away.</li>
                    <li><strong>Per-program storage</strong>: Rules are saved locally in your browser per Elentra site and program/course (and update automatically if you switch programs in Elentra's course picker).</li>
                    <li><strong>Updating later</strong>: If you enabled Hosted Ruleset auto-sync, updates roll out automatically once per session / 24 hours. Otherwise, open <strong>⚙️ EPA Rules</strong>, paste/load the new JSON (or click <strong>↻ Sync Now</strong>), and click <strong>Save Ruleset</strong>.</li>
                </ol>

                <h4 style="margin:0 0 6px 0;color:#0b5ed7;">2. How Scanning Works (Auto-Scan vs. Manual Scan)</h4>
                <ul style="margin:0 0 12px 18px;padding:0;">
                    <li><strong>Automatic session scan</strong>: The first time you open a resident's dashboard in a browser session (or if you refresh after more than 24 hours), the script automatically scans all configured EPAs in order (<code>D</code> → <code>F</code> → <code>C</code> → <code>P</code>) in the background. A small progress bar appears in the bottom-right while scanning.</li>
                    <li><strong>Fast repeat visits</strong>: Within the same browser session, results are cached per resident so reloading or switching back to a resident displays badges immediately without re-scanning.</li>
                    <li><strong>Manual refresh (↻ Scan EPAs)</strong>: Click <strong>↻ Scan EPAs</strong> to scan any new or changed EPAs (unchanged EPAs load instantly from cache), or <strong>Shift+Click</strong> the button to force a full rescan of all EPAs.</li>
                    <li><strong>On-demand single EPA check</strong>: Clicking any grey <code>?/...</code> badge (or Elentra's <code>X/Y</code> link) opens that EPA's popover and evaluates it immediately.</li>
                </ul>

                <h4 style="margin:0 0 6px 0;color:#0b5ed7;">3. Reading the Main-Page Badges</h4>
                <ul style="margin:0 0 12px 18px;padding:0;">
                    <li><strong>Format</strong>: Badges show <code>X/Y assmt · A/B CV</code>, where <code>X/Y assmt</code> is entrusted assessments vs. your program's modified minimum, and <code>A/B CV</code> is how many modified sub-requirements (assessors, conditions, direct observations, etc.) are met. EPAs with no active CV sub-requirements show only <code>X/Y assmt</code>.</li>
                    <li><strong>Colors</strong>: <strong>Red</strong> = 0 assessments and 0 CVs met; <strong>Blue</strong> = partial progress; <strong>Green</strong> = both the modified assessment count and all modified CV criteria are met; <strong>Grey</strong> = not yet scanned.</li>
                    <li><strong>Stale indicator (<code>*</code>)</strong>: An asterisk after a badge means Elentra's total assessment count for that EPA changed since your browser cached it—click <strong>↻ Scan EPAs</strong> or open the EPA to refresh.</li>
                    <li><strong>Hover tooltips</strong>: Hovering over any badge shows a summary plus any program notes (such as eligible ITER substitutions).</li>
                    <li><strong>Stage summaries</strong>: Each stage header shows a <code>Modified: X/Y met</code> summary pill for configured EPAs in that stage.</li>
                    <li><strong>Split EPAs (A/B/C)</strong>: For multi-part EPAs (such as an EPA split into Part A and Part B), the main-page badge combines the parts together; hover over the badge for the part-by-part breakdown, or click it to view each part separately in the popover.</li>
                </ul>

                <h4 style="margin:0 0 6px 0;color:#0b5ed7;">4. Reading the Popover Summary</h4>
                <ul style="margin:0 0 12px 18px;padding:0;">
                    <li>Clicking an EPA's <code>X/Y</code> link or modified badge opens Elentra's standard popover with a blue <strong>Program Modified</strong> box pinned at the top.</li>
                    <li><strong>✅ / ❌</strong> indicates whether each modified requirement is met.</li>
                    <li><strong>🚫 <s>Requirement</s> <em>Removed</em></strong> shows standard Elentra requirements that your program has waived (these do not count against completion).</li>
                    <li><strong>Variety (X / 3+)</strong> counts distinct items observed across a category (e.g., 3 different age groups or conditions—multiple assessments of the same item count as 1).</li>
                    <li><strong>Loading spinner</strong>: For EPAs configured to check extra variables from <code>/cbme/report</code> (such as Assessor Role), a brief loading spinner appears inside the <em>Program Modified</em> box while those details load.</li>
                    <li><strong>📝 Program Notes</strong>: Reminders at the bottom of the box highlight alternative ways to satisfy the EPA (e.g., rotation ITERs, accredited courses, or promotion exceptions).</li>
                </ul>

                <h4 style="margin:0 0 6px 0;color:#0b5ed7;">5. Privacy &amp; Troubleshooting</h4>
                <ul style="margin:0;padding:0 0 0 18px;">
                    <li><strong>Privacy</strong>: Everything runs locally inside your browser using your existing Elentra login. No resident data is sent to any external server.</li>
                    <li><strong>No badges appearing?</strong> Confirm you are on a learner's main CBME dashboard URL (<code>.../assessments/learner/cbme?proxy_id=...</code>), that the correct Program/Course is selected in Elentra, and that you have pasted and saved your ruleset in <strong>⚙️ EPA Rules</strong>.</li>
                    <li><strong>Badges look outdated?</strong> Click <strong>↻ Scan EPAs</strong> to pull fresh numbers from Elentra.</li>
                </ul>
            `;
        }

        backdrop.querySelectorAll('[data-guide-tab]').forEach((tabBtn) => {
            tabBtn.addEventListener('click', () => {
                const target = tabBtn.getAttribute('data-guide-tab');
                backdrop.querySelectorAll('[data-guide-tab]').forEach((b) => b.classList.remove('active'));
                tabBtn.classList.add('active');
                if (target === 'details') renderDetailedGuide();
                else renderQuickGuide();
            });
        });

        renderQuickGuide();

        const close = () => backdrop.remove();
        document.getElementById('emep-guide-close-x').addEventListener('click', close);
        document.getElementById('emep-guide-close-btn').addEventListener('click', close);
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) close();
        });
    }

    function addFloatingControls() {
        if (document.getElementById('emep-floating-bar')) return;

        const bar = document.createElement('div');
        bar.id = 'emep-floating-bar';
        bar.className = 'emep-floating-bar';

        const guideBtn = document.createElement('button');
        guideBtn.id = 'emep-guide-btn';
        guideBtn.type = 'button';
        guideBtn.className = 'emep-floating-btn';
        guideBtn.style.background = '#475569';
        guideBtn.textContent = '📖 Guide';
        guideBtn.title = 'How to import rules and read modified EPA progress';
        guideBtn.addEventListener('click', openGuideModal);

        const scanBtn = document.createElement('button');
        scanBtn.id = 'emep-scan-btn';
        scanBtn.type = 'button';
        scanBtn.className = 'emep-floating-btn emep-floating-btn-secondary';
        scanBtn.textContent = '↻ Scan EPAs';
        scanBtn.title = 'Scan new or changed EPAs (Shift+Click to force full rescan)';
        scanBtn.addEventListener('click', (e) => scanConfiguredEpas(false, Boolean(e.shiftKey)));

        const rulesBtn = document.createElement('button');
        rulesBtn.id = 'emep-settings-btn';
        rulesBtn.type = 'button';
        rulesBtn.className = 'emep-floating-btn';
        rulesBtn.textContent = '⚙️ EPA Rules';
        rulesBtn.title = 'Configure Program Modified EPA Criteria';
        rulesBtn.addEventListener('click', openRulesModal);

        bar.appendChild(guideBtn);
        bar.appendChild(scanBtn);
        bar.appendChild(rulesBtn);
        document.body.appendChild(bar);
    }

    /**
     * =========================================================================
     * 9. INITIALIZATION & MUTATION OBSERVER
     * =========================================================================
     */
    function checkAllPopovers() {
        document.querySelectorAll(SELECTORS.popover).forEach(enhancePopover);
    }

    function getSessionScanKey() {
        return `emep_autoscan_v1_${getProxyIdFromPage()}_course_${activeCourseId}`;
    }

    function markSessionAutoScanned() {
        try {
            sessionStorage.setItem(getSessionScanKey(), String(Date.now()));
        } catch (_) { /* ignore */ }
    }

    function maybeAutoScanSession() {
        if (isScanning || Object.keys(programRules).length === 0) return;
        const hasBlocks = document.querySelectorAll(SELECTORS.progressBlock).length > 0;
        if (!hasBlocks) return;

        try {
            const lastStr = sessionStorage.getItem(getSessionScanKey());
            if (lastStr) {
                const ageMs = Date.now() - parseInt(lastStr, 10);
                if (ageMs < 24 * 60 * 60 * 1000) return;
            }
        } catch (_) { /* ignore */ }

        scanConfiguredEpas(true);
    }

    function fetchRemoteText(url) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest === 'function') {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url,
                    timeout: 10000,
                    onload: (resp) => {
                        if (resp.status >= 200 && resp.status < 300) {
                            resolve(resp.responseText);
                        } else {
                            reject(new Error(`HTTP ${resp.status}`));
                        }
                    },
                    onerror: () => reject(new Error('Network error')),
                    ontimeout: () => reject(new Error('Request timed out'))
                });
                return;
            }
            fetch(url)
                .then((r) => {
                    if (!r.ok) throw new Error(`HTTP ${r.status}`);
                    return r.text();
                })
                .then(resolve)
                .catch(reject);
        });
    }

    async function fetchHostedRuleset(url) {
        const rawText = await fetchRemoteText(url);
        const parsed = JSON.parse(rawText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Hosted JSON must be an object keyed by EPA code.');
        }
        return sortRulesObject(parsed);
    }

    function getSessionRuleSyncKey() {
        return `emep_rulesync_v1_course_${activeCourseId}`;
    }

    async function maybeAutoSyncHostedRules() {
        if (!remoteRulesetUrl || !remoteAutoSync) return;

        try {
            const lastStr = sessionStorage.getItem(getSessionRuleSyncKey());
            if (lastStr && (Date.now() - parseInt(lastStr, 10) < 24 * 60 * 60 * 1000)) {
                return;
            }
        } catch (_) { /* ignore */ }

        try {
            const fetched = await fetchHostedRuleset(remoteRulesetUrl);
            try {
                sessionStorage.setItem(getSessionRuleSyncKey(), String(Date.now()));
            } catch (_) { /* ignore */ }

            const currentJson = JSON.stringify(sortRulesObject(programRules));
            const fetchedJson = JSON.stringify(fetched);
            if (currentJson !== fetchedJson) {
                programRules = fetched;
                storageSet(RULES_STORAGE_KEY, programRules);
                evalCache = {};
                storageSet(CACHE_STORAGE_KEY, evalCache);
                clearSessionReportMetricsCache();
                document.querySelectorAll('.emep-panel').forEach((el) => el.remove());
                renderMainPageBadges();
                if (Object.keys(programRules).length > 0) {
                    scanConfiguredEpas(true, true);
                }
            }
        } catch (err) {
            console.warn('[EMEP v1.09] Hosted ruleset auto-sync failed:', err);
        }
    }

    function pruneOldCache() {
        const maxAgeMs = 90 * 24 * 60 * 60 * 1000;
        const cutoff = Date.now() - maxAgeMs;
        let changed = false;
        Object.keys(evalCache).forEach((k) => {
            const entry = evalCache[k];
            if (!entry || entry.scriptVersion !== SCRIPT_VERSION || (entry.updatedAt && entry.updatedAt < cutoff)) {
                delete evalCache[k];
                changed = true;
            }
        });
        if (changed) storageSet(CACHE_STORAGE_KEY, evalCache);
    }

    function resetCachesOnVersionUpdate() {
        const lastVer = storageGet(VERSION_STORAGE_KEY, null);
        if (lastVer === SCRIPT_VERSION) return;

        evalCache = {};
        storageSet(CACHE_STORAGE_KEY, evalCache);
        clearSessionReportMetricsCache();
        try {
            const toRemove = [];
            for (let i = 0; i < sessionStorage.length; i++) {
                const k = sessionStorage.key(i);
                if (k && k.startsWith('emep_autoscan_v1_')) toRemove.push(k);
            }
            toRemove.forEach((k) => sessionStorage.removeItem(k));
        } catch (_) { /* ignore */ }
        storageSet(VERSION_STORAGE_KEY, SCRIPT_VERSION);
    }

    function init() {
        syncScopeForCourse(true);
        resetCachesOnVersionUpdate();
        programRules = sortRulesObject(programRules);
        injectStyles();
        addFloatingControls();
        renderMainPageBadges();

        if (typeof GM_registerMenuCommand === 'function') {
            GM_registerMenuCommand('Configure Modified EPA Rules', openRulesModal);
            GM_registerMenuCommand('Scan Configured EPAs (Changed/New)', () => scanConfiguredEpas(false, false));
            GM_registerMenuCommand('Force Full Rescan (All EPAs)', () => scanConfiguredEpas(false, true));
        }

        checkAllPopovers();
        maybeAutoScanSession();
        maybeAutoSyncHostedRules();

        const observer = new MutationObserver((mutations) => {
            let shouldCheckPopovers = false;
            let shouldRenderBadges = false;

            for (const mutation of mutations) {
                if (mutation.target instanceof HTMLElement &&
                    mutation.target.closest(SELECTORS.popover)) {
                    shouldCheckPopovers = true;
                }
                for (const node of mutation.addedNodes) {
                    if (!(node instanceof HTMLElement)) continue;
                    if (node.matches?.(SELECTORS.popover) || node.querySelector?.(SELECTORS.popover)) {
                        shouldCheckPopovers = true;
                    }
                    if (node.matches?.(SELECTORS.progressBlock) || node.querySelector?.(SELECTORS.progressBlock)) {
                        shouldRenderBadges = true;
                    }
                }
            }

            if (shouldCheckPopovers) checkAllPopovers();
            if (shouldRenderBadges) {
                syncScopeForCourse(false);
                renderMainPageBadges();
                maybeAutoScanSession();
            }
        });

        observer.observe(document.body, { childList: true, subtree: true });

        document.addEventListener('change', (e) => {
            if (e.target && e.target.id === 'cbme-course-picker') {
                if (syncScopeForCourse(false)) {
                    programRules = sortRulesObject(programRules);
                    renderMainPageBadges();
                    maybeAutoScanSession();
                    maybeAutoSyncHostedRules();
                }
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
