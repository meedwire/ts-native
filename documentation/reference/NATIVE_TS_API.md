# `native:ts` — Catálogo Canônico de Intrínsecos

## Objetivo
Definir a surface documentada de intrínsecos do compilador exposta via:

```ts
import { __ntsc_* } from "native:ts";
```

O módulo `native:ts` existe para eliminar conhecimento tribal. Feature authors, passes e código de baixo nível do compilador devem descobrir intrínsecos por este catálogo, não por nomes mágicos espalhados no código.

## Regra de uso
- `native:ts` é um módulo avançado e público.
- Público, nesta fase, significa "importável e documentado", não "API recomendada para app code comum".
- A surface preferencial para aplicações continua sendo `native:string`, `native:json`, `native:map`, `native:set`, `native:time`, `native:performance`, `native:async` e demais features públicas.

## Níveis de estabilidade
- `stable-feature-api`
  - pode ser usado por runtimes de feature e por features externas quando o contrato público de alto nível não for suficiente.
- `compiler-lowered-api`
  - pode aparecer em passes/lowering e código gerado; não é a surface recomendada para código de aplicação.
- `internal-abi-bridge`
  - exportado por necessidade de compatibilidade/ABI, mas sujeito a mudança mais frequente.

## Domínios atuais

### String
- `__ntsc_string_length_native` — `stable-feature-api`
- `__ntsc_string_hash_bytes_native(value: string): number` — `internal-abi-bridge`. Hash inicial de Map e Set, antes da mistura específica da tabela. Parte de 5381 e acumula cada byte UTF-8, inclusive zeros internos, com `(h * 33 + byte) mod 2³⁰`. Colisões exigem a comparação das chaves.
- `__ntsc_string_byte_length_native`, `__ntsc_string_byte_at_native` — `stable-feature-api`
- `__ntsc_string_from_code_unit_native` — `stable-feature-api`. Escreve UM byte (0 a 255), não um caractere.
- `__ntsc_string_slice_native` — `compiler-lowered-api`. Posições em bytes.
- `__ntsc_string_seal_native(value: string): string` — `internal-abi-bridge`. Conta as unidades de uma string cujos bytes foram escritos por endereço e a devolve.
- `__ntsc_string_out_native(value: string): string` — `internal-abi-bridge`. O texto como sai do programa: a própria string, ou uma cópia com U+FFFD no lugar de cada metade solta.
- `__ntsc_string_index_of_native` — `compiler-lowered-api`
- `__ntsc_string_last_index_of_native` — `compiler-lowered-api`
- `__ntsc_string_*_api` — `compiler-lowered-api`

**Duas pistas, que não se misturam.** Bytes UTF-8: `byteLength`, `byteAt`, `byteSlice`, `byteIndexOf`, `byteLastIndexOf` e os intrínsecos
`byte_length`, `byte_at`, `slice`, `index_of`, `last_index_of`, `from_code_unit`, `from_bytes` e `data_address`. Unidades do JavaScript: `length`,
`charCodeAt`, `slice` e o resto da API de string, em UTF-16. Só no texto ASCII as duas dão o mesmo número. Runtime que guarda bytes numa string (corpo HTTP,
registro TLS, arquivo) ou varre texto por delimitador ASCII usa só a primeira. Quem usa: o gate `string-byte-lane.test.ts`.

### JSON
- `__ntsc_json_stringify_api` — `stable-feature-api`
- `__ntsc_json_stringify_extended_api` — `stable-feature-api`
- `__ntsc_json_parse_api` — `stable-feature-api`
- `__ntsc_json_parse_reviver_api` — `stable-feature-api`
- `__ntsc_json_parse_typed_native` — `internal-abi-bridge`
- `__ntsc_json_quote_string_api` — `compiler-lowered-api`
- `__ntsc_json_stringify_fail_api` — `compiler-lowered-api`
- `__ntsc_json_get_property_api` — `compiler-lowered-api`
- `__ntsc_json_set_property_api` — `compiler-lowered-api`
- `__ntsc_json_get_index_api` — `compiler-lowered-api`
- `__ntsc_json_set_index_api` — `compiler-lowered-api`

### Number / Value
- `__ntsc_number_*_native` — `compiler-lowered-api`
- `__ntsc_value_strict_eq_native` — `compiler-lowered-api`
- `__ntsc_value_strict_ne_native` — `compiler-lowered-api`

### Performance
- `__ntsc_perf_*` — `stable-feature-api`
- `__ntsc_performance_tick` — `internal-abi-bridge`

### Array
- `__ntsc_array_push_native` — `compiler-lowered-api`
- `__ntsc_array_pop_native` — `compiler-lowered-api`

### Async / Frame
- `__ntsc_async_alloc_frame` — `compiler-lowered-api`
- `__ntsc_frame_load` — `compiler-lowered-api`
- `__ntsc_frame_store` — `compiler-lowered-api`

### Collections
- `__ntsc_map_*` — `stable-feature-api`
- `__ntsc_set_*` — `stable-feature-api`

### Time
- `__ntsc_time_*_native` — `stable-feature-api`

### Timers
- `__ntsc_timer_reserve_native` — `internal-abi-bridge`
- `__ntsc_timer_arm_native` — `internal-abi-bridge`
- `__ntsc_timer_cancel_native` — `internal-abi-bridge`
- `__ntsc_timer_refresh_native` — `internal-abi-bridge`
- `__ntsc_timer_pop_ready_native` — `internal-abi-bridge`
- `__ntsc_timer_wait_ready_or_empty_native` — `internal-abi-bridge`
- `__ntsc_timer_active_count_native` — `internal-abi-bridge` (timers armados mais os já disparados na fila de prontos e ainda não retirados)
- `__ntsc_timer_shutdown_native` — `internal-abi-bridge`

Esses intrínsecos são usados pelo runtime de `native:timers` para conversar com o TimerKernel C interno. A API de aplicação é `import { setTimeout, setInterval, clearTimeout, clearInterval } from "native:timers"`; chamadas diretas aos intrínsecos não devem guardar callbacks nem executar código TS fora do runtime thread.

### FFI de sistema no Windows (`native:ffi`)
- `foreign.lib("<dll>").fn<(…) => T>("Simbolo")`: qualquer DLL do sistema por nome (alvo `windows`; outros alvos recusam). Assinatura
  obrigatória; import resolvido na ligação (`importLibraries` do manifesto + `zig dlltool`). Detalhes em `WINDOWS_ABI.md`.
- `foreign.table("vtable", { receiver: 0 }).fn<(self: ptr, …) => i32>(slot)`: método COM / virtual C++ pelo slot literal da vtable.
- `abi.c(fn)` + `foreign.addressOf(fn)`: callback do sistema (WndProc, `qsort`); `u32`/`i32` estreitados, `usize` palavra inteira.
- Biblioteca TS de apoio: `packages/native-win32` (arena de VirtualAlloc, GUID como dado, saída padrão, DXGI).
- Shaders D3D12: não é intrínseco do `native:ts`; é biblioteca TS do pacote `native-webgpu` (`import { writeHlsl } from "…/wgsl/hlsl.ts"`, `writeHlsl(checked, entry, { bindings? }) => { ok, code, profile, entryPoint, diagnostics }`): HLSL SM 5.1 por entry point para `D3DCompile` (`vs_5_1`/`ps_5_1`). Contrato em `WEBGPU_BACKEND.md`.
- WebGPU no Windows: também biblioteca TS (`native-webgpu/src/d3d12/`, escolhida por `platform.windows.ts`); `requestAdapter()`/`createDeviceSync()` são os mesmos de macOS/Android. Variáveis `NTWG_D3D12_ADAPTER`/`NTWG_D3D12_DEBUG`/`NTWG_D3D12_TRACE`. Contrato e limites em `WEBGPU_BACKEND.md`.

## Regras para manutenção
- Novo intrínseco do compilador deve ser adicionado em:
  - `packages/ts-native-compiler/src/features/ts/catalog.ts`
  - `packages/ts-native-types/index.d.ts`
  - este documento
  - `documentation/reference/ABI_SYMBOLS.md`
  - `documentation/reference/IR_SPEC.md` quando houver lowering/rewrite canônico
- Passes e emitter não devem inventar nomes `__ntsc_*` localmente se o símbolo já fizer parte do catálogo.
- Runtimes de feature devem preferir `import { ... } from "native:ts"` a depender de globais implícitos.

## Limites atuais
- O prefixo `__ntsc_` permanece nesta fase para preservar continuidade com IR/ABI existentes.
- Nem todos os exports têm estabilidade forte para app code.
- `native:ts` documenta o catálogo; ele não substitui as features públicas de mais alto nível.
