import { measurement } from '../inference/measurements.ts';
import type { TaskEvent, TaskLaunch } from '../pi/protocol.ts';

export function taskEvents(input: TaskLaunch, forward: (event: TaskEvent) => void) {
  let sequence = 0,
    verified = false;
  let starts = 0;
  let replies = 0;
  let requests = 0;
  let open = false;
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
      if (e.kind === 'measurement') {
        const data = measurement.parse(e.data);
        if (e.origin !== 'provider' || data.model !== input.model || data.invocation !== starts)
          throw Error('Unattributed measurement');
        if (data.phase === 'request') {
          if (open || data.attempt !== requests + 1) throw Error('Out of order request');
          requests++;
          open = true;
          // A retry missed by the payload hook rules out scoped release.
          // Neither counts nor timing can provide a missing receipt.
          if (requests !== starts) valid = false;
        } else if (data.phase === 'result') {
          if (!open || data.attempt !== requests) throw Error('Unpaired request result');
          if (data.status === 200 && (data.requestId ?? '') !== responses.at(-1))
            throw Error('Mismatched request receipt');
          open = false;
        }
      }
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
    interrupted() {
      if (!open) return;
      open = false;
      const { job, thread, turn, launch, model } = input;
      forward({
        job,
        thread,
        turn,
        launch,
        sequence: ++sequence,
        origin: 'provider',
        kind: 'measurement',
        data: { phase: 'gap', gap: 'missing_result', model, invocation: starts, attempt: requests },
      });
    },
    matching,
    attributed(ids: string[] | undefined) {
      return starts === replies && matching(ids);
    },
  };
}
