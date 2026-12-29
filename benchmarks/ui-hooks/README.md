# O custo de um componente com hooks do React

Uma página com 1.000 componentes (`run.ts`), escrita de três jeitos: `hooks/ui.tsx`, com cinco hooks do React; `signals/body.tsx`, com um `signal` lido no corpo, que roda o
componente de novo a cada mudança, como o `setState`; e `signals/ui.tsx`, com o `signal` lido no JSX, em que só o texto muda.

```bash
bun run cli.ts compile benchmarks/ui-hooks/hooks/ui.tsx -O2 -o .cache/ui-hooks && /usr/bin/time -l .cache/ui-hooks
```

`limits/ui.tsx` mede cada peça sozinha: um hook sem nada novo, uma linha entre 1.000, um quadro parado e os bytes vivos de um componente.
Com `leaves` (ou `leaves signal`), abre e fecha a página 24 vezes e diz os KB e os objetos vivos depois de cada uma: se algo não sai com ela, os objetos crescem de milhares em milhares.
Com o nome de uma peça e quantas vezes (`none`, `useRef`, `useMemo`, `useCallback`, `list`, `makes`), roda só ela, com 200 hooks por vez: compare as instruções e os ciclos de
`/usr/bin/time -l` entre duas peças (`useMemo` menos `list`, `useCallback` menos `makes`), descontando a rodada com 0 vezes.

`original/run.ts` põe o mesmo `hooks/ui.tsx` sobre o react-dom (jsdom, sem layout nem desenho): copie os dois para uma pasta com esse `node_modules`, `run.ts` um nível acima, e
rode com `NODE_ENV=production bun`.

O programa imprime o tempo de montar um, mudar um (com o quadro pronto) e mudar todos. O tempo varia com a carga da máquina; as instruções (`instructions retired`), não: compare
por elas. Os números medidos estão em [`documentation/guide/react.md`](../../documentation/guide/react.md).
