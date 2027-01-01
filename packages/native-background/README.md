# native-background

O que o navegador tem para trabalhar com a página fechada, com o mesmo nome e o mesmo comportamento, no Android, iOS, macOS e Windows; e um serviço que fica ligado, que a web não tem. Como se
usa, o que cada sistema faz e o que difere do navegador: [guia](../../documentation/guide/background.md).

```ts
// sw.ts
self.addEventListener("sync", (event) => { event.waitUntil(sendOrders(event.lastChance)); });

// na página: os nomes da web não pedem import
await navigator.serviceWorker.register(new URL("./sw.ts", import.meta.url), { type: "module" });
const { sync, periodicSync } = await navigator.serviceWorker.ready;
await sync.register("send-orders");
await periodicSync.register("refresh", { minInterval: 15 * 60 * 1000 });

// entre a janela e o serviço, que no computador são dois processos
const channel = new BroadcastChannel<State>("chat");
await navigator.locks.request("session", { signal }, () => connection(signal));
```

## Limites

- **Um service worker por app**, que roda no programa e não à parte. `sync` leva só a etiqueta. O nome de um serviço é permanente.
- **Android:** mínimo de 15 minutos; uns 10 minutos por vez. Serviço só começa com o app à vista, e depois de reiniciar o aparelho só volta quando o app abre. `data-sync` e `media-processing`: 6
  horas por dia. A notificação só aparece com `POST_NOTIFICATIONS`, que o app pede.
- **iOS:** o sistema escolhe a hora; uns 30 segundos por vez, e mais só com o aparelho parado. App fechado à força não acorda. Serviço só em `media-playback`, `microphone`, `location` e
  `connected-device`; outro `kind` não compila. O simulador recusa todo agendamento.
- **macOS:** LaunchAgent, mínimo de 1 minuto, com a pessoa na sessão. Ela pode desligá-lo em Itens de Início.
- **Windows:** Agendador de Tarefas, mínimo de 1 minuto, com a pessoa na sessão. Não pede MSIX.
- **Canal e travas:** entre processos só no macOS e no Windows, e só do mesmo executável aberto pela mesma pessoa. A mensagem vai em JSON, com até 16 milhões de caracteres. Sem `steal` nem `query()`.
- **Não há** `push`, `fetch` no worker, Cache API nem Linux.

## Como é feito

| Arquivo | O que faz |
| --- | --- |
| `service-worker.ts`, `worker-scope.ts` | `navigator.serviceWorker` e `self`: o que a página e o worker veem |
| `registration.ts`, `worker-events.ts` | o registro, que liga a fila aos eventos; `whenExtended` diz o que vai no manifesto e no `Info.plist` |
| `engine.ts` | a fila de etiquetas, sem nada de sistema: três tentativas, gravada como falhada antes de rodar |
| `files.ts`, `lock*.ts` | a fila em `background.json`, na pasta do app; no macOS e no Windows, a trava que deixa um só processo rodá-la |
| `host-desktop.ts`, `alarm*.ts`, `agent.macos.ts`, `scheduled.windows.ts`, `wait.ts` | o pedido ao `launchd` e ao Agendador, e quando vale trocá-lo |
| `host-phone.ts`, `host.android.ts`, `host.ios.ts` | o `JobScheduler` e o `BGTaskScheduler` |
| `service.ts`, `service-{agent,desktop,host,kind,names,phone,run}*.ts` | o serviço: um processo próprio no computador; dentro do app no celular |
| `broadcast-channel.ts`, `channel-*.ts` | o canal: soquete Unix no macOS, named pipe no Windows, com os dois lados conferidos (pessoa e executável) antes da primeira mensagem; nada disso no celular |
| `locks.ts`, `locks-*.ts` | a fila de cada nome neste processo, e a trava do sistema (`flock`, `LockFileEx`), que cai se o processo morrer |
| `opened.ts`, `tick.ts`, `turn*.ts` | para quem monta o app: se este processo foi aberto para a fila ou para um serviço, e quem dá os turnos ao programa sem janela |

O `JobScheduler` no lugar do WorkManager: é do sistema, tem o mesmo mínimo, e é quem o WorkManager usa. O WorkManager traria 2,0 MB de AAR e o Room.

## Tamanho

`-O2`, em 31/12/2026. O pacote traz junto o que precisa do runtime (JSON, `AbortSignal`, promessas, `URL`), então pesa menos no app que já o usa. A primeira coluna é uma página vazia; a segunda e a
terceira, `examples/react` com um `fetch` que lê JSON.

| | macOS, página vazia | macOS, app com `fetch` e JSON | Android (APK arm64), o mesmo app |
| --- | --- | --- | --- |
| sem o pacote | 9.290.656 | 10.436.160 | 10.830.559 |
| só service worker | +706 KB | +384 KB | não medido |
| só `BackgroundService` | +389 KB | +148 KB | não medido |
| só `BroadcastChannel` | +565 KB | +276 KB | não medido |
| só `navigator.locks` | +405 KB | +222 KB | não medido |
| os quatro | +1.273 KB | +804 KB | +902 KB |

Uns 236 KB do service worker são a classe `URL`, por causa de `new URL("./sw.ts", import.meta.url)`.

Quem não usa o pacote não paga: `examples/battery` sai idêntico no macOS e no iOS; no Windows e no Android o assembly é idêntico, e o `.exe` e o APK têm o mesmo tamanho.

## Provas

Executado = o caminho rodou, com `fixtures/labs/native-background/`, em 31/12/2026. O mesmo `page.ts` e o mesmo `sw.ts` rodam no Chrome (`bun fixtures/labs/native-background/chrome.ts`): `sync` até o
fim; `periodicSync` é recusado lá com `NotAllowedError`, porque o site não está instalado.

| Sistema | Service worker | Serviço | Canal e travas |
| --- | --- | --- | --- |
| macOS 26 | executado: com o app morto, o `launchd` abre a fila sem janela, a segunda tentativa sai 5 minutos depois e o `periodicsync` a cada minuto | executado: volta sozinho depois de `kill -9`; o aviso chega no SIGTERM | executado no app, entre a janela e o serviço (21 ms), e entre dois programas: a trava cai com `kill -9`, e um programa estranho não ouve nem é ouvido |
| Windows | executado: com o app morto, o Agendador abre a fila sem janela | executado: volta sozinho depois de morto | executado no app, entre a janela e o serviço (2 ms), e entre dois programas, como no macOS |
| Android (emulador, API 36) | executado: com o app morto, o `JobScheduler` abre o app sem Activity | executado: processo morto volta sem Activity, com a notificação | só compilado; ali há um processo só |
| iOS (simulador) | executado com o app aberto; a chamada do `BGTaskScheduler`, só com um substituto, porque o simulador recusa o agendamento | executado com o app aberto | só compilado; ali há um processo só |

**Não provado:** `periodicsync` no Android e no iOS (o mínimo é de 15 minutos, e a prova não esperou); um iPhone (a hora que o sistema escolhe, e o serviço fora da tela com áudio, lugar ou Bluetooth); um aparelho Android, o reinício dele e o limite de 6 horas.

Teste: `bun run test native-background`.
