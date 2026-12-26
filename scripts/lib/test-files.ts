// Which command runs each test of the repository. `scripts/test.ts` runs what is of `test`; `scripts/check-structure.ts` refuses a test out of place.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
export type TestCommand = "test" | "test:ui" | "check:ui" | "check:compiler";

/** By the first that fits. */
const PLACES: { fits: RegExp; command: TestCommand }[] = [
  { fits: /^tests\/compiler\.test\.ts$/, command: "check:compiler" },
  { fits: /^packages\/ts-native\/src\//, command: "check:compiler" },
  { fits: /^packages\/ts-native-ui[\w-]*\/src\/.*\.native\.test\.tsx?$/, command: "check:ui" },
  { fits: /^packages\/ts-native-ui(-css|-engine|-gpu)?\/src\//, command: "test:ui" },
  { fits: /^packages\/ts-native-ui-test\/src\/(ruler|fixtures)\.test\.ts$/, command: "test:ui" },
  { fits: /^examples\/[^/]+\/tests\//, command: "test:ui" },
  { fits: /^packages\/[^/]+\/src\//, command: "test" },
  { fits: /^(scripts|benchmarks)\//, command: "test" },
];

/** The command of a test, or undefined: it is in a place where no command looks. */
export function commandOf(file: string): TestCommand | undefined { return PLACES.find((place) => place.fits.test(file))?.command; }

/** The files of git and the new ones it does not ignore, that are in the folder. */
export function repositoryFiles(): string[] {
  const { status, stdout, stderr } = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--deduplicate"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (status !== 0) throw new Error(stderr);
  const gone = new Set(spawnSync("git", ["ls-files", "--deleted"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout.split("\n"));
  return stdout.split("\n").filter((file) => file !== "" && !gone.has(file));
}

export function testFiles(files: string[]): string[] {
  return files.filter((file) => /\.test\.tsx?$/.test(file) && !file.startsWith("tests/node/") && !file.startsWith("fixtures/"));
}
