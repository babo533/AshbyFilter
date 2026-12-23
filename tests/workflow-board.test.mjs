import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  addComment,
  createTicket,
  emptyBoard,
  fileRequest,
  loadBoard,
  saveBoard,
  transitionTicket,
  triageRequest,
  validateBoard,
} from '../scripts/workflow-board.mjs';

test('PM request inbox -> triage -> full gated 6-agent lifecycle persists cleanly to JSON and Markdown', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'ashbyfilter-wf-'));
  try {
    const board = emptyBoard();

    // 1. Architect files an incoming request
    const req = fileRequest(board, {
      from: 'architect-agent',
      title: 'Multi-ATS Provider Registry',
      details: 'Decouple Ashby from future Greenhouse & Lever adapters.',
      type: 'architecture',
      priority: 'P1',
    });
    assert.equal(req.id, 'REQ-001');
    assert.equal(req.status, 'open');

    // 2. PM triages request into a tracked ticket requiring architect sign-off
    const ticket = triageRequest(board, req.id, {
      status: 'design',
      owner: 'architect-agent',
      requiresArchitect: true,
      acceptanceCriteria: [
        'Define ATS provider contract in src/providers/registry.mjs',
        '100% unit test coverage',
      ],
    });
    assert.equal(ticket.id, 'AF-001');
    assert.equal(ticket.gates.architect, 'pending');
    assert.equal(req.status, 'triaged');
    assert.equal(req.ticketId, 'AF-001');

    // 3. Architect signs off ADR and moves to ready
    transitionTicket(board, 'AF-001', 'ready', {
      actor: 'architect-agent',
      owner: 'developer-agent',
      adrPath: 'docs/architecture/ADR-001.md',
      architectGate: 'APPROVED',
      note: 'Published ADR-001.',
    });

    // 4. Developer implements and moves to in_review
    transitionTicket(board, 'AF-001', 'in_progress', { actor: 'developer-agent' });
    transitionTicket(board, 'AF-001', 'in_review', {
      actor: 'developer-agent',
      owner: 'reviewer-agent',
      filesChanged: ['src/providers/registry.mjs', 'tests/registry.test.mjs'],
      note: 'Implemented provider registry and tests.',
    });

    // 5. Reviewer requests changes -> Developer fixes -> Reviewer approves
    transitionTicket(board, 'AF-001', 'changes_requested', {
      actor: 'reviewer-agent',
      owner: 'developer-agent',
      reviewerGate: 'CHANGES_REQUESTED',
      note: 'Validate unknown provider IDs explicitly.',
    });
    transitionTicket(board, 'AF-001', 'in_progress', { actor: 'developer-agent' });
    transitionTicket(board, 'AF-001', 'in_review', {
      actor: 'developer-agent',
      owner: 'reviewer-agent',
      note: 'Added explicit validation.',
    });
    transitionTicket(board, 'AF-001', 'qa', {
      actor: 'reviewer-agent',
      owner: 'qa-agent',
      reviewerGate: 'APPROVED',
      note: 'LGTM — clean diff, zero CSP risks.',
    });

    // 6. Attempting to close without QA_PASS must fail!
    assert.throws(
      () => transitionTicket(board, 'AF-001', 'done', { actor: 'pm-agent' }),
      /QA verdict must be QA_PASS/,
    );

    // 7. QA signs off -> PM closes ticket as done
    transitionTicket(board, 'AF-001', 'done', {
      actor: 'qa-agent',
      qaGate: 'QA_PASS',
      note: 'All unit + live Chromium E2E checks passed.',
    });

    addComment(board, 'AF-001', {
      author: 'pm-agent',
      body: 'Closed AF-001 and verified all sign-off gates.',
    });

    await saveBoard(board, tmp);

    // Reload and validate persisted artifacts
    const reloaded = await loadBoard(tmp);
    assert.equal(validateBoard(reloaded).ok, true);
    assert.equal(reloaded.tickets[0].status, 'done');
    assert.equal(reloaded.tickets[0].gates.reviewer, 'APPROVED');
    assert.equal(reloaded.tickets[0].gates.qa, 'QA_PASS');

    const boardMd = await readFile(path.join(tmp, 'BOARD.md'), 'utf8');
    const ticketMd = await readFile(path.join(tmp, 'tickets', 'AF-001.md'), 'utf8');
    assert.match(boardMd, /AF-001/);
    assert.match(ticketMd, /docs\/architecture\/ADR-001\.md/);
    assert.match(ticketMd, /src\/providers\/registry\.mjs/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('State machine rejects illegal status jumps and unapproved closures', () => {
  const board = emptyBoard();
  const t = createTicket(board, { title: 'Test ticket', status: 'backlog' });
  assert.throws(
    () => transitionTicket(board, t.id, 'done', { actor: 'developer-agent' }),
    /Invalid transition/,
  );
  transitionTicket(board, t.id, 'ready', { actor: 'pm-agent' });
  transitionTicket(board, t.id, 'in_progress', { actor: 'developer-agent' });
  transitionTicket(board, t.id, 'in_review', { actor: 'developer-agent' });
  transitionTicket(board, t.id, 'qa', { actor: 'reviewer-agent', reviewerGate: 'CHANGES_REQUESTED' });
  assert.throws(
    () => transitionTicket(board, t.id, 'done', { actor: 'qa-agent', qaGate: 'QA_PASS' }),
    /reviewer verdict must be APPROVED/,
  );
});
