/** An address read by hand: a regular expression here would bring its whole engine to every program that makes a request. */
import "native:string";

const isLetter = (code: number): boolean => (code >= 97 && code <= 122) || (code >= 65 && code <= 90);

/** Where the `:` of the scheme is, or -1. */
function schemeEnd(url: string): number {
  for (let at = 0; at < url.length; at++) {
    const code = url.charCodeAt(at);
    if (code === 58) return at === 0 ? -1 : at;
    // After the first letter, digits and `+-.` too.
    if (!isLetter(code) && (at === 0 || !((code >= 48 && code <= 57) || code === 43 || code === 45 || code === 46))) return -1;
  }
  return -1;
}

/** Where the host begins, after `scheme://`, or -1. */
export function hostAt(url: string): number {
  const end = schemeEnd(url);
  return end > 0 && url.startsWith("//", end + 1) ? end + 3 : -1;
}

export const isAbsolute = (url: string): boolean => url.startsWith("//") || hostAt(url) > 0;

/** `https:/host` and `https:host` are typing errors that the standard forgives, and then the request goes elsewhere. */
export function lacksSlashes(url: string): boolean {
  if (url.startsWith("https://") || url.startsWith("http://")) return false;
  const text = url.trimStart(), end = schemeEnd(text);
  if (end !== 4 && end !== 5) return false;
  const scheme = text.slice(0, end).toLowerCase();
  return (scheme === "http" || scheme === "https") && !text.startsWith("//", end + 1);
}

/** The first of `marks` from `from` on, or the end of the text. */
export function firstOf(url: string, marks: string, from: number): number {
  for (let at = from; at < url.length; at++) if (marks.includes(url.charAt(at))) return at;
  return url.length;
}

/** The address without the name and the password, the query and the hash. */
export function withoutSecrets(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  const bare = url.slice(0, firstOf(url, "?#", 0)), start = hostAt(bare);
  if (start < 0) return bare;
  const user = bare.slice(start, firstOf(bare, "/", start)).lastIndexOf("@");
  return user < 0 ? bare : bare.slice(0, start) + bare.slice(start + user + 1);
}

/** `base` and `path` with one slash between them. */
export function joinPath(base: string, path: string): string {
  let end = base.length, start = 0;
  while (end > 0 && base.charCodeAt(end - 1) === 47) end--;
  while (start < path.length && path.charCodeAt(start) === 47) start++;
  return `${base.slice(0, end)}/${path.slice(start)}`;
}
