# Native Events

Responsabilidade:
- orquestrar bindings, runtime e transforms da feature `native:events`;
- expor um `EventEmitter` compatível com o subset necessário para `native:stream` e `native:net`;
- os globais `EventTarget`, `Event`, `CustomEvent`, `DOMException`, `AbortSignal` e `AbortController` (KNOWN_ISSUES §201): `runtime/event-target.ts` (o `DOMException` mora em `runtime/dom-exception.ts`, que outro runtime importa sem levar o resto), tecido só quando o programa nomeia um deles (`EVENT_TARGET_GLOBALS` em `index.ts`; o lowering troca o identificador livre pela classe do runtime). A feature preenche os ganchos fracos de outros runtimes que dependem dele: o `getEventListeners` de um `EventTarget` e o que o `native:stream` pergunta a um `AbortSignal` (`EVENT_TARGET_HOOKS`).

Fronteira:
- manter coordenação no módulo de feature;
- manter listeners em runtime TS, sem depender de Node.js no binário gerado;
- cobrir `on`, `once`, `off`, `emit`, `removeListener`, `removeAllListeners` e `listenerCount`.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.

## `once(emitter, name)` (2026-10-02)

A promise of the next `name` event's arguments; an 'error' event first rejects
it (unless `name` is 'error'). The listeners it adds go away once it settles.
It builds the promise with `new Promise`, so the async runtime is woven along
(`sourceUsesPromiseApi` in the async feature sees the runtime source).
Fixture `native_events_once_promise`.

## captureRejections (2026-10-02)

`EventEmitter.captureRejections` (the global default) and the constructor's
`captureRejections` option: when a listener returns a task, `emit` calls the
weak hook `__ntsc_events_hook_rejection`. The async feature fills it with
`__ntsc_async_capture_rejection` (only when that runtime is woven: without it
no listener can return a task), which hands a rejection to the emitter's
`__ntsc_capture_rejection` (Node's `Symbol.for('nodejs.rejection')`) or to its
'error' event. Fixture `native_events_capture_rejections`.
