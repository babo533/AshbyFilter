import { createEmptyProfile, sanitizeProfileForStorage } from '../core/profile.mjs';
import { importResumeInput } from '../core/resume-import.mjs';

const banner = document.getElementById('banner');
const tenureNote = document.getElementById('tenure-note');
const confirmedYearsInput = document.getElementById('confirmed-years');
const defaultTrackSelect = document.getElementById('default-track');
const trackIdInput = document.getElementById('track-id');
const trackLabelInput = document.getElementById('track-label');
const fileInput = document.getElementById('resume-file');
const pasteTextArea = document.getElementById('paste-text');
const parsePasteBtn = document.getElementById('parse-paste-btn');
const parseTexBtn = document.getElementById('parse-tex-btn');
const trackTabs = document.getElementById('track-tabs');
const trackEditor = document.getElementById('track-editor');
const editRoleFamilies = document.getElementById('edit-role-families');
const editSkills = document.getElementById('edit-skills');
const editProjectTags = document.getElementById('edit-project-tags');
const editDomains = document.getElementById('edit-domains');
const bulletBankSummary = document.getElementById('bullet-bank-summary');
const applyTrackEditsBtn = document.getElementById('apply-track-edits-btn');
const removeTrackBtn = document.getElementById('remove-track-btn');
const saveProfileBtn = document.getElementById('save-profile-btn');
const deleteProfileBtn = document.getElementById('delete-profile-btn');

let currentProfile = createEmptyProfile();
let selectedTrackId = null;

function showBanner(message, isError = false) {
  banner.textContent = message;
  banner.className = isError ? 'status-banner error' : 'status-banner';
  banner.hidden = false;
}

function splitCsv(value) {
  return String(value ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

function renderProfile() {
  const exp = currentProfile.professionalExperience ?? {};
  confirmedYearsInput.value = String(exp.confirmedYears ?? 0);
  tenureNote.textContent =
    `Computed full-time: ${exp.computedFullTimeMonths ?? 0} mo | Internships (tracked separately): ${exp.internshipMonths ?? 0} mo | Projects: ${exp.projectCount ?? 0}.`;

  const trackIds = Object.keys(currentProfile.tracks ?? {});
  defaultTrackSelect.replaceChildren();
  for (const id of trackIds) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = currentProfile.tracks[id].label || id.toUpperCase();
    defaultTrackSelect.append(opt);
  }
  if (trackIds.length > 0) {
    defaultTrackSelect.value = trackIds.includes(currentProfile.defaultTrackId)
      ? currentProfile.defaultTrackId
      : trackIds[0];
  }

  trackTabs.replaceChildren();
  if (trackIds.length === 0) {
    const emptyMsg = document.createElement('p');
    emptyMsg.className = 'muted';
    emptyMsg.textContent = 'No tracks imported yet. Import a PDF, .tex, or pasted resume above.';
    trackTabs.append(emptyMsg);
    trackEditor.hidden = true;
    selectedTrackId = null;
    return;
  }

  if (!selectedTrackId || !currentProfile.tracks[selectedTrackId]) {
    selectedTrackId = trackIds[0];
  }

  for (const id of trackIds) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = currentProfile.tracks[id].label || id.toUpperCase();
    if (id === selectedTrackId) btn.className = 'primary';
    btn.addEventListener('click', () => {
      syncTrackEditorToDraft();
      selectedTrackId = id;
      renderProfile();
    });
    trackTabs.append(btn);
  }

  const track = currentProfile.tracks[selectedTrackId];
  trackEditor.hidden = false;
  editRoleFamilies.value = (track.targetRoleFamilies ?? []).join(', ');
  editSkills.value = (track.approvedSkills ?? []).join(', ');
  editProjectTags.value = (track.projectTags ?? []).join(', ');
  editDomains.value = (track.domainKeywords ?? []).join(', ');
  bulletBankSummary.textContent =
    `Verified bullet bank: ${track.bulletBank?.length ?? 0} bullets across ${track.workHistory?.length ?? 0} work entries and ${track.projects?.length ?? 0} projects.`;
}

function applyDraftToProfile(result) {
  if (!result?.ok || !result.draft) {
    const msg =
      result?.reason === 'scanned_or_unreadable_pdf'
        ? 'This PDF appears scanned or unreadable. Please paste your resume text into the box below.'
        : (result?.warnings?.[0] || `Import failed (${result?.reason ?? 'invalid input'}).`);
    showBanner(msg, true);
    if (result?.fallback === 'paste_text') pasteTextArea.focus();
    return;
  }

  const d = result.draft;
  const nextTracks = {
    ...(currentProfile.tracks ?? {}),
    [d.trackId]: {
      id: d.trackId,
      label: d.label,
      targetRoleFamilies: d.suggestedRoleFamilies,
      approvedSkills: d.suggestedSkills,
      projectTags: d.suggestedProjectTags,
      domainKeywords: d.suggestedDomainKeywords,
      workHistory: d.workHistory,
      projects: d.projects,
      bulletBank: d.bulletBank,
    },
  };

  currentProfile = sanitizeProfileForStorage({
    ...currentProfile,
    education: d.education?.length ? d.education : currentProfile.education,
    tracks: nextTracks,
  });
  selectedTrackId = d.trackId;
  // Discard raw file/paste input immediately after draft extraction
  fileInput.value = '';
  pasteTextArea.value = '';
  renderProfile();
  showBanner(`Imported draft for track '${d.label}' (${d.suggestedSkills.length} skills, ${d.bulletBank.length} bullets). Review and click Save Confirmed Profile.`);
}

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  const trackId = trackIdInput.value.trim().toLowerCase() || 'swe';
  const label = trackLabelInput.value.trim() || trackId.toUpperCase();

  try {
    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.pdf')) {
      const buf = await file.arrayBuffer();
      const res = await importResumeInput({ kind: 'pdf', bytes: new Uint8Array(buf) }, { trackId, label });
      applyDraftToProfile(res);
    } else if (lowerName.endsWith('.tex')) {
      const text = await file.text();
      const res = await importResumeInput({ kind: 'tex', text }, { trackId, label });
      applyDraftToProfile(res);
    } else {
      const text = await file.text();
      const res = await importResumeInput({ kind: 'text', text }, { trackId, label });
      applyDraftToProfile(res);
    }
  } catch {
    showBanner('Failed to read local file. Please paste resume text directly.', true);
  }
});

parsePasteBtn.addEventListener('click', async () => {
  const trackId = trackIdInput.value.trim().toLowerCase() || 'swe';
  const label = trackLabelInput.value.trim() || trackId.toUpperCase();
  const res = await importResumeInput({ kind: 'text', text: pasteTextArea.value }, { trackId, label });
  applyDraftToProfile(res);
});

parseTexBtn.addEventListener('click', async () => {
  const trackId = trackIdInput.value.trim().toLowerCase() || 'swe';
  const label = trackLabelInput.value.trim() || trackId.toUpperCase();
  const res = await importResumeInput({ kind: 'tex', text: pasteTextArea.value }, { trackId, label });
  applyDraftToProfile(res);
});

function syncTrackEditorToDraft() {
  if (!selectedTrackId || !currentProfile.tracks?.[selectedTrackId] || trackEditor.hidden) {
    return;
  }
  const prev = currentProfile.tracks[selectedTrackId];
  currentProfile = sanitizeProfileForStorage({
    ...currentProfile,
    defaultTrackId: defaultTrackSelect.value || currentProfile.defaultTrackId,
    professionalExperience: {
      ...currentProfile.professionalExperience,
      confirmedYears: Number(confirmedYearsInput.value) || 0,
    },
    tracks: {
      ...currentProfile.tracks,
      [selectedTrackId]: {
        ...prev,
        targetRoleFamilies: splitCsv(editRoleFamilies.value),
        approvedSkills: splitCsv(editSkills.value),
        projectTags: splitCsv(editProjectTags.value),
        domainKeywords: splitCsv(editDomains.value),
      },
    },
  });
}

applyTrackEditsBtn.addEventListener('click', () => {
  if (!selectedTrackId || !currentProfile.tracks[selectedTrackId]) return;
  syncTrackEditorToDraft();
  renderProfile();
  showBanner(`Updated track '${selectedTrackId}' in draft. Click Save Confirmed Profile to persist.`);
});

removeTrackBtn.addEventListener('click', () => {
  if (!selectedTrackId || !currentProfile.tracks[selectedTrackId]) return;
  const nextTracks = { ...currentProfile.tracks };
  delete nextTracks[selectedTrackId];
  currentProfile = sanitizeProfileForStorage({ ...currentProfile, tracks: nextTracks });
  selectedTrackId = null;
  renderProfile();
  showBanner('Track removed from draft. Click Save Confirmed Profile to persist.');
});

saveProfileBtn.addEventListener('click', async () => {
  try {
    syncTrackEditorToDraft();
    const payload = sanitizeProfileForStorage({
      ...currentProfile,
      defaultTrackId: defaultTrackSelect.value || currentProfile.defaultTrackId,
      professionalExperience: {
        ...currentProfile.professionalExperience,
        confirmedYears: Number(confirmedYearsInput.value) || 0,
      },
    });
    const res = await chrome.runtime.sendMessage({ type: 'ashbyfilter:save-profile', profile: payload });
    if (res?.ok) {
      currentProfile = res.profile;
      fileInput.value = '';
      pasteTextArea.value = '';
      renderProfile();
      showBanner('Confirmed profile saved locally in chrome.storage.local (raw inputs discarded).');
    } else {
      showBanner(`Could not save profile: ${res?.error ?? 'unknown error'}`, true);
    }
  } catch (error) {
    showBanner(`Save failed: ${error?.message ?? 'invalid profile'}`, true);
  }
});

deleteProfileBtn.addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'ashbyfilter:delete-profile' });
  if (res?.ok) {
    currentProfile = createEmptyProfile();
    selectedTrackId = null;
    fileInput.value = '';
    pasteTextArea.value = '';
    renderProfile();
    showBanner('Local profile deleted and storage cleared.');
  } else {
    showBanner('Could not delete profile.', true);
  }
});

async function init() {
  const res = await chrome.runtime.sendMessage({ type: 'ashbyfilter:get-profile' }).catch(() => null);
  if (res?.ok && res.profile) {
    currentProfile = res.profile;
  }
  renderProfile();
}

init();
