// `value as T` of a value whose type promises nothing is refused: what `T` says of it was never checked (KNOWN_ISSUES §750).
import { console } from "native:console";

interface Row { name: string; size: number }

const size = (row: object): number => (row as Row).size;
const first = (row: object | null): string => (row as Row | null)?.name ?? "-";
const all = (rows: object[]): number => (rows as Row[]).length;

// These go on: a wider type, and what the checker already knows.
const wider = (row: Row): object => row as object;
const known = (row: object): string => "name" in row && typeof row.name === "string" ? row.name : "-";

console.log(size({ name: "a" }), first(null), all([]), typeof wider({ name: "a", size: 1 }), known({ name: "b" }));
