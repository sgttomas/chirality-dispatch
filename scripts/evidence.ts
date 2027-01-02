// Local operator command. No project data or model text over MCP.
import { join } from 'node:path';
import { database, stateDir } from '../src/config.ts';
import { EvidenceReader } from '../src/journal/evidence.ts';

const reader = new EvidenceReader(database);
try {
  const id = process.argv[3];
  if (!id) console.table(reader.recent());
  else {
    const { binding, report } = reader.read(id);
    const session =
      binding === undefined
        ? 'none'
        : binding === null
          ? 'uncertain'
          : (await import('../src/pi/session.ts')).inspectEvidenceSession(binding.scope, {
              ...binding,
              sessionDir: join(stateDir, 'sessions', binding.thread),
            });
    console.log(JSON.stringify({ ...report, session }, null, 2));
    if (report.recordMatches === false) process.exitCode = 1;
  }
} finally {
  reader.close();
}
