// native:path is Node's path.posix: cases taken from Node's test-path-*.js
// (join, resolve, relative, normalize, dirname, basename, extname, parse,
// format, isAbsolute). Compared with Node.
import path from "native:path";
import { basename, join, sep, delimiter } from "native:path";
import process from "native:process";
import { console } from "native:console";
import "native:string";

function show(label: string, value: string): void {
  console.log(label + " => '" + value + "'");
}

const joins: string[][] = [
  [".", "x/b", "..", "/b/c.js"], ["/.", "x/b", "..", "/b/c.js"], ["/foo", "../../../bar"],
  ["foo", "../../../bar"], ["foo/", "../../../bar"], ["foo/x", "../../../bar"], ["foo/x", "./bar"],
  ["foo/x/", "./bar"], ["foo/x/", ".", "bar"], ["./"], [".", "./"], [".", ".", "."], [".", "./", "."],
  ["", "."], ["", "foo"], ["foo", "/bar"], ["", "/foo"], ["", "", "/foo"], ["", "", "foo"], ["foo", ""],
  ["foo/", ""], ["foo", "", "/bar"], ["./", "..", "/foo"], ["./", "..", "..", "/foo"], [".", "..", "..", "/foo"],
  ["", "..", "..", "/foo"], ["/"], ["/", "."], ["/", ".."], ["/", "..", ".."], [""], ["", ""], [" /foo"],
  [" ", "foo"], [" ", "."], [" ", "/"], [" ", ""], ["/", "foo"], ["/", "/foo"], ["/", "//foo"],
  ["/", "", "/foo"], ["", "/", "foo"], ["", "/", "/foo"], [],
];
for (const args of joins) show("join(" + args.join("|") + ")", path.join(...args));

const resolves: string[][] = [
  ["/var/lib", "../", "file/"], ["/var/lib", "/../", "file/"], ["/some/dir", ".", "/absolute/"],
  ["/foo/tmp.3/", "../tmp.3/cycles/root.js"], ["/a/b/c", "../../d"], ["/x", "", "y"],
];
for (const args of resolves) show("resolve(" + args.join("|") + ")", path.resolve(...args));
console.log("resolve() is cwd: " + (path.resolve() === process.cwd()));
console.log("resolve(a/b) under cwd: " + (path.resolve("a/b") === process.cwd() + "/a/b"));

const relatives: string[][] = [
  ["/var/lib", "/var"], ["/var/lib", "/bin"], ["/var/lib", "/var/lib"], ["/var/lib", "/var/apache"],
  ["/var/", "/var/lib"], ["/", "/var/lib"], ["/foo/test", "/foo/test/bar/package.json"],
  ["/Users/a/web/b/test/mails", "/Users/a/web/b"], ["/foo/bar/baz-quux", "/foo/bar/baz"],
  ["/foo/bar/baz", "/foo/bar/baz-quux"], ["/baz-quux", "/baz"], ["/baz", "/baz-quux"],
  ["/page1/page2/foo", "/"],
];
for (const pair of relatives) show("relative(" + pair[0] + ", " + pair[1] + ")", path.relative(pair[0]!, pair[1]!));

const normals = [
  "./fixtures///b/../b/c.js", "/foo/../../../bar", "a//b//../b", "a//b//./c", "a//b//.", "/a/b/c/../../../x/y/z",
  "///..//./foo/.//bar", "bar/foo../../", "bar/foo../..", "bar/foo../../baz", "bar/foo../", "bar/foo..",
  "../foo../../../bar", "../.../.././.../../../bar", "../../../foo/../../../bar", "../../../foo/../../../bar/../../",
  "../foobar/barfoo/foo/../../../bar/../../", "../.../../foobar/../../../bar/../../baz", "foo/bar\\baz", "", "./", "/",
];
for (const value of normals) show("normalize(" + value + ")", path.normalize(value));

const dirnames = ["/a/b/", "/a/b", "/a", "", "/", "////", "//a", "foo", "a/b/c/", "a", ".", "..", "./a"];
for (const value of dirnames) show("dirname(" + value + ")", path.dirname(value));

const basenames = ["/dir/basename.ext", "basename.ext", "basename.ext/", "basename.ext//", "aaa/bbb", "aaa/bbb/", "/aaa/b", "/a/b", "//a", "a", "", "/", "////"];
for (const value of basenames) show("basename(" + value + ")", basename(value));
const suffixed: string[][] = [
  ["/dir/basename.ext", ".ext"], ["basename.ext", ".ext"], ["basename.ext/", ".ext"], ["basename.ext//", ".ext"],
  ["aaa/bbb", "bbb"], ["aaa/bbb", "a/bbb"], ["aaa/bbb//", "bbb"], ["aaa/bbb", "bb"], ["aaa/bbb", "b"],
  ["/aaa/bbb", "/bbb"], ["/aaa/bbb", "a/bbb"], ["/aaa/bbb", "bbb"], ["/aaa/bbb//", "bbb"], ["/aaa/bbb", "bb"],
  ["/aaa/bbb", "b"], ["/aaa/bbb", "aaa/bbb"], ["file.js", ".js"], ["a.js", "a.js"],
];
for (const pair of suffixed) show("basename(" + pair[0] + ", " + pair[1] + ")", path.basename(pair[0]!, pair[1]!));

const extnames = [
  "", "/path/to/file", "/path/to/file.ext", "/path.to/file.ext", "/path.to/file", "/path.to/.file", "/path.to/.file.ext",
  "/path/to/f.ext", "/path/to/..ext", "/path/to/..", "file", "file.ext", ".file", ".file.ext", "/file", "/file.ext",
  "/.file", "/.file.ext", ".path/file.ext", "file.ext.ext", "file.", ".", "./", ".file.ext", ".file", ".file.", "..",
  "../", "..file.ext", "..file", "..file.", "...", "...ext", "....", "file.ext/", "file.ext//", "file/", "file//",
  "file./", "file.//",
];
for (const value of extnames) show("extname(" + value + ")", path.extname(value));

const parses = ["/home/user/dir/file.txt", "/home/user/a dir/another File.zip", "user/dir/another File.zip", "file", ".\\file", "./file", "C:\\foo", "/", "", "//", "/foo", "/foo.", "foo.", ".foo", ".foo.bar", "/.foo.bar", "/a/b/..", "../.."];
for (const value of parses) {
  const p = path.parse(value);
  console.log("parse(" + value + ") => root='" + p.root + "' dir='" + p.dir + "' base='" + p.base + "' ext='" + p.ext + "' name='" + p.name + "'");
  show("format(parse(" + value + "))", path.format(p));
}
show("format(name+ext)", path.format({ name: "x", ext: "png" }));
show("format(dir+base)", path.format({ dir: "/a", base: "b.c", name: "ignored" }));
show("format(root only)", path.format({ root: "/", name: "x", ext: ".y" }));

console.log("isAbsolute: " + path.isAbsolute("/home/foo") + " " + path.isAbsolute("/home/foo/..") + " " + path.isAbsolute("bar/") + " " + path.isAbsolute("./baz") + " " + path.isAbsolute(""));
console.log("sep " + sep + " delimiter " + delimiter + " posix " + (path.posix === path.posix.posix) + " " + join("a", "b"));
console.log("toNamespacedPath " + path.toNamespacedPath("/a/b"));
try {
  // @ts-expect-error: a number on purpose (Node checks the argument type).
  path.join("a", 1);
} catch (error) {
  if (error instanceof TypeError) console.log(error.name + ": " + error.message);
}
