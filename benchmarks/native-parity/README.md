# Paridade com o nativo · lista de pedidos

A mesma lista de 1.000 pedidos em Compose (LazyColumn), RecyclerView e ts-native-ui (FlatList), com os mesmos dados,
fontes Roboto, medidas, gestos e aparelho. Serve para decidir com números onde o motor perde do nativo.

## Reproduzir

```sh
bash benchmarks/native-parity/build.sh             # ou: native | ts
bun test ./benchmarks/native-parity/orders.test.ts # os três leem os mesmos pedidos (exige kotlinc)
export ANDROID_SERIAL=<aparelho>
adb install -r .cache/native-parity/apk/<app>.apk   # compose, views, ts
adb shell cmd package compile -m speed -f dev.nativets.parity.<app>
python3 -B benchmarks/native-parity/measure.py .cache/native-parity/<serie> --rounds 3
```

`frame_cost.py` mede só a CPU por quadro. Esperar o aviso de instalação do MIUI sumir e não tocar no aparelho durante a série.

## Redmi 14C · 22/12/2026

Android 16, MT6769, 720 × 1640, 60 Hz, USB. Builds release, Kotlin com AOT `speed`, TypeScript em O2. Três rodadas em ordem
alternada: dez arrastes de 120 ms em linhas inéditas e dez de volta.

| | RecyclerView | Compose | ts-native-ui | motor antigo (21/12) |
| --- | ---: | ---: | ---: | ---: |
| Quadros perdidos | 0–0,24% | 1,42–2,15% | 0,47–0,95% | 27–32% |
| CPU por quadro (ms) | 5,0 | 5,3 | 3,9 | — |
| PSS (MB) | 43–50 | 51–60 | 52 | 474–489 |
| Abertura (ms) | 803 | — | 1151 | — |

O motor gasta menos CPU por quadro que os dois e perde do RecyclerView em quadros perdidos, memória e abertura.

### Depois do alocador de registradores do compilador (mesmo dia, quatro séries por app)

Medianas. A primeira coluna é o mesmo motor compilado antes do alocador.

| | ts antes | ts agora | Compose | RecyclerView |
| --- | ---: | ---: | ---: | ---: |
| CPU da ida, linhas inéditas (ms) | 2520 | 2260 | 3990 | 6405 |
| CPU da volta (ms) | 2665 | 2435 | 4150 | 7200 |
| Quadros perdidos, ida / volta (%) | 1,1 / 0,7 | 0,6 / 1,3 | 1,7 / 1,4 | 0,1 / 0 |
| PSS (MB) | 49 | 48 | 57 | 46 |
| Abertura (ms) | 910 | 915 | 675 | 630 |

A abertura é a diferença que resta para o nativo.

## Custo de um quadro do motor, sem GPU · 22/12/2026

A mesma tela de 53 quads, em µs (mediana). "Antes" é o compilador sem alocador de registradores (Mac) e sem o caminho numérico (PC).

| | Mac antes | Mac agora | PC i7-8550U, Linux, antes | PC agora |
| --- | ---: | ---: | ---: | ---: |
| Tela do zero | 1138,8 | 442–453 | 2910–3077 | 947–1067 |
| Algo se moveu | 38,0 | 8,6 | 135 | 19 |
| Uma palavra mudou | 33,0 | 13,4 | 180 | 25,5 |
| Nada mudou | 1,5 | 0,5 | 1,4 | 1,4 |

## Limites

- Os gestos são injetados por `input swipe`. O atraso do toque físico não foi medido.
- Um quadro apresentado não prova que a posição mudou. A distância final foi próxima entre os três.
- O modo de "limite superior" e as provas do motor antigo saíram; estão na branch de checkpoint, commit `db9fd392`.
