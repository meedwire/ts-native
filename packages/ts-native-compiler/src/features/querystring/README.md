# Native Querystring Feature Module

Responsabilidade:
- `native:querystring` do Node (KNOWN_ISSUES §180), seguindo o `lib/querystring.js`: `parse`/`decode` (separadores de vários caracteres, `maxKeys` 1000 por padrão e `<= 0` sem limite, `decodeURIComponent` próprio, chave repetida vira array), `stringify`/`encode` (arrays, números finitos, booleanos, `encodeURIComponent` próprio), `escape`, `unescape` (`decodeURIComponent`; se lançar, a decodificação tolerante como UTF-8 com U+FFFD) e `unescapeBuffer`.
- o objeto do módulo é mutável como no Node: atribuir `qs.escape`/`qs.unescape` muda o `stringify` e o `parse`, que leem o membro na hora da chamada.

Fronteira:
- `runtime/core.ts` é a cópia única de parse/stringify/escape/unescape; o `native:url` importa os nomes crus (`url.parse(text, true)` e `url.format` com `query`, como o url do Node usa o querystring) e tece só o core, sem `native:buffer`;
- `runtime/index.ts` é o módulo: core + `unescapeBuffer` (o único que devolve `Buffer`), tecido quando um fonte importa `native:querystring`;
- `escape`/`unescape` usam os globais `encodeURIComponent`/`decodeURIComponent` do `native:globals`; a validação de UTF-8 é a do `native:string` (`__ntsc_string_well_formed_utf8`);
- string do ts-native é byte UTF-8: no fallback do `unescape` um byte não-ASCII fica como está, onde o `Buffer` do Node guardaria o byte baixo da unidade UTF-16; o `escape` de surrogate solto não lança (o ts-native não tem surrogate solto).

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
