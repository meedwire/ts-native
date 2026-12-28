// macOS: ~/Library/Application Support/<id>, the id being the one of the bundle.
import { NSBundle, NSHomeDirectory } from "apple:Foundation";
import { foldersUnder } from "./files-posix.ts";
import { checkName, noId } from "./folder-name.ts";

export { atEnd, fileAt } from "./files-posix.ts";

export function privateFolder(id: string | undefined): string {
  const chosen = id ?? NSBundle.mainBundle.bundleIdentifier ?? noId();
  return foldersUnder(NSHomeDirectory(), "Library/Application Support/" + checkName(chosen, "an app id"));
}
