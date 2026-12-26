// Keys written by literal name onto an empty Record, then read back by name,
// by `in` and by Object.keys. The property helpers take a key as a C string or
// a tagged Value and tell them apart by the low bits: a literal whose address
// ended in 001 read as an integer and its write was dropped in silence
// (KNOWN_ISSUES §221). 48 keys of different lengths spread the literals over
// every alignment. Checked against Node.
import { console } from "native:console";
import "native:string";

function fill(kind: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (kind === 0) {
    out["bc1"] = 0;
    out["cde2"] = 1;
    out["defg3"] = 2;
    out["efghi4"] = 3;
    out["fghijk5"] = 4;
    out["ghijklm6"] = 5;
    out["hijklmno7"] = 6;
    out["ijklmnopq8"] = 7;
    out["jklmnopqrs9"] = 8;
    out["klmnopqrstu10"] = 9;
    out["lmnopqrstuvw11"] = 10;
    out["mnopqrstuvwxy12"] = 11;
    out["n13"] = 12;
    out["op14"] = 13;
    out["pqr15"] = 14;
    out["qrst16"] = 15;
    out["rstuv17"] = 16;
    out["stuvwx18"] = 17;
    out["tuvwxyz19"] = 18;
    out["uvwxyzab20"] = 19;
    out["vwxyzabcd21"] = 20;
    out["wxyzabcdef22"] = 21;
    out["xyzabcdefgh23"] = 22;
    out["yzabcdefghij24"] = 23;
  } else {
    out["zabcdefghijkl25"] = "v0";
    out["a26"] = "v1";
    out["bc27"] = "v2";
    out["cde28"] = "v3";
    out["defg29"] = "v4";
    out["efghi30"] = "v5";
    out["fghijk31"] = "v6";
    out["ghijklm32"] = "v7";
    out["hijklmno33"] = "v8";
    out["ijklmnopq34"] = "v9";
    out["jklmnopqrs35"] = "v10";
    out["klmnopqrstu36"] = "v11";
    out["lmnopqrstuvw37"] = "v12";
    out["mnopqrstuvwxy38"] = "v13";
    out["n39"] = "v14";
    out["op40"] = "v15";
    out["pqr41"] = "v16";
    out["qrst42"] = "v17";
    out["rstuv43"] = "v18";
    out["stuvwx44"] = "v19";
    out["tuvwxyz45"] = "v20";
    out["uvwxyzab46"] = "v21";
    out["vwxyzabcd47"] = "v22";
    out["wxyzabcdef48"] = "v23";
  }
  return out;
}

const first = fill(0);
const second = fill(1);
console.log(Object.keys(first).length, Object.keys(second).length);
console.log(Object.keys(fill(0)).join(","));
console.log(Object.keys(fill(1)).join(","));
console.log(first["bc1"], first["ghijklm6"], first["lmnopqrstuvw11"], first["qrst16"], first["vwxyzabcd21"], second["zabcdefghijkl25"], second["efghi30"], second["jklmnopqrs35"], second["op40"], second["tuvwxyz45"]);
console.log("bc1" in first, "ijklmnopq8" in first, "pqr15" in first, "wxyzabcdef22" in first, "zabcdefghijkl25" in second, "ghijklm32" in second, "n39" in second, "uvwxyzab46" in second);
