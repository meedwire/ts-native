// OPENFILENAMEW of 64 bits, and the text of the window of Windows, as data: `ofn.test.ts` checks them.
export const OFN = {
  bytes: 152, size: 0, owner: 8, filter: 24, filterIndex: 44, file: 48, fileRoom: 56, flags: 96,
  /** EXPLORER, FILEMUSTEXIST, PATHMUSTEXIST, NOCHANGEDIR, HIDEREADONLY. */
  always: 0x80000 | 0x1000 | 0x800 | 0x8 | 0x4, many: 0x200,
} as const;

/** What `lpstrFilter` takes: a name and its patterns, each with a zero after it, and one more at the end. The name is what the person reads. */
export function filterTexts(patterns: string): string[] { return [patterns.replaceAll(";", "; "), patterns]; }
/** The paths in the answer: one alone, or a folder and the names in it. */
export function pathsOf(texts: readonly string[]): string[] {
  const [folder, ...names] = texts;
  if (folder === undefined || names.length === 0) return [...texts];
  return names.map((name) => folder.endsWith("\\") ? folder + name : folder + "\\" + name);
}
export function nameOf(path: string): string { return path.slice(Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/")) + 1); }
