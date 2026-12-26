// QUAIS SIMBOLOS FICAM VISIVEIS NUM `.so`/`.dylib`.
//
// Num artefato compartilhado toda funcao TS que nao e superficie publica vira
// `.hidden`, para o binario nao INTERPOR a libc — o caso que ja aconteceu foi o
// `signal()` de um framework ser chamado pela propria libc do sistema porque o
// simbolo estava exportado.
//
// O que e "superficie publica" NAO e decisao do compilador: e do projeto que esta
// sendo compilado. O prefixo do framework de UI ficava escrito aqui dentro, e com
// isso o ts-native sabia da existencia de um framework especifico — quem usa o
// compilador sozinho nao deveria nem ouvir falar dele.
//
// A lista padrao tem so o que e ABI DE PLATAFORMA (JNI) e ABI DO PROPRIO
// RUNTIME. Quem gera um bridge registra o seu prefixo antes de emitir.
const PLATFORM_ABI_PREFIXES = ["Java_"];
const PLATFORM_ABI_SYMBOLS = ["JNI_OnLoad"];

// ABI do runtime do proprio ts-native: outro objeto dentro do mesmo `.so` chama
// estes por nome, entao eles precisam de linkagem externa.
const RUNTIME_ABI_PREFIXES = ["ntsc_memory_snapshot_", "ntsc_gc_"];

const registeredPrefixes: string[] = [];

/**
 * Registra um prefixo de simbolo que deve continuar VISIVEL num artefato
 * compartilhado. Chamado por quem gera o bridge do host (por exemplo um
 * framework de UI que expoe `meuframework_*` para o app nativo carregar por
 * `dlsym`), antes da emissao.
 */
export function registerExportedSymbolPrefix(prefix: string): void {
  if (prefix.length === 0) return;
  if (registeredPrefixes.indexOf(prefix) >= 0) return;
  registeredPrefixes.push(prefix);
}

/** Usado pelos testes; nao ha caso de uso em build. */
export function clearRegisteredExportedSymbolPrefixes(): void {
  registeredPrefixes.length = 0;
}

/**
 * `true` quando o simbolo e superficie publica do artefato compartilhado.
 * `includeRuntimeAbi` cobre os simbolos que outro objeto do mesmo `.so` resolve
 * por nome; os backends que so precisam da superficie JNI passam `false`.
 */
export function isExportedSharedSymbol(symbol: string, includeRuntimeAbi: boolean): boolean {
  for (const prefix of PLATFORM_ABI_PREFIXES) {
    if (symbol.startsWith(prefix)) return true;
  }
  for (const known of PLATFORM_ABI_SYMBOLS) {
    if (symbol === known) return true;
  }
  for (const prefix of registeredPrefixes) {
    if (symbol.startsWith(prefix)) return true;
  }
  if (!includeRuntimeAbi) return false;
  for (const prefix of RUNTIME_ABI_PREFIXES) {
    if (symbol.startsWith(prefix)) return true;
  }
  return false;
}
