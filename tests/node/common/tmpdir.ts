// Typed port of Node's test/common/tmpdir.js (v22.22.2), the parts the ported
// tests use: refresh, resolve and path. Left out: refresh(useSpawn) (`rm -rf`
// through child_process; no ported test asks for it), fileURL and
// hasEnoughSpace (unused), the isMainThread check before chdir (the ported
// tests never run in a worker) and the path setter (an ES module binding is
// read-only; no ported test sets it).
import fs from "native:fs";
import path from "native:path";
import process from "native:process";
import { console } from "native:console";
import "native:string";
import { testRoot, tmpdirPath } from "./index.ts";

function rmSync(pathname: string): void {
  fs.rmSync(pathname, { maxRetries: 3, recursive: true, force: true });
}

const tmpPath = path.resolve(tmpdirPath);

let firstRefresh = true;
export function refresh(): void {
  rmSync(tmpPath);
  fs.mkdirSync(tmpPath);

  if (firstRefresh) {
    firstRefresh = false;
    // Clean only when a test uses refresh. This allows for child processes to
    // use the tmpdir and only the parent will clean on exit.
    process.on("exit", (): void => {
      onexit();
    });
  }
}

function onexit(): void {
  // Change directory to avoid possible EBUSY
  process.chdir(testRoot);

  try {
    rmSync(tmpPath);
  } catch (e) {
    console.error("Can't clean tmpdir:", tmpPath);

    const files = fs.readdirSync(tmpPath);
    console.error("Files blocking:", files);

    if (files.some((f: string): boolean => f.startsWith(".nfs"))) {
      // Warn about NFS "silly rename"
      console.error("Note: \".nfs*\" might be files that were open and " +
                    "unlinked but not closed.");
      console.error("See http://nfs.sourceforge.net/#faq_d2 for details.");
    }

    console.error();
    throw e;
  }
}

export function resolve(...paths: string[]): string {
  return path.resolve(tmpPath, ...paths);
}

export { tmpPath as path };
