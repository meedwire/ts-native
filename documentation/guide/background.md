# Tarefas em segundo plano

O que o navegador já tem para trabalhar com a página fechada funciona aqui com o mesmo nome e o mesmo comportamento, no Android, iOS, macOS e Windows. Instale `native-background` e use, sem
`import`. O que o navegador não tem, algo que fica ligado com o app fechado, é uma classe do pacote.

| Para | Use | Quanto dura |
| --- | --- | --- |
| fazer algo uma vez, quando houver rede, com novas tentativas | service worker, evento `sync` | até a promessa do `waitUntil` terminar |
| repetir de tempos em tempos | service worker, evento `periodicsync` | até a promessa do `waitUntil` terminar |
| ficar ligado (impressora, música, uma conexão) | `BackgroundService` | enquanto a promessa durar |
| conversar entre a janela e o serviço | `BroadcastChannel` | até `close()` |
| ter um só dono de algo (uma sessão, um arquivo) | `navigator.locks` | até a promessa terminar, ou o processo morrer |

## Service worker

```ts
// sw.ts: o mesmo arquivo serve no navegador
declare const self: ServiceWorkerGlobalScope;

self.addEventListener("sync", (event) => {
  if (event.tag === "send-orders") event.waitUntil(sendOrders(event.lastChance));
});
self.addEventListener("periodicsync", (event) => {
  if (event.tag === "refresh") event.waitUntil(refresh());
});
```

```ts
// na página
await navigator.serviceWorker.register(new URL("./sw.ts", import.meta.url), { type: "module" });
const registration = await navigator.serviceWorker.ready;

await registration.sync.register("send-orders");
await registration.periodicSync.register("refresh", { minInterval: 15 * 60 * 1000 });
await registration.sync.getTags();
await registration.periodicSync.unregister("refresh");
```

- **O endereço se escreve `new URL("./sw.ts", import.meta.url)`**, a forma que os bundlers da web conhecem: é ela que põe o arquivo no programa. Um texto solto (`"/sw.js"`) não compila.
- **`sync` leva só a etiqueta**, como na web. O que enviar fica no armazenamento do app, e o worker lê dali.
- **A etiqueta é única.** Pedir de novo a que está na fila a faz rodar já; pedir enquanto ela roda a faz rodar outra vez no fim.
- **Use `ready` antes de `sync`.** Como na web, logo depois do primeiro `register` ainda não há worker ativo, e `sync.register` recusa com `InvalidStateError`.
- **O arquivo do worker roda em toda abertura do app**, antes da página, e é quando ele põe os ouvintes. Com o app fechado, o sistema abre o programa sem janela e o evento chega ali.

Falhou é a promessa do `waitUntil` que rejeita. `sync` tenta três vezes, com espera de 5 e de 15 minutos, e na última `event.lastChance` é `true`; `periodicsync` volta no próximo intervalo. A
tentativa é gravada antes de rodar, então um processo morto no meio conta como uma, e quem morre na terceira não volta. Uma tarefa pode rodar duas vezes: o processo morre depois de enviar e antes de anotar. Mande um identificador que o
servidor reconheça.

### Para o editor

O TypeScript não tem os tipos de `sync` e `periodicSync`. No `tsconfig.json` do app, `"types": ["app", "@meedwire/native-background/globals"]` os dá.

### O que é diferente do navegador

| No navegador | Aqui |
| --- | --- |
| o worker roda à parte, com as suas variáveis | roda no programa, e divide com a página as variáveis de um módulo que os dois importem |
| um registro por escopo | um por app; `scope` não é aceito |
| `install` e `activate` a cada versão nova do arquivo | na primeira vez, e depois de `unregister()` |
| `periodicSync` pede site instalado e permissão | sem permissão; o mínimo é o do sistema, na tabela abaixo |
| `fetch`, `push`, `message` e notificações no worker | não há: `self.addEventListener("fetch", …)` é erro de compilação |

## Serviço

```ts
import { background, BackgroundService, registerBackground, type ServiceRun } from "@meedwire/native-background";

class PrinterLink extends BackgroundService {
  static readonly kind = "connected-device";
  static readonly notification = { title: "Impressora conectada" };
  async start({ signal }: ServiceRun) { await listen(signal); }
}
registerBackground("printer", PrinterLink);

await background.start(PrinterLink);
await background.unregister(PrinterLink);
```

- **Registre no topo de um módulo que o app importa.** O sistema abre o app, os módulos rodam, e é aí que cada nome tem que aparecer. O nome é permanente.
- `signal` é o `AbortSignal` da web: avisa que o serviço vai ser encerrado. Passe-o ao `fetch` e termine logo.
- O que falha recomeça em 10 segundos. Os campos da instância não sobrevivem.
- **Escreva o tipo do parâmetro** (`ServiceRun`): no TypeScript, `extends` não dá tipo aos parâmetros de um método.

## A janela e o serviço conversam

No macOS e no Windows o serviço roda num processo próprio; no Android e no iOS, no mesmo da tela. `BroadcastChannel` e `navigator.locks` são os da web e valem nos dois casos, sem o app saber qual é.

```ts
interface State { phase: "qr" | "connected"; code?: string }

class Chat extends BackgroundService {
  static readonly kind = "remote-messaging";
  static readonly notification = { title: "Conectado" };
  // Um só dono da sessão, em todos os processos do app: a trava cai se o processo morrer.
  start({ signal }: ServiceRun) {
    return navigator.locks.request("session", { signal }, async () => {
      const channel = new BroadcastChannel<State>("chat");
      channel.postMessage({ phase: "qr", code: await firstCode() });
      await connection(signal);
    });
  }
}

// na tela
const channel = new BroadcastChannel<State>("chat");
channel.onmessage = ({ data }) => { state.set(data); };
```

- **Esse `kind` não existe no iOS**, que não deixa um app conversar com um servidor fora da tela: ali é push.
- **O canal só leva o que é dito depois.** Como na web, quem abre depois não recebe o que passou: guarde o último estado no armazenamento do app, ou peça-o por outra mensagem.
- **Só o mesmo usuário e o mesmo executável abrem o canal.** Os dois lados se conferem no sistema antes da primeira mensagem, e nada passa pela rede nem fica gravado.
- **Abra o canal da tela dentro da tela** (no componente): o topo dos módulos roda também no processo do serviço, e o ouvinte ficaria lá.
- **A mensagem vai como JSON**, com o tipo dito em `new BroadcastChannel<State>("chat")`. O que chega com outra forma (outra versão do app ainda aberta) vira `messageerror`. O tipo é de dados simples: uma união de
  objetos, `Date` ou função não compila. Os tipos da DOM não têm o `<State>`. Num
  arquivo conferido também pelo projeto web, escreva `new BroadcastChannel("chat")` e confira o `event.data`, que aqui é `unknown`.
- **Ninguém consulta de tempo em tempo:** o programa dorme no sistema até chegar algo. Um canal com ouvinte segura o programa aberto; feche-o com `close()`.
- `navigator.locks.request(nome, opções, fn)` aceita `mode` (`"exclusive"` ou `"shared"`), `ifAvailable` e `signal`. Não há `steal` nem `query()`: o sistema não tira a trava de outro processo nem diz quem
  espera nele. A ordem dos pedidos vale dentro de um processo; entre processos, quem decide é o sistema.

## O que cada sistema faz

| | Android | iOS | macOS | Windows |
| --- | --- | --- | --- | --- |
| Quem abre | `JobScheduler` | `BGTaskScheduler` | `launchd` (LaunchAgent) | Agendador de Tarefas |
| Menor intervalo | 15 min | 15 min, e o sistema escolhe a hora | 1 min | 1 min |
| Tempo por vez | uns 10 min | uns 30 s; mais só com o aparelho parado | sem limite | sem limite |
| Volta ao reiniciar o aparelho | sim | a Apple não garante | no login | no login |
| Serviço | em primeiro plano, com notificação | dentro do app, só nos modos abaixo | processo próprio, sem janela | processo próprio, sem janela |

**Android.** Peça à pessoa a permissão `android.permission.POST_NOTIFICATIONS` (Android 13 em diante): sem ela o serviço roda e a notificação não aparece. Se o processo morre, o Android o traz de
volta; depois de reiniciar o aparelho, o serviço só volta quando o app abre. `data-sync` e `media-processing` têm 6 horas por dia (Android 15): no fim, `signal` avisa. Um serviço só começa com
o app à vista. Alguns fabricantes encerram apps em segundo plano por conta própria. O pacote põe as permissões de cada `kind` no manifesto; as que a pessoa aprova (localização, câmera,
microfone, Bluetooth) é o app que pede, antes de `start`.

**iOS.** A hora é do sistema, que olha o uso do app: pode demorar horas. App que a pessoa fecha pela lista de apps abertos não acorda mais até ela o abrir. O serviço só continua com o app fora
da tela enquanto faz o que o modo diz: `media-playback` toca, `microphone` grava, `location` segue o lugar, `connected-device` fala por Bluetooth.

**macOS e Windows.** O sistema abre o mesmo programa sem janela. Com o app aberto, é ele que roda a fila; nunca os dois. No macOS a pessoa vê o app em *Ajustes > Geral > Itens de Início*, e pode
desligá-lo ali. Se o app mudar de pasta, ou for apagado, abra-o de novo para acertar o endereço, ou tire tudo com `unregister` antes de apagar.

## `kind` de um serviço

`media-playback`, `microphone`, `camera`, `location`, `connected-device`, `phone-call`, `data-sync`, `media-processing`, `health`, `remote-messaging`.

É obrigatório. No iOS só existem `media-playback`, `microphone`, `location` e `connected-device`: com outro, o app **não compila** para ele, e o erro diz por quê:

```
Property '"iOS takes the camera from an app that leaves the front: there is no service of this kind"' is missing in type 'typeof Filming'
```

## O que ainda não há

O evento `push` precisa das contas do Firebase e da Apple, e não foi feito. Linux não tem nada disto.
