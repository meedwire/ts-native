// How often a computer has to open the app. The system opens it each so many seconds, and one that is opened before the hour finds nothing to do
// and leaves: so what is asked only changes when it is too late, or far too often.

/** A wake for less than this is not worth a process: who is open at the end of it waits. */
export const SHORTEST = 60;
/** What was to have run already is of a process that died, or waits for a network. */
const OVERDUE = 5 * 60;

/** What to ask now, in seconds, for the moment `at`, with `asked` in force. The same number is for nothing to change. */
export function secondsFor(at: number, now: number, asked: number | undefined): number {
  const seconds = at <= now ? OVERDUE : Math.max(SHORTEST, Math.ceil((at - now) / 1000));
  return asked !== undefined && asked <= seconds + SHORTEST && asked * 4 >= seconds ? asked : seconds;
}
