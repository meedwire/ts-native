import "native:string";

import type { Declaration, ParsedColorValue, ParsedListValue, ParsedValue, StyleRule } from "./types";

export { getTagUaValues } from "./defaults/get-defaults-values";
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
  SELECTOR_STATE_PLACEHOLDER_SHOWN,
} from "./selectors/state-bits";
export { normalizePropertyName } from "./values/properties";
export { parseValue } from "./values/parse-value";
export { splitSpaceTopLevel, splitTopLevel } from "./utils/split";
export { customEnvIsValid, customEnvLookup, customEnvValue, extendCustomEnv, isCustomPropertyName, resolveVarText, textUsesVar, VAR_PENDING_VALUE } from "./values/custom-properties";
export { parseDeclarationBlock, parseDeclarationSet } from "./stylesheet/rules";
export { boxItemsFromValue, gapItemsFromValue } from "./stylesheet/declarations";
export { parseBorderComponents } from "./values/parse-border";
export { isGridProperty, parseGridAreas, parseGridLine, parseGridTracks, splitGrid, splitGridLines, splitGridTemplate } from "./values/parse-grid";
export type { GridAreas, GridTemplateParts, GridTrack, GridTrackList } from "./values/parse-grid";
export { evaluateMathValue, internMathProgram, mathProgramCode, mathProgramHasPercent, mathProgramText } from "./values/parse-math";

export type {
  Declaration, DefaultParsedValues, FontFaceRule, FontFaceSource, KeyframesRule, KeyframeStop, MediaCondition, MediaEnvironment, MediaNode,
  MediaQuery, ParsedColorValue, ParsedKeywordValue, ParsedLengthValue, ParsedListValue, ParsedNumberValue, ParsedScalarValue,
  ParsedSelector, ParsedStringValue, ParsedValue, PseudoState, ReadyCells, SelectorAttribute, SelectorCombinator, SelectorComponent,
  SelectorComponentType, SelectorNode, SelectorPart, StyleRule, Stylesheet,
} from "./types";
