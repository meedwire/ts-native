# Native Stream

`native:stream` é o módulo `stream` do Node, com as máquinas de estado do Node,
escrito em TypeScript (`runtime/index.ts`) e tecido no programa só quando o
programa (ou outro runtime) o importa.

Superfície:
- a opção `signal` de `Readable`/`Writable`/`Duplex` (KNOWN_ISSUES §201): `destroy(AbortError)` no abort, com a razão como `cause`; os crus `__ntsc_stream_validate_signal`, `__ntsc_stream_add_abort_signal`, `__ntsc_stream_signal_state`/`_reason` e `__ntsc_stream_on_abort` servem `native:net`, `native:tls` e `native:http`. O `AbortSignal` é alcançado por ganchos fracos (`__ntsc_stream_hook_*`), preenchidos pela feature events;
- `Stream` (o `pipe` legado por eventos `data`/`end`);
- `Readable`: `push`/`read`/`_read`, modo pausado e fluindo, `'readable'`,
  `setEncoding` com `StringDecoder` (sequência UTF-8 partida fica para o
  próximo pedaço), `pipe`/`unpipe` com contrapressão, `unshift`, `objectMode`,
  `highWaterMark` (padrão do Node 22: 65536 bytes, 16 objetos;
  `getDefaultHighWaterMark`/`setDefaultHighWaterMark`);
- `Writable`: `write`/`_write`/`_writev`, buffer enquanto há escrita pendente ou
  `cork`, `'drain'`, `end`/`_final`/`'prefinish'`/`'finish'`, `setDefaultEncoding`;
- `Duplex` (os dois lados, `allowHalfOpen`, `readable: false`/`writable: false`),
  `Transform` (`_transform`/`_flush`), `PassThrough` e `duplexPair`;
- `destroy` com `_destroy`, `'error'` e `'close'` no tick seguinte, `autoDestroy`,
  `emitClose`, `errored`/`closed`;
- `finished` e `pipeline`;
- erros com o `code` do Node (`ERR_STREAM_WRITE_AFTER_END`,
  `ERR_STREAM_PUSH_AFTER_EOF`, `ERR_STREAM_DESTROYED`, `ERR_INVALID_ARG_TYPE`,
  `ERR_METHOD_NOT_IMPLEMENTED`, `ERR_MULTIPLE_CALLBACK`, `ERR_STREAM_PREMATURE_CLOSE`...).

Callbacks e eventos que o Node adia vão para a fila de `nextTick` do
`native:process`. Os getters (`readableLength`, `writableFinished`...) são
accessors no runtime e estão declarados como accessors em `ts-native-types`: o
lowering chama `__ntsc_get_<nome>` quando o checker resolve a propriedade para
um accessor, então tipo e runtime precisam concordar membro a membro.

Ainda não: iteração assíncrona (`for await`), `Readable.from`, `compose`,
adaptadores para o `ReadableStream` do navegador (`features/web`), `construct`.

Nomes de topo do runtime têm o prefixo `__ntsc_stream_`; os outros runtimes
importam `__ntsc_stream_Duplex`, `__ntsc_stream_Readable`,
`__ntsc_stream_Writable` e `__ntsc_stream_destroy`.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
