import "native:string";

/** The folder of the files of the locks. A file stays there after its lock: who deleted it would give the lock twice, to who has the old file and to who makes the new one. */
export const LOCKS = "locks";
/** The name of a folder for a program that is not an app, which has no id: the locks are of its file. */
export function idOfProgram(program: string): string { return "native-background-" + program.slice(0, 32); }
