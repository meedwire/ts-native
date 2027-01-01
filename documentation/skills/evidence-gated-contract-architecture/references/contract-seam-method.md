# Metodo Contract-Seam

## Definicoes

- `seam`: fronteira onde um dado cruza responsabilidade. Exemplos: IR -> emitter, emitter -> ASM backend, app TS -> bridge, bridge -> host, host -> renderer.
- `contract`: comportamento observavel que o seam promete manter.
- `first divergent stage`: primeiro seam onde a evidencia deixa de bater com o contrato anterior.
- `canary`: teste pequeno que falha se a regressao voltar.
- `fitness function`: gate automatizado que protege uma propriedade arquitetural ou de custo.

## Template de investigacao

1. Objetivo verificavel:
2. Nao-objetivo:
3. Arquivos permitidos:
4. Pipeline/seams:
5. Cenario controlado:
6. Telemetria validada:
7. Artefato 1:
8. Artefato 2:
9. Primeiro estagio divergente:
10. Patch permitido:
11. Canary:
12. Contrato de performance:
13. Comandos de validacao:

## Criterios de causa fechada

- O cenario controlado reproduz a divergencia ou prova que a camada esta correta.
- A telemetria usada passou selftest ou tem origem deterministica.
- A primeira divergencia aparece antes de qualquer correcao.
- Dois artefatos independentes confirmam o mesmo ponto.
- O canario falha antes da correcao ou cobre diretamente o padrao que escapou.

## Anti-padroes proibidos

- Corrigir renderer quando a pintura que ele recebe ja esta errada.
- Corrigir runtime web quando fixture runtime passa e bridge diverge.
- Aceitar screenshot como prova unica.
- Usar log multi-arg/string dinamica sem selftest quando o log e evidencia causal.
- Adicionar benchmark wall-clock em quick check sem runbook de oscilacao.
