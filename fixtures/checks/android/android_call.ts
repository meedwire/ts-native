// Android answering through `android:`: what goes in and comes out of each kind, and what is refused.
// Runs on a device: bun scripts/android/run-on-art.ts fixtures/checks/android/android_call.ts --serial=<device>
import "native:string";
import { console } from "native:console";
import { abi } from "native:ffi";
import type { i32 } from "native:ffi";
import { Intent } from "android:android.content";
import { Rect } from "android:android.graphics";
import { Uri } from "android:android.net";
import { Bundle } from "android:android.os";
import { Base64 } from "android:android.util";
import { ByteArrayInputStream } from "android:java.io";
import { Integer, Long, Math as JavaMath, Object as JavaObject, StringBuilder } from "android:java.lang";
import { ByteBuffer } from "android:java.nio";
import { ArrayList, Arrays, Collection, Date } from "android:java.util";
import { Cipher } from "android:javax.crypto";

let failed = 0;
function check(what: string, ok: boolean): void { if (!ok) { failed += 1; console.log("FAIL", what); } }
function said(work: () => void): string {
  try { work(); } catch (error) { return error instanceof Error ? error.name + ": " + error.message : "?"; }
  return "nothing";
}

function all(): void {
  const uri = Uri.parse("https://a.b/c?d=ção");
  check("text", uri !== null && uri.getHost() === "a.b" && uri.getQueryParameter("d") === "ção");
  check("nothing", uri?.getFragment() === null);
  check("a cut text", said(() => { Uri.parse("ç".slice(0, 1)); }).startsWith("TypeError: android: a text that is not whole"));
  check("every text", new StringBuilder("\u0000\u0000é\u0000").toString() === "\u0000\u0000é\u0000" && new StringBuilder("a\u0000b 😀 ção").toString() === "a\u0000b 😀 ção" && new StringBuilder("").toString() === "");

  const intent = new Intent("a.b.VIEW", uri);
  check("constructor by what it gets", intent.getAction() === "a.b.VIEW" && intent.getDataString() === "https://a.b/c?d=ção" && new Intent().getAction() === null);
  intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
  check("constant", intent.getFlags() === 0x10000000);
  intent.putExtraInt("n", -7);
  intent.putExtraLong("l", -5000000000);
  intent.putExtra("s", "texto");
  intent.putExtraDouble("d", -1.5);
  intent.putExtraFloat("f", 0.25);
  intent.putExtra("b", true);
  check("types that a number hides", intent.getIntExtra("n", 0) === -7 && intent.getLongExtra("l", 0) === -5000000000 && intent.getStringExtra("s") === "texto" &&
    intent.getDoubleExtra("d", 0) === -1.5 && intent.getFloatExtra("f", 0) === 0.25 && intent.getBooleanExtra("b", false));
  const more = new Bundle();
  more.putIntArray("i", [1, -2, 3]);
  more.putLongArray("l", [-5000000000, 1]);
  more.putFloatArray("f", [0.5, -2]);
  more.putDoubleArray("d", [0.1]);
  more.putStringArray("s", ["a", "ç"]);
  more.putByte("y", -3);
  more.putShort("h", -300);
  more.putChar("c", 65);
  check("lists", more.getIntArray("i")?.join() === "1,-2,3" && more.getLongArray("l")?.join() === "-5000000000,1" && more.getFloatArray("f")?.join() === "0.5,-2" &&
    more.getDoubleArray("d")?.join() === "0.1" && more.getStringArray("s")?.join() === "a,ç");
  check("small integers", more.getShort("h") === -300 && more.getChar("c") === 65 && Integer.valueOf(-9)?.byteValue() === -9);

  check("bytes", Base64.encodeToString(new Uint8Array([1, 0, 255]), 2) === "AQD/" && Base64.decode("AQD/", 0)?.join() === "1,0,255");
  const into = new Uint8Array(4);
  check("an array that Java writes in", new ByteArrayInputStream(new Uint8Array([7, 8])).read(into) === 2 && into.join() === "7,8,0,0");
  check("too large for a number", said(() => { Long.MAX_VALUE; Long.parseLong("9223372036854775807"); }) === "RangeError: android: Java answered an integer that a number cannot hold");
  check("not a whole one", said(() => { intent.setFlags(1.5); }).startsWith("RangeError: android: 1.5 is not a whole number"));
  check("an int that does not fit", said(() => { intent.setFlags(2147483648); }).startsWith("RangeError"));
  check("which abs", JavaMath.absInt(-3) === 3 && JavaMath.absDouble(-2.5) === 2.5 && JavaMath.PI > 3.14);

  const list = new ArrayList();
  list.add("one");
  if (uri !== null) list.add(uri);
  check("a list of Java", list.size() === 2 && list.contains("one") && list.get(0)?.toString() === "one");
  const second = list.get(1);
  check("the class of an object", second !== null && Uri.cast(second)?.getHost() === "a.b" && Intent.cast(second) === null && second instanceof JavaObject);
  check("an interface", Collection.cast(list)?.size() === 2);
  check("a field", new Rect(1, 2, 3, 4).right === 3);
  const box = new Rect();
  box.left = -8;
  check("a field that changes", box.left === -8 && box.toShortString() === "[-8,0][0,0]");
  const outside = said(() => { list.get(9); });
  check("an exception of Java: " + outside, outside.includes(".get: java.lang.IndexOutOfBoundsException"));
  check("an exception of a constructor", said(() => { new Date("nothing"); }).includes("IllegalArgumentException"));
  check("null where it is not taken", said(() => { Cipher.getInstance(null); }).startsWith("Error: android: javax.crypto.Cipher.getInstance"));
  check("a static of two forms", ByteBuffer.wrap(new Uint8Array([0, 0, 1, 2]))?.getInt() === 258 && Arrays.toStringIntArray([1, 2]) === "[1, 2]");
}

@abi("value", "raw-return")
function Java_Run_result(): i32 {
  const stopped = said(all);
  check(stopped, stopped === "nothing");
  console.log(failed === 0 ? "ANDROID_CALL_DONE" : "ANDROID_CALL_FAILED");
  return failed;
}
