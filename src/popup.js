(() => {
  const storageKeys = {
    limit: 'ashbyFilterMaxYears',
    hideUnlisted: 'ashbyFilterHideUnlisted',
    showDetail: 'ashbyFilterShowDetail',
  };
  const maxYears = 99;

  const limitInput = document.getElementById('max-years');
  const clearBtn = document.getElementById('clear-limit');
  const limitStatus = document.getElementById('limit-status');
  const hideUnlistedInput = document.getElementById('hide-unlisted');
  const showDetailInput = document.getElementById('show-detail');
  const presetButtons = [...document.querySelectorAll('.chip[data-limit]')];

  function validLimit(value) {
    return Number.isInteger(value) && value >= 0 && value <= maxYears ? value : null;
  }

  function renderLimit(limit) {
    limitInput.value = limit ?? '';
    clearBtn.hidden = limit === null;
    limitStatus.textContent = limit === null ? 'No limit set' : 'Hiding > ' + limit + ' yrs';
    for (const btn of presetButtons) {
      const val = btn.dataset.limit === '' ? null : Number(btn.dataset.limit);
      const active = val === limit;
      btn.classList.toggle('chip--active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function saveLimit(nextLimit) {
    const clean = validLimit(nextLimit);
    renderLimit(clean);
    chrome.storage.local.set({ [storageKeys.limit]: clean }).catch(() => {});
  }

  function clampLimitInput(raw) {
    if (raw === '') return null;
    const num = Number(raw);
    if (!Number.isFinite(num)) return null;
    return Math.max(0, Math.min(maxYears, Math.trunc(num)));
  }

  limitInput.addEventListener('input', () => {
    const raw = limitInput.value.trim();
    const parsed = clampLimitInput(raw);
    if (raw !== '' && parsed === null) return;
    saveLimit(parsed);
  });

  limitInput.addEventListener('change', () => {
    const raw = limitInput.value.trim();
    const parsed = clampLimitInput(raw);
    saveLimit(parsed);
  });

  clearBtn.addEventListener('click', () => {
    saveLimit(null);
    limitInput.focus();
  });

  for (const btn of presetButtons) {
    btn.addEventListener('click', () => {
      const val = btn.dataset.limit === '' ? null : Number(btn.dataset.limit);
      saveLimit(val);
    });
  }

  hideUnlistedInput.addEventListener('change', () => {
    chrome.storage.local.set({ [storageKeys.hideUnlisted]: hideUnlistedInput.checked }).catch(() => {});
  });

  showDetailInput.addEventListener('change', () => {
    chrome.storage.local.set({ [storageKeys.showDetail]: showDetailInput.checked }).catch(() => {});
  });

  chrome.storage.local
    .get([storageKeys.limit, storageKeys.hideUnlisted, storageKeys.showDetail])
    .then(values => {
      renderLimit(validLimit(values[storageKeys.limit]));
      hideUnlistedInput.checked = Boolean(values[storageKeys.hideUnlisted]);
      showDetailInput.checked = values[storageKeys.showDetail] !== false;
    })
    .catch(() => {});

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[storageKeys.limit]) {
      renderLimit(validLimit(changes[storageKeys.limit].newValue));
    }
    if (changes[storageKeys.hideUnlisted]) {
      hideUnlistedInput.checked = Boolean(changes[storageKeys.hideUnlisted].newValue);
    }
    if (changes[storageKeys.showDetail]) {
      showDetailInput.checked = changes[storageKeys.showDetail].newValue !== false;
    }
  });
})();
