(() => {
  const storageKeys = {
    profiles: 'ashbyFilterProfiles',
    legacyProfile: 'ashbyFilterProfile',
    limit: 'ashbyFilterMaxYears',
    hideUnlisted: 'ashbyFilterHideUnlisted',
    showDetail: 'ashbyFilterShowDetail',
    triage: 'ashbyFilterTriage',
    boardIndex: 'ashbyFilterBoardIndex',
    studioTab: 'ashbyFilterStudioTab',
    studioTheme: 'ashbyFilterStudioTheme',
  };
  const maxYears = 99;

  const limitInput = document.getElementById('max-years');
  const clearBtn = document.getElementById('clear-limit');
  const limitStatus = document.getElementById('limit-status');
  const hideUnlistedInput = document.getElementById('hide-unlisted');
  const showDetailInput = document.getElementById('show-detail');
  const presetButtons = [...document.querySelectorAll('.seg-btn[data-limit]')];
  const profileStatusPill = document.getElementById('profile-status-pill');
  const profileSwitcher = document.getElementById('profile-switcher');
  const profileSummaryEl = document.getElementById('profile-summary');
  const openStudioBtn = document.getElementById('open-studio');
  const countMatchesEl = document.getElementById('count-matches');
  const countSavedEl = document.getElementById('count-saved');
  const countAppliedEl = document.getElementById('count-applied');
  const jumpMatchesBtn = document.getElementById('jump-matches');
  const jumpSavedBtn = document.getElementById('jump-saved');
  const jumpAppliedBtn = document.getElementById('jump-applied');

  let profilesState = null;

  function applyTheme(raw) {
    document.documentElement.dataset.theme = raw === 'light' ? 'light' : 'dark';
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

  function formatLimitShort(limit) {
    return limit === null ? 'Any' : '≤ ' + limit + ' yrs';
  }

  function openStudioTab(tab) {
    const go = () => chrome.runtime.openOptionsPage(() => {});
    if (tab) {
      chrome.storage.local
        .set({ [storageKeys.studioTab]: { tab, at: Date.now() } })
        .then(go, go);
    } else {
      go();
    }
  }

  function getActiveProfile(state, legacyProfile, legacyLimit) {
    if (state && Array.isArray(state.profiles) && state.profiles.length) {
      return state.profiles.find(p => p.id === state.activeProfileId) || state.profiles[0];
    }
    const p = legacyProfile && typeof legacyProfile === 'object' ? legacyProfile : {};
    return {
      id: 'default',
      name: 'Main Profile',
      maxYears: validLimit(legacyLimit),
      skills: Array.isArray(p.skills) ? p.skills : [],
      projectTags: Array.isArray(p.projectTags) ? p.projectTags : [],
    };
  }

  function getDistinctTags(active) {
    const seen = new Set();
    const tags = [];
    const lists = [
      Array.isArray(active?.skills) ? active.skills : [],
      Array.isArray(active?.projectTags) ? active.projectTags : [],
    ];
    for (const list of lists) {
      for (const raw of list) {
        const label = String(raw ?? '').trim();
        if (!label) continue;
        const key = label.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        tags.push(label);
      }
    }
    return tags;
  }

  function renderProfileSummary(tags) {
    if (tags.length > 0) {
      const preview = tags.slice(0, 4);
      const rest = tags.length - preview.length;
      profileSummaryEl.textContent = preview.join(' · ') + (rest > 0 ? ' +' + rest : '');
      profileSummaryEl.title = tags.join(' · ');
    } else {
      profileSummaryEl.textContent = 'Import a resume or select skills locally to score roles.';
      profileSummaryEl.removeAttribute('title');
    }
  }

  function renderLimit(limit) {
    limitInput.value = limit ?? '';
    clearBtn.hidden = limit === null;
    limitStatus.textContent = formatLimitShort(limit);
    for (const btn of presetButtons) {
      const val = btn.dataset.limit === '' ? null : Number(btn.dataset.limit);
      const active = val === limit;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function renderProfiles(state, legacyProfile, legacyLimit) {
    profilesState = state && Array.isArray(state.profiles) && state.profiles.length ? state : null;
    const active = getActiveProfile(profilesState, legacyProfile, legacyLimit);
    const tags = getDistinctTags(active);
    const total = tags.length;

    if (profilesState && profilesState.profiles.length > 1) {
      profileSwitcher.classList.remove('is-hidden');
      profileSwitcher.replaceChildren();
      for (const prof of profilesState.profiles) {
        const isCurrent = prof.id === active.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = isCurrent ? 'profile-btn is-active' : 'profile-btn';
        btn.setAttribute('aria-pressed', String(isCurrent));
        btn.textContent = prof.name;
        btn.addEventListener('click', () => {
          if (prof.id === active.id) return;
          const nextState = { ...profilesState, activeProfileId: prof.id };
          const payload = { [storageKeys.profiles]: nextState };
          if (prof.maxYears === null || prof.maxYears === undefined) {
            chrome.storage.local
              .set(payload)
              .then(() => chrome.storage.local.remove(storageKeys.limit))
              .catch(() => {});
          } else {
            payload[storageKeys.limit] = prof.maxYears;
            chrome.storage.local.set(payload).catch(() => {});
          }
        });
        profileSwitcher.appendChild(btn);
      }
    } else {
      profileSwitcher.classList.add('is-hidden');
      profileSwitcher.replaceChildren();
    }

    if (total > 0) {
      profileStatusPill.textContent = total + ' tag' + (total === 1 ? '' : 's');
      profileStatusPill.classList.add('is-active');
    } else {
      profileStatusPill.textContent = 'Not set';
      profileStatusPill.classList.remove('is-active');
    }

    renderProfileSummary(tags);
    openStudioBtn.textContent = 'Open Workspace →';

    const activeLimit = profilesState ? validLimit(active.maxYears) : validLimit(legacyLimit);
    renderLimit(activeLimit);
  }

  function renderCounts(triageMap, boardIndex) {
    const entries = triageMap && typeof triageMap === 'object' ? Object.values(triageMap) : [];
    const saved = entries.filter(e => e?.status === 'saved').length;
    const applied = entries.filter(e => e?.status === 'applied').length;
    const boards =
      boardIndex?.boards && typeof boardIndex.boards === 'object'
        ? Object.keys(boardIndex.boards).length
        : 0;
    countMatchesEl.textContent = String(boards);
    countSavedEl.textContent = String(saved);
    countAppliedEl.textContent = String(applied);
  }

  function saveLimit(nextLimit) {
    const clean = validLimit(nextLimit);
    renderLimit(clean);
    const payload = {};
    if (profilesState && Array.isArray(profilesState.profiles) && profilesState.profiles.length) {
      const nextProfiles = profilesState.profiles.map(p =>
        p.id === profilesState.activeProfileId
          ? { ...p, maxYears: clean, updatedAt: new Date().toISOString() }
          : p,
      );
      profilesState = { ...profilesState, profiles: nextProfiles };
      payload[storageKeys.profiles] = profilesState;
    }
    if (clean === null) {
      const ops = [];
      if (Object.keys(payload).length) ops.push(chrome.storage.local.set(payload));
      ops.push(chrome.storage.local.remove(storageKeys.limit));
      Promise.all(ops).catch(() => {});
    } else {
      payload[storageKeys.limit] = clean;
      chrome.storage.local.set(payload).catch(() => {});
    }
  }

  openStudioBtn.addEventListener('click', () => openStudioTab(null));
  jumpMatchesBtn.addEventListener('click', () => openStudioTab('matches'));
  jumpSavedBtn.addEventListener('click', () => openStudioTab('saved'));
  jumpAppliedBtn.addEventListener('click', () => openStudioTab('saved'));

  limitInput.addEventListener('input', () => {
    const raw = limitInput.value.trim();
    const parsed = clampLimitInput(raw);
    if (raw !== '' && parsed === null) return;
    saveLimit(parsed);
  });
  limitInput.addEventListener('change', () => {
    const raw = limitInput.value.trim();
    saveLimit(clampLimitInput(raw));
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

  function hydrate() {
    chrome.storage.local
      .get([
        storageKeys.profiles,
        storageKeys.legacyProfile,
        storageKeys.limit,
        storageKeys.hideUnlisted,
        storageKeys.showDetail,
        storageKeys.triage,
        storageKeys.boardIndex,
        storageKeys.studioTheme,
      ])
      .then(values => {
        applyTheme(values[storageKeys.studioTheme]);
        hideUnlistedInput.checked = Boolean(values[storageKeys.hideUnlisted]);
        showDetailInput.checked = values[storageKeys.showDetail] !== false;
        renderProfiles(
          values[storageKeys.profiles],
          values[storageKeys.legacyProfile],
          values[storageKeys.limit],
        );
        renderCounts(values[storageKeys.triage], values[storageKeys.boardIndex]);
      })
      .catch(() => {});
  }

  hydrate();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (Object.hasOwn(changes, storageKeys.studioTheme)) {
      applyTheme(changes[storageKeys.studioTheme]?.newValue);
    }
    hydrate();
  });
})();
