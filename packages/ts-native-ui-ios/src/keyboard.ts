// Writing on iOS: the keyboard, what it asks of the field a person is in, the menu of copy and paste, and how much of the page the keyboard
// covers. The system talks to a view that takes the text (`UITextInput`); this one is over the page, shows nothing and leaves every touch to
// the page. What an edit does is decided in the engine, as in the other systems.
import "native:string";
import type { ptr } from "native:ffi";
import { Map } from "native:map";
import { NSValue, type NSNotification } from "apple:Foundation";
import {
  UIDevice, UIEditMenuConfiguration, UIEditMenuInteraction, UIEditMenuInteractionDelegate, UIGestureRecognizerDelegate, UIGestureRecognizerStateBegan, UIGestureRecognizerStateChanged, UIGestureRecognizerStateEnded,
  UIKeyboardAppearanceDark, UIKeyboardAppearanceDefault, UIKeyboardFrameEndUserInfoKey, UIKeyboardTypeDecimalPad, UIKeyboardTypeDefault, UIKeyboardTypeEmailAddress, UIKeyboardTypeNumberPad,
  UIKeyboardTypeNumbersAndPunctuation, UIKeyboardTypePhonePad, UIKeyboardTypeURL, UIKeyboardTypeWebSearch, UILongPressGestureRecognizer, UIPasteboard, UIReturnKeyDefault, UIReturnKeyDone, UIReturnKeyGo, UIReturnKeyNext,
  UIReturnKeySearch, UIReturnKeySend, UITextAutocapitalizationTypeAllCharacters, UITextAutocapitalizationTypeNone, UITextAutocapitalizationTypeSentences, UITextAutocapitalizationTypeWords, UITextAutocorrectionTypeDefault,
  UITextAutocorrectionTypeNo, UITextContentTypeAddressCity, UITextContentTypeAddressState, UITextContentTypeCountryName, UITextContentTypeCreditCardNumber, UITextContentTypeEmailAddress, UITextContentTypeFamilyName,
  UITextContentTypeFullStreetAddress, UITextContentTypeGivenName, UITextContentTypeJobTitle, UITextContentTypeName, UITextContentTypeNewPassword, UITextContentTypeNickname, UITextContentTypeOneTimeCode,
  UITextContentTypeOrganizationName, UITextContentTypePassword, UITextContentTypePostalCode, UITextContentTypeStreetAddressLine1, UITextContentTypeStreetAddressLine2, UITextContentTypeTelephoneNumber, UITextContentTypeURL,
  UITextContentTypeUsername, UITextInlinePredictionTypeNo, UITextInput, UITextInputStringTokenizer, UITextInputTokenizer, UITextLayoutDirectionDown, UITextLayoutDirectionLeft, UITextLayoutDirectionUp, UITextPosition,
  UITextRange, UITextSelectionRect, UIView, type UITextInputDelegate,
} from "apple:UIKit";
import type { CGRect } from "apple:CoreGraphics";
import type { QuadWindow } from "@meedwire/ts-native-ui-gpu/quad-window";
import { KEY_BACKSPACE, KEY_ENTER, KEY_ESCAPE, KEY_TAB, type Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { chooseText, chooseWord, inField, keyboardWish, replaceText, textBoxes, textChosen, textComposed, textIndexAt, textShown, type KeyboardWish, type TextBox } from "@meedwire/ts-native-ui-engine/box-tree/text-input";

let page: QuadWindow | undefined = undefined;
// Runs what the edit left to do, and asks for a frame.
let changed: () => void = (): void => {};
// The system sends the text here, and the one that ends it is this file and not the person.
let holds = false, leaving = false;
// The engine is doing what the system asked.
let busy = false;
let listener: UITextInputDelegate | null = null;
// What the system knows of the field: when the app or a touch makes it another, the system has to hear of it.
let field: Screen["focus"] = undefined;
let wish: KeyboardWish | undefined = undefined;
let known = "", knownStart = 0, knownEnd = 0;

const NO_BOX: CGRect = { origin: { x: 0, y: 0 }, size: { width: 0, height: 0 } };
const shown = (): string => page?.screen === undefined ? "" : textShown(page.screen);
const acrossPage = (): number => (page?.left ?? 0) / (page?.scale ?? 1);
const downPage = (): number => (page?.top ?? 0) / (page?.scale ?? 1);

// A position is an object with nothing in it: which index it is stays here. There is one for each index that the system asked about.
const positions = new Map<number, UITextPosition>(), indexes = new Map<ptr, number>();
function positionAt(index: number): UITextPosition {
  const before = positions.get(index);
  if (before !== undefined) return before;
  const made = UITextPosition.new();
  positions.set(index, made);
  indexes.set(made.nativeReference, index);
  return made;
}
function indexOf(position: UITextPosition): number { return Math.min(indexes.get(position.nativeReference) ?? 0, shown().length); }
function rangeOf(start: number, end: number): UITextRange {
  return UITextRange.implement({ start: () => positionAt(start), end: () => positionAt(end), isEmpty: () => start === end });
}
function inside(index: number): UITextPosition | null { return index < 0 || index > shown().length ? null : positionAt(index); }

// Without half of a character at an end: the system takes no such text.
function part(from: number, to: number): string {
  const text = shown(), first = text.charCodeAt(from), last = text.charCodeAt(to - 1);
  return from >= to ? "" : text.slice(first >= 0xdc00 && first < 0xe000 ? from + 1 : from, last >= 0xd800 && last < 0xdc00 ? to - 1 : to);
}

function boxOf(box: TextBox): CGRect { return { origin: { x: box.x + acrossPage(), y: box.y + downPage() }, size: { width: box.width, height: box.height } }; }
function boxesOf(start: number, end: number): CGRect[] { return page?.screen === undefined ? [] : textBoxes(page.screen, start, end).map(boxOf); }
function caretOf(index: number): CGRect {
  const { origin, size } = boxesOf(index, index)[0] ?? NO_BOX;
  return { origin, size: { width: 2, height: size.height } };
}
function indexAt(x: number, y: number): number { return page?.screen === undefined ? 0 : textIndexAt(page.screen, x - acrossPage(), y - downPage()); }

function note(screen: Screen): void {
  const { start, end } = textChosen();
  known = textShown(screen);
  knownStart = start;
  knownEnd = end;
}
/** The text or what is chosen of it changed, and it was not the keyboard. */
function tell(screen: Screen): void {
  const input = UITextInput.cast(view), isText = textShown(screen) !== known;
  if (isText) listener?.textWillChange(input);
  listener?.selectionWillChange(input);
  note(screen);
  listener?.selectionDidChange(input);
  if (isText) listener?.textDidChange(input);
}
/** What the keyboard does. `expected` is the text that it counts on: an app may have kept another. */
function write(edit: (screen: Screen) => void, expected?: string): void {
  const screen = page?.screen;
  if (screen === undefined) return;
  busy = true;
  edit(screen);
  busy = false;
  if (expected !== undefined && textShown(screen) !== expected) { known = expected; tell(screen); } else note(screen);
  hideMenu();
  changed();
}
function replace(from: number, to: number, text: string): void {
  const before = shown();
  write((screen) => { replaceText(screen, from, to, text); }, before.slice(0, from) + text + before.slice(to));
}
function insert(text: string): void {
  if (text === "\n") { write((screen) => { screen.key(KEY_ENTER, 0); }); return; }
  if (text === "\t") { write((screen) => { screen.key(KEY_TAB, 0); }); return; }
  const { start, end } = textComposed() ?? textChosen(), before = shown();
  write((screen) => { screen.insert(text); }, before.slice(0, start) + text + before.slice(end));
}

const KEYBOARDS = new Map<string, number>([
  ["numeric", UIKeyboardTypeNumberPad], ["decimal", UIKeyboardTypeDecimalPad], ["number", UIKeyboardTypeNumbersAndPunctuation], ["tel", UIKeyboardTypePhonePad], ["email", UIKeyboardTypeEmailAddress], ["url", UIKeyboardTypeURL], ["search", UIKeyboardTypeWebSearch],
]);
const RETURNS = new Map<string, number>([["done", UIReturnKeyDone], ["go", UIReturnKeyGo], ["next", UIReturnKeyNext], ["search", UIReturnKeySearch], ["send", UIReturnKeySend]]);
const CAPITALS = new Map<string, number>([
  ["none", UITextAutocapitalizationTypeNone], ["off", UITextAutocapitalizationTypeNone], ["words", UITextAutocapitalizationTypeWords], ["characters", UITextAutocapitalizationTypeAllCharacters],
]);
const CONTENTS = new Map<string, string>([
  ["name", UITextContentTypeName], ["given-name", UITextContentTypeGivenName], ["family-name", UITextContentTypeFamilyName], ["nickname", UITextContentTypeNickname], ["organization-title", UITextContentTypeJobTitle],
  ["organization", UITextContentTypeOrganizationName], ["username", UITextContentTypeUsername], ["current-password", UITextContentTypePassword], ["new-password", UITextContentTypeNewPassword], ["one-time-code", UITextContentTypeOneTimeCode],
  ["email", UITextContentTypeEmailAddress], ["tel", UITextContentTypeTelephoneNumber], ["url", UITextContentTypeURL], ["street-address", UITextContentTypeFullStreetAddress], ["address-line1", UITextContentTypeStreetAddressLine1],
  ["address-line2", UITextContentTypeStreetAddressLine2], ["address-level1", UITextContentTypeAddressState], ["address-level2", UITextContentTypeAddressCity], ["country-name", UITextContentTypeCountryName],
  ["postal-code", UITextContentTypePostalCode], ["cc-number", UITextContentTypeCreditCardNumber],
]);
// What is written in these is no sentence of a language.
const isCode = (): boolean => wish !== undefined && (wish.secret || wish.type === "email" || wish.type === "url" || wish.complete === "username" || !wish.correct);
const helps = (): number => isCode() ? UITextAutocorrectionTypeNo : UITextAutocorrectionTypeDefault;

const input = UITextInput.conform({
  hasText: () => shown().length > 0,
  insertText: insert,
  deleteBackward: () => { write((screen) => { screen.commit(); screen.key(KEY_BACKSPACE, 0); }); },
  textInRange: (range) => part(indexOf(range.start), indexOf(range.end)),
  replaceRangeWithText: (range, text) => { replace(indexOf(range.start), indexOf(range.end), text); },
  selectedTextRange: () => { const { start, end } = textChosen(); return field === undefined ? null : rangeOf(start, end); },
  setSelectedTextRange: (range) => {
    const now = textChosen();
    if (range === null) return;
    const start = indexOf(range.start), end = indexOf(range.end);
    // The system says it again while a text is composed, and choosing would end it.
    if (start !== now.start || end !== now.end) write((screen) => { chooseText(screen, start, end); });
  },
  markedTextRange: () => { const at = textComposed(); return at === undefined ? null : rangeOf(at.start, at.end); },
  markedTextStyle: () => null,
  setMarkedTextStyle: () => {},
  setMarkedTextSelectedRange: (text) => { write((screen) => { screen.compose(text ?? ""); }); },
  // The system says it for every end of a selection, and also while the keyboard leaves.
  unmarkText: () => { if (textComposed() !== undefined) write((screen) => { screen.commit(); }); },
  beginningOfDocument: () => positionAt(0),
  endOfDocument: () => positionAt(shown().length),
  textRangeFromPositionToPosition: (from, to) => { const a = indexOf(from), b = indexOf(to); return rangeOf(Math.min(a, b), Math.max(a, b)); },
  positionFromPositionOffset: (from, offset) => inside(indexOf(from) + offset),
  positionFromPositionInDirectionOffset: (from, way, offset) => {
    const index = indexOf(from);
    if (way !== UITextLayoutDirectionUp && way !== UITextLayoutDirectionDown) return inside(index + (way === UITextLayoutDirectionLeft ? -offset : offset));
    const { origin, size } = caretOf(index);
    return positionAt(indexAt(origin.x, origin.y + size.height * (way === UITextLayoutDirectionUp ? 0.5 - offset : 0.5 + offset)));
  },
  comparePositionToPosition: (one, other) => Math.sign(indexOf(one) - indexOf(other)),
  offsetFromPositionToPosition: (from, to) => indexOf(to) - indexOf(from),
  inputDelegate: () => listener,
  setInputDelegate: (value) => { listener = value; },
  tokenizer: () => { if (tokenizer === null) throw new Error("the words of the system are not there"); return tokenizer; },
  positionWithinRangeFarthestInDirection: (range, way) => way === UITextLayoutDirectionLeft || way === UITextLayoutDirectionUp ? range.start : range.end,
  characterRangeByExtendingPositionInDirection: (from, way) => {
    const index = indexOf(from), isBack = way === UITextLayoutDirectionLeft || way === UITextLayoutDirectionUp;
    return isBack ? rangeOf(Math.max(0, index - 1), index) : rangeOf(index, Math.min(shown().length, index + 1));
  },
  baseWritingDirectionForPositionInDirection: () => 0,
  setBaseWritingDirectionForRange: () => {},
  firstRectForRange: (range) => boxesOf(indexOf(range.start), indexOf(range.end))[0] ?? NO_BOX,
  caretRectForPosition: (position) => caretOf(indexOf(position)),
  selectionRectsForRange: (range) => {
    const boxes = boxesOf(indexOf(range.start), indexOf(range.end));
    return boxes.map((box, at) => UITextSelectionRect.implement({ rect: () => box, writingDirection: () => 0, containsStart: () => at === 0, containsEnd: () => at === boxes.length - 1, isVertical: () => false }));
  },
  closestPositionToPoint: ({ x, y }) => positionAt(indexAt(x, y)),
  closestPositionToPointWithinRange: ({ x, y }, range) => positionAt(Math.max(indexOf(range.start), Math.min(indexOf(range.end), indexAt(x, y)))),
  characterRangeAtPoint: ({ x, y }) => { const index = indexAt(x, y); return rangeOf(index, Math.min(shown().length, index + 1)); },
  keyboardType: () => KEYBOARDS.get(wish?.mode ?? "") ?? KEYBOARDS.get(wish?.type ?? "") ?? UIKeyboardTypeDefault,
  keyboardAppearance: () => page?.dark === true ? UIKeyboardAppearanceDark : UIKeyboardAppearanceDefault,
  returnKeyType: () => RETURNS.get(wish?.enter ?? "") ?? (wish?.type === "search" ? UIReturnKeySearch : UIReturnKeyDefault),
  autocapitalizationType: () => CAPITALS.get(wish?.capital ?? "") ?? (wish?.capital === "" && isCode() ? UITextAutocapitalizationTypeNone : UITextAutocapitalizationTypeSentences),
  autocorrectionType: helps,
  spellCheckingType: helps,
  smartQuotesType: helps,
  smartDashesType: helps,
  smartInsertDeleteType: helps,
  // Its text comes with colors, which only a text view of the system draws.
  inlinePredictionType: () => UITextInlinePredictionTypeNo,
  isSecureTextEntry: () => wish?.secret === true,
  textContentType: () => CONTENTS.get(wish?.complete ?? "") ?? null,
});

const view = UIView.implement({
  hitTestWithEvent: () => null,
  canBecomeFirstResponder: () => true,
  resignFirstResponder: (base) => {
    const gone = base();
    if (gone) {
      holds = false;
      // The person closed the keyboard, or something of the system took it.
      if (!leaving) write((screen) => { screen.key(KEY_ESCAPE, 0); });
    }
    return gone;
  },
  canPerformActionWithSender: (action) => {
    const { start, end } = textChosen(), size = shown().length, isSome = end > start;
    if (action === "copy:") return isSome && wish?.secret !== true;
    if (action === "cut:") return isSome && wish?.secret !== true;
    if (action === "paste:") return UIPasteboard.generalPasteboard.hasStrings;
    if (action === "select:") return !isSome && size > 0;
    return action === "selectAll:" && size > 0 && end - start < size;
  },
  copy: () => { if (page?.screen !== undefined) UIPasteboard.generalPasteboard.string = page.screen.copy(false); },
  cut: () => { write((screen) => { UIPasteboard.generalPasteboard.string = screen.copy(true); }); },
  paste: () => { const text = UIPasteboard.generalPasteboard.string ?? ""; if (text !== "") write((screen) => { screen.paste(text); }); },
  select: () => { choose((screen) => { chooseWord(screen, textChosen().start); }); showMenu(); },
  selectAll: () => { choose((screen) => { chooseText(screen, 0, textShown(screen).length); }); showMenu(); },
}, input);
const tokenizer = UITextInputTokenizer.cast(UITextInputStringTokenizer.initWithTextInput(view));

/** The person chose a part of the text with a finger. */
function choose(run: (screen: Screen) => void): void {
  const screen = page?.screen;
  if (screen === undefined) return;
  run(screen);
  tell(screen);
  changed();
}

// The menu of the text, which the system has since iOS 16. What it offers is what `canPerformActionWithSender` says.
const menu = Number.parseInt(UIDevice.currentDevice.systemVersion, 10) < 16 ? null : UIEditMenuInteraction.initWithDelegate(UIEditMenuInteractionDelegate.implement({
  editMenuInteractionTargetRectForConfiguration: () => chosenBox(),
}));
let menuShows = false;
function chosenBox(): CGRect {
  const { start, end } = textChosen(), boxes = boxesOf(start, end), [first = NO_BOX] = boxes, { origin, size } = boxes[boxes.length - 1] ?? first;
  if (boxes.length < 2) return first;
  const x = Math.min(first.origin.x, origin.x), right = Math.max(first.origin.x + first.size.width, origin.x + size.width);
  return { origin: { x, y: first.origin.y }, size: { width: right - x, height: origin.y + size.height - first.origin.y } };
}
function showMenu(): void {
  const { origin, size } = chosenBox();
  menuShows = true;
  menu?.presentEditMenuWithConfiguration(UIEditMenuConfiguration.configurationWithIdentifierSourcePoint(null, { x: origin.x + size.width / 2, y: origin.y }));
}
function hideMenu(): void {
  if (!menuShows) return;
  menuShows = false;
  menu?.dismissMenu();
}

// A finger that stays on the text takes the word that is there, and then all that it passes over.
let from = 0, to = 0;
const press = UILongPressGestureRecognizer.initWithTargetAction((): void => {
  const { x, y } = press.locationInView(view), index = indexAt(x, y);
  if (press.state === UIGestureRecognizerStateBegan) {
    hideMenu();
    choose((screen) => { chooseWord(screen, index); });
    const { start, end } = textChosen();
    from = start;
    to = end;
  } else if (press.state === UIGestureRecognizerStateChanged) choose((screen) => { chooseText(screen, Math.min(from, index), Math.max(to, index)); });
  else if (press.state === UIGestureRecognizerStateEnded) showMenu();
});

/** Two taps chose a word: the menu goes with it. */
export function touchedText(): void {
  const { start, end } = textChosen();
  if (holds && end > start && (start !== knownStart || end !== knownEnd)) { followText(); showMenu(); } else hideMenu();
}

/** After what a person did, and after each frame: the keyboard goes with the field, and hears of what it did not do itself. */
export function followText(): void {
  const screen = page?.screen;
  if (screen === undefined || busy || leaving || !screen.typing && !holds) return;
  const before = wish;
  wish = keyboardWish(screen);
  const now = screen.typing && wish?.mode !== "none" ? screen.focus : undefined, isOther = now !== field;
  field = now;
  if (now === undefined) {
    if (!holds) return;
    leaving = true;
    view.resignFirstResponder();
    leaving = false;
    return;
  }
  if (!holds) {
    note(screen);
    holds = view.becomeFirstResponder();
    return;
  }
  const { start, end } = textChosen();
  if (isOther || start !== knownStart || end !== knownEnd || textShown(screen) !== known) tell(screen);
  if (isOther || before?.type !== wish?.type || before?.mode !== wish?.mode || before?.enter !== wish?.enter || before?.secret !== wish?.secret) view.reloadInputViews();
}

/** The keyboard came, went or changed its height: the page goes up to show the caret. */
export function coverPage(said: NSNotification): void {
  const place = view.window?.screen?.coordinateSpace ?? null, value = said.userInfo?.objectForKey(UIKeyboardFrameEndUserInfoKey) ?? null, frame = value === null ? undefined : NSValue.cast(value)?.CGRectValue;
  if (place === null || frame === undefined || page?.screen === undefined) return;
  const { origin, size } = view.convertRectFromCoordinateSpace(frame, place), { height } = view.bounds.size;
  // One that floats covers no side.
  page.screen.cover(origin.y + size.height < height ? 0 : Math.max(0, height - origin.y - (page.outerHeight - page.top - page.height) / page.scale));
  changed();
}

/** `after` runs what an edit left to do and asks for a frame. */
export function openKeyboard(shows: QuadWindow, over: UIView, after: () => void): void {
  page = shows;
  changed = after;
  over.addSubview(view);
  if (menu !== null) view.addInteraction(menu);
  press.delegate = UIGestureRecognizerDelegate.implement({
    gestureRecognizerShouldBegin: () => { const { x, y } = press.locationInView(view); return holds && page?.screen !== undefined && inField(page.screen, x - acrossPage(), y - downPage()); },
  });
  over.addGestureRecognizer(press);
}
export function sizeKeyboard(frame: CGRect): void { view.frame = frame; }
