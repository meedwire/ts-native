// `enum`: members read as constants, the name of a number, exported ones, and two files with the same name (KNOWN_ISSUES §441).
import "native:string";
import { console } from "native:console";
import { Rpc, Kind, Sort, Flag } from "./enum_modules/codes.ts";
import * as codes from "./enum_modules/codes.ts";
import { five, nameOfFive } from "./enum_modules/mode.ts";
console.log(Rpc.OK, Rpc.NEXT, Rpc.NEGATIVE, Rpc.HALF, Rpc[1], Rpc[8], Rpc[-1], Rpc[0.5], Rpc[99] === undefined, Rpc["UNKNOWN"]);
console.log(Kind.Text, Sort.Mixed, Kind[3], Flag.Both, codes.Rpc.UNKNOWN, codes.Kind.Text.length);
function name(code: Rpc): string { return `${Rpc[code]}=${code}`; }
console.log(name(Rpc.CANCELLED), name(Rpc.NEXT));
function said(kind: Kind): string { switch (kind) { case Kind.Text: return "é texto"; case Kind.Mixed: return "é número"; } }
console.log(said(Kind.Text), said(Kind.Mixed));
const labels: { [Kind.Text]: string; [Rpc.NEXT]: string } = { [Kind.Text]: "T", [Rpc.NEXT]: "N" };
console.log(labels.text, labels[Rpc.NEXT], labels[Kind.Text]);
console.log(Object.keys(Kind).join(), Object.keys(Rpc).join());
interface Row { code: Rpc; kind: Kind }
const rows: Row[] = [{ code: Rpc.OK, kind: Kind.Mixed }, { code: Rpc.UNKNOWN, kind: Kind.Text }];
console.log(rows.filter((row) => row.code === Rpc.UNKNOWN).map((row) => `${Rpc[row.code]}/${row.kind}`).join());
function local(at: number): string { enum Side { Left, Right } const read = (n: Side): string => Side[n]; return read(at); }
console.log(local(1), local(0));
const holder = Rpc; console.log(holder.NEXT, holder[7], (Flag.Read & Flag.Both) !== 0);
enum Mode { Mid = 2 }
console.log(five(), nameOfFive(), Mode.Mid, Mode[2]);
