(() => {
  const boardPattern = /^\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i;
  const jobPattern = /^\/([a-z0-9][a-z0-9._-]{0,99})\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/application)?\/?$/i;
  const storageKeys = {
    limit: 'ashbyFilterMaxYears',
    hideUnlisted: 'ashbyFilterHideUnlisted',
    showDetail: 'ashbyFilterShowDetail',
  };
  const hiddenClass = 'ashbyfilter-hidden';
  const overRowClass = 'ashbyfilter-row-over';
  const badgeClass = 'ashbyfilter-badge';
  const titleHostClass = 'ashbyfilter-title-host';
  const darkRootClass = 'ashbyfilter-theme-dark';
  const maxYears = 99;
  const presets = [null, 0, 2, 5, 8];

  let route = null;
  let routeKey = '';
  let pageState = 'loading';
  let jobs = new Map();
  let limit = null;
  let hideUnlisted = false;
  let showDetail = true;
  let searchQuery = '';
  let showAll = false;
  let queued = false;
  let requestNumber = 0;
  let saveTimer = null;
  let lastSavedLimit = undefined;
  let lastSavedHideUnlisted = undefined;
  let ui;
  let detailCard;
  let popover;
  let activeBadge = null;

  const annotated = new Map();
  const hiddenSectionEls = new Set();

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
  }

  function persistLimit(value) {
    clearTimeout(saveTimer);
    saveTimer = null;
    lastSavedLimit = value;
    chrome.storage.local.set({ [storageKeys.limit]: value }).catch(() => {});
  }

  function schedulePersistLimit(value) {
    clearTimeout(saveTimer);
    lastSavedLimit = value;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      chrome.storage.local.set({ [storageKeys.limit]: value }).catch(() => {});
    }, 120);
  }

  function flushPendingSave() {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
      lastSavedLimit = limit;
      chrome.storage.local.set({ [storageKeys.limit]: limit }).catch(() => {});
    }
  }

  function persistHideUnlisted(value) {
    lastSavedHideUnlisted = value;
    chrome.storage.local.set({ [storageKeys.hideUnlisted]: value }).catch(() => {});
  }

  function setLimitValue(nextLimit, immediateSave = true) {
    limit = validLimit(nextLimit);
    showAll = false;
    if (ui) ui.input.value = limit ?? '';
    if (immediateSave) persistLimit(limit);
    else schedulePersistLimit(limit);
    schedule();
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
        text: 'YOE unavailable',
        variant: 'unlisted',
        verdict: 'Could not match this posting to the board feed',
        details: ['Click the role to view the full job description.'],
        aboveLimit: false,
      };
    }
    if (job.kind === 'unspecified') {
      return {
        text: 'No YOE listed',
        variant: 'unlisted',
        verdict: 'No years-of-experience requirement found',
        details: ['AshbyFilter keeps roles without stated years visible so nothing is hidden unfairly.'],
        aboveLimit: false,
      };
    }
    if (job.kind === 'review') {
      const reason = job.reviewReason || 'Complex wording';
      const evidence = job.evidenceList?.length ? job.evidenceList : (job.evidence ? [job.evidence] : []);
      return {
        text: 'Review YOE',
        variant: 'review',
        verdict: 'Needs manual review (' + reason + ') · Kept visible',
        details: evidence.length ? evidence : ['Multiple levels or alternative qualifications detected.'],
        aboveLimit: false,
      };
    }

    const range = formatRange(job);
    const evidence = job.evidenceList?.length ? job.evidenceList : (job.evidence ? [job.evidence] : []);

    if (job.kind === 'preferred') {
      return {
        text: range + ' YOE pref.',
        variant: 'preferred',
        verdict: 'Preferred: ' + range + ' years · Kept visible',
        details: evidence,
        aboveLimit: false,
      };
    }

    if (job.upperBoundOnly) {
      return {
        text: range + ' YOE',
        variant: 'match',
        verdict: 'Early-career role (' + range + ' years) · Fits any limit',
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
        verdict += ' · Exceeds your ≤' + limit + ' yr limit';
      } else if (job.filterable) {
        variant = 'match';
        verdict += ' · Fits your ≤' + limit + ' yr limit';
      } else {
        verdict += ' · Kept visible (not stated as strict minimum)';
      }
    } else if (!job.filterable) {
      verdict += ' · Kept visible (not stated as strict minimum)';
    }
    return {
      text: range + ' YOE',
      variant,
      verdict,
      details: evidence,
      aboveLimit,
    };
  }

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

    const rect = badge.getBoundingClientRect();
    const pRect = p.root.getBoundingClientRect();
    const pad = 12;
    let top = rect.bottom + 8;
    if (top + pRect.height > window.innerHeight - pad) {
      top = rect.top - pRect.height - 8;
    }
    top = Math.max(pad, Math.min(top, window.innerHeight - pRect.height - pad));
    let left = rect.left;
    if (left + pRect.width > window.innerWidth - pad) {
      left = window.innerWidth - pRect.width - pad;
    }
    left = Math.max(pad, left);
    p.root.style.top = Math.round(top) + 'px';
    p.root.style.left = Math.round(left) + 'px';
  }

  function hidePopover() {
    activeBadge = null;
    if (popover) popover.root.hidden = true;
  }

  function makeControls() {
    const panel = element('section', 'ashbyfilter-panel');
    panel.setAttribute('aria-label', 'AshbyFilter job filtering controls');

    const controls = element('div', 'ashbyfilter-controls');

    const brand = element('div', 'ashbyfilter-brand');
    const dot = element('span', 'ashbyfilter-brand-dot');
    dot.setAttribute('aria-hidden', 'true');
    const title = element('strong', 'ashbyfilter-name', 'AshbyFilter');
    brand.append(dot, title);

    const inputWrap = element('div', 'ashbyfilter-input-wrap');
    const label = element('label', 'ashbyfilter-label');
    const labelText = element('span', 'ashbyfilter-label-text', 'Max YOE');
    const inputBox = element('div', 'ashbyfilter-input-box');
    const input = element('input', 'ashbyfilter-input');
    input.type = 'number';
    input.min = '0';
    input.max = String(maxYears);
    input.step = '1';
    input.placeholder = 'Any';
    input.value = limit ?? '';
    input.setAttribute('aria-label', 'Maximum required years of experience');
    input.setAttribute('aria-describedby', 'ashbyfilter-status');

    const clearLimitBtn = element('button', 'ashbyfilter-clear-btn', '×');
    clearLimitBtn.type = 'button';
    clearLimitBtn.setAttribute('aria-label', 'Clear max years limit');
    clearLimitBtn.hidden = limit === null;

    inputBox.append(input, clearLimitBtn);
    label.append(labelText, inputBox);
    inputWrap.append(label);

    const presetGroup = element('div', 'ashbyfilter-presets');
    presetGroup.setAttribute('role', 'group');
    presetGroup.setAttribute('aria-label', 'Quick max years presets');
    const presetButtons = new Map();
    for (const val of presets) {
      const text = val === null ? 'Any' : String(val);
      const btn = element('button', 'ashbyfilter-chip', text);
      btn.type = 'button';
      btn.setAttribute('aria-label', val === null ? 'No experience limit' : 'Max ' + val + ' years');
      btn.addEventListener('click', event => {
        if (!event.isTrusted) return;
        setLimitValue(val, true);
      });
      presetButtons.set(val, btn);
      presetGroup.append(btn);
    }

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

    const hideUnlistedBtn = element('button', 'ashbyfilter-chip ashbyfilter-chip--unlisted', 'Hide unlisted');
    hideUnlistedBtn.type = 'button';
    hideUnlistedBtn.setAttribute('aria-pressed', String(hideUnlisted));
    hideUnlistedBtn.title = 'Hide postings that do not state years of experience';

    const toggle = element('button', 'ashbyfilter-button ashbyfilter-button--toggle', 'Show all');
    toggle.type = 'button';
    toggle.hidden = true;
    toggle.setAttribute('aria-pressed', 'false');

    const retry = element('button', 'ashbyfilter-button ashbyfilter-button--primary', 'Retry');
    retry.type = 'button';
    retry.hidden = true;

    const statusRow = element('div', 'ashbyfilter-status-row');
    const status = element('p', 'ashbyfilter-status');
    status.id = 'ashbyfilter-status';
    status.setAttribute('role', 'status');
    const breakdown = element('div', 'ashbyfilter-breakdown');
    statusRow.append(status, breakdown);

    const emptyState = element('div', 'ashbyfilter-empty-state');
    emptyState.hidden = true;
    const emptyText = element('span', 'ashbyfilter-empty-text');
    const emptyActions = element('div', 'ashbyfilter-empty-actions');
    const emptyShowAll = element('button', 'ashbyfilter-button', 'Show all hidden');
    emptyShowAll.type = 'button';
    const emptyReset = element('button', 'ashbyfilter-button ashbyfilter-button--primary', 'Reset AshbyFilter');
    emptyReset.type = 'button';
    emptyActions.append(emptyShowAll, emptyReset);
    emptyState.append(emptyText, emptyActions);

    input.addEventListener('input', event => {
      if (!event.isTrusted) return;
      const raw = input.value.trim();
      const parsed = clampLimitInput(raw);
      if (raw !== '' && parsed === null) return;
      setLimitValue(parsed, true);
    });
    input.addEventListener('change', event => {
      if (!event.isTrusted) return;
      const raw = input.value.trim();
      const parsed = clampLimitInput(raw);
      setLimitValue(parsed, true);
    });
    clearLimitBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      setLimitValue(null, true);
      input.focus();
    });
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
    hideUnlistedBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      hideUnlisted = !hideUnlisted;
      showAll = false;
      persistHideUnlisted(hideUnlisted);
      schedule();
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
      hideUnlisted = false;
      persistHideUnlisted(false);
      setLimitValue(null, true);
    });
    retry.addEventListener('click', event => {
      if (event.isTrusted) loadRoute();
    });

    controls.append(
      brand,
      inputWrap,
      presetGroup,
      searchWrap,
      hideUnlistedBtn,
      toggle,
      retry,
    );
    panel.append(controls, statusRow, emptyState);

    return {
      panel,
      input,
      clearLimitBtn,
      presetButtons,
      searchInput,
      clearSearchBtn,
      hideUnlistedBtn,
      toggle,
      retry,
      status,
      breakdown,
      emptyState,
      emptyText,
    };
  }

  function removeAnnotation(link) {
    const annotation = annotated.get(link);
    if (!annotation) return;
    if (activeBadge === annotation.badge) hidePopover();
    annotation.badge.remove();
    annotation.title?.classList.remove(titleHostClass);
    annotation.row.classList.remove(hiddenClass, overRowClass);
    annotated.delete(link);
  }

  function restoreSections() {
    for (const el of hiddenSectionEls) {
      el.classList.remove(hiddenClass);
    }
    hiddenSectionEls.clear();
  }

  function resetPage() {
    requestNumber += 1;
    hidePopover();
    restoreSections();
    for (const link of [...annotated.keys()]) removeAnnotation(link);
    ui?.panel.remove();
    ui = undefined;
    detailCard?.card.remove();
    detailCard = undefined;
    showAll = false;
    searchQuery = '';
    jobs = new Map();
  }

  async function loadRoute() {
    if (!route) return;
    const request = ++requestNumber;
    pageState = 'loading';
    schedule();
    let response;
    try {
      response = await chrome.runtime.sendMessage({ type: 'ashbyfilter:get-experience' });
    } catch {
      // Disconnected worker or transient error leaves listings visible.
    }
    if (request !== requestNumber) return;
    pageState = response?.ok ? 'ready' : 'error';
    jobs = new Map((response?.jobs ?? []).map(job => [job.id, job]));
    schedule();
  }

  function jobLinks(currentBoard) {
    const links = new Map();
    for (const link of document.querySelectorAll('a[href]')) {
      if (link.origin !== location.origin) continue;
      const match = link.pathname.match(jobPattern);
      if (match?.[1].toLowerCase() === currentBoard.toLowerCase()) {
        links.set(link, match[2].toLowerCase());
      }
    }
    return links;
  }

  function findRowText(row, badge) {
    const full = row.textContent || '';
    const badgeText = badge?.textContent || '';
    if (!badgeText) return full.toLowerCase();
    const idx = full.lastIndexOf(badgeText);
    const cleaned = idx === -1 ? full : full.slice(0, idx) + ' ' + full.slice(idx + badgeText.length);
    return cleaned.toLowerCase();
  }

  function annotate(link, id) {
    const title = link.querySelector('.ashby-job-posting-brief-title, h2, h3, h4') ?? link;
    const item = link.closest('li');
    const row = item?.querySelectorAll('a[href]').length === 1 ? item : link;
    let annotation = annotated.get(link);
    if (annotation && (annotation.row !== row || annotation.badge.parentNode !== title)) {
      removeAnnotation(link);
      annotation = undefined;
    }

    const job = jobs.get(id);
    const info = badgeInfo(job);

    if (!annotation) {
      const badge = element('span', badgeClass);
      badge.tabIndex = 0;
      badge.setAttribute('aria-describedby', 'ashbyfilter-popover');
      const show = () => {
        const latest = annotated.get(link)?.info;
        if (latest) showPopoverForBadge(badge, latest);
      };
      badge.addEventListener('mouseenter', show);
      badge.addEventListener('focus', show);
      badge.addEventListener('mouseleave', () => {
        if (activeBadge === badge) hidePopover();
      });
      badge.addEventListener('blur', () => {
        if (activeBadge === badge) hidePopover();
      });
      badge.addEventListener('click', event => {
        if (window.matchMedia?.('(hover: none)').matches) {
          event.preventDefault();
          event.stopPropagation();
          if (activeBadge === badge) hidePopover();
          else show();
        }
      });
      if (title !== link) title.classList.add(titleHostClass);
      title.append(badge);
      annotation = { badge, row, title: title !== link ? title : null, info };
      annotated.set(link, annotation);
    } else {
      annotation.info = info;
    }

    setText(annotation.badge, info.text);
    annotation.badge.className = badgeClass + ' ' + badgeClass + '--' + info.variant;
    annotation.badge.setAttribute('aria-label', info.text + ' — ' + info.verdict);
    annotation.badge.removeAttribute('title');

    const hiddenByYoe = info.aboveLimit;
    const hiddenByUnlisted = Boolean(hideUnlisted && job?.kind === 'unspecified');
    const hiddenBySearch = Boolean(searchQuery && !findRowText(row, annotation.badge).includes(searchQuery));
    const shouldHide = !showAll && (hiddenByYoe || hiddenByUnlisted || hiddenBySearch);

    row.classList.toggle(hiddenClass, shouldHide);
    row.classList.toggle(overRowClass, Boolean(showAll && info.aboveLimit));

    return {
      info,
      kind: job?.kind ?? 'unavailable',
      shouldHide,
      hiddenByFilter: hiddenByYoe || hiddenByUnlisted || hiddenBySearch,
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

  function makeDetailCard() {
    const card = element('section', 'ashbyfilter-detail-card');
    card.setAttribute('aria-label', 'AshbyFilter role experience summary');
    const head = element('div', 'ashbyfilter-detail-head');
    const left = element('div', 'ashbyfilter-detail-left');
    const dot = element('span', 'ashbyfilter-brand-dot');
    dot.setAttribute('aria-hidden', 'true');
    const brand = element('strong', 'ashbyfilter-name', 'AshbyFilter');
    const badge = element('span', badgeClass);
    left.append(dot, brand, badge);
    const verdict = element('span', 'ashbyfilter-detail-verdict');
    head.append(left, verdict);
    const body = element('div', 'ashbyfilter-detail-body');
    card.append(head, body);
    return { card, badge, verdict, body };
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
      setText(detailCard.badge, 'Checking YOE…');
      setText(detailCard.verdict, 'Reading job requirements');
      detailCard.body.replaceChildren();
      syncThemeClasses();
      return;
    }
    if (pageState === 'error') {
      detailCard.badge.className = badgeClass + ' ' + badgeClass + '--unlisted';
      setText(detailCard.badge, 'YOE unavailable');
      setText(detailCard.verdict, 'Could not load experience feed');
      detailCard.body.replaceChildren();
      syncThemeClasses();
      return;
    }

    const job = jobs.get(currentRoute.jobId);
    const info = badgeInfo(job);
    detailCard.badge.className = badgeClass + ' ' + badgeClass + '--' + info.variant;
    setText(detailCard.badge, info.text);
    setText(detailCard.verdict, info.verdict);
    detailCard.body.replaceChildren();
    for (const quote of info.details.slice(0, 3)) {
      detailCard.body.append(element('p', 'ashbyfilter-detail-quote', quote));
    }
    syncThemeClasses();
  }

  function renderBoard(currentRoute) {
    const links = jobLinks(currentRoute.board);
    mountPanel(links);
    if (!ui) return;

    syncThemeClasses();

    for (const link of [...annotated.keys()]) {
      if (!links.has(link) || pageState !== 'ready') removeAnnotation(link);
    }

    const ready = pageState === 'ready';
    ui.clearLimitBtn.hidden = limit === null;
    ui.clearSearchBtn.hidden = !searchQuery;
    for (const [val, btn] of ui.presetButtons) {
      const active = ready && val === limit;
      btn.classList.toggle('ashbyfilter-chip--active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    ui.hideUnlistedBtn.classList.toggle('ashbyfilter-chip--active', ready && hideUnlisted);
    ui.hideUnlistedBtn.setAttribute('aria-pressed', String(ready && hideUnlisted));

    ui.retry.hidden = pageState !== 'error';
    ui.input.disabled = !ready;
    ui.searchInput.disabled = !ready;
    ui.hideUnlistedBtn.disabled = !ready;
    for (const btn of ui.presetButtons.values()) btn.disabled = !ready;

    if (pageState !== 'ready') {
      ui.toggle.hidden = true;
      ui.emptyState.hidden = true;
      ui.breakdown.replaceChildren();
      restoreSections();
      setText(
        ui.status,
        pageState === 'loading'
          ? 'Reading experience requirements…'
          : 'Couldn’t load experience requirements. All roles are visible.',
      );
      return;
    }

    const shownJobs = new Set(links.values());
    const hiddenJobs = new Set();
    const fitJobs = new Set();
    const reviewJobs = new Set();
    const unlistedJobs = new Set();

    for (const [link, id] of links) {
      const outcome = annotate(link, id);
      if (outcome.hiddenByFilter) hiddenJobs.add(id);
      if (outcome.info.variant === 'match') fitJobs.add(id);
      else if (outcome.kind === 'review') reviewJobs.add(id);
      else if (outcome.kind === 'unspecified') unlistedJobs.add(id);
    }

    collapseEmptyDepartments(links);

    const total = shownJobs.size;
    const hiddenCount = hiddenJobs.size;
    const visibleCount = showAll ? total : total - hiddenCount;

    ui.toggle.hidden = hiddenCount === 0 && !showAll;
    ui.toggle.setAttribute('aria-pressed', String(showAll));
    ui.toggle.classList.toggle('ashbyfilter-button--active', showAll);
    setText(ui.toggle, showAll ? 'Apply filter' : 'Show all (' + hiddenCount + ')');

    if (!total) {
      setText(ui.status, 'No job listings match current page filters.');
      ui.breakdown.replaceChildren();
      ui.emptyState.hidden = true;
    } else if (showAll && hiddenCount) {
      setText(ui.status, 'Showing all ' + total + ' roles (' + hiddenCount + ' dimmed above filters).');
    } else if (limit === null && !hideUnlisted && !searchQuery) {
      setText(ui.status, 'Showing ' + total + ' roles. Pick a YOE limit or preset to filter.');
    } else {
      setText(
        ui.status,
        'Showing ' + visibleCount + ' of ' + total + ' roles' +
          (hiddenCount ? ' · ' + hiddenCount + ' hidden' : ' · 0 hidden'),
      );
    }

    ui.breakdown.replaceChildren();
    if (total > 0) {
      if (limit !== null) {
        ui.breakdown.append(element('span', 'ashbyfilter-stat ashbyfilter-stat--fit', fitJobs.size + ' fit'));
      }
      if (reviewJobs.size) {
        ui.breakdown.append(element('span', 'ashbyfilter-stat ashbyfilter-stat--review', reviewJobs.size + ' review'));
      }
      if (unlistedJobs.size) {
        ui.breakdown.append(element('span', 'ashbyfilter-stat ashbyfilter-stat--unlisted', unlistedJobs.size + ' unlisted'));
      }
    }

    if (total > 0 && visibleCount === 0 && !showAll) {
      ui.emptyState.hidden = false;
      setText(ui.emptyText, 'All ' + total + ' roles on this board are hidden by your current AshbyFilter settings.');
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
    return Boolean(
      node.closest?.(
        '.ashbyfilter-panel, .ashbyfilter-detail-card, .ashbyfilter-popover, .ashbyfilter-badge',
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
    if (Object.prototype.hasOwnProperty.call(values, storageKeys.limit)) {
      const incoming = validLimit(values[storageKeys.limit]);
      if (!fromStorageEvent || incoming !== lastSavedLimit || incoming !== limit) {
        if (incoming !== limit) {
          limit = incoming;
          if (ui) ui.input.value = limit ?? '';
          showAll = false;
          changed = true;
        }
      }
      lastSavedLimit = incoming;
    }
    if (Object.prototype.hasOwnProperty.call(values, storageKeys.hideUnlisted)) {
      const incoming = Boolean(values[storageKeys.hideUnlisted]);
      if (!fromStorageEvent || incoming !== lastSavedHideUnlisted || incoming !== hideUnlisted) {
        if (incoming !== hideUnlisted) {
          hideUnlisted = incoming;
          showAll = false;
          changed = true;
        }
      }
      lastSavedHideUnlisted = incoming;
    }
    if (Object.prototype.hasOwnProperty.call(values, storageKeys.showDetail)) {
      const incoming = values[storageKeys.showDetail] !== false;
      if (incoming !== showDetail) {
        showDetail = incoming;
        changed = true;
      }
    }
    if (changed || !fromStorageEvent) schedule();
  }

  chrome.storage.local
    .get([storageKeys.limit, storageKeys.hideUnlisted, storageKeys.showDetail])
    .then(values => syncStorageValues(values, false))
    .catch(() => {});

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const next = {};
    for (const key of [storageKeys.limit, storageKeys.hideUnlisted, storageKeys.showDetail]) {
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
    if (event.key === 'Escape' && activeBadge) hidePopover();
  });
  window.addEventListener('scroll', () => {
    if (activeBadge) hidePopover();
  }, { passive: true });
  document.addEventListener('pointerdown', flushPendingSave, { capture: true });
  window.addEventListener('pagehide', flushPendingSave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingSave();
  });

  window.navigation?.addEventListener('currententrychange', schedule);
  window.addEventListener('popstate', schedule);
  window.addEventListener('pageshow', schedule);
  schedule();
})();
