# Observabilidade FFI no TS Native

## Status

O problema de observabilidade FFI registrado na investigacao do scroll Android foi fechado no nivel de ABI geral:

- overflow de argumentos em chamadas TS internas agora usa stack args em vez de descartar parametros acima do limite de registradores;
- wrappers `native:ffi` leem boxed args via registrador ou stack conforme a ABI TS interna;
- chamadas C/JNI externas feitas pelo wrapper usam registradores GP/FP ate o limite e stack args para overflow;
- `f32/f64` escalares acima do limite de registradores FP nao devem gerar `float arg index out of range`;
- `string` continua sendo utf8/`char*`;
- ponteiro para objeto `String` TS deve usar alias explicito, por exemplo o tipo de ponteiro registrado pelo projeto (`registerFfiPointerTypeAlias`).

## Causa real do problema anterior

A causa nao era o scroll em si. A telemetria usada para investigar scroll atravessava uma ABI FFI incompleta:

- a chamada TS para o wrapper FFI preservava apenas os argumentos de usuario que cabiam apos `_env`;
- no ARM64, isso deixava 7 argumentos de usuario em registradores e descartava o 8o para o contrato TS interno;
- o wrapper FFI tentava ler todos os argumentos com a mesma API de registrador, entao podia ler registrador que nao continha o parametro TS esperado;
- `f32/f64` usavam apenas registradores FP e nao tinham fallback para stack;
- APIs C que esperavam objeto `String` TS foram declaradas em alguns pontos como `string`, que em `native:ffi` significa utf8/`char*`.

## Contrato atual para probes criticos

Probes usados para fechar causa podem usar FFI multi-arg e `f32/f64` somente quando cobertos por testes de ABI. Ainda assim, logs criticos devem continuar sendo desenhados para facil correlacao:

- incluir `seq`, `frameId`, `scrollKey` ou identificador equivalente;
- manter campos escalares separados quando a leitura humana for importante;
- usar o tipo de ponteiro registrado pelo projeto (`registerFfiPointerTypeAlias`) para APIs C que recebem objeto `String` TS;
- usar `string` apenas para APIs C que recebem utf8/`char*`;
- validar roundtrip sintetico antes de usar o probe como evidencia causal de UI.
