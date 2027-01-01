// A LaunchAgent of the app: launchd opens it, from the login on. The file of the agent is what says what is asked.
//
// launchctl runs by itself, in a shell that outlives this process: an app that is open does not wait for it, and one that the agent opened is
// ended by it, which it is about to do anyway.
import "native:string";
import { NSBundle, NSFileManager, NSHomeDirectory, NSString, NSTask, NSURL, NSUTF8StringEncoding } from "apple:Foundation";
import { foreign } from "native:ffi";
import type { u32 } from "native:ffi";

const user = foreign.lib("c").fn<() => u32>("getuid");
const CHANGE = `/bin/launchctl bootout "$1/$2" 2>/dev/null; [ ! -f "$3" ] || /bin/launchctl bootstrap "$1" "$3"`;

function escaped(text: string): string { return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"); }

/** An agent of the app, by what goes after its id. `rest` is what the file says besides what it runs. */
export interface Agent {
  text(rest: string): string;
  /** What the file has; `undefined` without one. */
  read(): string | undefined;
  /** Puts `text` in the place of the agent, or takes it out. */
  put(text: string | undefined): void;
}
export function agentOf(kind: string, argument: string): Agent {
  const { bundleIdentifier, executablePath } = NSBundle.mainBundle;
  if (bundleIdentifier === null || executablePath === null) throw new Error("native-background: macOS only opens an app, and this program is not in one");
  const label = bundleIdentifier + "." + kind, folder = NSHomeDirectory() + "/Library/LaunchAgents", path = folder + "/" + label + ".plist";
  return {
    text: (rest: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${escaped(label)}</string>
<key>AssociatedBundleIdentifiers</key><string>${escaped(bundleIdentifier)}</string>
<key>ProgramArguments</key><array><string>${escaped(executablePath)}</string><string>${argument}</string></array>
<key>AbandonProcessGroup</key><true/>
${rest}
</dict></plist>
`,
    read: (): string | undefined => NSFileManager.defaultManager.fileExistsAtPath(path) ? NSString.stringWithContentsOfFileEncoding(path, NSUTF8StringEncoding).substringFromIndex(0) : undefined,
    put: (text: string | undefined): void => {
      const files = NSFileManager.defaultManager;
      if (text === undefined) { if (files.fileExistsAtPath(path)) files.removeItemAtPath(path); }
      else {
        files.createDirectoryAtPathWithIntermediateDirectoriesAttributes(folder, true, null);
        NSString.stringWithString(text).writeToFileAtomicallyEncoding(path, true, NSUTF8StringEncoding);
      }
      const change = NSTask.new();
      change.executableURL = NSURL.fileURLWithPath("/bin/sh");
      change.arguments = ["-c", CHANGE, "sh", "gui/" + user(), label, path];
      change.launch();
    },
  };
}
