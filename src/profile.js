import {
  CURATED_QUICK_SKILLS,
  SKILL_CATALOG,
  extractResumeDraft,
  normalizeProfile,
} from './core/skills.mjs';
import { MAX_PDF_BYTES, MAX_PDF_PAGES, extractTextFromPdf } from './core/pdf.mjs';

const PROFILE_KEY = 'ashbyFilterProfile';
const MAX_YEARS_KEY = 'ashbyFilterMaxYears';
const TRENDS_KEY = 'ashbyFilterMarketTrends';
const SORT_MODE_KEY = 'ashbyFilterSortMode';

const CANONICAL_BY_KEY = new Map(SKILL_CATALOG.map(s => [s.name.toLowerCase(), s.name]));

const state = {
  profile: normalizeProfile(null),
  maxYears: null,
  trends: null,
  draft: null,
  confirmReset: false,
  saveTimer: null,
};

const el = {
  sidebarSummary: document.getElementById('sidebarSummary'),
  syncBadge: document.getElementById('syncBadge'),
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
  quickAddList: document.getElementById('quickAddList'),
  savedProjectsCount: document.getElementById('savedProjectsCount'),
  savedProjectsList: document.getElementById('savedProjectsList'),
  emptyProjectsCopy: document.getElementById('emptyProjectsCopy'),
  addProjectInput: document.getElementById('addProjectInput'),
  addProjectBtn: document.getElementById('addProjectBtn'),
  spotlightTagCount: document.getElementById('spotlightTagCount'),
  spotlightStatus: document.getElementById('spotlightStatus'),
  metricSkills: document.getElementById('metricSkills'),
  metricProjects: document.getElementById('metricProjects'),
  metricYears: document.getElementById('metricYears'),
  readinessRatio: document.getElementById('readinessRatio'),
  readinessTrack: document.getElementById('readinessTrack'),
  readinessFill: document.getElementById('readinessFill'),
  checkSkills: document.getElementById('checkSkills'),
  checkProjects: document.getElementById('checkProjects'),
  checkYears: document.getElementById('checkYears'),
  trendsMeta: document.getElementById('trendsMeta'),
  trendsEmpty: document.getElementById('trendsEmpty'),
  trendList: document.getElementById('trendList'),
  storageBytesLabel: document.getElementById('storageBytesLabel'),
  resetBtn: document.getElementById('resetBtn'),
  cancelResetBtn: document.getElementById('cancelResetBtn'),
  resetConfirmCopy: document.getElementById('resetConfirmCopy'),
};

function sanitizeCustomTag(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 48);
  if (!cleaned || /@/.test(cleaned) || /^https?:\/\//i.test(cleaned)) return '';
  return CANONICAL_BY_KEY.get(cleaned.toLowerCase()) ?? cleaned;
}

function clampYears(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const int = Math.round(num);
  if (int < 0) return 0;
  if (int > 99) return 99;
  return int;
}

function flashSavedBadge(text = 'Saved locally') {
  el.syncBadge.textContent = text;
  el.syncBadge.classList.add('is-saved');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => {
    el.syncBadge.classList.remove('is-saved');
    el.syncBadge.textContent = 'Ready · Local Storage';
  }, 1800);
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
    el.draftYearsLabel.textContent = `Detected ~${draft.suggestedYears} yr${draft.suggestedYears === 1 ? '' : 's'} in Experience section — apply as max limit`;
  } else {
    el.draftYearsRow.classList.add('is-hidden');
  }
}

function renderLimit() {
  const limit = state.maxYears;
  el.limitReadout.textContent = limit === null ? 'Any' : `≤ ${limit} yrs`;
  el.metricYears.textContent = limit === null ? 'Any' : `≤ ${limit} yrs`;
  el.customYearsInput.value = limit === null ? '' : String(limit);

  document.querySelectorAll('[data-limit-preset]').forEach(btn => {
    const raw = btn.getAttribute('data-limit-preset');
    const active = raw === 'any' ? limit === null : Number(raw) === limit;
    btn.classList.toggle('is-active', active);
  });
}

function allProfileTagKeys() {
  const keys = new Set();
  for (const s of state.profile.skills) keys.add(s.toLowerCase());
  for (const p of state.profile.projectTags) keys.add(p.toLowerCase());
  return keys;
}

function renderTags() {
  const { skills, projectTags } = state.profile;
  const distinctKeys = allProfileTagKeys();
  const totalDistinct = distinctKeys.size;

  el.totalTagsBadge.textContent = `${totalDistinct} active tag${totalDistinct === 1 ? '' : 's'}`;
  el.savedSkillsCount.textContent = String(skills.length);
  el.savedProjectsCount.textContent = String(projectTags.length);
  el.emptySkillsCopy.classList.toggle('is-hidden', skills.length > 0);
  el.emptyProjectsCopy.classList.toggle('is-hidden', projectTags.length > 0);

  el.savedSkillsList.replaceChildren();
  skills.forEach((skill, idx) => {
    el.savedSkillsList.appendChild(
      buildChip(skill, '', () => {
        const nextSkills = [...state.profile.skills];
        nextSkills.splice(idx, 1);
        void saveProfile({ ...state.profile, skills: nextSkills });
      }),
    );
  });

  el.savedProjectsList.replaceChildren();
  projectTags.forEach((tag, idx) => {
    el.savedProjectsList.appendChild(
      buildChip(tag, 'chip-project', () => {
        const nextProjects = [...state.profile.projectTags];
        nextProjects.splice(idx, 1);
        void saveProfile({ ...state.profile, projectTags: nextProjects });
      }),
    );
  });

  el.quickAddList.replaceChildren();
  for (const quick of CURATED_QUICK_SKILLS) {
    const inProfile = distinctKeys.has(quick.toLowerCase());
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = inProfile ? 'quick-btn is-added' : 'quick-btn';
    btn.disabled = inProfile;
    btn.textContent = inProfile ? `✓ ${quick}` : `+ ${quick}`;
    if (!inProfile) {
      btn.addEventListener('click', () => addSavedTag('skills', quick));
    }
    el.quickAddList.appendChild(btn);
  }
}

function renderRailInsights() {
  const distinctCount = allProfileTagKeys().size;
  el.spotlightTagCount.textContent = String(distinctCount);
  el.metricSkills.textContent = String(state.profile.skills.length);
  el.metricProjects.textContent = String(state.profile.projectTags.length);

  if (distinctCount > 0) {
    el.spotlightStatus.textContent = 'Matching is live across Ashby boards and job detail pages.';
  } else {
    el.spotlightStatus.textContent = 'Add skills or import a resume to unlock Best Match scoring on every Ashby board.';
  }

  const limitSummary = state.maxYears === null ? 'Any yrs' : `≤ ${state.maxYears} yrs`;
  el.sidebarSummary.textContent = distinctCount > 0
    ? `${distinctCount} tags · ${limitSummary}`
    : `No profile tags · ${limitSummary}`;

  const hasSkills = state.profile.skills.length > 0;
  const hasProjects = state.profile.projectTags.length > 0;
  const hasLimit = state.maxYears !== null;
  const doneCount = [hasSkills, hasProjects, hasLimit].filter(Boolean).length;

  el.readinessRatio.textContent = `${doneCount} of 3`;
  el.readinessTrack.setAttribute('aria-valuenow', String(doneCount));
  el.readinessFill.style.width = `${Math.round((doneCount / 3) * 100)}%`;
  el.checkSkills.classList.toggle('is-done', hasSkills);
  el.checkProjects.classList.toggle('is-done', hasProjects);
  el.checkYears.classList.toggle('is-done', hasLimit);

  // Market Trends
  const trends = state.trends;
  const terms = Array.isArray(trends?.topTerms) ? trends.topTerms.slice(0, 12) : [];
  el.trendsEmpty.classList.toggle('is-hidden', terms.length > 0);
  el.trendList.replaceChildren();

  if (terms.length > 0) {
    const boardsCount = trends.boardCount || 1;
    const jobsAnalyzed = trends.totalJobsAnalyzed || 0;
    el.trendsMeta.textContent = `${jobsAnalyzed} role${jobsAnalyzed === 1 ? '' : 's'} · ${boardsCount} board${boardsCount === 1 ? '' : 's'}`;
    const topCount = terms[0]?.count || 1;
    const profileKeys = allProfileTagKeys();

    for (const term of terms) {
      const row = document.createElement('div');
      row.className = 'trend-row';

      const info = document.createElement('div');
      info.className = 'trend-info';

      const top = document.createElement('div');
      top.className = 'trend-top';

      const name = document.createElement('span');
      name.className = 'trend-name';
      name.textContent = term.name;

      const cnt = document.createElement('span');
      cnt.className = 'trend-count';
      cnt.textContent = `${term.count}`;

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
  } else {
    el.trendsMeta.textContent = 'Local cache';
  }

  // Storage footprint
  const profileBytes = new TextEncoder().encode(JSON.stringify(state.profile)).length;
  el.storageBytesLabel.textContent = `${profileBytes} B`;
}

function renderAll() {
  renderLimit();
  renderTags();
  renderRailInsights();
  renderDraft();
}

async function saveProfile(nextRaw, badgeText = 'Saved locally') {
  const normalized = normalizeProfile({
    ...nextRaw,
    updatedAt: new Date().toISOString(),
  });
  state.profile = normalized;
  renderAll();
  await chrome.storage.local.set({ [PROFILE_KEY]: normalized });
  flashSavedBadge(badgeText);
}

async function saveMaxYears(nextYears, { silent = false } = {}) {
  const clamped = clampYears(nextYears);
  state.maxYears = clamped;
  renderLimit();
  renderRailInsights();
  if (clamped === null) {
    await chrome.storage.local.remove(MAX_YEARS_KEY);
  } else {
    await chrome.storage.local.set({ [MAX_YEARS_KEY]: clamped });
  }
  if (!silent) flashSavedBadge('Filter limit saved');
}

function addSavedTag(kind, rawValue) {
  const clean = sanitizeCustomTag(rawValue);
  if (!clean) return false;
  const existing = allProfileTagKeys();
  if (existing.has(clean.toLowerCase())) {
    flashSavedBadge(`"${clean}" already active`);
    return false;
  }
  const next = {
    ...state.profile,
    skills: kind === 'skills' ? [...state.profile.skills, clean] : [...state.profile.skills],
    projectTags: kind === 'projectTags' ? [...state.profile.projectTags, clean] : [...state.profile.projectTags],
  };
  void saveProfile(next);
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
      setImportMode('paste');
      showNotice('warn', result.message);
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
  const merged = normalizeProfile({
    ...state.profile,
    skills: [...state.profile.skills, ...draft.skills],
    projectTags: [...state.profile.projectTags, ...draft.projectTags],
    professionalYears:
      draft.applySuggestedYears && draft.suggestedYears !== null
        ? draft.suggestedYears
        : state.profile.professionalYears,
  });

  const applyYears = draft.applySuggestedYears && draft.suggestedYears !== null ? draft.suggestedYears : null;

  // Discard raw resume text and temporary draft immediately
  state.draft = null;
  el.pasteTextarea.value = '';
  el.fileInput.value = '';

  await saveProfile(merged, 'Profile updated · Raw text discarded');
  if (applyYears !== null) {
    await saveMaxYears(applyYears, { silent: true });
  }
  showNotice('ok', 'Profile saved locally and temporary resume text discarded from memory.');
}

function wireEvents() {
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
  el.dropzone.addEventListener('dragleave', () => {
    el.dropzone.classList.remove('is-dragover');
  });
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
    if (addDraftTag('skills', el.draftSkillInput.value)) {
      el.draftSkillInput.value = '';
    }
  });
  el.draftSkillInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.draftAddSkillBtn.click();
    }
  });

  el.draftAddProjectBtn.addEventListener('click', () => {
    if (addDraftTag('projectTags', el.draftProjectInput.value)) {
      el.draftProjectInput.value = '';
    }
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

  el.applyDraftBtn.addEventListener('click', () => {
    void applyDraftToProfile();
  });

  el.discardDraftBtn.addEventListener('click', () => {
    state.draft = null;
    el.pasteTextarea.value = '';
    el.fileInput.value = '';
    clearNotice();
    renderDraft();
  });

  document.querySelectorAll('[data-limit-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const raw = btn.getAttribute('data-limit-preset');
      void saveMaxYears(raw === 'any' ? null : Number(raw));
    });
  });

  el.customYearsInput.addEventListener('change', () => {
    const raw = el.customYearsInput.value.trim();
    void saveMaxYears(raw === '' ? null : Number(raw));
  });

  el.addSkillBtn.addEventListener('click', () => {
    if (addSavedTag('skills', el.addSkillInput.value)) {
      el.addSkillInput.value = '';
    }
  });
  el.addSkillInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.addSkillBtn.click();
    }
  });

  el.addProjectBtn.addEventListener('click', () => {
    if (addSavedTag('projectTags', el.addProjectInput.value)) {
      el.addProjectInput.value = '';
    }
  });
  el.addProjectInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.addProjectBtn.click();
    }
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
    el.resetBtn.textContent = 'Delete Profile & Reset';
    el.cancelResetBtn.classList.add('is-hidden');
    el.resetConfirmCopy.classList.add('is-hidden');

    state.profile = normalizeProfile(null);
    state.maxYears = null;
    state.trends = null;
    state.draft = null;
    el.pasteTextarea.value = '';
    el.fileInput.value = '';
    clearNotice();
    renderAll();

    void chrome.storage.local
      .remove([PROFILE_KEY, MAX_YEARS_KEY, TRENDS_KEY, SORT_MODE_KEY])
      .then(() => flashSavedBadge('Profile deleted'));
  });

  el.cancelResetBtn.addEventListener('click', () => {
    state.confirmReset = false;
    el.resetBtn.textContent = 'Delete Profile & Reset';
    el.cancelResetBtn.classList.add('is-hidden');
    el.resetConfirmCopy.classList.add('is-hidden');
  });

  document.querySelectorAll('.nav-item').forEach(link => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('is-active'));
      link.classList.add('is-active');
    });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let dirty = false;
    if (Object.hasOwn(changes, PROFILE_KEY)) {
      state.profile = normalizeProfile(changes[PROFILE_KEY].newValue);
      dirty = true;
    }
    if (Object.hasOwn(changes, MAX_YEARS_KEY)) {
      state.maxYears = clampYears(changes[MAX_YEARS_KEY].newValue);
      dirty = true;
    }
    if (Object.hasOwn(changes, TRENDS_KEY)) {
      state.trends = changes[TRENDS_KEY].newValue ?? null;
      dirty = true;
    }
    if (dirty) renderAll();
  });
}

async function init() {
  const stored = await chrome.storage.local.get([PROFILE_KEY, MAX_YEARS_KEY, TRENDS_KEY]);
  state.profile = normalizeProfile(stored?.[PROFILE_KEY]);
  state.maxYears = clampYears(stored?.[MAX_YEARS_KEY]);
  state.trends = stored?.[TRENDS_KEY] ?? null;
  renderAll();
  wireEvents();
}

void init();
