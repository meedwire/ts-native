# JNI direto, sem adaptador C++

`native.ts` implementa a ABI de `interop.NativeMath` com `native:jni`.
`NativeMath.java` e `KotlinSmoke.kt` são hosts alternativos com o mesmo nome
binário JVM, executados em classpaths separados. O Kotlin usa `external`
diretamente; não chama a classe Java deste exemplo.

Na raiz do repositório:

```sh
bun run scripts/android/check-native-jvm-interop.ts
bun run scripts/android/check-native-jvm-interop.ts --kotlin
```

Requer Bun, clang, JDK, `nm`, `otool` (macOS) ou `ldd` (Linux).
Para Kotlin, instalar `kotlinc` no PATH ou definir `KOTLINC` com seu caminho.
O runner compila e vincula conforme o manifesto do compilador, verifica símbolos
e dependências e executa a JVM com `-Xcheck:jni`; remove os artefatos temporários.

Contrato demonstrado: inteiros de 32 bits assinados, strings ASCII, retorno
TS → JVM por `CallStaticIntMethodA`, exceção Java preservada. Inicializar uma vez,
usar o mesmo thread e não manter referências JNI após o retorno. Não é uma
biblioteca pronta para concorrência, Unicode geral, OOM ou callbacks retidos.

Há um probe boolean que **falha no estado auditado do compilador**:

```sh
bun run scripts/android/check-native-jvm-interop.ts --probe-boolean
```

Ele registra uma limitação real; não deve ser removido para declarar paridade.
Análise completa, Swift, JSI e plano Android:
[NATIVE_INTEROP.md](../../../documentation/reference/NATIVE_INTEROP.md).
