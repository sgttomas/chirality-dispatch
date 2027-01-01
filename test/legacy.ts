import { createHash, randomUUID } from 'node:crypto';
import { cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const proofTools = [
  'answer_job',
  'cancel_job',
  'follow_up',
  'get_job',
  'steer_job',
  'submit_job',
];

export const full = { missing_basis: ['R2'], revision_conflicts: ['R3', 'R4'] };
export const narrowed = { missing_basis: ['R2'], revision_conflicts: [] };
export const rechecked = { missing_basis: ['R2'], revision_conflicts: ['R3'] };
export const saved = {
  scope: JSON.stringify(['alice', 'legacy']),
  order: { client_request_id: 'legacy-key', packet: 'demo-01', mode: 'inline' } as const,
  records: [
    { id: 'R1', required: 'A', received: 'A', basis: null },
    { id: 'R2', required: 'B', received: 'A', basis: 'D02' },
    { id: 'R3', required: 'C', received: 'C', basis: 'D03' },
    { id: 'R4', required: 'A', received: 'A', basis: null },
  ],
  answer: { missing_basis: ['R1', 'R4'], revision_conflicts: ['R2'] },
  counts: { missing_basis: 2, revision_conflicts: 1 },
};

// Keep the old schema independent of migrations, including the original single-slot constraint.
export function legacyDatabase(directory: string, interactiveSource?: string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, 'dispatch.sqlite');
  const db = new DatabaseSync(path);
  try {
    db.exec(`CREATE TABLE jobs(
      id TEXT PRIMARY KEY, scope TEXT NOT NULL, request_key TEXT NOT NULL, digest TEXT NOT NULL,
      evidence_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL, held INTEGER NOT NULL CHECK(held IN (0,1)),
      input TEXT NOT NULL, answer TEXT, reason TEXT, findings TEXT,
      created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(scope,request_key));
      CREATE UNIQUE INDEX one_active ON jobs(held) WHERE held=1;
      CREATE TABLE events(seq INTEGER PRIMARY KEY, job TEXT REFERENCES jobs(id),
        at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, kind TEXT NOT NULL, detail TEXT);`);
    if (interactiveSource) {
      db.prepare('ATTACH DATABASE ? AS original').run(join(interactiveSource, 'dispatch.sqlite'));
      db.exec(`CREATE TABLE turns(job TEXT PRIMARY KEY REFERENCES jobs(id),data TEXT NOT NULL);
        CREATE TABLE mock_register(job TEXT PRIMARY KEY REFERENCES jobs(id),applied TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        INSERT INTO jobs SELECT id,scope,request_key,digest,evidence_id,status,held,input,answer,reason,findings,created
          FROM original.jobs WHERE id IN (SELECT job FROM original.turns);
        INSERT INTO events SELECT seq,job,at,kind,detail FROM original.events WHERE job IN (SELECT id FROM main.jobs);
        INSERT INTO turns SELECT job,data FROM original.turns;
        INSERT INTO mock_register SELECT job,applied FROM original.mock_register;`);
      cpSync(join(interactiveSource, 'sessions'), join(directory, 'sessions'), { recursive: true });
    }
    const { order, records, scope, answer, counts } = saved;
    const job_id = randomUUID(),
      evidence_id = randomUUID();
    const digest = createHash('sha256')
      .update(JSON.stringify([order.packet, order.mode]))
      .digest('hex');
    const input = {
      order,
      role: 'Check this synthetic engineering register. Return only the requested JSON object. Never provide other data.',
      records,
      task:
        'Register ' +
        JSON.stringify(records) +
        '\nList every id whose basis is null under missing_basis. List every id whose received value differs from required under revision_conflicts. Return exactly two arrays of id strings in one JSON object with those keys. No markdown, explanation or other keys.',
    };
    db.prepare(
      "INSERT INTO jobs(id,scope,request_key,digest,evidence_id,status,held,input,answer,findings) VALUES (?,?,?,?,?,'completed',0,?,?,?)",
    ).run(
      job_id,
      scope,
      order.client_request_id,
      digest,
      evidence_id,
      JSON.stringify(input),
      JSON.stringify(answer),
      JSON.stringify(counts),
    );
    for (const kind of ['accepted', 'running', 'completed'])
      db.prepare('INSERT INTO events(job,kind) VALUES (?,?)').run(job_id, kind);
    return { path, job_id, evidence_id };
  } finally {
    db.close();
  }
}
