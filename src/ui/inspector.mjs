const ASHBY_ORIGIN = 'https://jobs.ashbyhq.com';

const titleEl = document.getElementById('job-title');
const applyLink = document.getElementById('apply-link');
const manageProfileBtn = document.getElementById('manage-profile-btn');
const banner = document.getElementById('banner');
const jobMetaEl = document.getElementById('job-meta');
const expEvidenceEl = document.getElementById('exp-evidence');
const matchCard = document.getElementById('match-card');
const matchRationaleEl = document.getElementById('match-rationale');
const trackScoresEl = document.getElementById('track-scores');
const matchEvidenceEl = document.getElementById('match-evidence');
const overleafCard = document.getElementById('overleaf-card');
const overleafCodeEl = document.getElementById('overleaf-code');
const copyLatexBtn = document.getElementById('copy-latex-btn');
const checklistEl = document.getElementById('checklist');

let currentOverleafBlock = '';

function showBanner(msg, isError = false) {
  banner.textContent = msg;
  banner.className = isError ? 'status-banner error' : 'status-banner';
  banner.hidden = false;
}

function safeAshbyHref(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  try {
    const parsed = new URL(raw);
    return parsed.origin === ASHBY_ORIGIN && !parsed.username && !parsed.password ? parsed.href : '';
  } catch {
    return '';
  }
}

function makeLabeledParagraph(label, value) {
  const p = document.createElement('p');
  const strong = document.createElement('strong');
  strong.textContent = `${label}: `;
  p.append(strong, document.createTextNode(value));
  return p;
}

manageProfileBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

copyLatexBtn.addEventListener('click', async () => {
  if (!currentOverleafBlock) return;
  try {
    await navigator.clipboard.writeText(currentOverleafBlock);
    showBanner('Copied verified Overleaf LaTeX block to clipboard.');
  } catch {
    showBanner('Clipboard access unavailable — select and copy the LaTeX block manually.', true);
  }
});

async function init() {
  const params = new URLSearchParams(location.search);
  const board = params.get('board') ?? '';
  const jobId = params.get('jobId') ?? '';

  if (!board || !jobId) {
    titleEl.textContent = 'Missing job reference';
    showBanner('Open this inspector from an Ashby job board using the "Inspect & Tailor" button.', true);
    return;
  }

  const res = await chrome.runtime
    .sendMessage({ type: 'ashbyfilter:get-job-inspector', board, jobId })
    .catch(() => null);

  if (!res?.ok) {
    titleEl.textContent = 'Job unavailable';
    showBanner(`Could not load job details (${res?.error ?? 'network error'}).`, true);
    return;
  }

  const job = res.job;
  titleEl.textContent = job.title || 'Untitled Role';
  jobMetaEl.textContent =
    `${job.board} · ${job.location || 'Location not listed'} · Mode: ${job.workMode} · Department: ${job.department || 'N/A'} · Seniority: ${res.seniority?.level ?? 'unknown'}`;
  expEvidenceEl.textContent = res.experience?.evidence
    ? `Experience evidence (${res.experience.ruleId}): ${res.experience.evidence}`
    : `Experience status: ${res.experience?.kind ?? 'unspecified'}`;

  const safeApply = safeAshbyHref(job.applyUrl);
  if (safeApply) {
    applyLink.href = safeApply;
    applyLink.hidden = false;
  }

  if (!res.hasProfile || !res.matchResult) {
    showBanner('No local profile configured yet. Click "Manage Profile" to enable multi-track scoring and grounded Overleaf bullet prep.');
    return;
  }

  const match = res.matchResult;
  matchCard.hidden = false;
  matchRationaleEl.textContent = match.recommendationRationale;

  trackScoresEl.replaceChildren();
  for (const ts of Object.values(match.perTrack ?? {})) {
    const pill = document.createElement('span');
    pill.className = ts.trackId === match.recommendedTrackId ? 'pill' : 'pill pill-muted';
    pill.textContent = `${ts.trackLabel}: ${ts.score}/100 (Skills ${ts.breakdown.skillScore}/45, Projects ${ts.breakdown.projectScore}/20, Family ${ts.breakdown.roleFamilyScore}/20, Exp ${ts.breakdown.experienceFitScore}/15)`;
    trackScoresEl.append(pill);
  }

  const rec = match.perTrack?.[match.recommendedTrackId];
  matchEvidenceEl.replaceChildren();
  if (rec) {
    matchEvidenceEl.append(
      makeLabeledParagraph('Matched skills', rec.matchedSkills.length ? rec.matchedSkills.join(', ') : 'None'),
      makeLabeledParagraph(
        'Matched projects',
        rec.matchedProjects.length ? rec.matchedProjects.map(p => `${p.tag} (${p.projectName})`).join(', ') : 'None',
      ),
      makeLabeledParagraph('Experience fit', rec.experienceFit?.rationale ?? 'N/A'),
      makeLabeledParagraph('Informational gaps (never hides role)', rec.gaps.length ? rec.gaps.join(', ') : 'None'),
    );
  }

  if (res.applyPrepBrief) {
    overleafCard.hidden = false;
    currentOverleafBlock = res.applyPrepBrief.overleafBlock || '% No verified bullets in selected track.';
    overleafCodeEl.textContent = currentOverleafBlock;

    checklistEl.replaceChildren();
    for (const item of res.applyPrepBrief.checklist ?? []) {
      const li = document.createElement('li');
      li.textContent = item;
      checklistEl.append(li);
    }
  }
}

init();
