# Atualização do app pela rede (OTA): contrato

Estado em 2026-12-28: no **Windows** e no **Android** funciona de ponta a ponta: `packages/native-updates` (servidor, cliente, ordens assinadas, diferença, lançador),
`packages/ts-native-ui-updates` (o sinal na UI) e o comando `ts-native update`. A última seção diz o que já rodou num aparelho.

Objetivo: publicar uma versão, saber o que aconteceu em cada aparelho, e poder parar ou desfazer sem depender de o app novo estar funcionando.
Não-objetivo da primeira versão: iOS (a loja da Apple não permite trocar código nativo) e a entrega pela Play Store, que tem a própria
atualização e [não aceita app que baixe código nativo de fora dela](https://support.google.com/googleplay/android-developer/answer/9888379): num app que vai para lá, `updates` fica fora.

## As peças

| Peça | Onde | Papel |
| --- | --- | --- |
| Cliente | pacote sem UI | Verifica, baixa a diferença, confere, guarda, conta |
| Lançador | programa mínimo, fora da atualização | Escolhe qual versão abrir e desfaz a que não confirmou |
| Servidor de versões | pacote sem UI, montado no servidor de quem usa | Oferece, recebe os eventos, responde quem está em quê |
| Comando | `ts-native update ...` | Publica, acompanha, pausa, cancela |

O estado na UI é um sinal (`updates.state`), não um hook. O lançador nunca muda por atualização: quem desfaz não pode ser quem pode estar quebrado.

## Usar num app

1. `ts-native update keys <arquivo>` faz o par de chaves. A privada fica com quem publica, nunca no servidor nem no repositório.
2. No `ts-native.json`: `"updates": { "url": "https://.../updates", "channel": "production" }`. O build passa a pôr o lançador no lugar do programa (Windows e Android). O Android recusa
   `http://`: para um servidor na própria máquina, o `AndroidManifest.xml` do app precisa de `android:usesCleartextTraffic="true"`.
3. No servidor: `new UpdateStore({ folder, publicKey, token })`, de `native-updates/serve`.
4. No app:

```tsx
import { updates } from "@meedwire/ts-native-ui-updates";

updates.start({ url, channel: "production", publicKey, label: loja });

<Show when={updates.state.get().ready}>
  <Pressable onPress={() => updates.reload()}>Atualizar agora</Pressable>
</Show>
```

`start` já olha sozinho depois do primeiro quadro e a cada 30 minutos (`minutes`; 5 depois de uma falha), baixa e deixa pronta. Quem quer conduzir passa
`automatic: false` e chama `updates.check()`, `updates.fetch()` e `updates.reload()`. O estado diz `enabled`, `running`, `available`, `checking`, `progress`, `ready`,
`recalled` (a versão em uso foi cancelada) e `error`. Sem lançador (no `dev`, no Bun, noutro sistema) `enabled` é falso e nada acontece.

## O comando

| Comando | O que faz |
| --- | --- |
| `update publish [--platform=windows\|android] [--percent=5] [--brake=20:0.1] [--from=<pasta>] [--no-return] --send` | Assina e publica o que o build deixou; manda só o que o servidor não tem e a diferença das 3 últimas. Sem `--send`, só mostra o que faria |
| `update status [versão]` | A tabela por versão; com a versão, os aparelhos, os motivos e a saúde |
| `update percent <versão> <n>` | Aumenta ou diminui quem recebe |
| `update pause\|resume <versão>` | Para de oferecer; volta a oferecer |
| `update cancel <versão> --send` | Ordem assinada: quem usa volta para a anterior |

A chave vem de `--key` ou `TS_NATIVE_UPDATES_KEY`; a senha de quem publica, de `TS_NATIVE_UPDATES_TOKEN`. `--brake=20:0.1` pausa sozinha com pelo menos 20
aparelhos e mais de 10% de falhas. A hora de cada passo é a de quando o **servidor** recebeu: aparelho sem rede conta depois.

## O caminho de um aparelho

```
oferecida -> baixando -> pronta -> abrindo -> confirmada
                 |          |          `----> desfeita (motivo)
                 `----------`---------------> falhou (etapa, motivo) | cancelada
```

- **Confirmada** não é "abriu": é o primeiro quadro na tela mais um tempo sem cair. Quem confirma é o app; quem cobra é o lançador.
- **Desfeita** tem sempre motivo: caiu ao abrir, não desenhou no prazo, caiu várias vezes logo depois de confirmar, ou cancelada por quem publicou.
- Fechar o app no meio não é falha. Queda de energia também não: uma abertura interrompida sem erro ganha outra tentativa; erro do próprio programa, não.
- A versão desfeita não é oferecida de novo ao mesmo aparelho. A que veio no instalador nunca é apagada: é a última saída.
- O app nunca reinicia sozinho no meio do uso. Vale na próxima abertura, ou quando o app chama `reload()`.

## O lançador no Windows

`<Nome>.exe` é o lançador; ao lado, `app/` tem a versão do instalador e `app/version.json` (`{ id, program, version }`). As que chegam pela rede ficam em
`%LOCALAPPDATA%\<id>\updates`, com o estado.

- Abre a versão da vez com um arquivo trancado que o app herda: enquanto o app vive, outro lançador não escreve o estado; o segundo clique traz a janela para a frente. Aberto com um endereço
  (`meuapp://...`) enquanto o app vive, ele abre outra instância da versão em uso, sem mexer na atualização: o endereço não se perde.
- Versão nova é **vigiada**: ele espera o app avisar que está bem (`launched()?.well()`) e só então sai. Versão já confirmada, sai na hora. Fica com 1,2 MB próprios.
- Caiu ao abrir: volta na mesma abertura, sem a pessoa clicar de novo. Não avisou em 60 s: ele a encerra e volta. Encerrada pelo Gerenciador, pelo fim da sessão ou
  fechada pela pessoa: não é falha dela.
- O código de saída separa: `0xC…` e `0xE…` são do sistema ou exceção sem dono; código diferente de zero antes de 10 s também conta; `0xFFFFFFFF` (morto à força), não.
- `launched()?.again()` pede outra abertura, que espera esta fechar. Sem lançador `launched()` é `null`: o app roda a versão que é.
- Medido num Windows 11 x86_64: 1,5 MB em disco; 27 a 45 ms do clique ao app rodando; versão que quebra troca pela anterior em 72 ms.

## O lançador no Android

A Activity carrega `libapp.so`, que com `updates` é o lançador; o app é `libversion.so`. As versões que chegam ficam em `files/updates/<versão>/` (a biblioteca e
`assets/`), só para leitura: o Android não abre um programa em que ainda se pode escrever. Kotlin não muda: o lançador entrega à Activity as funções da versão, com
os tipos que a própria classe declara (`natives.android.ts`).

- Lançador e app são **um processo só**: ninguém fica para vigiar. A versão que cai derruba o app, e a troca pela anterior é na abertura **seguinte**: a pessoa vê uma
  abertura falhar. Basta uma: `opening(…, cuts = 1)`, com o motivo `crashed-opening`.
- O Android encerra sem aviso o app que está fora da tela. Por isso o app diz que fechou ao sair da tela, se já desenhou, e que abriu ao voltar. A versão que não
  desenhou nada e foi deixada continua como aberta: conta como falha. Um processo que o sistema sobe sem abrir a tela (serviço, aviso) também conta como abertura cortada:
  app com isso ainda não deve usar `updates`.
- A versão do instalador não é copiada para fora: a diferença é aplicada sobre o arquivo no lugar dele dentro do APK (`packed.ts`).
- `reload()` abre o app em outro processo: uma biblioteca carregada não sai do processo.
- A compatibilidade inclui o lado Java: a soma das classes, das permissões e do endereço do app. Mudou o Kotlin, um `.kt` ou uma permissão, a versão não é oferecida a quem
  tem o instalador antigo.

## Métricas

O que se responde por versão, com número e com a lista de aparelhos: oferecida, baixou, instalou, confirmou, falhou (em que etapa e por quê), foi desfeita
(por quê), cancelada, e **sem resposta**: abriu a nova e não falou mais. Sem resposta é o sinal que mais importa, porque o aparelho que não abre não conta nada.

- Cada passo é gravado em disco **antes** de acontecer, com número de ordem do aparelho, e sai da fila só quando o servidor confirma. Sem rede, espera.
- O servidor descarta repetido pelo par aparelho e ordem: mandar duas vezes não conta duas vezes. A ordem vale, não o relógio do aparelho.
- O lançador também grava: a volta aparece mesmo que a versão nova nunca tenha conseguido rodar uma linha.
- Junto vai a saúde da versão: quedas, erros, travadas, memória e tempo de abertura, para comparar com a anterior.
- Aparelho é um número sorteado na instalação. O app pode dar um rótulo (a loja). Nunca vai cliente, pedido, texto digitado nem credencial.

## Parar e voltar

| Ação | Quem não baixou | Quem baixou | Quem está usando |
| --- | --- | --- | --- |
| **Pausar** | Deixa de receber | Não aplica, guarda | Continua |
| **Cancelar** | Deixa de receber | Descarta | Volta para a última confirmada, na próxima abertura ou por aviso |

- A volta usa a versão que ainda está no disco, sem baixar nada. Se não estiver, baixa como qualquer outra.
- **Freio automático:** passando de um limite de falhas e voltas, com um mínimo de aparelhos, o servidor pausa sozinho e registra o motivo.
- Pausar é decisão do servidor. Publicar e cancelar são **assinados** por quem publica, com uma chave que não fica no servidor: servidor invadido não instala nada.
- Cada ordem assinada leva um número que só cresce. O aparelho recusa ordem mais velha que a última: ninguém reapresenta uma versão antiga e furada.
- **O arquivo do servidor** é uma linha por acontecimento, gravada antes de responder. Só entra o que foi aceito. Uma linha que não se lê impede o servidor de abrir: pode ser um
  cancelamento. A última, cortada pela energia, não tem fim de linha, nunca foi respondida, e quem guarda o arquivo a descarta.
- **Campo novo:** o que viaja e o que fica gravado é lido por quem é mais velho (o lançador e a versão para onde se volta), e o leitor tipado recusa campo que não conhece.
  Por isso novidade entra em `extra`, e não ao lado dos outros campos.
- **Dados locais:** a versão que grava em formato que a anterior não lê se declara sem volta. Publicar avisa, e cancelar só impede novas instalações.

## Entrega

- Só a diferença entre a versão do aparelho e a nova; o arquivo montado tem que bater byte a byte (SHA-256) com o publicado. Não bateu, faltou base ou
  a diferença não compensa: baixa inteiro. Download interrompido continua de onde parou.
- A versão entra numa pasta própria, inteira ou nada: a troca é a gravação de um nome, depois de tudo conferido em disco.
- Compatibilidade é uma marca calculada do que a atualização não troca (sistema, arquitetura, lançador). Diferente, não é oferecida.
- Canais separados (teste, produção) e liberação por porcentagem, sorteada pelo aparelho: aumentar de 5% para 25% mantém os que já receberam.

## Provas para dizer que funciona

**Rodou num Windows de verdade (2026-12-28):** a troca inteira contra o servidor compilado (46 MB com diferença de 1,2 MB), e o lançador nos casos: boa, quebra, sai com código 1,
fechada antes de confirmar, encerrada pela pessoa, muda, sem o programa, as duas quebram, reabre e cai três vezes, segundo clique.
E o caminho inteiro com um app de UI, `ts-native update` e o servidor compilado: publicar, baixar, reabrir e confirmar; quebrar ao abrir e voltar com o motivo; pausada, zero
aparelhos em 11 s, e retomada, chegou; cancelada em uso, voltou para a anterior sem a pessoa fazer nada; servidor morto à força, com toda a história ao voltar.
Repetido em 2026-12-29, depois das mudanças que o Android pediu no código comum: os mesmos resultados.
**Rodou num Redmi de verdade (Android 16, 2026-12-28)**, com um app de UI instalado por APK (17 MB) e o servidor local: boa (publicar, baixar a diferença, `reload()`, confirmar);
cai ao abrir (SIGSEGV) e trava antes de desenhar, as duas de volta à anterior na abertura seguinte, sem serem oferecidas de novo; pausada não é oferecida, retomada chega; cancelada em
uso, volta sozinha. O servidor contou oferecida, baixou, instalou, confirmou e voltou certo em cada caso.
**De novo no mesmo Redmi, em 2026-12-29**, com o código da 0.0.5-beta e o servidor local. Um app instalado por APK, uma versão depois da outra:

| Situação | O que o aparelho fez | O que o servidor contou |
| --- | --- | --- |
| Boa | baixou 17,7 KB no lugar de 16,75 MB, reabriu nela | confirmada |
| Cai ao abrir | voltou à anterior na abertura seguinte (162,6 KB baixados) | desfeita, `crashed-opening` |
| Trava antes de desenhar | voltou à anterior depois de fechar e reabrir | desfeita, `crashed-opening` |
| Cai depois de confirmar | voltou à anterior | confirmada e depois desfeita, `crashed-after` |
| Arquivo estragado | não instalou | recusada, `checksum` |
| Rede cortada em 8,39 MB | continuou do byte 8.069.120 | pronta, sem baixar tudo de novo |
| Pausada e retomada | só recebeu depois de retomada | confirmada |
| Cancelada em uso | avisou na tela; a abertura seguinte já era a anterior | cancelada |
| Cancelada depois de baixar | nunca abriu nela | cancelada |
| Assinatura falsa | nunca viu a versão | publicação recusada (400) |

Com 100 aparelhos **simulados** no mesmo servidor: 10%, 50% e 100% chegaram a 8, 56 e 100 deles; e o freio automático parou uma versão ruim em 20, sem os outros 80 a verem.
**Não rodou ainda:** o freio automático e a porcentagem com muitos aparelhos de verdade (só com aparelhos simulados), disco cheio num aparelho.

Contra servidor local, com o programa compilado, e cada caso conferido dos **dois** lados (o que o aparelho fez e o que o servidor contou):

1. Atualização boa: diferença, conferência, confirmação. Mesmo arquivo do instalador.
2. Versão que cai ao abrir; que abre e não desenha; que cai logo depois de confirmar. As três voltam sozinhas, com o motivo certo.
3. Cancelar antes de baixar, com ela pronta e com ela em uso. Pausar e retomar.
4. Arquivo corrompido, assinatura errada, ordem velha reapresentada, disco cheio, rede cortada em cada etapa.
5. Processo morto em cada gravação: o app abre sempre, na nova ou na anterior, e nenhum evento se perde nem conta duas vezes.
6. Aparelho que some depois de aplicar aparece como sem resposta. O freio automático pausa no limite, não antes.
7. Tudo de novo num Windows e num Android de verdade.
