// O modelo do campo de texto sozinho: andar, escolher e apagar por palavra e por grafema, copiar, recortar, colar, desfazer e refazer.
// Para a frente as plataformas divergem de proposito: Option+Direita (macOS) para no FIM da palavra, Ctrl+Direita (Windows) no INICIO da proxima.
// Os comprimentos saem de `.length` do proprio runtime (bytes UTF-8 no nativo, UTF-16 no Bun), entao a mesma assercao vale nos dois.
import "native:string";
import { console } from "native:console";
import {
  NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_KEY_DELETE, NTUI_INPUT_KEY_LEFT, NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_ALT, NTUI_INPUT_MOD_CTRL, NTUI_INPUT_MOD_META, NTUI_INPUT_MOD_SHIFT, ntuiInputCanRedo, ntuiInputCanUndo, ntuiInputCaret, ntuiInputGetValue, ntuiInputHasSelection, ntuiInputModelCutSelection, ntuiInputModelFocus, ntuiInputModelHandleKey, ntuiInputModelInsertText, ntuiInputModelRedo, ntuiInputModelReset, ntuiInputModelSetValue, ntuiInputModelUndo, ntuiInputSelectWordAt, ntuiInputSelectedText, ntuiInputSelectionEnd, ntuiInputSelectionStart, ntuiInputSetCaret, ntuiInputSetSelection,
} from "../../../packages/ts-native-ui-engine/src/input/text-editing.ts";

ntuiInputModelFocus("#um", "");
ntuiInputModelInsertText("alfa beta gama");
// "alfa beta gama" — indices: a=0 ... alfa=0..4, beta=5..9, gama=10..14

// --- para tras: inicio da palavra anterior (as duas convencoes coincidem) ----
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_ALT);
if (ntuiInputCaret() !== 10) throw new Error("Option+Esquerda devia parar em 10, veio " + ntuiInputCaret());
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_CTRL);
if (ntuiInputCaret() !== 5) throw new Error("Ctrl+Esquerda devia parar em 5, veio " + ntuiInputCaret());
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_ALT);
if (ntuiInputCaret() !== 0) throw new Error("Option+Esquerda devia parar em 0, veio " + ntuiInputCaret());

// --- para frente: as convencoes DIVERGEM, de proposito ----------------------
ntuiInputSetCaret(0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_ALT);
if (ntuiInputCaret() !== 4) throw new Error("Option+Direita (fim da palavra) devia dar 4, veio " + ntuiInputCaret());
ntuiInputSetCaret(0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_CTRL);
if (ntuiInputCaret() !== 5) throw new Error("Ctrl+Direita (inicio da proxima) devia dar 5, veio " + ntuiInputCaret());

// --- Cmd vai para o extremo da LINHA, nao para a palavra --------------------
ntuiInputSetCaret(7);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_META);
if (ntuiInputCaret() !== 0) throw new Error("Cmd+Esquerda devia ir para 0, veio " + ntuiInputCaret());
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_META);
if (ntuiInputCaret() !== 14) throw new Error("Cmd+Direita devia ir para 14, veio " + ntuiInputCaret());

// --- Shift + modificador ESTENDE por palavra --------------------------------
ntuiInputSetCaret(14);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_ALT | NTUI_INPUT_MOD_SHIFT);
if (!ntuiInputHasSelection()) throw new Error("Shift+Option+Esquerda devia selecionar");
if (ntuiInputSelectionStart() !== 10 || ntuiInputSelectionEnd() !== 14) {
  throw new Error("selecao devia ser 10..14, veio " + ntuiInputSelectionStart() + ".." + ntuiInputSelectionEnd());
}

// --- apagar a PALAVRA anterior ----------------------------------------------
ntuiInputSetCaret(14);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_MOD_ALT);
if (ntuiInputGetValue("#um") !== "alfa beta ") {
  throw new Error("Option+Backspace devia deixar 'alfa beta ', veio '" + ntuiInputGetValue("#um") + "'");
}
// Cmd+Backspace apaga ate o INICIO da linha.
ntuiInputSetCaret(ntuiInputGetValue("#um").length);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_MOD_META);
if (ntuiInputGetValue("#um") !== "") {
  throw new Error("Cmd+Backspace devia esvaziar, veio '" + ntuiInputGetValue("#um") + "'");
}

// --- apagar a PALAVRA seguinte ----------------------------------------------
ntuiInputModelInsertText("um dois tres");
ntuiInputSetCaret(0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_DELETE, NTUI_INPUT_MOD_ALT);
if (ntuiInputGetValue("#um") !== " dois tres") {
  throw new Error("Option+Delete devia deixar ' dois tres', veio '" + ntuiInputGetValue("#um") + "'");
}

// --- acento faz parte da palavra --------------------------------------------
// Byte >= 0x80 conta como letra: sem isso "joao" com til pararia no meio.
ntuiInputModelSetValue("#um", "");
ntuiInputSetCaret(0);
ntuiInputModelInsertText("informação exata");
ntuiInputSetCaret(ntuiInputGetValue("#um").length);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_MOD_ALT);
if (ntuiInputGetValue("#um") !== "informação ") {
  throw new Error("palavra com acento devia sobrar inteira, veio '" + ntuiInputGetValue("#um") + "'");
}
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_MOD_ALT);
if (ntuiInputGetValue("#um") !== "") {
  throw new Error("apagar a palavra acentuada devia esvaziar, veio '" + ntuiInputGetValue("#um") + "'");
}

// --- selecionar a palavra sob o cursor (duplo clique) -----------------------
ntuiInputModelSetValue("#um", "");
ntuiInputSetCaret(0);
ntuiInputModelInsertText("alfa beta gama");
ntuiInputSelectWordAt(6);
if (ntuiInputSelectionStart() !== 5 || ntuiInputSelectionEnd() !== 9) {
  throw new Error("palavra do meio devia ser 5..9, veio " + ntuiInputSelectionStart() + ".." + ntuiInputSelectionEnd());
}


// --- por grafema (UAX #29), nunca por code point ---
ntuiInputModelReset();
function expect(name: string, got: number, want: number): void {
  if (got !== want) throw new Error(name + ": esperado " + want + " veio " + got);
}

function fresh(text: string): void {
  ntuiInputModelFocus("#um", "");
  ntuiInputSetCaret(0);
  ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT | 8);
  ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, 0);
  ntuiInputModelInsertText(text);
}

const acute = "é";
const family = "\u{1F468}‍\u{1F469}‍\u{1F467}";
const flag = "\u{1F1E7}\u{1F1F7}";
const thumb = "\u{1F44D}\u{1F3FD}";

// acento combinante: "a" + (e + U+0301) + "b"
fresh("a" + acute + "b");
expect("caret no fim", ntuiInputCaret(), ("a" + acute + "b").length);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
expect("Esquerda sobre o b", ntuiInputCaret(), ("a" + acute).length);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
expect("Esquerda sobre o e + acento combinante: UM passo", ntuiInputCaret(), "a".length);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, 0);
expect("Direita sobre e + acento: UM passo", ntuiInputCaret(), ("a" + acute).length);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, 0);
if (ntuiInputGetValue("#um") !== "ab") throw new Error("Backspace devia apagar letra + acento, veio '" + ntuiInputGetValue("#um") + "'");

// Delete adiante apaga o grafema inteiro
fresh("a" + acute + "b");
ntuiInputSetCaret("a".length);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_DELETE, 0);
if (ntuiInputGetValue("#um") !== "ab") throw new Error("Delete devia apagar letra + acento, veio '" + ntuiInputGetValue("#um") + "'");

// Shift+Esquerda seleciona o grafema inteiro
fresh("x" + family + "y");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_SHIFT);
expect("selecao da familia: inicio", ntuiInputSelectionStart(), "x".length);
expect("selecao da familia: fim", ntuiInputSelectionEnd(), ("x" + family).length);

// familia ZWJ: UM grafema para seta e Backspace
fresh("x" + family + "y");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
expect("Esquerda sobre a familia", ntuiInputCaret(), "x".length);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, 0);
if (ntuiInputGetValue("#um") !== "xy") throw new Error("Backspace devia apagar a familia inteira, veio '" + ntuiInputGetValue("#um") + "'");

// bandeira (2 indicadores) e polegar com tom de pele: um grafema cada
fresh(flag + thumb + "z");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
expect("Esquerda sobre o polegar com tom de pele", ntuiInputCaret(), flag.length);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
expect("Esquerda sobre a bandeira", ntuiInputCaret(), 0);

// clicar no MEIO de um cluster alinha a fronteira (o cursor nunca fica entre a letra e o acento)
fresh("a" + acute + "b");
ntuiInputSetCaret("a".length + 1);
expect("cursor no meio do cluster vai para a fronteira", ntuiInputCaret(), "a".length);


ntuiInputModelReset();
// --- copiar e recortar -------------------------------------------------------
ntuiInputModelFocus("#livre", "");
ntuiInputModelInsertText("alfa beta");
ntuiInputSetSelection(0, 4);
if (ntuiInputSelectedText() !== "alfa") {
  throw new Error("copiar devia dar 'alfa', veio '" + ntuiInputSelectedText() + "'");
}
if (ntuiInputGetValue("#livre") !== "alfa beta") throw new Error("copiar nao pode mexer no valor");

if (ntuiInputModelCutSelection() !== "alfa") throw new Error("recortar devia devolver 'alfa'");
if (ntuiInputGetValue("#livre") !== " beta") {
  throw new Error("recortar devia deixar ' beta', veio '" + ntuiInputGetValue("#livre") + "'");
}

// --- colar segue as MESMAS regras de digitar --------------------------------
ntuiInputSetCaret(0);
ntuiInputModelInsertText("alfa");
if (ntuiInputGetValue("#livre") !== "alfa beta") {
  throw new Error("colar devia restaurar 'alfa beta', veio '" + ntuiInputGetValue("#livre") + "'");
}

// --- desfazer agrupa a RAJADA de digitacao ----------------------------------
ntuiInputModelFocus("#livre", ntuiInputGetValue("#livre"));
ntuiInputSetCaret(ntuiInputGetValue("#livre").length);
ntuiInputModelInsertText("X");
ntuiInputModelInsertText("Y");
ntuiInputModelInsertText("Z");
if (ntuiInputGetValue("#livre") !== "alfa betaXYZ") {
  throw new Error("estado antes de desfazer: '" + ntuiInputGetValue("#livre") + "'");
}
if (!ntuiInputCanUndo()) throw new Error("devia haver passo para desfazer");
ntuiInputModelUndo();
// UM passo volta as TRES letras: a rajada e um passo so.
if (ntuiInputGetValue("#livre") !== "alfa beta") {
  throw new Error("um desfazer devia voltar a rajada inteira, veio '" + ntuiInputGetValue("#livre") + "'");
}

// --- refazer -----------------------------------------------------------------
if (!ntuiInputCanRedo()) throw new Error("depois de desfazer tem que dar para refazer");
ntuiInputModelRedo();
if (ntuiInputGetValue("#livre") !== "alfa betaXYZ") {
  throw new Error("refazer devia trazer 'alfa betaXYZ', veio '" + ntuiInputGetValue("#livre") + "'");
}

// --- mover o cursor FECHA a rajada -------------------------------------------
// "digitei, movi o cursor, digitei" tem que desfazer em DOIS passos.
ntuiInputSetCaret(0);
ntuiInputModelInsertText("Q");
ntuiInputModelUndo();
if (ntuiInputGetValue("#livre") !== "alfa betaXYZ") {
  throw new Error("desfazer depois de mover devia voltar so o Q, veio '" + ntuiInputGetValue("#livre") + "'");
}

// --- apagar e um passo SEPARADO de digitar -----------------------------------
ntuiInputSetCaret(ntuiInputGetValue("#livre").length);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_MOD_ALT);
if (ntuiInputGetValue("#livre") !== "alfa ") {
  throw new Error("Option+Backspace devia deixar 'alfa ', veio '" + ntuiInputGetValue("#livre") + "'");
}
ntuiInputModelUndo();
if (ntuiInputGetValue("#livre") !== "alfa betaXYZ") {
  throw new Error("desfazer devia restaurar a palavra apagada, veio '" + ntuiInputGetValue("#livre") + "'");
}

// --- um passo novo INVALIDA o refazer ---------------------------------------
ntuiInputModelUndo();
ntuiInputSetCaret(0);
ntuiInputModelInsertText("novo");
if (ntuiInputCanRedo()) throw new Error("digitar depois de desfazer tinha que invalidar o refazer");


console.log("TS_NATIVE_UI_INPUT_MODEL_EDITING_DONE");
