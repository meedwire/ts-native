// The connections between the processes of one app, in the computers. Only the same program, opened by the same person, gets to the other end of one.
import type { Events, Line } from "./channel-types.ts";

function missing(): never { throw new Error("native-background: a channel between processes is of macOS and Windows"); }
/** Lets the other processes find this one, or not any more. */
export function listen(_on: boolean): void { missing(); }
/** The connections that others made to this process, each one looked at and greeted with one byte. */
export function arrived(): Line[] { return missing(); }
/** The processes that listen, by their number, without this one. */
export function present(): number[] { return missing(); }
/** A connection to one of them. Its first byte says that it looked at us: then it is time to look at it, and to write. */
export function reach(_process: number): Line | undefined { return missing(); }
/** What happens to the connections, and that somebody calls. */
export const events: Events = { happens: missing, poke: missing, pause: missing };
export function atEnd(_run: () => void): void { missing(); }
