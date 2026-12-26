# `ts-native-module-kit`

Tudo que é **igual para qualquer módulo ts-native** consumido por React Native:
descobrir o compilador, compilar por alvo, ler o manifesto de link, linkar o `.so`
do Android e a `.dll` do Windows, montar `.framework`/`.xcframework` da Apple e
gerar a superfície C++ do TurboModule RN a partir de um contrato declarativo.

Existe porque isso tudo estava **dentro** do primeiro módulo que o usou — 20 arquivos em
`scripts/` que não descreviam o produto, e sim como construí-lo. Nada aqui é
dele; o segundo módulo consome igual.

```ts
import { createModuleKit } from '@meedwire/ts-native-module-kit';
const kit = createModuleKit(resolve(import.meta.dir, '..'));

kit.compile({ entry: 'src/native/totp-entry.ts', out: 'artifacts/core.dylib',
              artifact: 'shared', platform: 'darwin', exportPrefixes: ['totp_'] });
```

Para um módulo Android React Native, o consumidor declara apenas o contrato e o
entrypoint TS. O kit gera o TurboModule C++, o CMake e linka a biblioteca nativa
em uma única operação:

```ts
import { createModuleKit, defineAndroidBinding } from '@meedwire/ts-native-module-kit';

const kit = createModuleKit(resolve(import.meta.dir, '..'));
const binding = defineAndroidBinding({
  name: 'Authentication',
  library: 'authentication',
  methods: [
    {
      name: 'generate',
      parameters: [{ name: 'key', type: 'string' }, { name: 'milliseconds', type: 'double' }],
      result: 'string',
    },
  ],
});

kit.buildReactNativeAndroidModule({
  entry: 'src/react-native/android-entry.ts',
  out: 'android/src/main/jniLibs/arm64-v8a/libauthentication.so',
  binding,
});
```

O entrypoint TS usa `@abi('c')` e exporta os símbolos derivados do nome da
biblioteca. O pacote não mantém código Java nem depende de classfiles ou JAR.
O uso de `foreign.table('jni')` fica restrito à implementação de plataforma que
realmente precisa chamar APIs do Android.

## O que NÃO está aqui

Os testes do módulo. `keychain-test`, `native-abi-test`, a instrumentação de
Keystore — aquilo é contrato do produto, e fica com ele.

## React Native

`ts-native create-rn-module <nome> --platforms=android,ios,windows,macos` gera um pacote
cujo código de negócio fica em `src/native.ts`. `generateRnModule` mantém dispatcher,
fachada tipada, autolinking e integração em `.ts-native/` e `dist/`; o build da CLI
usa o kit para produzir as bibliotecas. Veja [o contrato completo](../../documentation/reference/RN_MODULES.md).
