/**
 * Como um projeto novo pede um pacote do ts-native: a versao deste CLI, quando ele foi instalado; um `link:` ate o checkout, quando ele roda de
 * dentro do repositorio. O caminho e relativo sempre que der, e o projeto continua movel junto com o checkout.
 */
import { readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

const HERE = realpathSync(resolve(import.meta.dir, ".."));

export function dependencyOn(packageName: string, projectRoot: string): string {
  if (HERE.split(sep).includes("node_modules")) {
    const { version } = JSON.parse(readFileSync(resolve(HERE, "package.json"), "utf8")) as { version: string };
    return version;
  }
  const folder = resolve(dirname(HERE), packageName.replace("@meedwire/", "")), path = relative(projectRoot, folder);
  return `link:${(isAbsolute(path) ? folder : path).replaceAll(sep, "/")}`;
}
