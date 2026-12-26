import { abi, type i32 } from "native:ffi";

/** Chamada so por `ntsc_dead_probe` (alcancada a partir de uma raiz exportada). */
function reachableHelper(value: i32): i32 {
  return value * 3;
}

/** Nenhuma raiz, dado ou funcao a alcanca: sai do binario. */
function neverCalledMarker(value: i32): i32 {
  return value + 4242;
}

/** So o valor-funcao (guardado em dado) a alcanca: tem que ficar. */
function viaFunctionValue(value: i32): i32 {
  return value - 1;
}
const table = [viaFunctionValue, reachableHelper];

function ntsc_dead_probe(value: i32): i32 {
  const picked = table[0]!;
  return reachableHelper(value) + picked(value);
}
abi.c(ntsc_dead_probe);
