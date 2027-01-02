import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Binding, TaskEntry } from './tasks.ts';

export type Instruction = {
  job_id: string;
  expected_turn: number;
  instruction_id: string;
  action: 'answer' | 'steer' | 'stop';
  text?: string;
  question_id?: string;
  after?: string;
};
type Target = Omit<Binding, 'brief'>;
type Command = Target & Pick<Instruction, 'instruction_id' | 'action' | 'text' | 'question_id'>;
type Decision = {
  status: string;
  instruction_id?: string;
  order?: number;
  action?: string;
  question_id?: string;
};
export type Submission = { view: Decision; command?: Command };
const question = z.strictObject({ question_id: z.uuid(), text: z.string().regex(/\S/) });

function command({ job, thread, turn, launch }: Target, input: Instruction): Command {
  const { instruction_id, action, text, question_id } = input;
  return {
    job,
    thread,
    turn,
    launch,
    instruction_id,
    action,
    ...(text === undefined ? {} : { text }),
    ...(question_id ? { question_id } : {}),
  };
}

function disposition(id: string, request: Instruction, status: string, order: number): Decision {
  return {
    instruction_id: id,
    action: request.action,
    status,
    order,
    ...(request.question_id ? { question_id: request.question_id } : {}),
  };
}

// Each transition runs in the ledger transaction that also appends its thread event.
export class Directions {
  private db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS task_questions(
        job TEXT NOT NULL REFERENCES task_jobs(job), question TEXT NOT NULL, body TEXT NOT NULL,
        expires INTEGER NOT NULL, state TEXT NOT NULL, PRIMARY KEY(job,question));
      CREATE UNIQUE INDEX IF NOT EXISTS open_question ON task_questions(job) WHERE state='open';
      CREATE TABLE IF NOT EXISTS task_directions(
        scope TEXT NOT NULL, instruction TEXT NOT NULL, job TEXT NOT NULL REFERENCES task_jobs(job),
        action TEXT NOT NULL, request TEXT NOT NULL, status TEXT NOT NULL, ordinal INTEGER,
        PRIMARY KEY(scope,instruction), UNIQUE(job,ordinal));`);
  }

  summary(job: string) {
    const q = this.db
      .prepare("SELECT question,body,expires FROM task_questions WHERE job=? AND state='open'")
      .get(job);
    const directions = this.db
      .prepare(
        `SELECT instruction,action,status,ordinal,json_extract(request,'$.question_id') AS question
      FROM task_directions WHERE job=? AND ordinal IS NOT NULL ORDER BY ordinal`,
      )
      .all(job)
      .map((row) => ({
        instruction_id: String(row.instruction),
        action: String(row.action),
        status: String(row.status),
        order: Number(row.ordinal),
        ...(row.question ? { question_id: String(row.question) } : {}),
      }));
    return {
      ...(q
        ? {
            question: {
              question_id: String(q.question),
              text: JSON.parse(String(q.body)) as string,
              expires_at: Number(q.expires),
            },
          }
        : {}),
      ...(directions.length ? { directions } : {}),
    };
  }

  ask(job: string, data: unknown, expires: number) {
    const q = question.parse(data);
    if (
      !this.db
        .prepare("UPDATE jobs SET status='waiting' WHERE id=? AND status='running' AND held=1")
        .run(job).changes
    )
      throw Error('Question outside active job');
    this.db
      .prepare("INSERT INTO task_questions VALUES (?,?,?,?,'open')")
      .run(job, q.question_id, JSON.stringify(q.text), expires);
    return { ...q, expires_at: expires };
  }

  private decide(target: Target, state: string, input: Instruction, deadline: number) {
    if (target.turn !== input.expected_turn) return 'stale';
    const { job } = target;
    if (input.action === 'answer') {
      const q = this.db
        .prepare('SELECT state, expires FROM task_questions WHERE job=? AND question=?')
        .get(job, input.question_id!);
      if (!q) return 'stale';
      if (q.state === 'expired' || (q.state === 'open' && Date.now() >= Number(q.expires)))
        return 'expired';
      if (q.state === 'answered') return 'conflict';
      if (state !== 'waiting' || q.state !== 'open') return 'too_late';
    }
    if (state !== 'running' && state !== 'waiting') return 'too_late';
    if (Date.now() >= deadline) return 'expired';
    if (input.action === 'steer') {
      const previous = this.db
        .prepare(
          `SELECT instruction,status FROM task_directions
        WHERE job=? AND action='steer' AND ordinal IS NOT NULL ORDER BY ordinal DESC LIMIT 1`,
        )
        .get(job);
      if (previous?.instruction !== input.after || (previous && previous.status !== 'observed'))
        return 'conflict';
    }
    return 'submitted';
  }

  submit(
    scope: string,
    target: Target,
    state: string,
    input: Instruction,
    deadline: number,
  ): Submission {
    const { job } = target;
    const { instruction_id: id, action } = input;
    const prior = this.db
      .prepare('SELECT request,status,ordinal FROM task_directions WHERE scope=? AND instruction=?')
      .get(scope, id);
    if (prior) {
      if (!isDeepStrictEqual(JSON.parse(String(prior.request)), input))
        return { view: { status: 'conflict' } };
      return {
        view:
          prior.ordinal === null
            ? { status: String(prior.status) }
            : disposition(id, input, String(prior.status), Number(prior.ordinal)),
      };
    }
    const status = this.decide(target, state, input, deadline);
    const order =
      status === 'submitted'
        ? Number(
            this.db
              .prepare('SELECT coalesce(max(ordinal),0)+1 AS n FROM task_directions WHERE job=?')
              .get(job)!.n,
          )
        : null;
    this.db
      .prepare('INSERT INTO task_directions VALUES (?,?,?,?,?,?,?)')
      .run(scope, id, job, action, JSON.stringify(input), status, order);
    if (order === null) return { view: { status } };
    if (action === 'answer') {
      this.db
        .prepare("UPDATE task_questions SET state='answered' WHERE job=? AND question=?")
        .run(job, input.question_id!);
      this.db.prepare("UPDATE jobs SET status='running' WHERE id=?").run(job);
    }
    return { view: disposition(id, input, status, order), command: command(target, input) };
  }

  observe(entry: TaskEntry) {
    const { stage, ...observed } = entry.data as Command & { stage: string };
    if (
      (stage !== 'queued' && stage !== 'observed') ||
      typeof observed.instruction_id !== 'string' ||
      entry.origin !== (observed.action === 'stop' ? 'worker' : 'pi')
    )
      return false;
    const record = this.db
      .prepare(
        `SELECT request,status FROM task_directions
      WHERE job=? AND instruction=? AND ordinal IS NOT NULL`,
      )
      .get(entry.job, observed.instruction_id);
    if (
      !record ||
      !(record.status === 'submitted' || (record.status === 'queued' && stage === 'observed')) ||
      !isDeepStrictEqual(observed, command(entry, JSON.parse(String(record.request))))
    )
      return false;
    this.db
      .prepare('UPDATE task_directions SET status=? WHERE job=? AND instruction=?')
      .run(stage, entry.job, observed.instruction_id);
    return true;
  }

  closeQuestion(job: string, reason: string) {
    this.db
      .prepare("UPDATE task_questions SET state=? WHERE job=? AND state='open'")
      .run(reason === 'question_expired' ? 'expired' : 'closed', job);
  }
  finish(job: string) {
    this.closeQuestion(job, 'closed');
    this.db
      .prepare(
        "UPDATE task_directions SET status='undelivered' WHERE job=? AND status IN ('submitted','queued')",
      )
      .run(job);
  }
}
