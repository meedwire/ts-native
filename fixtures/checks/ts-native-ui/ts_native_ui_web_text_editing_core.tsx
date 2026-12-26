import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import {
  NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_KEY_DELETE, NTUI_INPUT_KEY_END, NTUI_INPUT_KEY_ESCAPE, NTUI_INPUT_KEY_HOME, NTUI_INPUT_KEY_LEFT, NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_KEY_SELECT_ALL, NTUI_INPUT_MOD_SHIFT, ntuiInputAnchor, ntuiInputCaret, ntuiInputClearMarkedText, ntuiInputCompositionBegin, ntuiInputCompositionPushByte, ntuiInputCompositionText, ntuiInputDisplayCaret, ntuiInputDisplayText, ntuiInputFocusedKey, ntuiInputGetValue, ntuiInputHasMarkedText, ntuiInputHasSelection, ntuiInputModelBlur, ntuiInputModelFocus, ntuiInputModelHandleKey, ntuiInputModelInsertText, ntuiInputModelReset, ntuiInputModelSetValue, ntuiInputSelectionEnd, ntuiInputSelectionStart, ntuiInputSetMarkedText,
} from "../../../packages/ts-native-ui-engine/src/input/text-editing.ts";

// Nucleo de edicao de texto — a parte que NAO e da plataforma.
//
// Da plataforma vem so a entrada; o que backspace apaga, para onde a seta anda e
// como o cursor atravessa um acento e decidido aqui, uma vez so, e por isso da
// para gatear sem aparelho nenhum.

function assertText(what: string, actual: string, expected: string): void {
  if (actual !== expected) {
    throw new Error(what + ": esperado \"" + expected + "\", recebido \"" + actual + "\"");
  }
}

function assertNumber(what: string, actual: number, expected: number): void {
  if (actual !== expected) {
    throw new Error(what + ": esperado " + expected + ", recebido " + actual);
  }
}

ntuiInputModelReset();

// --- foco: o buffer nasce do que o elemento ja mostrava, cursor no fim -------
ntuiInputModelFocus("#email", "ola");
assertText("foco", ntuiInputFocusedKey(), "#email");
assertText("semente", ntuiInputGetValue("#email"), "ola");
assertNumber("cursor apos foco", ntuiInputCaret(), 3);

// --- insercao no cursor ------------------------------------------------------
ntuiInputModelInsertText("!");
assertText("insercao no fim", ntuiInputGetValue("#email"), "ola!");
assertNumber("cursor apos insercao", ntuiInputCaret(), 4);

ntuiInputModelHandleKey(NTUI_INPUT_KEY_HOME, 0);
assertNumber("home", ntuiInputCaret(), 0);
ntuiInputModelInsertText(">");
assertText("insercao no inicio", ntuiInputGetValue("#email"), ">ola!");
assertNumber("cursor apos insercao no inicio", ntuiInputCaret(), 1);

// --- backspace e delete ------------------------------------------------------
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, 0);
assertText("backspace", ntuiInputGetValue("#email"), "ola!");
assertNumber("cursor apos backspace", ntuiInputCaret(), 0);

// backspace no inicio nao faz nada e NAO pode devolver 1 (o host repinta a toa).
assertNumber("backspace no inicio e no-op", ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, 0), 0);
assertText("backspace no inicio preserva", ntuiInputGetValue("#email"), "ola!");

ntuiInputModelHandleKey(NTUI_INPUT_KEY_DELETE, 0);
assertText("delete", ntuiInputGetValue("#email"), "la!");
assertNumber("cursor apos delete", ntuiInputCaret(), 0);

ntuiInputModelHandleKey(NTUI_INPUT_KEY_END, 0);
assertNumber("end", ntuiInputCaret(), 3);
assertNumber("delete no fim e no-op", ntuiInputModelHandleKey(NTUI_INPUT_KEY_DELETE, 0), 0);

// --- setas -------------------------------------------------------------------
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
assertNumber("seta esquerda", ntuiInputCaret(), 2);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, 0);
assertNumber("seta direita", ntuiInputCaret(), 3);
assertNumber("seta direita no fim e no-op", ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, 0), 0);

// --- ACENTO e EMOJI: o cursor anda por LETRA, nao por unidade -----------------
// `.length` conta unidades UTF-16: "á" ocupa uma, um emoji ocupa duas. Parar no
// meio de um emoji deixaria metade dele no campo.
ntuiInputModelSetValue("#email", "cafá");
assertNumber("tamanho de \"cafá\"", ntuiInputGetValue("#email").length, 4);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_END, 0);
assertNumber("cursor no fim", ntuiInputCaret(), 4);

ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
assertNumber("seta esquerda atravessa o acento inteiro", ntuiInputCaret(), 3);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, 0);
assertNumber("seta direita atravessa o acento inteiro", ntuiInputCaret(), 4);

// Backspace tem que comer o acento INTEIRO.
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, 0);
assertText("backspace apaga o acento inteiro", ntuiInputGetValue("#email"), "caf");
assertNumber("cursor apos apagar o acento", ntuiInputCaret(), 3);

ntuiInputModelSetValue("#email", "oi🙂");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_END, 0);
assertNumber("cursor depois do emoji", ntuiInputCaret(), 4);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
assertNumber("seta esquerda atravessa o emoji inteiro", ntuiInputCaret(), 2);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, 0);
assertText("backspace apaga o emoji inteiro", ntuiInputGetValue("#email"), "oi");
ntuiInputModelSetValue("#email", "caf");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_END, 0);

// --- composicao por bytes (o canal host -> app) ------------------------------
// Nao ha marshalling de string no FFI: o host empilha os bytes UTF-8 e commita.
// "é" em UTF-8 = 0xC3 0xA9.
ntuiInputCompositionBegin();
ntuiInputCompositionPushByte(0xc3);
ntuiInputCompositionPushByte(0xa9);
assertNumber("commit da composicao", ntuiInputModelInsertText(ntuiInputCompositionText()), 1);
assertText("composicao inserida", ntuiInputGetValue("#email"), "café");
assertNumber("cursor apos composicao", ntuiInputCaret(), 4);

// E o que entrou continua sendo um caractere so para a navegacao.
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, 0);
assertNumber("acento da composicao anda inteiro", ntuiInputCaret(), 3);

// --- sem foco, nada acontece -------------------------------------------------
ntuiInputModelBlur();
assertText("blur", ntuiInputFocusedKey(), "");
assertNumber("insercao sem foco e no-op", ntuiInputModelInsertText("x"), 0);
assertNumber("tecla sem foco e no-op", ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, 0), 0);
assertText("valor preservado sem foco", ntuiInputGetValue("#email"), "café");

// --- escape solta o foco -----------------------------------------------------
ntuiInputModelFocus("#email", "café");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_ESCAPE, 0);
assertText("escape solta o foco", ntuiInputFocusedKey(), "");

// --- dois campos nao se misturam ---------------------------------------------
ntuiInputModelFocus("#senha", "");
ntuiInputModelInsertText("1234");
assertText("segundo campo", ntuiInputGetValue("#senha"), "1234");
assertText("primeiro campo intacto", ntuiInputGetValue("#email"), "café");

// --- SELECAO ---------------------------------------------------------------
// Shift ESTENDE a selecao; sem shift, mover o cursor a COLAPSA. E a unica
// diferenca entre navegar e selecionar.
ntuiInputModelReset();
ntuiInputModelFocus("#sel", "abcdef");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_HOME, 0);
assertNumber("sem selecao no inicio", ntuiInputHasSelection() ? 1 : 0, 0);

ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
assertNumber("selecao existe", ntuiInputHasSelection() ? 1 : 0, 1);
assertNumber("inicio da selecao", ntuiInputSelectionStart(), 0);
assertNumber("fim da selecao", ntuiInputSelectionEnd(), 2);

// Seta SEM shift COLAPSA para a borda, nao anda um caractere.
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, 0);
assertNumber("colapsa na borda direita", ntuiInputCaret(), 2);
assertNumber("selecao sumiu", ntuiInputHasSelection() ? 1 : 0, 0);

// Digitar com selecao SUBSTITUI o trecho — inserir sem apagar e o erro classico.
ntuiInputModelHandleKey(NTUI_INPUT_KEY_HOME, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
ntuiInputModelInsertText("X");
assertText("insercao substitui a selecao", ntuiInputGetValue("#sel"), "Xdef");
assertNumber("cursor apos substituir", ntuiInputCaret(), 1);

// Backspace com selecao apaga a SELECAO, nao um caractere.
ntuiInputModelHandleKey(NTUI_INPUT_KEY_END, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_SHIFT);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_SHIFT);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_BACKSPACE, 0);
assertText("backspace apaga a selecao", ntuiInputGetValue("#sel"), "Xd");
assertNumber("sem selecao apos apagar", ntuiInputHasSelection() ? 1 : 0, 0);

// Selecionar tudo.
ntuiInputModelHandleKey(NTUI_INPUT_KEY_SELECT_ALL, 0);
assertNumber("selecionar tudo: inicio", ntuiInputSelectionStart(), 0);
assertNumber("selecionar tudo: fim", ntuiInputSelectionEnd(), 2);

// Selecao ao CONTRARIO (da direita para a esquerda) vale igual: os extremos saem
// ordenados, nao na ordem em que foram feitos.
ntuiInputModelSetValue("#sel", "abcdef");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_END, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_SHIFT);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_SHIFT);
assertNumber("ancora fica a direita", ntuiInputAnchor(), 6);
assertNumber("cursor fica a esquerda", ntuiInputCaret(), 4);
assertNumber("extremos ordenados: inicio", ntuiInputSelectionStart(), 4);
assertNumber("extremos ordenados: fim", ntuiInputSelectionEnd(), 6);

// Selecao atravessa ACENTO por CARACTERE, nao por byte.
ntuiInputModelSetValue("#sel", "café");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_END, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_LEFT, NTUI_INPUT_MOD_SHIFT);
assertNumber("selecao pega o acento inteiro", ntuiInputSelectionStart(), 3);
assertNumber("selecao vai ate o fim", ntuiInputSelectionEnd(), 4);
ntuiInputModelInsertText("e");
assertText("substituir o acento", ntuiInputGetValue("#sel"), "cafe");

// --- TEXTO PROVISORIO DO IME (marked text) ----------------------------------
// O IME mostra o que esta sendo composto ANTES de confirmar. O provisorio fica
// GUARDADO A PARTE do valor: ele nao foi confirmado, e o valor do campo nao pode
// enxerga-lo.
ntuiInputModelReset();
ntuiInputModelFocus("#ime", "ab");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_END, 0);

assertNumber("marcar provisorio", ntuiInputSetMarkedText("ni"), 1);
assertNumber("tem provisorio", ntuiInputHasMarkedText() ? 1 : 0, 1);
// O VALOR nao muda — o provisorio nao foi confirmado.
assertText("valor nao ve o provisorio", ntuiInputGetValue("#ime"), "ab");
// O EXIBIDO ve — e e isto que a tela desenha.
assertText("exibido intercala o provisorio", ntuiInputDisplayText("#ime"), "abni");

// Atualizar a composicao SUBSTITUI o provisorio, nao acumula.
ntuiInputSetMarkedText("に");
assertText("provisorio substituido", ntuiInputDisplayText("#ime"), "abに");
assertText("valor segue intacto", ntuiInputGetValue("#ime"), "ab");

// Confirmar troca o provisorio pelo texto real — sem duplicar.
ntuiInputCompositionBegin();
ntuiInputCompositionPushByte(0xe3);
ntuiInputCompositionPushByte(0x81);
ntuiInputCompositionPushByte(0xab);
ntuiInputClearMarkedText();
assertNumber("commit da composicao IME", ntuiInputModelInsertText(ntuiInputCompositionText()), 1);
assertNumber("provisorio limpo apos commit", ntuiInputHasMarkedText() ? 1 : 0, 0);
assertText("confirmado uma vez so", ntuiInputGetValue("#ime"), "abに");
assertText("exibido igual ao valor", ntuiInputDisplayText("#ime"), "abに");

// Cancelar a composicao descarta o provisorio sem inserir nada.
ntuiInputSetMarkedText("xy");
assertText("provisorio visivel", ntuiInputDisplayText("#ime"), "abにxy");
assertNumber("cancelar", ntuiInputClearMarkedText(), 1);
assertText("cancelar nao insere", ntuiInputGetValue("#ime"), "abに");
assertText("exibido volta ao valor", ntuiInputDisplayText("#ime"), "abに");

// Comecar a compor com SELECAO substitui o trecho selecionado.
ntuiInputModelSetValue("#ime", "abcdef");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_HOME, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
ntuiInputSetMarkedText("Z");
assertText("compor substitui a selecao", ntuiInputDisplayText("#ime"), "Zcdef");
assertText("valor ja perdeu a selecao", ntuiInputGetValue("#ime"), "cdef");

// Marcar VAZIO sem composicao ativa e no-op — nunca pode apagar a selecao.
ntuiInputModelReset();
ntuiInputModelFocus("#vazio", "abcdef");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_HOME, 0);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
ntuiInputModelHandleKey(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
assertNumber("marcar vazio sem composicao e no-op", ntuiInputSetMarkedText(""), 0);
assertText("selecao intacta", ntuiInputGetValue("#vazio"), "abcdef");
assertNumber("selecao ainda existe", ntuiInputHasSelection() ? 1 : 0, 1);

// Durante a composicao o cursor fica DEPOIS do provisorio, como em qualquer campo.
ntuiInputModelReset();
ntuiInputModelFocus("#cur", "ab");
ntuiInputModelHandleKey(NTUI_INPUT_KEY_END, 0);
assertNumber("cursor exibido sem composicao", ntuiInputDisplayCaret(), 2);
ntuiInputSetMarkedText("xyz");
assertNumber("cursor confirmado nao anda", ntuiInputCaret(), 2);
assertNumber("cursor EXIBIDO fica depois do provisorio", ntuiInputDisplayCaret(), 5);

console.log("TS_NATIVE_UI_WEB_TEXT_EDITING_CORE_DONE");
