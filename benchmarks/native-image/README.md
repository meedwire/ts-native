# native-image contra libjpeg-turbo, ImageIO e ffmpeg

`bun benchmarks/native-image/measure.ts` gera uma foto sintética de 4000x3000, compila `codec.ts` em `-O2`, mede tempo e pico de memória de cada
processo, confere que o PNG gravado tem os pixels do `djpeg` e que o `djpeg` lê o JPEG gravado, e mede quanto o pacote soma ao binário. Pede `ffmpeg`,
`cjpeg`, `djpeg` e `sips` (um minuto e meio).

27/12/2026, Mac arm64, com outras tarefas na máquina. JPEG de 0,8 MB (qualidade 85), PNG de 7 MB.

| Operação (4000x3000) | native-image | Referência |
| --- | ---: | ---: |
| decodificar JPEG | 2,3 s, 91 MB | `djpeg` 0,13 s, 2 MB (sem SIMD 0,30 s); `sips` 0,09 s |
| decodificar JPEG progressivo | 2,6 s, 159 MB | `djpeg` 0,22 s, 36 MB |
| decodificar PNG | 2,4 s, 116 MB | `ffmpeg` 0,22 s, 100 MB |
| reduzir para 1000x750 | 0,85 s | `sips`, com ler e gravar: 0,06 s |
| `encodeJpeg` 85 | 1,3 s (01/01/2027; antes 2,3 s); 0,8 MB | `djpeg` e `cjpeg` 0,05 s; 0,8 MB |
| `encodePng` | 6,7 s; 6,2 MB | `sips` 0,6 s; 7,0 MB |

Binário: 1738 KB sem o pacote, 2399 KB com todas as funções (+661 KB). Em 01/01/2027: 745 e 1326 KB (+581 KB). Os tempos são os de depois do acesso em linha aos arrays tipados (`documentation/reference/KNOWN_ISSUES.md` §560).
