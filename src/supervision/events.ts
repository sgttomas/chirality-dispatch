import type { TaskEvent, TaskLaunch } from '../pi/protocol.ts';

export function taskEvents(input: TaskLaunch, forward: (event: TaskEvent) => void) {
  let sequence = 0,
    verified = false;
  let starts = 0;
  let replies = 0;
  let valid = true;
  const responses: string[] = [];
  // Header receipts can identify work still streaming. Release also needs
  // the corresponding assistant replies, checked separately below.
  function matching(ids: string[] | undefined) {
    return (
      verified &&
      valid &&
      starts === responses.length &&
      ids?.length === starts &&
      responses.every((id, i) => id === ids[i])
    );
  }
  return {
    accept(e: TaskEvent) {
      if (
        e.thread !== input.thread ||
        e.job !== input.job ||
        e.turn !== input.turn ||
        e.launch !== input.launch ||
        e.sequence !== sequence + 1
      )
        throw Error('Unattributed event');
      if (e.kind === 'session') {
        if (
          sequence !== 0 ||
          e.data.session !== input.thread ||
          e.data.model !== input.model ||
          e.data.effort !== input.brief.effort ||
          e.data.provider !== 'local' ||
          e.data.providerRetries !== 0 ||
          e.data.agentRetry !== false ||
          e.data.compaction !== false
        )
          throw Error('Unexpected worker session');
        verified = true;
      } else if (!verified && e.kind !== 'error') throw Error('Unverified worker');
      if (e.kind === 'message' && e.data.role === 'assistant') replies++;
      if (e.kind === 'attempt') {
        if (e.data.phase === 'start') {
          valid &&= responses.length === starts && e.data.attempt === starts + 1;
          starts++;
        } else {
          valid &&= e.data.attempt === starts && responses.length === starts - 1;
          responses.push(e.data.requestId?.toLowerCase() ?? '');
        }
      }
      sequence++;
      forward(e);
    },
    matching,
    attributed(ids: string[] | undefined) {
      return starts === replies && matching(ids);
    },
  };
}
