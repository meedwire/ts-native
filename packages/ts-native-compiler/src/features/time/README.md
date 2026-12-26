# Native Time Feature

Responsabilidade:
- orquestrar bindings, runtime e transforms da feature `native:time`;
- expor primitivas temporais canônicas para módulos TS-native externos.

Fronteira:
- manter coordenação no módulo de feature;
- usar `features/time/bindings.ts` apenas para binding discovery;
- injetar runtime executável por `features/time/runtime/index.ts`;
- delegar semântica temporal nativa para intrínsecos no emitter.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
