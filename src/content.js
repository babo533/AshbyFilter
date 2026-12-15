(() => {
  const boardPattern = /^\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i;
  const jobPattern = /^\/([a-z0-9][a-z0-9._-]{0,99})\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/application)?\/?$/i;
  const storageKeys = {
    profiles: 'ashbyFilterProfiles',
    legacyProfile: 'ashbyFilterProfile',
    limit: 'ashbyFilterMaxYears',
    hideUnlisted: 'ashbyFilterHideUnlisted',
    showDetail: 'ashbyFilterShowDetail',
    sortMode: 'ashbyFilterSortMode',
    matchedOnly: 'ashbyFilterMatchedOnly',
    triage: 'ashbyFilterTriage',
  };
  const hiddenClass = 'ashbyfilter-hidden';
  const overRowClass = 'ashbyfilter-row-over';
  const appliedRowClass = 'ashbyfilter-row-applied';
  const rowHostClass = 'ashbyfilter-row-host';
  const sortedListClass = 'ashbyfilter-sorted-list';
  const badgeClass = 'ashbyfilter-badge';
  const matchBadgeClass = 'ashbyfilter-match-badge';
  const titleHostClass = 'ashbyfilter-title-host';
  const darkRootClass = 'ashbyfilter-theme-dark';
  const maxYears = 99;
  const presets = [null, 0, 2, 5, 8];

  let route = null;
  let routeKey = '';
  let pageState = 'loading';
  let jobs = new Map();
  let hasProfile = false;
  let profileSummary = null;
  let profilesSummary = null;
  let triageMap = {};
  let limit = null;
  let hideUnlisted = false;
  let showDetail = true;
  let sortMode = 'board';
  let matchedOnly = false;
  let triageFilter = 'active'; // 'active' | 'saved' | 'applied' | 'dismissed'
  let shortlistCollapsed = window.innerWidth <= 560;
  let shortlistExpandedCount = 4;
  let mobileFiltersOpen = false;
  let searchQuery = '';
  let showAll = false;
  let queued = false;
  let requestNumber = 0;
  let lastTouchTime = 0;
  let markedViewedKey = '';
  let detailUndoState = null;
  let detailUndoTimer = null;
  let toastTimer = null;

  let ui;
  let detailCard;
  let popover;
  let dropdown;
  let toast;
  let activeBadge = null;
  let openDropdownKind = null; // 'profile' | 'yoe' | 'triage' | null

  const annotated = new Map();
  const hiddenSectionEls = new Set();
  const sortedListEls = new Set();
  const sortedChildEls = new Set();

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function setText(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }

  function validLimit(value) {
    return Number.isInteger(value) && value >= 0 && value <= maxYears ? value : null;
  }

  function clampLimitInput(raw) {
    if (raw === '') return null;
    const num = Number(raw);
    if (!Number.isFinite(num)) return null;
    return Math.max(0, Math.min(maxYears, Math.trunc(num)));
  }

  function triageKeyFor(board, jobId) {
    return String(board || '').toLowerCase() + ':' + String(jobId || '').toLowerCase();
  }

  function parseRoute(pathname) {
    const b = pathname.match(boardPattern);
    if (b) return { kind: 'board', board: b[1], jobId: null, key: 'board:' + b[1].toLowerCase() };
    const j = pathname.match(jobPattern);
    if (j) return { kind: 'job', board: j[1], jobId: j[2].toLowerCase(), key: 'job:' + j[1].toLowerCase() + ':' + j[2].toLowerCase() };
    return null;
  }

  function detectDarkTheme() {
    const candidates = [
      document.querySelector('main'),
      document.querySelector('#root'),
      document.body,
      document.documentElement,
    ];
    for (const el of candidates) {
      if (!el) continue;
      const bg = getComputedStyle(el).backgroundColor;
      const match = bg && bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
      if (!match) continue;
      const alpha = match[4] === undefined ? 1 : Number(match[4]);
      if (alpha < 0.15) continue;
      const luminance = (0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3])) / 255;
      return luminance < 0.35;
    }
    return false;
  }

  function syncThemeClasses() {
    const dark = detectDarkTheme();
    document.documentElement.classList.toggle(darkRootClass, dark);
    ui?.panel.classList.toggle('ashbyfilter-dark', dark);
    detailCard?.card.classList.toggle('ashbyfilter-dark', dark);
    popover?.root.classList.toggle('ashbyfilter-dark', dark);
    dropdown?.root.classList.toggle('ashbyfilter-dark', dark);
    toast?.root.classList.toggle('ashbyfilter-dark', dark);
  }

  function openProfileStudio(tab = null) {
    chrome.runtime.sendMessage({ type: 'ashbyfilter:open-profile', tab }).catch(() => {});
  }

  function setLimitValue(nextLimit) {
    const clean = validLimit(nextLimit);
    limit = clean;
    showAll = false;
    chrome.runtime.sendMessage({ type: 'ashbyfilter:set-limit', limit: clean }).catch(() => {
      if (clean === null) chrome.storage.local.remove(storageKeys.limit).catch(() => {});
      else chrome.storage.local.set({ [storageKeys.limit]: clean }).catch(() => {});
    });
    schedule();
  }

  function persistHideUnlisted(value) {
    hideUnlisted = Boolean(value);
    showAll = false;
    chrome.storage.local.set({ [storageKeys.hideUnlisted]: hideUnlisted }).catch(() => {});
    schedule();
  }

  function persistSortMode(value) {
    sortMode = value === 'match' ? 'match' : 'board';
    chrome.storage.local.set({ [storageKeys.sortMode]: sortMode }).catch(() => {});
    schedule();
  }

  function persistMatchedOnly(value) {
    matchedOnly = Boolean(value);
    showAll = false;
    chrome.storage.local.set({ [storageKeys.matchedOnly]: matchedOnly }).catch(() => {});
    schedule();
  }

  function ensureToast() {
    if (toast && toast.root.isConnected) return toast;
    const root = element('div', 'ashbyfilter-toast');
    root.setAttribute('role', 'status');
    root.hidden = true;
    const msg = element('span', 'ashbyfilter-toast-msg');
    const undoBtn = element('button', 'ashbyfilter-toast-undo', 'Undo');
    undoBtn.type = 'button';
    root.append(msg, undoBtn);
    document.body.append(root);
    toast = { root, msg, undoBtn, onUndo: null };
    undoBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      const fn = toast.onUndo;
      hideToast();
      if (fn) fn();
    });
    return toast;
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toastTimer = null;
    if (toast) {
      toast.root.hidden = true;
      toast.onUndo = null;
    }
  }

  function showToast(message, onUndo = null) {
    const t = ensureToast();
    setText(t.msg, message);
    t.onUndo = onUndo;
    t.undoBtn.hidden = !onUndo;
    t.root.hidden = false;
    syncThemeClasses();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 4200);
  }

  function sendTriageUpdate(jobId, nextStatus, meta = {}, { markViewed = false, showUndo = false, prevStatus = null } = {}) {
    if (!route) return;
    const key = triageKeyFor(route.board, jobId);
    const now = new Date().toISOString();

    // Optimistic local state update for zero-latency UI response
    const prev = triageMap[key];
    if (nextStatus === null && !prev?.viewedAt && !markViewed) {
      delete triageMap[key];
    } else {
      triageMap = {
        ...triageMap,
        [key]: {
          ...(prev || {}),
          status: nextStatus === undefined ? prev?.status ?? null : nextStatus,
          viewedAt: markViewed ? prev?.viewedAt || now : prev?.viewedAt || null,
          updatedAt: now,
          meta: { ...(prev?.meta || {}), ...meta },
        },
      };
    }
    schedule();

    const payload = { type: 'ashbyfilter:set-triage', jobId, meta };
    if (nextStatus !== undefined) payload.status = nextStatus;
    if (markViewed) payload.markViewed = true;
    chrome.runtime.sendMessage(payload).catch(() => {});

    if (showUndo && nextStatus === 'dismissed') {
      const cleanT = meta.title ? (meta.title.length > 32 ? meta.title.slice(0, 32).trim() + '…' : meta.title) : '';
      const titleLabel = cleanT ? `"${cleanT}"` : 'role';
      showToast('Passed on ' + titleLabel, () => {
        sendTriageUpdate(jobId, prevStatus, meta);
      });
    }
  }

  function formatRange(job) {
    if (job.upperBoundOnly && job.maximum !== null) return '≤' + job.maximum;
    let range = String(job.minimum);
    if (job.maximum !== null) {
      range += '–' + job.maximum + (job.openEnded ? '+' : '');
    } else if (job.openEnded) {
      range += '+';
    }
    return range;
  }

  function badgeInfo(job) {
    if (!job) {
      return {
        text: 'Exp unavailable',
        variant: 'unlisted',
        verdict: 'Could not match this role to the board feed',
        details: [],
        aboveLimit: false,
      };
    }
    if (job.kind === 'unspecified') {
      return {
        text: 'No years listed',
        variant: 'unlisted',
        verdict: 'No years requirement listed · Kept visible',
        details: [],
        aboveLimit: false,
      };
    }
    if (job.kind === 'review') {
      const reason = job.reviewReason || 'Complex wording';
      const evidence = job.evidenceList?.length ? job.evidenceList : (job.evidence ? [job.evidence] : []);
      return {
        text: 'Review yrs',
        variant: 'review',
        verdict: 'Worth a quick look (' + reason + ') · Kept visible',
        details: evidence.length ? evidence : ['Multiple levels or alternative qualifications detected.'],
        aboveLimit: false,
      };
    }

    const range = formatRange(job);
    const evidence = job.evidenceList?.length ? job.evidenceList : (job.evidence ? [job.evidence] : []);

    if (job.kind === 'preferred') {
      return {
        text: range + ' yrs pref.',
        variant: 'preferred',
        verdict: 'Preferred: ' + range + ' years · Kept visible',
        details: evidence,
        aboveLimit: false,
      };
    }

    if (job.kind === 'seniority') {
      const label = job.seniorityLabel || 'Senior';
      const aboveLimit = Boolean(job.filterable && limit !== null && job.minimum > limit);
      let variant = 'neutral';
      let verdict = label + ' role (~' + job.minimum + '+ yrs inferred)';
      if (limit !== null) {
        if (aboveLimit) {
          variant = 'over';
          verdict += ' · Above your ' + limit + '-yr cap';
        } else {
          variant = 'match';
          verdict += ' · Fits your ' + limit + '-yr cap';
        }
      }
      return {
        text: label + ' (~' + job.minimum + '+ yrs)',
        variant,
        verdict,
        details: evidence,
        aboveLimit,
      };
    }

    if (job.upperBoundOnly) {
      return {
        text: range + ' yrs',
        variant: 'match',
        verdict: 'Early-career role (' + range + ' years) · Fits any cap',
        details: evidence,
        aboveLimit: false,
      };
    }

    const aboveLimit = Boolean(job.filterable && limit !== null && job.minimum > limit);
    let variant = 'neutral';
    let verdict = (job.filterable ? 'Required: ' : 'Mentioned: ') + range + ' years';
    if (limit !== null) {
      if (aboveLimit) {
        variant = 'over';
        verdict += ' · Above your ' + limit + '-yr cap';
      } else if (job.filterable) {
        variant = 'match';
        verdict += ' · Fits your ' + limit + '-yr cap';
      } else {
        verdict += ' · Kept visible (not stated as a strict minimum)';
      }
    } else if (!job.filterable) {
      verdict += ' · Kept visible (not stated as a strict minimum)';
    }
    return {
      text: range + ' yrs',
      variant,
      verdict,
      details: evidence,
      aboveLimit,
    };
  }

  function matchBadgeInfo(match) {
    if (!match) return null;
    const score = match.score || 0;
    const jdCount = match.jdKeywordCount || 0;
    const jdMatched = typeof match.jdMatchedCount === 'number' ? match.jdMatchedCount : score;

    let tier = 'none';
    if (score >= 4 || (score >= 3 && jdCount >= 4 && match.jdCoveragePct >= 50)) {
      tier = 'strong';
    } else if (score >= 2) {
      tier = 'good';
    } else if (score === 1) {
      tier = 'low';
    }

    const text = score === 1 ? '1 skill' : score + ' skills';
    const profileLabel = profileSummary?.name ? ' · ' + profileSummary.name : '';
    const verdict = jdCount > 0
      ? jdMatched + ' of ' + jdCount + ' skills match' + profileLabel
      : (score === 1 ? '1 skill matches' : score + ' skills match') + profileLabel;

    return { text, tier, verdict, match };
  }

  /* Popover */
  function ensurePopover() {
    if (popover && popover.root.isConnected) return popover;
    const root = element('div', 'ashbyfilter-popover');
    root.id = 'ashbyfilter-popover';
    root.setAttribute('role', 'tooltip');
    root.hidden = true;
    const header = element('div', 'ashbyfilter-popover-header');
    const body = element('div', 'ashbyfilter-popover-body');
    root.append(header, body);
    document.body.append(root);
    popover = { root, header, body };
    return popover;
  }

  function positionFloating(anchorEl, floatingEl, { clampToPanel = false } = {}) {
    floatingEl.style.top = '0px';
    floatingEl.style.left = '0px';
    const rect = anchorEl.getBoundingClientRect();
    const fRect = floatingEl.getBoundingClientRect();
    const pad = 12;
    let top = rect.bottom + 8;
    if (top + fRect.height > window.innerHeight - pad) {
      top = rect.top - fRect.height - 8;
    }
    top = Math.max(pad, Math.min(top, window.innerHeight - fRect.height - pad));

    let minLeft = pad;
    let maxRight = window.innerWidth - pad;
    if (clampToPanel) {
      const panel = anchorEl.closest('.ashbyfilter-panel');
      if (panel) {
        const panelRect = panel.getBoundingClientRect();
        minLeft = Math.max(8, panelRect.left);
        maxRight = Math.min(window.innerWidth - pad, panelRect.right - 14);
      }
    }

    const minLeftPx = Math.ceil(minLeft);
    const maxLeftPx = Math.floor(maxRight - fRect.width);
    let left = Math.round(rect.left);
    if (left > maxLeftPx) {
      left = maxLeftPx;
    }
    left = Math.max(minLeftPx, left);
    floatingEl.style.top = Math.round(top) + 'px';
    floatingEl.style.left = left + 'px';
  }

  function positionDropdown(anchorEl, dropdownEl) {
    positionFloating(anchorEl, dropdownEl, { clampToPanel: true });
  }

  function showPopoverForBadge(badge, info) {
    const p = ensurePopover();
    activeBadge = badge;
    setText(p.header, info.verdict);
    p.body.replaceChildren();
    for (const quote of info.details.slice(0, 3)) {
      p.body.append(element('p', 'ashbyfilter-popover-quote', quote));
    }
    p.root.hidden = false;
    syncThemeClasses();
    positionFloating(badge, p.root);
  }

  function showMatchPopoverForBadge(badge, mInfo) {
    const p = ensurePopover();
    activeBadge = badge;
    setText(p.header, mInfo.verdict);
    p.body.replaceChildren();

    const { matchedSkills, matchedProjects, missingKeywords } = mInfo.match;
    if (matchedSkills.length) {
      const sec = element('div', 'ashbyfilter-pop-section');
      sec.append(element('span', 'ashbyfilter-pop-label', 'Matches your track'));
      const chips = element('div', 'ashbyfilter-pop-chips');
      for (const s of matchedSkills.slice(0, 8)) {
        chips.append(element('span', 'ashbyfilter-pop-chip ashbyfilter-pop-chip--skill', s));
      }
      sec.append(chips);
      p.body.append(sec);
    }

    if (matchedProjects.length) {
      const sec = element('div', 'ashbyfilter-pop-section');
      sec.append(element('span', 'ashbyfilter-pop-label', 'Matched projects'));
      const chips = element('div', 'ashbyfilter-pop-chips');
      for (const proj of matchedProjects.slice(0, 6)) {
        chips.append(element('span', 'ashbyfilter-pop-chip ashbyfilter-pop-chip--project', proj));
      }
      sec.append(chips);
      p.body.append(sec);
    }

    if (missingKeywords.length) {
      const sec = element('div', 'ashbyfilter-pop-section');
      sec.append(element('span', 'ashbyfilter-pop-label', 'Also in this role'));
      const chips = element('div', 'ashbyfilter-pop-chips');
      for (const missing of missingKeywords.slice(0, 4)) {
        chips.append(element('span', 'ashbyfilter-pop-chip ashbyfilter-pop-chip--missing', missing));
      }
      sec.append(chips);
      p.body.append(sec);
    }

    if (missingKeywords.length) {
      p.body.append(element('p', 'ashbyfilter-pop-hint', 'Open this role to add skills in one tap.'));
    }

    p.root.hidden = false;
    syncThemeClasses();
    positionFloating(badge, p.root);
  }

  function hidePopover() {
    activeBadge = null;
    if (popover) popover.root.hidden = true;
  }

  /* Anchored Dropdown Menu (Unified YOE / Profile Switcher / Triage Filter) */
  function ensureDropdown() {
    if (dropdown && dropdown.root.isConnected) return dropdown;
    const root = element('div', 'ashbyfilter-dropdown');
    root.hidden = true;
    document.body.append(root);
    dropdown = { root };
    return dropdown;
  }

  function closeDropdown() {
    openDropdownKind = null;
    if (dropdown) dropdown.root.hidden = true;
  }

  function openYoeDropdown(anchorBtn) {
    if (openDropdownKind === 'yoe') {
      closeDropdown();
      return;
    }
    const dd = ensureDropdown();
    openDropdownKind = 'yoe';
    dd.root.replaceChildren();

    dd.root.append(element('div', 'ashbyfilter-dd-title', 'Experience cap'));

    const inputRow = element('div', 'ashbyfilter-dd-input-row');
    const box = element('div', 'ashbyfilter-dd-input-box');
    const input = element('input', 'ashbyfilter-input');
    input.type = 'number';
    input.min = '0';
    input.max = String(maxYears);
    input.step = '1';
    input.placeholder = 'Any';
    input.value = limit ?? '';
    input.setAttribute('aria-label', 'Maximum required years of experience');

    const clearBtn = element('button', 'ashbyfilter-clear-btn', '×');
    clearBtn.type = 'button';
    clearBtn.hidden = limit === null;
    clearBtn.setAttribute('aria-label', 'Clear experience cap');

    box.append(input, clearBtn);

    const seg = element('div', 'ashbyfilter-segmented');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Experience presets');
    const presetEls = new Map();
    for (const val of presets) {
      const btn = element('button', 'ashbyfilter-seg-btn', val === null ? 'Any' : String(val));
      btn.type = 'button';
      btn.classList.toggle('is-active', val === limit);
      btn.addEventListener('click', event => {
        if (!event.isTrusted) return;
        setLimitValue(val);
        input.value = val ?? '';
        clearBtn.hidden = val === null;
        for (const [k, b] of presetEls) b.classList.toggle('is-active', k === val);
      });
      presetEls.set(val, btn);
      seg.append(btn);
    }

    input.addEventListener('input', event => {
      if (!event.isTrusted) return;
      const raw = input.value.trim();
      const parsed = clampLimitInput(raw);
      if (raw !== '' && parsed === null) return;
      setLimitValue(parsed);
      clearBtn.hidden = parsed === null;
      for (const [k, b] of presetEls) b.classList.toggle('is-active', k === parsed);
    });
    input.addEventListener('change', event => {
      if (!event.isTrusted) return;
      const parsed = clampLimitInput(input.value.trim());
      setLimitValue(parsed);
      input.value = parsed ?? '';
      clearBtn.hidden = parsed === null;
      for (const [k, b] of presetEls) b.classList.toggle('is-active', k === parsed);
    });
    clearBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      setLimitValue(null);
      input.value = '';
      clearBtn.hidden = true;
      for (const [k, b] of presetEls) b.classList.toggle('is-active', k === null);
      input.focus();
    });

    inputRow.append(box, seg);
    dd.root.append(inputRow, element('div', 'ashbyfilter-dd-divider'));

    const toggleLabel = element('label', 'ashbyfilter-dd-toggle');
    const toggleText = element('span', '', 'Hide roles without years listed');
    const toggleCheck = element('input');
    toggleCheck.type = 'checkbox';
    toggleCheck.checked = hideUnlisted;
    toggleCheck.addEventListener('change', () => persistHideUnlisted(toggleCheck.checked));
    toggleLabel.append(toggleText, toggleCheck);
    dd.root.append(toggleLabel);

    dd.root.hidden = false;
    syncThemeClasses();
    positionDropdown(anchorBtn, dd.root);
    input.focus();
  }

  function openProfileDropdown(anchorBtn) {
    if (!profilesSummary?.profiles?.length) {
      openProfileStudio('profiles');
      return;
    }
    if (openDropdownKind === 'profile') {
      closeDropdown();
      return;
    }
    const dd = ensureDropdown();
    openDropdownKind = 'profile';
    dd.root.replaceChildren();

    dd.root.append(element('div', 'ashbyfilter-dd-title', 'Switch your track'));
    const list = element('div', 'ashbyfilter-dd-list');

    for (const prof of profilesSummary.profiles) {
      const btn = element('button', 'ashbyfilter-dd-item');
      btn.type = 'button';
      const isCurrent = prof.id === profilesSummary.activeProfileId;
      btn.classList.toggle('is-active', isCurrent);
      const nameSpan = element('span', '', (isCurrent ? '● ' : '') + prof.name);
      const yoeNote = prof.maxYears === null ? 'Any exp' : 'Under ' + prof.maxYears + ' yrs';
      const skillsLabel = prof.totalTags === 1 ? '1 skill' : prof.totalTags + ' skills';
      const meta = element('span', 'ashbyfilter-dd-meta', skillsLabel + ' · ' + yoeNote);
      btn.append(nameSpan, meta);
      btn.addEventListener('click', event => {
        if (!event.isTrusted) return;
        closeDropdown();
        if (isCurrent) return;
        chrome.runtime
          .sendMessage({ type: 'ashbyfilter:switch-profile', profileId: prof.id })
          .then(res => {
            if (res?.ok) {
              limit = validLimit(prof.maxYears);
              void loadRoute();
            }
          })
          .catch(() => {});
      });
      list.append(btn);
    }

    dd.root.append(list, element('div', 'ashbyfilter-dd-divider'));
    const manageBtn = element('button', 'ashbyfilter-dd-footer-btn', 'Manage tracks & resume →');
    manageBtn.type = 'button';
    manageBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      closeDropdown();
      openProfileStudio('profiles');
    });
    dd.root.append(manageBtn);

    dd.root.hidden = false;
    syncThemeClasses();
    positionDropdown(anchorBtn, dd.root);
  }

  function openTriageDropdown(anchorBtn, boardCounts) {
    if (openDropdownKind === 'triage') {
      closeDropdown();
      return;
    }
    const dd = ensureDropdown();
    openDropdownKind = 'triage';
    dd.root.replaceChildren();

    dd.root.append(element('div', 'ashbyfilter-dd-title', 'Show roles'));
    const list = element('div', 'ashbyfilter-dd-list');
    const options = [
      { key: 'active', label: 'All active roles', meta: 'Hides passed' },
      { key: 'saved', label: '★ Saved', meta: String(boardCounts.saved) },
      { key: 'applied', label: '✓ Applied', meta: String(boardCounts.applied) },
      { key: 'dismissed', label: 'Passed', meta: String(boardCounts.dismissed) },
    ];
    for (const opt of options) {
      const btn = element('button', 'ashbyfilter-dd-item');
      btn.type = 'button';
      btn.classList.toggle('is-active', triageFilter === opt.key);
      btn.append(element('span', '', opt.label), element('span', 'ashbyfilter-dd-meta', opt.meta));
      btn.addEventListener('click', event => {
        if (!event.isTrusted) return;
        triageFilter = opt.key;
        showAll = false;
        closeDropdown();
        schedule();
      });
      list.append(btn);
    }

    dd.root.append(list, element('div', 'ashbyfilter-dd-divider'));
    const studioBtn = element('button', 'ashbyfilter-dd-footer-btn', 'Open your shortlist →');
    studioBtn.type = 'button';
    studioBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      closeDropdown();
      openProfileStudio('saved');
    });
    dd.root.append(studioBtn);

    dd.root.hidden = false;
    syncThemeClasses();
    positionDropdown(anchorBtn, dd.root);
  }

  function makeControls() {
    const panel = element('section', 'ashbyfilter-panel');
    panel.setAttribute('aria-label', 'AshbyFilter job filtering controls');

    // Row 1: Brand + Profile Switcher | Sort + Studio + Mobile Filters Toggle
    const topRow = element('div', 'ashbyfilter-top-row');
    const brandGroup = element('div', 'ashbyfilter-brand-group');
    const dot = element('span', 'ashbyfilter-brand-dot');
    dot.setAttribute('aria-hidden', 'true');
    const title = element('strong', 'ashbyfilter-name', 'AshbyFilter');
    const profileBtn = element('button', 'ashbyfilter-pill-btn ashbyfilter-pill-btn--accent', 'Add resume →');
    profileBtn.type = 'button';
    profileBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      if (hasProfile || (profilesSummary?.profiles?.length ?? 0) > 1) {
        openProfileDropdown(profileBtn);
      } else {
        openProfileStudio('profiles');
      }
    });
    brandGroup.append(dot, title, profileBtn);

    const topActions = element('div', 'ashbyfilter-top-actions');
    const sortGroup = element('div', 'ashbyfilter-segmented');
    sortGroup.setAttribute('role', 'group');
    sortGroup.setAttribute('aria-label', 'Role sort order');
    const sortBoardBtn = element('button', 'ashbyfilter-seg-btn is-active', 'Board');
    sortBoardBtn.type = 'button';
    sortBoardBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      persistSortMode('board');
    });
    const sortMatchBtn = element('button', 'ashbyfilter-seg-btn', 'Best match');
    sortMatchBtn.type = 'button';
    sortMatchBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      persistSortMode('match');
    });
    sortGroup.append(sortBoardBtn, sortMatchBtn);

    const studioBtn = element('button', 'ashbyfilter-studio-link', 'Studio ↗');
    studioBtn.type = 'button';
    studioBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      openProfileStudio(hasProfile ? 'matches' : 'profiles');
    });

    const mobileFiltersBtn = element('button', 'ashbyfilter-pill-btn ashbyfilter-mobile-filters-btn', 'Filters ▾');
    mobileFiltersBtn.type = 'button';
    mobileFiltersBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      mobileFiltersOpen = !mobileFiltersOpen;
      schedule();
    });

    topActions.append(sortGroup, studioBtn, mobileFiltersBtn);
    topRow.append(brandGroup, topActions);

    // Row 2: Search + Unified YOE Popover Pill + Matched Only + Triage Filter + Retry
    const controls = element('div', 'ashbyfilter-controls');
    const searchWrap = element('div', 'ashbyfilter-search-wrap');
    const searchInput = element('input', 'ashbyfilter-search-input');
    searchInput.type = 'text';
    searchInput.setAttribute('role', 'searchbox');
    searchInput.placeholder = 'Search role, team, city…';
    searchInput.setAttribute('aria-label', 'Filter listed roles by keyword');
    const clearSearchBtn = element('button', 'ashbyfilter-clear-btn', '×');
    clearSearchBtn.type = 'button';
    clearSearchBtn.setAttribute('aria-label', 'Clear keyword filter');
    clearSearchBtn.hidden = true;
    searchWrap.append(searchInput, clearSearchBtn);

    const yoeBtn = element('button', 'ashbyfilter-pill-btn', 'Any exp ▾');
    yoeBtn.type = 'button';
    yoeBtn.setAttribute('aria-haspopup', 'dialog');
    yoeBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      openYoeDropdown(yoeBtn);
    });

    const matchedBtn = element('button', 'ashbyfilter-pill-btn', 'Matched');
    matchedBtn.type = 'button';
    matchedBtn.setAttribute('aria-pressed', 'false');
    matchedBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      persistMatchedOnly(!matchedOnly);
    });

    const triageBtn = element('button', 'ashbyfilter-pill-btn', 'Saved ▾');
    triageBtn.type = 'button';
    triageBtn.setAttribute('aria-haspopup', 'menu');
    triageBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      openTriageDropdown(triageBtn, ui.boardTriageCounts || { saved: 0, applied: 0, dismissed: 0 });
    });

    const retry = element('button', 'ashbyfilter-pill-btn ashbyfilter-pill-btn--primary', 'Retry');
    retry.type = 'button';
    retry.hidden = true;

    controls.append(searchWrap, yoeBtn, matchedBtn, triageBtn, retry);

    // Progress Track & Quiet Typographic Telemetry
    const progressWrap = element('div', 'ashbyfilter-progress-wrap');
    const progressTrack = element('div', 'ashbyfilter-progress-track');
    const progressFill = element('div', 'ashbyfilter-progress-fill');
    progressTrack.append(progressFill);

    const statusRow = element('div', 'ashbyfilter-status-row');
    const status = element('p', 'ashbyfilter-status');
    status.id = 'ashbyfilter-status';
    status.setAttribute('role', 'status');

    const statusActions = element('div', 'ashbyfilter-status-actions');
    const toggle = element('button', 'ashbyfilter-text-action', 'Show hidden');
    toggle.type = 'button';
    toggle.hidden = true;
    toggle.setAttribute('aria-pressed', 'false');
    statusActions.append(toggle);
    statusRow.append(status, statusActions);
    progressWrap.append(progressTrack, statusRow);

    // Top Matches Shortlist Card
    const shortlist = element('div', 'ashbyfilter-shortlist');
    shortlist.hidden = true;
    const shortlistHead = element('div', 'ashbyfilter-shortlist-head');
    const shortlistTitle = element('span', 'ashbyfilter-shortlist-eyebrow', 'Roles for you');
    const shortlistToggle = element('button', 'ashbyfilter-shortlist-toggle', 'Collapse');
    shortlistToggle.type = 'button';
    shortlistToggle.addEventListener('click', event => {
      if (!event.isTrusted) return;
      shortlistCollapsed = !shortlistCollapsed;
      schedule();
    });
    shortlistHead.append(shortlistTitle, shortlistToggle);
    const shortlistRows = element('div', 'ashbyfilter-shortlist-rows');
    const shortlistMoreWrap = element('div', 'ashbyfilter-shortlist-more');
    shortlistMoreWrap.hidden = true;
    const shortlistMoreBtn = element('button', 'ashbyfilter-text-action', 'Show more');
    shortlistMoreBtn.type = 'button';
    shortlistMoreBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      shortlistExpandedCount = shortlistExpandedCount > 4 ? 4 : 10;
      schedule();
    });
    shortlistMoreWrap.append(shortlistMoreBtn);
    shortlist.append(shortlistHead, shortlistRows, shortlistMoreWrap);

    // Empty State Box
    const emptyState = element('div', 'ashbyfilter-empty-state');
    emptyState.hidden = true;
    const emptyText = element('span', 'ashbyfilter-empty-text');
    const emptyActions = element('div', 'ashbyfilter-empty-actions');
    const emptyShowAll = element('button', 'ashbyfilter-pill-btn', 'Show all hidden');
    emptyShowAll.type = 'button';
    const emptyReset = element('button', 'ashbyfilter-pill-btn ashbyfilter-pill-btn--primary', 'Reset filters');
    emptyReset.type = 'button';
    emptyActions.append(emptyShowAll, emptyReset);
    emptyState.append(emptyText, emptyActions);

    searchInput.addEventListener('input', event => {
      if (!event.isTrusted) return;
      searchQuery = searchInput.value.trim().toLowerCase();
      showAll = false;
      clearSearchBtn.hidden = !searchQuery;
      schedule();
    });
    clearSearchBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      searchQuery = '';
      searchInput.value = '';
      clearSearchBtn.hidden = true;
      schedule();
      searchInput.focus();
    });
    toggle.addEventListener('click', event => {
      if (!event.isTrusted) return;
      showAll = !showAll;
      schedule();
    });
    emptyShowAll.addEventListener('click', event => {
      if (!event.isTrusted) return;
      showAll = true;
      schedule();
    });
    emptyReset.addEventListener('click', event => {
      if (!event.isTrusted) return;
      searchQuery = '';
      searchInput.value = '';
      clearSearchBtn.hidden = true;
      triageFilter = 'active';
      persistHideUnlisted(false);
      persistMatchedOnly(false);
      setLimitValue(null);
    });
    retry.addEventListener('click', event => {
      if (event.isTrusted) loadRoute();
    });

    panel.append(topRow, controls, progressWrap, shortlist, emptyState);

    return {
      panel,
      profileBtn,
      sortBoardBtn,
      sortMatchBtn,
      studioBtn,
      mobileFiltersBtn,
      searchInput,
      clearSearchBtn,
      yoeBtn,
      matchedBtn,
      triageBtn,
      retry,
      progressTrack,
      progressFill,
      status,
      toggle,
      shortlist,
      shortlistTitle,
      shortlistToggle,
      shortlistRows,
      shortlistMoreWrap,
      shortlistMoreBtn,
      emptyState,
      emptyText,
      boardTriageCounts: { saved: 0, applied: 0, dismissed: 0 },
    };
  }

  function removeAnnotation(link) {
    const annotation = annotated.get(link);
    if (!annotation) return;
    if (activeBadge === annotation.badge || activeBadge === annotation.matchBadge) hidePopover();
    annotation.badge?.remove();
    annotation.matchBadge?.remove();
    annotation.triagePill?.remove();
    annotation.viewedDot?.remove();
    annotation.rowActions?.remove();
    annotation.title?.classList.remove(titleHostClass);
    annotation.row.classList.remove(hiddenClass, overRowClass, appliedRowClass, rowHostClass);
    annotated.delete(link);
  }

  function restoreSections() {
    for (const el of hiddenSectionEls) {
      el.classList.remove(hiddenClass);
    }
    hiddenSectionEls.clear();
  }

  function restoreSorting() {
    for (const listEl of sortedListEls) {
      listEl.classList.remove(sortedListClass);
    }
    sortedListEls.clear();
    for (const childEl of sortedChildEls) {
      childEl.style.order = '';
    }
    sortedChildEls.clear();
  }

  function resetPage() {
    requestNumber += 1;
    hidePopover();
    closeDropdown();
    restoreSections();
    restoreSorting();
    for (const link of [...annotated.keys()]) removeAnnotation(link);
    ui?.panel.remove();
    ui = undefined;
    detailCard?.card.remove();
    detailCard = undefined;
    showAll = false;
    searchQuery = '';
    triageFilter = 'active';
    shortlistExpandedCount = 4;
    markedViewedKey = '';
    jobs = new Map();
  }

  async function loadRoute() {
    if (!route) return;
    const request = ++requestNumber;
    if (jobs.size === 0) {
      pageState = 'loading';
      schedule();
    }
    let response;
    try {
      response = await chrome.runtime.sendMessage({ type: 'ashbyfilter:get-experience' });
    } catch {
      // Disconnected worker or transient error leaves listings visible.
    }
    if (request !== requestNumber) return;
    pageState = response?.ok ? 'ready' : 'error';
    hasProfile = Boolean(response?.hasProfile);
    profileSummary = response?.profileSummary ?? null;
    profilesSummary = response?.profilesSummary ?? null;
    if (Object.prototype.hasOwnProperty.call(response || {}, 'activeMaxYears')) {
      limit = validLimit(response.activeMaxYears);
    }
    jobs = new Map((response?.jobs ?? []).map(job => [job.id, job]));
    schedule();
  }

  function jobLinks(currentBoard) {
    const links = new Map();
    for (const link of document.querySelectorAll('a[href]')) {
      if (link.closest('.ashbyfilter-panel, .ashbyfilter-detail-card')) continue;
      if (link.origin !== location.origin) continue;
      const match = link.pathname.match(jobPattern);
      if (match?.[1].toLowerCase() === currentBoard.toLowerCase()) {
        links.set(link, match[2].toLowerCase());
      }
    }
    return links;
  }

  function findRowText(row, annotation) {
    let text = row.textContent || '';
    for (const b of [annotation.rowActions, annotation.triagePill, annotation.matchBadge, annotation.badge]) {
      const bText = b?.textContent || '';
      if (!bText) continue;
      const idx = text.lastIndexOf(bText);
      if (idx !== -1) text = text.slice(0, idx) + ' ' + text.slice(idx + bText.length);
    }
    return text.toLowerCase();
  }

  function findCleanTitleText(titleEl, annotation) {
    let txt = titleEl.textContent || '';
    for (const b of [annotation.triagePill, annotation.matchBadge, annotation.badge]) {
      const bText = b?.textContent || '';
      if (!bText) continue;
      const idx = txt.lastIndexOf(bText);
      if (idx !== -1) txt = txt.slice(0, idx) + ' ' + txt.slice(idx + bText.length);
    }
    return txt.replace(/\s+/g, ' ').trim();
  }

  function attachBadgeTooltip(badge, getPayload, isMatch, preventNavOnClick = false) {
    const isTouchEnv = () =>
      Boolean(window.matchMedia?.('(hover: none)').matches) || Date.now() - lastTouchTime < 700;
    const show = () => {
      const payload = getPayload();
      if (!payload) return;
      if (isMatch) showMatchPopoverForBadge(badge, payload);
      else showPopoverForBadge(badge, payload);
    };
    badge.addEventListener('mouseenter', () => {
      if (isTouchEnv()) return;
      show();
    });
    badge.addEventListener('focus', () => {
      if (isTouchEnv()) return;
      show();
    });
    badge.addEventListener('mouseleave', () => {
      if (activeBadge === badge) hidePopover();
    });
    badge.addEventListener('blur', () => {
      if (activeBadge === badge) hidePopover();
    });
    badge.addEventListener('click', event => {
      if (isTouchEnv()) {
        event.preventDefault();
        event.stopPropagation();
        if (activeBadge === badge) hidePopover();
        else show();
      } else if (preventNavOnClick) {
        event.preventDefault();
        event.stopPropagation();
      }
    });
  }

  function makeRowActionIcon(kind) {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');

    const path = document.createElementNS(svgNs, 'path');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.5');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');

    if (kind === 'saved') {
      path.setAttribute('d', 'M4 2.5H12C12.28 2.5 12.5 2.72 12.5 3V13.5L8 10.75L3.5 13.5V3C3.5 2.72 3.72 2.5 4 2.5Z');
    } else if (kind === 'applied') {
      path.setAttribute('d', 'M3.25 8.5L6.5 11.75L12.75 4.75');
    } else {
      path.setAttribute('d', 'M4.25 4.25L11.75 11.75M11.75 4.25L4.25 11.75');
    }

    svg.appendChild(path);
    return svg;
  }

  function buildRowActions(link, id) {
    const wrap = element('div', 'ashbyfilter-row-actions');
    const saveBtn = element('button', 'ashbyfilter-row-act-btn');
    saveBtn.type = 'button';
    saveBtn.dataset.triage = 'saved';
    saveBtn.title = 'Save role';
    saveBtn.setAttribute('aria-label', 'Save role');
    saveBtn.append(makeRowActionIcon('saved'));

    const appliedBtn = element('button', 'ashbyfilter-row-act-btn');
    appliedBtn.type = 'button';
    appliedBtn.dataset.triage = 'applied';
    appliedBtn.title = 'Mark applied';
    appliedBtn.setAttribute('aria-label', 'Mark role as applied');
    appliedBtn.append(makeRowActionIcon('applied'));

    const dismissBtn = element('button', 'ashbyfilter-row-act-btn');
    dismissBtn.type = 'button';
    dismissBtn.dataset.triage = 'dismissed';
    dismissBtn.title = 'Pass on role';
    dismissBtn.setAttribute('aria-label', 'Pass on role');
    dismissBtn.append(makeRowActionIcon('dismissed'));

    const onTriageClick = (event, targetStatus) => {
      event.preventDefault();
      event.stopPropagation();
      if (!event.isTrusted) return;
      const ann = annotated.get(link);
      const job = jobs.get(id);
      const key = triageKeyFor(route.board, id);
      const currentStatus = triageMap[key]?.status ?? null;
      const nextStatus = currentStatus === targetStatus ? null : targetStatus;
      const meta = {
        board: route.board,
        jobId: id,
        title: job?.title || ann?.cleanTitle || '',
        location: job?.location || '',
        department: job?.department || '',
        url: job?.jobUrl || link.href,
        yoeText: ann?.info?.variant === 'unlisted' ? '' : ann?.info?.text || '',
        matchScore: job?.match?.score ?? 0,
        jdKeywordCount: job?.match?.jdKeywordCount ?? 0,
      };
      sendTriageUpdate(id, nextStatus, meta, {
        showUndo: nextStatus === 'dismissed',
        prevStatus: currentStatus,
      });
    };

    saveBtn.addEventListener('click', e => onTriageClick(e, 'saved'));
    appliedBtn.addEventListener('click', e => onTriageClick(e, 'applied'));
    dismissBtn.addEventListener('click', e => onTriageClick(e, 'dismissed'));

    wrap.append(saveBtn, appliedBtn, dismissBtn);
    return { wrap, saveBtn, appliedBtn, dismissBtn };
  }

  function annotate(link, id) {
    const title = link.querySelector('.ashby-job-posting-brief-title, h2, h3, h4') ?? link;
    const item = link.closest('li');
    const row = item?.querySelectorAll('a[href]').length === 1 ? item : link;
    let annotation = annotated.get(link);
    if (annotation && (annotation.row !== row || (annotation.title && annotation.title !== title))) {
      removeAnnotation(link);
      annotation = undefined;
    }

    const job = jobs.get(id);
    const info = badgeInfo(job);
    const mInfo = hasProfile ? matchBadgeInfo(job?.match) : null;
    const visibleBoardMatch = mInfo && mInfo.match.score > 0 ? mInfo : null;
    const showYoeBadge = Boolean(job && job.kind !== 'unspecified');
    const tKey = triageKeyFor(route.board, id);
    const triageEntry = triageMap[tKey] ?? null;
    const triageStatus = triageEntry?.status ?? null;

    if (!annotation) {
      if (title !== link) title.classList.add(titleHostClass);
      const rowActionsObj = buildRowActions(link, id);
      row.classList.add(rowHostClass);
      row.append(rowActionsObj.wrap);

      annotation = {
        badge: null,
        matchBadge: null,
        triagePill: null,
        viewedDot: null,
        rowActions: rowActionsObj.wrap,
        rowActionsObj,
        row,
        title: title !== link ? title : null,
        cleanTitle: '',
        info,
        mInfo,
      };
      annotated.set(link, annotation);
    } else {
      annotation.info = info;
      annotation.mInfo = mInfo;
      row.classList.add(rowHostClass);
    }

    // 1. YOE Badge (dropped on board rows for 'unspecified' roles per v0.4.0 spec)
    if (showYoeBadge) {
      if (!annotation.badge) {
        const b = element('span', badgeClass);
        b.tabIndex = 0;
        b.setAttribute('aria-describedby', 'ashbyfilter-popover');
        attachBadgeTooltip(b, () => annotated.get(link)?.info, false);
        title.append(b);
        annotation.badge = b;
      } else if (annotation.badge.parentNode !== title) {
        title.append(annotation.badge);
      }
      setText(annotation.badge, info.text);
      annotation.badge.className = badgeClass + ' ' + badgeClass + '--' + info.variant;
      annotation.badge.setAttribute('aria-label', info.text + ' — ' + info.verdict);
      annotation.badge.removeAttribute('title');
    } else if (annotation.badge) {
      if (activeBadge === annotation.badge) hidePopover();
      annotation.badge.remove();
      annotation.badge = null;
    }

    // 2. Match Badge (`5/8 JD`, hidden when score === 0, muted when over YOE)
    if (visibleBoardMatch) {
      if (!annotation.matchBadge) {
        const mb = element('span', matchBadgeClass);
        mb.tabIndex = 0;
        mb.setAttribute('aria-describedby', 'ashbyfilter-popover');
        attachBadgeTooltip(mb, () => annotated.get(link)?.mInfo, true);
        title.append(mb);
        annotation.matchBadge = mb;
      } else if (annotation.matchBadge.parentNode !== title) {
        title.append(annotation.matchBadge);
      }
      setText(annotation.matchBadge, visibleBoardMatch.text);
      const tierClass = info.aboveLimit ? 'muted' : visibleBoardMatch.tier;
      annotation.matchBadge.className = matchBadgeClass + ' ' + matchBadgeClass + '--' + tierClass;
      annotation.matchBadge.setAttribute('aria-label', visibleBoardMatch.text + ' — ' + visibleBoardMatch.verdict);
    } else if (annotation.matchBadge) {
      if (activeBadge === annotation.matchBadge) hidePopover();
      annotation.matchBadge.remove();
      annotation.matchBadge = null;
    }

    // 3. Persistent Triage Status Pill (only when Saved / Applied / Dismissed) or subtle Viewed dot
    if (triageStatus) {
      if (!annotation.triagePill) {
        annotation.triagePill = element('span', 'ashbyfilter-triage-pill');
        title.append(annotation.triagePill);
      } else if (annotation.triagePill.parentNode !== title) {
        title.append(annotation.triagePill);
      }
      const pillText = triageStatus === 'saved' ? '★ Saved' : triageStatus === 'applied' ? '✓ Applied' : 'Passed';
      setText(annotation.triagePill, pillText);
      annotation.triagePill.className = 'ashbyfilter-triage-pill ashbyfilter-triage-pill--' + triageStatus;
      if (annotation.viewedDot) {
        annotation.viewedDot.remove();
        annotation.viewedDot = null;
      }
    } else {
      if (annotation.triagePill) {
        annotation.triagePill.remove();
        annotation.triagePill = null;
      }
      if (triageEntry?.viewedAt) {
        if (!annotation.viewedDot) {
          annotation.viewedDot = element('span', 'ashbyfilter-viewed-dot');
          annotation.viewedDot.title = 'Previously viewed';
          title.append(annotation.viewedDot);
        }
      } else if (annotation.viewedDot) {
        annotation.viewedDot.remove();
        annotation.viewedDot = null;
      }
    }

    // Update hover triage active states
    annotation.rowActionsObj.saveBtn.classList.toggle('is-active', triageStatus === 'saved');
    annotation.rowActionsObj.appliedBtn.classList.toggle('is-active', triageStatus === 'applied');
    annotation.rowActionsObj.dismissBtn.classList.toggle('is-active', triageStatus === 'dismissed');

    // Compute clean title + canonical location from Ashby API (zero DOM comp smashing)
    const cleanTitle = job?.title || findCleanTitleText(title, annotation);
    annotation.cleanTitle = cleanTitle;
    const subtitle = [job?.department, job?.location].filter(Boolean).join(' · ').slice(0, 72);

    // Filter checks
    const hiddenByYoe = info.aboveLimit;
    const hiddenByUnlisted = Boolean(hideUnlisted && job?.kind === 'unspecified');
    const hiddenByMatched = Boolean(hasProfile && matchedOnly && (!job?.match || job.match.score === 0));
    const hiddenBySearch = Boolean(searchQuery && !findRowText(row, annotation).includes(searchQuery));
    let hiddenByTriage = false;
    if (triageFilter === 'active') hiddenByTriage = triageStatus === 'dismissed';
    else if (triageFilter === 'saved') hiddenByTriage = triageStatus !== 'saved';
    else if (triageFilter === 'applied') hiddenByTriage = triageStatus !== 'applied';
    else if (triageFilter === 'dismissed') hiddenByTriage = triageStatus !== 'dismissed';

    const hiddenByFilter = hiddenByYoe || hiddenByUnlisted || hiddenByMatched || hiddenBySearch || hiddenByTriage;
    const shouldHide = !showAll && hiddenByFilter;

    row.classList.toggle(hiddenClass, shouldHide);
    row.classList.toggle(overRowClass, Boolean(showAll && info.aboveLimit));
    row.classList.toggle(appliedRowClass, triageStatus === 'applied');

    return {
      id,
      link,
      row,
      job,
      title: cleanTitle,
      subtitle,
      info,
      mInfo,
      match: job?.match ?? null,
      triageStatus,
      kind: job?.kind ?? 'unavailable',
      shouldHide,
      hiddenByFilter,
    };
  }

  function collapseEmptyDepartments(links) {
    restoreSections();
    const lists = document.querySelectorAll('.ashby-job-posting-brief-list');
    for (const list of lists) {
      const childLinks = [...list.querySelectorAll('a[href]')].filter(a => links.has(a));
      if (!childLinks.length) continue;
      const anyVisible = childLinks.some(a => !annotated.get(a)?.row.classList.contains(hiddenClass));
      if (!anyVisible) {
        list.classList.add(hiddenClass);
        hiddenSectionEls.add(list);
        const prev = list.previousElementSibling;
        if (prev?.matches('.ashby-department-heading, h2, h3')) {
          prev.classList.add(hiddenClass);
          hiddenSectionEls.add(prev);
        }
      }
    }
  }

  function applyDepartmentSorting(links, outcomesByLink) {
    restoreSorting();
    if (!hasProfile || sortMode !== 'match') return;

    const lists = document.querySelectorAll('.ashby-job-posting-brief-list');
    for (const list of lists) {
      const childLinks = [...list.querySelectorAll('a[href]')].filter(a => links.has(a));
      if (childLinks.length < 2) continue;

      const computedDisplay = getComputedStyle(list).display;
      if (computedDisplay !== 'flex' && computedDisplay !== 'inline-flex' && computedDisplay !== 'grid') {
        list.classList.add(sortedListClass);
        sortedListEls.add(list);
      }

      for (const link of childLinks) {
        const outcome = outcomesByLink.get(link);
        if (!outcome) continue;
        let target = outcome.row;
        while (target && target.parentElement !== list) {
          target = target.parentElement;
        }
        if (!target || target.parentElement !== list) continue;
        if (target.querySelectorAll('a[href]').length > 1) continue;

        const match = outcome.match;
        const roleBoost = match?.roleMatched ? 600 : 0;
        const score = match ? roleBoost + match.score * 200 + match.jdCoveragePct : 0;
        const orderVal = outcome.info.aboveLimit ? 10000 - score : -score;
        target.style.order = String(orderVal);
        sortedChildEls.add(target);
      }
    }
  }

  function findPanelAnchor(links) {
    const boardHeading = document.querySelector('.ashby-job-board-heading');
    if (boardHeading && !boardHeading.closest('a')) return { mode: 'after', el: boardHeading };
    const mainH1 = document.querySelector('main h1') || document.querySelector('#root h1');
    if (mainH1 && !mainH1.closest('a')) return { mode: 'after', el: mainH1 };
    const firstLink = links.keys().next().value;
    const main = firstLink?.closest('main') ?? document.querySelector('main');
    if (main) return { mode: 'prepend', el: main };
    if (firstLink?.parentElement) return { mode: 'before', el: firstLink.parentElement };
    const anyH1 = document.querySelector('h1');
    if (anyH1 && !anyH1.closest('a')) return { mode: 'after', el: anyH1 };
    return null;
  }

  function mountPanel(links) {
    const anchor = findPanelAnchor(links);
    if (!anchor) return;
    ui ??= makeControls();
    if (anchor.mode === 'after') {
      if (ui.panel.previousElementSibling !== anchor.el) anchor.el.after(ui.panel);
    } else if (anchor.mode === 'prepend') {
      if (!ui.panel.isConnected || ui.panel.parentElement !== anchor.el) anchor.el.prepend(ui.panel);
    } else if (anchor.mode === 'before') {
      if (ui.panel.nextElementSibling !== anchor.el) anchor.el.before(ui.panel);
    }
  }

  /* Job Detail Card */
  function makeDetailCard() {
    const card = element('section', 'ashbyfilter-detail-card');
    card.setAttribute('aria-label', 'AshbyFilter role experience, match, and triage card');

    const head = element('div', 'ashbyfilter-detail-head');
    const left = element('div', 'ashbyfilter-detail-left');
    const dot = element('span', 'ashbyfilter-brand-dot');
    dot.setAttribute('aria-hidden', 'true');
    const brand = element('strong', 'ashbyfilter-name', 'AshbyFilter');
    left.append(dot, brand);

    const studioBtn = element('button', 'ashbyfilter-studio-link', 'Studio ↗');
    studioBtn.type = 'button';
    studioBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      openProfileStudio('profiles');
    });
    head.append(left, studioBtn);

    const profileRow = element('div', 'ashbyfilter-detail-profile-row');
    profileRow.hidden = true;
    const detailProfileBtn = element('button', 'ashbyfilter-detail-profile-btn', 'Track ▾');
    detailProfileBtn.type = 'button';
    detailProfileBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      openProfileDropdown(detailProfileBtn);
    });
    profileRow.appendChild(detailProfileBtn);

    const badgesRow = element('div', 'ashbyfilter-detail-badges-row');
    const badge = element('span', badgeClass);
    const matchBadge = element('span', matchBadgeClass);
    matchBadge.hidden = true;
    badgesRow.append(badge, matchBadge);

    const verdict = element('p', 'ashbyfilter-detail-verdict');
    const body = element('div', 'ashbyfilter-detail-body');
    const triageBar = element('div', 'ashbyfilter-detail-triage');
    card.append(head, profileRow, badgesRow, verdict, body, triageBar);
    return { card, badge, matchBadge, profileRow, detailProfileBtn, studioBtn, verdict, body, triageBar };
  }

  function detailVerdictText(job, info) {
    if (!job || job.kind === 'review' || job.kind === 'seniority') return info.verdict;
    if (job.kind === 'unspecified') return 'No years listed · Kept visible';
    const range = formatRange(job);
    if (job.kind === 'preferred') return 'Preferred: ' + range + ' yrs · Kept visible';
    if (job.upperBoundOnly) return 'Early-career (' + range + ' yrs) · Fits any cap';
    if (limit !== null) {
      if (info.aboveLimit) return info.text + ' · Above your ' + limit + '-yr cap';
      if (job.filterable) return info.text + ' · Fits your ' + limit + '-yr cap';
      return info.text + ' · Mentioned · Kept visible';
    }
    return job.filterable ? 'Required: ' + range + ' years' : info.text + ' · Mentioned · Kept visible';
  }

  function renderJobDetail(currentRoute) {
    if (!showDetail) {
      detailCard?.card.remove();
      detailCard = undefined;
      return;
    }
    const anchor =
      document.querySelector('.ashby-job-posting-left-pane') ||
      document.querySelector('.ashby-job-posting-description-container') ||
      document.querySelector('h1.ashby-job-posting-heading');
    if (!anchor) return;

    detailCard ??= makeDetailCard();
    if (anchor.matches('h1')) {
      if (detailCard.card.previousElementSibling !== anchor) anchor.after(detailCard.card);
    } else {
      if (detailCard.card.parentElement !== anchor || anchor.firstElementChild !== detailCard.card) {
        anchor.prepend(detailCard.card);
      }
    }

    if (pageState === 'loading') {
      detailCard.badge.className = badgeClass + ' ' + badgeClass + '--unlisted';
      setText(detailCard.badge, 'Checking role…');
      detailCard.matchBadge.hidden = true;
      setText(detailCard.verdict, 'Reading job requirements…');
      detailCard.body.replaceChildren();
      detailCard.triageBar.hidden = true;
      syncThemeClasses();
      return;
    }
    if (pageState === 'error') {
      detailCard.badge.className = badgeClass + ' ' + badgeClass + '--unlisted';
      setText(detailCard.badge, 'Exp unavailable');
      detailCard.matchBadge.hidden = true;
      setText(detailCard.verdict, 'Could not load role details');
      detailCard.body.replaceChildren();
      detailCard.triageBar.hidden = true;
      syncThemeClasses();
      return;
    }

    const multiProfiles = (profilesSummary?.profiles?.length ?? 0) > 1;
    detailCard.profileRow.hidden = !multiProfiles;
    if (multiProfiles && profileSummary) {
      const capLabel = limit !== null && Number.isFinite(limit) ? ` · Under ${limit} yrs` : '';
      setText(detailCard.detailProfileBtn, `${profileSummary.name}${capLabel} ▾`);
    }

    const job = jobs.get(currentRoute.jobId);
    const info = badgeInfo(job);
    detailCard.badge.className = badgeClass + ' ' + badgeClass + '--' + info.variant;
    setText(detailCard.badge, info.text);
    setText(detailCard.verdict, detailVerdictText(job, info));
    detailCard.body.replaceChildren();

    // Mark job as Viewed once per visit (subtle board dot)
    const viewKey = triageKeyFor(currentRoute.board, currentRoute.jobId);
    if (job && markedViewedKey !== viewKey) {
      markedViewedKey = viewKey;
      sendTriageUpdate(
        currentRoute.jobId,
        undefined,
        {
          board: currentRoute.board,
          jobId: currentRoute.jobId,
          title: job.title || document.querySelector('h1')?.textContent?.trim() || '',
          location: job.location || '',
          department: job.department || '',
          url: job.jobUrl || location.href,
          yoeText: info.variant === 'unlisted' ? '' : info.text,
          matchScore: job.match?.score ?? 0,
          jdKeywordCount: job.match?.jdKeywordCount ?? 0,
        },
        { markViewed: true },
      );
    }

    // Only render evidence quote boxes when actual extracted requirement lines exist (omits 95px static unlisted box)
    for (const quote of info.details.slice(0, 2)) {
      detailCard.body.append(element('p', 'ashbyfilter-detail-quote', quote));
    }

    if (job?.bestAltProfile) {
      const alt = job.bestAltProfile;
      const altBar = element('div', 'ashbyfilter-alt-fit');
      const altScore = alt.jdKeywordCount > 0 ? alt.score + '/' + alt.jdKeywordCount + ' skills' : alt.score + ' skills';
      const roleHint = alt.roleMatched && alt.matchedRoles?.length ? ' · ' + alt.matchedRoles[0] : '';
      altBar.append(
        element('span', 'ashbyfilter-alt-fit-text', 'Better fit: ' + alt.profileName + ' (' + altScore + roleHint + ')'),
      );
      const switchBtn = element('button', 'ashbyfilter-alt-fit-btn', 'Switch');
      switchBtn.type = 'button';
      switchBtn.addEventListener('click', () => {
        if (!chrome.runtime?.id) return;
        chrome.runtime
          .sendMessage({ type: 'ashbyfilter:switch-profile', profileId: alt.profileId })
          .then(res => {
            if (res?.ok) {
              if (res.profilesSummary) profilesSummary = res.profilesSummary;
              load(route);
            }
          })
          .catch(() => {});
      });
      altBar.append(switchBtn);
      detailCard.body.append(altBar);
    }

    const mInfo = hasProfile ? matchBadgeInfo(job?.match) : null;
    if (mInfo) {
      detailCard.matchBadge.hidden = false;
      detailCard.matchBadge.className = matchBadgeClass + ' ' + matchBadgeClass + '--' + mInfo.tier;
      setText(detailCard.matchBadge, mInfo.text);

      const matchBox = element('div', 'ashbyfilter-detail-match');
      const eyeRow = element('div', 'ashbyfilter-detail-eyebrow-row');
      const matchedCount = typeof mInfo.match.jdMatchedCount === 'number'
        ? mInfo.match.jdMatchedCount
        : (mInfo.match.score || 0);
      const totalCount = mInfo.match.jdKeywordCount || 0;
      const profileSuffix = profileSummary?.name ? ' · ' + profileSummary.name : '';
      const detailCoverage = totalCount > 0
        ? matchedCount + ' of ' + totalCount + ' skills match' + profileSuffix
        : ((mInfo.match.score || 0) === 1 ? '1 skill matches' : (mInfo.match.score || 0) + ' skills match') + profileSuffix;
      eyeRow.append(
        element('span', 'ashbyfilter-detail-eyebrow', 'Skill overlap'),
        element('span', 'ashbyfilter-detail-coverage', detailCoverage),
      );
      matchBox.append(eyeRow);

      const track = element('div', 'ashbyfilter-progress-track');
      const fill = element('div', 'ashbyfilter-progress-fill');
      fill.style.width = mInfo.match.jdKeywordCount ? Math.max(4, mInfo.match.jdCoveragePct) + '%' : '0%';
      track.append(fill);
      matchBox.append(track);

      if (mInfo.match.matchedSkills.length || mInfo.match.matchedProjects.length) {
        const grp = element('div', 'ashbyfilter-detail-group');
        grp.append(element('span', 'ashbyfilter-detail-group-label', 'Matches your track'));
        const chips = element('div', 'ashbyfilter-detail-chips');
        for (const s of mInfo.match.matchedSkills) {
          chips.append(element('span', 'ashbyfilter-detail-chip ashbyfilter-detail-chip--skill', s));
        }
        for (const p of mInfo.match.matchedProjects) {
          chips.append(element('span', 'ashbyfilter-detail-chip ashbyfilter-detail-chip--project', p));
        }
        grp.append(chips);
        matchBox.append(grp);
      }

      if (detailUndoState && detailUndoState.jobId === currentRoute.jobId) {
        const banner = element('div', 'ashbyfilter-undo-banner');
        const msg = element(
          'span',
          '',
          'Added "' + detailUndoState.skill + '" to ' + detailUndoState.profileName,
        );
        const undoBtn = element('button', 'ashbyfilter-text-action', 'Undo');
        undoBtn.type = 'button';
        undoBtn.addEventListener('click', event => {
          if (!event.isTrusted) return;
          const target = detailUndoState;
          detailUndoState = null;
          clearTimeout(detailUndoTimer);
          chrome.runtime
            .sendMessage({
              type: 'ashbyfilter:remove-skill',
              skill: target.skill,
              profileId: target.profileId,
            })
            .then(() => void loadRoute())
            .catch(() => {});
        });
        banner.append(msg, undoBtn);
        matchBox.append(banner);
      }

      if (mInfo.match.missingKeywords.length) {
        const grp = element('div', 'ashbyfilter-detail-group');
        grp.append(
          element(
            'span',
            'ashbyfilter-detail-group-label',
            'Also in this role (tap to add)',
          ),
        );
        const chips = element('div', 'ashbyfilter-detail-chips');
        for (const missing of mInfo.match.missingKeywords) {
          const btn = element('button', 'ashbyfilter-add-gap-btn', '+ ' + missing);
          btn.type = 'button';
          btn.setAttribute('aria-label', 'Add ' + missing + ' to ' + (profileSummary?.name || 'track'));
          btn.addEventListener('click', event => {
            if (!event.isTrusted) return;
            btn.disabled = true;
            setText(btn, '✓ Adding');
            chrome.runtime
              .sendMessage({ type: 'ashbyfilter:add-skill', skill: missing })
              .then(res => {
                if (res?.ok) {
                  detailUndoState = {
                    jobId: currentRoute.jobId,
                    skill: res.skill || missing,
                    profileId: res.profileId,
                    profileName: res.profileName || profileSummary?.name || 'track',
                  };
                  clearTimeout(detailUndoTimer);
                  detailUndoTimer = setTimeout(() => {
                    detailUndoState = null;
                    schedule();
                  }, 5500);
                  void loadRoute();
                } else {
                  btn.disabled = false;
                  setText(btn, '+ ' + missing);
                }
              })
              .catch(() => {
                btn.disabled = false;
                setText(btn, '+ ' + missing);
              });
          });
          chips.append(btn);
        }
        grp.append(chips);
        matchBox.append(grp);
      }

      detailCard.body.append(matchBox);
    } else {
      detailCard.matchBadge.hidden = true;
      if (job) {
        const ctaRow = element('div', 'ashbyfilter-detail-cta-row');
        const copy = element(
          'p',
          'ashbyfilter-detail-cta-copy',
          'Import a resume locally to see your skill overlap and highlight gaps.',
        );
        const btn = element('button', 'ashbyfilter-pill-btn ashbyfilter-pill-btn--primary', 'Import resume →');
        btn.type = 'button';
        btn.addEventListener('click', event => {
          if (!event.isTrusted) return;
          openProfileStudio('profiles');
        });
        ctaRow.append(copy, btn);
        detailCard.body.append(ctaRow);
      }
    }

    // Bottom 3-Button Triage Strip
    detailCard.triageBar.hidden = !job;
    detailCard.triageBar.replaceChildren();
    if (job) {
      const currentStatus = triageMap[viewKey]?.status ?? null;
      const meta = {
        board: currentRoute.board,
        jobId: currentRoute.jobId,
        title: job.title || document.querySelector('h1')?.textContent?.trim() || '',
        location: job.location || '',
        department: job.department || '',
        url: job.jobUrl || location.href,
        yoeText: info.variant === 'unlisted' ? '' : info.text,
        matchScore: job.match?.score ?? 0,
        jdKeywordCount: job.match?.jdKeywordCount ?? 0,
      };
      const actions = [
        { key: 'saved', label: currentStatus === 'saved' ? '★ Saved' : 'Save', activeClass: 'is-saved' },
        { key: 'applied', label: currentStatus === 'applied' ? '✓ Applied' : 'Mark Applied', activeClass: 'is-applied' },
        { key: 'dismissed', label: currentStatus === 'dismissed' ? 'Passed' : 'Pass', activeClass: 'is-dismissed' },
      ];
      for (const act of actions) {
        const btn = element('button', 'ashbyfilter-triage-btn', act.label);
        btn.type = 'button';
        if (currentStatus === act.key) btn.classList.add(act.activeClass);
        btn.addEventListener('click', event => {
          if (!event.isTrusted) return;
          const nextStatus = currentStatus === act.key ? null : act.key;
          sendTriageUpdate(currentRoute.jobId, nextStatus, meta, {
            showUndo: nextStatus === 'dismissed',
            prevStatus: currentStatus,
          });
        });
        detailCard.triageBar.append(btn);
      }
    }

    syncThemeClasses();
  }

  /* Deduplicated Top Matches Shortlist with Show More & 1-Click Dismiss */
  function renderShortlist(eligibleMatches) {
    if (!ui) return;
    if (!hasProfile || !eligibleMatches.length) {
      ui.shortlist.hidden = true;
      ui.shortlistRows.replaceChildren();
      return;
    }

    const sorted = [...eligibleMatches].sort((a, b) => {
      if (b.match.score !== a.match.score) return b.match.score - a.match.score;
      return b.match.jdCoveragePct - a.match.jdCoveragePct;
    });

    // Exclude 1-match weak noise from Top Matches when stronger (>=2) matches exist
    const hasStronger = sorted.some(item => item.match.score >= 2);
    const pool = hasStronger ? sorted.filter(item => item.match.score >= 2) : sorted;

    // Deduplicate identical titles (e.g., Applied AI Architect across 3 cities)
    const grouped = [];
    const byTitle = new Map();
    for (const item of pool) {
      const key = (item.title || '').toLowerCase();
      if (byTitle.has(key)) {
        const group = byTitle.get(key);
        group.cloneCount += 1;
        if (item.job?.location && !group.locations.includes(item.job.location)) {
          group.locations.push(item.job.location);
        }
      } else {
        const group = {
          item,
          cloneCount: 1,
          locations: item.job?.location ? [item.job.location] : [],
        };
        byTitle.set(key, group);
        grouped.push(group);
      }
    }

    ui.shortlist.hidden = false;
    setText(
      ui.shortlistTitle,
      'Roles for you · ' + grouped.length,
    );
    setText(
      ui.shortlistToggle,
      shortlistCollapsed ? 'Show (' + Math.min(4, grouped.length) + ')' : 'Collapse',
    );
    ui.shortlistRows.hidden = shortlistCollapsed;
    ui.shortlistMoreWrap.hidden = shortlistCollapsed || grouped.length <= 4;

    if (shortlistCollapsed) {
      ui.shortlistRows.replaceChildren();
      return;
    }

    const displayLimit = Math.min(shortlistExpandedCount, grouped.length);
    const visibleSlice = grouped.slice(0, displayLimit);
    const moreAvail = Math.min(10, grouped.length) - displayLimit;

    setText(
      ui.shortlistMoreBtn,
      shortlistExpandedCount > 4
        ? 'Show fewer'
        : 'Show ' + moreAvail + ' more',
    );

    ui.shortlistRows.replaceChildren();
    for (const group of visibleSlice) {
      const { item, cloneCount, locations } = group;
      const a = element('a', 'ashbyfilter-shortlist-row');
      a.href = item.link.href;

      const textWrap = element('div', 'ashbyfilter-shortlist-text');
      const titleText = (item.title || 'View role') + (cloneCount > 1 ? ' · ' + cloneCount + ' locations' : '');
      textWrap.append(element('span', 'ashbyfilter-shortlist-title', titleText));
      if (cloneCount > 1 && locations.length) {
        const extraLocs = locations.length > 3 ? ' · +' + (locations.length - 3) + ' more' : '';
        textWrap.append(element('span', 'ashbyfilter-shortlist-sub', locations.slice(0, 3).join(' · ') + extraLocs));
      } else if (item.subtitle) {
        textWrap.append(element('span', 'ashbyfilter-shortlist-sub', item.subtitle));
      }

      const meta = element('div', 'ashbyfilter-shortlist-meta');
      if (item.info.variant !== 'unlisted') {
        const yBadge = element('span', badgeClass + ' ' + badgeClass + '--' + item.info.variant, item.info.text);
        yBadge.tabIndex = 0;
        yBadge.setAttribute('aria-describedby', 'ashbyfilter-popover');
        yBadge.setAttribute('aria-label', item.info.text + ' — ' + item.info.verdict);
        attachBadgeTooltip(yBadge, () => item.info, false, true);
        meta.append(yBadge);
      }

      const mBadge = element(
        'span',
        matchBadgeClass + ' ' + matchBadgeClass + '--' + item.mInfo.tier,
        item.mInfo.text,
      );
      mBadge.tabIndex = 0;
      mBadge.setAttribute('aria-describedby', 'ashbyfilter-popover');
      mBadge.setAttribute('aria-label', item.mInfo.text + ' — ' + item.mInfo.verdict);
      attachBadgeTooltip(mBadge, () => item.mInfo, true, true);
      meta.append(mBadge);

      const dismissBtn = element('button', 'ashbyfilter-shortlist-dismiss', '×');
      dismissBtn.type = 'button';
      dismissBtn.title = 'Pass on this role';
      dismissBtn.setAttribute('aria-label', 'Pass on ' + (item.title || 'role'));
      dismissBtn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (!event.isTrusted) return;
        sendTriageUpdate(
          item.id,
          'dismissed',
          {
            board: route.board,
            jobId: item.id,
            title: item.title,
            location: item.job?.location || '',
            department: item.job?.department || '',
            url: item.job?.jobUrl || item.link.href,
            yoeText: item.info.variant === 'unlisted' ? '' : item.info.text,
            matchScore: item.match?.score ?? 0,
            jdKeywordCount: item.match?.jdKeywordCount ?? 0,
          },
          { showUndo: true, prevStatus: item.triageStatus },
        );
      });
      meta.append(dismissBtn);

      a.append(textWrap, meta);
      ui.shortlistRows.append(a);
    }
  }

  function renderBoard(currentRoute) {
    const links = jobLinks(currentRoute.board);
    mountPanel(links);
    if (!ui) return;

    syncThemeClasses();
    ui.panel.classList.toggle('is-mobile-open', mobileFiltersOpen);

    for (const link of [...annotated.keys()]) {
      if (!links.has(link) || pageState !== 'ready') removeAnnotation(link);
    }

    const ready = pageState === 'ready';
    ui.clearSearchBtn.hidden = !searchQuery;

    // Profile Switcher label
    if (hasProfile && profileSummary) {
      setText(ui.profileBtn, profileSummary.name + ' · ' + profileSummary.totalTags + ' ▾');
      ui.profileBtn.classList.remove('ashbyfilter-pill-btn--accent');
    } else {
      setText(ui.profileBtn, 'Add resume →');
      ui.profileBtn.classList.add('ashbyfilter-pill-btn--accent');
    }

    // Sort controls
    const matchSortActive = hasProfile && sortMode === 'match';
    ui.sortBoardBtn.classList.toggle('is-active', !matchSortActive);
    ui.sortBoardBtn.setAttribute('aria-pressed', String(!matchSortActive));
    ui.sortMatchBtn.classList.toggle('is-active', matchSortActive);
    ui.sortMatchBtn.setAttribute('aria-pressed', String(matchSortActive));
    ui.sortBoardBtn.disabled = !ready;
    ui.sortMatchBtn.disabled = !ready || !hasProfile;

    // Unified experience cap button label
    const yoeLabel =
      (limit === null ? 'Any exp' : 'Under ' + limit + ' yrs') +
      (hideUnlisted ? ' · Listed' : '') +
      ' ▾';
    setText(ui.yoeBtn, yoeLabel);
    ui.yoeBtn.classList.toggle('ashbyfilter-pill-btn--active', ready && (limit !== null || hideUnlisted));
    ui.yoeBtn.disabled = !ready;

    // Matched Only toggle
    ui.matchedBtn.disabled = !ready || !hasProfile;
    ui.matchedBtn.classList.toggle('ashbyfilter-pill-btn--active', ready && hasProfile && matchedOnly);
    ui.matchedBtn.setAttribute('aria-pressed', String(ready && hasProfile && matchedOnly));
    ui.matchedBtn.title = hasProfile
      ? 'Show only roles matching at least 1 skill on your active track'
      : 'Add your skills in Studio to filter by skill matches';

    // Mobile filter pill count
    const activeFilterCount =
      (limit !== null ? 1 : 0) +
      (hideUnlisted ? 1 : 0) +
      (hasProfile && matchedOnly ? 1 : 0) +
      (triageFilter !== 'active' ? 1 : 0) +
      (searchQuery ? 1 : 0);
    setText(
      ui.mobileFiltersBtn,
      (mobileFiltersOpen ? 'Close' : 'Filters' + (activeFilterCount ? ' (' + activeFilterCount + ')' : '')) +
        (mobileFiltersOpen ? ' ▴' : ' ▾'),
    );

    ui.retry.hidden = pageState !== 'error';
    ui.searchInput.disabled = !ready;
    ui.triageBtn.disabled = !ready;

    if (pageState !== 'ready') {
      const isError = pageState === 'error';
      ui.toggle.hidden = true;
      ui.shortlist.hidden = true;
      ui.emptyState.hidden = true;
      ui.progressTrack.classList.toggle('ashbyfilter-progress-track--error', isError);
      ui.progressFill.classList.toggle('ashbyfilter-progress-fill--error', isError);
      ui.progressFill.style.width = isError ? '0%' : '100%';
      restoreSections();
      restoreSorting();
      setText(
        ui.status,
        pageState === 'loading'
          ? 'Reading experience requirements…'
          : 'Couldn’t load experience requirements. All roles are visible.',
      );
      return;
    }

    ui.progressTrack.classList.remove('ashbyfilter-progress-track--error');
    ui.progressFill.classList.remove('ashbyfilter-progress-fill--error');

    const shownJobs = new Set(links.values());
    const hiddenJobs = new Set();
    const visibleFitJobs = new Set();
    const visibleMatchedJobs = new Set();
    const savedJobs = new Set();
    const appliedJobs = new Set();
    const dismissedJobs = new Set();
    const eligibleMatches = [];
    const seenShortlistIds = new Set();
    const outcomesByLink = new Map();

    for (const [link, id] of links) {
      const outcome = annotate(link, id);
      outcomesByLink.set(link, outcome);

      if (outcome.triageStatus === 'saved') savedJobs.add(id);
      else if (outcome.triageStatus === 'applied') appliedJobs.add(id);
      else if (outcome.triageStatus === 'dismissed') dismissedJobs.add(id);

      if (outcome.hiddenByFilter) hiddenJobs.add(id);
      const isVisibleNow = !outcome.shouldHide;

      if (isVisibleNow && outcome.info.variant === 'match') visibleFitJobs.add(id);
      if (isVisibleNow && outcome.match && outcome.match.score > 0) {
        visibleMatchedJobs.add(id);
        if (!outcome.info.aboveLimit && outcome.triageStatus !== 'applied' && outcome.triageStatus !== 'dismissed' && !seenShortlistIds.has(id)) {
          seenShortlistIds.add(id);
          eligibleMatches.push(outcome);
        }
      }
    }

    ui.boardTriageCounts = {
      saved: savedJobs.size,
      applied: appliedJobs.size,
      dismissed: dismissedJobs.size,
    };

    const triageLabel =
      triageFilter === 'saved'
        ? '★ Saved (' + savedJobs.size + ') ▾'
        : triageFilter === 'applied'
          ? '✓ Applied (' + appliedJobs.size + ') ▾'
          : triageFilter === 'dismissed'
            ? 'Passed (' + dismissedJobs.size + ') ▾'
            : (savedJobs.size ? '★ Saved · ' + savedJobs.size : 'Saved') + ' ▾';
    setText(ui.triageBtn, triageLabel);
    ui.triageBtn.classList.toggle('ashbyfilter-pill-btn--active', triageFilter !== 'active');

    collapseEmptyDepartments(links);
    applyDepartmentSorting(links, outcomesByLink);
    renderShortlist(eligibleMatches);

    const total = shownJobs.size;
    const hiddenCount = hiddenJobs.size;
    const visibleCount = showAll ? total : total - hiddenCount;

    ui.toggle.hidden = hiddenCount === 0 && !showAll;
    ui.toggle.setAttribute('aria-pressed', String(showAll));
    setText(ui.toggle, showAll ? 'Apply filter' : 'Show hidden (' + hiddenCount + ')');

    const pct = total > 0 ? Math.round((visibleCount / total) * 100) : 0;
    ui.progressFill.style.width = pct + '%';

    // Quiet typographic telemetry strictly reflecting visible roles
    if (!total) {
      setText(ui.status, 'No job listings match current page filters.');
      ui.emptyState.hidden = true;
    } else {
      const parts = [visibleCount + ' of ' + total + ' visible'];
      if (hasProfile) parts.push(visibleMatchedJobs.size + ' matched');
      if (limit !== null && visibleFitJobs.size) parts.push(visibleFitJobs.size + ' fit cap');
      if (dismissedJobs.size && triageFilter === 'active') parts.push(dismissedJobs.size + ' passed');
      if (showAll && hiddenCount) parts.push('showing ' + hiddenCount + ' dimmed');
      setText(ui.status, parts.join(' · '));
    }

    if (total > 0 && visibleCount === 0 && !showAll) {
      ui.emptyState.hidden = false;
      setText(ui.emptyText, 'No roles match your current filters.');
    } else {
      ui.emptyState.hidden = true;
    }
  }

  function render() {
    const nextRoute = parseRoute(location.pathname);
    const nextKey = nextRoute?.key ?? '';
    if (nextKey !== routeKey) {
      resetPage();
      route = nextRoute;
      routeKey = nextKey;
      if (route) loadRoute();
    }
    if (!route) return;
    if (route.kind === 'board') renderBoard(route);
    else renderJobDetail(route);
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      render();
    });
  }

  function isOwnNode(node) {
    if (!(node instanceof Element)) return false;
    if (
      node.classList.contains(hiddenClass) ||
      node.classList.contains(overRowClass) ||
      node.classList.contains(appliedRowClass) ||
      node.classList.contains(rowHostClass) ||
      node.classList.contains(sortedListClass)
    ) {
      return false;
    }
    return Boolean(
      node.closest?.(
        '.ashbyfilter-panel, .ashbyfilter-detail-card, .ashbyfilter-popover, .ashbyfilter-dropdown, .ashbyfilter-toast, .ashbyfilter-badge, .ashbyfilter-match-badge, .ashbyfilter-triage-pill, .ashbyfilter-row-actions, .ashbyfilter-viewed-dot',
      ),
    );
  }

  function onMutations(records) {
    for (const r of records) {
      if (isOwnNode(r.target)) continue;
      if (r.type === 'childList') {
        const nodes = [...r.addedNodes, ...r.removedNodes];
        if (nodes.length && nodes.every(isOwnNode)) continue;
      }
      schedule();
      return;
    }
  }

  function syncStorageValues(values, fromStorageEvent = false) {
    let changed = false;
    let shouldReloadRoute = false;

    if (Object.prototype.hasOwnProperty.call(values, storageKeys.limit)) {
      const incoming = validLimit(values[storageKeys.limit]);
      if (incoming !== limit) {
        limit = incoming;
        showAll = false;
        changed = true;
      }
    }
    if (Object.prototype.hasOwnProperty.call(values, storageKeys.hideUnlisted)) {
      const incoming = Boolean(values[storageKeys.hideUnlisted]);
      if (incoming !== hideUnlisted) {
        hideUnlisted = incoming;
        showAll = false;
        changed = true;
      }
    }
    if (Object.prototype.hasOwnProperty.call(values, storageKeys.showDetail)) {
      const incoming = values[storageKeys.showDetail] !== false;
      if (incoming !== showDetail) {
        showDetail = incoming;
        changed = true;
      }
    }
    if (Object.prototype.hasOwnProperty.call(values, storageKeys.sortMode)) {
      const incoming = values[storageKeys.sortMode] === 'match' ? 'match' : 'board';
      if (incoming !== sortMode) {
        sortMode = incoming;
        changed = true;
      }
    }
    if (Object.prototype.hasOwnProperty.call(values, storageKeys.matchedOnly)) {
      const incoming = Boolean(values[storageKeys.matchedOnly]);
      if (incoming !== matchedOnly) {
        matchedOnly = incoming;
        showAll = false;
        changed = true;
      }
    }
    if (Object.prototype.hasOwnProperty.call(values, storageKeys.triage)) {
      triageMap = values[storageKeys.triage] && typeof values[storageKeys.triage] === 'object'
        ? values[storageKeys.triage]
        : {};
      changed = true;
    }
    if (
      fromStorageEvent &&
      (Object.prototype.hasOwnProperty.call(values, storageKeys.profiles) ||
        Object.prototype.hasOwnProperty.call(values, storageKeys.legacyProfile))
    ) {
      shouldReloadRoute = true;
    }

    if (shouldReloadRoute && route) {
      void loadRoute();
    } else if (changed || !fromStorageEvent) {
      schedule();
    }
  }

  chrome.storage.local
    .get([
      storageKeys.limit,
      storageKeys.hideUnlisted,
      storageKeys.showDetail,
      storageKeys.sortMode,
      storageKeys.matchedOnly,
      storageKeys.triage,
    ])
    .then(values => syncStorageValues(values, false))
    .catch(() => {});

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const next = {};
    for (const key of Object.values(storageKeys)) {
      if (changes[key]) next[key] = changes[key].newValue;
    }
    if (Object.keys(next).length) syncStorageValues(next, true);
  });

  new MutationObserver(onMutations).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href'],
  });

  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (activeBadge) hidePopover();
      if (openDropdownKind) closeDropdown();
    }
  });
  window.addEventListener('scroll', () => {
    if (activeBadge) hidePopover();
    if (openDropdownKind) closeDropdown();
  }, { passive: true });
  document.addEventListener(
    'pointerdown',
    event => {
      if (event.pointerType === 'touch') {
        lastTouchTime = Date.now();
      }
      const target = event.target instanceof Element ? event.target : null;
      if (
        activeBadge &&
        !(target && target.closest('.ashbyfilter-badge, .ashbyfilter-match-badge, .ashbyfilter-popover'))
      ) {
        hidePopover();
      }
      if (
        openDropdownKind &&
        !(target && target.closest('.ashbyfilter-dropdown, .ashbyfilter-pill-btn, .ashbyfilter-detail-profile-btn'))
      ) {
        closeDropdown();
      }
    },
    { capture: true },
  );
  document.addEventListener(
    'touchstart',
    () => {
      lastTouchTime = Date.now();
    },
    { capture: true, passive: true },
  );

  window.navigation?.addEventListener('currententrychange', schedule);
  window.addEventListener('popstate', schedule);
  window.addEventListener('pageshow', schedule);
  schedule();
})();
