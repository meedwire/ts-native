// What only the publisher may say, signed with a key that is not in the server: "this is a version" and "do not use that version".
// The text that was signed is what travels, and it is checked before it is read.
import { createSign, createVerify } from "native:crypto";
import { JSON } from "native:json";
import "native:string";
import type { Release } from "./ledger.ts";

/** A file of a version, found by its content: one that did not change is not downloaded. */
export interface VersionFile {
  readonly path: string;
  readonly sha256: string;
  readonly size: number;
  /** Where the system asks for it: a program. */
  readonly executable?: boolean;
}

export interface Publication { readonly kind: "publish"; readonly release: Release; readonly files: readonly VersionFile[] }
export interface Cancellation { readonly kind: "cancel"; readonly release: string; readonly channel: string; readonly platform: string }
export type Order = Publication | Cancellation;

export interface Signed { readonly text: string; readonly signature: string }

export function sign(order: Order, privateKey: string): Signed {
  const text = JSON.stringify(order);
  return { text, signature: createSign("RSA-SHA256").update(text).sign(privateKey, "base64") };
}

/** The order, or null when who published did not sign it like this. */
export function checked(signed: Signed, publicKey: string): Order | null {
  try {
    if (!createVerify("RSA-SHA256").update(signed.text).verify(publicKey, signed.signature, "base64")) return null;
    const kind = kindOf(signed.text);
    if (kind === "cancel") return JSON.parse<Cancellation>(signed.text);
    if (kind !== "publish") return null;
    const order = JSON.parse<Publication>(signed.text);
    // Signed or not, a path never leaves the folder of the version.
    if (!order.files.every((file) => isInside(file.path) && isName(file.sha256))) return null;
    return order;
  } catch { return null; }
}

/** The kind of a text of this library, which always comes first. The typed reader wants the whole form at once. */
export function kindOf(text: string): string {
  const start = '{"kind":"';
  return text.startsWith(start) ? text.slice(start.length, text.indexOf('"', start.length)) : "";
}

export function isName(sha256: string): boolean {
  if (sha256.length !== 64) return false;
  for (let at = 0; at < 64; at++) {
    const code = sha256.charCodeAt(at);
    if (!((code >= 48 && code <= 57) || (code >= 97 && code <= 102))) return false;
  }
  return true;
}

function isInside(path: string): boolean {
  return path !== "" && !path.includes("\\") && !path.includes(":") && path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}
