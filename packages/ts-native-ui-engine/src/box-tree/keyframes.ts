// Keyframe animations: the values of the current instant replace those of the cascade.
import "native:string";
import type { KeyframesRule, ParsedValue } from "@meedwire/ts-native-ui-css";
import { ntuiWebMotionEaseText, ntuiWebMotionParseTime, ntuiWebMotionSample, ntuiWebMotionSampleOut } from "../motion-timing";
import { ntuiWebMotionInterpolate } from "../motion-values";
import { addTransform, followWay, transformWay, type TransformWay } from "./looks";
import {
  C_ANIMATION_COUNT, C_ANIMATION_DELAY, C_ANIMATION_DIRECTION, C_ANIMATION_DURATION, C_ANIMATION_FILL, C_ANIMATION_NAME, C_ANIMATION_TIMING, C_OPACITY, C_TRANSFORM, CascadeValues,
  declarationEntries, transformStep, type CascadeEntry,
} from "./cascade";

function textOf(v: ParsedValue | undefined, fallback: string): string {
  if (v === undefined) return fallback;
  if (v.kind === "keyword" || v.kind === "string") return v.value;
  return v.kind === "number" ? "" + v.value : fallback;
}
const directions: string[] = ["normal", "reverse", "alternate", "alternate-reverse"], fills: string[] = ["none", "forwards", "backwards", "both"];

// What an animation is, for the elements of which it only changes what is painted: their style is not computed again for each instant.
export interface Track { rule: KeyframesRule; time: number; delay: number; times: number; direction: number; fill: number; timing: string; turns: boolean; fades: boolean; own: string[]; turning: Step[] | undefined; fading: Step[] }
// From a keyframe of a property to the next one: the numbers of an opacity, or the way of a transform.
interface Step { start: number; end: number; easing: string; from: string; to: string; low: number; high: number; way: TransformWay | undefined }
// OWN: the transform and the opacity that the element has without it.
// Of the last style with an animation; undefined if it changes something else.
export let track: Track | undefined = undefined;
// The name of it, how long it takes, its delay and how many times it goes, -1 = forever.
export interface Clock { name: string; time: number; delay: number; times: number }
export let clock: Clock | undefined = undefined;
// The opacity it says of an instant.
export let trackOpacity = 1;
// Writes the transform of an instant in the record of looks in use. Returns false where the animation does not say it: before its beginning,
// after its end, or for a value that is not plain.
export function sampleTrack(t: Track, time: number, origin: string, fontSize: number): boolean {
  ntuiWebMotionSample(time, t.time, t.delay, t.times, t.direction, t.fill);
  const progress = ntuiWebMotionSampleOut[2] ?? -1;
  if (progress < 0) return false;
  if (t.turning === undefined) {
    t.turning = t.turns ? stepsOf(t.rule, "transform", t.timing, t.own[0]!) : [];
    for (const step of t.turning) step.way = transformWay(step.from, step.to, origin, fontSize);
    if (t.fades) t.fading = stepsOf(t.rule, "opacity", t.timing, t.own[1]!);
  }
  if (t.fades) {
    const step = stepAt(t.fading, progress);
    if (step === undefined) return false;
    trackOpacity = step.low + (step.high - step.low) * partOf(step, progress);
    if (!(trackOpacity >= 0 && trackOpacity <= 1)) return false;
  }
  if (!t.turns) return true;
  const step = stepAt(t.turning, progress), way = step?.way;
  if (step === undefined || way === undefined) return false;
  return way.known ? followWay(way, partOf(step, progress)) !== 0 : addTransform(ntuiWebMotionInterpolate("transform", step.from, step.to, partOf(step, progress), ""), origin, fontSize) !== 0;
}
function stepAt(steps: Step[], progress: number): Step | undefined {
  let i = 0;
  while (i + 1 < steps.length && steps[i]!.end <= progress) i += 1;
  return steps[i];
}
function partOf(step: Step, progress: number): number {
  if (progress <= step.start) return 0;
  return progress >= step.end ? 1 : ntuiWebMotionEaseText(step.easing, (progress - step.start) / (step.end - step.start));
}
// Between the keyframes that have a property. Without one at the beginning or at the end it goes from or to what the element has, "" = not known.
function stepsOf(rule: KeyframesRule, property: string, timing: string, own: string): Step[] {
  const out: Step[] = [], turns = property === "translate" || property === "rotate" || property === "scale";
  let from = own, start = own === "" ? -1 : 0, easing = timing;
  const put = (to: string, end: number): void => { out.push({ start, end, easing, from, to, low: Number(from), high: Number(to), way: undefined }); };
  for (const stop of rule.stops) {
    let to = "";
    for (const d of stop.declarations) if (d.property === property) to = turns ? transformStep(property, d.rawValue) : d.rawValue;
    if (to === "") continue;
    if (start >= 0 && stop.offset > start) put(to, stop.offset);
    from = to;
    start = stop.offset;
    easing = stop.timing === "" ? timing : stop.timing;
  }
  if (own !== "" && start < 1) put(own, 1);
  else if (out.length === 0) put(from, start);
  return out;
}
// What the element has of a property without the animation, "" = nothing that a keyframe goes from or to.
function ownOf(values: CascadeValues, property: string, raw: string): string {
  const id = property === "opacity" ? C_OPACITY : property === "transform" ? C_TRANSFORM : onlyIdOf(declarationEntries(property + ": " + raw)), v = id < 0 ? undefined : values.get(id);
  if (v === undefined) return property === "transform" || property === "filter" || property === "backdrop-filter" ? "none" : property === "opacity" ? "1" : property === "background-color" ? "transparent" : property.startsWith("margin-") || property.startsWith("padding-") || property.endsWith("-radius") ? "0px" : "";
  if (v.kind === "length") return v.value + v.unit;
  if (v.kind === "color") return v.text;
  return textOf(v, "");
}
function onlyIdOf(entries: CascadeEntry[]): number { return entries.length === 1 ? entries[0]!.id : -1; }
// The two that most animations are of are not written as text to be read again.
function entriesAt(property: string, value: string): CascadeEntry[] {
  const opacity = property === "opacity" ? Number(value) : NaN;
  if (!Number.isNaN(opacity)) return [{ id: C_OPACITY, value: { kind: "number", value: opacity, numberValue: opacity }, name: "", raw: "", important: false }];
  if (property === "transform" && !value.includes("var(")) return [{ id: C_TRANSFORM, value: { kind: "string", value }, name: "", raw: "", important: false }];
  return declarationEntries(property + ": " + value);
}
function valueAt(rule: KeyframesRule, property: string, timing: string, progress: number, own: string): string {
  const step = stepAt(stepsOf(rule, property, timing, own), progress), turns = property === "translate" || property === "rotate" || property === "scale";
  return step === undefined ? "" : ntuiWebMotionInterpolate(turns ? "transform" : property, step.from, step.to, partOf(step, progress), "");
}
function isPlain(rule: KeyframesRule): boolean {
  for (const stop of rule.stops) for (const d of stop.declarations) if ((d.property !== "transform" && d.property !== "opacity") || d.rawValue.includes("var(") || d.rawValue.includes("calc(") || d.rawValue === "none") return false;
  return true;
}

// Whether the animation last put fades, moves or filters its element and did not end, or its end stays: the element is a stacking context.
export let layered = false;
// Returns the instant after which nothing moves: Infinity for one that repeats forever, 0 without an animation.
export function putAnimations(values: CascadeValues, sheets: KeyframesRule[], time: number, env: number): number {
  track = undefined;
  clock = undefined;
  layered = false;
  const name = textOf(values.get(C_ANIMATION_NAME), "none");
  if (name === "none") return 0;
  let rule: KeyframesRule | undefined = undefined;
  for (const candidate of sheets) if (candidate.name === name) rule = candidate;
  if (rule === undefined) return 0;
  const count = textOf(values.get(C_ANIMATION_COUNT), "1"), delay = ntuiWebMotionParseTime(textOf(values.get(C_ANIMATION_DELAY), "0s"));
  const direction = directions.indexOf(textOf(values.get(C_ANIMATION_DIRECTION), "normal")), fill = fills.indexOf(textOf(values.get(C_ANIMATION_FILL), "none"));
  const duration = ntuiWebMotionParseTime(textOf(values.get(C_ANIMATION_DURATION), "0s")), times = count === "infinite" ? -1 : Number(count);
  clock = { name, time: duration, delay, times };
  const until = duration <= 0 ? 0 : times < 0 ? Infinity : delay + duration * times;
  ntuiWebMotionSample(time, duration, delay, times, direction < 0 ? 0 : direction, fill < 0 ? 0 : fill);
  layered = (time < until || fill === fills.indexOf("forwards") || fill === fills.indexOf("both")) && rule.stops.some((stop) => stop.declarations.some((d) => d.property === "opacity" || d.property === "transform" || d.property === "filter" || d.property === "backdrop-filter"));
  const progress = ntuiWebMotionSampleOut[2] ?? -1, timing = textOf(values.get(C_ANIMATION_TIMING), "ease");
  if (progress < 0) return until;
  const properties: string[] = [], own: string[] = [];
  for (const stop of rule.stops) for (const d of stop.declarations) {
    if (properties.indexOf(d.property) >= 0) continue;
    properties.push(d.property);
    own.push(ownOf(values, d.property, d.rawValue));
  }
  for (let i = 0; i < properties.length; i++) {
    const value = valueAt(rule, properties[i]!, timing, progress, own[i]!);
    if (value !== "") values.put(entriesAt(properties[i]!, value), false, env);
  }
  const turns = properties.indexOf("transform") >= 0, fades = properties.indexOf("opacity") >= 0;
  track = isPlain(rule)
    ? { rule, time: duration, delay, times, direction: direction < 0 ? 0 : direction, fill: fill < 0 ? 0 : fill, timing, turns, fades, own: [turns ? own[properties.indexOf("transform")]! : "", fades ? own[properties.indexOf("opacity")]! : ""], turning: undefined, fading: [] } : undefined;
  return until;
}
