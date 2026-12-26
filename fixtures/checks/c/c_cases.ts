// The cases of `c_call.ts` and `c_call_android.ts`: what goes in and comes out of each kind of C, and what is refused.
import "native:string";
import { mem } from "native:mem";
import { ENOENT } from "c:errno.h";
import { O_CREAT, O_RDWR } from "c:fcntl.h";
import { INT_MIN } from "c:limits.h";
import { hypot, sqrtf } from "c:math.h";
import { abs, free, malloc, setenv, strtol, strtoul, unsetenv } from "c:stdlib.h";
import { strcmp, strlen, strncmp } from "c:string.h";
import { stat } from "c:sys/stat.h";
import { access, close, dup, F_OK, getpid, getppid } from "c:unistd.h";
import { crc32, zlibVersion } from "c:zlib.h";

function check(what: string, ok: boolean): void { if (!ok) throw new Error(what); }
function said(work: () => void): string {
  try { work(); } catch (error) { return error instanceof Error ? error.name + ": " + error.message : "?"; }
  return "nothing";
}

export function all(): void {
  check("no argument", getpid() > 1 && getppid() > 0 && getpid() === getpid());
  check("whole", abs(-5) === 5 && abs(INT_MIN + 1) === 2147483647);
  check("real", hypot(3, 4) === 5 && sqrtf(2.25) === 1.5);
  check("64 bits", strtol("-9007199254740991", null, 10) === -9007199254740991 && strtoul("4294967296", null, 10) === 4294967296);
  check("too large for a number", said(() => { strtol("9007199254740993", null, 10); }) === "RangeError: c: strtol answered an integer that a number cannot hold");
  check("not a whole of C", said(() => { abs(2147483648); }) === "RangeError: c: 2147483648 is not a whole number from -2147483648 to 2147483647");
  check("a fraction", said(() => { abs(hypot(3, 4) / 2); }) === "RangeError: c: 2.5 is not a whole number from -2147483648 to 2147483647");
  check("not a size", said(() => { malloc(-1); }) === "RangeError: c: -1 is not a whole number from 0 to 9007199254740991");

  const accents = "ação " + String(getpid() > 0);
  check("text", strlen(accents) === 11 && strcmp("a", "b") < 0 && strncmp("abc", "abd", 2) === 0);
  check("text that C would cut", said(() => { strlen("a\0b"); }) === "TypeError: c: a text of C ends at the first zero, and this one has more after it");
  check("text that C answers", (zlibVersion() ?? "").startsWith("1."));
  check("answers an error", setenv("TS_NATIVE_C", accents, 1) === 0 && unsetenv("TS_NATIVE_C") === 0 && close(dup(1)) === 0 && close(-1) === -1);
  check("constants", ENOENT === 2 && F_OK === 0 && O_RDWR === 2 && O_CREAT > 0);
  check("a file", access("/", F_OK) === 0 && access("/nothing/here", F_OK) === -1);

  const room = malloc(512);
  if (room === null) throw new Error("no memory");
  mem.writeU32(room, 0, 0x64636261);
  check("memory", crc32(0, room, 4) === 0xed82cd11);
  check("a structure by its address", stat("/", room) === 0 && stat("/nothing/here", room) === -1);
  free(room);
  free(null);

  for (let turn = 0; turn < 100000; turn += 1) check("many", strlen(accents) === 11 && zlibVersion() !== null);
}
