# Native JSON Feature Module

Responsabilidade:
- concentrar a orquestração da feature `native:json` (bindings, runtime modular por capability, pass de rewrite e integração no pipeline).

Fronteira:
- não implementa o parser/serializer diretamente no orquestrador;
- delega para:
  - `features/json/bindings.ts` apenas para binding discovery
  - `features/json/runtime/stringify.ts` para helpers de stringify
  - `features/json/runtime/parse.ts` para parser V1
  - `features/json/resolve-pass.ts`
  - `features/json/reader.ts` para achar a chamada que deixa o `JsonReader<T>` de fora

Objetivo:
- expor `import { JSON } from "native:json"` com um V2 pragmático:
  - `JSON.stringify(value)` no fast path canônico;
  - `JSON.stringify(value, replacer?, space?)` no caminho estendido;
  - `JSON.parse(text, reviver?)` no caminho dinâmico canônico;
  - `JSON.parse<T>(text)` tipado direto, sem lookup dinâmico pós-parse.

Contrato atual:
- `JSON.parse` sem tipo devolve objetos e listas comuns, com as chaves na ordem do texto;
- `JSON.stringify` aceita também `unknown`, chaves abertas, `Date` e objeto com `toJSON`; a escrita olha o valor em execução, sem forma preparada na compilação;
- `T` aberto (dentro de função genérica) é recusado; a função recebe um `JsonReader<T>` opcional, que o compilador preenche em cada chamada (`reader.ts`, KNOWN_ISSUES §611);
- campo que o `T` não cita: `JSON.parse<T>` recusa o texto; `JsonReader<T>` passa por ele, e ele não fica no valor;
- a recusa de uma leitura tipada diz o caminho, o esperado e o que veio, montados só na falha; nunca um valor do texto (KNOWN_ISSUES §749);
- `JSON.parse<T>(text, reviver)` permanece fora do subset forte e falha cedo em `TS Native Strong`;
- Unicode BMP via `\uXXXX` é estável no parse dinâmico, no parse tipado e no stringify;
- garantias de performance continuam valendo apenas para:
  - `JSON.stringify(value)` sem extras;
  - `JSON.parse<T>(text)` sem `reviver`.

### Native byte strings and UTF-8 output

The quoting runtime preserves complete valid UTF-8 sequences (including accented
text, CJK and supplementary-plane emoji), in keys and values. Controls such as
NUL remain JSON escapes. Isolated invalid bytes retain the existing `\u00XX`
fallback so the legacy byte-oriented BMP escape contract remains compatible.
The unchanged-string fast path validates sequences in one linear scan and wraps
the original payload once; it does not concatenate a new string for each byte.
The native `native_json_unicode_roundtrip` fixture covers both fast and escaped
paths, alongside the previous dynamic/typed BMP roundtrip.

Tecido também por import de outro runtime: um nome `__ntsc_json_*` importado de `native:json` liga o `parse` (o `__ntsc_json_stringify_api`, o `stringify`), sem o programa usar JSON (o IPC do `native:child_process`, KNOWN_ISSUES §156).
