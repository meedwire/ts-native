import { jsx, jsxs, Fragment, type UIChildren, type UIScalarProp } from "@meedwire/ts-native-ui/jsx-runtime";
import {
  NODE_LIST, isElement, jsxComponent, type InlineStyle, type UIEventHandler, type UILayoutEventHandler, type UIListContent, type UINode, type UIPointerEvent, type UIScrollEventHandler,
} from "@meedwire/ts-native-ui";
export type { InlineStyle } from "@meedwire/ts-native-ui";

interface NativeProps {
  className?: string;
  style?: InlineStyle;
  testID?: string;
  nativeID?: string;
  onPress?: UIEventHandler;
  onLayout?: UILayoutEventHandler;
  disabled?: boolean;
}

export interface ViewProps extends NativeProps {
  leaveClassName?: string;
  onScroll?: UIScrollEventHandler;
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
  inputMode?: "text" | "email" | "search" | "tel" | "url";
  onFocus?: UIEventHandler;
  onBlur?: UIEventHandler;
  onSubmitEditing?: UIEventHandler;
  onChangeText?: (text: string) => void;
}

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
      style={props.style}
      id={props.nativeID ?? props.testID}
      className={rnClassName(base, props.className)}
      leaveClassName={props.leaveClassName}
      onPress={rnPressHandler(props)}
      onLayout={props.onLayout}
      onScroll={props.onScroll}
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
      style={props.style}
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
      style={props.style}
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

  return (
    <input
      style={props.style}
      id={props.nativeID ?? props.testID}
      className={props.className}
      type={props.secureTextEntry ? "password" : props.inputMode ?? "text"}
      value={props.value}
      placeholder={props.placeholder}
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

export interface ScrollViewProps extends ViewProps {
  horizontal?: boolean;
}

export function ScrollView(props: ScrollViewProps): UINode {
  const axis = props.horizontal ? "ntui-rn-scroll-x" : "ntui-rn-scroll-y";
  return (
    <View
      nativeID={props.nativeID ?? props.testID}
      className={rnClassName(axis, props.className)}
      style={props.style}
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
}

export function FlatList<T>(props: FlatListProps<T>): UINode {
  const owner = props.nativeID ?? props.testID;
  if (props.horizontal !== true && owner && props.data.length > 0 &&
      props.keyExtractor && props.estimatedItemSize && props.estimatedItemSize > 0) {
    return windowedList(props, owner, props.keyExtractor, props.estimatedItemSize);
  }
  return (
    <ScrollView
      nativeID={props.nativeID ?? props.testID}
      className={props.className}
      style={props.style}
      horizontal={props.horizontal}
      onScroll={props.onScroll}
      onPress={rnPressHandler(props)}
      onLayout={props.onLayout}
    >
      <View className={props.contentContainerClassName} style={props.contentContainerStyle}>
        {props.data.length === 0 ? props.ListEmptyComponent : props.data.map((item, index) => props.renderItem({ item, index }))}
      </View>
    </ScrollView>
  );
}

// The page chooses which rows exist: the list only says their keys, a height to start from, and how to make one.
function windowedList<T>(props: FlatListProps<T>, owner: string, keyOf: (item: T, index: number) => string, estimate: number): UINode {
  const content = View({ className: props.contentContainerClassName, style: props.contentContainerStyle });
  if (!isElement(content)) return content;
  const Row = (row: { index: number }): UINode => {
    const item = props.data[row.index];
    return item === undefined ? "" : props.renderItem({ item, index: row.index });
  };
  const list: UIListContent = {
    nodeKind: NODE_LIST, tagName: "div", props: content.props, children: content.children, key: content.key, id: content.id, className: content.className,
    scrollOwner: owner, rowKeys: props.data.map((item, index) => keyOf(item, index)), rowEstimate: estimate,
    rowNode: (index) => jsxComponent(Row, { index }),
  };
  return ScrollView({ nativeID: owner, className: props.className, style: props.style, onPress: rnPressHandler(props), onScroll: props.onScroll, onLayout: props.onLayout, children: list });
}
