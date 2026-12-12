import {
  MAX_PROFILES,
  STORAGE_KEYS,
  clampMaxYears,
  getActiveProfile,
  jobTriageKey,
  makeProfileId,
  normalizeProfileEntry,
  normalizeProfilesState,
  normalizeTriageMap,
  triageToCsv,
} from './core/profiles.mjs';
import {
  CURATED_QUICK_SKILLS,
  SKILL_CATALOG,
  categoryToDomain,
  extractResumeDraft,
  inferProfileDomain,
} from './core/skills.mjs';
import { MAX_PDF_BYTES, MAX_PDF_PAGES, extractTextFromPdf } from './core/pdf.mjs';

const STUDIO_TAB_KEY = 'ashbyFilterStudioTab';
const CANONICAL_BY_KEY = new Map(SKILL_CATALOG.map(s => [s.name.toLowerCase(), s.name]));

const KNOWN_BOARDS = {
  openai: 'OpenAI',
  perplexity: 'Perplexity',
  ramp: 'Ramp',
  modal: 'Modal',
  ashby: 'Ashby',
  linear: 'Linear',
  notion: 'Notion',
  elevenlabs: 'ElevenLabs',
  supabase: 'Supabase',
  langchain: 'LangChain',
};

function formatBoardName(slug) {
  const s = String(slug || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (KNOWN_BOARDS[low]) return KNOWN_BOARDS[low];
  return s.replace(/(^|[-_.\s]+)([a-z])/g, (_, sep, ch) => (sep ? ' ' : '') + ch.toUpperCase());
}

const VIEW_META = {
  matches: {
    title: 'Cross-Board Matches',
    subtitle: 'Your highest-scoring open roles across every Ashby board you have browsed locally.',
  },
  saved: {
    title: 'Saved & Applied',
    subtitle: 'Track roles you want to apply to, roles you have submitted, and roles you dismissed — stored privately on this device.',
  },
  profiles: {
    title: 'Profiles & Resume',
    subtitle: 'Tailor up to 5 local skill tracks (e.g., Backend vs. Applied AI) with per-profile YOE limits. Zero servers, zero uploads.',
  },
  trends: {
    title: 'Market Trends',
    subtitle: 'Most requested canonical skills across boards you have browsed, filtered to your track so genuine gaps stand out.',
  },
  privacy: {
    title: 'Privacy & Data',
    subtitle: 'Full transparency over everything stored locally in chrome.storage.local.',
  },
};

const state = {
  profilesState: normalizeProfilesState(null),
  triage: {},
  trends: null,
  boardIndex: null,
  draft: null,
  activeView: 'profiles',
  triageTab: 'saved',
  matchesBoardFilter: 'all',
  matchesSearch: '',
  matchesRespectYoe: true,
  trendsDomain: 'matching',
  trendsGapsOnly: false,
  importExpandedOverride: null,
  confirmReset: false,
  saveTimer: null,
};

const el = {
  viewTitle: document.getElementById('viewTitle'),
  viewSubtitle: document.getElementById('viewSubtitle'),
  headerProfileSelect: document.getElementById('headerProfileSelect'),
  syncBadge: document.getElementById('syncBadge'),
  sidebarSummary: document.getElementById('sidebarSummary'),
  navMatchesCount: document.getElementById('navMatchesCount'),
  navSavedCount: document.getElementById('navSavedCount'),
  navProfilesCount: document.getElementById('navProfilesCount'),

  // Matches view
  matchesBoardPills: document.getElementById('matchesBoardPills'),
  matchesSearchInput: document.getElementById('matchesSearchInput'),
  matchesRespectYoe: document.getElementById('matchesRespectYoe'),
  matchesSummaryText: document.getElementById('matchesSummaryText'),
  matchesEmptyCard: document.getElementById('matchesEmptyCard'),
  matchesEmptyTitle: document.getElementById('matchesEmptyTitle'),
  matchesEmptyCopy: document.getElementById('matchesEmptyCopy'),
  crossBoardList: document.getElementById('crossBoardList'),

  // Saved & Applied view
  countTabSaved: document.getElementById('countTabSaved'),
  countTabApplied: document.getElementById('countTabApplied'),
  countTabDismissed: document.getElementById('countTabDismissed'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  triageEmptyCard: document.getElementById('triageEmptyCard'),
  triageEmptyTitle: document.getElementById('triageEmptyTitle'),
  triageEmptyCopy: document.getElementById('triageEmptyCopy'),
  triageList: document.getElementById('triageList'),

  // Profiles view
  profileTabs: document.getElementById('profileTabs'),
  newProfileBtn: document.getElementById('newProfileBtn'),
  profileNameInput: document.getElementById('profileNameInput'),
  saveProfileNameBtn: document.getElementById('saveProfileNameBtn'),
  duplicateProfileBtn: document.getElementById('duplicateProfileBtn'),
  deleteProfileBtn: document.getElementById('deleteProfileBtn'),
  toggleImportBtn: document.getElementById('toggleImportBtn'),
  importMethodTabs: document.getElementById('importMethodTabs'),
  importCollapsibleBody: document.getElementById('importCollapsibleBody'),
  tabUploadBtn: document.getElementById('tabUploadBtn'),
  tabPasteBtn: document.getElementById('tabPasteBtn'),
  uploadPane: document.getElementById('uploadPane'),
  pastePane: document.getElementById('pastePane'),
  dropzone: document.getElementById('dropzone'),
  fileInput: document.getElementById('fileInput'),
  pasteTextarea: document.getElementById('pasteTextarea'),
  extractPasteBtn: document.getElementById('extractPasteBtn'),
  clearPasteBtn: document.getElementById('clearPasteBtn'),
  importNotice: document.getElementById('importNotice'),
  draftPanel: document.getElementById('draftPanel'),
  draftSubtitle: document.getElementById('draftSubtitle'),
  draftSkillsCount: document.getElementById('draftSkillsCount'),
  draftSkillsList: document.getElementById('draftSkillsList'),
  draftSkillInput: document.getElementById('draftSkillInput'),
  draftAddSkillBtn: document.getElementById('draftAddSkillBtn'),
  draftProjectsCount: document.getElementById('draftProjectsCount'),
  draftProjectsList: document.getElementById('draftProjectsList'),
  draftProjectInput: document.getElementById('draftProjectInput'),
  draftAddProjectBtn: document.getElementById('draftAddProjectBtn'),
  draftYearsRow: document.getElementById('draftYearsRow'),
  applySuggestedYearsCheck: document.getElementById('applySuggestedYearsCheck'),
  draftYearsLabel: document.getElementById('draftYearsLabel'),
  applyDraftBtn: document.getElementById('applyDraftBtn'),
  discardDraftBtn: document.getElementById('discardDraftBtn'),
  limitReadout: document.getElementById('limitReadout'),
  customYearsInput: document.getElementById('customYearsInput'),
  totalTagsBadge: document.getElementById('totalTagsBadge'),
  savedSkillsCount: document.getElementById('savedSkillsCount'),
  savedSkillsList: document.getElementById('savedSkillsList'),
  emptySkillsCopy: document.getElementById('emptySkillsCopy'),
  addSkillInput: document.getElementById('addSkillInput'),
  addSkillBtn: document.getElementById('addSkillBtn'),
  quickAddWrap: document.getElementById('quickAddWrap'),
  quickAddList: document.getElementById('quickAddList'),
  savedProjectsCount: document.getElementById('savedProjectsCount'),
  savedProjectsList: document.getElementById('savedProjectsList'),
  emptyProjectsCopy: document.getElementById('emptyProjectsCopy'),
  addProjectInput: document.getElementById('addProjectInput'),
  addProjectBtn: document.getElementById('addProjectBtn'),
  spotlightProfileName: document.getElementById('spotlightProfileName'),
  spotlightTagCount: document.getElementById('spotlightTagCount'),
  spotlightStatus: document.getElementById('spotlightStatus'),
  metricSkills: document.getElementById('metricSkills'),
  metricProjects: document.getElementById('metricProjects'),
  metricYears: document.getElementById('metricYears'),
  metricTriage: document.getElementById('metricTriage'),
  readinessCard: document.getElementById('readinessCard'),
  readinessRatio: document.getElementById('readinessRatio'),
  readinessTrack: document.getElementById('readinessTrack'),
  readinessFill: document.getElementById('readinessFill'),
  checkSkills: document.getElementById('checkSkills'),
  checkProjects: document.getElementById('checkProjects'),
  checkYears: document.getElementById('checkYears'),
  snapMatchesCount: document.getElementById('snapMatchesCount'),
  snapSavedCount: document.getElementById('snapSavedCount'),
  snapTrendsCount: document.getElementById('snapTrendsCount'),

  // Trends view
  trendsGapsOnly: document.getElementById('trendsGapsOnly'),
  trendsMeta: document.getElementById('trendsMeta'),
  trendsEmpty: document.getElementById('trendsEmpty'),
  trendList: document.getElementById('trendList'),

  // Privacy view
  storageTotalLabel: document.getElementById('storageTotalLabel'),
  bytesProfiles: document.getElementById('bytesProfiles'),
  bytesTriage: document.getElementById('bytesTriage'),
  bytesIndex: document.getElementById('bytesIndex'),
  bytesTrends: document.getElementById('bytesTrends'),
  clearCacheBtn: document.getElementById('clearCacheBtn'),
  resetBtn: document.getElementById('resetBtn'),
  cancelResetBtn: document.getElementById('cancelResetBtn'),
  resetConfirmCopy: document.getElementById('resetConfirmCopy'),
};

function activeProfile() {
  return getActiveProfile(state.profilesState);
}

function allProfileTagKeys(profile = activeProfile()) {
  const keys = new Set();
  for (const s of profile.skills) keys.add(s.toLowerCase());
  for (const p of profile.projectTags) keys.add(p.toLowerCase());
  return keys;
}

function sanitizeCustomTag(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 48);
  if (!cleaned || /@/.test(cleaned) || /^https?:\/\//i.test(cleaned)) return '';
  return CANONICAL_BY_KEY.get(cleaned.toLowerCase()) ?? cleaned;
}

function flashSavedBadge(text = 'Saved locally') {
  el.syncBadge.textContent = text;
  el.syncBadge.classList.add('is-saved');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => {
    el.syncBadge.classList.remove('is-saved');
    el.syncBadge.textContent = 'Ready · Local Storage';
  }, 2000);
}

function showNotice(kind, text) {
  el.importNotice.textContent = text;
  el.importNotice.classList.remove('is-hidden', 'is-ok', 'is-warn', 'is-error');
  el.importNotice.classList.add(`is-${kind}`);
}

function clearNotice() {
  el.importNotice.classList.add('is-hidden');
  el.importNotice.textContent = '';
}

function setImportMode(mode) {
  const isUpload = mode === 'upload';
  el.tabUploadBtn.classList.toggle('is-active', isUpload);
  el.tabUploadBtn.setAttribute('aria-selected', String(isUpload));
  el.tabPasteBtn.classList.toggle('is-active', !isUpload);
  el.tabPasteBtn.setAttribute('aria-selected', String(!isUpload));
  el.uploadPane.classList.toggle('is-hidden', !isUpload);
  el.pastePane.classList.toggle('is-hidden', isUpload);
}

function setView(viewName) {
  if (!VIEW_META[viewName]) viewName = 'profiles';
  state.activeView = viewName;
  el.viewTitle.textContent = VIEW_META[viewName].title;
  el.viewSubtitle.textContent = VIEW_META[viewName].subtitle;

  document.querySelectorAll('.nav-item[data-view]').forEach(btn => {
    const active = btn.dataset.view === viewName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.view-pane').forEach(pane => {
    pane.classList.toggle('is-hidden', pane.id !== `view-${viewName}`);
  });
}

async function persistProfiles(nextState, badgeText = 'Saved locally') {
  const normalized = normalizeProfilesState(nextState);
  state.profilesState = normalized;
  const active = getActiveProfile(normalized);

  renderAll();

  const payload = {
    [STORAGE_KEYS.profiles]: normalized,
    [STORAGE_KEYS.legacyProfile]: {
      version: 1,
      updatedAt: active.updatedAt,
      professionalYears: active.professionalYears,
      skills: active.skills,
      projectTags: active.projectTags,
    },
  };
  if (active.maxYears === null) {
    await chrome.storage.local.set(payload);
    await chrome.storage.local.remove(STORAGE_KEYS.maxYears);
  } else {
    payload[STORAGE_KEYS.maxYears] = active.maxYears;
    await chrome.storage.local.set(payload);
  }
  if (badgeText) flashSavedBadge(badgeText);
}

async function updateActiveProfile(updater, badgeText = 'Saved locally') {
  const current = activeProfile();
  const updated = normalizeProfileEntry(
    { ...updater(current), updatedAt: new Date().toISOString() },
    current.name,
    current.id,
  );
  const nextProfiles = state.profilesState.profiles.map(p => (p.id === current.id ? updated : p));
  await persistProfiles({ ...state.profilesState, profiles: nextProfiles }, badgeText);
}

async function persistTriage(nextMap, badgeText = 'Saved') {
  const clean = normalizeTriageMap(nextMap);
  state.triage = clean;
  renderAll();
  await chrome.storage.local.set({ [STORAGE_KEYS.triage]: clean });
  if (badgeText) flashSavedBadge(badgeText);
}

function setRoleTriageStatus(meta, nextStatus) {
  const key = jobTriageKey(meta.board, meta.jobId);
  const nextMap = { ...state.triage };
  const prev = nextMap[key];
  const now = new Date().toISOString();

  if (nextStatus === null) {
    if (prev?.viewedAt) {
      nextMap[key] = { ...prev, status: null, updatedAt: now };
    } else {
      delete nextMap[key];
    }
  } else {
    nextMap[key] = {
      status: nextStatus,
      viewedAt: prev?.viewedAt ?? null,
      savedAt: nextStatus === 'saved' ? prev?.savedAt || now : prev?.savedAt || null,
      appliedAt: nextStatus === 'applied' ? prev?.appliedAt || now : prev?.appliedAt || null,
      dismissedAt: nextStatus === 'dismissed' ? now : null,
      updatedAt: now,
      note: prev?.note || '',
      meta: {
        board: meta.board,
        jobId: meta.jobId,
        title: meta.title || prev?.meta?.title || '',
        location: meta.location || prev?.meta?.location || '',
        department: meta.department || prev?.meta?.department || '',
        url: meta.url || prev?.meta?.url || '',
        yoeText: meta.yoeText || prev?.meta?.yoeText || '',
        matchScore: typeof meta.matchScore === 'number' ? meta.matchScore : prev?.meta?.matchScore || 0,
        jdKeywordCount:
          typeof meta.jdKeywordCount === 'number' ? meta.jdKeywordCount : prev?.meta?.jdKeywordCount || 0,
      },
    };
  }
  const label =
    nextStatus === 'saved'
      ? 'Saved role'
      : nextStatus === 'applied'
        ? 'Marked applied'
        : nextStatus === 'dismissed'
          ? 'Role dismissed'
          : 'Restored role';
  void persistTriage(nextMap, label);
}

function formatRoleYoe(exp) {
  if (!exp || exp.kind === 'unspecified') return '';
  if (exp.kind === 'review') return 'Review YOE';
  let range = exp.upperBoundOnly && exp.maximum !== null ? `≤${exp.maximum}` : String(exp.minimum ?? '');
  if (!exp.upperBoundOnly && exp.maximum !== null) {
    range += `–${exp.maximum}${exp.openEnded ? '+' : ''}`;
  } else if (!exp.upperBoundOnly && exp.openEnded) {
    range += '+';
  }
  return exp.kind === 'preferred' ? `${range} YOE pref.` : `${range} YOE`;
}

function computeCrossBoardMatches() {
  const profile = activeProfile();
  const skillSet = new Set(profile.skills.map(s => s.toLowerCase()));
  const projectSet = new Set(profile.projectTags.map(p => p.toLowerCase()));
  const hasTags = skillSet.size + projectSet.size > 0;
  const boardsObj = state.boardIndex?.boards && typeof state.boardIndex.boards === 'object'
    ? state.boardIndex.boards
    : {};

  const rows = [];
  for (const boardEntry of Object.values(boardsObj)) {
    if (!boardEntry || !Array.isArray(boardEntry.roles)) continue;
    for (const role of boardEntry.roles) {
      const key = jobTriageKey(boardEntry.board, role.id);
      const triaged = state.triage[key];
      if (triaged?.status === 'dismissed' || triaged?.status === 'applied') continue;

      const overLimit = Boolean(
        profile.maxYears !== null &&
          role.experience?.filterable &&
          typeof role.experience.minimum === 'number' &&
          role.experience.minimum > profile.maxYears,
      );
      if (state.matchesRespectYoe && overLimit) continue;

      const matchedSkills = [];
      const matchedProjects = [];
      const kws = Array.isArray(role.jdKeywords) ? role.jdKeywords : [];
      for (const kw of kws) {
        const low = String(kw).toLowerCase();
        if (skillSet.has(low)) matchedSkills.push(kw);
        else if (projectSet.has(low)) matchedProjects.push(kw);
      }
      const score = matchedSkills.length + matchedProjects.length;
      if (hasTags && score === 0) continue;

      rows.push({
        board: boardEntry.board,
        boardKey: boardEntry.boardKey || boardEntry.board.toLowerCase(),
        id: role.id,
        title: role.title || 'View role',
        location: role.location || '',
        department: role.department || '',
        url: role.url,
        yoeText: formatRoleYoe(role.experience),
        overLimit,
        score,
        jdKeywordCount: kws.length,
        matchedSkills,
        matchedProjects,
        saved: triaged?.status === 'saved',
      });
    }
  }

  rows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aCov = a.jdKeywordCount ? a.score / a.jdKeywordCount : 0;
    const bCov = b.jdKeywordCount ? b.score / b.jdKeywordCount : 0;
    if (bCov !== aCov) return bCov - aCov;
    return a.title.localeCompare(b.title);
  });

  // Deduplicate identical titles per company (e.g., city clones)
  const deduped = [];
  const seenGroup = new Map();
  for (const row of rows) {
    const gKey = `${row.boardKey}::${row.title.toLowerCase()}`;
    if (seenGroup.has(gKey)) {
      const existing = seenGroup.get(gKey);
      existing.cloneCount += 1;
      if (row.location && !existing.locations.includes(row.location)) {
        existing.locations.push(row.location);
      }
      if (row.saved) existing.saved = true;
    } else {
      const entry = {
        ...row,
        cloneCount: 1,
        locations: row.location ? [row.location] : [],
      };
      seenGroup.set(gKey, entry);
      deduped.push(entry);
    }
  }

  return deduped;
}

function buildChip(label, variantClass, onRemove) {
  const chip = document.createElement('span');
  chip.className = variantClass ? `chip ${variantClass}` : 'chip';
  chip.setAttribute('role', 'listitem');

  const text = document.createElement('span');
  text.textContent = label;
  chip.appendChild(text);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chip-remove';
  btn.setAttribute('aria-label', `Remove ${label}`);
  btn.textContent = '×';
  btn.addEventListener('click', onRemove);
  chip.appendChild(btn);
  return chip;
}

function renderHeaderAndNav(crossBoardAll) {
  const profile = activeProfile();
  const distinctCount = allProfileTagKeys(profile).size;
  const limitSummary = profile.maxYears === null ? 'Any yrs' : `≤ ${profile.maxYears} yrs`;

  el.sidebarSummary.textContent = `${profile.name} · ${distinctCount} tags · ${limitSummary}`;

  // Header profile switcher
  el.headerProfileSelect.replaceChildren();
  for (const p of state.profilesState.profiles) {
    const opt = document.createElement('option');
    opt.value = p.id;
    const cnt = allProfileTagKeys(p).size;
    opt.textContent = `${p.name} (${cnt})`;
    if (p.id === profile.id) opt.selected = true;
    el.headerProfileSelect.appendChild(opt);
  }

  // Nav badges
  const triageEntries = Object.values(state.triage);
  const savedCnt = triageEntries.filter(e => e.status === 'saved').length;
  const appliedCnt = triageEntries.filter(e => e.status === 'applied').length;
  const dismissedCnt = triageEntries.filter(e => e.status === 'dismissed').length;
  const trackedCnt = savedCnt + appliedCnt;

  el.navMatchesCount.textContent = String(crossBoardAll.length);
  el.navMatchesCount.classList.toggle('is-hidden', crossBoardAll.length === 0);

  el.navSavedCount.textContent = String(trackedCnt);
  el.navSavedCount.classList.toggle('is-hidden', trackedCnt === 0);

  el.navProfilesCount.textContent = String(state.profilesState.profiles.length);

  el.countTabSaved.textContent = String(savedCnt);
  el.countTabApplied.textContent = String(appliedCnt);
  el.countTabDismissed.textContent = String(dismissedCnt);

  el.metricTriage.textContent = `${savedCnt} · ${appliedCnt}`;
  el.snapMatchesCount.textContent = `${crossBoardAll.length} role${crossBoardAll.length === 1 ? '' : 's'}`;
  el.snapSavedCount.textContent = `${trackedCnt} tracked`;
  const boardCount = state.trends?.boardCount || Object.keys(state.boardIndex?.boards || {}).length;
  el.snapTrendsCount.textContent = `${boardCount} board${boardCount === 1 ? '' : 's'}`;
}

function renderCrossBoardView(allRows) {
  const boardsObj = state.boardIndex?.boards || {};
  const boardList = Object.values(boardsObj);

  el.matchesBoardPills.replaceChildren();
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = state.matchesBoardFilter === 'all' ? 'board-pill is-active' : 'board-pill';
  allBtn.textContent = `All boards (${boardList.length})`;
  allBtn.addEventListener('click', () => {
    state.matchesBoardFilter = 'all';
    renderCrossBoardView(allRows);
  });
  el.matchesBoardPills.appendChild(allBtn);

  for (const b of boardList) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = state.matchesBoardFilter === b.boardKey ? 'board-pill is-active' : 'board-pill';
    btn.textContent = formatBoardName(b.board);
    btn.addEventListener('click', () => {
      state.matchesBoardFilter = b.boardKey;
      renderCrossBoardView(allRows);
    });
    el.matchesBoardPills.appendChild(btn);
  }

  const query = state.matchesSearch.trim().toLowerCase();
  const filtered = allRows.filter(row => {
    if (state.matchesBoardFilter !== 'all' && row.boardKey !== state.matchesBoardFilter) return false;
    if (!query) return true;
    const hay = `${row.board} ${row.title} ${row.department} ${row.locations?.join(' ') || row.location} ${row.matchedSkills.join(' ')} ${row.matchedProjects.join(' ')}`.toLowerCase();
    return hay.includes(query);
  });

  const profile = activeProfile();
  el.matchesSummaryText.textContent = boardList.length
    ? `Showing ${filtered.length} unique matching role${filtered.length === 1 ? '' : 's'} across ${boardList.length} visited board${boardList.length === 1 ? '' : 's'} for "${profile.name}"`
    : 'Visit Ashby boards to index matching roles here automatically.';

  el.crossBoardList.replaceChildren();
  if (!filtered.length) {
    el.matchesEmptyCard.classList.remove('is-hidden');
    if (boardList.length && allProfileTagKeys(profile).size === 0) {
      el.matchesEmptyTitle.textContent = 'Add tags to your active profile to score visited boards';
      el.matchesEmptyCopy.textContent = `Switch to Profiles & Resume to import a resume or add skills for "${profile.name}".`;
    } else if (boardList.length) {
      el.matchesEmptyTitle.textContent = 'No open matches under current filters';
      el.matchesEmptyCopy.textContent = 'Try clearing the search box, unchecking "Respect YOE cap", or switching profiles.';
    } else {
      el.matchesEmptyTitle.textContent = 'No cross-board matches yet';
      el.matchesEmptyCopy.textContent =
        'Browse any public Ashby board (like OpenAI, Ramp, Perplexity, or Modal) and AshbyFilter will automatically rank your top open roles here across every company.';
    }
    return;
  }

  el.matchesEmptyCard.classList.add('is-hidden');
  for (const row of filtered.slice(0, 40)) {
    const card = document.createElement('article');
    card.className = 'role-card';

    const top = document.createElement('div');
    top.className = 'role-card-top';

    const main = document.createElement('div');
    main.className = 'role-main';

    const compRow = document.createElement('div');
    compRow.className = 'role-company-row';
    const comp = document.createElement('span');
    comp.className = 'company-tag';
    comp.textContent = formatBoardName(row.board);
    compRow.appendChild(comp);
    if (row.department) {
      const dept = document.createElement('span');
      dept.className = 'company-tag';
      dept.textContent = `· ${row.department}`;
      compRow.appendChild(dept);
    }

    const link = document.createElement('a');
    link.className = 'role-title-link';
    link.href = row.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = row.cloneCount > 1 ? `${row.title} · ${row.cloneCount} locations` : row.title;

    main.append(compRow, link);
    const locSummary =
      row.cloneCount > 1 && row.locations?.length
        ? row.locations.slice(0, 3).join(' · ') + (row.locations.length > 3 ? ` · +${row.locations.length - 3} more` : '')
        : row.location;
    if (locSummary) {
      const sub = document.createElement('p');
      sub.className = 'role-sub';
      sub.textContent = locSummary;
      main.appendChild(sub);
    }

    const badges = document.createElement('div');
    badges.className = 'role-badges';
    if (row.yoeText) {
      const yb = document.createElement('span');
      yb.className = row.overLimit ? 'pill-badge pill-badge--warn' : 'pill-badge';
      yb.textContent = row.yoeText;
      badges.appendChild(yb);
    }
    if (row.score > 0) {
      const mb = document.createElement('span');
      const strong = row.score >= 4 || (row.score >= 3 && row.jdKeywordCount >= 4 && row.score / row.jdKeywordCount >= 0.5);
      mb.className = strong ? 'pill-badge pill-badge--ok' : 'pill-badge pill-badge--accent';
      mb.textContent = row.jdKeywordCount ? `${row.score}/${row.jdKeywordCount} JD` : `${row.score} match`;
      badges.appendChild(mb);
    }

    top.append(main, badges);

    const bottom = document.createElement('div');
    bottom.className = 'role-card-bottom';

    const chips = document.createElement('div');
    chips.className = 'role-matched-chips';
    const shownSkills = row.matchedSkills.slice(0, 6);
    const shownProjects = row.matchedProjects.slice(0, 4);
    for (const s of shownSkills) {
      const c = document.createElement('span');
      c.className = 'mini-chip';
      c.textContent = s;
      chips.appendChild(c);
    }
    for (const p of shownProjects) {
      const c = document.createElement('span');
      c.className = 'mini-chip mini-chip--project';
      c.textContent = p;
      chips.appendChild(c);
    }
    const overflowCount =
      (row.matchedSkills.length - shownSkills.length) +
      (row.matchedProjects.length - shownProjects.length);
    if (overflowCount > 0) {
      const more = document.createElement('span');
      more.className = 'pill-badge';
      more.textContent = `+${overflowCount}`;
      chips.appendChild(more);
    }

    const actions = document.createElement('div');
    actions.className = 'role-actions';

    const metaPayload = {
      board: row.board,
      jobId: row.id,
      title: row.title,
      location: locSummary || row.location,
      department: row.department,
      url: row.url,
      yoeText: row.yoeText,
      matchScore: row.score,
      jdKeywordCount: row.jdKeywordCount,
    };

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = row.saved ? 'btn btn-saved btn-sm' : 'btn btn-secondary btn-sm';
    saveBtn.textContent = row.saved ? '★ Saved' : 'Save';
    saveBtn.addEventListener('click', () => setRoleTriageStatus(metaPayload, row.saved ? null : 'saved'));

    const appliedBtn = document.createElement('button');
    appliedBtn.type = 'button';
    appliedBtn.className = 'btn btn-ghost btn-sm';
    appliedBtn.textContent = 'Mark Applied';
    appliedBtn.addEventListener('click', () => setRoleTriageStatus(metaPayload, 'applied'));

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'btn btn-ghost btn-sm';
    dismissBtn.textContent = 'Dismiss';
    dismissBtn.addEventListener('click', () => setRoleTriageStatus(metaPayload, 'dismissed'));

    actions.append(saveBtn, appliedBtn, dismissBtn);
    bottom.append(chips, actions);
    card.append(top, bottom);
    el.crossBoardList.appendChild(card);
  }
}

function renderTriageView() {
  document.querySelectorAll('[data-triage-tab]').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.triageTab === state.triageTab);
  });

  const entries = Object.entries(state.triage)
    .filter(([, item]) => item.status === state.triageTab)
    .sort((a, b) => String(b[1].updatedAt || '').localeCompare(String(a[1].updatedAt || '')));

  el.triageList.replaceChildren();
  if (!entries.length) {
    el.triageEmptyCard.classList.remove('is-hidden');
    const copyMap = {
      saved: ['No saved roles yet', 'Click Save on any Ashby board row, detail card, or Cross-Board Match to build your shortlist.'],
      applied: ['No applied roles tracked yet', 'Mark roles Applied from any Ashby job page or board row to keep track of every application.'],
      dismissed: ['No dismissed roles', 'Roles you dismiss from boards or Top Matches appear here so you can always restore them.'],
    };
    const [title, copy] = copyMap[state.triageTab] || copyMap.saved;
    el.triageEmptyTitle.textContent = title;
    el.triageEmptyCopy.textContent = copy;
    return;
  }

  el.triageEmptyCard.classList.add('is-hidden');
  for (const [key, entry] of entries) {
    const card = document.createElement('article');
    card.className = 'role-card';

    const top = document.createElement('div');
    top.className = 'role-card-top';

    const main = document.createElement('div');
    main.className = 'role-main';

    const compRow = document.createElement('div');
    compRow.className = 'role-company-row';
    const comp = document.createElement('span');
    comp.className = 'company-tag';
    comp.textContent = entry.meta.board;
    compRow.appendChild(comp);
    const dateStamp = (entry.appliedAt || entry.savedAt || entry.dismissedAt || entry.updatedAt || '').slice(0, 10);
    if (dateStamp) {
      const dateEl = document.createElement('span');
      dateEl.className = 'company-tag';
      dateEl.textContent = `· ${dateStamp}`;
      compRow.appendChild(dateEl);
    }

    const link = document.createElement('a');
    link.className = 'role-title-link';
    link.href = entry.meta.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = entry.meta.title || 'Ashby role';

    main.append(compRow, link);
    const subParts = [entry.meta.department, entry.meta.location].filter(Boolean);
    if (subParts.length) {
      const sub = document.createElement('p');
      sub.className = 'role-sub';
      sub.textContent = subParts.join(' · ');
      main.appendChild(sub);
    }

    const badges = document.createElement('div');
    badges.className = 'role-badges';
    if (entry.meta.yoeText) {
      const yb = document.createElement('span');
      yb.className = 'pill-badge';
      yb.textContent = entry.meta.yoeText;
      badges.appendChild(yb);
    }
    if (entry.meta.matchScore > 0) {
      const mb = document.createElement('span');
      mb.className = 'pill-badge pill-badge--accent';
      mb.textContent = entry.meta.jdKeywordCount
        ? `${entry.meta.matchScore}/${entry.meta.jdKeywordCount} JD`
        : `${entry.meta.matchScore} match`;
      badges.appendChild(mb);
    }
    top.append(main, badges);

    const noteRow = document.createElement('div');
    noteRow.className = 'note-row';
    const noteInput = document.createElement('input');
    noteInput.type = 'text';
    noteInput.className = 'note-input';
    noteInput.maxLength = 280;
    noteInput.value = entry.note || '';
    noteInput.placeholder = 'Add an optional private note (e.g., referral name, recruiter screen date)…';
    noteInput.addEventListener('change', () => {
      const nextMap = { ...state.triage };
      if (nextMap[key]) {
        nextMap[key] = { ...nextMap[key], note: noteInput.value.trim().slice(0, 280), updatedAt: new Date().toISOString() };
        void persistTriage(nextMap, 'Note saved');
      }
    });
    noteRow.appendChild(noteInput);

    const bottom = document.createElement('div');
    bottom.className = 'role-card-bottom';

    const openLink = document.createElement('a');
    openLink.className = 'btn btn-ghost btn-sm';
    openLink.href = entry.meta.url;
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
    openLink.textContent = 'Open posting ↗';

    const actions = document.createElement('div');
    actions.className = 'role-actions';

    if (entry.status !== 'saved') {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-secondary btn-sm';
      b.textContent = 'Move to Saved';
      b.addEventListener('click', () => setRoleTriageStatus(entry.meta, 'saved'));
      actions.appendChild(b);
    }
    if (entry.status !== 'applied') {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-ok btn-sm';
      b.textContent = 'Mark Applied';
      b.addEventListener('click', () => setRoleTriageStatus(entry.meta, 'applied'));
      actions.appendChild(b);
    }
    if (entry.status === 'dismissed') {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-ghost btn-sm';
      b.textContent = 'Restore to Board';
      b.addEventListener('click', () => setRoleTriageStatus(entry.meta, null));
      actions.appendChild(b);
    } else {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-ghost btn-sm';
      b.textContent = 'Remove';
      b.addEventListener('click', () => setRoleTriageStatus(entry.meta, null));
      actions.appendChild(b);
    }

    bottom.append(openLink, actions);
    card.append(top, noteRow, bottom);
    el.triageList.appendChild(card);
  }
}

function renderProfilesView() {
  const profile = activeProfile();
  const allProfiles = state.profilesState.profiles;
  const distinctKeys = allProfileTagKeys(profile);
  const totalDistinct = distinctKeys.size;

  // Profile Tabs
  el.profileTabs.replaceChildren();
  for (const p of allProfiles) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = p.id === profile.id ? 'profile-tab is-active' : 'profile-tab';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(p.id === profile.id));
    const nameSpan = document.createElement('span');
    nameSpan.textContent = p.name;
    const cntSpan = document.createElement('span');
    cntSpan.className = 'profile-tab-count';
    cntSpan.textContent = String(allProfileTagKeys(p).size);
    btn.append(nameSpan, cntSpan);
    btn.addEventListener('click', () => {
      if (p.id === profile.id) return;
      state.importExpandedOverride = null;
      state.draft = null;
      clearNotice();
      void persistProfiles({ ...state.profilesState, activeProfileId: p.id }, `Switched to ${p.name}`);
    });
    el.profileTabs.appendChild(btn);
  }

  el.newProfileBtn.disabled = allProfiles.length >= MAX_PROFILES;
  el.duplicateProfileBtn.disabled = allProfiles.length >= MAX_PROFILES;
  el.deleteProfileBtn.classList.toggle('is-hidden', allProfiles.length <= 1);
  el.profileNameInput.value = profile.name;

  // Auto-collapse resume import once profile already has tags (unless user clicked Re-import or a draft is open)
  const shouldShowImport =
    state.importExpandedOverride !== null
      ? state.importExpandedOverride
      : totalDistinct === 0 || Boolean(state.draft);
  el.importCollapsibleBody.classList.toggle('is-hidden', !shouldShowImport);
  el.importMethodTabs.classList.toggle('is-hidden', !shouldShowImport);
  el.toggleImportBtn.classList.toggle('is-hidden', totalDistinct === 0 && !state.draft);
  el.toggleImportBtn.textContent = shouldShowImport ? 'Hide import' : 'Re-import resume';

  // Limit
  const limit = profile.maxYears;
  el.limitReadout.textContent = limit === null ? 'Any' : `≤ ${limit} yrs`;
  el.metricYears.textContent = limit === null ? 'Any' : `≤ ${limit} yrs`;
  el.customYearsInput.value = limit === null ? '' : String(limit);
  document.querySelectorAll('[data-limit-preset]').forEach(btn => {
    const raw = btn.getAttribute('data-limit-preset');
    const active = raw === 'any' ? limit === null : Number(raw) === limit;
    btn.classList.toggle('is-active', active);
  });

  // Tags
  el.totalTagsBadge.textContent = `${totalDistinct} active tag${totalDistinct === 1 ? '' : 's'}`;
  el.savedSkillsCount.textContent = String(profile.skills.length);
  el.savedProjectsCount.textContent = String(profile.projectTags.length);
  el.emptySkillsCopy.classList.toggle('is-hidden', profile.skills.length > 0);
  el.emptyProjectsCopy.classList.toggle('is-hidden', profile.projectTags.length > 0);

  el.savedSkillsList.replaceChildren();
  profile.skills.forEach((skill, idx) => {
    el.savedSkillsList.appendChild(
      buildChip(skill, '', () => {
        void updateActiveProfile(curr => {
          const next = [...curr.skills];
          next.splice(idx, 1);
          return { ...curr, skills: next };
        });
      }),
    );
  });

  el.savedProjectsList.replaceChildren();
  profile.projectTags.forEach((tag, idx) => {
    el.savedProjectsList.appendChild(
      buildChip(tag, 'chip-project', () => {
        void updateActiveProfile(curr => {
          const next = [...curr.projectTags];
          next.splice(idx, 1);
          return { ...curr, projectTags: next };
        });
      }),
    );
  });

  // Un-added-only Quick Add
  const unaddedQuick = CURATED_QUICK_SKILLS.filter(q => !distinctKeys.has(q.toLowerCase()));
  el.quickAddWrap.classList.toggle('is-hidden', unaddedQuick.length === 0);
  el.quickAddList.replaceChildren();
  for (const quick of unaddedQuick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quick-btn';
    btn.textContent = `+ ${quick}`;
    btn.addEventListener('click', () => addSavedTag('skills', quick));
    el.quickAddList.appendChild(btn);
  }

  // Spotlight & Readiness
  el.spotlightProfileName.textContent = profile.name;
  el.spotlightTagCount.textContent = String(totalDistinct);
  el.metricSkills.textContent = String(profile.skills.length);
  el.metricProjects.textContent = String(profile.projectTags.length);
  el.spotlightStatus.textContent = totalDistinct > 0
    ? `Scoring & Best Match are live for "${profile.name}" across Ashby boards.`
    : 'Add skills or import a resume to unlock Best Match scoring on every Ashby board.';

  const hasSkills = profile.skills.length > 0;
  const hasProjects = profile.projectTags.length > 0;
  const hasLimit = profile.maxYears !== null;
  const doneCount = [hasSkills, hasProjects, hasLimit].filter(Boolean).length;

  el.readinessCard.classList.toggle('is-hidden', doneCount === 3);
  el.readinessRatio.textContent = `${doneCount} of 3`;
  el.readinessTrack.setAttribute('aria-valuenow', String(doneCount));
  el.readinessFill.style.width = `${Math.round((doneCount / 3) * 100)}%`;
  el.checkSkills.classList.toggle('is-done', hasSkills);
  el.checkProjects.classList.toggle('is-done', hasProjects);
  el.checkYears.classList.toggle('is-done', hasLimit);

  renderDraft();
}

function renderDraft() {
  const draft = state.draft;
  if (!draft) {
    el.draftPanel.classList.add('is-hidden');
    return;
  }
  el.draftPanel.classList.remove('is-hidden');
  const total = draft.skills.length + draft.projectTags.length;
  el.draftSubtitle.textContent = `${total} keyword${total === 1 ? '' : 's'} detected from ${draft.sourceLabel}`;
  el.draftSkillsCount.textContent = String(draft.skills.length);
  el.draftProjectsCount.textContent = String(draft.projectTags.length);

  el.draftSkillsList.replaceChildren();
  draft.skills.forEach((skill, idx) => {
    el.draftSkillsList.appendChild(
      buildChip(skill, '', () => {
        draft.skills.splice(idx, 1);
        renderDraft();
      }),
    );
  });

  el.draftProjectsList.replaceChildren();
  draft.projectTags.forEach((tag, idx) => {
    el.draftProjectsList.appendChild(
      buildChip(tag, 'chip-project', () => {
        draft.projectTags.splice(idx, 1);
        renderDraft();
      }),
    );
  });

  if (draft.suggestedYears !== null) {
    el.draftYearsRow.classList.remove('is-hidden');
    el.applySuggestedYearsCheck.checked = draft.applySuggestedYears;
    el.draftYearsLabel.textContent = `Detected ~${draft.suggestedYears} yr${draft.suggestedYears === 1 ? '' : 's'} in Experience section — apply as this profile's cap`;
  } else {
    el.draftYearsRow.classList.add('is-hidden');
  }
}

function renderTrendsView() {
  const profile = activeProfile();
  const inferredDomain = inferProfileDomain(profile);
  const effectiveDomain = state.trendsDomain === 'matching' ? inferredDomain : state.trendsDomain;

  document.querySelectorAll('#trendsDomainTabs [data-domain]').forEach(btn => {
    const dom = btn.dataset.domain;
    btn.classList.toggle('is-active', dom === state.trendsDomain);
    if (dom === 'matching') {
      btn.textContent = inferredDomain === 'All' ? 'Matching track' : `My track (${inferredDomain})`;
    }
  });

  const trends = state.trends;
  const rawTerms = Array.isArray(trends?.topTerms) ? trends.topTerms : [];
  const profileKeys = allProfileTagKeys(profile);

  const filtered = rawTerms.filter(term => {
    const dom = term.domain || categoryToDomain(term.category);
    if (effectiveDomain !== 'All' && dom !== effectiveDomain) return false;
    if (state.trendsGapsOnly && profileKeys.has(term.name.toLowerCase())) return false;
    return true;
  });

  el.trendsEmpty.classList.toggle('is-hidden', filtered.length > 0);
  el.trendList.replaceChildren();

  if (rawTerms.length) {
    const boardsCount = trends.boardCount || 1;
    const jobsAnalyzed = trends.totalJobsAnalyzed || 0;
    el.trendsMeta.textContent = `${jobsAnalyzed} role${jobsAnalyzed === 1 ? '' : 's'} · ${boardsCount} board${boardsCount === 1 ? '' : 's'}`;
  } else {
    el.trendsMeta.textContent = 'Local cache';
  }

  if (!filtered.length) return;
  const otherOwners = new Map();
  for (const p of state.profilesState.profiles) {
    if (p.id === profile.id) continue;
    for (const tag of [...p.skills, ...p.projectTags]) {
      const low = tag.toLowerCase();
      if (!otherOwners.has(low)) otherOwners.set(low, p.name);
    }
  }

  const topCount = filtered[0]?.count || 1;
  for (const term of filtered.slice(0, 24)) {
    const row = document.createElement('div');
    row.className = 'trend-row';

    const info = document.createElement('div');
    info.className = 'trend-info';

    const top = document.createElement('div');
    top.className = 'trend-top';

    const name = document.createElement('span');
    name.className = 'trend-name';
    name.textContent = term.name;

    const ownerName = otherOwners.get(term.name.toLowerCase());
    if (ownerName && !profileKeys.has(term.name.toLowerCase())) {
      const hint = document.createElement('span');
      hint.className = 'trend-other-pill';
      hint.textContent = `In ${ownerName}`;
      name.appendChild(hint);
    }

    const cnt = document.createElement('span');
    cnt.className = 'trend-count';
    cnt.textContent = `${term.count} roles`;

    top.append(name, cnt);

    const barTrack = document.createElement('div');
    barTrack.className = 'trend-bar-track';
    const barFill = document.createElement('div');
    barFill.className = 'trend-bar-fill';
    barFill.style.width = `${Math.max(8, Math.round((term.count / topCount) * 100))}%`;
    barTrack.appendChild(barFill);

    info.append(top, barTrack);

    const inProfile = profileKeys.has(term.name.toLowerCase());
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = inProfile ? 'trend-add-btn is-in-profile' : 'trend-add-btn';
    addBtn.disabled = inProfile;
    addBtn.textContent = inProfile ? '✓' : '+ Add';
    if (!inProfile) {
      addBtn.addEventListener('click', () => addSavedTag('skills', term.name));
    }

    row.append(info, addBtn);
    el.trendList.appendChild(row);
  }
}

function formatBytes(n) {
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function renderPrivacyView() {
  const enc = new TextEncoder();
  const bProfiles = enc.encode(JSON.stringify(state.profilesState)).length;
  const bTriage = enc.encode(JSON.stringify(state.triage)).length;
  const bIndex = enc.encode(JSON.stringify(state.boardIndex || {})).length;
  const bTrends = enc.encode(JSON.stringify(state.trends || {})).length;
  el.bytesProfiles.textContent = formatBytes(bProfiles);
  el.bytesTriage.textContent = formatBytes(bTriage);
  el.bytesIndex.textContent = formatBytes(bIndex);
  el.bytesTrends.textContent = formatBytes(bTrends);
  el.storageTotalLabel.textContent = formatBytes(bProfiles + bTriage + bIndex + bTrends);
}

function renderAll() {
  const crossBoardRows = computeCrossBoardMatches();
  renderHeaderAndNav(crossBoardRows);
  renderCrossBoardView(crossBoardRows);
  renderTriageView();
  renderProfilesView();
  renderTrendsView();
  renderPrivacyView();
}

function addSavedTag(kind, rawValue) {
  const clean = sanitizeCustomTag(rawValue);
  if (!clean) return false;
  const existing = allProfileTagKeys();
  if (existing.has(clean.toLowerCase())) {
    flashSavedBadge(`"${clean}" already active`);
    return false;
  }
  void updateActiveProfile(curr => ({
    ...curr,
    skills: kind === 'skills' ? [...curr.skills, clean] : [...curr.skills],
    projectTags: kind === 'projectTags' ? [...curr.projectTags, clean] : [...curr.projectTags],
  }));
  return true;
}

function addDraftTag(kind, rawValue) {
  if (!state.draft) return false;
  const clean = sanitizeCustomTag(rawValue);
  if (!clean) return false;
  const lower = clean.toLowerCase();
  const inDraft =
    state.draft.skills.some(s => s.toLowerCase() === lower) ||
    state.draft.projectTags.some(p => p.toLowerCase() === lower);
  if (inDraft) return false;
  state.draft[kind].push(clean);
  renderDraft();
  return true;
}

function startDraftFromText(rawText, sourceLabel, metaNote = '') {
  const extracted = extractResumeDraft(rawText);
  state.draft = {
    sourceLabel,
    skills: extracted.skills,
    projectTags: extracted.projectTags,
    suggestedYears: extracted.suggestedYears,
    applySuggestedYears: extracted.suggestedYears !== null,
  };
  const total = extracted.skills.length + extracted.projectTags.length;
  if (total === 0) {
    showNotice('warn', `No matching engineering keywords detected in ${sourceLabel}${metaNote}. You can still add custom tags below.`);
  } else {
    showNotice('ok', `Extracted ${extracted.skills.length} skills & ${extracted.projectTags.length} project tags from ${sourceLabel}${metaNote}.`);
  }
  renderDraft();
}

async function handleFile(file) {
  if (!file) return;
  clearNotice();
  if (file.size > MAX_PDF_BYTES) {
    showNotice('error', `File exceeds the 5 MB safety limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`);
    return;
  }
  const lowerName = (file.name || '').toLowerCase();
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
  const isTxt = file.type === 'text/plain' || lowerName.endsWith('.txt') || lowerName.endsWith('.md');

  if (!isPdf && !isTxt) {
    showNotice('warn', 'Unsupported format. Drop a text-based PDF or .txt file, or switch to "Paste text".');
    return;
  }
  if (isTxt) {
    const text = await file.text();
    startDraftFromText(text, file.name || 'resume.txt');
    return;
  }

  const buffer = await file.arrayBuffer();
  const result = await extractTextFromPdf(buffer);
  if (!result.ok) {
    if (result.reason === 'scanned') {
      state.importExpandedOverride = true;
      setImportMode('paste');
      showNotice('warn', result.message);
      renderProfilesView();
      el.pasteTextarea.focus();
      return;
    }
    showNotice('error', result.message);
    return;
  }

  const truncNote = result.truncated
    ? ` (first ${MAX_PDF_PAGES} of ${result.pageCount} pages)`
    : ` (${result.pageCount} page${result.pageCount === 1 ? '' : 's'})`;
  startDraftFromText(result.text, file.name || 'resume.pdf', truncNote);
}

async function applyDraftToProfile() {
  if (!state.draft) return;
  const draft = state.draft;
  const applyYears = draft.applySuggestedYears && draft.suggestedYears !== null ? draft.suggestedYears : null;

  state.draft = null;
  state.importExpandedOverride = false;
  el.pasteTextarea.value = '';
  el.fileInput.value = '';

  await updateActiveProfile(
    curr => ({
      ...curr,
      skills: [...curr.skills, ...draft.skills],
      projectTags: [...curr.projectTags, ...draft.projectTags],
      professionalYears: applyYears !== null ? applyYears : curr.professionalYears,
      maxYears: applyYears !== null ? applyYears : curr.maxYears,
    }),
    'Profile updated · Raw text discarded',
  );
  showNotice('ok', 'Profile saved locally and temporary resume text discarded from memory.');
}

function downloadBlob(filename, mimeType, content) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function wireEvents() {
  document.querySelectorAll('.nav-item[data-view]').forEach(btn => {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  });
  document.querySelectorAll('[data-jump-view]').forEach(btn => {
    btn.addEventListener('click', () => setView(btn.dataset.jumpView));
  });

  el.headerProfileSelect.addEventListener('change', () => {
    const id = el.headerProfileSelect.value;
    const target = state.profilesState.profiles.find(p => p.id === id);
    if (!target) return;
    state.importExpandedOverride = null;
    state.draft = null;
    void persistProfiles({ ...state.profilesState, activeProfileId: id }, `Switched to ${target.name}`);
  });

  // Cross-board filters
  el.matchesSearchInput.addEventListener('input', () => {
    state.matchesSearch = el.matchesSearchInput.value;
    renderCrossBoardView(computeCrossBoardMatches());
  });
  el.matchesRespectYoe.addEventListener('change', () => {
    state.matchesRespectYoe = el.matchesRespectYoe.checked;
    renderAll();
  });

  // Saved & Applied tabs + exports
  document.querySelectorAll('[data-triage-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.triageTab = btn.dataset.triageTab;
      renderTriageView();
    });
  });

  el.exportCsvBtn.addEventListener('click', () => {
    const csv = triageToCsv(state.triage);
    downloadBlob('ashbyfilter-roles.csv', 'text/csv;charset=utf-8', csv);
    flashSavedBadge('Exported CSV');
  });
  el.exportJsonBtn.addEventListener('click', () => {
    const json = JSON.stringify(state.triage, null, 2);
    downloadBlob('ashbyfilter-roles.json', 'application/json;charset=utf-8', json);
    flashSavedBadge('Exported JSON');
  });

  // Multi-profile controls
  el.newProfileBtn.addEventListener('click', () => {
    if (state.profilesState.profiles.length >= MAX_PROFILES) return;
    const idx = state.profilesState.profiles.length + 1;
    const defaultNames = ['Main Profile', 'Applied AI', 'Backend / Infra', 'Full-Stack', 'Staff / Lead'];
    const name = defaultNames[idx - 1] || `Track ${idx}`;
    const newEntry = normalizeProfileEntry(
      { id: makeProfileId(name), name, maxYears: activeProfile().maxYears, skills: [], projectTags: [] },
      name,
    );
    state.importExpandedOverride = true;
    state.draft = null;
    void persistProfiles(
      {
        ...state.profilesState,
        activeProfileId: newEntry.id,
        profiles: [...state.profilesState.profiles, newEntry],
      },
      `Created "${name}"`,
    );
  });

  el.saveProfileNameBtn.addEventListener('click', () => {
    const nextName = el.profileNameInput.value.trim().slice(0, 32);
    if (!nextName) return;
    void updateActiveProfile(curr => ({ ...curr, name: nextName }), `Renamed to "${nextName}"`);
  });
  el.profileNameInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.saveProfileNameBtn.click();
    }
  });

  el.duplicateProfileBtn.addEventListener('click', () => {
    if (state.profilesState.profiles.length >= MAX_PROFILES) return;
    const curr = activeProfile();
    const copyName = `${curr.name} Copy`.slice(0, 32);
    const copy = normalizeProfileEntry(
      { ...curr, id: makeProfileId(copyName), name: copyName, updatedAt: new Date().toISOString() },
      copyName,
    );
    void persistProfiles(
      {
        ...state.profilesState,
        activeProfileId: copy.id,
        profiles: [...state.profilesState.profiles, copy],
      },
      `Duplicated "${curr.name}"`,
    );
  });

  el.deleteProfileBtn.addEventListener('click', () => {
    if (state.profilesState.profiles.length <= 1) return;
    const curr = activeProfile();
    const remaining = state.profilesState.profiles.filter(p => p.id !== curr.id);
    state.importExpandedOverride = null;
    state.draft = null;
    void persistProfiles(
      {
        ...state.profilesState,
        activeProfileId: remaining[0].id,
        profiles: remaining,
      },
      `Deleted "${curr.name}"`,
    );
  });

  // Import controls
  el.toggleImportBtn.addEventListener('click', () => {
    const currentlyHidden = el.importCollapsibleBody.classList.contains('is-hidden');
    state.importExpandedOverride = currentlyHidden;
    renderProfilesView();
  });

  el.tabUploadBtn.addEventListener('click', () => setImportMode('upload'));
  el.tabPasteBtn.addEventListener('click', () => setImportMode('paste'));

  el.dropzone.addEventListener('click', () => el.fileInput.click());
  el.dropzone.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      el.fileInput.click();
    }
  });
  el.dropzone.addEventListener('dragover', e => {
    e.preventDefault();
    el.dropzone.classList.add('is-dragover');
  });
  el.dropzone.addEventListener('dragleave', () => el.dropzone.classList.remove('is-dragover'));
  el.dropzone.addEventListener('drop', e => {
    e.preventDefault();
    el.dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) void handleFile(file);
  });
  el.fileInput.addEventListener('change', () => {
    const file = el.fileInput.files?.[0];
    el.fileInput.value = '';
    if (file) void handleFile(file);
  });

  el.extractPasteBtn.addEventListener('click', () => {
    const text = el.pasteTextarea.value.trim();
    if (!text) {
      showNotice('warn', 'Paste your resume text above before extracting.');
      return;
    }
    startDraftFromText(text, 'pasted text');
  });
  el.clearPasteBtn.addEventListener('click', () => {
    el.pasteTextarea.value = '';
    clearNotice();
  });

  el.draftAddSkillBtn.addEventListener('click', () => {
    if (addDraftTag('skills', el.draftSkillInput.value)) el.draftSkillInput.value = '';
  });
  el.draftSkillInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.draftAddSkillBtn.click();
    }
  });

  el.draftAddProjectBtn.addEventListener('click', () => {
    if (addDraftTag('projectTags', el.draftProjectInput.value)) el.draftProjectInput.value = '';
  });
  el.draftProjectInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.draftAddProjectBtn.click();
    }
  });

  el.applySuggestedYearsCheck.addEventListener('change', () => {
    if (state.draft) state.draft.applySuggestedYears = el.applySuggestedYearsCheck.checked;
  });
  el.applyDraftBtn.addEventListener('click', () => void applyDraftToProfile());
  el.discardDraftBtn.addEventListener('click', () => {
    state.draft = null;
    el.pasteTextarea.value = '';
    el.fileInput.value = '';
    clearNotice();
    renderDraft();
  });

  // Experience limit controls
  document.querySelectorAll('[data-limit-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const raw = btn.getAttribute('data-limit-preset');
      const next = raw === 'any' ? null : clampMaxYears(Number(raw));
      void updateActiveProfile(curr => ({ ...curr, maxYears: next }), 'Filter limit saved');
    });
  });
  el.customYearsInput.addEventListener('change', () => {
    const raw = el.customYearsInput.value.trim();
    const next = raw === '' ? null : clampMaxYears(Number(raw));
    void updateActiveProfile(curr => ({ ...curr, maxYears: next }), 'Filter limit saved');
  });

  // Tag manual add
  el.addSkillBtn.addEventListener('click', () => {
    if (addSavedTag('skills', el.addSkillInput.value)) el.addSkillInput.value = '';
  });
  el.addSkillInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.addSkillBtn.click();
    }
  });
  el.addProjectBtn.addEventListener('click', () => {
    if (addSavedTag('projectTags', el.addProjectInput.value)) el.addProjectInput.value = '';
  });
  el.addProjectInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.addProjectBtn.click();
    }
  });

  // Trends filters
  document.querySelectorAll('#trendsDomainTabs [data-domain]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.trendsDomain = btn.dataset.domain;
      renderTrendsView();
    });
  });
  el.trendsGapsOnly.addEventListener('change', () => {
    state.trendsGapsOnly = el.trendsGapsOnly.checked;
    renderTrendsView();
  });

  // Privacy & Reset
  el.clearCacheBtn.addEventListener('click', () => {
    state.boardIndex = null;
    state.trends = null;
    renderAll();
    void chrome.storage.local
      .remove([STORAGE_KEYS.boardIndex, STORAGE_KEYS.trends])
      .then(() => flashSavedBadge('Cleared board cache'));
  });

  el.resetBtn.addEventListener('click', () => {
    if (!state.confirmReset) {
      state.confirmReset = true;
      el.resetBtn.textContent = 'Confirm Delete All';
      el.cancelResetBtn.classList.remove('is-hidden');
      el.resetConfirmCopy.classList.remove('is-hidden');
      return;
    }

    state.confirmReset = false;
    el.resetBtn.textContent = 'Delete All Data & Reset';
    el.cancelResetBtn.classList.add('is-hidden');
    el.resetConfirmCopy.classList.add('is-hidden');

    state.profilesState = normalizeProfilesState(null);
    state.triage = {};
    state.trends = null;
    state.boardIndex = null;
    state.draft = null;
    state.importExpandedOverride = null;
    el.pasteTextarea.value = '';
    el.fileInput.value = '';
    clearNotice();
    renderAll();

    void chrome.storage.local
      .remove([
        STORAGE_KEYS.profiles,
        STORAGE_KEYS.legacyProfile,
        STORAGE_KEYS.maxYears,
        STORAGE_KEYS.trends,
        STORAGE_KEYS.sortMode,
        STORAGE_KEYS.matchedOnly,
        STORAGE_KEYS.triage,
        STORAGE_KEYS.boardIndex,
      ])
      .then(() => flashSavedBadge('All data deleted'));
  });

  el.cancelResetBtn.addEventListener('click', () => {
    state.confirmReset = false;
    el.resetBtn.textContent = 'Delete All Data & Reset';
    el.cancelResetBtn.classList.add('is-hidden');
    el.resetConfirmCopy.classList.add('is-hidden');
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let dirty = false;
    if (Object.hasOwn(changes, STORAGE_KEYS.profiles)) {
      state.profilesState = normalizeProfilesState(changes[STORAGE_KEYS.profiles].newValue);
      dirty = true;
    }
    if (Object.hasOwn(changes, STORAGE_KEYS.triage)) {
      state.triage = normalizeTriageMap(changes[STORAGE_KEYS.triage].newValue);
      dirty = true;
    }
    if (Object.hasOwn(changes, STORAGE_KEYS.trends)) {
      state.trends = changes[STORAGE_KEYS.trends].newValue ?? null;
      dirty = true;
    }
    if (Object.hasOwn(changes, STORAGE_KEYS.boardIndex)) {
      state.boardIndex = changes[STORAGE_KEYS.boardIndex].newValue ?? null;
      dirty = true;
    }
    if (Object.hasOwn(changes, STUDIO_TAB_KEY)) {
      const req = changes[STUDIO_TAB_KEY].newValue;
      if (req?.tab && VIEW_META[req.tab]) {
        setView(req.tab);
      }
    }
    if (dirty) renderAll();
  });
}

async function init() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.profiles,
    STORAGE_KEYS.legacyProfile,
    STORAGE_KEYS.maxYears,
    STORAGE_KEYS.triage,
    STORAGE_KEYS.trends,
    STORAGE_KEYS.boardIndex,
    STUDIO_TAB_KEY,
  ]);

  state.profilesState = normalizeProfilesState(
    stored?.[STORAGE_KEYS.profiles],
    stored?.[STORAGE_KEYS.legacyProfile],
    stored?.[STORAGE_KEYS.maxYears],
  );
  state.triage = normalizeTriageMap(stored?.[STORAGE_KEYS.triage]);
  state.trends = stored?.[STORAGE_KEYS.trends] ?? null;
  state.boardIndex = stored?.[STORAGE_KEYS.boardIndex] ?? null;

  // Decide smart default landing view
  const requestedTab = stored?.[STUDIO_TAB_KEY];
  const hashTab = location.hash.replace(/^#/, '');
  const hasTags = allProfileTagKeys().size > 0;
  const hasBoardIndex = Object.keys(state.boardIndex?.boards || {}).length > 0;

  if (requestedTab?.tab && VIEW_META[requestedTab.tab] && Date.now() - (requestedTab.at || 0) < 10_000) {
    setView(requestedTab.tab);
    void chrome.storage.local.remove(STUDIO_TAB_KEY);
  } else if (VIEW_META[hashTab]) {
    setView(hashTab);
  } else if (hasTags && hasBoardIndex) {
    setView('matches');
  } else {
    setView('profiles');
  }

  renderAll();
  wireEvents();
}

void init();
