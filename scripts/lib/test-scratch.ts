// `bun test`: what a test puts in the temporary folder of the system goes in one of this run, that does not outlive it (cache-root.ts).
import { afterAll } from "bun:test";
import { removeScratch, scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const folder = scratchFolder("test");
process.env.TMPDIR = folder;
// Bun does not say `exit` to who listens when it ends the tests.
afterAll(() => { removeScratch(folder); });
