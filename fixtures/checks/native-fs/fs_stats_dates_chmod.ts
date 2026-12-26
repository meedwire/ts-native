// native:fs: Stats.atime/mtime/ctime/birthtime (Date objects, rounded from the *Ms
// numbers as Node does), chmodSync (number, octal string, constants) and the
// POSIX permission bits of fs.constants. Only relations are printed (no clock,
// uid or pid values), so the output is the same in Node. Compared with Node.
import fs from "native:fs";
import process from "native:process";
import { Date } from "native:date";
import { console } from "native:console";
import "native:string";

const file = "/tmp/ntsc-fs-stats-fixture-" + process.pid + ".txt";
fs.writeFileSync(file, "abc");

const st = fs.statSync(file);
console.log("mtime getTime " + typeof st.mtime.getTime());
console.log("atime getTime " + typeof st.atime.getTime());
console.log("ctime getTime " + typeof st.ctime.getTime());
console.log("birthtime getTime " + typeof st.birthtime.getTime());
console.log("mtime = round(mtimeMs) " + (st.mtime.getTime() === Math.round(st.mtimeMs)));
console.log("atime = round(atimeMs) " + (st.atime.getTime() === Math.round(st.atimeMs)));
console.log("ctime = round(ctimeMs) " + (st.ctime.getTime() === Math.round(st.ctimeMs)));
console.log("birthtime = round(birthtimeMs) " + (st.birthtime.getTime() === Math.round(st.birthtimeMs)));
console.log("same object each read " + (st.mtime === st.mtime));
console.log("mtime is recent " + (Math.abs(Date.now() - st.mtime.getTime()) < 60000));
console.log("birthtime near mtime " + (Math.abs(st.birthtime.getTime() - st.mtime.getTime()) < 5000));
console.log("lstat and fstat too " + typeof fs.lstatSync(file).mtime.getTime() + " " + typeof fs.fstatSync(fs.openSync(file, "r")).mtime.getTime());

console.log("uid is the process's " + (st.uid === process.getuid()));

function mode(): string {
  return (fs.statSync(file).mode & 0o777).toString(8);
}
console.log("regular file " + ((st.mode & fs.constants.S_IFMT) === fs.constants.S_IFREG));
fs.chmodSync(file, 0o640);
console.log("chmod number " + mode());
fs.chmodSync(file, "600");
console.log("chmod octal string " + mode());
fs.chmodSync(file, fs.constants.S_IRUSR | fs.constants.S_IWUSR | fs.constants.S_IRGRP | fs.constants.S_IROTH);
console.log("chmod constants " + mode());
fs.chmodSync(file, 0o755);
console.log("chmod 755 " + mode() + " " + (fs.statSync(file).mode & fs.constants.S_IXUSR));
console.log("type bits kept " + ((fs.statSync(file).mode & fs.constants.S_IFMT) === fs.constants.S_IFREG));

const c = fs.constants;
console.log("user " + c.S_IRUSR + " " + c.S_IWUSR + " " + c.S_IXUSR + " " + c.S_IRWXU);
console.log("group " + c.S_IRGRP + " " + c.S_IWGRP + " " + c.S_IXGRP + " " + c.S_IRWXG);
console.log("other " + c.S_IROTH + " " + c.S_IWOTH + " " + c.S_IXOTH + " " + c.S_IRWXO);

try {
  fs.chmodSync("/tmp/ntsc-fs-no-such-dir/file", 0o644);
  console.log("missing: no error");
} catch (error) {
  if (error instanceof Error) {
    const record = error as Error & { code?: string; errno?: number; syscall?: string };
    console.log("missing: " + error.message + " | " + record.code + " " + record.errno + " " + record.syscall);
  }
}

fs.unlinkSync(file);
console.log("done");
