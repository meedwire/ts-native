/**
 * Cache de build por CONTEUDO das fontes, compartilhado pelos gates de UI (`check:ui`).
 *
 * `sourceStamp(roots)` = sha1 de (caminho, sha1 do CONTEUDO) de todo arquivo rastreado ou nao-ignorado sob `roots` (via `git ls-files`).
 * Um `touch`, um checkout que reescreve o mesmo texto ou um `git stash` + `pop` NAO invalidam; uma edicao real invalida. Para ficar barato
 * (~50 ms com o cache quente) o sha1 de cada arquivo e guardado em `.cache/build-cache/content-hashes.json` junto de (tamanho, mtime):
 * so se relê o arquivo cujo tamanho ou mtime mudou, e o selo depende apenas do conteudo relido.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

type HashEntry = { size: number; mtimeMs: number; sha: string };
type HashTable = Record<string, HashEntry>;

function loadHashTable(file: string): HashTable {
  try {
    const parsed: HashTable = JSON.parse(readFileSync(file, "utf8"));
    return parsed;
  } catch {
    return {};
  }
}

export function sourceStamp(root: string, roots: string[], extra: string[] = []): string {
  const listed = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...roots], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const tableFile = resolve(root, ".cache/build-cache/content-hashes.json");
  const table = loadHashTable(tableFile);
  let dirty = false;
  const hash = createHash("sha1");
  for (const rel of listed.stdout.split("\0").sort()) {
    if (rel.length === 0 || rel.startsWith(".cache/build-cache/")) continue; // a propria tabela nunca entra no selo
    try {
      const abs = resolve(root, rel);
      const st = statSync(abs);
      const mtimeMs = Math.floor(st.mtimeMs);
      let entry = table[rel];
      if (entry === undefined || entry.size !== st.size || entry.mtimeMs !== mtimeMs) {
        entry = { size: st.size, mtimeMs, sha: createHash("sha1").update(readFileSync(abs)).digest("hex") };
        table[rel] = entry;
        dirty = true;
      }
      hash.update(`${rel}\0${entry.sha}\n`);
    } catch {
      // arquivo removido entre a listagem e a leitura: o selo muda na proxima rodada
    }
  }
  if (dirty) {
    mkdirSync(dirname(tableFile), { recursive: true });
    const tmp = `${tableFile}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(table));
    renameSync(tmp, tableFile);
  }
  for (const e of extra) hash.update(`extra\0${e}\n`);
  return hash.digest("hex");
}
