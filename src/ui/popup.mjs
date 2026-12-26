const profileSummary = document.getElementById('profile-summary');
const filterSummary = document.getElementById('filter-summary');
const openProfileBtn = document.getElementById('open-profile-btn');

openProfileBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

async function init() {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'ashbyfilter:get-profile' });
    if (!res?.ok) {
      profileSummary.textContent = 'Could not read local extension state.';
      return;
    }
    const profile = res.profile;
    const trackList = profile?.tracks ? Object.values(profile.tracks) : [];
    if (trackList.length === 0) {
      profileSummary.textContent = 'No local resume profile saved yet. Filters work on every Ashby board without a profile.';
    } else {
      const labels = trackList.map(t => t.label).join(', ');
      const years = profile.professionalExperience?.confirmedYears ?? 0;
      const internMonths = profile.professionalExperience?.internshipMonths ?? 0;
      profileSummary.textContent = `Tracks: ${labels} · Confirmed full-time: ${years} yrs (Internships: ${internMonths} mo, separate).`;
    }

    const prefs = res.preferences ?? {};
    const active = [];
    if (prefs.maxYears !== null && prefs.maxYears !== undefined) active.push(`Max ${prefs.maxYears} YOE`);
    if (prefs.maxSeniority) active.push(`Max level: ${prefs.maxSeniority}`);
    if (prefs.entryLevelOnly) active.push('Entry-level preset');
    if (prefs.workModes?.length) active.push(`Mode: ${prefs.workModes.join('/')}`);
    if (prefs.locationQuery) active.push(`Location: ${prefs.locationQuery}`);
    filterSummary.textContent = active.length
      ? `Saved filters: ${active.join(' · ')}`
      : 'No default board filters active.';
  } catch {
    profileSummary.textContent = 'Extension background service worker unavailable.';
  }
}

init();
