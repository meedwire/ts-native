import "native:string";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import {
  access, accessSync, chmodSync, constants, copyFile, copyFileSync, cp, cpSync, exists, existsSync, link, linkSync, lstatSync, mkdirSync, mkdtemp, mkdtempSync,
  readFileSync, readdirSync, readlink, readlinkSync, realpath, realpathSync, rmSync, statSync, symlink, symlinkSync, writeFileSync,
} from "native:fs";
import type { ErrnoException } from "native:fs";
import { tmpdir } from "native:os";

const root = mkdtempSync(tmpdir() + "/ntsc-copia-"), real = realpathSync(root);

/** Paths change from run to run; what stands in them does not. */
function plain(text: string): string {
  return text.split(real).join("REAL").split(root).join("RAIZ");
}

function tell(error: ErrnoException): string {
  const { code, syscall, path, dest } = error;
  return [code ?? "-", syscall ?? "-", plain(path ?? "-"), plain(dest ?? "-")].join(" ");
}

function attempt(label: string, call: () => void): void {
  try {
    call();
    console.log(label, "ok");
  } catch (error) {
    if (error instanceof Error) console.log(label, tell(error), "|", plain(error.message));
  }
}

/** For fs.cp: Node writes one text in cpSync and another in cp, so only the code counts. */
function code(label: string, call: () => void): void {
  try {
    call();
    console.log(label, "ok");
  } catch (error) {
    const failure: ErrnoException | null = error instanceof Error ? error : null;
    console.log(label, failure?.code ?? "-");
  }
}

function later(label: string, start: (done: (error: ErrnoException | null, text?: string) => void) => void): Promise<void> {
  return new Promise((resolve) => {
    let turn = "same";
    start((error, text) => {
      console.log(label, turn, error === null ? "null" : tell(error), text === undefined ? "-" : plain(text));
      resolve();
    });
    turn = "later";
  });
}

function tree(folder: string, before = ""): string {
  const parts: string[] = [];
  for (const name of readdirSync(folder).sort()) {
    const path = folder + "/" + name, about = lstatSync(path);
    if (about.isDirectory()) parts.push(before + name + "/", tree(path, before + name + "/"));
    else if (about.isSymbolicLink()) parts.push(before + name + "->" + plain(readlinkSync(path)));
    else parts.push(before + name + "=" + readFileSync(path, "utf8"));
  }
  return parts.filter((part) => part !== "").join(" ");
}

// A new folder
console.log(root.length - tmpdir().length, statSync(root).isDirectory(), (statSync(root).mode & 0o777).toString(8), mkdtempSync(root + "/t-") !== mkdtempSync(root + "/t-"));
attempt("mkdtemp sem pasta", () => { mkdtempSync(root + "/nada/t-"); });
await later("mkdtemp", (done) => { mkdtemp(root + "/c-", (error, path) => { done(error, String(path.length - root.length) + " " + String(statSync(path).isDirectory())); }); });
await later("mkdtemp erro", (done) => { mkdtemp(root + "/nada/c-", (error) => { done(null, error?.code); }); });
for (const name of readdirSync(root)) rmSync(root + "/" + name, { recursive: true });

// Access
const file = root + "/a.txt";
writeFileSync(file, "conteúdo");
attempt("access", () => { accessSync(file); });
attempt("access R|W", () => { accessSync(file, constants.R_OK | constants.W_OK); });
attempt("access X", () => { accessSync(file, constants.X_OK); });
attempt("access nada", () => { accessSync(root + "/nada"); });
attempt("access modo 8", () => { accessSync(file, 8); });
attempt("access modo -1", () => { accessSync(file, -1); });
chmodSync(file, 0o444);
attempt("access W em 444", () => { accessSync(file, constants.W_OK); });
chmodSync(file, 0o640);
await later("access", (done) => { access(file, done); });
await later("access R", (done) => { access(file, constants.R_OK, done); });
await later("access nada", (done) => { access(root + "/nada", constants.F_OK, done); });
await later("exists", (done) => { exists(file, (there) => { done(null, String(there)); }); });
await later("exists nada", (done) => { exists(root + "/nada", (there) => { done(null, String(there)); }); });

// One file
const other = root + "/b.txt";
copyFileSync(file, other);
console.log(readFileSync(other, "utf8"), (statSync(other).mode & 0o777).toString(8));
writeFileSync(other, "um texto bem mais longo que o outro");
copyFileSync(file, other);
console.log(readFileSync(other, "utf8"));
attempt("copyFile EXCL", () => { copyFileSync(file, other, constants.COPYFILE_EXCL); });
attempt("copyFile FICLONE", () => { copyFileSync(file, other, constants.COPYFILE_FICLONE); });
attempt("copyFile nada", () => { copyFileSync(root + "/nada", other); });
attempt("copyFile sem pasta", () => { copyFileSync(file, root + "/nada/b"); });
attempt("copyFile modo 9", () => { copyFileSync(file, other, 9); });
attempt("copyFile em si", () => { copyFileSync(file, file); });
console.log(readFileSync(file, "utf8"));
const bytes = Buffer.alloc(300000);
for (let at = 0; at < bytes.length; at += 1) bytes[at] = (at * 7 + (at >> 8)) & 255;
writeFileSync(root + "/grande", bytes);
copyFileSync(root + "/grande", root + "/grande2");
console.log(readFileSync(root + "/grande2").equals(bytes));
rmSync(root + "/grande");
rmSync(root + "/grande2");
writeFileSync(root + "/vazio", "");
copyFileSync(root + "/vazio", root + "/vazio2");
console.log(statSync(root + "/vazio2").size);
await later("copyFile", (done) => { copyFile(file, root + "/c.txt", done); });
await later("copyFile EXCL", (done) => { copyFile(file, root + "/c.txt", constants.COPYFILE_EXCL, done); });
await later("copyFile nada", (done) => { copyFile(root + "/nada", root + "/d.txt", done); });
console.log(tree(root));
for (const name of readdirSync(root)) rmSync(root + "/" + name);

// Links
writeFileSync(file, "um");
mkdirSync(root + "/pasta/dentro", { recursive: true });
symlinkSync("a.txt", root + "/l");
symlinkSync(root + "/pasta", root + "/lp", "dir");
symlinkSync("ninguém", root + "/solto", "file");
linkSync(file, root + "/duro");
writeFileSync(root + "/duro", "dois");
console.log(readFileSync(root + "/l", "utf8"), statSync(file).nlink, readlinkSync(root + "/l"), readlinkSync(root + "/solto"), existsSync(root + "/solto"));
console.log(plain(readlinkSync(root + "/lp")), plain(realpathSync(root + "/lp/dentro/../.")), plain(realpathSync(root + "/l")), realpathSync("") === realpathSync("."));
attempt("symlink já há", () => { symlinkSync("x", root + "/l"); });
attempt("link já há", () => { linkSync(file, root + "/l"); });
attempt("link nada", () => { linkSync(root + "/nada", root + "/n"); });
attempt("readlink de arquivo", () => { readlinkSync(file); });
attempt("readlink nada", () => { readlinkSync(root + "/nada"); });
await later("symlink", (done) => { symlink("a.txt", root + "/l2", done); });
await later("symlink file", (done) => { symlink("a.txt", root + "/l3", "file", done); });
await later("symlink já há", (done) => { symlink("a.txt", root + "/l3", null, done); });
await later("link", (done) => { link(file, root + "/duro2", done); });
await later("link nada", (done) => { link(root + "/nada", root + "/n", done); });
await later("readlink", (done) => { readlink(root + "/l3", done); });
await later("readlink de arquivo", (done) => { readlink(file, done); });
await later("realpath", (done) => { realpath(root + "/lp", done); });
await later("realpath nada", (done) => { realpath(root + "/nada", (error) => { done(error === null ? null : new Error("x"), error?.code); }); });
console.log(tree(root));

// A whole folder. Without a filter Node's cpSync leaves to C++ what its cp does by itself, and the two differ in the mode of a folder, in links and in a
// folder copied into itself through a link; the rules here are those of cp, so cpSync has a filter that takes everything.
const filter = (): boolean => true;
writeFileSync(root + "/pasta/um", "1");
writeFileSync(root + "/pasta/dentro/dois", "2");
symlinkSync("um", root + "/pasta/elo");
chmodSync(root + "/pasta/um", 0o600);
chmodSync(root + "/pasta/dentro", 0o750);
code("cp pasta sem recursive", () => { cpSync(root + "/pasta", root + "/p0"); });
cpSync(root + "/pasta", root + "/novo/p1", { recursive: true, filter });
console.log(tree(root + "/novo"), (statSync(root + "/novo/p1/um").mode & 0o777).toString(8), (statSync(root + "/novo/p1/dentro").mode & 0o777).toString(8));
cpSync(root + "/pasta", root + "/p2", { recursive: true, verbatimSymlinks: true, filter });
console.log(tree(root + "/p2"));
cpSync(root + "/pasta", root + "/p3", { recursive: true, dereference: true, filter });
console.log(tree(root + "/p3"));
const seen: string[] = [];
cpSync(root + "/pasta", root + "/p4", {
  recursive: true,
  filter: (source, destination) => {
    seen.push(plain(source) + ">" + plain(destination));
    return !source.endsWith("dentro") && !source.endsWith("elo");
  },
});
console.log(tree(root + "/p4"), "|", seen.sort().join(" "));
writeFileSync(root + "/p2/um", "outro");
writeFileSync(root + "/p2/só aqui", "fica");
cpSync(root + "/pasta", root + "/p2", { recursive: true, force: false, filter });
console.log(tree(root + "/p2"));
cpSync(root + "/pasta", root + "/p2", { recursive: true });
console.log(tree(root + "/p2").split("REAL").join("RAIZ"));
cpSync(file, root + "/x/y/z");
console.log(readFileSync(root + "/x/y/z", "utf8"));
code("cp errorOnExist", () => { cpSync(file, root + "/x/y/z", { force: false, errorOnExist: true }); });
code("cp errorOnExist pasta", () => { cpSync(root + "/pasta", root + "/p3", { recursive: true, force: false, errorOnExist: true }); });
code("cp em si", () => { cpSync(file, file); });
code("cp dentro de si", () => { cpSync(root + "/pasta", root + "/pasta/dentro/x", { recursive: true }); });
await later("cp dentro de si por elo", (done) => { cp(root + "/pasta", root + "/lp/dentro/x", { recursive: true }, (error) => { done(null, error?.code); }); });
code("cp vizinho de nome parecido", () => { cpSync(root + "/pasta", root + "/pasta2", { recursive: true }); });
code("cp pasta em arquivo", () => { cpSync(root + "/pasta", file, { recursive: true }); });
code("cp arquivo em pasta", () => { cpSync(file, root + "/pasta"); });
code("cp nada", () => { cpSync(root + "/nada", root + "/n"); });
code("cp par", () => { cpSync(file, root + "/n", { dereference: true, verbatimSymlinks: true }); });
await later("cp", (done) => { cp(root + "/pasta", root + "/q", { recursive: true }, (error) => { done(error); }); });
await later("cp arquivo", (done) => { cp(file, root + "/q/arquivo", (error) => { done(error); }); });
await later("cp nada", (done) => { cp(root + "/nada", root + "/n", (error) => { done(null, error?.code); }); });
await later("cp sem recursive", (done) => { cp(root + "/pasta", root + "/n", (error) => { done(null, error === null ? "-" : tell(error) + " " + error.message); }); });
await later("cp em si", (done) => { cp(file, file, (error) => { done(null, error === null ? "-" : tell(error) + " " + error.message); }); });
console.log(tree(root + "/q"));
// A link takes the place of a link, unless one target is under the other
symlinkSync("pasta/um", root + "/e1");
symlinkSync("a.txt", root + "/e2");
symlinkSync("pasta/dentro", root + "/e3");
await later("cp elo em elo", (done) => { cp(root + "/e1", root + "/e2", (error) => { done(error, readlinkSync(root + "/e2")); }); });
await later("cp elo de pasta em elo de dentro", (done) => { cp(root + "/lp", root + "/e3", (error) => { done(null, error?.code); }); });
await later("cp elo de dentro em elo de pasta", (done) => { cp(root + "/e3", root + "/lp", (error) => { done(null, error?.code); }); });
await later("cp elo em arquivo", (done) => { cp(root + "/e1", file, (error) => { done(error); }); });
rmSync(root, { recursive: true });
console.log(existsSync(root));
