// Local operator command. No project data or model text over MCP.
import { DatabaseSync } from 'node:sqlite';
import { database } from '../src/config.ts';
import { checkTurn, publicCounts, acknowledged, type Turn } from '../src/review.ts';

const db = new DatabaseSync(database, { readOnly: true });
try {
  const id = process.argv[3];
  if (!id) {
    console.table(
      db
        .prepare('SELECT created,id,evidence_id,status,held FROM jobs ORDER BY rowid DESC LIMIT 20')
        .all(),
    );
  } else {
    const row = db.prepare('SELECT * FROM jobs WHERE id=? OR evidence_id=?').get(id, id);
    if (!row) throw Error('Unknown evidence or job');
    const events = db
      .prepare('SELECT seq,at,kind,detail FROM events WHERE job=? ORDER BY seq')
      .all(row.id!);
    const packet = JSON.parse(String(row.input)).records;
    const hasTurns = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='turns'")
      .get();
    const detail = hasTurns && db.prepare('SELECT data FROM turns WHERE job=?').get(row.id!);
    const turn: Turn | undefined = detail ? JSON.parse(String(detail.data)) : undefined;
    const marker = turn?.effect
      ? !!db.prepare('SELECT job FROM mock_register WHERE job=?').get(row.id!)
      : undefined;
    const counts =
      typeof row.answer === 'string' && !turn?.effect ? checkTurn(row.answer, turn, packet) : null;
    const verified = counts ? publicCounts(counts, turn?.focus) : null;
    const matches =
      row.status !== 'completed'
        ? null
        : turn?.effect
          ? marker === true && turn.effect === 'applied' && acknowledged(String(row.answer))
          : counts !== null && JSON.stringify(counts) === row.findings;
    console.log(
      JSON.stringify(
        {
          id: row.id,
          evidence: row.evidence_id,
          status: row.status,
          held: row.held,
          turn,
          marker,
          events,
          verified,
          recordMatches: matches,
        },
        null,
        2,
      ),
    );
    if (matches === false) process.exitCode = 1;
  }
} finally {
  db.close();
}
