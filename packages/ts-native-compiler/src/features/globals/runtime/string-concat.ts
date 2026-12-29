/**
 * `s.concat(...parts)`: the texts that the call joins, copied once. Woven only when a source spreads a list there: `join` brings the text of
 * numbers and the reading of any object, which a program that only imports `native:string` does not have.
 */
export function __ntsc_string_concat_list(parts: string[]): string {
  return parts.join("");
}
