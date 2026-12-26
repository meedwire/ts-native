# Native Objects Feature Module

Responsabilidade:
- coletar binding canônico de `native:objects` (`getObject`) para uso no emitter.

Fronteira:
- injeta `runtime/expando.ts` (chave acrescentada a objeto existente) em
  executável e em build shared (o coletor marca valores externos e chaves do
  descritor próprio, KNOWN_ISSUES §316) que escreve por receptor com assinatura de índice ou que chama a
  escrita por nome de native:ts (`Object.assign`, spread de objeto), que usa
  `delete`, ou que escreve uma propriedade que só uma interface acrescenta a uma
  classe (`declare module` aumentando classe de runtime, interface fundida com
  classe; KNOWN_ISSUES §122);
- `delete` (KNOWN_ISSUES §114): o lowering chama `__ntsc_object_delete` quando
  este runtime está tecido. Uma chave acrescentada sai do descritor próprio do
  objeto (descritor novo, valores externos seguintes uma casa abaixo). Um campo
  opcional de layout tipado perde o bit de presença. Uma chave do shape
  estático fica `undefined` no slot;
- não transforma IR.
