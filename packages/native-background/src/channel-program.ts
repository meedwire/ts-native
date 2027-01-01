/** What says which program this is, the same in each process of it. */
export function ownProgram(): string { throw new Error("native-background: only macOS and Windows have more than one process of a program"); }
