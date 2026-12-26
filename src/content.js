(() => {
  const boardPattern = /^\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i;
  const jobPattern = /^\/([^/]+)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i;
  const hiddenClass = 'ashbyfilter-hidden';
  const badgeWrapClass = 'ashbyfilter-badges';
  const badgeClass = 'ashbyfilter-badge';
  const sortedContainerClass = 'ashbyfilter-sorted-container';
  const maxYearsCap = 99;

  const SENIORITY_OPTIONS = [
    ['', 'Any level'],
    ['entry', 'Entry-level (0–2 YOE)'],
    ['mid', 'Mid or lower'],
    ['senior', 'Senior or lower'],
    ['staff', 'Staff or lower'],
  ];

  const WORK_MODE_OPTIONS = [
    ['', 'Any mode'],
    ['remote', 'Remote'],
    ['hybrid', 'Hybrid'],
    ['onsite', 'On-site'],
  ];

  const ROLE_FAMILY_OPTIONS = [
    ['', 'Any role family'],
    ['engineering', 'Engineering'],
    ['product', 'Product'],
    ['design', 'Design'],
    ['data_ml', 'Data / ML'],
    ['security', 'Security'],
    ['gtm_sales', 'GTM / Sales'],
    ['operations', 'Operations'],
    ['people_legal_finance', 'People / Legal / Finance'],
  ];

  const EMPLOYMENT_OPTIONS = [
    ['', 'Any type'],
    ['FullTime', 'Full-time'],
    ['Intern', 'Intern'],
    ['Contract', 'Contract'],
    ['PartTime', 'Part-time'],
  ];

  let board = null;
  let pageState = 'loading';
  let jobs = new Map();
  let hasProfile = false;
  let prefs = {
    maxYears: null,
    maxSeniority: null,
    workModes: [],
    locationQuery: '',
    employmentTypes: [],
    roleFamilies: [],
    entryLevelOnly: false,
    sortByBestMatch: false,
  };
  let showAll = false;
  let queued = false;
  let requestNumber = 0;
  let ui;

  const annotated = new Map();
  const touchedContainers = new Set();

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function validLimit(value) {
    return Number.isInteger(value) && value >= 0 && value <= maxYearsCap ? value : null;
  }

  function makeSelect(labelText, options, onChange) {
    const label = element('label', 'ashbyfilter-label');
    const select = element('select', 'ashbyfilter-select');
    for (const [val, text] of options) {
      const opt = element('option', null, text);
      opt.value = val;
      select.append(opt);
    }
    select.addEventListener('change', event => {
      if (!event.isTrusted) return;
      onChange(select.value);
    });
    label.append(element('span', null, labelText), select);
    return { label, select };
  }

  function syncControlsFromPrefs() {
    if (!ui) return;
    ui.maxYearsInput.value = prefs.maxYears ?? '';
    ui.senioritySelect.value = prefs.maxSeniority ?? '';
    ui.workModeSelect.value = prefs.workModes[0] ?? '';
    ui.locationInput.value = prefs.locationQuery ?? '';
    ui.employmentSelect.value = prefs.employmentTypes[0] ?? '';
    ui.roleFamilySelect.value = prefs.roleFamilies[0] ?? '';
    ui.entryOnlyCheckbox.checked = Boolean(prefs.entryLevelOnly);
    ui.sortButton.hidden = !hasProfile;
    ui.sortButton.setAttribute('aria-pressed', String(Boolean(prefs.sortByBestMatch)));
    setText(ui.sortButton, prefs.sortByBestMatch ? 'Best match: ON' : 'Sort: Best match');
  }

  function persistAndRefresh() {
    showAll = false;
    chrome.runtime
      .sendMessage({ type: 'ashbyfilter:save-preferences', preferences: prefs })
      .catch(() => {});
    loadBoard(prefs);
  }

  function makeControls() {
    const panel = element('section', 'ashbyfilter-panel');
    panel.setAttribute('aria-label', 'AshbyFilter job board filters');

    const topRow = element('div', 'ashbyfilter-controls');
    const brand = element('strong', 'ashbyfilter-name', 'AshbyFilter');

    const maxYearsLabel = element('label', 'ashbyfilter-label');
    const maxYearsInput = element('input', 'ashbyfilter-input-num');
    maxYearsInput.type = 'number';
    maxYearsInput.min = '0';
    maxYearsInput.max = String(maxYearsCap);
    maxYearsInput.step = '1';
    maxYearsInput.placeholder = 'Any';
    maxYearsInput.setAttribute('aria-describedby', 'ashbyfilter-status');
    maxYearsLabel.append(element('span', null, 'Max YOE'), maxYearsInput);

    const seniority = makeSelect('Max level', SENIORITY_OPTIONS, val => {
      prefs = { ...prefs, maxSeniority: val || null };
      persistAndRefresh();
    });

    const workMode = makeSelect('Mode', WORK_MODE_OPTIONS, val => {
      prefs = { ...prefs, workModes: val ? [val] : [] };
      persistAndRefresh();
    });

    const locationLabel = element('label', 'ashbyfilter-label');
    const locationInput = element('input', 'ashbyfilter-input-text');
    locationInput.type = 'search';
    locationInput.placeholder = 'SF, NYC, Remote';
    locationLabel.append(element('span', null, 'Location'), locationInput);

    const roleFamily = makeSelect('Family', ROLE_FAMILY_OPTIONS, val => {
      prefs = { ...prefs, roleFamilies: val ? [val] : [] };
      persistAndRefresh();
    });

    const employment = makeSelect('Type', EMPLOYMENT_OPTIONS, val => {
      prefs = { ...prefs, employmentTypes: val ? [val] : [] };
      persistAndRefresh();
    });

    const entryOnlyLabel = element('label', 'ashbyfilter-label ashbyfilter-checkbox');
    const entryOnlyCheckbox = element('input');
    entryOnlyCheckbox.type = 'checkbox';
    entryOnlyLabel.append(entryOnlyCheckbox, element('span', null, 'Entry-level preset'));

    const sortButton = element('button', 'ashbyfilter-button', 'Sort: Best match');
    sortButton.type = 'button';
    sortButton.hidden = true;

    const toggle = element('button', 'ashbyfilter-button', 'Show all');
    toggle.type = 'button';
    toggle.hidden = true;

    const profileBtn = element('button', 'ashbyfilter-button', 'Manage Profile');
    profileBtn.type = 'button';

    const retry = element('button', 'ashbyfilter-button', 'Retry');
    retry.type = 'button';
    retry.hidden = true;

    const status = element('p', 'ashbyfilter-status');
    status.id = 'ashbyfilter-status';
    status.setAttribute('role', 'status');

    maxYearsInput.addEventListener('change', event => {
      if (!event.isTrusted) return;
      prefs = { ...prefs, maxYears: validLimit(maxYearsInput.valueAsNumber) };
      maxYearsInput.value = prefs.maxYears ?? '';
      persistAndRefresh();
    });

    let locTimer = null;
    locationInput.addEventListener('input', event => {
      if (!event.isTrusted) return;
      clearTimeout(locTimer);
      locTimer = setTimeout(() => {
        prefs = { ...prefs, locationQuery: locationInput.value.trim() };
        persistAndRefresh();
      }, 220);
    });

    entryOnlyCheckbox.addEventListener('change', event => {
      if (!event.isTrusted) return;
      prefs = { ...prefs, entryLevelOnly: entryOnlyCheckbox.checked };
      persistAndRefresh();
    });

    sortButton.addEventListener('click', event => {
      if (!event.isTrusted) return;
      prefs = { ...prefs, sortByBestMatch: !prefs.sortByBestMatch };
      syncControlsFromPrefs();
      chrome.runtime
        .sendMessage({ type: 'ashbyfilter:save-preferences', preferences: prefs })
        .catch(() => {});
      schedule();
    });

    toggle.addEventListener('click', event => {
      if (!event.isTrusted) return;
      showAll = !showAll;
      schedule();
    });

    profileBtn.addEventListener('click', event => {
      if (!event.isTrusted) return;
      chrome.runtime.sendMessage({ type: 'ashbyfilter:open-profile' }).catch(() => {});
    });

    retry.addEventListener('click', event => {
      if (event.isTrusted) loadBoard();
    });

    topRow.append(
      brand,
      maxYearsLabel,
      seniority.label,
      workMode.label,
      locationLabel,
      roleFamily.label,
      employment.label,
      entryOnlyLabel,
      sortButton,
      toggle,
      profileBtn,
      retry,
    );
    panel.append(topRow, status);

    return {
      panel,
      maxYearsInput,
      senioritySelect: seniority.select,
      workModeSelect: workMode.select,
      locationInput,
      roleFamilySelect: roleFamily.select,
      employmentSelect: employment.select,
      entryOnlyCheckbox,
      sortButton,
      toggle,
      profileBtn,
      retry,
      status,
    };
  }

  function clearSorting() {
    for (const container of touchedContainers) {
      container.classList.remove(sortedContainerClass);
      for (const child of container.children) {
        if (child.style?.order) child.style.order = '';
      }
    }
    touchedContainers.clear();
  }

  function removeAnnotation(link) {
    const annotation = annotated.get(link);
    if (!annotation) return;
    annotation.badgeWrap.remove();
    annotation.row.classList.remove(hiddenClass);
    annotation.row.style.order = '';
    annotated.delete(link);
  }

  function resetPage() {
    requestNumber += 1;
    clearSorting();
    for (const link of [...annotated.keys()]) removeAnnotation(link);
    ui?.panel.remove();
    ui = undefined;
    showAll = false;
    jobs = new Map();
    hasProfile = false;
  }

  async function loadBoard(overrideFilters) {
    if (!board) return;
    const request = ++requestNumber;
    if (jobs.size === 0) {
      pageState = 'loading';
      schedule();
    }
    let response;
    try {
      const payload = overrideFilters
        ? { type: 'ashbyfilter:get-board-data', filters: overrideFilters }
        : { type: 'ashbyfilter:get-board-data' };
      response = await chrome.runtime.sendMessage(payload);
    } catch {
      // Disconnected worker leaves native listings completely visible and usable.
    }
    if (request !== requestNumber) return;
    if (response?.ok) {
      pageState = 'ready';
      hasProfile = Boolean(response.hasProfile);
      if (response.preferences && !overrideFilters) {
        prefs = { ...prefs, ...response.preferences };
      }
      jobs = new Map((response.jobs ?? []).map(job => [job.id, job]));
      syncControlsFromPrefs();
    } else {
      pageState = 'error';
      jobs = new Map();
    }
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

  function yoeBadgeText(exp) {
    if (!exp) return 'YOE unavailable';
    if (exp.kind === 'unspecified') return 'YOE not listed';
    if (exp.kind === 'review') return 'YOE · Review';
    let range = String(exp.minimum);
    if (exp.maximum !== null && exp.maximum !== undefined) range += '–' + exp.maximum;
    else if (exp.openEnded) range += '+';
    const preference = exp.kind === 'preferred' ? ' preferred' : '';
    return range + ' YOE' + preference;
  }

  function metaChipText(job) {
    if (!job) return '';
    const parts = [];
    if (job.seniority?.level && job.seniority.level !== 'unknown') {
      const lvl = job.seniority.level;
      parts.push(lvl.charAt(0).toUpperCase() + lvl.slice(1));
    }
    if (job.workMode && job.workMode !== 'unknown') {
      parts.push(job.workMode === 'onsite' ? 'On-site' : job.workMode.charAt(0).toUpperCase() + job.workMode.slice(1));
    }
    return parts.join(' · ');
  }

  function annotate(link, id, boardIndex) {
    const title = link.querySelector('.ashby-job-posting-brief-title, h2, h3, h4') ?? link;
    const item = link.closest('li');
    const row = item?.querySelectorAll('a[href]').length === 1 ? item : link;

    let annotation = annotated.get(link);
    if (annotation && (annotation.row !== row || annotation.badgeWrap.parentNode !== title)) {
      removeAnnotation(link);
      annotation = undefined;
    }

    if (!annotation) {
      const badgeWrap = element('span', badgeWrapClass);
      const yoeBadge = element('span', badgeClass);
      const metaBadge = element('span', `${badgeClass} ashbyfilter-badge-meta`);
      const fitBadge = element('span', `${badgeClass} ashbyfilter-badge-fit`);
      const inspectBtn = element('button', 'ashbyfilter-inspect-btn', 'Inspect & Tailor');
      inspectBtn.type = 'button';
      inspectBtn.addEventListener('click', event => {
        if (!event.isTrusted) return;
        event.preventDefault();
        event.stopPropagation();
        const currentId = annotated.get(link)?.id;
        if (!currentId) return;
        chrome.runtime.sendMessage({ type: 'ashbyfilter:open-inspector', jobId: currentId }).catch(() => {});
      });

      badgeWrap.append(yoeBadge, metaBadge, fitBadge, inspectBtn);
      title.append(badgeWrap);
      annotation = { badgeWrap, yoeBadge, metaBadge, fitBadge, inspectBtn, row, id, boardIndex };
      annotated.set(link, annotation);
    }

    annotation.id = id;
    annotation.boardIndex = boardIndex;
    const job = jobs.get(id);
    const exp = job?.experience;
    setText(annotation.yoeBadge, yoeBadgeText(exp));
    const tooltip = exp?.evidence ?? 'Experience information from the job description';
    if (annotation.yoeBadge.title !== tooltip) annotation.yoeBadge.title = tooltip;

    const metaText = metaChipText(job);
    annotation.metaBadge.hidden = !metaText;
    if (metaText) setText(annotation.metaBadge, metaText);

    if (job?.fitSummary) {
      annotation.fitBadge.hidden = false;
      setText(
        annotation.fitBadge,
        `${job.fitSummary.recommendedScore}% · ${job.fitSummary.recommendedTrackLabel}`,
      );
      annotation.fitBadge.title = `${job.fitSummary.matchedSkillCount} matched skills, ${job.fitSummary.matchedProjectCount} matched project tags`;
    } else {
      annotation.fitBadge.hidden = true;
    }

    const isHiddenByFilter = Boolean(job?.filterDecision?.hidden);
    row.classList.toggle(hiddenClass, isHiddenByFilter && !showAll);
    return { isHiddenByFilter, row, fitScore: job?.fitSummary?.recommendedScore ?? -1, boardIndex };
  }

  function applyReversibleSorting(rowInfos) {
    clearSorting();
    if (!prefs.sortByBestMatch || !hasProfile || showAll) return;

    const byContainer = new Map();
    for (const info of rowInfos) {
      const container = info.row.parentElement;
      if (!container) continue;
      if (!byContainer.has(container)) byContainer.set(container, []);
      byContainer.get(container).push(info);
    }

    for (const [container, items] of byContainer.entries()) {
      if (items.length < 2) continue;
      container.classList.add(sortedContainerClass);
      touchedContainers.add(container);

      const rowSet = new Set(items.map(i => i.row));
      const children = [...container.children];
      const firstJobIdx = children.findIndex(child => rowSet.has(child));
      // Keep non-job header siblings before job rows, and footer/pagination siblings after job rows
      for (let cIdx = 0; cIdx < children.length; cIdx += 1) {
        const child = children[cIdx];
        if (!rowSet.has(child)) {
          child.style.order = cIdx < firstJobIdx ? '-1' : String(items.length + 1);
        }
      }

      const sorted = items
        .slice()
        .sort((a, b) => (b.fitScore - a.fitScore) || (a.boardIndex - b.boardIndex));
      sorted.forEach((info, idx) => {
        info.row.style.order = String(idx);
      });
    }
  }

  function mountPanel(links) {
    if (ui?.panel.isConnected) return;
    const firstLink = links.keys().next().value;
    const heading = document.querySelector('.ashby-job-board-heading, main h1, #root h1, h1');
    const main = firstLink?.closest('main') ?? document.querySelector('main');
    if (!heading && !main && !firstLink) return;
    ui ??= makeControls();
    syncControlsFromPrefs();
    if (heading && !heading.closest('a')) heading.after(ui.panel);
    else if (main) main.prepend(ui.panel);
    else firstLink?.parentElement?.before(ui.panel);
  }

  function render() {
    const currentBoard = location.pathname.match(boardPattern)?.[1] ?? null;
    if (currentBoard !== board) {
      resetPage();
      board = currentBoard;
      if (board) loadBoard();
    }
    if (!board) return;
    const links = jobLinks(board);
    mountPanel(links);
    if (!ui) return;

    for (const link of [...annotated.keys()]) {
      if (!links.has(link) || pageState !== 'ready') removeAnnotation(link);
    }

    const controlsDisabled = pageState !== 'ready';
    ui.retry.hidden = pageState !== 'error';
    ui.maxYearsInput.disabled = controlsDisabled;
    ui.senioritySelect.disabled = controlsDisabled;
    ui.workModeSelect.disabled = controlsDisabled;
    ui.locationInput.disabled = controlsDisabled;
    ui.roleFamilySelect.disabled = controlsDisabled;
    ui.employmentSelect.disabled = controlsDisabled;
    ui.entryOnlyCheckbox.disabled = controlsDisabled;
    ui.sortButton.disabled = controlsDisabled;

    if (pageState !== 'ready') {
      clearSorting();
      ui.toggle.hidden = true;
      setText(
        ui.status,
        pageState === 'loading'
          ? 'Reading job metadata & requirements…'
          : 'Couldn’t load Ashby job feed. All native listings remain visible.',
      );
      return;
    }

    const shownJobs = new Set(links.values());
    const hiddenIds = new Set();
    const rowInfos = [];
    let idx = 0;
    for (const [link, id] of links) {
      const info = annotate(link, id, idx);
      idx += 1;
      rowInfos.push(info);
      if (info.isHiddenByFilter) hiddenIds.add(id);
    }

    applyReversibleSorting(rowInfos);
    ui.sortButton.hidden = !hasProfile;
    ui.toggle.hidden = hiddenIds.size === 0;
    setText(ui.toggle, showAll ? 'Apply filters' : 'Show all');

    if (!shownJobs.size) {
      setText(ui.status, 'No job listings on this page.');
    } else if (showAll && hiddenIds.size) {
      setText(ui.status, `Showing all ${shownJobs.size} roles (filters temporarily bypassed).`);
    } else if (hiddenIds.size > 0) {
      setText(
        ui.status,
        `Showing ${shownJobs.size - hiddenIds.size} of ${shownJobs.size} roles (${hiddenIds.size} hidden by your filters).`,
      );
    } else {
      setText(
        ui.status,
        hasProfile
          ? `Showing all ${shownJobs.size} roles with local multi-track fit badges.`
          : `Showing all ${shownJobs.size} roles. Adjust filters or open Manage Profile for local fit matching.`,
      );
    }
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      render();
    });
  }

  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href'],
  });
  window.navigation?.addEventListener('currententrychange', schedule);
  window.addEventListener('popstate', schedule);
  window.addEventListener('pageshow', schedule);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && board) {
      loadBoard();
    }
  });
  schedule();
})();
