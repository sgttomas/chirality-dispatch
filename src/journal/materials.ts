import { checkMaterials } from '../brief/materials.ts';
import type { Binding, TaskEntry } from './tasks.ts';

export function materialRecord(task: Binding, events: TaskEntry[]) {
  for (const e of events)
    if (
      e.job !== task.job ||
      e.turn !== task.turn ||
      e.launch !== task.launch ||
      e.thread !== task.thread
    )
      throw Error('Mismatched material evidence');
  const record = checkMaterials(task.brief, events);
  return {
    ...record,
    readings: record.readings.map((read) => ({ ...read, job_id: task.job, turn: task.turn })),
  };
}
export type Reading = ReturnType<typeof materialRecord>['readings'][number];
