// Linux: $XDG_DATA_HOME/<id>, or ~/.local/share/<id> when it is not set. A program has no bundle to take an id from.
import "native:string";
import { process } from "native:process";
import { foldersUnder } from "./files-posix.ts";
import { checkName, noId } from "./folder-name.ts";

export { atEnd, fileAt } from "./files-posix.ts";

// The XDG rule: what is empty or not from the root does not count.
function dataHome(): string {
  const chosen = process.env.XDG_DATA_HOME;
  if (chosen !== undefined && chosen.startsWith("/")) return chosen;
  const home = process.env.HOME;
  if (home === undefined || !home.startsWith("/")) throw new Error("native-app: this system says no HOME, where the data of the app goes");
  return home + "/.local/share";
}

export function privateFolder(id: string | undefined): string {
  const name = checkName(id ?? noId(), "an app id");
  // The folders above may not be there yet: each one is made from the root.
  return foldersUnder("", (dataHome() + "/" + name).slice(1));
}
