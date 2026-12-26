# native:react

Declara a superfície de um módulo React Native no próprio entrypoint ts-native.
O compilador remove a declaração do programa nativo e grava o contrato no
manifesto de link. O `ts-native-module-kit` usa esse contrato para gerar a ponte
TurboModule da plataforma.

```ts
import { module } from "native:react";

module({
  name: "Example",
  library: "example",
  methods: [
    {
      name: "generate",
      parameters: [{ name: "milliseconds", type: "double" }],
      result: "string",
    },
  ],
});
```

O recurso declara somente a ponte. A implementação nativa continua no entry
ts-native e as regras de cada sistema operacional continuam nos arquivos de
plataforma.
