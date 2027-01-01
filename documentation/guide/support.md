# O que é suportado

Esta página é gerada por `bun run support-map`. Só a nota sobre o Windows, nos módulos, é escrita à mão:

- **JavaScript e TypeScript:** cada peça é compilada e executada, e a saída é comparada com a do Bun.
- **CSS e HTML:** cada peça é desenhada pelo motor e pelo Chrome. Conta como igual quando
  cada caixa está no lugar a menos de 0,25 px, a peça mudou o desenho nos dois, e nenhum quadrado de 8×8 pontos tem uma cor média distante mais
  de 24 níveis em 255 (40 onde há letras, que cada um suaviza do seu jeito).
- **Módulos, elementos, atributos e eventos:** os nomes vêm dos tipos do ts-native, do Node e do navegador.

`bun run support-map --check` falha se a página disser algo diferente do que acontece.

O que "ainda não" quer dizer:

- **Em JavaScript, o compilador recusa** e diz a linha, em vez de gerar um programa que faz outra coisa. Onde ele compila e responde diferente, a tabela diz isso.
- **Em CSS, o build do app para** e diz o arquivo, a linha e o que escrever no lugar. O pouco que ainda passa calado (KNOWN_ISSUES §695) não tem efeito, ou sai diferente do Chrome.

## A linguagem

<!-- map:language -->

### Valores e operadores

**Funciona:** `let`, `const`, `var` usado no próprio bloco, números, `NaN`, `Infinity`, `-0`, `**`, `%`, `<<`, `>>>`, `&`, `\|`, `^`, `~`, `??`, `?.`, `??=`, `\|\|=`, `&&=`, `typeof`, `in`, `instanceof`, `void`, template de texto, template com função (`tag`), desestruturar objeto e lista, com valor padrão e resto, espalhar objeto, lista e argumentos, chave calculada em literal, com constante, getter e setter em literal, `Symbol()` como valor, vírgula (`a, b`).

| Ainda não | O que acontece |
|---|---|
| `var` visto de fora do bloco | `var a` é usada fora do bloco que a declara; declare com `let` antes do bloco |
| `bigint` | O literal bigint `12345678901234567890n` não é suportado no ts-native: não há inteiro de tamanho livre, e 64 bits estourariam calados; `number` é exato até 2^53 (Number.MAX_SAFE_INTEGER); para mais, guarde em `string` ou em partes, e dinheiro em centavos |
| chave calculada em literal, com valor que muda | chave calculada em object literal só com uma constante no modo TS Native Strong; para chave que muda, use Map |
| `delete` de chave aberta | delete em propriedade não declarada "a" é proibido; para chaves que entram e saem use `Map` e `mapa.delete(chave)` |

### Fluxo

**Funciona:** `if`, `switch`, `? :`, `for`, `while`, `do`, `break`, `continue`, rótulos, `for...of` em lista, texto, `Map` e `Set`, `for...in`, `try`, `catch`, `finally`, `throw`, `new Error(texto, { cause })`, `using`, `await using`.

| Ainda não | O que acontece |
|---|---|
| `debugger` | `debugger` não existe num programa nativo; tire a linha, e para parar ali use um ponto de parada do `lldb` |

### Funções

**Funciona:** função, seta, valor padrão, resto, closure que guarda e muda variável, recursão e função usada antes de escrita, `async`, `await`, `for await`, função geradora (`function*`, `yield`), geradora assíncrona, `call`, `apply`, `bind`, `fn.name`, `fn.length`.

| Ainda não | O que acontece |
|---|---|
| `arguments` | `arguments` não é suportado no modo TS Native Strong; declare um parâmetro rest: `(...valores: number[])` |
| `eval`, `new Function` | `eval` é proibido no modo TS Native Strong; um programa nativo não compila texto: escreva a função no programa |

### Classes

**Funciona:** campos, construtor, métodos, `static`, herança, `super`, `abstract`, sobrescrita, `get` e `set`, `private`, `protected`, `readonly`, campos `#privados`, bloco `static { }`, estender `Error`, classe genérica, classe como expressão, iterador próprio (`[Symbol.iterator]`).

| Ainda não | O que acontece |
|---|---|
| estender `Map` ou `Set` | uma classe não pode estender `Map` no modo TS Native Strong; guarde o valor num campo da classe e chame os métodos dele |
| estender `Array` | uma classe não pode estender `Array` no modo TS Native Strong; guarde o valor num campo da classe e chame os métodos dele |
| `decorators` | decorators fora de native:jni ainda não são suportados no modo TS Native Strong; escreva uma função que receba o valor e chame-a |

### Tipos do TypeScript

**Funciona:** `interface`, `type`, união discriminada, genéricos com limite e inferência, `Partial`, `Pick`, `Omit`, `Record`, tipos mapeados e condicionais, `as const`, `satisfies`, `keyof`, funções de checagem (`x is T`), `x!`.

| Ainda não | O que acontece |
|---|---|
| `any` | uso de `any` é proibido no modo TS Native Strong; escreva o tipo, um tipo genérico, ou `unknown` e estreite com `typeof`, `instanceof` ou `in` |
| conversão sem prova (`as T`) | type assertion para/desde `unknown` é proibido no modo TS Native Strong; estreite o valor com `typeof`, `instanceof` ou `in`, ou leia o JSON já com o tipo: `JSON.parse<T>(texto)` |

### Módulos

**Funciona:** `import`, `export`, `export default`, `import type` e o tipo sem a palavra `type`, `import * as`, `enum`, `const enum`, `await` no topo do módulo.

| Ainda não | O que acontece |
|---|---|
| `namespace` | `namespace` com valores não é suportado no modo TS Native Strong; ponha o que há em `N` num arquivo e use `import * as N from "./arquivo.ts"` |
| `import()` | `import()` carrega um módulo com o programa rodando, e o programa nativo é montado inteiro na compilação; use `import` no topo do arquivo |
| `require`, `module.exports` | `require` não é suportado no ts-native; use `import` no topo do arquivo: `import { join } from "native:path"` |
| `import.meta.url` | `import.meta.url` não é suportado no ts-native; o programa é um arquivo só; o caminho dele é `process.execPath`, de native:process |

<!-- /map:language -->

## A biblioteca do JavaScript

<!-- map:library -->

### Array

**Funciona:** `at`, `concat`, `copyWithin`, `entries`, `every`, `fill`, `filter`, `find`, `findIndex`, `findLast`, `findLastIndex`, `flat`, `flatMap`, `forEach`, `includes`, `indexOf`, `join`, `keys`, `lastIndexOf`, `length`, `map`, `pop`, `push`, `reduce`, `reduceRight`, `reverse`, `shift`, `slice`, `some`, `sort`, `splice`, `toReversed`, `toSorted`, `toSpliced`, `toString`, `unshift`, `values`, `with`, `Array.from`, `Array.isArray`, `Array.of`.

| Ainda não | O que acontece |
|---|---|
| new Array(n) | `new Array(n)` faz uma lista com posições vazias, que são `undefined` com o tipo dizendo outra coisa; use `new Array<T>(n).fill(valor)`, `Array.from({ length: n }, () => valor)` ou `[]` e `push` |

### String

**Funciona:** `at`, `charAt`, `charCodeAt`, `codePointAt`, `concat`, `endsWith`, `includes`, `indexOf`, `isWellFormed`, `lastIndexOf`, length (texto ASCII), length (acento e emoji, em UTF-16), `localeCompare`, `match`, `matchAll`, `normalize`, `padEnd`, `padStart`, `repeat`, replace (texto e regex), `replaceAll`, `search`, `slice`, split (texto e regex), `startsWith`, `substring`, `toLocaleLowerCase`, `toLocaleUpperCase`, `toLowerCase`, `toUpperCase`, maiúscula e minúscula de letra acentuada, `trim`, `String.fromCharCode`, `String.fromCodePoint`, `String.raw`.

### Number, Math e BigInt

**Funciona:** toFixed, toString(base), toExponential, toPrecision, `toLocaleString`, toLocaleString: moeda, porcentagem, casas, Number(), parseInt, parseFloat, isNaN, isFinite, Number.isInteger, isSafeInteger, isNaN, isFinite, EPSILON, MAX_SAFE_INTEGER, Math: abs, ceil, floor, round, trunc, sign, min, max, sqrt, cbrt, hypot, pow, Math: sin, cos, tan, asin, acos, atan, atan2, exp, log, log2, log10, `Math.sinh`, `Math.cosh`, `Math.tanh`, `Math.asinh`, `Math.acosh`, `Math.atanh`, `Math.expm1`, `Math.log1p`, `Math.random`, `Math.imul`, `Math.clz32`, `Math.fround`.

| Ainda não | O que acontece |
|---|---|
| toLocaleString sem idioma | `toLocaleString` de um número precisa do idioma: `n.toLocaleString("pt-BR")`; sem ele o texto mudaria de uma máquina para outra |
| `BigInt()` | `BigInt` não é suportado no ts-native: não há inteiro de tamanho livre, e 64 bits estourariam calados; `number` é exato até 2^53 (Number.MAX_SAFE_INTEGER); para mais, guarde em `string` ou em partes, e dinheiro em centavos |

### Object e JSON

**Funciona:** Object.keys, values, entries, `Object.assign`, `Object.fromEntries`, `Object.freeze`, Object.freeze: escrever lança TypeError, `Object.hasOwn`, `Object.is`, `Object.create(null)`, Object.setPrototypeOf: `null` e a própria classe, `Object.getPrototypeOf`, Object.getPrototypeOf comparado, Object.defineProperty com `value`, `Object.groupBy`, `hasOwnProperty`, `structuredClone`, JSON.stringify (com `replacer` e espaços), JSON.parse com a forma conferida (`parse<T>`), JSON.parse com `reviver`.

| Ainda não | O que acontece |
|---|---|
| Object.create(outro objeto) | Object.create só aceita `null`: um objeto que herda de outro em execução não é suportado no ts-native, porque o tipo não diz de onde vem cada propriedade; use `class … extends`, ou copie com { ...base } |
| Object.setPrototypeOf: outra classe | Object.setPrototypeOf que muda a classe de um objeto já criado não é suportado no ts-native, porque o tipo dele deixaria de ser verdade; use `class … extends`, ou crie outro objeto. Valem `null` e `Object.prototype` num objeto comum, e a própria classe: `Object.setPrototypeOf(this, new.target.prototype)` |
| Object.defineProperty com `get` ou `writable: false` | Object.defineProperty com `writable` diferente de `true` não é suportado no ts-native: toda propriedade se escreve, se lista e se apaga conforme o tipo; use `readonly` no tipo, `Object.freeze` ou um campo `#privado` |

### Map, Set e referências fracas

**Funciona:** Map: get, set, has, delete, size, clear, forEach, keys, values, entries, `Map.groupBy`, Set: add, has, delete, size, clear, forEach, values, Set: union, intersection, difference, isSubsetOf.

| Ainda não | O que acontece |
|---|---|
| WeakMap, WeakSet | `WeakMap` não é suportado no ts-native; guarde num `Map` ou `Set` (native:map, native:set) e tire com `delete` quando não precisar mais |
| WeakRef, FinalizationRegistry | `WeakRef` não é suportado no ts-native; guarde o próprio valor, e tire a referência quando não precisar mais |
| Proxy, Reflect | `Proxy` não é suportado no ts-native; escreva uma classe ou um objeto com `get` e `set` |

### Promise e tempo

**Funciona:** new Promise, then, catch, finally, `Promise.all`, `Promise.allSettled`, `Promise.race`, `Promise.any`, `Promise.withResolvers`, `queueMicrotask`, setTimeout, setInterval, clearInterval, setImmediate, Date: ler, escrever em UTC, `toISOString`, `Date.UTC`, `Date.parse`, Date: hora local, `setDate`, `setHours`, Date: `toLocaleString`, `toLocaleDateString` e `toLocaleTimeString` com idioma, opções e `timeZone`, Intl.DateTimeFormat: `format`, `formatToParts`, `dateStyle`, `timeStyle`, campos, `hour12`, `timeZone`, Intl.NumberFormat: `format`, `formatToParts`, moeda, porcentagem, sinal, `notation: "compact"`.

| Ainda não | O que acontece |
|---|---|
| `Intl.Segmenter` | `Intl.Segmenter` não é suportado no ts-native; há `Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.PluralRules`, `Intl.RelativeTimeFormat`, `Intl.ListFormat`, `Intl.Collator`, `Intl.DisplayNames` |
| `Temporal` | `Temporal` não é suportado no ts-native; use `Date`, de native:date, e para medir tempo `performance.now()`, de native:performance |

### RegExp

**Funciona:** test, exec, grupos, flags `g`, `i`, `m`, `s`, preguiçoso, `(?:)`, `(?=)`, `(?!)`, `\b`, `\1`, olhar para trás (`(?<=)`, `(?<!)`), grupo com nome (`(?<nome>)`), `match.index`, `match.indices` (flag `d`), flag `u` e `\p{…}`, flag `y`, `new RegExp(texto)`.

### Bytes, texto e rede

**Funciona:** Uint8Array: criar, ler, escrever, `set`, `subarray`, `slice`, Int8, Uint8Clamped, Int16, Uint16, Int32, Uint32, Float32Array, Float64Array, `ArrayBuffer`, `DataView`, TextEncoder, TextDecoder, encodeURIComponent, decodeURIComponent, encodeURI, URL, URLSearchParams, AbortController, AbortSignal, Event, EventTarget, CustomEvent, fetch, Headers, Request, Response, FormData, Blob, ReadableStream, WritableStream, TransformStream, `WebSocket`, `EventSource`.

| Ainda não | O que acontece |
|---|---|
| BigInt64Array, BigUint64Array | `BigInt64Array` não é suportado no ts-native; use `Float64Array` (exato até 2^53) ou duas partes de 32 bits em `Uint32Array` |
| `SharedArrayBuffer` | `SharedArrayBuffer` não é suportado no ts-native; as threads não dividem memória: mande e receba valores com `background`, `parallel` ou `worker`, de native:threads |
| `Atomics` | `Atomics` não é suportado no ts-native; as threads não dividem memória: mande e receba valores com `background`, `parallel` ou `worker`, de native:threads |
| atob, btoa | `btoa` exige import explícito de native:buffer (ex.: import { btoa } from "native:buffer") |
| `crypto` global: getRandomValues, randomUUID (em `native:crypto` há `randomUUID`), `crypto.subtle` | `crypto` exige import explícito de native:crypto (ex.: import { crypto } from "native:crypto") |
| `WebAssembly` | `WebAssembly` não é suportado no ts-native; o programa já é nativo; para usar código C, `import` do cabeçalho com `c:` ou native:ffi |
| `localStorage` | `localStorage` não é suportado no ts-native; num app, ponha `native-app` nas dependências do package.json, que o dá; num programa de terminal, guarde num arquivo com native:fs |

<!-- /map:library -->

## Módulos do Node

<!-- map:modules -->

Um módulo do Node se importa com `native:` no lugar de `node:`. Os nomes são os do Node v22.22.2; os que o ts-native tem passam todos pelo compilador. Ter o nome não quer dizer ter todas as opções dele: o quanto os testes do próprio Node passam está em [NODE_COMPAT](../reference/NODE_COMPAT.md).

| Módulo | Nomes | Tem | Ainda não |
|---|---|---|---|
| `native:assert` | 19 de 22 | `AssertionError`, `deepEqual`, `deepStrictEqual`, `doesNotMatch`, `doesNotReject`, `doesNotThrow`, `equal`, `fail`, `ifError`, `match`, `notDeepEqual`, `notDeepStrictEqual`, `notEqual`, `notStrictEqual`, `ok`, `rejects`, `strict`, `strictEqual`, `throws` | `Assert`, `CallTracker`, `partialDeepStrictEqual` |
| `native:buffer` | 8 de 14 | `Blob`, `Buffer`, `File`, `atob`, `btoa`, `isAscii`, `isUtf8`, `transcode` | `INSPECT_MAX_BYTES`, `SlowBuffer`, `constants`, `kMaxLength`, `kStringMaxLength`, `resolveObjectURL` |
| `native:child_process` | 8 de 8 | `ChildProcess`, `exec`, `execFile`, `execFileSync`, `execSync`, `fork`, `spawn`, `spawnSync` | nada |
| `native:console` | 22 de 25 | `assert`, `clear`, `count`, `countReset`, `debug`, `dir`, `dirxml`, `error`, `group`, `groupCollapsed`, `groupEnd`, `info`, `log`, `profile`, `profileEnd`, `table`, `time`, `timeEnd`, `timeLog`, `timeStamp`, `trace`, `warn` | `Console`, `context`, `createTask` |
| `native:crypto` | 23 de 67 | `Cipheriv`, `Hash`, `Hmac`, `KeyObject`, `Sign`, `Verify`, `X509Certificate`, `constants`, `createCipheriv`, `createDecipheriv`, `createHash`, `createHmac`, `createSign`, `createVerify`, `getCiphers`, `getFips`, `getHashes`, `publicEncrypt`, `randomBytes`, `randomInt`, `randomUUID`, `scryptSync`, `timingSafeEqual` | `Certificate`, `Cipher`, `Decipher`, `Decipheriv`, `DiffieHellman`, `DiffieHellmanGroup`, `ECDH`, `checkPrime`, `checkPrimeSync`, `createDiffieHellman`, `createDiffieHellmanGroup`, `createECDH`, `createPrivateKey`, `createPublicKey`, `createSecretKey`, `diffieHellman`, `generateKey`, `generateKeyPair`, `generateKeyPairSync`, `generateKeySync`, `generatePrime`, `generatePrimeSync`, `getCipherInfo`, `getCurves`, `getDiffieHellman`, `getRandomValues`, `hash`, `hkdf`, `hkdfSync`, `pbkdf2`, `pbkdf2Sync`, `privateDecrypt`, `privateEncrypt`, `publicDecrypt`, `randomFill`, `randomFillSync`, `scrypt`, `secureHeapUsed`, `setEngine`, `setFips` e mais 4 |
| `native:dgram` | 2 de 2 | `Socket`, `createSocket` | nada |
| `native:dns` | 29 de 50 | `ADDRCONFIG`, `ALL`, `BADFAMILY`, `BADFLAGS`, `BADHINTS`, `BADNAME`, `BADQUERY`, `BADRESP`, `BADSTR`, `CANCELLED`, `CONNREFUSED`, `DESTRUCTION`, `EOF`, `FILE`, `FORMERR`, `NODATA`, `NOMEM`, `NONAME`, `NOTFOUND`, `NOTIMP`, `NOTINITIALIZED`, `REFUSED`, `SERVFAIL`, `TIMEOUT`, `V4MAPPED`, `getDefaultResultOrder`, `lookup`, `promises`, `setDefaultResultOrder` | `ADDRGETNETWORKPARAMS`, `LOADIPHLPAPI`, `Resolver`, `getServers`, `lookupService`, `resolve`, `resolve4`, `resolve6`, `resolveAny`, `resolveCaa`, `resolveCname`, `resolveMx`, `resolveNaptr`, `resolveNs`, `resolvePtr`, `resolveSoa`, `resolveSrv`, `resolveTlsa`, `resolveTxt`, `reverse`, `setServers` |
| `native:events` | 5 de 15 | `EventEmitter`, `getEventListeners`, `listenerCount`, `on`, `once` | `EventEmitterAsyncResource`, `addAbortListener`, `captureRejectionSymbol`, `captureRejections`, `defaultMaxListeners`, `errorMonitor`, `getMaxListeners`, `init`, `setMaxListeners`, `usingDomains` |
| `native:fs` | 72 de 105 | `Dir`, `Dirent`, `ReadStream`, `Stats`, `WriteStream`, `access`, `accessSync`, `appendFile`, `appendFileSync`, `chmod`, `chmodSync`, `close`, `closeSync`, `constants`, `copyFile`, `copyFileSync`, `cp`, `cpSync`, `createReadStream`, `createWriteStream`, `exists`, `existsSync`, `fstat`, `fstatSync`, `fsync`, `fsyncSync`, `ftruncate`, `ftruncateSync`, `link`, `linkSync`, `lstat`, `lstatSync`, `mkdir`, `mkdirSync`, `mkdtemp`, `mkdtempSync`, `open`, `openSync`, `opendir`, `opendirSync`, `read`, `readFile`, `readFileSync`, `readSync`, `readdir`, `readdirSync`, `readlink`, `readlinkSync`, `readv`, `readvSync`, `realpath`, `realpathSync`, `rename`, `renameSync`, `rm`, `rmSync`, `rmdir`, `rmdirSync`, `stat`, `statSync`, `symlink`, `symlinkSync`, `truncate`, `truncateSync`, `unlink`, `unlinkSync`, `write`, `writeFile`, `writeFileSync`, `writeSync`, `writev`, `writevSync` | `F_OK`, `FileReadStream`, `FileWriteStream`, `R_OK`, `W_OK`, `X_OK`, `chown`, `chownSync`, `fchmod`, `fchmodSync`, `fchown`, `fchownSync`, `fdatasync`, `fdatasyncSync`, `futimes`, `futimesSync`, `glob`, `globSync`, `lchmod`, `lchmodSync`, `lchown`, `lchownSync`, `lutimes`, `lutimesSync`, `openAsBlob`, `promises`, `statfs`, `statfsSync`, `unwatchFile`, `utimes`, `utimesSync`, `watch`, `watchFile` |
| `native:http` | 16 de 19 | `Agent`, `ClientRequest`, `IncomingMessage`, `METHODS`, `OutgoingMessage`, `STATUS_CODES`, `Server`, `ServerResponse`, `createServer`, `get`, `globalAgent`, `maxHeaderSize`, `request`, `setMaxIdleHTTPParsers`, `validateHeaderName`, `validateHeaderValue` | `CloseEvent`, `MessageEvent`, `WebSocket` |
| `native:http2` | 11 de 11 | `Http2ServerRequest`, `Http2ServerResponse`, `connect`, `constants`, `createSecureServer`, `createServer`, `getDefaultSettings`, `getPackedSettings`, `getUnpackedSettings`, `performServerHandshake`, `sensitiveHeaders` | nada |
| `native:https` | 6 de 6 | `Agent`, `Server`, `createServer`, `get`, `globalAgent`, `request` | nada |
| `native:net` | 14 de 15 | `BlockList`, `Server`, `Socket`, `SocketAddress`, `connect`, `createConnection`, `createServer`, `getDefaultAutoSelectFamily`, `getDefaultAutoSelectFamilyAttemptTimeout`, `isIP`, `isIPv4`, `isIPv6`, `setDefaultAutoSelectFamily`, `setDefaultAutoSelectFamilyAttemptTimeout` | `Stream` |
| `native:os` | 16 de 23 | `EOL`, `arch`, `cpus`, `devNull`, `endianness`, `freemem`, `homedir`, `hostname`, `loadavg`, `networkInterfaces`, `platform`, `release`, `tmpdir`, `totalmem`, `type`, `uptime` | `availableParallelism`, `constants`, `getPriority`, `machine`, `setPriority`, `userInfo`, `version` |
| `native:path` | 14 de 16 | `basename`, `delimiter`, `dirname`, `extname`, `format`, `isAbsolute`, `join`, `normalize`, `parse`, `posix`, `relative`, `resolve`, `sep`, `toNamespacedPath` | `matchesGlob`, `win32` |
| `native:performance` (no Node, `perf_hooks`) | 2 de 11 | `PerformanceObserver`, `performance` | `Performance`, `PerformanceEntry`, `PerformanceMark`, `PerformanceMeasure`, `PerformanceObserverEntryList`, `PerformanceResourceTiming`, `constants`, `createHistogram`, `monitorEventLoopDelay` |
| `native:process` | 32 de 68 | `arch`, `argv`, `argv0`, `chdir`, `config`, `cpuUsage`, `cwd`, `emitWarning`, `env`, `execArgv`, `execPath`, `exit`, `exitCode`, `features`, `getgid`, `getuid`, `hrtime`, `kill`, `memoryUsage`, `nextTick`, `pid`, `platform`, `ppid`, `reallyExit`, `release`, `resourceUsage`, `stderr`, `stdin`, `stdout`, `uptime`, `version`, `versions` | `abort`, `allowedNodeEnvironmentFlags`, `assert`, `availableMemory`, `binding`, `constrainedMemory`, `debugPort`, `dlopen`, `domain`, `execve`, `finalization`, `getActiveResourcesInfo`, `getBuiltinModule`, `getegid`, `geteuid`, `getgroups`, `hasUncaughtExceptionCaptureCallback`, `initgroups`, `loadEnvFile`, `moduleLoadList`, `noProcessWarnings`, `openStdin`, `ref`, `report`, `setSourceMapsEnabled`, `setUncaughtExceptionCaptureCallback`, `setegid`, `seteuid`, `setgid`, `setgroups`, `setuid`, `sourceMapsEnabled`, `threadCpuUsage`, `title`, `umask`, `unref` |
| `native:querystring` | 7 de 7 | `decode`, `encode`, `escape`, `parse`, `stringify`, `unescape`, `unescapeBuffer` | nada |
| `native:stream` | 11 de 20 | `Duplex`, `PassThrough`, `Readable`, `Stream`, `Transform`, `Writable`, `duplexPair`, `finished`, `getDefaultHighWaterMark`, `pipeline`, `setDefaultHighWaterMark` | `addAbortSignal`, `compose`, `destroy`, `isDestroyed`, `isDisturbed`, `isErrored`, `isReadable`, `isWritable`, `promises` |
| `native:buffer` (no Node, `string_decoder`) | 1 de 1 | `StringDecoder` | nada |
| `native:timers` | 6 de 10 | `clearImmediate`, `clearInterval`, `clearTimeout`, `setImmediate`, `setInterval`, `setTimeout` | `active`, `enroll`, `promises`, `unenroll` |
| `native:timers/promises` | 3 de 4 | `scheduler`, `setImmediate`, `setTimeout` | `setInterval` |
| `native:tls` | 18 de 19 | `CLIENT_RENEG_LIMIT`, `CLIENT_RENEG_WINDOW`, `DEFAULT_CIPHERS`, `DEFAULT_ECDH_CURVE`, `DEFAULT_MAX_VERSION`, `DEFAULT_MIN_VERSION`, `Server`, `TLSSocket`, `checkServerIdentity`, `connect`, `convertALPNProtocols`, `createSecureContext`, `createSecurePair`, `createServer`, `getCACertificates`, `getCiphers`, `rootCertificates`, `setDefaultCACertificates` | `SecureContext` |
| `native:url` | 9 de 13 | `URL`, `URLSearchParams`, `Url`, `fileURLToPath`, `format`, `parse`, `pathToFileURL`, `resolve`, `urlToHttpOptions` | `domainToASCII`, `domainToUnicode`, `fileURLToPathBuffer`, `resolveObject` |
| `native:util` | 14 de 46 | `TextDecoder`, `TextEncoder`, `callbackify`, `debug`, `debuglog`, `deprecate`, `format`, `inspect`, `isDeepStrictEqual`, `parseArgs`, `promisify`, `stripVTControlCharacters`, `styleText`, `types` | `MIMEParams`, `MIMEType`, `aborted`, `diff`, `formatWithOptions`, `getCallSite`, `getCallSites`, `getSystemErrorMap`, `getSystemErrorMessage`, `getSystemErrorName`, `inherits`, `isArray`, `isBoolean`, `isBuffer`, `isDate`, `isError`, `isFunction`, `isNull`, `isNullOrUndefined`, `isNumber`, `isObject`, `isPrimitive`, `isRegExp`, `isString`, `isSymbol`, `isUndefined`, `log`, `parseEnv`, `setTraceSigInt`, `toUSVString`, `transferableAbortController`, `transferableAbortSignal` |
| `native:threads` (no Node, `worker_threads`) | 0 de 20 | outra API: ver o guia | `BroadcastChannel`, `MessageChannel`, `MessagePort`, `SHARE_ENV`, `Worker`, `getEnvironmentData`, `isInternalThread`, `isMainThread`, `isMarkedAsUntransferable`, `markAsUncloneable`, `markAsUntransferable`, `moveMessagePortToContext`, `parentPort`, `postMessageToThread`, `receiveMessageOnPort`, `resourceLimits`, `setEnvironmentData`, `threadId`, `threadName`, `workerData` |

**Módulos do Node que ainda não existem:** `async_hooks`, `cluster`, `diagnostics_channel`, `dns/promises`, `domain`, `fs/promises`, `inspector`, `inspector/promises`, `module`, `punycode`, `readline`, `readline/promises`, `repl`, `stream/consumers`, `stream/promises`, `stream/web`, `trace_events`, `tty`, `util/types`, `v8`, `vm`, `wasi`, `zlib`.

**Módulos só do ts-native:** `native:date`, `native:ffi`, `native:jni`, `native:json`, `native:link`, `native:map`, `native:mem`, `native:objects`, `native:react`, `native:set`, `native:string`, `native:test`, `native:time`, `native:u32`, e as pontes `apple:` e `android:` para as classes do sistema.

<!-- /map:modules -->

**No Windows**, `native:net`, `native:http`, `native:https`, `native:tls`, `native:http2` e `native:dns` foram executados num PC, um programa de cada, com a mesma
saída do Node. `native:dgram`, `native:child_process` e `process.stdin` não compilam ([KNOWN_ISSUES](../reference/KNOWN_ISSUES.md) §530).

**Em app com janela**, os sockets foram executados no macOS, no Android e no Windows; no iOS usam o caminho do macOS. `connect` por nome espera o DNS na thread da
interface: prefira o IP ([KNOWN_ISSUES](../reference/KNOWN_ISSUES.md) §541).

## O que o app pede ao sistema

"Sim" diz que o pacote tem o código daquele sistema, ou que é só TypeScript e serve em todos; o que cada um faz está em [NATIVE_INTEROP](../reference/NATIVE_INTEROP.md).

O `native-firebase` (login, Firestore e Realtime Database) tem página própria, com o que falta provar em cada sistema: [Firebase](firebase.md).

<!-- map:system -->

| Pacote | Dá | macOS | Windows | Android | iOS |
|---|---|---|---|---|---|
| `native-app` | `openLink`, `quitApp` | sim | sim | sim | sim |
| `native-app/storage` | `atEnd`, `createKv`, `dataFolder`, `deleteKv`, `deleteStore`, `existsKv`, `openStore` | sim | sim | sim | sim |
| `native-app/activity` | `isActive`, `onActiveChange` | sim | sim | sim | sim |
| `native-app/links` | `onLink` | sim | sim | sim | sim |
| `native-app/files` | `atEnd`, `fileAt`, `privateFolder` | sim | sim | sim | sim |
| `native-app/win32` | `childWindow`, `destroyWindow`, `enableWindow`, `onControl`, `sendMessage` | não é daqui | sim | não é daqui | não é daqui |
| `native-app/opened` | `SERVICE`, `WOKEN`, `opened` | sim | sim | sim | sim |
| `native-app/local-storage` | `localStorage` | sim | sim | sim | sim |
| `native-axios` | `AxiosError`, `AxiosHeaders`, `CanceledError`, `HttpStatusCode`, `all`, `create`, `default`, `isAxiosError`, `isCancel`, `mergeConfig`, `toFormData` | sim | sim | sim | sim |
| `native-background` | `BackgroundService`, `background`, `registerBackground` | sim | sim | sim | sim |
| `native-background/opened` | `SERVICE`, `opened`, `writtenName` | sim | sim | sim | sim |
| `native-background/tick` | `driveBackground`, `needTurns` | não é daqui | não é daqui | sim | sim |
| `native-clipboard` | `readClipboard`, `writeClipboard` | sim | sim | sim | sim |
| `native-file-picker` | `FilePickerError`, `pickFile`, `pickFiles` | sim | sim | sim | sim |
| `native-image` | `crop`, `decodeImage`, `encodeJpeg`, `encodePng`, `resize` | sim | sim | sim | sim |
| `native-kv` | `diskAt`, `kvOver`, `openKvAt`, `openedAt`, `textImage` | sim | sim | sim | sim |
| `native-query` | `CancelledError`, `InfiniteQueryObserver`, `MutationCache`, `MutationObserver`, `QueriesObserver`, `QueryCache`, `QueryClient`, `QueryObserver`, `focusManager`, `hashKey`, `infiniteQueryOptions`, `isCancelledError`, `keepPreviousData`, `matchMutation`, `matchQuery`, `mutationOptions`, `notifyManager`, `onlineManager`, `partialMatchKey`, `queryOptions`, `replaceEqualDeep`, `skipToken`, `timeoutManager` | sim | sim | sim | sim |
| `native-secrets` | `readSecret`, `removeSecret`, `writeSecret` | sim | sim | sim | sim |
| `native-store` | `createStore` | sim | sim | sim | sim |
| `native-store/middleware` | `combine`, `createJSONStorage`, `persist`, `redux`, `subscribeWithSelector` | sim | sim | sim | sim |
| `native-store/same` | `same` | sim | sim | sim | sim |
| `native-store/shallow` | `shallow` | sim | sim | sim | sim |

<!-- /map:system -->

## CSS

Numa folha do app, a propriedade ou o valor que o motor não lê para a compilação, com o arquivo, a linha e o que escrever no lugar (KNOWN_ISSUES §695, que diz o que ainda passa em silêncio).

<!-- map:css -->

### Caixa e tamanho

**Igual ao Chrome:** `width: 50%`, `height: 30px`, `min-width: 80px`, `max-width: 20px`, `min-height: 50px`, `max-height: 10px`, `margin: 4px 8px`, `margin: 0 auto`, `margin-left: -10px`, `margin-inline: 12px`, `margin-block-start: 9px`, `padding: 10px`, `padding-inline-start: 14px`, `box-sizing: border-box; padding: 20px`, `aspect-ratio: 3 / 1; height: auto`, `width: calc(100% - 30px)`, `width: min(70px, 90%)`, `width: max(20px, 60%)`, `width: clamp(10px, 70%, 60px)`, `width: 3rem`, `width: 2em`, `width: 10vw`, `height: 5vh`, `width: 6vmin`, `width: 6vmax`, `height: 4dvh`, `width: 4ch`, `width: 4ex`, `width: 2cm`, `width: 1in`, `width: 40pt`, `inline-size: 70px`, `block-size: 12px`, `border: 3px solid #0a7`, `border-width: 1px 6px; border-style: solid`, `border-top: 5px solid #d20`, `border-inline-start: 5px solid #d20`, `border: 4px dashed #000`, `border: 4px dotted #000`, `border: 6px double #000`, `border: 6px groove #888`, `border: 6px inset #888`, `border-radius: 12px`, `border-radius: 50%`, `border-radius: 20px 4px`, `border-start-start-radius: 14px`, `outline: 3px solid #d20`, `outline: 2px dashed #d20; outline-offset: 4px`, `visibility: hidden`, `opacity: 0.4`, `width: fit-content`, `width: min-content`, `width: max-content`.

**Ainda não, e o build recusa:** `border-radius: 30px / 10px`, `zoom: 1.5`.

### Posição e camadas

**Igual ao Chrome:** `position: relative; top: 6px; left: 9px`, `position: absolute; right: 4px; bottom: 6px`, `position: absolute; inset: 8px; width: auto; height: auto`, `position: absolute; inset-inline-start: 40px`, `position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%)`, `position: sticky`, `z-index`, `overflow: hidden; height: 20px`, `overflow: clip; height: 20px`.

**Ainda não, e o build recusa:** `float: right`, `clear: both`.

### Display

**Igual ao Chrome:** `display: none`, `display: flex`, `display: inline-flex`, `display: grid; grid-template-columns: 1fr 1fr`, `display: inline-grid; grid-template-columns: 20px 20px`, `display: inline-block; width: auto`, `display: flow-root`, `display: table`, `display: inline-block (filhos)`, `display: table-cell (filhos)`.

**Ainda não, e o build recusa:** `display: contents`, `columns: 2`.

**Ainda não, e passa sem aviso:** `display: list-item` (sai diferente).

### Flexbox

**Igual ao Chrome:** `flex-direction: row-reverse`, `flex-direction: column; align-items: flex-end`, `flex-direction: column-reverse`, `flex-wrap: wrap; width: 50px`, `flex-wrap: wrap-reverse; width: 50px`, `flex-flow: column wrap; height: 40px`, `justify-content: center`, `justify-content: flex-end`, `justify-content: space-between`, `justify-content: space-around`, `justify-content: space-evenly`, `align-items: center`, `align-items: flex-end`, `align-items: baseline`, `align-content: center; flex-wrap: wrap; width: 50px`, `gap: 8px`, `row-gap: 9px; flex-direction: column`, `place-content: center end`, `flex: 1`, `flex: 2 1 10px`, `flex-grow: 1`, `flex-shrink: 0; width: 90px`, `flex-basis: 40px`, `align-self: flex-end`, `order: 5`, `margin-left: auto`.

### Grid

**Igual ao Chrome:** `grid-template-columns: 30px 1fr`, `grid-template-columns: repeat(3, 1fr)`, `grid-template-columns: repeat(auto-fill, 30px)`, `grid-template-columns: repeat(auto-fit, minmax(20px, 1fr))`, `grid-template-columns: minmax(10px, 1fr) 2fr`, `grid-template-columns: fit-content(40px) 1fr`, `grid-template-rows: 10px 30px`, `grid-auto-rows: 9px`, `grid-auto-columns: 25px; grid-auto-flow: column`, `grid-template-columns: 1fr 1fr; gap: 6px`, `grid-template-columns: 1fr 1fr; justify-items: center`, `grid-template-columns: 1fr 1fr; align-items: end`, `grid-template-columns: 20px 20px; justify-content: center`, `grid-template: 20px 20px / 1fr 1fr`, `grid: auto-flow / 1fr 1fr`, `grid-auto-flow: dense`, `grid-column: 2`, `grid-column: 1 / span 2`, `grid-row: 2`, `grid-row: 1 / 3`, `grid-area: 2 / 1`, `justify-self: end`, `align-self: center`, `grid-column: 1 / -1`, `grid-template-areas`, `nome de linha: [meio]`, `grid-template-columns: subgrid`.

### Texto

**Igual ao Chrome:** `text-decoration: underline`, `text-decoration: line-through #d20`, `text-decoration: overline`, `text-decoration: underline wavy`, `text-decoration: underline dotted`, `text-decoration-thickness: 10px; text-decoration-line: underline`, `text-underline-offset: 14px; text-decoration-line: underline`, `color: #d20`, `font-size: 20px`, `font-size: larger`, `font-weight: 700`, `font: 700 18px/1.2 Roboto`, `line-height: 2`, `line-height: 24px`, `letter-spacing: 3px`, `text-align: center`, `text-align: right`, `text-align: end`, `text-align: justify; width: 90px`, `text-align-last: right`, `text-indent: 14px`, `text-transform: uppercase`, `text-transform: capitalize`, `text-shadow: 2px 3px 0 #d20`, `white-space: nowrap`, `white-space: pre`, `white-space: pre-wrap; width: 90px`, `overflow: hidden; white-space: nowrap; text-overflow: ellipsis; width: 60px`, `display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden`, `word-break: break-all; width: 34px`, `overflow-wrap: anywhere; width: 30px`, `vertical-align: middle`, `vertical-align: super`.

**Ainda não, e o build recusa:** `word-spacing: 9px`, `text-wrap: nowrap`, `font-variant: small-caps`, `direction: rtl`, `writing-mode: vertical-rl`, `-webkit-text-stroke: 1px #d20`, `text-emphasis: dot`.

**Ainda não, e passa sem aviso:** `font-style: italic, com fonte sem letra itálica`.

### Fundo

**Igual ao Chrome:** `background: #0a7`, `background-color: transparent`, `background: linear-gradient(#d20, #02d)`, `background: linear-gradient(45deg, #d20 20%, #02d 80%)`, `background: linear-gradient(to right, #d20, #fff, #02d)`, `background: repeating-linear-gradient(90deg, #d20 0 6px, #fff 6px 12px)`, `background: radial-gradient(#d20, #02d)`, `background: radial-gradient(circle at top left, #d20, #02d)`, `background: conic-gradient(#d20, #02d)`, `background: repeating-radial-gradient(#d20 0 5px, #fff 5px 10px)`, `background: linear-gradient(#d20, #d20) no-repeat 5px 5px / 12px 9px`, `background: linear-gradient(#d20, #d20) repeat-x 0 5px / 12px 9px`, `background: linear-gradient(90deg, #d20, #fff) 0 0 / 10px 10px space`, `background: linear-gradient(#d20, #d20) no-repeat 0 0 / 10px 50%, #02d`, `background: linear-gradient(#d20, #02d) content-box; padding: 8px`, `background-clip: content-box; padding: 8px`, `background: linear-gradient(#d20, #02d); background-origin: content-box; padding: 9px; background-repeat: no-repeat`.

**Ainda não, e o build recusa:** `background: linear-gradient(90deg, #d20, #fff); background-attachment: fixed`, `background: linear-gradient(#d20, #02d), #0a7; background-blend-mode: multiply`.

**Ainda não, e passa sem aviso:** `background: linear-gradient(90deg, #d20, #02d); background-clip: text; color: transparent` (sai diferente).

### Efeitos

**Igual ao Chrome:** `box-shadow: 4px 6px 0 #d20`, `box-shadow: 0 4px 10px rgba(0, 0, 0, 0.6)`, `box-shadow: 0 0 0 5px #0a7`, `box-shadow: inset 0 0 8px #000`, `box-shadow: 3px 3px 0 #d20, -3px -3px 0 #02d`, `filter: blur(3px)`, `filter: brightness(0.5)`, `filter: contrast(0.4)`, `filter: grayscale(1)`, `filter: hue-rotate(120deg)`, `filter: invert(1)`, `filter: opacity(0.4)`, `filter: saturate(0.2)`, `filter: sepia(1)`, `filter: drop-shadow(4px 4px 0 #d20)`, `clip-path: circle(12px)`, `clip-path: inset(6px 10px round 4px)`, `backdrop-filter: blur(4px)`.

**Ainda não, e o build recusa:** `clip-path: polygon(50% 0, 100% 100%, 0 100%)`, `mask-image: linear-gradient(#000, transparent)`, `mix-blend-mode: multiply`.

### Transformação

**Igual ao Chrome:** `transform: translate(12px, 8px)`, `transform: translateX(50%)`, `transform: rotate(20deg)`, `transform: scale(1.4)`, `transform: scale(0.5, 1.2)`, `transform: skewX(20deg)`, `transform: skew(10deg, 8deg)`, `transform: matrix(1, 0.2, 0.1, 1, 5, 4)`, `transform: rotate(30deg); transform-origin: top left`, `transform: translate3d(9px, 9px, 0)`, `translate: 10px 6px`, `rotate: 25deg`, `scale: 1.3`.

**Ainda não, e o build recusa:** `offset-path: path('M0 0 L40 20'); offset-distance: 50%`.

**Ainda não, e passa sem aviso:** `transform: perspective(90px) rotateY(50deg)`, `transform: rotateX(60deg)`.

### Cores

**Igual ao Chrome:** `background: red`, `background: #0a7c`, `background: rgb(200 40 10)`, `background: rgba(200, 40, 10, 0.5)`, `background: hsl(140 80% 40%)`, `background: hwb(200 20% 10%)`, `background: lab(50% 60 30)`, `background: lch(50% 80 40)`, `background: oklab(60% 0.1 0.1)`, `background: oklch(60% 0.2 140)`, `background: color(display-p3 0.2 0.7 0.3)`, `background: color-mix(in srgb, #d20, #02d)`, `background: color-mix(in oklch, #d20 30%, #02d)`, `background: rgb(from #d20 r g 200)`, `color: #0a7; background: currentColor`, `background: light-dark(#d20, #02d)`.

**Ainda não, e passa sem aviso:** `background: Highlight` (sai diferente).

### Valores

**Igual ao Chrome:** `var(--cor)`, `var(--falta, #0a7)`, `env(safe-area-inset-top, 12px)`, `inherit`, `initial`, `unset`, `revert`, `all: unset`, `!important`, `width: round(47px, 10px)`, `width: calc(10px * sin(90deg) + 50px)`, `width: calc(sqrt(16) * 5px)`, `width: abs(-70px)`, `attr(id)`.

**Ainda não, e o build recusa:** `@property`.

**Ainda não, e passa sem aviso:** `width: if(media(width > 1px): 80px; else: 10px)` (sai diferente).

### Seletores

**Igual ao Chrome:** `> filho`, `descendente`, `+ vizinho`, `~ irmãos`, `*`, `:first-child`, `:last-child`, `:nth-child(2n+1)`, `:nth-child(2 of .b)`, `:nth-last-child(1)`, `:nth-of-type(2)`, `:first-of-type`, `:only-child`, `:empty`, `:not(:first-child)`, `:is(.a, .b)`, `:where(.b)`, `:root`, `[class]`, `[class~="b"]`, `[class^="b"]`, `[class*="b"]`, `[class="B" i]`, `:dir(ltr)`, `:lang(pt)`, `::before`, `::after`, `aninhado: & > div`, `aninhado sem &`.

**Ainda não, e passa sem aviso:** `:has(.b)`, `::first-line`, `::first-letter`, `::marker` (sai diferente).

### Regras com @

**Igual ao Chrome:** `@media (min-width: 100px)`, `@media (width >= 100px)`, `@media (max-width: 100000px) and (orientation: portrait)`, `@media not print`, `@media (prefers-reduced-motion: no-preference)`, `@supports (display: grid)`, `@supports selector(:is(a))`, `@layer base`, `ordem de @layer`, `@keyframes`, `animation-fill-mode: forwards`, `@starting-style`.

**Ainda não, e o build recusa:** `@container (min-width: 50px)`, `@scope`.

**Ainda não, e passa sem aviso:** `@supports not (display: nada)`.

### Listas, tabelas e imagem

**Igual ao Chrome:** `border-collapse: collapse`.

**Ainda não, e o build recusa:** `counter()`, `border-image: linear-gradient(#d20, #02d) 4; border-style: solid; border-width: 4px`, `resize: both; overflow: auto`, `content-visibility: hidden`.

**Ainda não, e passa sem aviso:** `list-style: square` (sai diferente).

<!-- /map:css -->

### Outras propriedades

<!-- map:properties -->

**O motor lê, mas o efeito não foi comparado aqui** (movimento, rolagem, e as que são parte de outra): `accent-color`, `animation-delay`, `animation-direction`, `animation-duration`, `animation-fill-mode`, `animation-iteration-count`, `animation-name`, `animation-play-state`, `animation-timing-function`, `appearance`, `background-image`, `background-position`, `background-position-x`, `background-position-y`, `background-size`, `border-block`, `border-block-color`, `border-block-end`, `border-block-end-color`, `border-block-end-style`, `border-block-end-width`, `border-block-start`, `border-block-start-color`, `border-block-start-style`, `border-block-start-width`, `border-block-style`, `border-block-width`, `border-bottom`, `border-bottom-color`, `border-bottom-left-radius`, `border-bottom-right-radius`, `border-bottom-style`, `border-bottom-width`, `border-color`, `border-end-end-radius`, `border-end-start-radius`, `border-inline`, `border-inline-color`, `border-inline-end`, `border-inline-end-color`, `border-inline-end-style`, `border-inline-end-width`, `border-inline-start-color`, `border-inline-start-style`, `border-inline-start-width`, `border-inline-style`, `border-inline-width`, `border-left`, `border-left-color`, `border-left-style`, `border-left-width`, `border-right`, `border-right-color`, `border-right-style`, `border-right-width`, `border-spacing`, `border-start-end-radius`, `border-top-color`, `border-top-left-radius`, `border-top-right-radius`, `border-top-style`, `border-top-width`, `caption-side`, `caret-color`, `clip`, `column-gap`, `empty-cells`, `field-sizing`, `font-family`, `font-feature-settings`, `font-variant-ligatures`, `font-variant-numeric`, `grid-column-end`, `grid-column-gap`, `grid-column-start`, `grid-gap`, `grid-row-end`, `grid-row-gap`, `grid-row-start`, `inset-block`, `inset-block-end`, `inset-block-start`, `inset-inline`, `inset-inline-end`, `list-style-position`, `list-style-type`, `margin-block`, `margin-block-end`, `margin-bottom`, `margin-inline-end`, `margin-inline-start`, `margin-right`, `max-block-size`, `max-inline-size`, `min-block-size`, `min-inline-size`, `object-fit`, `object-position`, `outline-color`, `outline-style`, `outline-width`, `overflow-x`, `overflow-y`, `overscroll-behavior`, `overscroll-behavior-x`, `overscroll-behavior-y`, `padding-block`, `padding-block-end`, `padding-block-start`, `padding-bottom`, `padding-inline`, `padding-inline-end`, `padding-right`, `padding-top`, `place-items`, `place-self`, `pointer-events`, `scroll-margin`, `scroll-margin-block`, `scroll-margin-block-end`, `scroll-margin-block-start`, `scroll-margin-bottom`, `scroll-margin-inline`, `scroll-margin-inline-end`, `scroll-margin-inline-start`, `scroll-margin-left`, `scroll-margin-right`, `scroll-margin-top`, `scroll-padding`, `scroll-padding-block`, `scroll-padding-block-end`, `scroll-padding-block-start`, `scroll-padding-bottom`, `scroll-padding-inline`, `scroll-padding-inline-end`, `scroll-padding-inline-start`, `scroll-padding-left`, `scroll-padding-right`, `scroll-padding-top`, `scroll-snap-align`, `scroll-snap-type`, `scrollbar-color`, `scrollbar-width`, `table-layout`, `text-decoration-color`, `text-decoration-style`, `text-wrap-mode`, `text-wrap-style`, `touch-action`, `transition`, `transition-delay`, `transition-duration`, `transition-property`, `transition-timing-function`, `white-space-collapse`, `word-wrap`.

<details><summary>As 301 propriedades do Chrome que o motor ainda não lê</summary>

`alignment-baseline`, `anchor-name`, `anchor-scope`, `animation-composition`, `animation-range`, `animation-range-end`, `animation-range-start`, `animation-timeline`, `animation-trigger`, `app-region`, `backface-visibility`, `background-attachment`, `background-blend-mode`, `baseline-shift`, `baseline-source`, `border-image`, `border-image-outset`, `border-image-repeat`, `border-image-slice`, `border-image-source`, `border-image-width`, `border-shape`, `box-decoration-break`, `break-after`, `break-before`, `break-inside`, `buffered-rendering`, `caret-animation`, `caret-shape`, `clear`, `clip-rule`, `color-interpolation`, `color-interpolation-filters`, `color-rendering`, `color-scheme`, `column-count`, `column-fill`, `column-height`, `column-rule`, `column-rule-break`, `column-rule-color`, `column-rule-inset`, `column-rule-inset-cap`, `column-rule-inset-cap-end`, `column-rule-inset-cap-start`, `column-rule-inset-end`, `column-rule-inset-junction`, `column-rule-inset-junction-end`, `column-rule-inset-junction-start`, `column-rule-inset-start`, `column-rule-style`, `column-rule-visibility-items`, `column-rule-width`, `column-span`, `column-width`, `column-wrap`, `columns`, `contain`, `contain-intrinsic-block-size`, `contain-intrinsic-height`, `contain-intrinsic-inline-size`, `contain-intrinsic-size`, `contain-intrinsic-width`, `container`, `container-name`, `container-type`, `content-visibility`, `corner-block-end-shape`, `corner-block-start-shape`, `corner-bottom-left-shape`, `corner-bottom-right-shape`, `corner-bottom-shape`, `corner-end-end-shape`, `corner-end-start-shape`, `corner-inline-end-shape`, `corner-inline-start-shape`, `corner-left-shape`, `corner-right-shape`, `corner-shape`, `corner-start-end-shape`, `corner-start-start-shape`, `corner-top-left-shape`, `corner-top-right-shape`, `corner-top-shape`, `counter-increment`, `counter-reset`, `counter-set`, `cursor`, `cx`, `cy`, `d`, `direction`, `dominant-baseline`, `dynamic-range-limit`, `fill`, `fill-opacity`, `fill-rule`, `flex-line-count`, `float`, `flood-color`, `flood-opacity`, `font-kerning`, `font-language-override`, `font-optical-sizing`, `font-palette`, `font-size-adjust`, `font-stretch`, `font-synthesis`, `font-synthesis-small-caps`, `font-synthesis-style`, `font-synthesis-weight`, `font-variant-alternates`, `font-variant-caps`, `font-variant-east-asian`, `font-variant-emoji`, `font-variant-position`, `font-variation-settings`, `forced-color-adjust`, `frame-sizing`, `hyphenate-character`, `hyphenate-limit-chars`, `hyphens`, `image-orientation`, `image-rendering`, `initial-letter`, `interactivity`, `interest-delay`, `interest-delay-end`, `interest-delay-start`, `interpolate-size`, `isolation`, `lighting-color`, `line-break`, `list-style-image`, `margin-trim`, `marker`, `marker-end`, `marker-mid`, `marker-start`, `mask`, `mask-clip`, `mask-composite`, `mask-image`, `mask-mode`, `mask-origin`, `mask-position`, `mask-repeat`, `mask-size`, `mask-type`, `math-depth`, `math-shift`, `math-style`, `mix-blend-mode`, `object-view-box`, `offset`, `offset-anchor`, `offset-distance`, `offset-path`, `offset-position`, `offset-rotate`, `orphans`, `overflow-anchor`, `overflow-block`, `overflow-clip-margin`, `overflow-inline`, `overlay`, `overscroll-behavior-block`, `overscroll-behavior-inline`, `page`, `page-break-after`, `page-break-before`, `page-break-inside`, `page-margin-safety`, `page-orientation`, `paint-order`, `perspective`, `perspective-origin`, `position-anchor`, `position-area`, `position-try`, `position-try-fallbacks`, `position-try-order`, `position-visibility`, `print-color-adjust`, `quotes`, `r`, `reading-flow`, `reading-order`, `resize`, `row-rule`, `row-rule-break`, `row-rule-color`, `row-rule-inset`, `row-rule-inset-cap`, `row-rule-inset-cap-end`, `row-rule-inset-cap-start`, `row-rule-inset-end`, `row-rule-inset-junction`, `row-rule-inset-junction-end`, `row-rule-inset-junction-start`, `row-rule-inset-start`, `row-rule-style`, `row-rule-visibility-items`, `row-rule-width`, `ruby-align`, `ruby-overhang`, `ruby-position`, `rule`, `rule-break`, `rule-color`, `rule-inset`, `rule-inset-cap`, `rule-inset-end`, `rule-inset-junction`, `rule-inset-start`, `rule-overlap`, `rule-style`, `rule-visibility-items`, `rule-width`, `rx`, `ry`, `scroll-axis-lock`, `scroll-behavior`, `scroll-initial-target`, `scroll-marker-group`, `scroll-snap-stop`, `scroll-target-group`, `scroll-timeline`, `scroll-timeline-axis`, `scroll-timeline-name`, `scrollbar-gutter`, `shape-image-threshold`, `shape-margin`, `shape-outside`, `shape-rendering`, `size`, `speak`, `stop-color`, `stop-opacity`, `stroke`, `stroke-dasharray`, `stroke-dashoffset`, `stroke-linecap`, `stroke-linejoin`, `stroke-miterlimit`, `stroke-opacity`, `stroke-width`, `tab-size`, `text-anchor`, `text-autospace`, `text-box`, `text-box-edge`, `text-box-trim`, `text-combine-upright`, `text-decoration-inset`, `text-decoration-skip-ink`, `text-emphasis`, `text-emphasis-color`, `text-emphasis-position`, `text-emphasis-style`, `text-fit`, `text-justify`, `text-orientation`, `text-rendering`, `text-size-adjust`, `text-spacing-trim`, `text-underline-position`, `text-wrap`, `timeline-scope`, `timeline-trigger`, `timeline-trigger-activation-range`, `timeline-trigger-activation-range-end`, `timeline-trigger-activation-range-start`, `timeline-trigger-active-range`, `timeline-trigger-active-range-end`, `timeline-trigger-active-range-start`, `timeline-trigger-name`, `timeline-trigger-source`, `transform-box`, `transform-style`, `transition-behavior`, `trigger-scope`, `unicode-bidi`, `user-select`, `vector-effect`, `view-timeline`, `view-timeline-axis`, `view-timeline-inset`, `view-timeline-name`, `view-transition-class`, `view-transition-group`, `view-transition-name`, `view-transition-scope`, `widows`, `will-change`, `window-drag`, `word-spacing`, `writing-mode`, `x`, `y`, `zoom`.

As de desenho (`fill`, `stroke`, `cx`…) valem como atributo dentro de `<svg>`.

</details>

<!-- /map:properties -->

## HTML

<!-- map:elements -->

**Com o estilo de nascença igual ao do Chrome:** `a`, `abbr`, `address`, `article`, `aside`, `b`, `bdi`, `blockquote`, `br`, `cite`, `data`, `datalist`, `dd`, `del`, `dfn`, `dialog`, `div`, `dl`, `dt`, `em`, `fieldset`, `figcaption`, `figure`, `footer`, `form`, `h1`, `h2`, `h3`, `h4`, `h5`, `h6`, `header`, `hgroup`, `hr`, `i`, `img`, `input`, `ins`, `label`, `legend`, `main`, `mark`, `menu`, `meter`, `nav`, `ol`, `output`, `p`, `picture`, `q`, `s`, `search`, `section`, `small`, `source`, `span`, `strong`, `sub`, `summary`, `sup`, `table`, `tbody`, `tfoot`, `thead`, `time`, `tr`, `u`, `var`, `wbr`.

**Aceitos, com outro estilo de nascença** (o CSS da página vale do mesmo jeito): `button`, `caption`, `code`, `col`, `colgroup`, `details`, `kbd`, `li`, `optgroup`, `option`, `pre`, `progress`, `samp`, `select`, `td`, `textarea`, `th`, `ul`.

<!-- /map:elements -->

<!-- map:attributes -->

**Elementos que ainda não existem:** `area`, `audio`, `base`, `bdo`, `canvas`, `embed`, `head`, `iframe`, `link`, `map`, `meta`, `noscript`, `object`, `rp`, `rt`, `ruby`, `script`, `slot`, `style`, `template`, `title`, `track`, `video`. Um link é o componente `Link` de `ts-native-ui`.

**Desenho (`<svg>`):** `a`, `circle`, `ellipse`, `g`, `line`, `path`, `polygon`, `polyline`, `rect`, `svg`. Ainda não: `animate`, `animateMotion`, `animateTransform`, `clipPath`, `defs`, `desc`, `feBlend`, `feColorMatrix`, `feComponentTransfer`, `feComposite`, `feConvolveMatrix`, `feDiffuseLighting`, `feDisplacementMap`, `feDistantLight`, `feDropShadow`, `feFlood`, `feFuncA`, `feFuncB`, `feFuncG`, `feFuncR`, `feGaussianBlur`, `feImage`, `feMerge`, `feMergeNode`, `feMorphology`, `feOffset`, `fePointLight`, `feSpecularLighting`, `feSpotLight`, `feTile`, `feTurbulence`, `filter`, `foreignObject`, `image`, `linearGradient`, `marker`, `mask`, `metadata`, `mpath`, `pattern`, `radialGradient`, `set`, `stop`, `switch`, `symbol`, `text`, `textPath`, `tspan`, `use`, `view`.

**Atributos de qualquer elemento:** `autoFocus`, `class`, `hidden`, `id`, `leaveClassName`, `style`, `tabIndex`, `value`. Ainda não: `accesskey`, `autocapitalize`, `autocorrect`, `contenteditable`, `dir`, `draggable`, `enterkeyhint`, `inert`, `inputmode`, `lang`, `nonce`, `part`, `popover`, `role`, `spellcheck`, `title`, `translate`, `writingsuggestions`, `data-*`, `aria-*`.

**Eventos:** `onAnimationCancel`, `onAnimationEnd`, `onAnimationIteration`, `onAnimationStart`, `onBlur`, `onChange`, `onClick`, `onClose`, `onError`, `onFocus`, `onInput`, `onLayout`, `onLoad`, `onPointerCancel`, `onPointerDown`, `onPointerMove`, `onPointerUp`, `onPress`, `onScroll`, `onSubmit`, `onToggle`, `onTransitionCancel`, `onTransitionEnd`, `onTransitionRun`, `onTransitionStart`. Ainda não: `onabort`, `onauxclick`, `onbeforeinput`, `onbeforematch`, `onbeforetoggle`, `oncancel`, `oncanplay`, `oncanplaythrough`, `oncommand`, `oncontextlost`, `oncontextmenu`, `oncontextrestored`, `oncopy`, `oncuechange`, `oncut`, `ondrag`, `ondragend`, `ondragenter`, `ondragleave`, `ondragover`, `ondragstart`, `ondrop`, `ondurationchange`, `onemptied`, `onended`, `onformdata`, `ongotpointercapture`, `oninvalid`, `onkeydown`, `onkeypress`, `onkeyup`, `onloadeddata`, `onloadedmetadata`, `onloadstart`, `onlostpointercapture`, `onmousedown`, `onmouseenter`, `onmouseleave`, `onmousemove`, `onmouseout`, `onmouseover`, `onmouseup`, `onpaste`, `onpause`, `onplay`, `onplaying`, `onpointerenter`, `onpointerleave`, `onpointerout`, `onpointerover`, `onpointerrawupdate`, `onprogress`, `onratechange`, `onreset`, `onresize`, `onscrollend`, `onsecuritypolicyviolation`, `onseeked`, `onseeking`, `onselect`, `onselectionchange`, `onselectstart`, `onslotchange`, `onstalled`, `onsuspend`, `ontimeupdate`, `ontouchcancel`, `ontouchend`, `ontouchmove`, `ontouchstart`, `onvolumechange`, `onwaiting`, `onwheel`.

| Elemento | Atributos próprios | Ainda não |
|---|---|---|
| `<a>` | `href` | `charset`, `coords`, `download`, `hash`, `host`, `hostname`, `hreflang`, `password`, `pathname`, `ping`, `port`, `protocol`, `referrerpolicy`, `rel`, `rellist`, `rev`, `search`, `shape`, `target`, `type`, `username` |
| `<abbr>` | `title` | nada |
| `<blockquote>` | nenhum | `cite` |
| `<button>` | `disabled`, `type` | `command`, `formaction`, `formenctype`, `formmethod`, `formnovalidate`, `formtarget`, `popovertargetaction` |
| `<col>` | `span` | `ch`, `choff`, `valign`, `width` |
| `<colgroup>` | `span` | `ch`, `choff`, `valign`, `width` |
| `<del>` | nenhum | `cite`, `datetime` |
| `<details>` | `open` | nada |
| `<dialog>` | `closedby`, `modal`, `open` | nada |
| `<fieldset>` | `disabled` | nada |
| `<form>` | nenhum | `acceptcharset`, `action`, `autocomplete`, `encoding`, `enctype`, `method`, `novalidate`, `rel`, `rellist`, `target` |
| `<hr>` | nenhum | `color`, `size`, `width` |
| `<img>` | `alt`, `crossorigin`, `decoding`, `fetchpriority`, `height`, `loading`, `media`, `referrerpolicy`, `sizes`, `src`, `srcset`, `type`, `width` | `ismap` |
| `<input>` | `autocapitalize`, `autocomplete`, `autocorrect`, `checked`, `defaultchecked`, `defaultvalue`, `disabled`, `enterkeyhint`, `inputmode`, `list`, `max`, `maxlength`, `min`, `name`, `placeholder`, `readonly`, `spellcheck`, `step`, `type` | `accept`, `alt`, `capture`, `dirname`, `formaction`, `formenctype`, `formmethod`, `formnovalidate`, `formtarget`, `height`, `minlength`, `multiple`, `pattern`, `popovertargetaction`, `required`, `size`, `src`, `webkitdirectory`, `width` |
| `<ins>` | nenhum | `cite`, `datetime` |
| `<label>` | `for` | nada |
| `<li>` | `type` | nada |
| `<meter>` | `high`, `low`, `max`, `min`, `optimum` | nada |
| `<ol>` | `reversed`, `start`, `type` | nada |
| `<optgroup>` | `disabled`, `label` | nada |
| `<option>` | `disabled`, `label`, `selected` | `defaultselected` |
| `<output>` | nenhum | `for` |
| `<pre>` | nenhum | `width` |
| `<progress>` | `max` | nada |
| `<q>` | nenhum | `cite` |
| `<select>` | `defaultvalue`, `disabled` | `autocomplete`, `multiple`, `required`, `size` |
| `<source>` | `alt`, `crossorigin`, `decoding`, `fetchpriority`, `height`, `loading`, `media`, `referrerpolicy`, `sizes`, `src`, `srcset`, `type`, `width` | nada |
| `<table>` | nenhum | `bgcolor`, `caption`, `cellpadding`, `cellspacing`, `frame`, `rules`, `summary`, `tfoot`, `thead`, `width` |
| `<tbody>` | nenhum | `ch`, `choff`, `valign` |
| `<td>` | `colspan`, `rowspan` | `abbr`, `axis`, `bgcolor`, `ch`, `choff`, `headers`, `height`, `nowrap`, `scope`, `valign`, `width` |
| `<textarea>` | `autocapitalize`, `autocomplete`, `autocorrect`, `cols`, `defaultvalue`, `disabled`, `enterkeyhint`, `inputmode`, `maxlength`, `placeholder`, `readonly`, `rows`, `spellcheck` | `dirname`, `minlength`, `required`, `wrap` |
| `<tfoot>` | nenhum | `ch`, `choff`, `valign` |
| `<th>` | `colspan`, `rowspan` | `abbr`, `axis`, `bgcolor`, `ch`, `choff`, `headers`, `height`, `nowrap`, `scope`, `valign`, `width` |
| `<thead>` | nenhum | `ch`, `choff`, `valign` |
| `<time>` | `datetime` | nada |
| `<tr>` | nenhum | `bgcolor`, `ch`, `choff`, `valign` |
| `<ul>` | nenhum | `type` |

<!-- /map:attributes -->
