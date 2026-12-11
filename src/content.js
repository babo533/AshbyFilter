(() => {
  const boardPattern = /^\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i;
  const jobPattern = /^\/([^/]+)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i;
  const storageKey = 'ashbyFilterMaxYears';
  const hiddenClass = 'ashbyfilter-hidden';
  const badgeClass = 'ashbyfilter-badge';
  const maxYears = 99;

  let board = null;
  let pageState = 'loading';
  let jobs = new Map();
  let limit = null;
  let showAll = false;
  let queued = false;
  let requestNumber = 0;
  let ui;

  const annotated = new Map();

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function validLimit(value) {
    return Number.isInteger(value) && value >= 0 && value <= maxYears ? value : null;
  }

  function makeControls() {
    const panel = element('section', 'ashbyfilter-panel');
    panel.setAttribute('aria-label', 'AshbyFilter years of experience');
    const controls = element('div', 'ashbyfilter-controls');
    const label = element('label', 'ashbyfilter-label');
    const input = element('input');
    input.type = 'number';
    input.min = '0';
    input.max = String(maxYears);
    input.step = '1';
    input.placeholder = 'Any';
    input.value = limit ?? '';
    input.setAttribute('aria-describedby', 'ashbyfilter-status');
    label.append(element('span', null, 'Max required years'), input);

    const toggle = element('button', 'ashbyfilter-button', 'Show all');
    toggle.type = 'button';
    toggle.hidden = true;
    const retry = element('button', 'ashbyfilter-button', 'Retry');
    retry.type = 'button';
    retry.hidden = true;
    const status = element('p', 'ashbyfilter-status');
    status.id = 'ashbyfilter-status';
    status.setAttribute('role', 'status');

    input.addEventListener('input', event => {
      if (!event.isTrusted) return;
      limit = validLimit(input.valueAsNumber);
      showAll = false;
      schedule();
    });
    input.addEventListener('change', event => {
      if (!event.isTrusted) return;
      limit = validLimit(input.valueAsNumber);
      input.value = limit ?? '';
      chrome.storage.local.set({ [storageKey]: limit }).catch(() => {});
      schedule();
    });
    toggle.addEventListener('click', event => {
      if (!event.isTrusted) return;
      showAll = !showAll;
      schedule();
    });
    retry.addEventListener('click', event => {
      if (event.isTrusted) loadBoard();
    });

    controls.append(element('strong', 'ashbyfilter-name', 'AshbyFilter'), label, toggle, retry);
    panel.append(controls, status);
    return { panel, input, toggle, retry, status };
  }

  function removeAnnotation(link) {
    const annotation = annotated.get(link);
    annotation.badge.remove();
    annotation.row.classList.remove(hiddenClass);
    annotated.delete(link);
  }

  function resetPage() {
    requestNumber += 1;
    for (const link of annotated.keys()) removeAnnotation(link);
    ui?.panel.remove();
    ui = undefined;
    showAll = false;
    jobs = new Map();
  }

  async function loadBoard() {
    if (!board) return;
    const request = ++requestNumber;
    pageState = 'loading';
    schedule();
    let response;
    try {
      response = await chrome.runtime.sendMessage({ type: 'ashbyfilter:get-experience' });
    } catch {
      // A disconnected worker or a missing host permission also leaves listings visible.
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

  function badgeText(job) {
    if (!job) return 'YOE unavailable';
    if (job.kind === 'unspecified') return 'YOE not listed';
    if (job.kind === 'review') return 'YOE · Review';
    let range = String(job.minimum);
    if (job.maximum !== null) range += '–' + job.maximum;
    else if (job.openEnded) range += '+';
    const preference = job.kind === 'preferred' ? ' preferred' : '';
    return range + ' YOE' + preference;
  }

  function annotate(link, id) {
    const title = link.querySelector('.ashby-job-posting-brief-title, h2, h3, h4') ?? link;
    // Ashby's job card is a link. A single-link list item may also wrap it.
    const item = link.closest('li');
    const row = item?.querySelectorAll('a[href]').length === 1 ? item : link;
    let annotation = annotated.get(link);
    if (annotation && (annotation.row !== row || annotation.badge.parentNode !== title)) {
      removeAnnotation(link);
      annotation = undefined;
    }
    if (!annotation) {
      const badge = element('span', badgeClass);
      title.append(badge);
      annotation = { badge, row };
      annotated.set(link, annotation);
    }
    const job = jobs.get(id);
    setText(annotation.badge, badgeText(job));
    const tooltip = job?.evidence ?? 'Experience information from the job description';
    if (annotation.badge.title !== tooltip) annotation.badge.title = tooltip;
    const aboveLimit = Boolean(job?.filterable && limit !== null && job.minimum > limit);
    row.classList.toggle(hiddenClass, aboveLimit && !showAll);
    return aboveLimit;
  }

  function mountPanel(links) {
    if (ui?.panel.isConnected) return;
    const firstLink = links.keys().next().value;
    const heading = document.querySelector('.ashby-job-board-heading, main h1, #root h1, h1');
    const main = firstLink?.closest('main') ?? document.querySelector('main');
    if (!heading && !main && !firstLink) return;
    ui ??= makeControls();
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

    for (const link of annotated.keys()) {
      if (!links.has(link) || pageState !== 'ready') removeAnnotation(link);
    }
    ui.retry.hidden = pageState !== 'error';
    ui.input.disabled = pageState !== 'ready';
    if (pageState !== 'ready') {
      ui.toggle.hidden = true;
      setText(ui.status, pageState === 'loading'
        ? 'Reading experience requirements…'
        : 'Couldn’t load experience requirements. All roles are visible.');
      return;
    }

    const shownJobs = new Set(links.values());
    const aboveLimit = new Set();
    for (const [link, id] of links) {
      if (annotate(link, id)) aboveLimit.add(id);
    }
    ui.toggle.hidden = aboveLimit.size === 0;
    setText(ui.toggle, showAll ? 'Apply filter' : 'Show all');
    if (!shownJobs.size) {
      setText(ui.status, 'No job listings on this page.');
    } else if (showAll && aboveLimit.size) {
      setText(ui.status, 'Showing all ' + shownJobs.size + ' roles.');
    } else if (limit === null) {
      setText(ui.status, 'Enter a limit to hide roles with higher requirements.');
    } else {
      setText(ui.status, 'Showing ' + (shownJobs.size - aboveLimit.size) + ' of ' +
        shownJobs.size + ' roles. ' + aboveLimit.size + ' hidden by your limit.');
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

  function syncLimit(value) {
    limit = validLimit(value);
    if (ui) ui.input.value = limit ?? '';
    showAll = false;
    schedule();
  }

  chrome.storage.local.get(storageKey).then(values => syncLimit(values[storageKey])).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[storageKey]) syncLimit(changes[storageKey].newValue);
  });
  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href'],
  });
  window.navigation?.addEventListener('currententrychange', schedule);
  window.addEventListener('popstate', schedule);
  window.addEventListener('pageshow', schedule);
  schedule();
})();
