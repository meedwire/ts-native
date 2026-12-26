export default function* named(): Generator<string> { yield "n"; }
export function* two(): Generator<string> { yield "t"; yield "u"; }
export const evens = function* (to: number): Generator<number> { for (let at = 0; at <= to; at += 2) yield at; };
