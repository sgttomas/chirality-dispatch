import { z } from 'zod';

export const priority = z.enum(['background', 'normal', 'urgent']);
export type Priority = z.infer<typeof priority>;
export const capacity = z.strictObject({
  workers: z.number().int().min(1).max(4),
  queue: z.number().int().min(0).max(128),
});
export type Capacity = z.infer<typeof capacity>;

export type Ticket = {
  id: string;
  scope: string;
  project: string;
  model: string;
  priority: Priority;
  age_at: number;
  last: number;
  dependent: boolean;
  ready: boolean;
};

export type Snapshot = Capacity & {
  ceiling: number;
  serial: number;
  active: readonly (string | null)[];
  waiting: readonly Ticket[];
};

function fits(snapshot: Snapshot, model: string) {
  return (
    snapshot.active.length + 1 <= Math.min(snapshot.workers, snapshot.ceiling) &&
    snapshot.active.every((held) => held === model)
  );
}

function rank(ticket: Ticket, serial: number) {
  return Math.min(
    2,
    priority.options.indexOf(ticket.priority) + Math.floor((serial - ticket.age_at) / 3),
  );
}

export function select(snapshot: Snapshot): Ticket | undefined {
  let next: Ticket | undefined;
  // The journal supplies insertion order, so a tie keeps the older ticket.
  for (const ticket of snapshot.waiting) {
    if (!ticket.ready || !fits(snapshot, ticket.model)) continue;
    if (
      !next ||
      ticket.last < next.last ||
      (ticket.last === next.last && rank(ticket, snapshot.serial) > rank(next, snapshot.serial))
    ) {
      next = ticket;
    }
  }
  return next;
}

export function decide(
  snapshot: Snapshot,
  request: { project: string; model: string; queue: boolean; dependent?: boolean },
): 'accepted' | 'queued' | 'busy' {
  if (!request.dependent && fits(snapshot, request.model) && !select(snapshot)) return 'accepted';
  const { waiting, workers, queue } = snapshot;
  if (waiting.length >= queue + workers) return 'busy';
  // A proof follow-up on an active parent requests its own dependent place.
  if (request.dependent) return 'queued';
  if (!request.queue || !queue) return 'busy';
  const ordinary = waiting.filter((ticket) => !ticket.dependent);
  const own = ordinary.filter((ticket) => ticket.project === request.project);
  return ordinary.length >= queue || own.length >= Math.ceil(queue / 2) ? 'busy' : 'queued';
}
