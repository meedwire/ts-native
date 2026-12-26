// native:os: EOL, devNull, endianness, platform, type, arch (same as
// process.arch), release, hostname, tmpdir and homedir. Compared with Node.
import os from "native:os";
import { EOL, endianness } from "native:os";
import process from "native:process";
import { console } from "native:console";
import { JSON } from "native:json";
import "native:string";

console.log("EOL " + JSON.stringify(EOL) + " devNull " + os.devNull);
console.log("endianness " + endianness());
console.log("platform " + os.platform() + " type " + os.type());
// The value depends on the build (an x86_64 binary under Rosetta is x64): only its agreement is printed.
console.log("arch same as process.arch " + (os.arch() === process.arch) + " known " + (os.arch() === "arm64" || os.arch() === "x64"));
console.log("release " + os.release());
console.log("hostname " + os.hostname());
console.log("tmpdir " + os.tmpdir());
console.log("homedir " + os.homedir());
