# Contratos numericos do TS Native Core

## Seams numericos

- `Value ABI`: define int-tag, immediates e refs de heap.
- `HeapKind.Number`: preserva `f64` fracionario no subset atual.
- `Emitter`: decide quando uma expressao precisa de coerção de linguagem.
- `ASM backend`: implementa conversoes cruas e helpers runtime.
- `native:ffi`: converte `Value` TS para ABI C/JNI.
- `native:performance` e probes: produzem valores fracionarios que podem cruzar coercoes explicitas.

## Contratos

- `int` imediato e o fast path dominante.
- `HeapKind.Number` existe para fracionarios canonicos, mas nao implica suporte JS completo de `f64` em toda linguagem.
- Modulo ECMAScript completo para finitos enormes fora do intervalo de conversao inteiro do backend permanece fora do subset ate existir fixture dedicada.
- `ToInt32` e `ToUint32` sao coercoes de linguagem usadas por bitwise/shift e marshal FFI inteiro.
- `ntsc_number_normalize_int_runtime` apenas normaliza heap `Number` integral para int-tag quando a representacao exata permite.
- `normalize_int` nao substitui `ToInt32`.
- FFI `i32` deve aceitar `number` TS que esteja como heap-double fracionario e aplicar `Value -> ToInt32` antes da chamada C.

## Canarios minimos

- `(0.815 * 1000) | 0 === 815`.
- `(-0.261 * 1000) | 0 === -261`.
- `(139.429 * 1000) | 0 === 139429`.
- `(72.125 * 1000) | 0 === 72125`.
- `(-0.261 * 1000) >>> 0 === 4294967035`.
- FFI `i32` com `0.815 * 1000` deve compilar chamando `ntsc_value_to_i32_runtime`.

## Performance

- Nao colocar wall-clock em quick checks para esse contrato.
- Preservar caminho rapido para operandos ja crus/int-tag quando o emitter tiver prova local.
- Quando operandos sao `Value` dinamicos, usar helper seguro mesmo que seja mais caro.
- Se um patch alterar hot loop numerico ou optimizer, rodar o gate de performance e seguir o runbook de oscilacao.
