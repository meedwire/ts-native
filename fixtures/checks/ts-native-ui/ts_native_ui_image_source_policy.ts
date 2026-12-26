import { console } from "native:console";
import {
  NTUI_IMAGE_MAX_DATA_URL_BYTES,
  NTUI_IMAGE_SCHEME_ASSET,
  NTUI_IMAGE_SCHEME_BLOB,
  NTUI_IMAGE_SCHEME_DATA,
  NTUI_IMAGE_SCHEME_FILE,
  NTUI_IMAGE_SCHEME_HTTP,
  NTUI_IMAGE_SCHEME_HTTPS,
  NTUI_IMAGE_SCHEME_UNKNOWN,
  ntuiImageClassifyScheme,
  ntuiImageDataUrlByteLength,
  ntuiImageDecideDecode,
  ntuiImageDecideSource,
} from "../../../packages/ts-native-ui-engine/src/image-policy.ts";

let failures = 0;

function check(label: string, actual: boolean, expected: boolean): void {
  if (actual !== expected) {
    failures += 1;
    console.log("FALHA " + label + ": esperado " + (expected ? "permitido" : "negado"));
  }
}

function checkNumber(label: string, actual: number, expected: number): void {
  if (actual !== expected) {
    failures += 1;
    console.log("FALHA " + label + ": esperado " + expected + ", recebido " + actual);
  }
}

const ROOTS = ["/var/app/assets", "/opt/bundle/"];

// --- classificacao de esquema -------------------------------------------------
checkNumber("esquema relativo", ntuiImageClassifyScheme("img/logo.png"), NTUI_IMAGE_SCHEME_ASSET);
checkNumber("esquema relativo com barra", ntuiImageClassifyScheme("/assets/logo.png"), NTUI_IMAGE_SCHEME_ASSET);
checkNumber("esquema https", ntuiImageClassifyScheme("https://cdn.exemplo/a.png"), NTUI_IMAGE_SCHEME_HTTPS);
checkNumber("esquema http", ntuiImageClassifyScheme("http://cdn.exemplo/a.png"), NTUI_IMAGE_SCHEME_HTTP);
checkNumber("esquema data", ntuiImageClassifyScheme("data:image/png;base64,AAAA"), NTUI_IMAGE_SCHEME_DATA);
checkNumber("esquema blob", ntuiImageClassifyScheme("blob:abc-123"), NTUI_IMAGE_SCHEME_BLOB);
checkNumber("esquema file", ntuiImageClassifyScheme("file:///var/app/assets/a.png"), NTUI_IMAGE_SCHEME_FILE);
// Esquema estranho NAO pode cair em "caminho relativo": seria carregar
// `javascript:` como se fosse um arquivo do aplicativo.
checkNumber("esquema desconhecido", ntuiImageClassifyScheme("javascript:alert(1)"), NTUI_IMAGE_SCHEME_UNKNOWN);

// --- decisao por esquema ------------------------------------------------------
check("asset permitido", ntuiImageDecideSource("img/logo.png", false, ROOTS).allowed, true);
check("https permitido", ntuiImageDecideSource("https://cdn.exemplo/a.png", false, ROOTS).allowed, true);
check("blob permitido", ntuiImageDecideSource("blob:abc-123", false, ROOTS).allowed, true);
check("http negado sem capacidade", ntuiImageDecideSource("http://cdn.exemplo/a.png", false, ROOTS).allowed, false);
check("http permitido com capacidade", ntuiImageDecideSource("http://cdn.exemplo/a.png", true, ROOTS).allowed, true);
check("esquema estranho negado", ntuiImageDecideSource("javascript:alert(1)", true, ROOTS).allowed, false);
check("origem vazia negada", ntuiImageDecideSource("", true, ROOTS).allowed, false);

// --- file restrito a raizes ---------------------------------------------------
check("file dentro da raiz", ntuiImageDecideSource("file:///var/app/assets/a.png", false, ROOTS).allowed, true);
check("file na raiz com barra", ntuiImageDecideSource("file:///opt/bundle/a.png", false, ROOTS).allowed, true);
check("file fora da raiz", ntuiImageDecideSource("file:///etc/passwd", false, ROOTS).allowed, false);
// PREFIXO DE SEGMENTO: `/var/app/assetsX` nao esta dentro de `/var/app/assets`.
check("file vizinho da raiz", ntuiImageDecideSource("file:///var/app/assetsX/a.png", false, ROOTS).allowed, false);
check("file com travessia", ntuiImageDecideSource("file:///var/app/assets/../../etc/passwd", false, ROOTS).allowed, false);

// --- data url -----------------------------------------------------------------
checkNumber("tamanho de data url base64", ntuiImageDataUrlByteLength("data:image/png;base64,AAAAAAAA"), 6);
const smallData = "data:image/png;base64,AAAA";
check("data pequena permitida", ntuiImageDecideSource(smallData, false, ROOTS).allowed, true);
// Base64 cresce 4/3, entao o payload precisa passar de 4 MiB * 4/3 para o
// DECODIFICADO estourar o teto. A string e montada DOBRANDO de tamanho: somar
// pedacinho por pedacinho faria centenas de milhares de copias intermediarias
// e o processo morria por memoria antes de chegar ao teste.
let bigPayload = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
while (bigPayload.length < 5600000) {
  bigPayload = bigPayload + bigPayload;
}
const bigData = "data:image/png;base64," + bigPayload;
check("data acima do teto negada", ntuiImageDecideSource(bigData, false, ROOTS).allowed, false);
checkNumber("teto de data url", NTUI_IMAGE_MAX_DATA_URL_BYTES, 4194304);

// --- guarda de decodificacao --------------------------------------------------
check("decode dentro dos limites", ntuiImageDecideDecode(1048576, 2048, 2048).allowed, true);
check("corpo acima de 32 MiB", ntuiImageDecideDecode(33554433, 16, 16).allowed, false);
// Bomba de descompressao: arquivo minusculo, area gigante.
check("area acima de 64 MP", ntuiImageDecideDecode(4096, 16384, 8192).allowed, false);
check("area exatamente no teto", ntuiImageDecideDecode(4096, 8192, 8192).allowed, true);
check("dimensao invalida", ntuiImageDecideDecode(4096, 0, 100).allowed, false);

if (failures > 0) {
  console.log("TS_NATIVE_UI_IMAGE_SOURCE_POLICY_FAILURES=" + failures);
  throw new Error("politica de origem de imagem violada");
}

console.log("TS_NATIVE_UI_IMAGE_SOURCE_POLICY_DONE");
