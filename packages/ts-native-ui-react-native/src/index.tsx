import { jsx, jsxs, Fragment, type UIChildren, type UIScalarProp } from "@meedwire/ts-native-ui/jsx-runtime";
import {
  NODE_LIST, isElement, jsxComponent, type InlineStyle, type UIEventHandler, type UILayoutEventHandler, type UIListContent, type UINode, type UIPointerEvent, type UIPointerInputHandler, type UIScrollEventHandler,
} from "@meedwire/ts-native-ui";
export type { InlineStyle } from "@meedwire/ts-native-ui";
import { styleOfProp, type StyleProp } from "./style-sheet.ts";
export { StyleSheet, type StyleProp } from "./style-sheet.ts";

interface NativeProps {
  className?: string;
  style?: StyleProp;
  testID?: string;
  nativeID?: string;
  onPress?: UIEventHandler;
  onLayout?: UILayoutEventHandler;
  disabled?: boolean;
}

export interface ViewProps extends NativeProps {
  leaveClassName?: string;
  onScroll?: UIScrollEventHandler;
  // Those of React Native, which are the ones of the web.
  onPointerDown?: UIPointerInputHandler;
  onPointerMove?: UIPointerInputHandler;
  onPointerUp?: UIPointerInputHandler;
  onPointerCancel?: UIPointerInputHandler;
  children?: UIChildren;
}

export type TextProps = ViewProps;
export type PressableProps = ViewProps;

export interface ImageProps extends NativeProps {
  source: { uri: string };
  srcSet?: string;
  alt?: string;
  width?: number;
  height?: number;
}

export interface TextInputProps extends NativeProps {
  value?: UIScalarProp;
  placeholder?: string;
  secureTextEntry?: boolean;
  // Varias linhas: Enter insere uma, e nao ha `onSubmitEditing`. Sem `numberOfLines` a caixa cresce com o texto.
  multiline?: boolean;
  numberOfLines?: number;
  maxLength?: number;
  defaultValue?: string;
  inputMode?: "none" | "text" | "decimal" | "numeric" | "email" | "search" | "tel" | "url";
  // O que se pede ao teclado do sistema. Hoje so o iOS le.
  returnKeyType?: "default" | "done" | "go" | "next" | "search" | "send";
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  autoComplete?: string;
  autoCorrect?: boolean;
  spellCheck?: boolean;
  onFocus?: UIEventHandler;
  onBlur?: UIEventHandler;
  onSubmitEditing?: UIEventHandler;
  onChangeText?: (text: string) => void;
}

// Os outros modos so mudam as teclas: o campo continua de texto.
function rnInputType(mode: TextInputProps["inputMode"]): "text" | "email" | "search" | "tel" | "url" { return mode === "email" || mode === "search" || mode === "tel" || mode === "url" ? mode : "text"; }
function rnCorrects(on: boolean | undefined): "on" | "off" | undefined { return on === undefined ? undefined : on ? "on" : "off"; }
function rnEnterKey(kind: TextInputProps["returnKeyType"]): "enter" | "done" | "go" | "next" | "search" | "send" | undefined { return kind === "default" ? "enter" : kind; }

function rnClassName(base: string, extra?: string): string {
  return extra ? base + " " + extra : base;
}

function rnPressHandler(props: NativeProps): UIEventHandler | undefined {
  return props.disabled ? undefined : props.onPress;
}

function rnView(props: ViewProps, layoutCandidate: boolean): UINode {
  const base = layoutCandidate ? "ntui-rn-view ntui-rn-layout" : "ntui-rn-view";
  return (
    <div
      style={styleOfProp(props.style)}
      id={props.nativeID ?? props.testID}
      className={rnClassName(base, props.className)}
      leaveClassName={props.leaveClassName}
      onPress={rnPressHandler(props)}
      onLayout={props.onLayout}
      onScroll={props.onScroll}
      onPointerDown={props.onPointerDown}
      onPointerMove={props.onPointerMove}
      onPointerUp={props.onPointerUp}
      onPointerCancel={props.onPointerCancel}
    >
      {props.children}
    </div>
  );
}

export function View(props: ViewProps): UINode {
  return rnView(props, props.onPress === undefined && props.disabled !== true &&
    props.testID === undefined && props.nativeID === undefined);
}

export function Pressable(props: PressableProps): UINode {
  return rnView(props, false);
}

export function Text(props: TextProps): UINode {
  return (
    <span
      style={styleOfProp(props.style)}
      id={props.nativeID ?? props.testID}
      className={rnClassName("ntui-rn-text", props.className)}
      onPress={rnPressHandler(props)}
      onLayout={props.onLayout}
    >
      {props.children}
    </span>
  );
}

export function Image(props: ImageProps): UINode {
  return (
    <img
      style={styleOfProp(props.style)}
      id={props.nativeID ?? props.testID}
      className={props.className}
      src={props.source.uri}
      srcSet={props.srcSet}
      alt={props.alt}
      width={props.width}
      height={props.height}
      onPress={rnPressHandler(props)}
      onLayout={props.onLayout}
    />
  );
}

export function TextInput(props: TextInputProps): UINode {
  const onChangeText = props.onChangeText;
  function handleInput(event: UIPointerEvent): void {
    if (onChangeText && event.value !== undefined) onChangeText(event.value);
  }

  if (props.multiline) {
    return (
      <textarea
        style={styleOfProp(props.style)}
        id={props.nativeID ?? props.testID}
        className={rnClassName(props.numberOfLines === undefined ? "ntui-rn-grows" : "ntui-rn-lines", props.className)}
        rows={props.numberOfLines}
        value={props.value}
        defaultValue={props.defaultValue}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        inputMode={props.inputMode}
        enterKeyHint={rnEnterKey(props.returnKeyType)}
        autoCapitalize={props.autoCapitalize}
        autoComplete={props.autoComplete}
        autoCorrect={rnCorrects(props.autoCorrect)}
        spellCheck={props.spellCheck}
        disabled={props.disabled}
        onPress={rnPressHandler(props)}
        onLayout={props.onLayout}
        onInput={onChangeText ? handleInput : undefined}
        onFocus={props.onFocus}
        onBlur={props.onBlur}
      />
    );
  }

  return (
    <input
      style={styleOfProp(props.style)}
      id={props.nativeID ?? props.testID}
      className={props.className}
      type={props.secureTextEntry ? "password" : rnInputType(props.inputMode)}
      value={props.value}
      defaultValue={props.defaultValue}
      placeholder={props.placeholder}
      maxLength={props.maxLength}
      inputMode={props.inputMode}
      enterKeyHint={rnEnterKey(props.returnKeyType)}
      autoCapitalize={props.autoCapitalize}
      autoComplete={props.autoComplete}
      autoCorrect={rnCorrects(props.autoCorrect)}
      spellCheck={props.spellCheck}
      disabled={props.disabled}
      onPress={rnPressHandler(props)}
      onLayout={props.onLayout}
      onInput={onChangeText ? handleInput : undefined}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
      onSubmit={props.onSubmitEditing}
    />
  );
}

export interface ModalProps {
  visible?: boolean;
  // What is behind it goes on being seen. Without it the modal is white.
  transparent?: boolean;
  animationType?: "none" | "slide" | "fade";
  // The back of the system and Escape. It is the app that closes the modal.
  onRequestClose?: () => void;
  onShow?: () => void;
  // It closed. The animation of leaving may still be on its way.
  onDismiss?: () => void;
  className?: string;
  style?: StyleProp;
  testID?: string;
  nativeID?: string;
  children?: UIChildren;
}

// The modal of React Native covers the window: what darkens the page is a `View` of the app.
export function Modal(props: ModalProps): UINode {
  if (props.visible === false) return "";
  const { animationType, onDismiss, onRequestClose, onShow } = props, moves = animationType === "slide" || animationType === "fade";
  const base = (props.transparent === true ? "ntui-rn-modal" : "ntui-rn-modal ntui-rn-modal-white") + (moves ? " ntui-rn-modal-" + animationType : "");
  return (
    <dialog
      open
      modal
      style={styleOfProp(props.style)}
      id={props.nativeID ?? props.testID}
      className={rnClassName(base, props.className)}
      leaveClassName={moves ? "ntui-rn-modal-" + animationType + "-out" : undefined}
      onClose={onRequestClose === undefined ? undefined : () => onRequestClose()}
      onToggle={onShow === undefined && onDismiss === undefined ? undefined : (event) => { if (event.open) onShow?.(); else onDismiss?.(); }}
    >
      {props.children}
    </dialog>
  );
}

export interface ScrollViewProps extends ViewProps {
  horizontal?: boolean;
}

export function ScrollView(props: ScrollViewProps): UINode {
  const axis = props.horizontal ? "ntui-rn-scroll-x" : "ntui-rn-scroll-y";
  return (
    <View
      nativeID={props.nativeID ?? props.testID}
      className={rnClassName(axis, props.className)}
      style={styleOfProp(props.style)}
      onPress={rnPressHandler(props)}
      onLayout={props.onLayout}
      onScroll={props.onScroll}
    >
      {props.children}
    </View>
  );
}

export interface ListRenderItemInfo<T> {
  item: T;
  index: number;
}

export interface FlatListProps<T> extends ScrollViewProps {
  data: T[];
  keyExtractor?: (item: T, index: number) => string;
  estimatedItemSize?: number;
  renderItem: (row: ListRenderItemInfo<T>) => UINode;
  contentContainerStyle?: InlineStyle;
  contentContainerClassName?: string;
  ListEmptyComponent?: UINode;
  // False: it takes the height of its rows, and what scrolls is what it is in. Only the rows in view of that one exist.
  scrollEnabled?: boolean;
}

export function FlatList<T>(props: FlatListProps<T>): UINode {
  const owner = props.nativeID ?? props.testID;
  if (props.horizontal !== true && owner && props.data.length > 0 &&
      props.keyExtractor && props.estimatedItemSize && props.estimatedItemSize > 0) {
    return windowedList(props, owner, props.keyExtractor, props.estimatedItemSize);
  }
  if (props.scrollEnabled === false) {
    return View({
      ...listBox(props), nativeID: owner, onPress: rnPressHandler(props), onLayout: props.onLayout,
      children: rowsOf(props),
    });
  }
  return (
    <ScrollView
      nativeID={props.nativeID ?? props.testID}
      className={props.className}
      style={styleOfProp(props.style)}
      horizontal={props.horizontal}
      onScroll={props.onScroll}
      onPress={rnPressHandler(props)}
      onLayout={props.onLayout}
    >
      <View className={props.contentContainerClassName} style={props.contentContainerStyle}>
        {rowsOf(props)}
      </View>
    </ScrollView>
  );
}

// The key says which row goes on when the data changes, for who keeps something with it.
function rowsOf<T>(props: FlatListProps<T>): UIChildren {
  const keyOf = props.keyExtractor;
  if (props.data.length === 0) return props.ListEmptyComponent;
  return props.data.map((item, index) => { const row = props.renderItem({ item, index }); return keyOf === undefined ? row : jsx(Fragment, { children: row }, keyOf(item, index)); });
}
// The box of the rows of a list that does not scroll: the list and its content are one.
function listBox<T>(props: FlatListProps<T>): { className: string; style: InlineStyle } {
  return { className: rnClassName(props.contentContainerClassName ?? "", props.className), style: { ...props.contentContainerStyle, ...props.style } };
}

// One function for the rows of every list: a row with the same item and the same `renderItem` stays as it is.
interface ListRowProps<T> extends ListRenderItemInfo<T> { renderItem: FlatListProps<T>["renderItem"] }
function ListRow<T>(row: ListRowProps<T>): UINode { return row.renderItem({ item: row.item, index: row.index }); }
// The page chooses which rows exist: the list only says their keys, a height to start from, and how to make one.
function windowedList<T>(props: FlatListProps<T>, owner: string, keyOf: (item: T, index: number) => string, estimate: number): UINode {
  const scrolls = props.scrollEnabled !== false;
  const content = scrolls ? View({ className: props.contentContainerClassName, style: props.contentContainerStyle })
    : View({ ...listBox(props), nativeID: owner, onPress: rnPressHandler(props), onLayout: props.onLayout });
  if (!isElement(content)) return content;
  const list: UIListContent = {
    nodeKind: NODE_LIST, tagName: "div", props: content.props, children: content.children, key: content.key, id: content.id, className: content.className,
    scrollOwner: owner, rowKeys: props.data.map((item, index) => keyOf(item, index)), rowEstimate: estimate,
    rowNode: (index) => { const item = props.data[index]; return item === undefined ? "" : jsxComponent(ListRow, { item, index, renderItem: props.renderItem }); },
  };
  if (!scrolls) return list;
  return ScrollView({ nativeID: owner, className: props.className, style: props.style, onPress: rnPressHandler(props), onScroll: props.onScroll, onLayout: props.onLayout, children: list });
}
