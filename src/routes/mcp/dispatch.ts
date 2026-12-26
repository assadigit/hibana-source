// src/routes/mcp/dispatch.ts — MCP Phase 4: the tool dispatcher + the write
// tools + the approval queue (spec §5.4/§7.5/§8.2).
//
// ONE dispatcher serves every caller: the /mcp endpoint (tools/call), the
// Approval inbox's Approve action (re-running a stored proposal after a LIVE
// permission + version re-check), and the Settings dry-run test. Write tools
// whose grant is in approval mode never touch data — they store a pending
// change (mcp_pending_changes) and answer pending_approval; the approver
// re-dispatches with approved=true.
//
// Every write tool: authorize() first (the live matrix), expected_updated_at
// concurrency (§8.4), dry_run (§8.1), idempotency_key on creates, and the same
// domain cores the web UI uses (writes.ts).

import type { Config } from '../../types'
import type { McpArea, McpAuth } from '../../services/mcp/types'
import { authorize, anyHardDelete, anySoftDelete } from '../../services/mcp/engine'
import { mcpEnabled } from '../../services/mcp/grants'
import { uuid } from '../../lib/ids'
import { McpToolError, PLAIN_ERRORS } from './tools'
import { recallIdempotent, rememberIdempotent } from './idempotency'
import type { StatusAction } from './writes'
import {
  addHurdleCore,
  addProgressNoteCore,
  applyStatusActionCore,
  completeTodoCore,
  createTodoCore,
  createProjectAtStage,
  deleteProjectCore,
  deleteTaskCore,
  deleteTodoCore,
  deleteNoteCore,
  deleteIdeaCore,
  moveTaskCore,
  setHurdleStatusCore,
  updateProjectFieldsCore,
  updateTodoCore,
} from './writes'
import { scopedProject, scopedTask, encodeCursor } from './reads'
import {
  checkVersionRequired,
  createIdeaCore,
  createNoteCore,
  folderIdByName,
  readNote,
  scopedIdea,
  updateIdeaCore,
  updateNoteCore,
} from './areas'
import { updateDevTaskCore, type UpdateDevTaskBody } from '../devboard/tasks'
import { runHardDeleteTool } from './harddelete'
import { stickyTools, folderTools } from './sticky'
import { beforeJournalSnapshot, journalOutcome } from './journal'

export interface DispatchOut {
  result: Record<string, unknown>
  summary: string
  audit: { result: 'ok' | 'denied' | 'pending' | 'error'; summary: string; targetType?: string; targetId?: string; targetTitle?: string; projectId?: string | null }
  pendingId?: string
  /** v2 (§11): set when this outcome must NOT journal — an idempotent replay
   *  (the FIRST run already journaled) or a self-journaled tool (hard delete
   *  writes its row inside the delete transaction). */
  journalSkip?: boolean
  journalSelf?: boolean
  /** Extra data merged into the journal row's after_json (add_hurdle's ids). */
  journalNote?: Record<string, unknown> | null
}

export interface DispatchOpts {
  /** Set by the Approval inbox: apply directly (permissions still re-checked live). */
  approved?: boolean
}

const PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000

export interface WriteTool {
  name: string
  area: 'projects' | 'tasks' | 'todo' | 'notes' | 'ideas' | 'sticky'
  /** v2 (§10): soft_delete = delete_item (V8: ALWAYS pends for approval, even
   *  on direct-mode grants); hard_delete = hard_delete_item (V8: immediate on
   *  any grant mode — arrives Phase 2 with the tool). */
  kind: 'write' | 'soft_delete' | 'hard_delete' | 'status_change'
  /** v2 (§11): the JOURNAL kind for write tools — create/update/move. Tools that
   *  are reads wearing write clothes (list_todos, get_change_status) leave this
   *  undefined and never journal. The delete/status kinds come from `kind`. */
  journalKind?: 'create' | 'update' | 'move'
  /** The target's project id when the tool names one (scope check). */
  projectOf: (a: Record<string, unknown>) => string | null | undefined
  /** For task-addressed tools: resolve the target's project scope-safely BEFORE
   *  the gate (an out-of-scope task must answer NOT_FOUND, not FORBIDDEN_AREA). */
  resolveProject?: (cfg: Config, auth: McpAuth, a: Record<string, unknown>) => Promise<string | null>
  /** The target's TITLE for pending-approval items and audit rows (§7.5 wants
   *  "Move task 'Fix login' from X to Y" — the title rides the proposal). */
  titleOf?: (cfg: Config, auth: McpAuth, a: Record<string, unknown>) => Promise<string | undefined>
  targetOf: (a: Record<string, unknown>) => { type: string; id?: string; title?: string }
  summaryOf: (a: Record<string, unknown>) => string
  run: (cfg: Config, auth: McpAuth, a: Record<string, unknown>) => Promise<DispatchOut>
}

/** The target's current version (updated_at) at proposal time — powers the §7.5
 *  stale-target conflict at approve time even when the agent omitted
 *  expected_updated_at (the E2E round caught approvals applying over a task the
 *  owner had moved in the meantime). Null when the target has no version row. */
async function targetVersionAt(cfg: Config, tool: WriteTool, args: Record<string, unknown>): Promise<string | null> {
  try {
    const byType: Record<string, string> = {
      task: 'SELECT updated_at FROM dev_tasks WHERE id = ?',
      project: 'SELECT updated_at FROM projects WHERE id = ?',
      todo: 'SELECT updated_at FROM sadhana_tasks WHERE id = ?',
      note: 'SELECT updated_at FROM vault_notes WHERE id = ?',
      // v2 §11: the widened delete grammar — idea (the projects row) and sticky.
      idea: 'SELECT updated_at FROM projects WHERE id = ?',
      sticky: 'SELECT updated_at FROM quick_notes WHERE id = ?',
    }
    const t = tool.targetOf(args)
    const idOf = str(args.task_id) ?? str(args.project_id) ?? str(args.todo_id) ?? str(args.note_id) ?? str(args.idea_id) ?? t.id
    if (!t.type || !byType[t.type] || !idOf) return null
    const rows = await cfg.db.query<{ updated_at: string }>(byType[t.type], [idOf])
    return rows[0]?.updated_at ?? null
  } catch {
    return null
  }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined)

async function ownedProjectOr404(cfg: Config, auth: McpAuth, projectId: string) {
  const p = await scopedProject(cfg.db, auth.grant, auth.grant.userId, projectId)
  if (!p) throw new McpToolError('NOT_FOUND', 'Not found.')
  return p
}

/** The projects-area write tools (§8.2). */
/** The add_progress_note tool (§8.2 — the end-of-session tool). */
function noteTools(): WriteTool[] {
  return [
    {
      name: 'create_project',
      area: 'projects',
      kind: 'write',
      journalKind: 'create',
      projectOf: () => null, // creating — there is no target project yet
      targetOf: (a) => ({ type: 'project', title: str(a.title) }),
      summaryOf: (a) => `Create a project "${(str(a.title) ?? '').slice(0, 40)}"`,
      run: async (cfg, auth, a) => {
        const title = str(a.title)
        if (!title?.trim()) throw new McpToolError('VALIDATION', 'title is required.')
        // §8.2: a project-limited token can never widen its own scope by creating.
        if (auth.grant.scope !== 'all') throw new McpToolError('FORBIDDEN_AREA', 'This token is limited to selected projects and cannot create new ones.')
        const key = str(a.idempotency_key)
        if (key) {
          const memo = await recallIdempotent(cfg.db, auth.grant.userId, key)
          if (memo) return { result: memo, summary: 'Returned the earlier result (same idempotency key).', audit: { result: 'ok', summary: 'idempotent replay of create_project' }, journalSkip: true }
        }
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'create the project', status: 'planning' }, summary: 'Dry-run: the project would be created.', audit: { result: 'ok', summary: 'dry-run create project', targetType: 'project' } }
        const id = await createProjectAtStage(cfg, auth.grant.userId, title, str(a.description) ?? '', 'planning')
        const out = { ok: true, id, status: 'planning' } as Record<string, unknown>
        if (key) await rememberIdempotent(cfg.db, auth.grant.userId, key, out)
        return { result: out, summary: `Project "${title.slice(0, 40)}" created.`, audit: { result: 'ok', summary: `created project "${title.slice(0, 40)}"`, targetType: 'project', targetId: id, targetTitle: title.slice(0, 80) } }
      },
    },
    {
      name: 'add_progress_note',
      area: 'projects',
      kind: 'write',
      journalKind: 'update',
      projectOf: (a) => str(a.project_id),
      targetOf: (a) => ({ type: 'project', id: str(a.project_id) }),
      summaryOf: () => 'Add a progress note',
      run: async (cfg, auth, a) => {
        const note = str(a.note)
        const p = await ownedProjectOr404(cfg, auth, str(a.project_id) ?? '')
        if (note === undefined) throw new McpToolError('VALIDATION', 'note is required.')
        const expected = str(a.expected_updated_at)
        if (expected !== undefined && expected !== p.updated_at) throw new McpToolError('CONFLICT', 'The project changed since you last read it — read it again and retry.', { current_updated_at: p.updated_at })
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'add a dated progress note and pin it as the latest' }, summary: 'Dry-run: the note would be saved.', audit: { result: 'ok', summary: 'dry-run progress note', targetType: 'project', targetId: p.id, targetTitle: p.title, projectId: p.id } }
        await addProgressNoteCore(cfg, p, note.slice(0, 5000), bool(a.pin_as_latest) !== false, auth.grant.name)
        return { result: { ok: true, project_id: p.id }, summary: `Progress note saved on "${p.title}".`, audit: { result: 'ok', summary: `progress note on "${p.title}"`, targetType: 'project', targetId: p.id, targetTitle: p.title, projectId: p.id } }
      },
    },
  ]
}

/** The hurdles tools (§8.2). */
function hurdleTools(): WriteTool[] {
  return [
    {
      name: 'add_hurdle',
      area: 'projects',
      kind: 'write',
      journalKind: 'create',
      projectOf: (a) => str(a.project_id),
      targetOf: () => ({ type: 'hurdle' }), // the hurdle ids exist only after the run (they ride the journal note)
      summaryOf: () => 'Add hurdles',
      run: async (cfg, auth, a) => {
        const text = str(a.text)
        const p = await ownedProjectOr404(cfg, auth, str(a.project_id) ?? '')
        if (!text?.trim()) throw new McpToolError('VALIDATION', 'text is required.')
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'add hurdle(s)', lines: text.split(/\r?\n+/).filter((l) => l.trim()).length }, summary: 'Dry-run: the hurdle(s) would be added.', audit: { result: 'ok', summary: 'dry-run add hurdle', targetType: 'hurdle', projectId: p.id } }
        const ids = await addHurdleCore(cfg, p, text)
        return { result: { ok: true, id: ids[0], count: ids.length }, summary: `${ids.length} hurdle(s) added to "${p.title}".`, audit: { result: 'ok', summary: `hurdle added to "${p.title}"`, targetType: 'hurdle', targetId: ids[0], projectId: p.id }, journalNote: { ids } }
      },
    },
    {
      name: 'resolve_hurdle',
      area: 'projects',
      kind: 'write',
      journalKind: 'update',
      projectOf: () => undefined,
      targetOf: (a) => ({ type: 'hurdle', id: str(a.hurdle_id) }),
      summaryOf: (a) => `Set a hurdle ${str(a.status) === 'solved' ? 'solved' : 'open'}`,
      run: async (cfg, auth, a) => {
        const hurdleId = str(a.hurdle_id)
        const status = str(a.status)
        if (!hurdleId || (status !== 'solved' && status !== 'open')) throw new McpToolError('VALIDATION', 'hurdle_id and status (open|solved) are required.')
        if (bool(a.dry_run)) return { result: { dry_run: true, would: `set the hurdle ${status}` }, summary: `Dry-run: the hurdle would be set ${status}.`, audit: { result: 'ok', summary: `dry-run hurdle ${status}`, targetType: 'hurdle', targetId: hurdleId } }
        const hit = await setHurdleStatusCore(cfg, auth.grant.userId, hurdleId, status)
        if (!hit) throw new McpToolError('NOT_FOUND', 'Not found.')
        return { result: { ok: true, hurdle_id: hurdleId, status } as Record<string, unknown>, summary: `Hurdle set ${status}.`, audit: { result: 'ok', summary: `hurdle set ${status}`, targetType: 'hurdle', targetId: hurdleId, projectId: hit.projectId } }
      },
    },
  ]
}

/** The project field + status tools (§8.2/S3). */
function projectFieldTools(): WriteTool[] {
  return [
    {
      name: 'update_project',
      area: 'projects',
      kind: 'write',
      journalKind: 'update',
      projectOf: (a) => str(a.project_id),
      targetOf: (a) => ({ type: 'project', id: str(a.project_id) }),
      summaryOf: () => 'Update a project',
      run: async (cfg, auth, a) => {
        const p = await ownedProjectOr404(cfg, auth, str(a.project_id) ?? '')
        const title = str(a.title)
        const description = str(a.description)
        if (title === undefined && description === undefined) throw new McpToolError('VALIDATION', 'Nothing to update — title or description required.')
        if (title !== undefined && !title.trim()) throw new McpToolError('VALIDATION', 'The title cannot be empty.')
        const expected = str(a.expected_updated_at)
        if (expected !== undefined && expected !== p.updated_at) throw new McpToolError('CONFLICT', 'The project changed since you last read it — read it again and retry.', { current_updated_at: p.updated_at })
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'update the project fields', fields: { title: title !== undefined, description: description !== undefined } }, summary: 'Dry-run: the project would be updated.', audit: { result: 'ok', summary: 'dry-run project update', targetType: 'project', targetId: p.id, projectId: p.id } }
        await updateProjectFieldsCore(cfg, p, { title: title?.slice(0, 200), description: description?.slice(0, 2000) })
        return { result: { ok: true, project_id: p.id }, summary: `Project "${title ?? p.title}" updated.`, audit: { result: 'ok', summary: `updated project "${p.title}"`, targetType: 'project', targetId: p.id, targetTitle: p.title, projectId: p.id } }
      },
    },
    {
      name: 'set_project_status',
      area: 'projects',
      kind: 'status_change',
      projectOf: (a) => str(a.project_id),
      targetOf: (a) => ({ type: 'project', id: str(a.project_id) }),
      summaryOf: (a) => `Change a project's status (${str(a.action) ?? ''})`,
      run: async (cfg, auth, a) => {
        // The status tool may address ARCHIVED rows (unarchive) — scopedProject
        // hides archived_state='offline' from every read, so resolve with an
        // archived-INCLUSIVE variant here (the E2E round caught unarchive
        // answering NOT_FOUND on its own target).
        const pid = str(a.project_id) ?? ''
        const scope = auth.grant.scope === 'all' ? '' : ` AND p.id IN (${[...auth.grant.projectIds].map(() => '?').join(',')})`
        const scopeParams = auth.grant.scope === 'all' ? [] : [...auth.grant.projectIds]
        const rows = await cfg.db.query<Parameters<typeof applyStatusActionCore>[1]>(
          `SELECT p.* FROM projects p WHERE p.user_id = ? AND p.deleted_at IS NULL${scope} AND p.id = ? LIMIT 1`,
          [auth.grant.userId, ...scopeParams, pid],
        )
        if (!rows.length) throw new McpToolError('NOT_FOUND', 'Not found.')
        const p = rows[0]
        const action = str(a.action)
        const status = str(a.status)
        const STAGES = ['planning', 'queued', 'developing', 'awaiting_dev', 'operational', 'archived'] as const
        const REVIVE = ['planning', 'queued', 'developing', 'operational'] as const
        const stages: readonly string[] = STAGES
        const reviveStages: readonly string[] = REVIVE
        if (action !== 'set' && action !== 'revive' && action !== 'archive' && action !== 'unarchive') {
          throw new McpToolError('VALIDATION', 'action must be set, revive, archive or unarchive (with status for set/revive).')
        }
        if ((action === 'set' && !stages.includes(status ?? '')) || (action === 'revive' && !reviveStages.includes(status ?? ''))) {
          throw new McpToolError('VALIDATION', `status must be one of ${(action === 'revive' ? reviveStages : stages).join(', ')}.`)
        }
        const stage = status as 'planning' | 'queued' | 'developing' | 'operational' | 'archived'
        const parsed: StatusAction =
          action === 'set' ? { kind: 'set', status: stage as 'planning' | 'queued' | 'developing' | 'awaiting_dev' | 'operational' | 'archived' }
          : action === 'revive' ? { kind: 'revive', status: stage as 'planning' | 'queued' | 'developing' | 'operational' }
          : { kind: action }
        const toStatus = parsed.kind === 'set' || parsed.kind === 'revive' ? parsed.status : null
        if (bool(a.dry_run)) return { result: { dry_run: true, would: `${action} the project` }, summary: `Dry-run: the project would be ${toStatus ? `set to ${toStatus}` : action + 'd'}.`, audit: { result: 'ok', summary: `dry-run ${action}`, targetType: 'project', targetId: p.id, projectId: p.id } }
        await applyStatusActionCore(cfg, p, parsed, auth.grant.name)
        return { result: { ok: true, project_id: p.id, action, status: toStatus }, summary: `Project "${p.title}" → ${toStatus ?? action}.`, audit: { result: 'ok', summary: `${action} project "${p.title}"${toStatus ? ` → ${toStatus}` : ''}`, targetType: 'project', targetId: p.id, targetTitle: p.title, projectId: p.id } }
      },
    },
  ]
}


/** The tasks-area write tools (§8.2/§8.3). */
/** The task creation tool (§8.2). */
function taskCreateTools(): WriteTool[] {
  return [
    {
      name: 'create_task',
      area: 'tasks',
      kind: 'write',
      journalKind: 'create',
      projectOf: (a) => str(a.project_id),
      targetOf: (a) => ({ type: 'task', title: str(a.title) }),
      summaryOf: (a) => `Create a task "${(str(a.title) ?? '').slice(0, 40)}"`,
      run: async (cfg, auth, a) => {
        const projectId = str(a.project_id)
        const title = str(a.title)
        if (!projectId || !title?.trim()) throw new McpToolError('VALIDATION', 'project_id and title are required.')
        const p = await ownedProjectOr404(cfg, auth, projectId)
        const key = str(a.idempotency_key)
        if (key) {
          const memo = await recallIdempotent(cfg.db, auth.grant.userId, key)
          if (memo) return { result: memo, summary: 'Returned the earlier result (same idempotency key).', audit: { result: 'ok', summary: 'idempotent replay of create_task' }, journalSkip: true }
        }
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'create the task', column: str(a.column) ?? 'idea' }, summary: 'Dry-run: the task would be created.', audit: { result: 'ok', summary: 'dry-run create task', targetType: 'task', projectId: p.id } }
        const { createDevTaskCore } = await import('../devboard/tasks')
        const rawCol = str(a.column)?.trim().toLowerCase()
        const colOk = rawCol == null || ['idea', 'bug', 'planned', 'in_progress', 'done'].includes(rawCol)
        if (!colOk) throw new McpToolError('VALIDATION', `Unknown column "${str(a.column)}". Valid columns: idea, bug, planned, in_progress, done.`)
        const res = await createDevTaskCore(cfg, auth.grant.userId, p, {
          title: title.slice(0, 100_000),
          status: (rawCol as UpdateDevTaskBody['status']) ?? 'idea',
          priority: (str(a.priority) as UpdateDevTaskBody['priority']) ?? 'medium',
        } as never, 'en')
        if (!res.ok) throw new McpToolError(res.code === 'sprint_completed' ? 'VALIDATION' : 'VALIDATION', 'The task could not be created.')
        const out = { ok: true, id: res.id, project_id: p.id } as Record<string, unknown>
        if (key) await rememberIdempotent(cfg.db, auth.grant.userId, key, out)
        return { result: out, summary: `Task "${title.slice(0, 40)}" created.`, audit: { result: 'ok', summary: `created task "${title.slice(0, 40)}"`, targetType: 'task', targetId: res.id, targetTitle: title.slice(0, 80), projectId: p.id } }
      },
    },
  ]
}

/** The task update tool (§8.2). */
function updateTaskTool(): WriteTool[] {
  return [
    {
      name: 'update_task',
      area: 'tasks',
      kind: 'write',
      journalKind: 'update',
      titleOf: async (cfg, auth, a) => (await scopedTask(cfg.db, auth.grant, auth.grant.userId, str(a.task_id) ?? ''))?.title,
      projectOf: () => undefined,
      resolveProject: async (cfg, auth, a) => (await scopedTask(cfg.db, auth.grant, auth.grant.userId, str(a.task_id) ?? ''))?.project_id ?? null,
      targetOf: (a) => ({ type: 'task', id: str(a.task_id) }),
      summaryOf: () => 'Update a task',
      run: async (cfg, auth, a) => {
        const taskId = str(a.task_id)
        if (!taskId) throw new McpToolError('VALIDATION', 'task_id is required.')
        const task = await scopedTask(cfg.db, auth.grant, auth.grant.userId, taskId)
        if (!task) throw new McpToolError('NOT_FOUND', 'Not found.')
        const expected = str(a.expected_updated_at)
        if (expected !== undefined && expected !== (task.updated_at ?? task.created_at)) throw new McpToolError('CONFLICT', 'The task changed since you last read it — read it again and retry.', { current_updated_at: task.updated_at ?? task.created_at })
        const body: Partial<UpdateDevTaskBody> = {}
        const title = str(a.title)
        const priority = str(a.priority)
        if (title !== undefined) body.title = title.slice(0, 100_000)
        if (priority !== undefined) body.priority = priority as UpdateDevTaskBody['priority']
        if (!Object.keys(body).length) throw new McpToolError('VALIDATION', 'Nothing to update — title or priority required.')
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'update the task', fields: Object.keys(body) }, summary: 'Dry-run: the task would be updated.', audit: { result: 'ok', summary: 'dry-run task update', targetType: 'task', targetId: task.id, projectId: task.project_id } }
        const raw = await scopedRawTask(cfg, taskId, auth.grant.userId)
        await updateDevTaskCore(cfg, auth.grant.userId, raw, body as UpdateDevTaskBody, 'en')
        return { result: { ok: true, task_id: task.id }, summary: `Task "${task.title.slice(0, 40)}" updated.`, audit: { result: 'ok', summary: `updated task "${task.title.slice(0, 40)}"`, targetType: 'task', targetId: task.id, targetTitle: task.title.slice(0, 80), projectId: task.project_id } }
      },
    },
  ]
}

/** The move + complete tools (§8.2/§8.3 — the Kanban milestone). */
function moveTaskTools(): WriteTool[] {
  return [
    {
      name: 'move_task',
      area: 'tasks',
      kind: 'write',
      journalKind: 'move',
      projectOf: () => undefined,
      resolveProject: async (cfg, auth, a) => (await scopedTask(cfg.db, auth.grant, auth.grant.userId, str(a.task_id) ?? ''))?.project_id ?? null,
      titleOf: async (cfg, auth, a) => (await scopedTask(cfg.db, auth.grant, auth.grant.userId, str(a.task_id) ?? ''))?.title,
      targetOf: (a) => ({ type: 'task', id: str(a.task_id) }),
      summaryOf: (a) => `Move a task to ${str(a.to_column) ?? '?'}`,
      run: async (cfg, auth, a) => {
        const out = await moveTaskCore(cfg, auth.grant.userId, undefined, {
          task_id: str(a.task_id) ?? '',
          to_column: str(a.to_column) ?? '',
          position: typeof a.position === 'number' ? a.position : undefined,
          expected_updated_at: str(a.expected_updated_at),
          dry_run: bool(a.dry_run) === true,
        })
        if (!out.moved) return { result: { dry_run: true, would: `move the task to ${str(a.to_column)}`, task: { id: out.task.id, title: out.task.title, column: out.task.status } }, summary: `Dry-run: the task would move to ${str(a.to_column)}.`, audit: { result: 'ok', summary: `dry-run move to ${str(a.to_column)}`, targetType: 'task', targetId: out.task.id, projectId: out.task.project_id } }
        return { result: { ok: true, task_id: out.task.id, column: str(a.to_column) }, summary: `Task moved to ${str(a.to_column)}.`, audit: { result: 'ok', summary: `moved task "${out.task.title.slice(0, 40)}" to ${str(a.to_column)}`, targetType: 'task', targetId: out.task.id, targetTitle: out.task.title.slice(0, 80), projectId: out.task.project_id } }
      },
    },
    {
      name: 'complete_task',
      area: 'tasks',
      kind: 'write',
      journalKind: 'move',
      titleOf: async (cfg, auth, a) => (await scopedTask(cfg.db, auth.grant, auth.grant.userId, str(a.task_id) ?? ''))?.title,
      projectOf: () => undefined,
      resolveProject: async (cfg, auth, a) => (await scopedTask(cfg.db, auth.grant, auth.grant.userId, str(a.task_id) ?? ''))?.project_id ?? null,
      targetOf: (a) => ({ type: 'task', id: str(a.task_id) }),
      summaryOf: () => 'Complete a task',
      run: async (cfg, auth, a) => {
        const taskId = str(a.task_id)
        if (!taskId) throw new McpToolError('VALIDATION', 'task_id is required.')
        const task = await scopedTask(cfg.db, auth.grant, auth.grant.userId, taskId)
        if (!task) throw new McpToolError('NOT_FOUND', 'Not found.')
        const out = await moveTaskCore(cfg, auth.grant.userId, undefined, {
          task_id: taskId,
          to_column: 'done',
          expected_updated_at: str(a.expected_updated_at),
          dry_run: bool(a.dry_run) === true,
        })
        if (!out.moved) return { result: { dry_run: true, would: 'move the task to done (Implemented)', task: { id: task.id, title: task.title, column: task.column } }, summary: 'Dry-run: the task would be completed.', audit: { result: 'ok', summary: 'dry-run complete task', targetType: 'task', targetId: task.id, projectId: task.project_id } }
        return { result: { ok: true, task_id: task.id, column: 'done' }, summary: `Task "${task.title.slice(0, 40)}" completed.`, audit: { result: 'ok', summary: `completed task "${task.title.slice(0, 40)}"`, targetType: 'task', targetId: task.id, targetTitle: task.title.slice(0, 80), projectId: task.project_id } }
      },
    },
  ]
}



/** The to-do-area write tools (§8.2). */
/** The to-do list + create tools (§8.2). */
function todoCreateTools(): WriteTool[] {
  return [
    {
      name: 'create_todo',
      area: 'todo',
      kind: 'write',
      journalKind: 'create',
      projectOf: () => null,
      targetOf: (a) => ({ type: 'todo', title: str(a.title) }),
      summaryOf: (a) => `Add a to-do "${(str(a.title) ?? '').slice(0, 40)}"`,
      run: async (cfg, auth, a) => {
        const title = str(a.title)
        if (!title?.trim()) throw new McpToolError('VALIDATION', 'title is required.')
        const quadrant = typeof a.quadrant === 'number' ? Math.min(Math.max(a.quadrant | 0, 1), 4) : 1
        const due = str(a.due_date)
        const key = str(a.idempotency_key)
        if (key) {
          const memo = await recallIdempotent(cfg.db, auth.grant.userId, key)
          if (memo) return { result: memo, summary: 'Returned the earlier result (same idempotency key).', audit: { result: 'ok', summary: 'idempotent replay of create_todo' }, journalSkip: true }
        }
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'add the to-do', quadrant }, summary: 'Dry-run: the to-do would be added.', audit: { result: 'ok', summary: 'dry-run create todo', targetType: 'todo' } }
        const id = await createTodoCore(cfg, auth.grant.userId, title, quadrant, due ?? null)
        const out = { ok: true, id } as Record<string, unknown>
        if (key) await rememberIdempotent(cfg.db, auth.grant.userId, key, out)
        return { result: out, summary: `To-do "${title.slice(0, 40)}" added.`, audit: { result: 'ok', summary: `created to-do "${title.slice(0, 40)}"`, targetType: 'todo', targetId: id, targetTitle: title.slice(0, 80) } }
      },
    },
    {
      name: 'update_todo',
      area: 'todo',
      kind: 'write',
      journalKind: 'update',
      projectOf: () => null,
      targetOf: (a) => ({ type: 'todo', id: str(a.todo_id) }),
      summaryOf: () => 'Update a to-do',
      run: async (cfg, auth, a) => {
        const todoId = str(a.todo_id)
        if (!todoId) throw new McpToolError('VALIDATION', 'todo_id is required.')
        const title = str(a.title)
        const due = str(a.due_date)
        if (title === undefined && due === undefined) throw new McpToolError('VALIDATION', 'Nothing to update — title or due_date required.')
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'update the to-do' }, summary: 'Dry-run: the to-do would be updated.', audit: { result: 'ok', summary: 'dry-run todo update', targetType: 'todo', targetId: todoId } }
        await updateTodoCore(cfg, auth.grant.userId, todoId, { title: title?.slice(0, 500), due_date: due })
        return { result: { ok: true, todo_id: todoId }, summary: 'To-do updated.', audit: { result: 'ok', summary: 'updated a to-do', targetType: 'todo', targetId: todoId } }
      },
    },
  ]
}

/** The to-do update/complete tools (§8.2). */
function todoModifyTools(): WriteTool[] {
  return [
    {
      name: 'complete_todo',
      area: 'todo',
      kind: 'write',
      journalKind: 'update',
      projectOf: () => null,
      targetOf: (a) => ({ type: 'todo', id: str(a.todo_id) }),
      summaryOf: () => 'Complete a to-do',
      run: async (cfg, auth, a) => {
        const todoId = str(a.todo_id)
        if (!todoId) throw new McpToolError('VALIDATION', 'todo_id is required.')
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'mark the to-do done' }, summary: 'Dry-run: the to-do would be completed.', audit: { result: 'ok', summary: 'dry-run complete todo', targetType: 'todo', targetId: todoId } }
        await completeTodoCore(cfg, auth.grant.userId, todoId, true)
        return { result: { ok: true, todo_id: todoId, done: true }, summary: 'To-do completed.', audit: { result: 'ok', summary: 'completed a to-do', targetType: 'todo', targetId: todoId } }
      },
    },
    {
      name: 'list_todos',
      area: 'todo',
      kind: 'write', // listed under the todo write tool family but it is a READ — the gate treats write-kind as read+; see gate below
      projectOf: () => null,
      targetOf: () => ({ type: 'todo' }),
      summaryOf: () => 'List to-dos',
      run: async (cfg, auth, a) => {
        const { listTodos } = await import('./writes')
        const limit = typeof a.limit === 'number' ? a.limit : 25
        const rows = await listTodos(cfg.db, auth.grant.userId, { done: bool(a.done), limit, cursor: str(a.cursor) })
        return { result: { count: rows.length, next_cursor: rows.length === limit ? encodeCursor(rows[rows.length - 1]) : null, todos: rows }, summary: `${rows.length} to-do(s).`, audit: { result: 'ok', summary: `listed ${rows.length} to-dos`, targetType: 'todo' } }
      },
    },
  ]
}


/** The delete tool (D8 + S4, RECON §4.3: the app's own lifecycle mechanisms;
 *  v2 §11: the SOFT path — per V8 it ALWAYS pends for the owner's approval,
 *  even on direct-mode grants; approve routes to the module trash exactly as
 *  v1 did, reject changes nothing). */
/** delete_item's flow (§11/V8): the soft path per type — every branch the module's
 *  own delete core. The sticky branch (V7) rides the shared deleteStickyCore. */
async function runDeleteItem(cfg: Config, auth: McpAuth, a: Record<string, unknown>): Promise<DispatchOut> {
  const type = str(a.type)
  const id = str(a.id)
  if (!type || !id) throw new McpToolError('VALIDATION', 'type (project|task|todo|note|idea|sticky) and id are required.')
  if (type === 'hurdle' || type === 'link') {
    throw new McpToolError('VALIDATION', `Deleting ${type}s through AI access is not supported — ask the owner.`)
  }
  if (type !== 'project' && type !== 'task' && type !== 'todo' && type !== 'note' && type !== 'idea' && type !== 'sticky') throw new McpToolError('VALIDATION', 'type must be project, task, todo, note, idea or sticky.')
  if (bool(a.dry_run)) return { result: { dry_run: true, would: `delete the ${type} (to trash/archive, never straight out of existence)` }, summary: `Dry-run: the ${type} would be deleted.`, audit: { result: 'ok', summary: `dry-run delete ${type}`, targetType: type, targetId: id } }
  if (type === 'project') {
    const p = await ownedProjectOr404(cfg, auth, id)
    const out = await deleteProjectCore(cfg, p)
    return { result: { ok: true, went_to: out.went_to, restore: out.restore_hint, project_id: p.id }, summary: `Project "${p.title}" deleted — ${out.went_to}.`, audit: { result: 'ok', summary: `deleted project "${p.title}" (to ${out.went_to})`, targetType: 'project', targetId: p.id, targetTitle: p.title, projectId: p.id } }
  }
  if (type === 'task') {
    const task = await scopedTask(cfg.db, auth.grant, auth.grant.userId, id)
    if (!task) throw new McpToolError('NOT_FOUND', 'Not found.')
    const raw = await scopedRawTask(cfg, id, auth.grant.userId)
    const out = await deleteTaskCore(cfg, raw)
    return { result: { ok: true, went_to: out.went_to, restore: out.restore_hint, task_id: id }, summary: `Task "${task.title.slice(0, 40)}" archived.`, audit: { result: 'ok', summary: `archived task "${task.title.slice(0, 40)}"`, targetType: 'task', targetId: id, targetTitle: task.title.slice(0, 80), projectId: task.project_id } }
  }
  if (type === 'note') {
    const out = await deleteNoteCore(cfg, auth.grant.userId, id)
    return { result: { ok: true, went_to: out.went_to, restore: out.restore_hint, note_id: id }, summary: 'Note deleted — trash.', audit: { result: 'ok', summary: 'deleted a note (to trash)', targetType: 'note', targetId: id } }
  }
  if (type === 'idea') {
    const out = await deleteIdeaCore(cfg, auth.grant.userId, id)
    return { result: { ok: true, went_to: out.went_to, restore: out.restore_hint, idea_id: id }, summary: 'Idea deleted — trash.', audit: { result: 'ok', summary: 'deleted an idea (to trash)', targetType: 'idea', targetId: id } }
  }
  if (type === 'sticky') {
    const { deleteStickyCore, readSticky } = await import('../quicknotes-cores')
    const n = await readSticky(cfg.db, auth.grant.userId, id)
    if (!n) throw new McpToolError('NOT_FOUND', 'Not found.')
    const ok = await deleteStickyCore(cfg, auth.grant.userId, id)
    if (!ok) throw new McpToolError('NOT_FOUND', 'Not found.')
    return { result: { ok: true, went_to: 'trash', restore: 'The quick-notebook trash (7 days).', note_id: id }, summary: `Sticky note "${(n.title || n.content).slice(0, 40)}" deleted — trash.`, audit: { result: 'ok', summary: 'deleted a sticky note (to trash)', targetType: 'sticky', targetId: id, targetTitle: (n.title || n.content).slice(0, 80) } }
  }
  const out = await deleteTodoCore(cfg, auth.grant.userId, id)
  return { result: { ok: true, went_to: out.went_to, restore: out.restore_hint, todo_id: id }, summary: 'To-do deleted — trash.', audit: { result: 'ok', summary: 'deleted a to-do (to trash)', targetType: 'todo', targetId: id } }
}

function deleteWriteTool(): WriteTool {
  return {
    name: 'delete_item',
    area: 'projects', // the per-type override lives in dispatchTool (task → 'tasks', todo → 'todo', …)
    kind: 'soft_delete',
    projectOf: () => null,
    // The scope target resolves per type BEFORE the gate: a project delete's
    // target IS the project; a task delete's is the task's project (resolved
    // scope-safely — an out-of-scope task must answer NOT_FOUND, never leak);
    // a to-do/note/idea/sticky is a global-area target (null — the todo AREA grant decides).
    resolveProject: async (cfg, auth, a) => {
      const type = str(a.type)
      const id = str(a.id) ?? ''
      if (type === 'project') return id
      if (type === 'task') return (await scopedTask(cfg.db, auth.grant, auth.grant.userId, id))?.project_id ?? null
      return null // todo/note/idea/sticky: global-area targets — the AREA grant decides
    },
    targetOf: (a) => ({ type: str(a.type) ?? '', id: str(a.id) }),
    summaryOf: (a) => `Delete a ${str(a.type) ?? 'item'}`,
    run: runDeleteItem,
  }
}

/** The hard-delete tool (V8): immediate on ANY grant mode — the verb checkbox is
 *  the trust grant; the tx-journaled full-row snapshot is the 7-day recovery. The
 *  delete + journal ride hardDeleteCore's ONE transaction (harddelete.ts). */
function hardDeleteTool(): WriteTool {
  return {
    name: 'hard_delete_item',
    area: 'tasks', // routed per type in dispatchTool (§7.3: task→tasks, todo, note→notes, idea→ideas, sticky)
    kind: 'hard_delete',
    projectOf: () => null,
    resolveProject: async (cfg, auth, a) => {
      if (str(a.type) !== 'task') return null
      return (await scopedTask(cfg.db, auth.grant, auth.grant.userId, str(a.id) ?? ''))?.project_id ?? null
    },
    targetOf: (a) => ({ type: str(a.type) ?? '', id: str(a.id) }),
    summaryOf: (a) => `Hard-delete a ${str(a.type) ?? 'item'}`,
    run: async (cfg, auth, a) => runHardDeleteTool(cfg, auth, a),
  }
}

/** The approvals-mode companion (§8.2): only for approval-mode tokens. */
function changeStatusTool(): WriteTool {
  return {
    name: 'get_change_status',
    area: 'projects',
    kind: 'write', // visibility rides the approvals flag, not an area level
    projectOf: () => null,
    targetOf: (a) => ({ type: 'change', id: str(a.change_id) }),
    summaryOf: () => 'Check a pending change',
    run: async (cfg, auth, a) => {
      const changeId = str(a.change_id)
      if (!changeId) throw new McpToolError('VALIDATION', 'change_id is required.')
      const rows = await cfg.db.query<{ status: string; decided_at: string | null; expires_at: string; tool: string; summary: string }>(
        'SELECT status, decided_at, expires_at, tool, summary FROM mcp_pending_changes WHERE id = ? AND user_id = ?',
        [changeId, auth.grant.userId],
      )
      if (!rows.length) throw new McpToolError('NOT_FOUND', 'Not found.')
      const r = rows[0]
      return {
        result: { change_id: changeId, status: r.status, tool: r.tool, summary: r.summary, decided_at: r.decided_at, expires_at: r.expires_at },
        summary: `Change ${r.status}.`,
        audit: { result: 'ok', summary: `checked change ${changeId.slice(0, 8)} (${r.status})` },
      }
    },
  }
}

async function scopedRawTask(cfg: Config, taskId: string, userId: string) {
  const rows = await cfg.db.query<Parameters<typeof updateDevTaskCore>[2]>('SELECT * FROM dev_tasks WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE user_id = ?)', [taskId, userId])
  if (!rows.length) throw new McpToolError('NOT_FOUND', 'Not found.')
  return rows[0]
}

/** The Phase 5 note write tools (vault). */
function noteAreaWriteTools(): WriteTool[] {
  return [
    {
      name: 'create_note',
      area: 'notes',
      kind: 'write',
      journalKind: 'create',
      projectOf: () => null,
      targetOf: (a) => ({ type: 'note', title: str(a.title) }),
      summaryOf: (a) => `Create a note "${(str(a.title) ?? '').slice(0, 40)}"`,
      run: async (cfg, auth, a) => {
        const title = str(a.title)
        if (title === undefined) throw new McpToolError('VALIDATION', 'title is required.')
        const key = str(a.idempotency_key)
        if (key) {
          const memo = await recallIdempotent(cfg.db, auth.grant.userId, key)
          if (memo) return { result: memo, summary: 'Returned the earlier result (same idempotency key).', audit: { result: 'ok', summary: 'idempotent replay of create_note' }, journalSkip: true }
        }
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'create the note' }, summary: 'Dry-run: the note would be created.', audit: { result: 'ok', summary: 'dry-run create note', targetType: 'note' } }
        const id = await createNoteCore(cfg, auth.grant.userId, title, str(a.content) ?? '', str(a.tags) ?? '')
        const out = { ok: true, id } as Record<string, unknown>
        if (key) await rememberIdempotent(cfg.db, auth.grant.userId, key, out)
        return { result: out, summary: `Note "${title.slice(0, 40)}" created.`, audit: { result: 'ok', summary: `created note "${title.slice(0, 40)}"`, targetType: 'note', targetId: id, targetTitle: title.slice(0, 80) } }
      },
    },
    {
      name: 'update_note',
      area: 'notes',
      kind: 'write',
      journalKind: 'update',
      projectOf: () => null,
      targetOf: (a) => ({ type: 'note', id: str(a.note_id) }),
      summaryOf: () => 'Update a note',
      run: async (cfg, auth, a) => {
        const noteId = str(a.note_id)
        if (!noteId) throw new McpToolError('VALIDATION', 'note_id is required.')
        const n = await readNote(cfg.db, auth.grant.userId, noteId)
        if (!n) throw new McpToolError('NOT_FOUND', 'Not found.')
        // §8.2: notes are the concurrent-edit hotspot — the version check is REQUIRED.
        checkVersionRequired(str(a.expected_updated_at), n.updated_at, 'update_note')
        const title = str(a.title)
        const content = str(a.content)
        const tags = str(a.tags)
        if (title === undefined && content === undefined && tags === undefined) throw new McpToolError('VALIDATION', 'Nothing to update — title, content or tags required.')
        if (bool(a.dry_run)) return { result: { dry_run: true, would: `update the note (${str(a.mode) === 'append' ? 'append' : 'replace'})`, fields: { title: title !== undefined, content: content !== undefined, tags: tags !== undefined } }, summary: 'Dry-run: the note would be updated.', audit: { result: 'ok', summary: 'dry-run note update', targetType: 'note', targetId: n.id } }
        const updated = await updateNoteCore(cfg, auth.grant.userId, noteId, { title, content, tags, mode: str(a.mode) === 'append' ? 'append' : 'replace' })
        return { result: { ok: true, note_id: noteId, updated_at: updated?.updated_at }, summary: `Note "${(title ?? n.title).slice(0, 40)}" updated.`, audit: { result: 'ok', summary: `updated note "${n.title.slice(0, 40)}"`, targetType: 'note', targetId: n.id, targetTitle: n.title.slice(0, 80) } }
      },
    },
  ]
}

/** The Phase 5 idea write tools (sparks). */
function ideaAreaWriteTools(): WriteTool[] {
  return [
    {
      name: 'create_idea',
      area: 'ideas',
      kind: 'write',
      journalKind: 'create',
      projectOf: () => null,
      targetOf: (a) => ({ type: 'idea', title: str(a.title) }),
      summaryOf: (a) => `Capture an idea "${(str(a.title) ?? '').slice(0, 40)}"`,
      run: async (cfg, auth, a) => {
        const title = str(a.title)
        if (!title?.trim()) throw new McpToolError('VALIDATION', 'title is required.')
        const key = str(a.idempotency_key)
        if (key) {
          const memo = await recallIdempotent(cfg.db, auth.grant.userId, key)
          if (memo) return { result: memo, summary: 'Returned the earlier result (same idempotency key).', audit: { result: 'ok', summary: 'idempotent replay of create_idea' }, journalSkip: true }
        }
        let folderId: string | null = null
        const folderName = str(a.folder)
        if (folderName?.trim()) folderId = await folderIdByName(cfg.db, auth.grant.userId, folderName) // unknown → root (the app's own grammar)
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'capture the idea', folder: folderId ? folderName : null }, summary: 'Dry-run: the idea would be captured.', audit: { result: 'ok', summary: 'dry-run create idea', targetType: 'idea' } }
        // The memo (above) is this tool's idempotency mechanism; the core's
        // caller-chosen-id replay grammar stays available for future use.
        const out = await createIdeaCore(cfg, auth.grant.userId, title, str(a.description) ?? '', folderId)
        if (key) await rememberIdempotent(cfg.db, auth.grant.userId, key, { ok: true, id: out.id, duplicate: out.duplicate ?? false })
        return { result: { ok: true, id: out.id }, summary: `Idea "${title.slice(0, 40)}" captured.`, audit: { result: 'ok', summary: `captured idea "${title.slice(0, 40)}"`, targetType: 'idea', targetId: out.id, targetTitle: title.slice(0, 80) } }
      },
    },
    {
      name: 'update_idea',
      area: 'ideas',
      kind: 'write',
      journalKind: 'update',
      projectOf: () => null,
      targetOf: (a) => ({ type: 'idea', id: str(a.idea_id) }),
      summaryOf: () => 'Update an idea',
      run: async (cfg, auth, a) => {
        const ideaId = str(a.idea_id)
        if (!ideaId) throw new McpToolError('VALIDATION', 'idea_id is required.')
        const idea = await scopedIdea(cfg.db, auth.grant.userId, ideaId)
        if (!idea) throw new McpToolError('NOT_FOUND', 'Not found.')
        const title = str(a.title)
        const description = str(a.description)
        if (title === undefined && description === undefined) throw new McpToolError('VALIDATION', 'Nothing to update — title or description required.')
        const expected = str(a.expected_updated_at)
        if (expected !== undefined && expected !== idea.updated_at) throw new McpToolError('CONFLICT', 'The idea changed since you last read it — read it again and retry.', { current_updated_at: idea.updated_at })
        if (bool(a.dry_run)) return { result: { dry_run: true, would: 'update the idea', fields: { title: title !== undefined, description: description !== undefined } }, summary: 'Dry-run: the idea would be updated.', audit: { result: 'ok', summary: 'dry-run idea update', targetType: 'idea', targetId: idea.id } }
        const ok = await updateIdeaCore(cfg, auth.grant.userId, ideaId, { title, description })
        if (!ok) throw new McpToolError('NOT_FOUND', 'Not found.')
        return { result: { ok: true, idea_id: ideaId }, summary: `Idea "${(title ?? idea.title).slice(0, 40)}" updated.`, audit: { result: 'ok', summary: `updated idea "${idea.title.slice(0, 40)}"`, targetType: 'idea', targetId: idea.id, targetTitle: idea.title.slice(0, 80) } }
      },
    },
  ]
}

const ALL_WRITE_TOOLS: WriteTool[] = [...noteTools(), ...hurdleTools(), ...projectFieldTools(), ...taskCreateTools(), ...updateTaskTool(), ...moveTaskTools(), ...todoCreateTools(), ...todoModifyTools(), ...noteAreaWriteTools(), ...ideaAreaWriteTools(), ...stickyTools(), ...folderTools(), deleteWriteTool(), hardDeleteTool(), changeStatusTool()]

export function writeToolNames(): string[] {
  return ALL_WRITE_TOOLS.map((t) => t.name)
}

export function writeToolOf(name: string): WriteTool | undefined {
  return ALL_WRITE_TOOLS.find((t) => t.name === name)
}

/**
 * THE dispatcher (spec §9 + §5.4): gate → (approval queue | run). Every write
 * tool call — from /mcp or from the Approval inbox — goes through here.
 * v2 §11: every MUTATING run is JOURNALED here (one place): the pre-run snapshot
 * feeds the before_json, the post-run re-read feeds the diff + after_version,
 * and approval-applied writes journal at APPLY time (the approve path re-dispatches
 * through here with approved=true). hard_delete_item self-journals inside its own
 * delete transaction (V8) and is skipped via out.journalSelf.
 */
const DELETE_TYPE_AREA: Record<string, McpArea> = { project: 'projects', task: 'tasks', todo: 'todo', note: 'notes', idea: 'ideas', sticky: 'sticky' }

export async function dispatchTool(cfg: Config, auth: McpAuth, name: string, args: Record<string, unknown>, opts: DispatchOpts = {}): Promise<DispatchOut> {
  const tool = writeToolOf(name)
  if (!tool) throw new McpToolError('VALIDATION', `Unknown tool "${name}".`)
  const enabled = await mcpEnabled(cfg.db, auth.grant.userId)
  // list_todos is a read wearing the todo family's clothes — gate it as a read.
  const actionKind = tool.name === 'list_todos' ? 'read' : tool.name === 'get_change_status' ? 'read' : tool.kind
  const targetProject = tool.resolveProject ? await tool.resolveProject(cfg, auth, args) : (tool.projectOf(args) ?? null)
  // get_change_status rides NO area (§8.2/§12: it exists for approval-mode tokens
  // AND for any grant holding a delete verb — direct grants now produce pending
  // soft deletes under V8, so their agents need the queue too) — liveness +
  // switch only.
  // delete_item / hard_delete_item route their AREA per target type (§7.3: the
  // verb matrix is per-area — a TASK delete checks the tasks area's verb, a
  // todo delete the todo area, …) so a todo-only grant can trash its to-dos
  // and never touch a project, and a tasks-only grant archives its tasks
  // without any projects grant. The folder tools route per their args.area
  // (V11: notes|ideas — one write verb on EITHER side lists them).
  const area = tool.name === 'get_change_status'
    ? null
    : tool.name === 'delete_item' || tool.name === 'hard_delete_item'
      ? (DELETE_TYPE_AREA[str(args.type) ?? ''] ?? tool.area)
      : tool.name === 'create_folder' || tool.name === 'rename_folder'
        ? (str(args.area) === 'ideas' ? 'ideas' : 'notes')
        : tool.area
  const verdict = area === null
    ? (enabled && auth.userActive
        ? (tool.name === 'get_change_status' && auth.grant.approval !== 'approval' && !anySoftDelete(auth.grant) && !anyHardDelete(auth.grant)
            // §12: get_change_status exists for "Needs approval" tokens AND any
            // grant holding a delete verb — a grant with neither has no queue to
            // ask about, so it is refused even if it names the tool by hand
            // (tools/list never shows it).
            ? { ok: false as const, code: 'FORBIDDEN_AREA' as never }
            : { ok: true as const, needsApproval: false })
        : { ok: false as const, code: (enabled ? 'UNAUTHENTICATED' : 'MCP_DISABLED') as never })
    : authorize(auth.grant, enabled, auth.userActive, { kind: actionKind, area }, { projectId: targetProject }, new Date())
  if (!verdict.ok) {
    const message = PLAIN_ERRORS[verdict.code] ?? 'Not allowed for this token.'
    return { result: { code: verdict.code, message }, summary: message, audit: { result: 'denied', summary: `${verdict.code} (${tool.area}/${tool.kind})` } }
  }
  // §7.7 check 6 + §8.1: a dry-run NEVER queues — it validates permission and
  // input and reports what would happen (including "would be sent to approval"
  // for approval-mode grants) without changing any data, pending rows included.
  const isDryRun = bool(args.dry_run) === true
  if (verdict.needsApproval && !opts.approved && !isDryRun) {
    // The approval queue (§5.4): store the proposal, answer pending_approval.
    // before_version: the agent's expected_updated_at, or the target's CURRENT
    // version captured server-side (§7.5 stale-target detection without
    // relying on the agent remembering to send one).
    const id = uuid()
    const now = new Date()
    const target = tool.targetOf(args)
    const [version, title] = await Promise.all([
      str(args.expected_updated_at) ? Promise.resolve(str(args.expected_updated_at)) : targetVersionAt(cfg, tool, args),
      tool.titleOf ? tool.titleOf(cfg, auth, args) : Promise.resolve(undefined),
    ])
    await cfg.db.execute(
      `INSERT INTO mcp_pending_changes (id, user_id, grant_id, tool, target_type, target_id, target_title, project_id, proposed_json, before_version, summary, status, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [id, auth.grant.userId, auth.grant.id, name, target.type, target.id ?? '', title ?? target.title ?? '', targetProject, JSON.stringify(args).slice(0, 20_000), version, tool.summaryOf(args).slice(0, 300), now.toISOString(), new Date(now.getTime() + PENDING_TTL_MS).toISOString()],
    )
    return {
      result: { status: 'pending_approval', change_id: id, message: 'This change waits for the owner\'s approval.' },
      summary: 'Queued for approval.',
      audit: { result: 'pending', summary: `queued ${name} for approval`, targetType: target.type, targetId: target.id },
      pendingId: id,
    }
  }
  // v2 §11 — the journal's pre-run snapshot (creates have no target id yet; hard
  // delete snapshots inside its own transaction; dry-runs journal nothing).
  const beforeSnap = isDryRun ? undefined : await beforeJournalSnapshot(cfg.db, tool, args, area, auth.grant.userId)
  const out = await tool.run(cfg, auth, args)
  if (isDryRun && verdict.needsApproval) {
    out.result.would_be_sent_to_approval = true
    out.summary = `${out.summary} A real change would wait for the owner's approval.`
  }
  if (beforeSnap !== undefined) {
    await journalOutcome(cfg, auth, { tool, toolName: name, args, out, area, beforeSnap })
  }
  return out
}
