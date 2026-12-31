import "native:string";

import type { Declaration, ParsedColorValue, ParsedListValue, ParsedValue, StyleRule } from "./types";

export { parseColor } from "./values/parse-color";
export { LEGEND_STYLES, LIST_STYLES, SELECT_STYLES, TABLE_STYLES, TAG_STYLES, tagStyle } from "./defaults/tag-defaults";
export { matchesSelector, matchesSelectorParts, selectorNodeHasClass } from "./selectors/matcher";
export { parseSelector } from "./selectors/parse-selector";
export { parse } from "./stylesheet/parse-stylesheet";
export { evaluateMediaSignature, mediaSignatureActive } from "./stylesheet/media";
export {
  SELECTOR_STATE_ACTIVE,
  SELECTOR_STATE_CHECKED,
  SELECTOR_STATE_DISABLED,
  SELECTOR_STATE_ENABLED,
  SELECTOR_STATE_FOCUS,
  SELECTOR_STATE_FOCUS_VISIBLE,
  SELECTOR_STATE_FOCUS_WITHIN,
  SELECTOR_STATE_HOVER,
  SELECTOR_STATE_INTERACTION_MASK,
  SELECTOR_STATE_OPEN,
  SELECTOR_STATE_OWN_DISABLED,
  SELECTOR_STATE_FILTERED,
  SELECTOR_STATE_TAKES_FOCUS,
  stateBitOf,
  SELECTOR_STATE_PLACEHOLDER_SHOWN,
} from "./selectors/state-bits";
export { normalizePropertyName } from "./values/properties";
export { parseValue } from "./values/parse-value";
export { PAN_X, PAN_Y, touchPans } from "./values/touch-action";
export { splitSpaceTopLevel, splitTopLevel } from "./utils/split";
export { customEnvIsValid, customEnvLookup, customEnvValue, extendCustomEnv, isCustomPropertyName, resolveVarText, textUsesVar, VAR_PENDING_VALUE } from "./values/custom-properties";
export { parseDeclarationBlock, parseDeclarationSet } from "./stylesheet/rules";
export { boxItemsFromValue, gapItemsFromValue } from "./stylesheet/declarations";
export { parseBorderComponents } from "./values/parse-border";
export { parseClipPath } from "./values/parse-clip";
export { parseContent } from "./values/parse-content";
export { isGridProperty, parseGridAreas, parseGridLine, parseGridTracks, splitGrid, splitGridLines, splitGridTemplate } from "./values/parse-grid";
export type { GridAreas, GridTemplateParts, GridTrack, GridTrackList } from "./values/parse-grid";
export { MATH_ABS, MATH_ROUND, evaluateMathValue, internMathProgram, mathProgramCode, mathProgramHasPercent, mathProgramText, roundTo } from "./values/parse-math";

export type {
  Declaration, FontFaceRule, FontFaceSource, KeyframesRule, KeyframeStop, MediaCondition, MediaEnvironment, MediaNode,
  MediaQuery, ParsedColorValue, ParsedKeywordValue, ParsedLengthValue, ParsedListValue, ParsedNumberValue, ParsedScalarValue,
  ParsedSelector, ParsedStringValue, ParsedValue, PseudoState, ReadyCells, SelectorAttribute, SelectorCombinator, SelectorComponent,
  SelectorComponentType, SelectorNode, SelectorPart, StyleRule, Stylesheet,
} from "./types";
export { supportsConditionHolds } from "./stylesheet/supports.ts";
