import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apiUrl as ashbyApiUrl,
  ashbyProvider,
  boardFromUrl as ashbyBoardFromUrl,
  fetchListedJobs as ashbyFetchListedJobs,
  listedJobs as ashbyListedJobs,
  routeFromUrl as ashbyRouteFromUrl,
} from '../src/providers/ashby.mjs';
import {
  MAX_URL_LENGTH,
  PROVIDER_ID_PATTERN,
  createProviderRegistry,
  detectProviderFromUrl,
  getProvider,
  listProviders,
  registerProvider,
  routeFromAnyUrl,
} from '../src/providers/registry.mjs';

const SAMPLE_UUID = '7458d4e9-da2e-47bd-98cb-adfda43d42b2';

function makeMockProvider(overrides = {}) {
  return {
    id: 'greenhouse',
    label: 'Greenhouse',
    hosts: ['boards.greenhouse.io', 'job-boards.greenhouse.io'],
    boardUrlPattern: /^https:\/\/(?:job-)?boards\.greenhouse\.io\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i,
    boardFromUrl(url) {
      const route = this.routeFromUrl(url);
      return route?.kind === 'board' ? route.board : null;
    },
    routeFromUrl(url) {
      const parsed = new URL(url);
      const boardMatch = parsed.pathname.match(/^\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i);
      if (boardMatch) return { kind: 'board', board: boardMatch[1], jobId: null };
      const jobMatch = parsed.pathname.match(/^\/([a-z0-9][a-z0-9._-]{0,99})\/jobs\/(\d{1,16})\/?$/i);
      if (jobMatch) return { kind: 'job', board: jobMatch[1], jobId: jobMatch[2] };
      return null;
    },
    apiUrl(board) {
      return `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`;
    },
    listedJobs() {
      return [];
    },
    ...overrides,
  };
}

function makeMockLeverProvider() {
  return makeMockProvider({
    id: 'lever',
    label: 'Lever',
    hosts: ['jobs.lever.co', 'jobs.eu.lever.co'],
    boardUrlPattern: /^https:\/\/jobs(?:\.eu)?\.lever\.co\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i,
    routeFromUrl(url) {
      const parsed = new URL(url);
      const boardMatch = parsed.pathname.match(/^\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i);
      if (boardMatch) return { kind: 'board', board: boardMatch[1], jobId: null };
      const jobMatch = parsed.pathname.match(
        /^\/([a-z0-9][a-z0-9._-]{0,99})\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/apply)?\/?$/i,
      );
      if (jobMatch) return { kind: 'job', board: jobMatch[1], jobId: jobMatch[2].toLowerCase() };
      return null;
    },
    apiUrl(board) {
      return `https://api.lever.co/v0/postings/${encodeURIComponent(board)}?mode=json`;
    },
  });
}

test('Registry exports expected constants and pre-registers Ashby', () => {
  assert.ok(PROVIDER_ID_PATTERN instanceof RegExp);
  assert.equal(MAX_URL_LENGTH, 2048);
  assert.equal(typeof registerProvider, 'function');

  const lower = getProvider('ashby');
  const upper = getProvider('ASHBY');
  const padded = getProvider('  Ashby  ');

  assert.ok(lower);
  assert.equal(lower, upper);
  assert.equal(lower, padded);
  assert.deepEqual(lower, ashbyProvider);
  assert.equal(Object.isFrozen(lower), true);
  assert.equal(Object.isFrozen(lower.hosts), true);

  // Unknown, invalid, or prototype-like keys never throw and return null
  for (const badId of ['', '   ', 'unknown', null, undefined, 123, {}, '__proto__', 'constructor', 'toString']) {
    assert.equal(getProvider(badId), null);
  }

  const providers = listProviders();
  assert.equal(Object.isFrozen(providers), true);
  assert.notEqual(providers, listProviders());
  assert.deepEqual(
    providers.map(p => p.id),
    ['ashby', 'greenhouse', 'lever'],
  );
});

test('ashbyProvider preserves backward-compatible exports and validates apiUrl(board)', () => {
  assert.equal(Object.isFrozen(ashbyProvider), true);
  assert.equal(Object.isFrozen(ashbyProvider.hosts), true);
  assert.deepEqual(ashbyProvider.hosts, ['jobs.ashbyhq.com']);
  assert.equal(ashbyProvider.boardFromUrl, ashbyBoardFromUrl);
  assert.equal(ashbyProvider.routeFromUrl, ashbyRouteFromUrl);
  assert.equal(ashbyProvider.apiUrl, ashbyApiUrl);
  assert.equal(ashbyProvider.listedJobs, ashbyListedJobs);
  assert.equal(ashbyProvider.fetchListedJobs, ashbyFetchListedJobs);

  assert.equal(ashbyProvider.boardUrlPattern.test('https://jobs.ashbyhq.com/Linear'), true);
  assert.equal(ashbyProvider.boardUrlPattern.test('https://jobs.ashbyhq.com/Linear/'), true);
  assert.equal(ashbyProvider.boardUrlPattern.test('https://jobs.ashbyhq.com/Linear/' + SAMPLE_UUID), false);

  assert.equal(ashbyApiUrl('Linear'), 'https://api.ashbyhq.com/posting-api/job-board/Linear');
  assert.equal(ashbyApiUrl('cal.com'), 'https://api.ashbyhq.com/posting-api/job-board/cal.com');
  assert.equal(ashbyApiUrl('my_board-1'), 'https://api.ashbyhq.com/posting-api/job-board/my_board-1');

  const invalidBoards = [
    '/',
    'foo/bar',
    'foo/',
    '..',
    '.',
    '%2f',
    'foo%2fbar',
    'foo?bar=1',
    'foo#hash',
    '',
    '   ',
    'a'.repeat(101),
    null,
    undefined,
    42,
    {},
  ];
  for (const badBoard of invalidBoards) {
    assert.throws(() => ashbyApiUrl(badBoard), /Invalid board/);
  }
});

test('createProviderRegistry isolates test providers from the default singleton', () => {
  assert.throws(() => createProviderRegistry('not-an-array'), TypeError);

  const registry = createProviderRegistry();
  assert.equal(Object.isFrozen(registry), true);
  assert.deepEqual(registry.listProviders(), []);
  assert.equal(registry.getProvider('ashby'), null);

  const workday = registry.registerProvider(
    makeMockProvider({
      id: 'workday',
      label: 'Workday',
      hosts: ['myworkdayjobs.example.com'],
    }),
  );
  const smart = registry.registerProvider(
    makeMockProvider({
      id: 'smartrecruiters',
      label: 'SmartRecruiters',
      hosts: ['jobs.smartrecruiters.example.com'],
    }),
  );

  assert.equal(workday.id, 'workday');
  assert.equal(smart.id, 'smartrecruiters');
  assert.equal(Object.hasOwn(workday, 'fetchListedJobs'), false);
  assert.deepEqual(
    registry.listProviders().map(p => p.id),
    ['workday', 'smartrecruiters'],
  );

  // Default singleton must remain untouched
  assert.equal(getProvider('workday'), null);
  assert.equal(getProvider('smartrecruiters'), null);
  assert.deepEqual(
    listProviders().map(p => p.id),
    ['ashby', 'greenhouse', 'lever'],
  );
});

test('registerProvider validates all fields, rejects duplicates atomically, and enforces immutability', () => {
  const registry = createProviderRegistry([ashbyProvider]);

  // Invalid container
  for (const bad of [null, undefined, 'ashby', 123, []]) {
    assert.throws(() => registry.registerProvider(bad), TypeError);
  }

  // Invalid IDs
  for (const badType of [null, undefined, 123, {}]) {
    assert.throws(() => registry.registerProvider(makeMockProvider({ id: badType })), TypeError);
  }
  for (const badId of ['', 'a', 'Ashby', '1abc', 'a b', 'a_b', 'a.b', 'a' + 'b'.repeat(32)]) {
    assert.throws(() => registry.registerProvider(makeMockProvider({ id: badId })), Error);
  }

  // Duplicate ID
  assert.throws(() => registry.registerProvider(makeMockProvider({ id: 'ashby' })), /already registered/i);

  // Invalid labels
  assert.throws(() => registry.registerProvider(makeMockProvider({ label: 123 })), TypeError);
  assert.throws(() => registry.registerProvider(makeMockProvider({ label: '' })), Error);
  assert.throws(() => registry.registerProvider(makeMockProvider({ label: '   ' })), Error);
  assert.throws(() => registry.registerProvider(makeMockProvider({ label: 'x'.repeat(65) })), Error);

  // Invalid hosts
  assert.throws(() => registry.registerProvider(makeMockProvider({ hosts: 'boards.greenhouse.io' })), TypeError);
  assert.throws(() => registry.registerProvider(makeMockProvider({ hosts: [] })), Error);
  assert.throws(() => registry.registerProvider(makeMockProvider({ hosts: [123] })), TypeError);
  for (const badHost of [
    'Boards.Greenhouse.io',
    'https://boards.greenhouse.io',
    'boards.greenhouse.io:443',
    'boards.greenhouse.io/openai',
    '*.greenhouse.io',
    'localhost',
    ' boards.greenhouse.io ',
    '-bad.example.com',
    'bad-.example.com',
    `${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.${'e'.repeat(20)}.com`,
  ]) {
    assert.throws(() => registry.registerProvider(makeMockProvider({ hosts: [badHost] })), Error);
  }

  // Duplicate host within same provider
  assert.throws(
    () =>
      registry.registerProvider(
        makeMockProvider({ hosts: ['boards.greenhouse.io', 'boards.greenhouse.io'] }),
      ),
    /duplicate host/i,
  );

  // Duplicate host across providers — must be atomic (new host must NOT leak into registry)
  assert.throws(
    () =>
      registry.registerProvider(
        makeMockProvider({
          id: 'spoof-ashby',
          hosts: ['fresh.example.com', 'jobs.ashbyhq.com'],
        }),
      ),
    /already registered/i,
  );
  assert.equal(registry.getProvider('spoof-ashby'), null);
  assert.equal(registry.detectProviderFromUrl('https://fresh.example.com/acme'), null);
  assert.deepEqual(
    registry.listProviders().map(p => p.id),
    ['ashby'],
  );

  // Invalid boardUrlPattern and function fields
  assert.throws(() => registry.registerProvider(makeMockProvider({ boardUrlPattern: '^https://.*$' })), TypeError);
  assert.throws(() => registry.registerProvider(makeMockProvider({ boardFromUrl: null })), TypeError);
  assert.throws(() => registry.registerProvider(makeMockProvider({ routeFromUrl: 'fn' })), TypeError);
  assert.throws(() => registry.registerProvider(makeMockProvider({ apiUrl: undefined })), TypeError);
  assert.throws(() => registry.registerProvider(makeMockProvider({ listedJobs: {} })), TypeError);
  assert.throws(() => registry.registerProvider(makeMockProvider({ fetchListedJobs: null })), TypeError);
  assert.throws(() => registry.registerProvider(makeMockProvider({ fetchListedJobs: 'nope' })), TypeError);

  // Immutability & defensive copy on successful registration
  const mutableHosts = ['boards.greenhouse.io'];
  const input = makeMockProvider({ label: '  Greenhouse  ', hosts: mutableHosts });
  const registered = registry.registerProvider(input);

  assert.equal(registered.label, 'Greenhouse');
  assert.equal(Object.isFrozen(registered), true);
  assert.equal(Object.isFrozen(registered.hosts), true);
  assert.notEqual(registered, input);

  // Mutating original caller object/array does not affect stored descriptor
  input.label = 'Tampered';
  mutableHosts.push('evil.example.com');
  assert.equal(registry.getProvider('greenhouse').label, 'Greenhouse');
  assert.deepEqual(registry.getProvider('greenhouse').hosts, ['boards.greenhouse.io']);
  assert.equal(registry.detectProviderFromUrl('https://evil.example.com/acme'), null);
  assert.throws(() => {
    registered.label = 'Mutated';
  }, TypeError);
  assert.throws(() => {
    registered.hosts.push('another.example.com');
  }, TypeError);
});

test('detectProviderFromUrl enforces strict HTTPS, length, credential, port, and host guards', () => {
  assert.equal(detectProviderFromUrl('https://jobs.ashbyhq.com/openai')?.id, 'ashby');
  assert.equal(detectProviderFromUrl('https://JOBS.ASHBYHQ.COM/openai')?.id, 'ashby');

  // Boundary check at MAX_URL_LENGTH
  const base = 'https://jobs.ashbyhq.com/openai?pad=';
  const maxAllowedUrl = base + 'a'.repeat(MAX_URL_LENGTH - base.length);
  const tooLongUrl = maxAllowedUrl + 'a';
  assert.equal(maxAllowedUrl.length, MAX_URL_LENGTH);
  assert.equal(detectProviderFromUrl(maxAllowedUrl)?.id, 'ashby');
  assert.equal(detectProviderFromUrl(tooLongUrl), null);

  // Security & malformed rejects
  const rejectedUrls = [
    'http://jobs.ashbyhq.com/openai',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'https://user:pass@jobs.ashbyhq.com/openai',
    'https://user@jobs.ashbyhq.com/openai',
    'https://:pass@jobs.ashbyhq.com/openai',
    'https://jobs.ashbyhq.com:8443/openai',
    'https://jobs.ashbyhq.com:444/openai',
    'https://jobs.ashbyhq.com.evil.com/openai',
    'https://eviljobs.ashbyhq.com/openai',
    'https://sub.jobs.ashbyhq.com/openai',
    'https://example.com/openai',
    '',
    'not-a-url',
    null,
    undefined,
    12345,
    {},
    [],
  ];
  for (const url of rejectedUrls) {
    assert.equal(detectProviderFromUrl(url), null, `Expected null for ${String(url)}`);
  }
});

test('routeFromAnyUrl dispatches across providers, guards malformed outputs, and returns JSON-safe plain objects', () => {
  // Default singleton (Ashby)
  const boardRoute = routeFromAnyUrl('https://jobs.ashbyhq.com/Linear?utm_source=test');
  assert.deepEqual(boardRoute, {
    providerId: 'ashby',
    kind: 'board',
    board: 'Linear',
    jobId: null,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(boardRoute)), boardRoute);

  const jobRoute = routeFromAnyUrl('https://jobs.ashbyhq.com/Linear/' + SAMPLE_UUID.toUpperCase() + '/');
  assert.deepEqual(jobRoute, {
    providerId: 'ashby',
    kind: 'job',
    board: 'Linear',
    jobId: SAMPLE_UUID,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(jobRoute)), jobRoute);

  const appRoute = routeFromAnyUrl('https://jobs.ashbyhq.com/Linear/' + SAMPLE_UUID + '/application?source=x');
  assert.deepEqual(appRoute, {
    providerId: 'ashby',
    kind: 'job',
    board: 'Linear',
    jobId: SAMPLE_UUID,
  });

  // Non-matching Ashby paths and unsafe URLs
  assert.equal(routeFromAnyUrl('https://jobs.ashbyhq.com/'), null);
  assert.equal(routeFromAnyUrl('https://jobs.ashbyhq.com/Linear/not-a-uuid'), null);
  assert.equal(routeFromAnyUrl('http://jobs.ashbyhq.com/Linear'), null);
  assert.equal(routeFromAnyUrl('https://jobs.ashbyhq.com.evil.com/Linear'), null);

  // Multi-provider dispatch (Ashby + Greenhouse + Lever)
  const multi = createProviderRegistry([ashbyProvider, makeMockProvider(), makeMockLeverProvider()]);
  assert.deepEqual(multi.routeFromAnyUrl('https://boards.greenhouse.io/stripe'), {
    providerId: 'greenhouse',
    kind: 'board',
    board: 'stripe',
    jobId: null,
  });
  assert.deepEqual(multi.routeFromAnyUrl('https://job-boards.greenhouse.io/stripe/jobs/1234567'), {
    providerId: 'greenhouse',
    kind: 'job',
    board: 'stripe',
    jobId: '1234567',
  });
  assert.deepEqual(multi.routeFromAnyUrl('https://jobs.eu.lever.co/mistral/' + SAMPLE_UUID.toUpperCase() + '/apply'), {
    providerId: 'lever',
    kind: 'job',
    board: 'mistral',
    jobId: SAMPLE_UUID,
  });

  // Defensive guards for throwing, malformed, or non-serializable adapter outputs
  const guarded = createProviderRegistry();
  guarded.registerProvider(
    makeMockProvider({
      id: 'throwing-ats',
      hosts: ['throw.example.com'],
      routeFromUrl() {
        throw new Error('boom');
      },
    }),
  );
  guarded.registerProvider(
    makeMockProvider({
      id: 'malformed-ats',
      hosts: ['bad.example.com'],
      routeFromUrl(url) {
        const path = new URL(url).pathname;
        if (path === '/null') return null;
        if (path === '/array') return ['board', 'acme', null];
        if (path === '/bad-kind') return { kind: 'other', board: 'acme', jobId: null };
        if (path === '/empty-board') return { kind: 'board', board: '   ', jobId: null };
        if (path === '/board-with-job') return { kind: 'board', board: 'acme', jobId: '123' };
        if (path === '/job-without-id') return { kind: 'job', board: 'acme', jobId: null };
        if (path === '/job-empty-id') return { kind: 'job', board: 'acme', jobId: '  ' };
        if (path === '/throwing-getter') {
          return {
            get kind() {
              throw new Error('getter boom');
            },
          };
        }
        return {
          kind: 'board',
          board: 'acme',
          jobId: null,
          extraFn: () => {},
          extraRegex: /abc/,
        };
      },
    }),
  );

  assert.equal(guarded.routeFromAnyUrl('https://throw.example.com/acme'), null);
  for (const badPath of [
    '/null',
    '/array',
    '/bad-kind',
    '/empty-board',
    '/board-with-job',
    '/job-without-id',
    '/job-empty-id',
    '/throwing-getter',
  ]) {
    assert.equal(guarded.routeFromAnyUrl('https://bad.example.com' + badPath), null);
  }

  // Extra non-serializable properties must be stripped
  const sanitized = guarded.routeFromAnyUrl('https://bad.example.com/extra');
  assert.deepEqual(sanitized, {
    providerId: 'malformed-ats',
    kind: 'board',
    board: 'acme',
    jobId: null,
  });
  assert.deepEqual(Object.keys(sanitized).sort(), ['board', 'jobId', 'kind', 'providerId']);
  assert.deepEqual(JSON.parse(JSON.stringify(sanitized)), sanitized);
});
