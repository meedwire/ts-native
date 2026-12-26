# Módulos React Native com `ts-native`

O comando cria um pacote consumível por um aplicativo React Native. O autor escreve
funções TypeScript; o `ts-native` gera a API JavaScript, as declarações de tipos,
os adaptadores de registro e os artefatos nativos.

```sh
ts-native create-rn-module totp --platforms=android,ios,windows,macos
cd totp
bun run build
```

`--dir` seleciona a pasta pai. `--no-install` gera o projeto sem executar
`bun install`; nesse caso, antes de instalar manualmente, registre o checkout do
compilador com `bun link` em sua raiz. O nome segue kebab-case npm, sem escopo. Plataforma desconhecida,
lista vazia/repetida e diretório não vazio falham antes de escrever o projeto.

## Código do autor

```ts
// src/native.ts
export function hello(name: string): string {
  return "Hello, " + name + "!";
}

export function add(a: number, b: number): number {
  return a + b;
}
```

No aplicativo consumidor:

```ts
import { hello, add } from "totp";

const greeting = await hello("React Native");
const result = await add(20, 22);
```

Não há esquema de métodos duplicado: as funções exportadas da entry são o contrato.
O autor mantém `src/`, `package.json`, `tsconfig.json`, `ts-native.json`, README e
um encaminhamento em `react-native.config.js` e, nos alvos Apple, um podspec
de uma linha na raiz para a descoberta pelo CLI oficial do React Native. `.ts-native/` e `dist/`
são saídas regeneráveis. Não se editam Java, Objective-C, C++, Gradle, podspec ou
projeto Visual Studio para adicionar um método.

`bun run prepare` atualiza a API e o autolinking sem compilar binários. `build`
regenera antes de compilar. Remover uma plataforma apaga seus arquivos gerados
registrados, preservando código do autor e binários já construídos.

## Contrato de métodos

- Funções nomeadas exportadas diretamente na entry, com corpo síncrono e tipos
  explícitos. Parâmetros obrigatórios `string`, `number` ou `boolean`; retorno
  desses tipos ou `void`.
- A API JavaScript retorna `Promise<T>`, inclusive para implementações síncronas.
  Exceções viram rejeições; falhas nativas não expõem detalhes internos ao JS.
- Objetos, arrays, callbacks, overloads, generics, parâmetros opcionais/default/rest,
  async, reexports e default exports são rejeitados na geração. Os nomes `then`, `__proto__`, `constructor`, `prototype` e `globalThis`
  são reservados. Não são aceitos
  silenciosamente nem convertidos para um ABI não verificado.
- Números são finitos. Strings preservam UTF-8, emoji e NUL. O envelope codificado
  tem limite de 2 MiB. O resultado também deve caber nesse limite.
- As chamadas de um módulo são serializadas: main/UI thread no Apple/Android e
  lock no provider WinRT. Funções longas bloqueiam essa execução; o contrato não
  implica pool de trabalho ou cancelamento.

O transporte privado versão 1 usa uma operação `invoke(string): Promise<string>`.
O cliente separa argumentos em lanes tipadas (`strings`, `numbers`, `booleans`);
o dispatcher compilado valida versão, método e contagem e chama a função real.
JSON em Base64 mantém a passagem por JNI e HSTRING em ASCII, evitando confundir
UTF-8 com modified UTF-8 do JNI. A codificação trabalha com bytes nativos e junta
blocos em árvore balanceada para evitar cópia quadrática no Base64.

## Plataformas e integração

| Alvo | Artefato | Registro/execução | Pré-requisitos |
| --- | --- | --- | --- |
| Android | `jniLibs/arm64-v8a` e `jniLibs/x86_64`, `.so` com páginas de 16 KiB | Java `ReactPackage`/Promise gerado; JNI emitido diretamente do TS | JDK, Android SDK e NDK; minSdk 24 |
| iOS | XCFramework, device ARM64 + simulator ARM64 | classe Objective-C registrada pelo TS via runtime; RCTBridgeModule | macOS, Xcode; iOS 15.1+ |
| macOS | slice ARM64 do mesmo XCFramework | mesmo registro Apple | macOS, Xcode; macOS 12+ |
| Windows | DLL x64 + projeto de conteúdo | provider WinRT/COM escrito em TS; ativação pelo autolinker RNW | Zig para link; Visual Studio/RNW para aplicativo |

```sh
bun run build --platform android
bun run build --platform ios,macos
bun run build --platform windows
```

`--platforms` também é aceito em `build`. Somente plataformas declaradas no
manifesto podem ser construídas. O comando tenta os alvos selecionados e relata
falhas agregadas; não anuncia artefato inexistente como sucesso. Como iOS/macOS compartilham um XCFramework,
um build Apple recompõe todas as slices Apple declaradas, preservando o outro
alvo mesmo quando `--platform` seleciona apenas um deles.

Instale o pacote no aplicativo e reconstrua o host. Android conecta o build nativo
ao `preBuild`. Apple executa o build dos alvos Apple selecionados ao avaliar o
podspec, inclusive em dependência local, e exige `pod install`. Windows referencia
um projeto gerado que constrói e copia a DLL para a saída/empacotamento do app.
Não há edição manual de AppDelegate, PackageList, imports MSBuild ou manifest COM.

Apple e Android usam o mecanismo de interoperabilidade de módulos nativos do RN;
o aplicativo precisa disponibilizá-lo. O provider Windows usa a ABI WinRT
verificada em RNW 0.81.30/0.81.32. Mudanças nessa ABI exigem atualizar juntos os
IIDs, slots e canários, não apenas mudar a versão declarada.

## O que significa remover C++

A implementação de negócio e o dispatcher são TypeScript compilado. Android usa
JNI direto e Apple usa a ABI C do runtime Objective-C; nenhum adaptador C++ por
método é escrito pelo autor. Windows mantém um header gerado de ativação exigido
pelo autolinker RNW, enquanto conversão, dispatch e provider vivem em TypeScript.
O próprio React Native/Hermes/JSI continua podendo conter C++; isso não equivale
a remover C++ de toda a dependência React Native.

## Distribuição

O módulo depende de `@meedwire/ts-native`. Criado por um CLI instalado, a dependência é uma
versão; criado a partir de um checkout, é um `link:` para ele, que precisa virar versão
antes de publicar.
O manifesto `files` inclui código, fachada e integração gerada. Não publique o
`link:` local como se fosse uma dependência disponível publicamente.

## Validação e manutenção

```sh
bun test packages/ts-native/src/rn-module.test.ts
bun test packages/ts-native-module-kit/src/rn-module
bun scripts/android/check-rn-module-android.ts --serial=<device>
bun run check:ai
bun run check:compiler:quick
bun run check:compiler
```

O dispatcher é testado compilando e executando código nativo real, incluindo
números, boolean, Unicode, NUL e erros. O canário Apple carrega a dylib, registra
uma classe Objective-C e invoca a Promise com blocos; sua interface de registro
RN é um shim de teste, não um aplicativo RN completo. O canário Windows verifica
PE/CRT/exports e pode executar COM num Windows real. Essas evidências distinguem
ABI e packaging de um teste de interface visual de aplicativo.

A geração é implementada em `packages/ts-native-module-kit/src/rn-module/`; comandos e
build ficam em `packages/ts-native/src/`. O compilador não recebe nomes de
framework de UI, projetos consumidores ou regras específicas de um módulo.

### Evidência em hosts

Em 2026-09-26, o canário Android executou 400 chamadas JNI no ART de um aparelho
ARM64 (soma, Unicode, NUL e método inválido). Compila as duas ABIs e retorna código
2/SKIP quando faltam ferramentas ou aparelho; compilação não é reportada como
execução. O build isolado com Gradle 8.11.1, AGP 8.10.1 e React Android 0.83.6
compilou o adaptador Java e produziu AAR com as bibliotecas ARM64/x86_64 e regras R8.
O scaffold instalado também passou em `tsc --noEmit`.

No Windows 11, o host COM executou 400 chamadas pelo provider/Promise real com
os mesmos casos. Um consumidor Visual Studio 2022 compilou o header contra a
projeção oficial RNW e confirmou cópia transitiva da DLL via `ProjectReference`
e ativação, sem imports manuais. Não se confunde esse host de ABI com um app
RNW/Hermes completo. `windows.test.ts` usa `TS_NATIVE_WINDOWS_RUNNER` opcional
para executar o host e `TS_NATIVE_RNW_PROJECTION` num Windows para verificar
integração com a projeção SDK instalada.

Os canários encontraram defeitos genéricos que precisaram ser corrigidos no
compilador: emissão ELF x86_64, ordem de inicialização GC/JSON, escaping dos
símbolos JNI, preservação UTF-8 no JSON e registradores vivos durante alocação
em JSON/strings. Os testes nativos respectivos permanecem nas features e no
backend; a correção não depende de detectar o nome deste módulo.

No Apple, o dispatcher real também foi invocado pelo runtime Objective-C com
Unicode/NUL, soma e erro. `pod install` foi executado em um consumidor de
empacotamento isolado (React-Core usado apenas como fixture de resolução): o
projeto Pods referencia o XCFramework real e emite sua fase de cópia. Esse gate
capturou três requisitos que `pod ipc spec` sozinho não cobre: nome do podspec
igual ao nome nativo do pod, homepage obrigatório e paths de framework relativos
à raiz do pacote. Sem homepage declarado, o pacote local usa sua URL `file://`;
a publicação deve fornecer os metadados públicos reais.

A descoberta usa o schema e os resolvers do CLI oficial instalado no exemplo RN.
Em outra máquina, `TS_NATIVE_RN_CLI_ROOT` pode apontar para um projeto com essas
dependências. Sem elas, o teste de descoberta fica explicitamente em skip; os
outros testes de geração continuam executando.
