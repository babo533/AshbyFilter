#!/usr/bin/env node
/**
 * Zero-dependency ticket & multi-agent handoff workflow CLI for AshbyFilter.
 *
 * Manages `.agents/workflow/BOARD.json` and renders human-readable Markdown
 * tickets under `.agents/workflow/tickets/<ID>.md` + `.agents/workflow/BOARD.md`.
 *
 * Designed for the 6-agent engineering workflow:
 *   - team-coordinator (hub communicating with user & all agents)
 *   - pm-agent         (owns ticket creation, request triage, & release closure)
 *   - architect-agent  (owns API design, scalability ADRs, & architecture sign-off)
 *   - developer-agent  (sole production code implementer)
 *   - reviewer-agent   (read-only code & security reviewer: APPROVED / CHANGES_REQUESTED)
 *   - qa-agent         (automated + live Chromium E2E tester: QA_PASS / QA_FAIL)
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
export const DEFAULT_WORKFLOW_DIR = path.join(ROOT, '.agents', 'workflow');

export const VALID_ROLES = Object.freeze([
  'user',
  'team-coordinator',
  'pm-agent',
  'architect-agent',
  'developer-agent',
  'reviewer-agent',
  'qa-agent',
]);

export const VALID_TYPES = Object.freeze([
  'feature',
  'bug',
  'architecture',
  'tech-debt',
  'qa',
]);

export const VALID_PRIORITIES = Object.freeze(['P0', 'P1', 'P2']);

export const VALID_STATUSES = Object.freeze([
  'backlog',
  'design',
  'ready',
  'in_progress',
  'in_review',
  'changes_requested',
  'qa',
  'blocked',
  'done',
]);

const ALLOWED_TRANSITIONS = Object.freeze({
  backlog: ['design', 'ready', 'blocked'],
  design: ['ready', 'backlog', 'blocked'],
  ready: ['in_progress', 'design', 'blocked', 'backlog'],
  in_progress: ['in_review', 'blocked', 'design'],
  in_review: ['qa', 'changes_requested', 'blocked'],
  changes_requested: ['in_progress', 'in_review', 'blocked'],
  qa: ['done', 'changes_requested', 'blocked'],
  blocked: ['backlog', 'design', 'ready', 'in_progress', 'in_review', 'qa'],
  done: ['in_progress'], // Reopen if regression discovered
});

export function emptyBoard(now = new Date().toISOString()) {
  return {
    schemaVersion: 1,
    project: 'AshbyFilter',
    updatedAt: now,
    nextTicketNum: 1,
    nextRequestNum: 1,
    requests: [],
    tickets: [],
  };
}

export async function loadBoard(workflowDir = DEFAULT_WORKFLOW_DIR) {
  const boardPath = path.join(workflowDir, 'BOARD.json');
  try {
    const raw = JSON.parse(await readFile(boardPath, 'utf8'));
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tickets)) {
      throw new Error('Malformed BOARD.json');
    }
    return {
      ...emptyBoard(),
      ...raw,
      requests: Array.isArray(raw.requests) ? raw.requests : [],
      tickets: Array.isArray(raw.tickets) ? raw.tickets : [],
    };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return emptyBoard();
    }
    throw err;
  }
}

export function renderTicketMarkdown(ticket) {
  const ac = ticket.acceptanceCriteria?.length
    ? ticket.acceptanceCriteria.map(c => `- [ ] ${c}`).join('\n')
    : '- [ ] (To be specified by PM)';
  const files = ticket.filesChanged?.length
    ? ticket.filesChanged.map(f => `- \`${f}\``).join('\n')
    : '_None recorded yet._';
  const deps = ticket.dependencies?.length ? ticket.dependencies.join(', ') : 'None';
  const notes = ticket.comments?.length
    ? ticket.comments
        .map(c => `- **${c.at.slice(0, 19)}Z — \`${c.author}\`**: ${c.body}`)
        .join('\n')
    : '_No handoff notes yet._';

  const gates = ticket.gates || {};
  return `# ${ticket.id}: ${ticket.title}

| Field | Value |
| :--- | :--- |
| **Status** | \`${ticket.status}\` |
| **Type** | \`${ticket.type}\` |
| **Priority** | \`${ticket.priority}\` |
| **Requested By** | \`${ticket.requestedBy}\` |
| **Owner** | \`${ticket.owner || 'unassigned'}\` |
| **Dependencies** | ${deps} |
| **ADR / Spec** | ${ticket.adrPath ? `\`${ticket.adrPath}\`` : 'None'} |
| **Created** | ${ticket.createdAt} |
| **Updated** | ${ticket.updatedAt} |

## Summary

${ticket.summary || '_No summary provided._'}

## Acceptance Criteria

${ac}

## Sign-off Gates

- **Architect Spec:** \`${gates.architect || 'not_required'}\`
- **Code Reviewer:** \`${gates.reviewer || 'pending'}\`
- **QA Verification:** \`${gates.qa || 'pending'}\`

## Files Changed

${files}

## Agent Handoff Log

${notes}
`;
}

export function renderBoardMarkdown(board) {
  const openReqs = board.requests.filter(r => r.status === 'open');
  const reqSection = openReqs.length
    ? openReqs
        .map(r => `- **${r.id}** [${r.priority}/${r.type}] from \`${r.from}\`: ${r.title} — ${r.details}`)
        .join('\n')
    : '_No untriaged requests in PM inbox._';

  const ticketRows = board.tickets.length
    ? board.tickets
        .map(t => {
          const g = t.gates || {};
          return `| [${t.id}](./tickets/${t.id}.md) | ${t.title} | \`${t.priority}\` | \`${t.status}\` | \`${t.owner || '—'}\` | \`${g.reviewer || 'pending'}\` | \`${g.qa || 'pending'}\` |`;
        })
        .join('\n')
    : '| — | _No tickets yet_ | — | — | — | — | — |';

  return `# ${board.project} — Multi-Agent Engineering Board

> Last updated: ${board.updatedAt}  
> Managed by \`pm-agent\` via \`node scripts/workflow-board.mjs\`

## PM Request Inbox (Open: ${openReqs.length})

${reqSection}

## Ticket Board (${board.tickets.length} total)

| ID | Title | Priority | Status | Owner | Review | QA |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
${ticketRows}
`;
}

export async function saveBoard(board, workflowDir = DEFAULT_WORKFLOW_DIR) {
  const ticketsDir = path.join(workflowDir, 'tickets');
  await mkdir(ticketsDir, { recursive: true });
  board.updatedAt = new Date().toISOString();

  await writeFile(path.join(workflowDir, 'BOARD.json'), JSON.stringify(board, null, 2) + '\n');
  await writeFile(path.join(workflowDir, 'BOARD.md'), renderBoardMarkdown(board));

  for (const ticket of board.tickets) {
    await writeFile(path.join(ticketsDir, `${ticket.id}.md`), renderTicketMarkdown(ticket));
  }
}

export function fileRequest(board, { from, title, details = '', type = 'feature', priority = 'P1' }) {
  if (!VALID_ROLES.includes(from)) throw new Error(`Unknown requester role: ${from}`);
  if (!title || !String(title).trim()) throw new Error('Request title is required');
  if (!VALID_TYPES.includes(type)) throw new Error(`Invalid type: ${type}`);
  if (!VALID_PRIORITIES.includes(priority)) throw new Error(`Invalid priority: ${priority}`);

  const id = `REQ-${String(board.nextRequestNum++).padStart(3, '0')}`;
  const req = {
    id,
    from,
    title: String(title).trim(),
    details: String(details || '').trim(),
    type,
    priority,
    status: 'open',
    ticketId: null,
    createdAt: new Date().toISOString(),
  };
  board.requests.push(req);
  return req;
}

export function createTicket(
  board,
  {
    title,
    summary = '',
    type = 'feature',
    priority = 'P1',
    requestedBy = 'user',
    owner = 'developer-agent',
    status = 'backlog',
    acceptanceCriteria = [],
    dependencies = [],
    adrPath = '',
    requiresArchitect = false,
  },
) {
  if (!title || !String(title).trim()) throw new Error('Ticket title is required');
  if (!VALID_TYPES.includes(type)) throw new Error(`Invalid type: ${type}`);
  if (!VALID_PRIORITIES.includes(priority)) throw new Error(`Invalid priority: ${priority}`);
  if (!VALID_STATUSES.includes(status)) throw new Error(`Invalid status: ${status}`);
  if (!VALID_ROLES.includes(requestedBy)) throw new Error(`Unknown requester role: ${requestedBy}`);

  const now = new Date().toISOString();
  const id = `AF-${String(board.nextTicketNum++).padStart(3, '0')}`;
  const ticket = {
    id,
    title: String(title).trim(),
    summary: String(summary || '').trim(),
    type,
    priority,
    status,
    requestedBy,
    owner: owner || null,
    acceptanceCriteria: Array.isArray(acceptanceCriteria)
      ? acceptanceCriteria.map(s => String(s).trim()).filter(Boolean)
      : [],
    dependencies: Array.isArray(dependencies)
      ? dependencies.map(s => String(s).trim()).filter(Boolean)
      : [],
    adrPath: String(adrPath || '').trim() || null,
    filesChanged: [],
    gates: {
      architect: requiresArchitect || type === 'architecture' ? 'pending' : 'not_required',
      reviewer: 'pending',
      qa: 'pending',
    },
    comments: [
      {
        at: now,
        author: 'pm-agent',
        body: `Created ticket from ${requestedBy} (${priority}/${type}).`,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
  board.tickets.push(ticket);
  return ticket;
}

export function triageRequest(board, requestId, ticketOverrides = {}) {
  const req = board.requests.find(r => r.id === requestId);
  if (!req) throw new Error(`Request not found: ${requestId}`);
  if (req.status !== 'open') throw new Error(`Request ${requestId} is already ${req.status}`);

  const ticket = createTicket(board, {
    title: ticketOverrides.title || req.title,
    summary: ticketOverrides.summary || req.details,
    type: ticketOverrides.type || req.type,
    priority: ticketOverrides.priority || req.priority,
    requestedBy: req.from,
    owner: ticketOverrides.owner || 'developer-agent',
    status: ticketOverrides.status || 'ready',
    acceptanceCriteria: ticketOverrides.acceptanceCriteria || [],
    dependencies: ticketOverrides.dependencies || [],
    adrPath: ticketOverrides.adrPath || '',
    requiresArchitect: Boolean(ticketOverrides.requiresArchitect),
  });
  req.status = 'triaged';
  req.ticketId = ticket.id;
  return ticket;
}

export function transitionTicket(
  board,
  ticketId,
  nextStatus,
  {
    actor = 'team-coordinator',
    note = '',
    owner = null,
    adrPath = null,
    filesChanged = null,
    architectGate = null,
    reviewerGate = null,
    qaGate = null,
  } = {},
) {
  const ticket = board.tickets.find(t => t.id === ticketId);
  if (!ticket) throw new Error(`Ticket not found: ${ticketId}`);
  if (!VALID_STATUSES.includes(nextStatus)) throw new Error(`Invalid status: ${nextStatus}`);
  if (!VALID_ROLES.includes(actor)) throw new Error(`Unknown actor role: ${actor}`);

  const allowed = ALLOWED_TRANSITIONS[ticket.status] || [];
  if (nextStatus !== ticket.status && !allowed.includes(nextStatus)) {
    throw new Error(`Invalid transition for ${ticketId}: ${ticket.status} -> ${nextStatus}`);
  }

  ticket.gates = ticket.gates || { architect: 'not_required', reviewer: 'pending', qa: 'pending' };
  if (architectGate) ticket.gates.architect = architectGate;
  if (reviewerGate) ticket.gates.reviewer = reviewerGate;
  if (qaGate) ticket.gates.qa = qaGate;
  if (adrPath) ticket.adrPath = adrPath;
  if (owner) ticket.owner = owner;
  if (Array.isArray(filesChanged) && filesChanged.length) {
    ticket.filesChanged = [...new Set([...(ticket.filesChanged || []), ...filesChanged])];
  }

  // Enforce quality gates before closing a ticket as `done`
  if (nextStatus === 'done') {
    if (ticket.gates.architect === 'pending') {
      throw new Error(`Cannot close ${ticketId}: architect sign-off is still pending`);
    }
    if (ticket.gates.reviewer !== 'APPROVED') {
      throw new Error(`Cannot close ${ticketId}: reviewer verdict must be APPROVED (currently ${ticket.gates.reviewer})`);
    }
    if (ticket.gates.qa !== 'QA_PASS') {
      throw new Error(`Cannot close ${ticketId}: QA verdict must be QA_PASS (currently ${ticket.gates.qa})`);
    }
  }

  const prevStatus = ticket.status;
  ticket.status = nextStatus;
  ticket.updatedAt = new Date().toISOString();
  const body = note
    ? `[${prevStatus} → ${nextStatus}] ${note}`
    : `Transitioned ${prevStatus} → ${nextStatus}.`;
  ticket.comments.push({ at: ticket.updatedAt, author: actor, body });
  return ticket;
}

export function addComment(board, ticketId, { author, body }) {
  const ticket = board.tickets.find(t => t.id === ticketId);
  if (!ticket) throw new Error(`Ticket not found: ${ticketId}`);
  if (!VALID_ROLES.includes(author)) throw new Error(`Unknown author role: ${author}`);
  if (!body || !String(body).trim()) throw new Error('Comment body is required');

  const now = new Date().toISOString();
  ticket.updatedAt = now;
  ticket.comments.push({ at: now, author, body: String(body).trim() });
  return ticket;
}

export function validateBoard(board) {
  const errors = [];
  const seenIds = new Set();
  for (const t of board.tickets || []) {
    if (!t.id || seenIds.has(t.id)) errors.push(`Duplicate or missing ticket id: ${t.id}`);
    seenIds.add(t.id);
    if (!VALID_STATUSES.includes(t.status)) errors.push(`${t.id}: invalid status "${t.status}"`);
    if (!VALID_PRIORITIES.includes(t.priority)) errors.push(`${t.id}: invalid priority "${t.priority}"`);
    if (!VALID_TYPES.includes(t.type)) errors.push(`${t.id}: invalid type "${t.type}"`);
    if (t.status === 'done') {
      if (t.gates?.reviewer !== 'APPROVED') errors.push(`${t.id}: done without reviewer APPROVED`);
      if (t.gates?.qa !== 'QA_PASS') errors.push(`${t.id}: done without QA_PASS`);
    }
  }
  for (const r of board.requests || []) {
    if (r.status === 'triaged' && r.ticketId && !seenIds.has(r.ticketId)) {
      errors.push(`${r.id}: points to missing ticket ${r.ticketId}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

function parseFlags(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        if (args[key] !== undefined) {
          args[key] = Array.isArray(args[key]) ? [...args[key], next] : [args[key], next];
        } else {
          args[key] = next;
        }
        i++;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function asArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

async function runCli() {
  const [cmd, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  const workflowDir = flags.dir ? path.resolve(String(flags.dir)) : DEFAULT_WORKFLOW_DIR;
  const board = await loadBoard(workflowDir);

  if (!cmd || cmd === 'status' || cmd === 'board') {
    const openReqs = board.requests.filter(r => r.status === 'open');
    console.log(`AshbyFilter Board — ${board.tickets.length} tickets, ${openReqs.length} open inbox requests`);
    for (const r of openReqs) {
      console.log(`  [INBOX ${r.id}] (${r.priority}/${r.type} from ${r.from}) ${r.title}`);
    }
    for (const t of board.tickets) {
      console.log(
        `  [${t.id}] ${t.status.padEnd(17)} ${t.priority} | owner=${t.owner || '-'} | rev=${t.gates?.reviewer || 'pending'} | qa=${t.gates?.qa || 'pending'} | ${t.title}`,
      );
    }
    return;
  }

  if (cmd === 'request') {
    const req = fileRequest(board, {
      from: String(flags.from || 'user'),
      title: String(flags.title || ''),
      details: String(flags.details || ''),
      type: String(flags.type || 'feature'),
      priority: String(flags.priority || 'P1'),
    });
    await saveBoard(board, workflowDir);
    console.log(JSON.stringify(req, null, 2));
    return;
  }

  if (cmd === 'create') {
    const ticket = createTicket(board, {
      title: String(flags.title || ''),
      summary: String(flags.summary || ''),
      type: String(flags.type || 'feature'),
      priority: String(flags.priority || 'P1'),
      requestedBy: String(flags.from || 'user'),
      owner: String(flags.owner || 'developer-agent'),
      status: String(flags.status || 'backlog'),
      acceptanceCriteria: asArray(flags.ac),
      dependencies: asArray(flags.dep),
      adrPath: String(flags.adr || ''),
      requiresArchitect: Boolean(flags['requires-architect']),
    });
    await saveBoard(board, workflowDir);
    console.log(JSON.stringify(ticket, null, 2));
    return;
  }

  if (cmd === 'triage') {
    const reqId = flags._[0] || String(flags.id || '');
    const ticket = triageRequest(board, reqId, {
      title: flags.title ? String(flags.title) : undefined,
      summary: flags.summary ? String(flags.summary) : undefined,
      type: flags.type ? String(flags.type) : undefined,
      priority: flags.priority ? String(flags.priority) : undefined,
      owner: flags.owner ? String(flags.owner) : undefined,
      status: flags.status ? String(flags.status) : 'ready',
      acceptanceCriteria: asArray(flags.ac),
      dependencies: asArray(flags.dep),
      adrPath: flags.adr ? String(flags.adr) : undefined,
      requiresArchitect: Boolean(flags['requires-architect']),
    });
    await saveBoard(board, workflowDir);
    console.log(JSON.stringify(ticket, null, 2));
    return;
  }

  if (cmd === 'transition') {
    const ticketId = flags._[0] || String(flags.id || '');
    const nextStatus = flags._[1] || String(flags.to || '');
    const ticket = transitionTicket(board, ticketId, nextStatus, {
      actor: String(flags.actor || 'team-coordinator'),
      note: String(flags.note || ''),
      owner: flags.owner ? String(flags.owner) : null,
      adrPath: flags.adr ? String(flags.adr) : null,
      filesChanged: asArray(flags.file),
      architectGate: flags.architect ? String(flags.architect) : null,
      reviewerGate: flags.reviewer ? String(flags.reviewer) : null,
      qaGate: flags.qa ? String(flags.qa) : null,
    });
    await saveBoard(board, workflowDir);
    console.log(JSON.stringify(ticket, null, 2));
    return;
  }

  if (cmd === 'comment') {
    const ticketId = flags._[0] || String(flags.id || '');
    const ticket = addComment(board, ticketId, {
      author: String(flags.author || 'team-coordinator'),
      body: String(flags.body || ''),
    });
    await saveBoard(board, workflowDir);
    console.log(JSON.stringify(ticket, null, 2));
    return;
  }

  if (cmd === 'validate') {
    const res = validateBoard(board);
    if (!res.ok) {
      console.error('Board validation failed:\n' + res.errors.map(e => `  - ${e}`).join('\n'));
      process.exit(1);
    }
    console.log(`Board valid: ${board.tickets.length} tickets, ${board.requests.length} requests.`);
    return;
  }

  throw new Error(`Unknown command: ${cmd}. Supported: status, request, create, triage, transition, comment, validate`);
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  runCli().catch(err => {
    console.error(err.message || err);
    process.exit(1);
  });
}
