# native:threads

Trabalho em outros núcleos, em threads do sistema. A API, as regras e a decisão de desenho estão em `documentation/reference/THREADS.md`.

```ts
const total = await background(() => contar(lista));      // tela
const todos = await parallel(itens, resumir);             // backend
const indice = worker(() => { const visto = new Map<string, number>(); return (texto: string) => visto.set(texto, 1).size; });
```

| Arquivo | Papel |
|---|---|
| `plan.ts` | lê a AST: o que cada tarefa leva por cópia, e os erros de compilação |
| `index.ts` | liga a feature e diz ao emitter quais funções são tarefas |
| `runtime/index.ts` | API pública: promises, grupos de threads, cancelamento |
| `runtime/pool.ts` | fila de trabalhos e de respostas, em memória fora dos heaps |
| `runtime/message.ts` | um valor como bytes, de um heap para outro; `structuredClone` (features/globals) empacota com ele e desempacota por conta própria |
| `runtime/work.ts` | o laço de uma thread |
| `runtime/{start,cores,place}*.ts` | o que muda de sistema para sistema |
| `packages/ts-native-asm/src/thread-instance.ts` | a cópia isolada do código para as threads |
