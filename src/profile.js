import {
  ASHBY_BOARD_NAME_BY_KEY,
  ASHBY_DIRECTORY_BOARDS,
  ASHBY_SECTORS,
} from './core/boards.mjs';
import {
  DEFAULT_CATALOG_FEED_URLS,
  normalizeCatalogEndpoint,
  syncStaticCatalogFeed,
} from './core/catalog.mjs';
import { createCatalogStore } from './core/idb.mjs';
import {
  MAX_PROFILES,
  STORAGE_KEYS,
  clampMaxYears,
  findBestProfileForJob,
  getActiveProfile,
  jobTriageKey,
  makeProfileId,
  normalizeProfileEntry,
  normalizeProfilesState,
  normalizeTriageMap,
  triageToCsv,
} from './core/profiles.mjs';
import {
  CURATED_LOCATIONS,
  CURATED_QUICK_SKILLS,
  CURATED_TARGET_ROLES,
  SKILL_CATALOG,
  categoryToDomain,
  extractResumeDraft,
  inferProfileDomain,
  matchJobLocation,
  matchRoleTargets,
} from './core/skills.mjs';
import { MAX_PDF_BYTES, MAX_PDF_PAGES, extractTextFromPdf } from './core/pdf.mjs';

const STUDIO_TAB_KEY = 'ashbyFilterStudioTab';
const CATALOG_URL_KEY = 'ashbyFilterCatalogFeedUrl';
const DEFAULT_RENDER_LIMIT = 120;
const catalogStore = createCatalogStore();
const CANONICAL_BY_KEY = new Map(SKILL_CATALOG.map(s => [s.name.toLowerCase(), s.name]));

const KNOWN_BOARDS = {
  ...Object.fromEntries(ASHBY_BOARD_NAME_BY_KEY.entries()),
  anthropic: 'Anthropic',
  stripe: 'Stripe',
  vercel: 'Vercel',
};

const BANNER_STYLES = [
  { banner: 'obsidian', tileDark: false },
  { banner: 'pearl', tileDark: false },
  { banner: 'emerald', tileDark: true },
  { banner: 'slate', tileDark: true },
  { banner: 'graphite', tileDark: true },
];

const KNOWN_COMPANY_VISUALS = {
  openai: { banner: 'pearl', tileDark: false },
  ramp: { banner: 'obsidian', tileDark: false },
  modal: { banner: 'emerald', tileDark: true },
  perplexity: { banner: 'slate', tileDark: true },
  linear: { banner: 'graphite', tileDark: true },
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const VALID_VIEWS = new Set(['matches', 'saved', 'profiles', 'trends', 'privacy']);

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) {
      node.setAttribute(k, String(v));
    }
  }
  return node;
}

function formatBoardName(slug) {
  const s = String(slug || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (KNOWN_BOARDS[low]) return KNOWN_BOARDS[low];
  return s.replace(/(^|[-_.\s]+)([a-z])/g, (_, sep, ch) => (sep ? ' ' : '') + ch.toUpperCase());
}

function companyBadgeInfo(boardName) {
  const letter = formatBoardName(boardName).slice(0, 1).toUpperCase() || 'A';
  const rawKey = String(boardName || '').trim().toLowerCase();
  const key = rawKey.replace(/[^a-z0-9]/g, '');
  let hash = 0;
  for (let i = 0; i < rawKey.length; i++) {
    hash = (hash * 31 + rawKey.charCodeAt(i)) >>> 0;
  }
  return { letter, key, rawKey, hash };
}

function companyVisualStyle(boardName) {
  const { key, rawKey, hash } = companyBadgeInfo(boardName);
  return KNOWN_COMPANY_VISUALS[key] || KNOWN_COMPANY_VISUALS[rawKey] || BANNER_STYLES[hash % BANNER_STYLES.length];
}

function buildCompanyBadgeSvg(boardName, isLarge = false) {
  const { key, hash } = companyBadgeInfo(boardName);
  const size = isLarge ? 20 : 18;
  const svg = svgEl('svg', {
    class: 'company-badge-svg',
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': 'true',
  });

  if (key === 'openai') {
    // Crisp 6-node geometric blossom / intertwined hexagon knot
    for (let i = 0; i < 6; i++) {
      svg.appendChild(
        svgEl('path', {
          d: 'M9.65 13.36V7.45A3.35 3.35 0 0 1 16.34 7.24',
          stroke: 'currentColor',
          'stroke-width': 1.55,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          transform: i === 0 ? undefined : `rotate(${i * 60} 12 12)`,
        }),
      );
    }
    return svg;
  }

  if (key === 'ramp') {
    // Bold upward sweeping ramp curve + horizontal foot
    svg.appendChild(
      svgEl('path', {
        d: 'M4.5 18.6C10.9 18.2 15.1 13.9 16.9 5.4H19.4V18.6H12.4V15.9H16.6V10.8C14.7 15.2 10.8 18.1 4.5 18.6Z',
        fill: 'currentColor',
      }),
    );
    return svg;
  }

  if (key === 'modal') {
    // Crisp twin-prism geometric M ribbon
    svg.appendChild(
      svgEl('path', {
        d: 'M4.2 18.4V6.2L12 12.1L19.8 6.2V18.4H16.7V11.3L12 14.9L7.3 11.3V18.4H4.2Z',
        fill: 'currentColor',
      }),
    );
    return svg;
  }

  if (key === 'perplexity') {
    // Clean 8-ray geometric prism star
    const strokeAttrs = {
      stroke: 'currentColor',
      'stroke-width': 1.55,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    };
    svg.appendChild(svgEl('path', { d: 'M12 3.6V20.4', ...strokeAttrs }));
    svg.appendChild(svgEl('path', { d: 'M4.6 10.6L12 7.2L19.4 10.6', ...strokeAttrs }));
    svg.appendChild(svgEl('path', { d: 'M6.6 5.2L12 10.6L17.4 5.2V14.4L12 18.8L6.6 14.4V5.2Z', ...strokeAttrs }));
    svg.appendChild(svgEl('path', { d: 'M4.6 15.6L12 12.2L19.4 15.6', ...strokeAttrs }));
    return svg;
  }

  if (key === 'linear') {
    // Clean diagonal striped circle emblem
    svg.appendChild(svgEl('path', { d: 'M5.48 6.08A8.8 8.8 0 1 1 17.92 18.52Z', fill: 'currentColor' }));
    svg.appendChild(
      svgEl('path', {
        d: 'M4.65 7.15L16.85 19.35A8.8 8.8 0 0 1 15.83 19.93L4.07 8.17A8.8 8.8 0 0 1 4.65 7.15Z',
        fill: 'currentColor',
      }),
    );
    svg.appendChild(
      svgEl('path', {
        d: 'M3.59 9.39L14.61 20.41A8.8 8.8 0 0 1 13.48 20.68L3.32 10.52A8.8 8.8 0 0 1 3.59 9.39Z',
        fill: 'currentColor',
      }),
    );
    svg.appendChild(svgEl('path', { d: 'M3.2 11.9L12.1 20.8A8.8 8.8 0 0 1 3.2 11.9Z', fill: 'currentColor' }));
    return svg;
  }

  if (key === 'notion') {
    // Editorial isometric book/page N frame
    svg.appendChild(
      svgEl('path', {
        d: 'M5.2 6.8L15.8 5.2L18.8 7.1V17.9L8.2 19.3L5.2 17.2V6.8Z',
        stroke: 'currentColor',
        'stroke-width': 1.55,
        'stroke-linejoin': 'round',
      }),
    );
    svg.appendChild(
      svgEl('path', {
        d: 'M9.6 16.1V9.5L14.7 15.6V8.9',
        stroke: 'currentColor',
        'stroke-width': 1.65,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    return svg;
  }

  if (key === 'ashby') {
    // Clean 3-bar tapered funnel mark
    svg.appendChild(svgEl('rect', { x: 4, y: 5.5, width: 16, height: 2.8, rx: 1.4, fill: 'currentColor' }));
    svg.appendChild(svgEl('rect', { x: 6.8, y: 10.6, width: 10.4, height: 2.8, rx: 1.4, fill: 'currentColor' }));
    svg.appendChild(svgEl('rect', { x: 9.6, y: 15.7, width: 4.8, height: 2.8, rx: 1.4, fill: 'currentColor' }));
    return svg;
  }

  if (key === 'anthropic') {
    // Slanted architectural A + parallel diagonal bar
    svg.appendChild(
      svgEl('path', {
        d: 'M5.2 18.2L9.7 5.8H12.1L16.6 18.2H14.2L13.1 15H8.7L7.6 18.2H5.2ZM9.4 13H12.4L10.9 8.5L9.4 13Z',
        fill: 'currentColor',
      }),
    );
    svg.appendChild(
      svgEl('path', {
        d: 'M14.3 5.8H16.6L20 18.2H17.7L14.3 5.8Z',
        fill: 'currentColor',
      }),
    );
    return svg;
  }

  if (key === 'stripe') {
    // Crisp slanted ribbon stripe mark
    svg.appendChild(
      svgEl('path', {
        d: 'M6 9.8L18 6.4V9.9L6 13.3V9.8Z',
        fill: 'currentColor',
      }),
    );
    svg.appendChild(
      svgEl('path', {
        d: 'M6 14.9L18 11.5V15L6 18.4V14.9Z',
        fill: 'currentColor',
        opacity: 0.72,
      }),
    );
    return svg;
  }

  if (key === 'vercel') {
    // Minimalist equilateral prism triangle
    svg.appendChild(svgEl('path', { d: 'M12 5L20 18.6H4L12 5Z', fill: 'currentColor' }));
    return svg;
  }

  if (key === 'elevenlabs') {
    // Iconic twin vertical monolith bars
    svg.appendChild(svgEl('rect', { x: 7.1, y: 5, width: 3.4, height: 14, rx: 1.1, fill: 'currentColor' }));
    svg.appendChild(svgEl('rect', { x: 13.5, y: 5, width: 3.4, height: 14, rx: 1.1, fill: 'currentColor' }));
    return svg;
  }

  if (key === 'supabase') {
    // Geometric lightning-prism bolt
    svg.appendChild(
      svgEl('path', {
        d: 'M13.2 4.4L5.6 13.6H11.6L10.8 19.6L18.4 10.4H12.4L13.2 4.4Z',
        fill: 'currentColor',
      }),
    );
    return svg;
  }

  // Deterministic geometric emblem fallback (never a plain letter)
  const variant = hash % 4;
  if (variant === 0) {
    // Layered concentric circle emblem
    svg.appendChild(
      svgEl('circle', { cx: 12, cy: 12, r: 7.6, stroke: 'currentColor', 'stroke-width': 1.65 }),
    );
    svg.appendChild(
      svgEl('circle', { cx: 12, cy: 12, r: 4.1, stroke: 'currentColor', 'stroke-width': 1.5, opacity: 0.65 }),
    );
    svg.appendChild(svgEl('circle', { cx: 12, cy: 12, r: 1.6, fill: 'currentColor' }));
  } else if (variant === 1) {
    // Diamond-in-frame
    svg.appendChild(
      svgEl('rect', {
        x: 4.5,
        y: 4.5,
        width: 15,
        height: 15,
        rx: 3.5,
        stroke: 'currentColor',
        'stroke-width': 1.6,
      }),
    );
    svg.appendChild(svgEl('path', { d: 'M12 7.6L16.4 12L12 16.4L7.6 12L12 7.6Z', fill: 'currentColor' }));
  } else if (variant === 2) {
    // Editorial nested arch
    svg.appendChild(
      svgEl('path', {
        d: 'M5.5 18.5V11.5A6.5 6.5 0 0 1 18.5 11.5V18.5',
        stroke: 'currentColor',
        'stroke-width': 1.7,
        'stroke-linecap': 'round',
      }),
    );
    svg.appendChild(
      svgEl('path', {
        d: 'M9 18.5V12A3 3 0 0 1 15 12V18.5',
        stroke: 'currentColor',
        'stroke-width': 1.6,
        'stroke-linecap': 'round',
        opacity: 0.72,
      }),
    );
    svg.appendChild(
      svgEl('line', {
        x1: 4.5,
        y1: 18.5,
        x2: 19.5,
        y2: 18.5,
        stroke: 'currentColor',
        'stroke-width': 1.6,
        'stroke-linecap': 'round',
      }),
    );
  } else {
    // Stepped ascending architectural bars
    svg.appendChild(svgEl('rect', { x: 4.8, y: 12.8, width: 3.6, height: 6.2, rx: 1.2, fill: 'currentColor', opacity: 0.58 }));
    svg.appendChild(svgEl('rect', { x: 10.2, y: 9.2, width: 3.6, height: 9.8, rx: 1.2, fill: 'currentColor', opacity: 0.8 }));
    svg.appendChild(svgEl('rect', { x: 15.6, y: 5.2, width: 3.6, height: 13.8, rx: 1.2, fill: 'currentColor' }));
  }
  return svg;
}

function buildHeartSvg(filled = false) {
  const svg = svgEl('svg', {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: filled ? 'currentColor' : 'none',
    'aria-hidden': 'true',
  });
  svg.appendChild(
    svgEl('path', {
      d: 'M12 20.4l-1.35-1.23C5.85 14.82 2.7 11.96 2.7 8.45 2.7 5.58 4.95 3.35 7.8 3.35c1.62 0 3.17.75 4.2 1.94 1.03-1.19 2.58-1.94 4.2-1.94 2.85 0 5.1 2.23 5.1 5.1 0 3.51-3.15 6.37-7.95 10.73L12 20.4z',
      stroke: 'currentColor',
      'stroke-width': 1.85,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
  );
  return svg;
}

function buildStarSvg() {
  const svg = svgEl('svg', {
    width: 12,
    height: 12,
    viewBox: '0 0 20 20',
    fill: 'currentColor',
    'aria-hidden': 'true',
  });
  svg.appendChild(
    svgEl('path', {
      d: 'M10 1.8l2.47 5.01 5.53.8-4 3.9.94 5.51L10 14.42l-4.94 2.6.94-5.51-4-3.9 5.53-.8L10 1.8z',
    }),
  );
  return svg;
}

function populateCompanyTile(tileEl, boardName, isLarge = false) {
  if (!tileEl) return;
  if (isLarge) {
    tileEl.className = 'company-tile company-tile--lg';
  } else {
    const { tileDark } = companyVisualStyle(boardName);
    tileEl.className = tileDark ? 'company-tile company-tile--dark' : 'company-tile';
  }
  tileEl.setAttribute('aria-hidden', 'true');
  tileEl.replaceChildren(buildCompanyBadgeSvg(boardName, isLarge));
}

function isStrongMatch(score, jdCount) {
  const n = Number(score) || 0;
  const total = Number(jdCount) || 0;
  return n >= 4 || (n >= 3 && total >= 4 && n / total >= 0.5);
}

function renderSheetStarScore(scoreEl, score, denom) {
  if (!scoreEl) return;
  const safeScore = Number(score) || 0;
  const safeDenom = Number(denom) || 0;
  if (safeScore <= 0) {
    scoreEl.replaceChildren();
    scoreEl.removeAttribute('aria-label');
    return;
  }
  const label =
    safeDenom > 0
      ? `${safeScore}/${safeDenom} match`
      : `${safeScore} ${safeScore === 1 ? 'skill' : 'skills'}`;
  scoreEl.setAttribute('aria-label', label);
  const textNode = document.createElement('span');
  textNode.textContent = label;
  scoreEl.replaceChildren(buildStarSvg(), textNode);
}

function fitPhrase(score, jdCount) {
  const n = Number(score) || 0;
  const strong = isStrongMatch(n, jdCount);
  if (strong) {
    return { text: `Great fit · ${n} skills`, strong: true };
  }
  if (n >= 3) {
    return { text: `Strong overlap · ${n} skills`, strong: false };
  }
  if (n >= 1) {
    return { text: `Good match · ${n} ${n === 1 ? 'skill' : 'skills'}`, strong: false };
  }
  return { text: '', strong: false };
}

const state = {
  profilesState: normalizeProfilesState(null),
  triage: {},
  trends: null,
  boardIndex: null,
  catalogRoles: [],
  catalogMeta: null,
  catalogBytes: 0,
  catalogFeedUrl: '',
  draft: null,
  activeView: 'profiles',
  triageTab: 'saved',
  matchesBoardFilter: 'all',
  matchesLocationFilter: 'all',
  matchesSearch: '',
  matchesRespectYoe: true,
  matchesRespectLocation: true,
  matchesTargetRolesOnly: false,
  matchesRenderLimit: DEFAULT_RENDER_LIMIT,
  selectedMatchKey: null,
  selectedTriageKey: null,
  visibleMatches: [],
  visibleTriageEntries: [],
  trendsDomain: 'matching',
  trendsGapsOnly: false,
  importExpandedOverride: null,
  confirmReset: false,
  saveTimer: null,
  matchNoteTimer: null,
  triageNoteTimer: null,
};

const el = {
  // Top navigation & footer
  brandHomeLink: document.getElementById('brandHomeLink'),
  headerProfileSelect: document.getElementById('headerProfileSelect'),
  syncBadge: document.getElementById('syncBadge'),
  sidebarSummary: document.getElementById('sidebarSummary'),
  navMatchesCount: document.getElementById('navMatchesCount'),
  navSavedCount: document.getElementById('navSavedCount'),
  navProfilesCount: document.getElementById('navProfilesCount'),

  // View 1: For You (matches)
  topbarYoeLabel: document.getElementById('topbarYoeLabel'),
  scanBoardsToggleBtn: document.getElementById('scanBoardsToggleBtn'),
  scanPanel: document.getElementById('scanPanel'),
  syncCatalogBtn: document.getElementById('syncCatalogBtn'),
  catalogSyncMeta: document.getElementById('catalogSyncMeta'),
  catalogUrlInput: document.getElementById('catalogUrlInput'),
  syncCatalogUrlBtn: document.getElementById('syncCatalogUrlBtn'),
  scanTopBoardsBtn: document.getElementById('scanTopBoardsBtn'),
  scanCustomBoardInput: document.getElementById('scanCustomBoardInput'),
  scanCustomBoardBtn: document.getElementById('scanCustomBoardBtn'),
  scanSectorList: document.getElementById('scanSectorList'),
  scanStatusNotice: document.getElementById('scanStatusNotice'),
  emptyScanTopBtn: document.getElementById('emptyScanTopBtn'),
  matchesBoardPills: document.getElementById('matchesBoardPills'),
  matchesBoardSelect: document.getElementById('matchesBoardSelect'),
  matchesLocationSelect: document.getElementById('matchesLocationSelect'),
  matchesLocationPrefWrap: document.getElementById('matchesLocationPrefWrap'),
  matchesRespectLocation: document.getElementById('matchesRespectLocation'),
  topbarLocLabel: document.getElementById('topbarLocLabel'),
  matchesSearchInput: document.getElementById('matchesSearchInput'),
  matchesTargetRolesWrap: document.getElementById('matchesTargetRolesWrap'),
  matchesTargetRolesOnly: document.getElementById('matchesTargetRolesOnly'),
  matchesRespectYoe: document.getElementById('matchesRespectYoe'),
  matchesSummaryText: document.getElementById('matchesSummaryText'),
  matchesEmptyCard: document.getElementById('matchesEmptyCard'),
  matchesEmptyTitle: document.getElementById('matchesEmptyTitle'),
  matchesEmptyCopy: document.getElementById('matchesEmptyCopy'),
  matchesTableWrap: document.getElementById('matchesTableWrap'),
  crossBoardList: document.getElementById('crossBoardList'),
  matchesLoadMoreWrap: document.getElementById('matchesLoadMoreWrap'),
  matchesLoadMoreLabel: document.getElementById('matchesLoadMoreLabel'),
  matchesLoadMoreBtn: document.getElementById('matchesLoadMoreBtn'),
  matchesInspectorEmpty: document.getElementById('matchesInspectorEmpty'),
  matchesInspectorContent: document.getElementById('matchesInspectorContent'),
  inspCompanyBadge: document.getElementById('inspCompanyBadge'),
  inspStarScore: document.getElementById('inspStarScore'),
  inspOpenLink: document.getElementById('inspOpenLink'),
  inspTitle: document.getElementById('inspTitle'),
  inspMeta: document.getElementById('inspMeta'),
  inspYoeCopy: document.getElementById('inspYoeCopy'),
  inspAltFitBanner: document.getElementById('inspAltFitBanner'),
  inspAltFitText: document.getElementById('inspAltFitText'),
  inspAltFitSwitchBtn: document.getElementById('inspAltFitSwitchBtn'),
  inspMatchedSection: document.getElementById('inspMatchedSection'),
  inspMatchedLabel: document.getElementById('inspMatchedLabel'),
  inspMatchedChips: document.getElementById('inspMatchedChips'),
  inspMissingSection: document.getElementById('inspMissingSection'),
  inspMissingChips: document.getElementById('inspMissingChips'),
  inspFacts: document.getElementById('inspFacts'),
  inspTeamRow: document.getElementById('inspTeamRow'),
  inspTeamVal: document.getElementById('inspTeamVal'),
  inspLocRow: document.getElementById('inspLocRow'),
  inspLocVal: document.getElementById('inspLocVal'),
  inspNotesInput: document.getElementById('inspNotesInput'),
  inspSaveBtn: document.getElementById('inspSaveBtn'),
  inspAppliedBtn: document.getElementById('inspAppliedBtn'),
  inspDismissBtn: document.getElementById('inspDismissBtn'),

  // View 2: Shortlist (saved)
  shortlistSubtitle: document.getElementById('shortlistSubtitle'),
  countTabSaved: document.getElementById('countTabSaved'),
  countTabApplied: document.getElementById('countTabApplied'),
  countTabDismissed: document.getElementById('countTabDismissed'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  triageEmptyCard: document.getElementById('triageEmptyCard'),
  triageEmptyTitle: document.getElementById('triageEmptyTitle'),
  triageEmptyCopy: document.getElementById('triageEmptyCopy'),
  triageTableWrap: document.getElementById('triageTableWrap'),
  triageList: document.getElementById('triageList'),
  triageInspectorEmpty: document.getElementById('triageInspectorEmpty'),
  triageInspectorContent: document.getElementById('triageInspectorContent'),
  triageInspCompanyBadge: document.getElementById('triageInspCompanyBadge'),
  triageInspStarScore: document.getElementById('triageInspStarScore'),
  triageInspOpenLink: document.getElementById('triageInspOpenLink'),
  triageInspTitle: document.getElementById('triageInspTitle'),
  triageInspMeta: document.getElementById('triageInspMeta'),
  triageInspScoreCopy: document.getElementById('triageInspScoreCopy'),
  triageInspMatchedSection: document.getElementById('triageInspMatchedSection'),
  triageInspMatchedLabel: document.getElementById('triageInspMatchedLabel'),
  triageInspMatchedChips: document.getElementById('triageInspMatchedChips'),
  triageInspMissingSection: document.getElementById('triageInspMissingSection'),
  triageInspMissingChips: document.getElementById('triageInspMissingChips'),
  triageInspNotesInput: document.getElementById('triageInspNotesInput'),
  triageInspFooter: document.getElementById('triageInspFooter'),

  // View 3: Resume slots (profiles)
  profileTabs: document.getElementById('profileTabs'),
  newProfileBtn: document.getElementById('newProfileBtn'),
  profileNameInput: document.getElementById('profileNameInput'),
  saveProfileNameBtn: document.getElementById('saveProfileNameBtn'),
  slotResumeLabel: document.getElementById('slotResumeLabel'),
  savedTargetRolesCount: document.getElementById('savedTargetRolesCount'),
  savedTargetRolesList: document.getElementById('savedTargetRolesList'),
  emptyTargetRolesCopy: document.getElementById('emptyTargetRolesCopy'),
  addTargetRoleInput: document.getElementById('addTargetRoleInput'),
  addTargetRoleBtn: document.getElementById('addTargetRoleBtn'),
  quickTargetRolesWrap: document.getElementById('quickTargetRolesWrap'),
  quickTargetRolesList: document.getElementById('quickTargetRolesList'),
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
  draftRolesGroup: document.getElementById('draftRolesGroup'),
  draftRolesCount: document.getElementById('draftRolesCount'),
  draftRolesList: document.getElementById('draftRolesList'),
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
  locationReadout: document.getElementById('locationReadout'),
  savedLocationsCount: document.getElementById('savedLocationsCount'),
  savedLocationsList: document.getElementById('savedLocationsList'),
  emptyLocationsCopy: document.getElementById('emptyLocationsCopy'),
  addLocationInput: document.getElementById('addLocationInput'),
  addLocationBtn: document.getElementById('addLocationBtn'),
  quickLocationsWrap: document.getElementById('quickLocationsWrap'),
  quickLocationsList: document.getElementById('quickLocationsList'),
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

  // View 4: Insights (trends)
  trendsGapsOnly: document.getElementById('trendsGapsOnly'),
  trendsMeta: document.getElementById('trendsMeta'),
  trendsEmpty: document.getElementById('trendsEmpty'),
  trendSheet: document.getElementById('trendSheet'),
  trendList: document.getElementById('trendList'),

  // View 5: Privacy
  storageTotalLabel: document.getElementById('storageTotalLabel'),
  bytesProfiles: document.getElementById('bytesProfiles'),
  bytesTriage: document.getElementById('bytesTriage'),
  bytesIndex: document.getElementById('bytesIndex'),
  bytesCatalog: document.getElementById('bytesCatalog'),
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

function buildOtherProfileOwnersMap(profile = activeProfile()) {
  const otherOwners = new Map();
  for (const p of state.profilesState.profiles) {
    if (p.id === profile.id) continue;
    for (const tag of [...p.skills, ...p.projectTags]) {
      const low = tag.toLowerCase();
      if (!otherOwners.has(low)) otherOwners.set(low, p.name);
    }
  }
  return otherOwners;
}

function sanitizeCustomTag(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 48);
  if (!cleaned || /@/.test(cleaned) || /^https?:\/\//i.test(cleaned)) return '';
  return CANONICAL_BY_KEY.get(cleaned.toLowerCase()) ?? cleaned;
}

function safeExternalUrl(url) {
  if (typeof url === 'string' && /^https:\/\//i.test(url)) return url;
  return '#';
}

function flashSavedBadge(text = 'Saved') {
  el.syncBadge.textContent = text;
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => {
    el.syncBadge.textContent = '';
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

function computeStorageFootprint() {
  const enc = new TextEncoder();
  const bProfiles = enc.encode(JSON.stringify(state.profilesState)).length;
  const bTriage = enc.encode(JSON.stringify(state.triage)).length;
  const bIndex = enc.encode(JSON.stringify(state.boardIndex || {})).length;
  const bTrends = enc.encode(JSON.stringify(state.trends || {})).length;
  return {
    bProfiles,
    bTriage,
    bIndex,
    bTrends,
    total: bProfiles + bTriage + bIndex + bTrends,
  };
}

function setView(viewName) {
  if (!VALID_VIEWS.has(viewName)) viewName = 'profiles';
  state.activeView = viewName;

  document.querySelectorAll('.nav-tab[data-view], #navPrivacy[data-view]').forEach(btn => {
    const active = btn.dataset.view === viewName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.view-pane').forEach(pane => {
    pane.classList.toggle('is-hidden', pane.id !== `view-${viewName}`);
  });
}

async function persistProfiles(nextState, badgeText = 'Saved') {
  const prevActiveId = state.profilesState.activeProfileId;
  const normalized = normalizeProfilesState(nextState);
  state.profilesState = normalized;
  if (normalized.activeProfileId !== prevActiveId) {
    state.selectedMatchKey = null;
  }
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
      targetRoles: active.targetRoles,
      preferredLocations: active.preferredLocations,
      workMode: active.workMode,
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

async function updateActiveProfile(updater, badgeText = 'Saved') {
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
    if (prev?.viewedAt || prev?.note) {
      nextMap[key] = {
        ...prev,
        status: null,
        viewedAt: prev.viewedAt || now,
        updatedAt: now,
      };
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
      ? 'Saved'
      : nextStatus === 'applied'
        ? 'Applied'
        : nextStatus === 'dismissed'
          ? 'Passed'
          : 'Restored';
  void persistTriage(nextMap, label);
}

function saveMatchNote(key, rawValue) {
  if (!key) return;
  const noteText = String(rawValue ?? '').trim().slice(0, 280);
  const prev = state.triage[key];
  if (!prev && !noteText) return;
  if (prev && (prev.note || '') === noteText) return;
  const now = new Date().toISOString();
  const nextMap = { ...state.triage };
  if (prev) {
    nextMap[key] = {
      ...prev,
      status: prev.status ?? null,
      viewedAt: prev.viewedAt || (prev.status ? null : now),
      note: noteText,
      updatedAt: now,
    };
  } else {
    const row = state.visibleMatches.find(r => r.triageKey === key);
    if (!row) return;
    nextMap[key] = {
      status: null,
      viewedAt: now,
      savedAt: null,
      appliedAt: null,
      dismissedAt: null,
      updatedAt: now,
      note: noteText,
      meta: buildMatchMetaPayload(row),
    };
  }
  void persistTriage(nextMap, 'Note saved');
}

function saveTriageNote(key, rawValue) {
  if (!key || !state.triage[key]) return;
  const noteText = String(rawValue ?? '').trim().slice(0, 280);
  if ((state.triage[key].note || '') === noteText) return;
  const nextMap = { ...state.triage };
  nextMap[key] = {
    ...nextMap[key],
    note: noteText,
    updatedAt: new Date().toISOString(),
  };
  void persistTriage(nextMap, 'Note saved');
}

function formatRoleYoe(exp) {
  if (!exp || exp.kind === 'unspecified') return '';
  if (exp.kind === 'review') return 'Experience varies';
  if (exp.kind === 'seniority') {
    const label = exp.seniorityLabel || 'Senior';
    return `${label} (~${exp.minimum ?? 5}+ yrs)`;
  }
  const hasMax = typeof exp.maximum === 'number' && Number.isFinite(exp.maximum);
  let range = exp.upperBoundOnly && hasMax ? `≤${exp.maximum}` : String(exp.minimum ?? '');
  if (!exp.upperBoundOnly && hasMax) {
    range += `–${exp.maximum}${exp.openEnded ? '+' : ''}`;
  } else if (!exp.upperBoundOnly && exp.openEnded) {
    range += '+';
  }
  return exp.kind === 'preferred' ? `${range} yrs pref.` : `${range} yrs`;
}

function getMergedBoardsMap() {
  const merged = new Map();

  // 1. Seed with full pre-indexed catalog roles cached in IndexedDB
  if (Array.isArray(state.catalogRoles) && state.catalogRoles.length > 0) {
    for (const role of state.catalogRoles) {
      if (!role || !role.boardKey || !role.id) continue;
      let entry = merged.get(role.boardKey);
      if (!entry) {
        entry = {
          board: role.board || role.boardKey,
          boardKey: role.boardKey,
          roleById: new Map(),
        };
        merged.set(role.boardKey, entry);
      }
      entry.roleById.set(role.id, role);
    }
  }

  // 2. Overlay live browser-scanned / visited boards (live roles win on duplicate jobId)
  const liveBoards =
    state.boardIndex?.boards && typeof state.boardIndex.boards === 'object' ? state.boardIndex.boards : {};
  for (const b of Object.values(liveBoards)) {
    if (!b || !b.boardKey || !Array.isArray(b.roles)) continue;
    let entry = merged.get(b.boardKey);
    if (!entry) {
      entry = {
        board: b.board || b.boardKey,
        boardKey: b.boardKey,
        roleById: new Map(),
      };
      merged.set(b.boardKey, entry);
    } else if (b.board) {
      entry.board = b.board;
    }
    for (const role of b.roles) {
      if (role && role.id) entry.roleById.set(role.id, role);
    }
  }

  const out = {};
  for (const [boardKey, entry] of merged.entries()) {
    out[boardKey] = {
      board: entry.board,
      boardKey,
      roles: [...entry.roleById.values()],
    };
  }
  return out;
}

function computeCrossBoardMatches() {
  const profile = activeProfile();
  const skillSet = new Set(profile.skills.map(s => s.toLowerCase()));
  const projectSet = new Set(profile.projectTags.map(p => p.toLowerCase()));
  const targetRoles = Array.isArray(profile.targetRoles) ? profile.targetRoles : [];
  const preferredLocations = Array.isArray(profile.preferredLocations) ? profile.preferredLocations : [];
  const workMode = profile.workMode || 'any';
  const hasLocPrefs = preferredLocations.length > 0 || workMode !== 'any';
  const hasTags = skillSet.size + projectSet.size > 0;
  const hasTargetRoles = targetRoles.length > 0;
  const boardsObj = getMergedBoardsMap();

  const rows = [];
  for (const boardEntry of Object.values(boardsObj)) {
    if (!boardEntry || !Array.isArray(boardEntry.roles)) continue;
    for (const role of boardEntry.roles) {
      const triageKey = jobTriageKey(boardEntry.board, role.id);
      const triaged = state.triage[triageKey];
      if (triaged?.status === 'dismissed' || triaged?.status === 'applied') continue;

      const overLimit = Boolean(
        profile.maxYears !== null &&
          role.experience?.filterable &&
          typeof role.experience.minimum === 'number' &&
          role.experience.minimum > profile.maxYears,
      );
      if (state.matchesRespectYoe && overLimit) continue;

      const secLocs = Array.isArray(role.secondaryLocations) ? role.secondaryLocations : [];
      const locMeta = {
        secondaryLocations: secLocs,
        isRemote: Boolean(role.isRemote),
        workplaceType: role.workplaceType || '',
      };

      // Active slot location preferences filter
      const prefLocCheck = hasLocPrefs
        ? matchJobLocation(role.location || '', preferredLocations, { ...locMeta, workMode })
        : { passes: true, locationMatched: true, matchedLocations: [] };
      if (hasLocPrefs && state.matchesRespectLocation && !prefLocCheck.passes) continue;

      // Explicit Location dropdown filter in For You bar
      if (state.matchesLocationFilter !== 'all') {
        const dropCheck =
          state.matchesLocationFilter === 'remote'
            ? matchJobLocation(role.location || '', [], { ...locMeta, workMode: 'remote' })
            : matchJobLocation(role.location || '', [state.matchesLocationFilter], { ...locMeta, workMode: 'any' });
        if (!dropCheck.passes) continue;
      }

      const matchedSkills = [];
      const matchedProjects = [];
      const missingKeywords = [];
      const seenMissing = new Set();
      const kws = Array.isArray(role.jdKeywords) ? role.jdKeywords : [];
      for (const kw of kws) {
        const kwStr = String(kw);
        const low = kwStr.toLowerCase();
        if (skillSet.has(low)) {
          matchedSkills.push(kwStr);
        } else if (projectSet.has(low)) {
          matchedProjects.push(kwStr);
        } else if (missingKeywords.length < 10 && !seenMissing.has(low)) {
          seenMissing.add(low);
          missingKeywords.push(kwStr);
        }
      }
      const score = matchedSkills.length + matchedProjects.length;
      const roleCheck = hasTargetRoles
        ? matchRoleTargets(role.title || '', role.department || '', targetRoles)
        : { matchedRoles: [], roleMatched: false };

      if ((hasTags || hasTargetRoles) && score === 0 && !roleCheck.roleMatched) continue;
      if (hasTargetRoles && state.matchesTargetRolesOnly && !roleCheck.roleMatched) continue;

      const bestAltProfile =
        state.profilesState.profiles.length > 1
          ? findBestProfileForJob(state.profilesState, role)
          : null;

      const allRoleLocs = [];
      if (role.location) allRoleLocs.push(role.location);
      for (const s of secLocs) {
        if (s && !allRoleLocs.includes(s)) allRoleLocs.push(s);
      }

      rows.push({
        board: boardEntry.board,
        boardKey: boardEntry.boardKey || boardEntry.board.toLowerCase(),
        id: role.id,
        triageKey,
        title: role.title || 'View role',
        location: role.location || '',
        secondaryLocations: secLocs,
        allRoleLocs,
        isRemote: Boolean(role.isRemote),
        department: role.department || '',
        url: role.url,
        yoeText: formatRoleYoe(role.experience),
        yoeMinimum: role.experience?.minimum ?? null,
        evidence: role.experience?.evidence || '',
        overLimit,
        score,
        jdKeywordCount: kws.length,
        matchedSkills,
        matchedProjects,
        missingKeywords,
        roleMatched: roleCheck.roleMatched,
        matchedRoles: roleCheck.matchedRoles,
        locationMatched: prefLocCheck.passes,
        bestAltProfile,
        saved: triaged?.status === 'saved',
      });
    }
  }

  rows.sort((a, b) => {
    if (a.roleMatched !== b.roleMatched) return a.roleMatched ? -1 : 1;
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
      for (const loc of row.allRoleLocs) {
        if (loc && !existing.locations.includes(loc)) existing.locations.push(loc);
      }
      if (row.saved) existing.saved = true;
    } else {
      const entry = {
        ...row,
        cloneCount: 1,
        locations: [...row.allRoleLocs],
      };
      seenGroup.set(gKey, entry);
      deduped.push(entry);
    }
  }

  return deduped;
}

function getMatchLocationSummary(row) {
  return row.cloneCount > 1 && row.locations?.length
    ? row.locations.slice(0, 3).join(' · ') + (row.locations.length > 3 ? ` · +${row.locations.length - 3} more` : '')
    : row.location;
}

function buildMatchMetaPayload(row) {
  const locSummary = getMatchLocationSummary(row);
  return {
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

function renderMatchedTagChips(container, matchedSkills, matchedProjects) {
  container.replaceChildren();
  for (const skill of matchedSkills) {
    const tag = document.createElement('span');
    tag.className = 'u-tag u-tag--skill';
    tag.textContent = skill;
    container.appendChild(tag);
  }
  for (const proj of matchedProjects) {
    const tag = document.createElement('span');
    tag.className = 'u-tag u-tag--project';
    tag.textContent = proj;
    container.appendChild(tag);
  }
}

function buildMissingTagButton(kw, otherOwners) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'u-tag u-tag--add';
  const label = document.createElement('span');
  label.textContent = `+ ${kw}`;
  btn.appendChild(label);
  const ownerName = otherOwners.get(String(kw).toLowerCase());
  if (ownerName) {
    const hint = document.createElement('span');
    hint.className = 'tag-sibling';
    hint.textContent = `· ${ownerName}`;
    btn.appendChild(hint);
    btn.title = `Already in ${ownerName} — tap to also add to ${activeProfile().name}`;
  }
  btn.addEventListener('click', () => addSavedTag('skills', kw));
  return btn;
}

function buildListingCard({
  triageKey,
  board,
  title,
  metaText,
  deptText,
  footRightText,
  score,
  jdKeywordCount,
  roleMatchLabel,
  isSelected,
  saved,
  onSelect,
  onHeartToggle,
}) {
  const { banner } = companyVisualStyle(board);

  const card = document.createElement('div');
  card.className = isSelected ? 'listing-card is-selected' : 'listing-card';
  card.setAttribute('role', 'option');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-selected', String(Boolean(isSelected)));
  card.dataset.triageKey = triageKey;

  const bannerEl = document.createElement('div');
  bannerEl.className = `card-banner card-banner--${banner}`;

  if (roleMatchLabel) {
    const rolePill = document.createElement('span');
    rolePill.className = 'role-match-pill';
    rolePill.textContent = roleMatchLabel;
    bannerEl.appendChild(rolePill);
  }

  const heartBtn = document.createElement('button');
  heartBtn.type = 'button';
  heartBtn.className = saved ? 'heart-btn is-saved' : 'heart-btn';
  heartBtn.setAttribute('aria-label', saved ? 'Remove from shortlist' : 'Save role');
  heartBtn.setAttribute('aria-pressed', String(Boolean(saved)));
  heartBtn.appendChild(buildHeartSvg(Boolean(saved)));
  heartBtn.addEventListener('click', event => {
    event.stopPropagation();
    onHeartToggle();
  });
  bannerEl.appendChild(heartBtn);

  const body = document.createElement('div');
  body.className = 'card-body';

  const logoRow = document.createElement('div');
  logoRow.className = 'card-logo-row';

  const tile = document.createElement('div');
  populateCompanyTile(tile, board, false);
  logoRow.appendChild(tile);

  const safeScore = Number(score) || 0;
  const safeDenom = Number(jdKeywordCount) || 0;
  if (safeScore > 0) {
    const strong = isStrongMatch(safeScore, safeDenom);
    const starMatch = document.createElement('span');
    starMatch.className = strong ? 'star-match star-match--strong' : 'star-match';
    starMatch.appendChild(buildStarSvg());
    const scoreText = document.createElement('span');
    scoreText.textContent =
      safeDenom > 0
        ? `${safeScore}/${safeDenom}`
        : `${safeScore} ${safeScore === 1 ? 'skill' : 'skills'}`;
    starMatch.appendChild(scoreText);
    logoRow.appendChild(starMatch);
  }

  const titleEl = document.createElement('h3');
  titleEl.className = 'card-title';
  titleEl.textContent = title;

  const metaEl = document.createElement('p');
  metaEl.className = 'card-meta';
  metaEl.textContent = metaText;

  const foot = document.createElement('div');
  foot.className = 'card-foot';

  const deptEl = document.createElement('span');
  deptEl.className = 'card-dept';
  deptEl.textContent = deptText || '';

  const yoeEl = document.createElement('span');
  yoeEl.className = 'card-yoe-tag';
  yoeEl.textContent = footRightText || '';

  foot.append(deptEl, yoeEl);
  body.append(logoRow, titleEl, metaEl, foot);
  card.append(bannerEl, body);

  card.addEventListener('click', onSelect);
  card.addEventListener('keydown', event => {
    if (event.target !== card) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect();
    }
  });

  return card;
}

function findCachedBoardRole(board, jobId) {
  const targetBoardKey = String(board || '').toLowerCase();
  const targetJobId = String(jobId || '').toLowerCase();
  if (!targetBoardKey || !targetJobId) return null;

  const boardsObj = state.boardIndex?.boards;
  if (boardsObj && typeof boardsObj === 'object') {
    const boardEntry =
      boardsObj[targetBoardKey] ||
      Object.values(boardsObj).find(
        b => b && String(b.boardKey || b.board || '').toLowerCase() === targetBoardKey,
      );
    if (boardEntry && Array.isArray(boardEntry.roles)) {
      const hit = boardEntry.roles.find(r => String(r?.id || '').toLowerCase() === targetJobId);
      if (hit) return hit;
    }
  }

  if (Array.isArray(state.catalogRoles) && state.catalogRoles.length > 0) {
    return (
      state.catalogRoles.find(
        r =>
          r &&
          String(r.id || '').toLowerCase() === targetJobId &&
          (String(r.boardKey || '').toLowerCase() === targetBoardKey ||
            String(r.board || '').toLowerCase() === targetBoardKey),
      ) || null
    );
  }
  return null;
}

function scoreRoleKeywords(jdKeywords, profile = activeProfile()) {
  const skillSet = new Set(profile.skills.map(s => s.toLowerCase()));
  const projectSet = new Set(profile.projectTags.map(p => p.toLowerCase()));
  const matchedSkills = [];
  const matchedProjects = [];
  const missingKeywords = [];
  const seenMissing = new Set();
  const kws = Array.isArray(jdKeywords) ? jdKeywords : [];

  for (const kw of kws) {
    const kwStr = String(kw);
    const low = kwStr.toLowerCase();
    if (skillSet.has(low)) {
      matchedSkills.push(kwStr);
    } else if (projectSet.has(low)) {
      matchedProjects.push(kwStr);
    } else if (missingKeywords.length < 10 && !seenMissing.has(low)) {
      seenMissing.add(low);
      missingKeywords.push(kwStr);
    }
  }

  return {
    score: matchedSkills.length + matchedProjects.length,
    jdKeywordCount: kws.length,
    matchedSkills,
    matchedProjects,
    missingKeywords,
  };
}

function renderHeaderAndNav(crossBoardAll) {
  const profile = activeProfile();
  const distinctCount = allProfileTagKeys(profile).size;
  const capLabel = profile.maxYears === null ? 'Any exp' : `Under ${profile.maxYears} yrs`;

  el.sidebarSummary.textContent = `${profile.name} · ${distinctCount} ${distinctCount === 1 ? 'skill' : 'skills'} · ${capLabel}`;
  el.topbarYoeLabel.textContent =
    profile.maxYears === null ? 'Any experience' : `Under ${profile.maxYears} yrs`;
  el.matchesRespectYoe.checked = state.matchesRespectYoe;

  // Header profile switcher
  el.headerProfileSelect.replaceChildren();
  for (const p of state.profilesState.profiles) {
    const opt = document.createElement('option');
    opt.value = p.id;
    const pCap = p.maxYears === null ? 'Any' : `Under ${p.maxYears}y`;
    opt.textContent = `${p.name} · ${pCap}`;
    if (p.id === profile.id) opt.selected = true;
    el.headerProfileSelect.appendChild(opt);
  }

  // Nav pills & shortlist counts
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
  el.navProfilesCount.classList.toggle('is-hidden', state.profilesState.profiles.length <= 1);

  el.shortlistSubtitle.textContent = `${savedCnt} saved · ${appliedCnt} applied · ${dismissedCnt} passed`;
  el.countTabSaved.textContent = String(savedCnt);
  el.countTabApplied.textContent = String(appliedCnt);
  el.countTabDismissed.textContent = String(dismissedCnt);

  el.metricTriage.textContent = `${savedCnt} · ${appliedCnt}`;
  el.snapMatchesCount.textContent = `${crossBoardAll.length} ${crossBoardAll.length === 1 ? 'role' : 'roles'}`;
  el.snapSavedCount.textContent = `${trackedCnt} saved`;
  const boardCount = state.trends?.boardCount || Object.keys(state.boardIndex?.boards || {}).length;
  el.snapTrendsCount.textContent = `${boardCount} ${boardCount === 1 ? 'company' : 'companies'}`;
}

function renderMatchesInspector(row) {
  if (!row) {
    el.matchesInspectorEmpty.classList.remove('is-hidden');
    el.matchesInspectorContent.classList.add('is-hidden');
    el.inspNotesInput.dataset.triageKey = '';
    renderSheetStarScore(el.inspStarScore, 0, 0);
    return;
  }

  el.matchesInspectorEmpty.classList.add('is-hidden');
  el.matchesInspectorContent.classList.remove('is-hidden');

  const boardName = formatBoardName(row.board);
  const firstLoc = (row.locations && row.locations[0]) || row.location || '';
  const fullLocs = row.locations?.length ? row.locations.join(' · ') : row.location || '';

  populateCompanyTile(el.inspCompanyBadge, row.board, true);
  renderSheetStarScore(el.inspStarScore, row.score, row.jdKeywordCount);
  el.inspMeta.textContent = [boardName, firstLoc].filter(Boolean).join(' · ');
  el.inspTitle.textContent = row.title;
  el.inspOpenLink.href = safeExternalUrl(row.url);

  el.inspYoeCopy.textContent =
    row.evidence ||
    (row.yoeText
      ? `${row.yoeText} experience mentioned`
      : 'No specific years of experience listed for this role.');

  // Better-fit alternative resume slot banner
  const alt = row.bestAltProfile;
  if (alt && el.inspAltFitBanner) {
    el.inspAltFitBanner.classList.remove('is-hidden');
    const altScoreStr = alt.jdKeywordCount > 0 ? `${alt.score}/${alt.jdKeywordCount} skills` : `${alt.score} skills`;
    const roleHint = alt.roleMatched && alt.matchedRoles?.length ? ` · ${alt.matchedRoles[0]}` : '';
    el.inspAltFitText.textContent = `Better fit: "${alt.profileName}" (${altScoreStr}${roleHint})`;
    el.inspAltFitSwitchBtn.dataset.profileId = alt.profileId;
  } else if (el.inspAltFitBanner) {
    el.inspAltFitBanner.classList.add('is-hidden');
    el.inspAltFitSwitchBtn.dataset.profileId = '';
  }

  // Matched skills & focus areas
  const totalMatched = row.matchedSkills.length + row.matchedProjects.length;
  el.inspMatchedSection.classList.toggle('is-hidden', totalMatched === 0);
  el.inspMatchedLabel.textContent = `Matched skills (${row.score})`;
  renderMatchedTagChips(el.inspMatchedChips, row.matchedSkills, row.matchedProjects);

  // Also mentioned (missing) keywords
  const missing = Array.isArray(row.missingKeywords) ? row.missingKeywords : [];
  el.inspMissingSection.classList.toggle('is-hidden', missing.length === 0);
  el.inspMissingChips.replaceChildren();
  if (missing.length > 0) {
    const otherOwners = buildOtherProfileOwnersMap();
    for (const kw of missing) {
      el.inspMissingChips.appendChild(buildMissingTagButton(kw, otherOwners));
    }
  }

  // Team & Locations facts
  const hasTeam = Boolean(row.department);
  const hasLocs = Boolean(fullLocs);
  el.inspTeamRow.classList.toggle('is-hidden', !hasTeam);
  el.inspTeamVal.textContent = row.department || '';
  el.inspLocRow.classList.toggle('is-hidden', !hasLocs);
  el.inspLocVal.textContent = fullLocs;
  el.inspFacts.classList.toggle('is-hidden', !hasTeam && !hasLocs);

  // Private note
  const currentNote = state.triage[row.triageKey]?.note || '';
  if (el.inspNotesInput.dataset.triageKey !== row.triageKey || document.activeElement !== el.inspNotesInput) {
    el.inspNotesInput.value = currentNote;
  }
  el.inspNotesInput.dataset.triageKey = row.triageKey;

  // Footer Save state
  el.inspSaveBtn.classList.toggle('is-saved', Boolean(row.saved));
  el.inspSaveBtn.textContent = row.saved ? '♥ Saved' : 'Save to Shortlist';
}

function selectMatchRow(triageKey, scrollIntoView = false) {
  clearTimeout(state.matchNoteTimer);
  state.selectedMatchKey = triageKey;
  let targetCard = null;
  el.crossBoardList.querySelectorAll('.listing-card').forEach(card => {
    const isSel = card.dataset.triageKey === triageKey;
    card.classList.toggle('is-selected', isSel);
    card.setAttribute('aria-selected', String(isSel));
    if (isSel) targetCard = card;
  });
  if (scrollIntoView && targetCard) {
    targetCard.scrollIntoView({ block: 'nearest' });
  }
  const row = state.visibleMatches.find(r => r.triageKey === triageKey) || null;
  renderMatchesInspector(row);
}

function renderCrossBoardView(allRows) {
  const profile = activeProfile();
  const hasTargetRoles = Array.isArray(profile.targetRoles) && profile.targetRoles.length > 0;
  if (el.matchesTargetRolesWrap) {
    el.matchesTargetRolesWrap.classList.toggle('is-hidden', !hasTargetRoles);
    el.matchesTargetRolesOnly.checked = hasTargetRoles && state.matchesTargetRolesOnly;
  }

  const preferredLocations = Array.isArray(profile.preferredLocations) ? profile.preferredLocations : [];
  const workMode = profile.workMode || 'any';
  const hasLocPrefs = preferredLocations.length > 0 || workMode !== 'any';
  if (el.matchesLocationPrefWrap) {
    el.matchesLocationPrefWrap.classList.toggle('is-hidden', !hasLocPrefs);
    el.matchesRespectLocation.checked = hasLocPrefs && state.matchesRespectLocation;
    if (el.topbarLocLabel) {
      if (preferredLocations.length > 0) {
        el.topbarLocLabel.textContent = 'My locations';
      } else if (workMode === 'remote') {
        el.topbarLocLabel.textContent = 'Remote only';
      } else if (workMode === 'hybrid') {
        el.topbarLocLabel.textContent = 'Hybrid';
      } else if (workMode === 'onsite') {
        el.topbarLocLabel.textContent = 'On-site';
      } else {
        el.topbarLocLabel.textContent = 'My locations';
      }
    }
  }

  // Location dropdown (All locations, Remote only, curated metros + any custom slot locations)
  if (el.matchesLocationSelect) {
    const locOptions = [
      { value: 'all', label: 'All locations' },
      { value: 'remote', label: 'Remote only' },
    ];
    const seenLocs = new Set(['all', 'remote']);
    for (const loc of CURATED_LOCATIONS) {
      const low = loc.toLowerCase();
      if (seenLocs.has(low)) continue;
      seenLocs.add(low);
      locOptions.push({ value: loc, label: loc });
    }
    for (const loc of preferredLocations) {
      const low = loc.toLowerCase();
      if (seenLocs.has(low)) continue;
      seenLocs.add(low);
      locOptions.push({ value: loc, label: loc });
    }
    if (state.matchesLocationFilter !== 'all' && !seenLocs.has(state.matchesLocationFilter.toLowerCase())) {
      state.matchesLocationFilter = 'all';
    }
    el.matchesLocationSelect.replaceChildren();
    for (const item of locOptions) {
      const opt = document.createElement('option');
      opt.value = item.value;
      opt.textContent = item.label;
      if (item.value === state.matchesLocationFilter) opt.selected = true;
      el.matchesLocationSelect.appendChild(opt);
    }
    el.matchesLocationSelect.value = state.matchesLocationFilter;
  }

  if (el.catalogSyncMeta) {
    if (state.catalogMeta && state.catalogRoles.length > 0) {
      const stamp = String(state.catalogMeta.generatedAt || state.catalogMeta.syncedAt || '').slice(0, 10);
      el.catalogSyncMeta.textContent = `Cached in IndexedDB: ${Number(state.catalogMeta.totalBoards || 0).toLocaleString()} companies · ${state.catalogRoles.length.toLocaleString()} pre-indexed roles${stamp ? ` · updated ${stamp}` : ''}.`;
    } else {
      el.catalogSyncMeta.textContent =
        'Sync pre-indexed roles across thousands of verified Ashby companies into local IndexedDB — 100% private, zero resume upload.';
    }
  }

  const boardsObj = getMergedBoardsMap();
  const boardList = Object.values(boardsObj);

  if (
    state.matchesBoardFilter !== 'all' &&
    !boardList.some(b => b.boardKey === state.matchesBoardFilter)
  ) {
    state.matchesBoardFilter = 'all';
  }

  // Count matching rows per company so top pills highlight highest-yield boards
  const matchCountByBoard = new Map();
  for (const row of allRows) {
    matchCountByBoard.set(row.boardKey, (matchCountByBoard.get(row.boardKey) || 0) + 1);
  }

  const rankedBoards = [...boardList].sort((a, b) => {
    const diff = (matchCountByBoard.get(b.boardKey) || 0) - (matchCountByBoard.get(a.boardKey) || 0);
    if (diff !== 0) return diff;
    return formatBoardName(a.board).localeCompare(formatBoardName(b.board));
  });

  const useBoardDropdown = boardList.length > 6;
  const pillBoards = useBoardDropdown ? rankedBoards.slice(0, 4) : rankedBoards;
  if (
    useBoardDropdown &&
    state.matchesBoardFilter !== 'all' &&
    !pillBoards.some(b => b.boardKey === state.matchesBoardFilter)
  ) {
    const selectedBoard = boardList.find(b => b.boardKey === state.matchesBoardFilter);
    if (selectedBoard) pillBoards.push(selectedBoard);
  }

  el.matchesBoardPills.replaceChildren();
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = state.matchesBoardFilter === 'all' ? 'u-pill is-active' : 'u-pill';
  allBtn.textContent = useBoardDropdown ? `All (${boardList.length})` : 'All';
  allBtn.addEventListener('click', () => {
    state.matchesBoardFilter = 'all';
    state.matchesRenderLimit = DEFAULT_RENDER_LIMIT;
    renderCrossBoardView(allRows);
  });
  el.matchesBoardPills.appendChild(allBtn);

  for (const b of pillBoards) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = state.matchesBoardFilter === b.boardKey ? 'u-pill is-active' : 'u-pill';
    btn.textContent = formatBoardName(b.board);
    btn.addEventListener('click', () => {
      state.matchesBoardFilter = b.boardKey;
      state.matchesRenderLimit = DEFAULT_RENDER_LIMIT;
      renderCrossBoardView(allRows);
    });
    el.matchesBoardPills.appendChild(btn);
  }

  if (el.matchesBoardSelect) {
    el.matchesBoardSelect.classList.toggle('is-hidden', !useBoardDropdown);
    if (useBoardDropdown) {
      el.matchesBoardSelect.replaceChildren();
      const allOpt = document.createElement('option');
      allOpt.value = 'all';
      allOpt.textContent = `All companies (${boardList.length.toLocaleString()})`;
      el.matchesBoardSelect.appendChild(allOpt);
      const alphaBoards = [...boardList].sort((a, b) =>
        formatBoardName(a.board).localeCompare(formatBoardName(b.board)),
      );
      for (const b of alphaBoards) {
        const opt = document.createElement('option');
        opt.value = b.boardKey;
        const cnt = matchCountByBoard.get(b.boardKey) || 0;
        opt.textContent = cnt > 0 ? `${formatBoardName(b.board)} (${cnt})` : formatBoardName(b.board);
        if (b.boardKey === state.matchesBoardFilter) opt.selected = true;
        el.matchesBoardSelect.appendChild(opt);
      }
      el.matchesBoardSelect.value = state.matchesBoardFilter;
    }
  }

  const query = state.matchesSearch.trim().toLowerCase();
  const filtered = allRows.filter(row => {
    if (state.matchesBoardFilter !== 'all' && row.boardKey !== state.matchesBoardFilter) return false;
    if (!query) return true;
    const hay = `${row.board} ${row.title} ${row.department} ${row.locations?.join(' ') || row.location} ${row.matchedSkills.join(' ')} ${row.matchedProjects.join(' ')}`.toLowerCase();
    return hay.includes(query);
  });

  state.visibleMatches = filtered;

  el.matchesSummaryText.textContent = boardList.length
    ? `${filtered.length.toLocaleString()} ${filtered.length === 1 ? 'role' : 'roles'} across ${boardList.length.toLocaleString()} ${boardList.length === 1 ? 'company' : 'companies'}`
    : 'Sync the full Ashby catalog, scan 67 companies, or browse any jobs.ashbyhq.com page';

  el.crossBoardList.replaceChildren();
  if (el.matchesLoadMoreWrap) el.matchesLoadMoreWrap.classList.add('is-hidden');
  if (!filtered.length) {
    state.selectedMatchKey = null;
    el.matchesTableWrap.classList.add('is-hidden');
    el.matchesEmptyCard.classList.remove('is-hidden');
    if (el.emptyScanTopBtn) {
      el.emptyScanTopBtn.closest('.empty-cta-row')?.classList.toggle('is-hidden', boardList.length > 0);
    }
    if (boardList.length && allProfileTagKeys(profile).size === 0 && !hasTargetRoles) {
      el.matchesEmptyTitle.textContent = 'Add skills or target roles to highlight your best fits';
      el.matchesEmptyCopy.textContent = `Head to Resume to drop in a resume or pick target roles for "${profile.name}".`;
    } else if (boardList.length) {
      el.matchesEmptyTitle.textContent = 'No roles match these filters';
      const activeHints = [];
      if (state.matchesLocationFilter !== 'all') {
        activeHints.push(`Location "${state.matchesLocationFilter === 'remote' ? 'Remote only' : state.matchesLocationFilter}"`);
      }
      if (hasLocPrefs && state.matchesRespectLocation) {
        activeHints.push('your slot location preferences');
      }
      if (state.matchesRespectYoe && profile.maxYears !== null) {
        activeHints.push(`"Under ${profile.maxYears} yrs"`);
      }
      if (hasTargetRoles && state.matchesTargetRolesOnly) {
        activeHints.push('"Target roles only"');
      }
      const hintPrefix = activeHints.length ? activeHints.join(' + ') : 'Your current filters';
      el.matchesEmptyCopy.textContent = `${hintPrefix} filtered out roles across ${boardList.length.toLocaleString()} ${boardList.length === 1 ? 'company' : 'companies'}. Try loosening a filter above or syncing more companies.`;
    } else {
      el.matchesEmptyTitle.textContent = 'Ready to find matching roles';
      el.matchesEmptyCopy.textContent =
        'Sync the pre-indexed Ashby catalog into local IndexedDB, scan all 67 featured companies in one click, or visit any jobs.ashbyhq.com page.';
    }
    renderMatchesInspector(null);
    return;
  }

  el.matchesEmptyCard.classList.add('is-hidden');
  el.matchesTableWrap.classList.remove('is-hidden');

  const renderedSlice = filtered.slice(0, state.matchesRenderLimit);
  if (!state.selectedMatchKey || !renderedSlice.some(r => r.triageKey === state.selectedMatchKey)) {
    state.selectedMatchKey = renderedSlice[0].triageKey;
  }

  let selectedRow = null;
  for (const row of renderedSlice) {
    const isSelected = row.triageKey === state.selectedMatchKey;
    if (isSelected) selectedRow = row;

    const firstLoc = (row.locations && row.locations[0]) || row.location || '';
    const metaText = [formatBoardName(row.board), firstLoc].filter(Boolean).join(' · ');
    const footRightText = row.cloneCount > 1 ? `${row.cloneCount} locations` : row.yoeText || '';
    const roleMatchLabel = row.roleMatched && row.matchedRoles?.length ? row.matchedRoles[0] : '';

    const card = buildListingCard({
      triageKey: row.triageKey,
      board: row.board,
      title: row.title,
      metaText,
      deptText: row.department || '',
      footRightText,
      score: row.score,
      jdKeywordCount: row.jdKeywordCount,
      roleMatchLabel,
      isSelected,
      saved: row.saved,
      onSelect: () => selectMatchRow(row.triageKey, false),
      onHeartToggle: () => {
        if (row.triageKey === state.selectedMatchKey) {
          clearTimeout(state.matchNoteTimer);
          saveMatchNote(row.triageKey, el.inspNotesInput.value);
        }
        setRoleTriageStatus(buildMatchMetaPayload(row), row.saved ? null : 'saved');
      },
    });
    el.crossBoardList.appendChild(card);
  }

  if (el.matchesLoadMoreWrap && filtered.length > renderedSlice.length) {
    el.matchesLoadMoreWrap.classList.remove('is-hidden');
    if (el.matchesLoadMoreLabel) {
      el.matchesLoadMoreLabel.textContent = `Showing ${renderedSlice.length.toLocaleString()} of ${filtered.length.toLocaleString()} matching roles`;
    }
  }

  renderMatchesInspector(selectedRow || renderedSlice[0]);
}

function advanceSelectedTriageKey(currentKey) {
  const idx = state.visibleTriageEntries.findIndex(([k]) => k === currentKey);
  if (idx === -1) return;
  const next = state.visibleTriageEntries[idx + 1] || state.visibleTriageEntries[idx - 1] || null;
  state.selectedTriageKey = next ? next[0] : null;
}

function renderTriageInspector(pair) {
  if (!pair) {
    el.triageInspectorEmpty.classList.remove('is-hidden');
    el.triageInspectorContent.classList.add('is-hidden');
    el.triageInspNotesInput.dataset.triageKey = '';
    el.triageInspMatchedSection.classList.add('is-hidden');
    el.triageInspMatchedChips.replaceChildren();
    el.triageInspMissingSection.classList.add('is-hidden');
    el.triageInspMissingChips.replaceChildren();
    el.triageInspFooter.replaceChildren();
    renderSheetStarScore(el.triageInspStarScore, 0, 0);
    return;
  }

  const [key, entry] = pair;
  el.triageInspectorEmpty.classList.add('is-hidden');
  el.triageInspectorContent.classList.remove('is-hidden');

  const boardName = formatBoardName(entry.meta.board);
  const dateStamp = (entry.appliedAt || entry.savedAt || entry.dismissedAt || entry.updatedAt || '').slice(0, 10);

  populateCompanyTile(el.triageInspCompanyBadge, entry.meta.board, true);
  el.triageInspMeta.textContent = [boardName, entry.meta.department, entry.meta.location, entry.meta.yoeText]
    .filter(Boolean)
    .join(' · ');
  el.triageInspTitle.textContent = entry.meta.title || 'Ashby role';
  el.triageInspOpenLink.href = safeExternalUrl(entry.meta.url);

  const cachedRole = findCachedBoardRole(entry.meta.board, entry.meta.jobId);
  const scored = cachedRole ? scoreRoleKeywords(cachedRole.jdKeywords) : null;
  const displayScore = scored ? scored.score : entry.meta.matchScore;
  const displayJdCount = scored ? scored.jdKeywordCount : entry.meta.jdKeywordCount;

  renderSheetStarScore(el.triageInspStarScore, displayScore, displayJdCount);

  const fit = fitPhrase(displayScore, displayJdCount);
  const fitPart = fit.text || 'Saved from Ashby board';
  const datePart = dateStamp ? `Updated ${dateStamp}` : '';
  el.triageInspScoreCopy.textContent = [fitPart, entry.meta.yoeText, datePart].filter(Boolean).join(' · ');

  // Hydrate matched/missing keyword sections from cached board index
  const totalMatched = scored ? scored.matchedSkills.length + scored.matchedProjects.length : 0;
  el.triageInspMatchedSection.classList.toggle('is-hidden', totalMatched === 0);
  if (totalMatched > 0) {
    el.triageInspMatchedLabel.textContent = `Matched skills (${scored.score})`;
    renderMatchedTagChips(el.triageInspMatchedChips, scored.matchedSkills, scored.matchedProjects);
  } else {
    el.triageInspMatchedChips.replaceChildren();
  }

  const missing = scored ? scored.missingKeywords : [];
  el.triageInspMissingSection.classList.toggle('is-hidden', missing.length === 0);
  el.triageInspMissingChips.replaceChildren();
  if (missing.length > 0) {
    const otherOwners = buildOtherProfileOwnersMap();
    for (const kw of missing) {
      el.triageInspMissingChips.appendChild(buildMissingTagButton(kw, otherOwners));
    }
  }

  if (el.triageInspNotesInput.dataset.triageKey !== key || document.activeElement !== el.triageInspNotesInput) {
    el.triageInspNotesInput.value = entry.note || '';
  }
  el.triageInspNotesInput.dataset.triageKey = key;

  el.triageInspFooter.replaceChildren();

  if (entry.status !== 'applied') {
    const appliedBtn = document.createElement('button');
    appliedBtn.type = 'button';
    appliedBtn.className = 'u-btn u-btn--black u-btn--full';
    appliedBtn.textContent = 'Mark as Applied';
    appliedBtn.addEventListener('click', () => {
      clearTimeout(state.triageNoteTimer);
      saveTriageNote(key, el.triageInspNotesInput.value);
      advanceSelectedTriageKey(key);
      setRoleTriageStatus(entry.meta, 'applied');
    });
    el.triageInspFooter.appendChild(appliedBtn);
  }

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'u-btn u-btn--outline';
  removeBtn.textContent = entry.status === 'dismissed' ? 'Restore' : 'Remove';
  removeBtn.addEventListener('click', () => {
    clearTimeout(state.triageNoteTimer);
    saveTriageNote(key, el.triageInspNotesInput.value);
    advanceSelectedTriageKey(key);
    setRoleTriageStatus(entry.meta, null);
  });

  if (entry.status !== 'saved') {
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'u-btn u-btn--gray';
    saveBtn.textContent = 'Move to Saved';
    saveBtn.addEventListener('click', () => {
      clearTimeout(state.triageNoteTimer);
      saveTriageNote(key, el.triageInspNotesInput.value);
      advanceSelectedTriageKey(key);
      setRoleTriageStatus(entry.meta, 'saved');
    });

    const footerRow = document.createElement('div');
    footerRow.className = 'sheet-footer-row';
    footerRow.append(saveBtn, removeBtn);
    el.triageInspFooter.appendChild(footerRow);
  } else {
    removeBtn.classList.add('u-btn--full');
    el.triageInspFooter.appendChild(removeBtn);
  }
}

function selectTriageRow(key, scrollIntoView = false) {
  clearTimeout(state.triageNoteTimer);
  state.selectedTriageKey = key;
  let targetCard = null;
  el.triageList.querySelectorAll('.listing-card').forEach(card => {
    const isSel = card.dataset.triageKey === key;
    card.classList.toggle('is-selected', isSel);
    card.setAttribute('aria-selected', String(isSel));
    if (isSel) targetCard = card;
  });
  if (scrollIntoView && targetCard) {
    targetCard.scrollIntoView({ block: 'nearest' });
  }
  const pair = state.visibleTriageEntries.find(([k]) => k === key) || null;
  renderTriageInspector(pair);
}

function renderTriageView() {
  document.querySelectorAll('.u-pill[data-triage-tab]').forEach(btn => {
    const active = btn.dataset.triageTab === state.triageTab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  const entries = Object.entries(state.triage)
    .filter(([, item]) => item.status === state.triageTab)
    .sort((a, b) => String(b[1].updatedAt || '').localeCompare(String(a[1].updatedAt || '')));

  state.visibleTriageEntries = entries;
  el.triageList.replaceChildren();

  if (!entries.length) {
    state.selectedTriageKey = null;
    el.triageTableWrap.classList.add('is-hidden');
    el.triageEmptyCard.classList.remove('is-hidden');
    const copyMap = {
      saved: [
        'Nothing in your shortlist yet',
        'Tap the heart on any role card or save from an Ashby board to track applications privately.',
      ],
      applied: [
        'No applied roles yet',
        'Mark roles Applied from For You or any Ashby posting to keep track of every application here.',
      ],
      dismissed: [
        'No passed roles',
        'Roles you pass on appear here so you can always revisit or restore them later.',
      ],
    };
    const [title, copy] = copyMap[state.triageTab] || copyMap.saved;
    el.triageEmptyTitle.textContent = title;
    el.triageEmptyCopy.textContent = copy;
    renderTriageInspector(null);
    return;
  }

  el.triageEmptyCard.classList.add('is-hidden');
  el.triageTableWrap.classList.remove('is-hidden');

  if (!state.selectedTriageKey || !entries.some(([k]) => k === state.selectedTriageKey)) {
    state.selectedTriageKey = entries[0][0];
  }

  let selectedPair = null;
  for (const pair of entries) {
    const [key, entry] = pair;
    const isSelected = key === state.selectedTriageKey;
    if (isSelected) selectedPair = pair;

    const dateStamp = (entry.appliedAt || entry.savedAt || entry.dismissedAt || entry.updatedAt || '').slice(0, 10);
    const cachedRole = findCachedBoardRole(entry.meta.board, entry.meta.jobId);
    const scored = cachedRole ? scoreRoleKeywords(cachedRole.jdKeywords) : null;
    const displayScore = scored ? scored.score : entry.meta.matchScore;
    const displayJdCount = scored ? scored.jdKeywordCount : entry.meta.jdKeywordCount;

    const metaText = [formatBoardName(entry.meta.board), entry.meta.location || entry.meta.yoeText]
      .filter(Boolean)
      .join(' · ');
    const isSavedStatus = entry.status === 'saved';

    const card = buildListingCard({
      triageKey: key,
      board: entry.meta.board,
      title: entry.meta.title || 'Ashby role',
      metaText,
      deptText: entry.meta.department || entry.meta.yoeText || '',
      footRightText: dateStamp || '',
      score: displayScore,
      jdKeywordCount: displayJdCount,
      isSelected,
      saved: isSavedStatus,
      onSelect: () => selectTriageRow(key, false),
      onHeartToggle: () => {
        if (key === state.selectedTriageKey) {
          clearTimeout(state.triageNoteTimer);
          saveTriageNote(key, el.triageInspNotesInput.value);
        }
        advanceSelectedTriageKey(key);
        setRoleTriageStatus(entry.meta, isSavedStatus ? null : 'saved');
      },
    });
    el.triageList.appendChild(card);
  }

  renderTriageInspector(selectedPair || entries[0]);
}

function renderProfilesView() {
  const profile = activeProfile();
  const allProfiles = state.profilesState.profiles;
  const distinctKeys = allProfileTagKeys(profile);
  const totalDistinct = distinctKeys.size;

  // Track Tabs (.u-pill + .pill-n)
  el.profileTabs.replaceChildren();
  for (const p of allProfiles) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = p.id === profile.id ? 'u-pill is-active' : 'u-pill';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(p.id === profile.id));
    const nameSpan = document.createElement('span');
    nameSpan.textContent = p.name;
    const cntSpan = document.createElement('span');
    cntSpan.className = 'pill-n';
    cntSpan.textContent = String(allProfileTagKeys(p).size);
    btn.append(nameSpan, cntSpan);
    btn.addEventListener('click', () => {
      if (p.id === profile.id) return;
      state.importExpandedOverride = null;
      state.draft = null;
      clearNotice();
      void persistProfiles({ ...state.profilesState, activeProfileId: p.id }, 'Switched track');
    });
    el.profileTabs.appendChild(btn);
  }

  el.newProfileBtn.disabled = allProfiles.length >= MAX_PROFILES;
  el.duplicateProfileBtn.disabled = allProfiles.length >= MAX_PROFILES;
  el.deleteProfileBtn.classList.toggle('is-hidden', allProfiles.length <= 1);
  el.profileNameInput.value = profile.name;

  if (el.slotResumeLabel) {
    el.slotResumeLabel.classList.toggle('is-hidden', !profile.resumeLabel);
    el.slotResumeLabel.textContent = profile.resumeLabel ? `File: ${profile.resumeLabel}` : '';
  }

  // Target role titles for this resume slot
  const targetRoles = Array.isArray(profile.targetRoles) ? profile.targetRoles : [];
  const targetRoleKeys = new Set(targetRoles.map(r => r.toLowerCase()));
  if (el.savedTargetRolesList) {
    el.savedTargetRolesCount.textContent = String(targetRoles.length);
    el.emptyTargetRolesCopy.classList.toggle('is-hidden', targetRoles.length > 0);
    el.savedTargetRolesList.replaceChildren();
    targetRoles.forEach((role, idx) => {
      el.savedTargetRolesList.appendChild(
        buildChip(role, 'chip-role', () => {
          void updateActiveProfile(curr => {
            const next = [...(curr.targetRoles || [])];
            next.splice(idx, 1);
            return { ...curr, targetRoles: next };
          });
        }),
      );
    });
    const unaddedRoles = CURATED_TARGET_ROLES.filter(r => !targetRoleKeys.has(r.toLowerCase()));
    el.quickTargetRolesWrap.classList.toggle('is-hidden', unaddedRoles.length === 0);
    el.quickTargetRolesList.replaceChildren();
    for (const preset of unaddedRoles) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip';
      btn.textContent = `+ ${preset}`;
      btn.addEventListener('click', () => addSavedTargetRole(preset));
      el.quickTargetRolesList.appendChild(btn);
    }
  }

  // Auto-collapse resume import once slot already has skills (unless toggled or a draft is open)
  const shouldShowImport =
    state.importExpandedOverride !== null
      ? state.importExpandedOverride
      : totalDistinct === 0 || Boolean(state.draft);
  el.importCollapsibleBody.classList.toggle('is-hidden', !shouldShowImport);
  el.importMethodTabs.classList.toggle('is-hidden', !shouldShowImport);
  el.toggleImportBtn.classList.toggle('is-hidden', totalDistinct === 0 && !state.draft);
  el.toggleImportBtn.textContent = shouldShowImport ? 'Hide import' : 'Re-import';

  // Experience cap
  const limit = profile.maxYears;
  el.limitReadout.textContent = limit === null ? 'Any' : `Under ${limit} yrs`;
  el.metricYears.textContent = limit === null ? 'Any' : `Under ${limit} yrs`;
  el.customYearsInput.value = limit === null ? '' : String(limit);
  document.querySelectorAll('.u-seg-btn[data-limit-preset]').forEach(btn => {
    const raw = btn.getAttribute('data-limit-preset');
    const active = raw === 'any' ? limit === null : Number(raw) === limit;
    btn.classList.toggle('is-active', active);
  });

  // Location preferences for this resume slot
  const workMode = profile.workMode || 'any';
  const preferredLocations = Array.isArray(profile.preferredLocations) ? profile.preferredLocations : [];
  const preferredLocKeys = new Set(preferredLocations.map(l => l.toLowerCase()));
  if (el.locationReadout) {
    const modeLabel =
      workMode === 'remote' ? 'Remote' : workMode === 'hybrid' ? 'Hybrid' : workMode === 'onsite' ? 'On-site' : '';
    const locSummary =
      preferredLocations.length === 0
        ? ''
        : preferredLocations.length <= 2
          ? preferredLocations.join(', ')
          : `${preferredLocations.slice(0, 2).join(', ')} +${preferredLocations.length - 2}`;
    const parts = [modeLabel, locSummary].filter(Boolean);
    el.locationReadout.textContent = parts.length ? parts.join(' · ') : 'Any';
  }
  document.querySelectorAll('.u-seg-btn[data-work-mode]').forEach(btn => {
    const mode = btn.getAttribute('data-work-mode');
    btn.classList.toggle('is-active', mode === workMode);
  });
  if (el.savedLocationsList) {
    el.savedLocationsCount.textContent = String(preferredLocations.length);
    el.emptyLocationsCopy.classList.toggle('is-hidden', preferredLocations.length > 0);
    el.savedLocationsList.replaceChildren();
    preferredLocations.forEach((loc, idx) => {
      el.savedLocationsList.appendChild(
        buildChip(loc, 'chip-loc', () => {
          void updateActiveProfile(curr => {
            const next = [...(curr.preferredLocations || [])];
            next.splice(idx, 1);
            return { ...curr, preferredLocations: next };
          });
        }),
      );
    });
    const unaddedLocs = CURATED_LOCATIONS.filter(l => !preferredLocKeys.has(l.toLowerCase()));
    el.quickLocationsWrap.classList.toggle('is-hidden', unaddedLocs.length === 0);
    el.quickLocationsList.replaceChildren();
    for (const preset of unaddedLocs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip';
      btn.textContent = `+ ${preset}`;
      btn.addEventListener('click', () => addSavedLocation(preset));
      el.quickLocationsList.appendChild(btn);
    }
  }

  // Skills & focus areas
  el.totalTagsBadge.textContent = `${totalDistinct} ${totalDistinct === 1 ? 'skill' : 'skills'}`;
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

  // Un-added-only Quick Picks
  const unaddedQuick = CURATED_QUICK_SKILLS.filter(q => !distinctKeys.has(q.toLowerCase()));
  el.quickAddWrap.classList.toggle('is-hidden', unaddedQuick.length === 0);
  el.quickAddList.replaceChildren();
  for (const quick of unaddedQuick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quick-chip';
    btn.textContent = `+ ${quick}`;
    btn.addEventListener('click', () => addSavedTag('skills', quick));
    el.quickAddList.appendChild(btn);
  }

  // Hero summary & Getting started checklist
  el.spotlightProfileName.textContent = profile.name;
  el.spotlightTagCount.textContent = String(totalDistinct);
  el.metricSkills.textContent = String(profile.skills.length);
  el.metricProjects.textContent = String(profile.projectTags.length);
  el.spotlightStatus.textContent =
    totalDistinct > 0 || targetRoles.length > 0
      ? `Highlighting your best matches for "${profile.name}"${targetRoles.length ? ` (${targetRoles.slice(0, 2).join(', ')})` : ''} across every Ashby board you visit.`
      : 'Add target roles, skills, or import a resume to start ranking roles across Ashby boards.';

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
  el.draftSubtitle.textContent = `${total} ${total === 1 ? 'skill' : 'skills'} detected from ${draft.sourceLabel}`;
  el.draftSkillsCount.textContent = String(draft.skills.length);
  el.draftProjectsCount.textContent = String(draft.projectTags.length);

  if (el.draftRolesGroup && el.draftRolesList) {
    const roles = Array.isArray(draft.targetRoles) ? draft.targetRoles : [];
    el.draftRolesGroup.classList.toggle('is-hidden', roles.length === 0);
    el.draftRolesCount.textContent = String(roles.length);
    el.draftRolesList.replaceChildren();
    roles.forEach((role, idx) => {
      el.draftRolesList.appendChild(
        buildChip(role, 'chip-role', () => {
          draft.targetRoles.splice(idx, 1);
          renderDraft();
        }),
      );
    });
  }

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
    el.draftYearsLabel.textContent = `Detected ~${draft.suggestedYears} yr${draft.suggestedYears === 1 ? '' : 's'} in your experience — apply as this resume slot's cap`;
  } else {
    el.draftYearsRow.classList.add('is-hidden');
  }
}

function renderTrendsView() {
  const profile = activeProfile();
  const inferredDomain = inferProfileDomain(profile);
  const effectiveDomain = state.trendsDomain === 'matching' ? inferredDomain : state.trendsDomain;

  document.querySelectorAll('#trendsDomainTabs .u-pill[data-domain]').forEach(btn => {
    const dom = btn.dataset.domain;
    btn.classList.toggle('is-active', dom === state.trendsDomain);
    if (dom === 'matching') {
      btn.textContent = inferredDomain === 'All' ? 'My track' : `My track (${inferredDomain})`;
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
  el.trendSheet.classList.toggle('is-hidden', filtered.length === 0);
  el.trendList.replaceChildren();

  if (rawTerms.length) {
    const boardsCount = trends.boardCount || 1;
    const jobsAnalyzed = trends.totalJobsAnalyzed || 0;
    el.trendsMeta.textContent = `${jobsAnalyzed} ${jobsAnalyzed === 1 ? 'role' : 'roles'} across ${boardsCount} ${boardsCount === 1 ? 'company' : 'companies'}`;
  } else {
    el.trendsMeta.textContent = 'Aggregated locally from companies you have visited';
  }

  if (!filtered.length) return;
  const otherOwners = buildOtherProfileOwnersMap(profile);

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
    cnt.textContent = `${term.count} ${term.count === 1 ? 'role' : 'roles'}`;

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
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function renderPrivacyView() {
  const { bProfiles, bTriage, bIndex, bTrends, total } = computeStorageFootprint();
  const bCatalog = state.catalogBytes || 0;
  el.bytesProfiles.textContent = formatBytes(bProfiles);
  el.bytesTriage.textContent = formatBytes(bTriage);
  el.bytesIndex.textContent = formatBytes(bIndex);
  if (el.bytesCatalog) el.bytesCatalog.textContent = formatBytes(bCatalog);
  el.bytesTrends.textContent = formatBytes(bTrends);
  el.storageTotalLabel.textContent = formatBytes(total + bCatalog);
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

function addSavedTargetRole(rawValue) {
  const clean = sanitizeCustomTag(rawValue);
  if (!clean) return false;
  const currRoles = activeProfile().targetRoles || [];
  if (currRoles.some(r => r.toLowerCase() === clean.toLowerCase())) {
    flashSavedBadge(`"${clean}" already added`);
    return false;
  }
  void updateActiveProfile(curr => ({
    ...curr,
    targetRoles: [...(curr.targetRoles || []), clean],
  }));
  return true;
}

function addSavedLocation(rawValue) {
  const clean = sanitizeCustomTag(rawValue);
  if (!clean) return false;
  const currLocs = activeProfile().preferredLocations || [];
  if (currLocs.some(l => l.toLowerCase() === clean.toLowerCase())) {
    flashSavedBadge(`"${clean}" already added`);
    return false;
  }
  void updateActiveProfile(curr => ({
    ...curr,
    preferredLocations: [...(curr.preferredLocations || []), clean],
  }));
  return true;
}

function addSavedTag(kind, rawValue) {
  const clean = sanitizeCustomTag(rawValue);
  if (!clean) return false;
  const existing = allProfileTagKeys();
  if (existing.has(clean.toLowerCase())) {
    flashSavedBadge(`"${clean}" already added`);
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
    targetRoles: Array.isArray(extracted.suggestedRoles) ? [...extracted.suggestedRoles] : [],
    suggestedYears: extracted.suggestedYears,
    applySuggestedYears: extracted.suggestedYears !== null,
  };
  const total = extracted.skills.length + extracted.projectTags.length;
  if (total === 0) {
    showNotice('warn', `No matching skills detected in ${sourceLabel}${metaNote}. You can still add custom skills below.`);
  } else {
    showNotice(
      'ok',
      `Extracted ${extracted.skills.length} skills & ${extracted.projectTags.length} focus areas from ${sourceLabel}${metaNote}.`,
    );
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
    showNotice('warn', 'Unsupported format. Drop a text-based PDF or .txt file, or switch to "Paste".');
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
  const resumeLabel = draft.sourceLabel && draft.sourceLabel !== 'pasted text' ? draft.sourceLabel : null;

  state.draft = null;
  state.importExpandedOverride = false;
  el.pasteTextarea.value = '';
  el.fileInput.value = '';

  await updateActiveProfile(
    curr => ({
      ...curr,
      skills: [...curr.skills, ...draft.skills],
      projectTags: [...curr.projectTags, ...draft.projectTags],
      targetRoles: [...(curr.targetRoles || []), ...(draft.targetRoles || [])],
      resumeLabel: resumeLabel ?? curr.resumeLabel,
      professionalYears: applyYears !== null ? applyYears : curr.professionalYears,
      maxYears: applyYears !== null ? applyYears : curr.maxYears,
    }),
    'Saved',
  );
  showNotice('ok', 'Resume slot saved locally and temporary resume text discarded from memory.');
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

function advanceSelectedMatchKey(currentKey) {
  const idx = state.visibleMatches.findIndex(r => r.triageKey === currentKey);
  if (idx === -1) return;
  const next = state.visibleMatches[idx + 1] || state.visibleMatches[idx - 1] || null;
  state.selectedMatchKey = next ? next.triageKey : null;
}

function wireEvents() {
  // Top navigation & brand link
  el.brandHomeLink.addEventListener('click', e => {
    e.preventDefault();
    setView('matches');
  });

  document.querySelectorAll('.nav-tab[data-view], #navPrivacy[data-view]').forEach(btn => {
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
    void persistProfiles({ ...state.profilesState, activeProfileId: id }, 'Switched track');
  });

  // Live Ashby board scanner inside Studio (all 67 verified companies + sectors + any custom slug)
  const ALL_DIRECTORY_SLUGS = ASHBY_DIRECTORY_BOARDS.map(b => b.slug);
  const SCAN_BATCH_SIZE = 8;

  let isScanningBoards = false;
  function showScanNotice(kind, text) {
    if (!el.scanStatusNotice) return;
    if (!text) {
      el.scanStatusNotice.classList.add('is-hidden');
      el.scanStatusNotice.textContent = '';
      return;
    }
    el.scanStatusNotice.className = `u-notice is-${kind}`;
    el.scanStatusNotice.textContent = text;
  }

  async function runBoardScan(boards, label = '') {
    const cleanBoards = [...new Set((boards || []).map(b => String(b || '').trim()).filter(Boolean))];
    if (isScanningBoards || !cleanBoards.length) return;
    isScanningBoards = true;
    const origTopText = el.scanTopBoardsBtn?.textContent || `Scan all ${ALL_DIRECTORY_SLUGS.length} companies`;
    const origEmptyText = el.emptyScanTopBtn?.textContent || `Scan all ${ALL_DIRECTORY_SLUGS.length} Ashby companies`;
    if (el.scanTopBoardsBtn) {
      el.scanTopBoardsBtn.disabled = true;
      el.scanTopBoardsBtn.textContent = 'Scanning…';
    }
    if (el.emptyScanTopBtn) {
      el.emptyScanTopBtn.disabled = true;
      el.emptyScanTopBtn.textContent = 'Scanning live Ashby boards…';
    }
    if (el.scanCustomBoardBtn) el.scanCustomBoardBtn.disabled = true;
    if (el.scanSectorList) {
      el.scanSectorList.querySelectorAll('button').forEach(b => {
        b.disabled = true;
      });
    }
    showScanNotice(
      'ok',
      `Fetching live public postings from ${label || `${cleanBoards.length} Ashby ${cleanBoards.length === 1 ? 'board' : 'boards'}`}…`,
    );

    let totalSucceeded = 0;
    let totalJobs = 0;
    let lastError = '';

    try {
      for (let i = 0; i < cleanBoards.length; i += SCAN_BATCH_SIZE) {
        const batch = cleanBoards.slice(i, i + SCAN_BATCH_SIZE);
        const doneSoFar = Math.min(i + batch.length, cleanBoards.length);
        if (cleanBoards.length > SCAN_BATCH_SIZE) {
          const progressLabel = `Scanning ${doneSoFar} / ${cleanBoards.length} companies…`;
          if (el.scanTopBoardsBtn) el.scanTopBoardsBtn.textContent = progressLabel;
          if (el.emptyScanTopBtn) el.emptyScanTopBtn.textContent = progressLabel;
        }

        const res = await chrome.runtime.sendMessage({ type: 'ashbyfilter:scan-boards', boards: batch });
        if (res?.ok) {
          totalSucceeded += res.succeeded?.length || 0;
          totalJobs += res.totalJobs || 0;
          const fresh = await chrome.storage.local.get([STORAGE_KEYS.boardIndex, STORAGE_KEYS.trends]);
          state.boardIndex = fresh?.[STORAGE_KEYS.boardIndex] ?? state.boardIndex;
          state.trends = fresh?.[STORAGE_KEYS.trends] ?? state.trends;
          if (cleanBoards.length > SCAN_BATCH_SIZE && doneSoFar < cleanBoards.length) {
            showScanNotice(
              'ok',
              `Scanned ${doneSoFar} / ${cleanBoards.length} companies · ${totalJobs.toLocaleString()} live roles indexed so far…`,
            );
          }
          renderAll();
        } else if (res?.error) {
          lastError = res.error;
        }
      }

      if (totalSucceeded > 0) {
        showScanNotice(
          'ok',
          `Scanned ${totalSucceeded} ${totalSucceeded === 1 ? 'company' : 'companies'} (${totalJobs.toLocaleString()} live roles indexed across your resume slots).`,
        );
        flashSavedBadge(`Scanned ${totalSucceeded} ${totalSucceeded === 1 ? 'board' : 'boards'}`);
      } else {
        showScanNotice(
          'warn',
          lastError || 'Could not load public roles for that Ashby company slug. Check the jobs.ashbyhq.com/<slug> URL.',
        );
      }
    } catch {
      showScanNotice('error', 'Could not reach Ashby’s public API right now. Try again in a moment.');
    } finally {
      isScanningBoards = false;
      if (el.scanTopBoardsBtn) {
        el.scanTopBoardsBtn.disabled = false;
        el.scanTopBoardsBtn.textContent = origTopText;
      }
      if (el.emptyScanTopBtn) {
        el.emptyScanTopBtn.disabled = false;
        el.emptyScanTopBtn.textContent = origEmptyText;
      }
      if (el.scanCustomBoardBtn) el.scanCustomBoardBtn.disabled = false;
      if (el.scanSectorList) {
        el.scanSectorList.querySelectorAll('button').forEach(b => {
          b.disabled = false;
        });
      }
    }
  }

  // Full Ashby Catalog Sync into IndexedDB (Option 1 static feed -> Option 2 API bridge)
  let isSyncingCatalog = false;
  async function runCatalogSync(explicitUrl = '') {
    if (isSyncingCatalog) return;
    isSyncingCatalog = true;
    const origLabel = el.syncCatalogBtn?.textContent || 'Sync full catalog';
    if (el.syncCatalogBtn) {
      el.syncCatalogBtn.disabled = true;
      el.syncCatalogBtn.textContent = 'Syncing…';
    }
    if (el.syncCatalogUrlBtn) el.syncCatalogUrlBtn.disabled = true;

    const candidates = [];
    const cleanExplicit = normalizeCatalogEndpoint(explicitUrl);
    if (explicitUrl.trim() && !cleanExplicit) {
      showScanNotice('warn', 'Enter a valid https:// catalog URL (or http://localhost:<port> for local dev).');
      isSyncingCatalog = false;
      if (el.syncCatalogBtn) {
        el.syncCatalogBtn.disabled = false;
        el.syncCatalogBtn.textContent = origLabel;
      }
      if (el.syncCatalogUrlBtn) el.syncCatalogUrlBtn.disabled = false;
      return;
    }

    if (cleanExplicit) {
      candidates.push(cleanExplicit);
    } else {
      if (state.catalogFeedUrl) candidates.push(state.catalogFeedUrl);
      for (const def of DEFAULT_CATALOG_FEED_URLS) {
        if (!candidates.includes(def)) candidates.push(def);
      }
    }

    let syncedResult = null;
    let lastErr = '';
    try {
      for (const feedBaseUrl of candidates) {
        showScanNotice('ok', `Connecting to catalog feed at ${feedBaseUrl}…`);
        try {
          const res = await syncStaticCatalogFeed({
            feedBaseUrl,
            store: catalogStore,
            onProgress: prog => {
              if (prog.phase === 'shard') {
                showScanNotice(
                  'ok',
                  `Syncing ${prog.shardLabel} (${prog.completed + 1}/${prog.total}) · ${prog.totalRolesLoaded.toLocaleString()} roles cached…`,
                );
              }
            },
          });
          if (res?.ok) {
            syncedResult = { ...res, feedBaseUrl };
            break;
          }
        } catch (err) {
          lastErr = err?.message || 'Feed unreachable';
        }
      }

      if (syncedResult) {
        const [roles, meta, stats] = await Promise.all([
          catalogStore.getAllRoles(),
          catalogStore.getMeta(),
          catalogStore.getStats(),
        ]);
        state.catalogRoles = roles;
        state.catalogMeta = meta;
        state.catalogBytes = stats.approxBytes || 0;
        state.catalogFeedUrl = syncedResult.feedBaseUrl;
        state.matchesRenderLimit = DEFAULT_RENDER_LIMIT;
        if (el.catalogUrlInput) el.catalogUrlInput.value = syncedResult.feedBaseUrl;
        await chrome.storage.local.set({ [CATALOG_URL_KEY]: syncedResult.feedBaseUrl });
        showScanNotice(
          'ok',
          `Synced ${Number(meta?.totalBoards || 0).toLocaleString()} Ashby companies (${roles.length.toLocaleString()} roles cached in IndexedDB).`,
        );
        flashSavedBadge('Catalog synced');
        renderAll();
      } else {
        showScanNotice(
          'warn',
          `Could not reach the published catalog feed yet (${lastErr || 'not deployed'}). Enable GitHub Pages on this repo to publish the automatic feed, paste a local http://localhost:4173 catalog URL above, or use "Scan all 67 companies" below.`,
        );
      }
    } finally {
      isSyncingCatalog = false;
      if (el.syncCatalogBtn) {
        el.syncCatalogBtn.disabled = false;
        el.syncCatalogBtn.textContent = origLabel;
      }
      if (el.syncCatalogUrlBtn) el.syncCatalogUrlBtn.disabled = false;
    }
  }

  if (el.syncCatalogBtn) {
    el.syncCatalogBtn.addEventListener('click', () => {
      const typed = el.catalogUrlInput?.value?.trim() || '';
      void runCatalogSync(typed);
    });
  }
  if (el.syncCatalogUrlBtn && el.catalogUrlInput) {
    const submitCatalogUrl = () => {
      void runCatalogSync(el.catalogUrlInput.value.trim());
    };
    el.syncCatalogUrlBtn.addEventListener('click', submitCatalogUrl);
    el.catalogUrlInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitCatalogUrl();
      }
    });
  }

  if (el.matchesLoadMoreBtn) {
    el.matchesLoadMoreBtn.addEventListener('click', () => {
      state.matchesRenderLimit += DEFAULT_RENDER_LIMIT;
      renderCrossBoardView(computeCrossBoardMatches());
    });
  }

  if (el.scanSectorList) {
    el.scanSectorList.replaceChildren();
    for (const sectorName of ASHBY_SECTORS) {
      const slugs = ASHBY_DIRECTORY_BOARDS.filter(b => b.sector === sectorName).map(b => b.slug);
      if (!slugs.length) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip';
      btn.textContent = `${sectorName} (${slugs.length})`;
      btn.addEventListener('click', () =>
        void runBoardScan(slugs, `${sectorName} (${slugs.length} companies)`),
      );
      el.scanSectorList.appendChild(btn);
    }
  }

  if (el.scanBoardsToggleBtn && el.scanPanel) {
    el.scanBoardsToggleBtn.addEventListener('click', () => {
      const willOpen = el.scanPanel.classList.contains('is-hidden');
      el.scanPanel.classList.toggle('is-hidden', !willOpen);
      el.scanBoardsToggleBtn.textContent = willOpen ? 'Close scanner' : '+ Scan companies';
      if (willOpen) el.scanCustomBoardInput?.focus();
    });
  }

  if (el.scanTopBoardsBtn) {
    el.scanTopBoardsBtn.addEventListener('click', () =>
      void runBoardScan(ALL_DIRECTORY_SLUGS, `all ${ALL_DIRECTORY_SLUGS.length} Ashby companies`),
    );
  }
  if (el.emptyScanTopBtn) {
    el.emptyScanTopBtn.addEventListener('click', () =>
      void runBoardScan(ALL_DIRECTORY_SLUGS, `all ${ALL_DIRECTORY_SLUGS.length} Ashby companies`),
    );
  }
  if (el.scanCustomBoardBtn && el.scanCustomBoardInput) {
    const submitCustom = () => {
      const raw = el.scanCustomBoardInput.value.trim();
      if (!raw) return;
      const slug = raw.replace(/^https?:\/\/jobs\.ashbyhq\.com\//i, '').replace(/\/.*$/, '').trim();
      if (!slug) return;
      el.scanCustomBoardInput.value = '';
      void runBoardScan([slug], slug);
    };
    el.scanCustomBoardBtn.addEventListener('click', submitCustom);
    el.scanCustomBoardInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitCustom();
      }
    });
  }

  // For You filters
  if (el.matchesBoardSelect) {
    el.matchesBoardSelect.addEventListener('change', () => {
      state.matchesBoardFilter = el.matchesBoardSelect.value || 'all';
      state.matchesRenderLimit = DEFAULT_RENDER_LIMIT;
      renderCrossBoardView(computeCrossBoardMatches());
    });
  }
  if (el.matchesLocationSelect) {
    el.matchesLocationSelect.addEventListener('change', () => {
      state.matchesLocationFilter = el.matchesLocationSelect.value || 'all';
      state.matchesRenderLimit = DEFAULT_RENDER_LIMIT;
      renderAll();
    });
  }
  if (el.matchesRespectLocation) {
    el.matchesRespectLocation.addEventListener('change', () => {
      state.matchesRespectLocation = el.matchesRespectLocation.checked;
      state.matchesRenderLimit = DEFAULT_RENDER_LIMIT;
      renderAll();
    });
  }
  el.matchesSearchInput.addEventListener('input', () => {
    state.matchesSearch = el.matchesSearchInput.value;
    renderCrossBoardView(computeCrossBoardMatches());
  });
  if (el.matchesTargetRolesOnly) {
    el.matchesTargetRolesOnly.addEventListener('change', () => {
      state.matchesTargetRolesOnly = el.matchesTargetRolesOnly.checked;
      renderAll();
    });
  }
  el.matchesRespectYoe.addEventListener('change', () => {
    state.matchesRespectYoe = el.matchesRespectYoe.checked;
    renderAll();
  });

  if (el.inspAltFitSwitchBtn) {
    el.inspAltFitSwitchBtn.addEventListener('click', () => {
      const targetId = el.inspAltFitSwitchBtn.dataset.profileId;
      if (!targetId || !state.profilesState.profiles.some(p => p.id === targetId)) return;
      state.importExpandedOverride = null;
      state.draft = null;
      void persistProfiles({ ...state.profilesState, activeProfileId: targetId }, 'Switched resume slot');
    });
  }

  // Role Sheet notes & actions (race-free debounced save; never flips status to saved on blur)
  el.inspNotesInput.addEventListener('input', () => {
    const key = el.inspNotesInput.dataset.triageKey || state.selectedMatchKey;
    const val = el.inspNotesInput.value;
    clearTimeout(state.matchNoteTimer);
    state.matchNoteTimer = setTimeout(() => saveMatchNote(key, val), 350);
  });

  el.inspNotesInput.addEventListener('change', () => {
    clearTimeout(state.matchNoteTimer);
    const key = el.inspNotesInput.dataset.triageKey || state.selectedMatchKey;
    saveMatchNote(key, el.inspNotesInput.value);
  });

  el.inspSaveBtn.addEventListener('click', () => {
    clearTimeout(state.matchNoteTimer);
    const row = state.visibleMatches.find(r => r.triageKey === state.selectedMatchKey);
    if (!row) return;
    saveMatchNote(row.triageKey, el.inspNotesInput.value);
    setRoleTriageStatus(buildMatchMetaPayload(row), row.saved ? null : 'saved');
  });

  el.inspAppliedBtn.addEventListener('click', () => {
    clearTimeout(state.matchNoteTimer);
    const row = state.visibleMatches.find(r => r.triageKey === state.selectedMatchKey);
    if (!row) return;
    saveMatchNote(row.triageKey, el.inspNotesInput.value);
    advanceSelectedMatchKey(row.triageKey);
    setRoleTriageStatus(buildMatchMetaPayload(row), 'applied');
  });

  el.inspDismissBtn.addEventListener('click', () => {
    clearTimeout(state.matchNoteTimer);
    const row = state.visibleMatches.find(r => r.triageKey === state.selectedMatchKey);
    if (!row) return;
    saveMatchNote(row.triageKey, el.inspNotesInput.value);
    advanceSelectedMatchKey(row.triageKey);
    setRoleTriageStatus(buildMatchMetaPayload(row), 'dismissed');
  });

  // Shortlist bucket tabs, notes & exports
  document.querySelectorAll('.u-pill[data-triage-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      clearTimeout(state.triageNoteTimer);
      state.triageTab = btn.dataset.triageTab;
      state.selectedTriageKey = null;
      renderTriageView();
    });
  });

  el.triageInspNotesInput.addEventListener('input', () => {
    const key = el.triageInspNotesInput.dataset.triageKey || state.selectedTriageKey;
    const val = el.triageInspNotesInput.value;
    clearTimeout(state.triageNoteTimer);
    state.triageNoteTimer = setTimeout(() => saveTriageNote(key, val), 350);
  });

  el.triageInspNotesInput.addEventListener('change', () => {
    clearTimeout(state.triageNoteTimer);
    const key = el.triageInspNotesInput.dataset.triageKey || state.selectedTriageKey;
    saveTriageNote(key, el.triageInspNotesInput.value);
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

  // Multi-resume slot controls
  el.newProfileBtn.addEventListener('click', () => {
    if (state.profilesState.profiles.length >= MAX_PROFILES) return;
    const idx = state.profilesState.profiles.length + 1;
    const defaultSlots = [
      { name: 'Main Profile', targetRoles: [] },
      { name: 'Applied AI', targetRoles: ['Applied AI', 'ML Engineer'] },
      { name: 'Backend / Infra', targetRoles: ['Backend', 'DevOps / SRE'] },
      { name: 'Full-Stack', targetRoles: ['Full Stack', 'Frontend'] },
      { name: 'Product / Lead', targetRoles: ['Product Manager'] },
    ];
    const preset = defaultSlots[idx - 1] || { name: `Resume ${idx}`, targetRoles: [] };
    const newEntry = normalizeProfileEntry(
      {
        id: makeProfileId(preset.name),
        name: preset.name,
        maxYears: activeProfile().maxYears,
        skills: [],
        projectTags: [],
        targetRoles: preset.targetRoles,
      },
      preset.name,
    );
    state.importExpandedOverride = true;
    state.draft = null;
    void persistProfiles(
      {
        ...state.profilesState,
        activeProfileId: newEntry.id,
        profiles: [...state.profilesState.profiles, newEntry],
      },
      'Resume slot added',
    );
  });

  el.saveProfileNameBtn.addEventListener('click', () => {
    const nextName = el.profileNameInput.value.trim().slice(0, 32);
    if (!nextName) return;
    void updateActiveProfile(curr => ({ ...curr, name: nextName }), 'Saved');
  });
  el.profileNameInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.saveProfileNameBtn.click();
    }
  });

  if (el.addTargetRoleBtn && el.addTargetRoleInput) {
    el.addTargetRoleBtn.addEventListener('click', () => {
      if (addSavedTargetRole(el.addTargetRoleInput.value)) el.addTargetRoleInput.value = '';
    });
    el.addTargetRoleInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        el.addTargetRoleBtn.click();
      }
    });
  }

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
      'Track duplicated',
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
      'Track deleted',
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
  document.querySelectorAll('.u-seg-btn[data-limit-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const raw = btn.getAttribute('data-limit-preset');
      const next = raw === 'any' ? null : clampMaxYears(Number(raw));
      void updateActiveProfile(curr => ({ ...curr, maxYears: next }), 'Saved');
    });
  });
  el.customYearsInput.addEventListener('change', () => {
    const raw = el.customYearsInput.value.trim();
    const next = raw === '' ? null : clampMaxYears(Number(raw));
    void updateActiveProfile(curr => ({ ...curr, maxYears: next }), 'Saved');
  });

  // Location preferences controls
  document.querySelectorAll('.u-seg-btn[data-work-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-work-mode') || 'any';
      void updateActiveProfile(curr => ({ ...curr, workMode: mode }), 'Saved');
    });
  });
  if (el.addLocationBtn && el.addLocationInput) {
    el.addLocationBtn.addEventListener('click', () => {
      if (addSavedLocation(el.addLocationInput.value)) el.addLocationInput.value = '';
    });
    el.addLocationInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        el.addLocationBtn.click();
      }
    });
  }

  // Manual skills & focus areas add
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

  // Insights filters
  document.querySelectorAll('#trendsDomainTabs .u-pill[data-domain]').forEach(btn => {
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
    state.catalogRoles = [];
    state.catalogMeta = null;
    state.catalogBytes = 0;
    state.selectedMatchKey = null;
    renderAll();
    void Promise.all([
      chrome.storage.local.remove([STORAGE_KEYS.boardIndex, STORAGE_KEYS.trends]),
      catalogStore.clear().catch(() => {}),
    ]).then(() => flashSavedBadge('Cache cleared'));
  });

  el.resetBtn.addEventListener('click', () => {
    if (!state.confirmReset) {
      state.confirmReset = true;
      el.resetBtn.textContent = 'Confirm delete all';
      el.cancelResetBtn.classList.remove('is-hidden');
      el.resetConfirmCopy.classList.remove('is-hidden');
      return;
    }

    state.confirmReset = false;
    el.resetBtn.textContent = 'Delete all local data';
    el.cancelResetBtn.classList.add('is-hidden');
    el.resetConfirmCopy.classList.add('is-hidden');

    state.profilesState = normalizeProfilesState(null);
    state.triage = {};
    state.trends = null;
    state.boardIndex = null;
    state.catalogRoles = [];
    state.catalogMeta = null;
    state.catalogBytes = 0;
    state.catalogFeedUrl = '';
    state.draft = null;
    state.selectedMatchKey = null;
    state.selectedTriageKey = null;
    state.importExpandedOverride = null;
    el.pasteTextarea.value = '';
    el.fileInput.value = '';
    if (el.catalogUrlInput) el.catalogUrlInput.value = '';
    clearNotice();
    renderAll();

    void Promise.all([
      chrome.storage.local.remove([
        STORAGE_KEYS.profiles,
        STORAGE_KEYS.legacyProfile,
        STORAGE_KEYS.maxYears,
        STORAGE_KEYS.trends,
        STORAGE_KEYS.sortMode,
        STORAGE_KEYS.matchedOnly,
        STORAGE_KEYS.triage,
        STORAGE_KEYS.boardIndex,
        CATALOG_URL_KEY,
      ]),
      catalogStore.clear().catch(() => {}),
    ]).then(() => flashSavedBadge('Reset complete'));
  });

  el.cancelResetBtn.addEventListener('click', () => {
    state.confirmReset = false;
    el.resetBtn.textContent = 'Delete all local data';
    el.cancelResetBtn.classList.add('is-hidden');
    el.resetConfirmCopy.classList.add('is-hidden');
  });

  // Global keyboard navigation
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.activeElement === el.matchesSearchInput) {
      el.matchesSearchInput.blur();
      return;
    }

    const active = document.activeElement;
    const tag = active?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) {
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === '/') {
      e.preventDefault();
      if (state.activeView !== 'matches') {
        setView('matches');
      }
      el.matchesSearchInput.focus();
      el.matchesSearchInput.select();
      return;
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      if (state.activeView === 'matches' && state.visibleMatches.length > 0) {
        e.preventDefault();
        const currIdx = state.visibleMatches.findIndex(r => r.triageKey === state.selectedMatchKey);
        const nextIdx =
          currIdx === -1
            ? 0
            : Math.max(0, Math.min(state.visibleMatches.length - 1, currIdx + delta));
        selectMatchRow(state.visibleMatches[nextIdx].triageKey, true);
      } else if (state.activeView === 'saved' && state.visibleTriageEntries.length > 0) {
        e.preventDefault();
        const currIdx = state.visibleTriageEntries.findIndex(([k]) => k === state.selectedTriageKey);
        const nextIdx =
          currIdx === -1
            ? 0
            : Math.max(0, Math.min(state.visibleTriageEntries.length - 1, currIdx + delta));
        selectTriageRow(state.visibleTriageEntries[nextIdx][0], true);
      }
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let dirty = false;
    if (Object.hasOwn(changes, STORAGE_KEYS.profiles)) {
      const prevActiveId = state.profilesState.activeProfileId;
      state.profilesState = normalizeProfilesState(changes[STORAGE_KEYS.profiles].newValue);
      if (state.profilesState.activeProfileId !== prevActiveId) {
        state.selectedMatchKey = null;
      }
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
      if (req?.tab && VALID_VIEWS.has(req.tab)) {
        setView(req.tab);
      }
    }
    if (dirty) renderAll();
  });
}

async function init() {
  const [stored, catalogData] = await Promise.all([
    chrome.storage.local.get([
      STORAGE_KEYS.profiles,
      STORAGE_KEYS.legacyProfile,
      STORAGE_KEYS.maxYears,
      STORAGE_KEYS.triage,
      STORAGE_KEYS.trends,
      STORAGE_KEYS.boardIndex,
      STUDIO_TAB_KEY,
      CATALOG_URL_KEY,
    ]),
    Promise.all([catalogStore.getAllRoles(), catalogStore.getMeta(), catalogStore.getStats()]).catch(() => [
      [],
      null,
      { approxBytes: 0 },
    ]),
  ]);

  el.syncBadge.textContent = '';

  state.profilesState = normalizeProfilesState(
    stored?.[STORAGE_KEYS.profiles],
    stored?.[STORAGE_KEYS.legacyProfile],
    stored?.[STORAGE_KEYS.maxYears],
  );
  state.triage = normalizeTriageMap(stored?.[STORAGE_KEYS.triage]);
  state.trends = stored?.[STORAGE_KEYS.trends] ?? null;
  state.boardIndex = stored?.[STORAGE_KEYS.boardIndex] ?? null;
  state.catalogFeedUrl = normalizeCatalogEndpoint(stored?.[CATALOG_URL_KEY] || '');
  state.catalogRoles = Array.isArray(catalogData[0]) ? catalogData[0] : [];
  state.catalogMeta = catalogData[1] ?? null;
  state.catalogBytes = catalogData[2]?.approxBytes || 0;
  if (el.catalogUrlInput && state.catalogFeedUrl) {
    el.catalogUrlInput.value = state.catalogFeedUrl;
  }

  // Decide smart default landing view
  const requestedTab = stored?.[STUDIO_TAB_KEY];
  const hashTab = location.hash.replace(/^#/, '');
  const hasTags = allProfileTagKeys().size > 0;
  const hasBoardIndex =
    Object.keys(state.boardIndex?.boards || {}).length > 0 || state.catalogRoles.length > 0;

  if (requestedTab?.tab && VALID_VIEWS.has(requestedTab.tab) && Date.now() - (requestedTab.at || 0) < 10_000) {
    setView(requestedTab.tab);
    void chrome.storage.local.remove(STUDIO_TAB_KEY);
  } else if (hashTab === 'for-you') {
    setView('matches');
  } else if (VALID_VIEWS.has(hashTab)) {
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
