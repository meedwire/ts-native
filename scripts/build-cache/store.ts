/**
 * Armazém do cache de build: um arquivo SQLite (WAL) com teto de tamanho e
 * descarte do menos usado (LRU). Vários processos podem usar ao mesmo tempo
 * (o check do snapshot e o da árvore viva): o SQLite serializa as escritas.
 *
 * Guarda só coisa pequena (resultado, lista de dependências), comprimida.
 * Artefato grande (asm, binário) NÃO entra: 91 GB em 19 h, nenhum lido.
 */
import { Database } from "bun:sqlite";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { dirname } from "node:path";

export interface BuildCacheStoreOptions {
  file: string;
  /** Teto do arquivo; acima dele o `prune` descarta os menos usados até 80%. */
  maxBytes: number;
  /** Entrada sem uso há mais que isso sai no `prune`. */
  maxAgeMs: number;
}

export interface PruneReport {
  removed: number;
  bytesBefore: number;
  bytesAfter: number;
}

export interface BuildCacheStore {
  readonly file: string;
  get(kind: string, key: string): string | null;
  /** Entradas cuja chave começa com `prefix`, da mais recente para a mais antiga. */
  getByPrefix(kind: string, prefix: string, limit: number): Array<{ key: string; value: string }>;
  put(kind: string, key: string, value: string): void;
  delete(kind: string, key: string): void;
  /** Bytes guardados (valores comprimidos). */
  storedBytes(): number;
  prune(): PruneReport;
  close(): void;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function openBuildCacheStore(options: BuildCacheStoreOptions): BuildCacheStore {
  mkdirSync(dirname(options.file), { recursive: true });
  const db = new Database(options.file, { create: true });
  db.exec("PRAGMA busy_timeout = 30000");
  // auto_vacuum só vale se definido antes da primeira tabela.
  db.exec("PRAGMA auto_vacuum = INCREMENTAL");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec(`CREATE TABLE IF NOT EXISTS entry (
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    value BLOB NOT NULL,
    bytes INTEGER NOT NULL,
    used INTEGER NOT NULL,
    PRIMARY KEY (kind, key)
  ) WITHOUT ROWID`);
  db.exec("CREATE INDEX IF NOT EXISTS entry_used ON entry (used)");

  const selectOne = db.query<{ value: Uint8Array }, [string, string]>(
    "SELECT value FROM entry WHERE kind = ? AND key = ?",
  );
  const selectPrefix = db.query<{ key: string; value: Uint8Array }, [string, string, string, number]>(
    "SELECT key, value FROM entry WHERE kind = ? AND key >= ? AND key < ? ORDER BY used DESC LIMIT ?",
  );
  const touch = db.query<never, [number, string, string]>("UPDATE entry SET used = ? WHERE kind = ? AND key = ?");
  const upsert = db.query<never, [string, string, Uint8Array, number, number]>(
    "INSERT OR REPLACE INTO entry (kind, key, value, bytes, used) VALUES (?, ?, ?, ?, ?)",
  );
  const remove = db.query<never, [string, string]>("DELETE FROM entry WHERE kind = ? AND key = ?");
  const total = db.query<{ total: number | null }, []>("SELECT SUM(bytes) AS total FROM entry");
  const expire = db.query<never, [number]>("DELETE FROM entry WHERE used < ?");
  const oldest = db.query<{ kind: string; key: string; bytes: number }, [number]>(
    "SELECT kind, key, bytes FROM entry ORDER BY used ASC LIMIT ?",
  );

  const decode = (value: Uint8Array): string => decoder.decode(Bun.inflateSync(value as Uint8Array<ArrayBuffer>));
  const storedBytes = (): number => total.get()?.total ?? 0;

  return {
    file: options.file,
    get(kind, key) {
      const row = selectOne.get(kind, key);
      if (!row) return null;
      touch.run(Date.now(), kind, key);
      return decode(row.value);
    },
    getByPrefix(kind, prefix, limit) {
      const rows = selectPrefix.all(kind, prefix, `${prefix}￿`, limit);
      const now = Date.now();
      return rows.map((row) => {
        touch.run(now, kind, row.key);
        return { key: row.key, value: decode(row.value) };
      });
    },
    put(kind, key, value) {
      const compressed = Bun.deflateSync(encoder.encode(value));
      upsert.run(kind, key, compressed, compressed.byteLength + key.length + kind.length, Date.now());
    },
    delete(kind, key) {
      remove.run(kind, key);
    },
    storedBytes,
    prune() {
      const bytesBefore = storedBytes();
      let removed = 0;
      db.transaction(() => {
        removed += expire.run(Date.now() - options.maxAgeMs).changes;
        let bytes = storedBytes();
        if (bytes <= options.maxBytes) return;
        const target = Math.floor(options.maxBytes * 0.8);
        while (bytes > target) {
          const batch = oldest.all(256);
          if (batch.length === 0) break;
          for (const row of batch) {
            remove.run(row.kind, row.key);
            removed += 1;
            bytes -= row.bytes;
            if (bytes <= target) break;
          }
        }
      })();
      if (removed > 0) db.exec("PRAGMA incremental_vacuum");
      return { removed, bytesBefore, bytesAfter: storedBytes() };
    },
    close() {
      try {
        db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      } catch {
        // outro processo segurando o WAL: ele trunca quando fechar
      }
      db.close();
    },
  };
}

/** Tamanho em disco do armazém (banco + WAL). */
export function storeFileBytes(file: string): number {
  let bytes = 0;
  for (const path of [file, `${file}-wal`, `${file}-shm`]) {
    try {
      bytes += statSync(path).size;
    } catch {
      // ausente
    }
  }
  return bytes;
}

export function removeStoreFiles(file: string): void {
  for (const path of [file, `${file}-wal`, `${file}-shm`]) rmSync(path, { force: true });
}
