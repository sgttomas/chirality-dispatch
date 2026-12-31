// Local operator command. No project data or model text over MCP.
import { DatabaseSync } from 'node:sqlite';
import { database } from '../src/config.ts';
import { verify } from '../src/register.ts';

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
    const verified = typeof row.answer === 'string' ? verify(row.answer, packet) : null;
    const matches =
      row.status === 'completed' ? verified !== null && JSON.stringify(verified) === row.findings : null;
    console.log(
      JSON.stringify(
        {
          id: row.id,
          evidence: row.evidence_id,
          status: row.status,
          held: row.held,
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
