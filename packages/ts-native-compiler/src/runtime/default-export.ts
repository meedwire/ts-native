/**
 * `export default <expression>`: the value lives in a module-level binding with a
 * name derived from the module's path, so the export map and the lowering of the
 * statement agree on it without sharing state.
 */
import ts from "typescript";

function pathHash(path: string): string {
  // FNV-1a over the resolved path: stable across runs and distinct per module.
  let hash = 0x811c9dc5;
  for (let index = 0; index < path.length; index++) {
    hash ^= path.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

export function defaultExportBindingName(sourceFile: ts.SourceFile): string {
  const path = ts.sys.resolvePath(sourceFile.fileName);
  const base = path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9_]/g, "_");
  return `__ntsc_default_${base}_${pathHash(path)}`;
}
