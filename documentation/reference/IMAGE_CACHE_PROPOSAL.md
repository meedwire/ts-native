# Imagens da rede em disco: proposta (não implementada)

Espera decisão, porque muda o que o app grava no aparelho e, na opção B, o contrato do `fetch`. Hoje nada fica em disco: cada abertura do app baixa
de novo todas as imagens (KNOWN_ISSUES §815).

## O que se mediu

App de prova num Mac, servidor local com 50 ms de atraso e 200 Mbit/s, 60 fotos à vista, imagens inventadas.

| | Pedidos | Última imagem na tela |
| --- | --- | --- |
| Primeira abertura | 60 | 1352 ms |
| Segunda abertura, tudo ainda válido (`max-age`) | 60 | o mesmo, porque baixa tudo |
| Segunda abertura, tudo a revalidar (`no-cache` com `ETag`) | 60, todos respondidos com 200 e o arquivo inteiro | o mesmo |
| 40 fotos de dentro do app, para comparar | 0 | 355 ms |

O ganho esperado na segunda abertura é chegar perto da última linha quando a imagem ainda vale. Quando precisa revalidar, só o corpo é poupado: o
pedido continua a existir.

## As regras, em qualquer opção

- As do HTTP: `max-age`, `Expires`, `ETag`, `Last-Modified` e `Vary`; `no-store` não é gravado; `no-cache` é gravado e sempre revalidado.
- Na pasta de cache do sistema, que o sistema pode esvaziar. Teto de 64 MB; sai primeiro o que não se usa há mais tempo.
- O endereço pode levar uma chave de acesso: o nome do arquivo é um resumo (hash) dele, e o endereço não é gravado nem dito em log.
- Cada arquivo tem tamanho e CRC. Um cortado ou trocado é apagado e a imagem é baixada de novo, sem `onError`.
- Ler, conferir e gravar ficam fora da linha da tela.
- Só entra no programa do app que mostra imagem da rede, como `far-pictures.ts`.

## Opções

**A. Um cache do motor, ao lado de `far-pictures.ts` (a recomendada).** As regras acima em TypeScript, iguais nos cinco sistemas.
Falta no ts-native: (1) a pasta de cache de cada sistema (`native-app` só dá a de dados); (2) gravar sem parar a tela: `writeFile` com callback hoje
chama a versão síncrona. Custo no binário: um programa que só importa `native:fs` tem 1,6 MB a mais que um vazio (`benchmarks/budget/baseline.json`), o que é
muito. O caminho é chamar direto as poucas funções do sistema que são precisas; a estimativa é de 30 a 60 KB, a confirmar numa prova antes de fechar.

**B. O cache que o sistema já tem, no transporte do `fetch`.** No macOS e no iOS é trocar `setURLCache: 0` (`transport.macos.ts`) por um cache com teto. Custo quase
zero no binário, fora da linha da tela, regras do HTTP prontas. Contra: o sistema grava o endereço em claro, o que a tarefa proíbe; vale para todo `fetch` do app, não
só para imagens, e um app que hoje sempre recebe resposta nova passaria a receber a guardada; no Android é outro mecanismo, no Windows e no Linux não há.

**C. Ficar como está.** O que já saiu (fila por servidor, busca antecipada, bytes guardados na memória) cobre rolar e voltar com o app aberto. Só a segunda abertura
continua a baixar tudo.

## Ordem, se for a A
1. Prova de tamanho: gravar e ler fora da linha da tela nos cinco sistemas, sem `native:fs`. Se passar de 60 KB, volta para decisão.
2. Pasta de cache em `native-app`.
3. O cache e as regras, com testes sem janela por contagem de pedidos: válida não pede; vencida pede com `If-None-Match`; `no-store` não grava; arquivo cortado baixa de novo; o teto tira a mais antiga.
