// The objects of `native:` modules, read by member: only what is read is woven, and it answers the same.
import { console } from "native:console";
import crypto from "native:crypto";
import fs from "native:fs";
import * as files from "native:fs";
import os from "native:os";
import "native:string";
import path, { basename } from "native:path";
import util from "native:util";
import { sizeOf } from "./support/native-object-reader.ts";

const { existsSync, unlinkSync: remove } = fs;
const place = path.join(os.tmpdir(), `ts-native-members-${crypto.randomUUID()}.txt`);
const holder = { fs: 1 };

fs.writeFileSync(place, "one\ntwo\n");
fs["appendFileSync"](place, "three\n");
console.log(files.readFileSync(place, "utf8").trim().split("\n").join(","), sizeOf(place), holder.fs);
console.log(basename(place).startsWith("ts-native-members-"), existsSync(place));
remove(place);
console.log([place].map(fs.existsSync).join(), files.existsSync(place));
console.log(util.format("%s-%d", "a", 2), crypto.createHash("md5").update("a").digest("hex"));
