// Decodifica o atlas de uma face do app DIRETO para memoria do host. Separado de `app-fonts.ts` porque importa `native:ffi`
// (o caminho de MEDIDA e o Bun nao carregam isso).
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, utf8 } from "native:ffi";
import { appFaceBake } from "./app-fonts";
import { unpackAtlasRaw } from "./app-font-atlas-raw";

const unpackAtlas = foreign.indirect<(text: utf8, length: i32, to: ptr) => i32>();
const unpackAtlasAddress = foreign.addressOf(unpackAtlasRaw);

/** `dest` precisa ter largura x altura bytes ZERADOS (calloc). Devolve largura x altura, 0 se a face nao existe. */
export function appFaceDecodeAtlasInto(faceId: number, dest: ptr): number {
  const bake = appFaceBake(faceId);
  if (bake === undefined) return 0;
  // So letras de base64: um byte por posicao.
  unpackAtlas(unpackAtlasAddress, bake.atlasRleBase64, bake.atlasRleBase64.length, dest);
  return bake.atlasWidth * bake.atlasHeight;
}
