/**
 * Helpers de módulos CSS para o pipeline workspace-aware.
 */

export function isCssModulePath(path: string): boolean {
  return path.endsWith(".css");
}

export function virtualCssModuleSource(): string {
  return "export {};\n";
}
