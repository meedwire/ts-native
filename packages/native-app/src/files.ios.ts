// iOS: Library/Application Support of the folder that the system gives to each app, which goes to its backup. It needs no name of the app.
import { NSHomeDirectory } from "apple:Foundation";
import { foldersUnder } from "./files-posix.ts";

export { atEnd, fileAt } from "./files-posix.ts";

export function privateFolder(_id: string | undefined): string { return foldersUnder(NSHomeDirectory(), "Library/Application Support"); }
