# CSS conformance harness

A diagnostic **gauntlet** for the ts-native-ui CSS/layout engine, built so that a
model (or a human) can find, reproduce, and fix CSS gaps in a tight loop.

Every case is a minimal HTML+CSS reproducer. The **same** html/css is rendered two
ways and diffed:

- **Expected** — real Chrome (headless, via CDP) measures the border-box of each
  selector. This is the W3C ground truth, baked into `expected.ts`.
- **Actual** — the engine lays out the same page (`openHtmlPage` of `ts-native-ui-test`)
  and the runner reads each element's border-box and compares.

The output is a machine-readable **scoreboard**: one line per case, one line per
mismatched property, so a FAIL is an actionable, self-contained reproducer.

## The loop (what to run to fix a gap)

```bash
# 1. Run the whole gauntlet (seconds, no browser needed — expected.ts is committed):
bun run cli.ts compile fixtures/checks/ts-native-ui/ts_native_ui_css_conformance_scoreboard.tsx -o /tmp/cssconf && /tmp/cssconf

# 2. Pick a `status=FAIL` line. Its CSS_DIFF lines say exactly what's wrong:
#      CSS_CASE id=sizing-calc-width area=sizing status=FAIL diffs=1
#      CSS_DIFF id=sizing-calc-width sel=#c prop=width expected=360 actual=400
#    The case in cases.ts (matched by id) is the reproducer — html + css + a `notes`
#    field describing the W3C behavior and the suspected engine gap.

# 3. Fix the engine (see the area -> file map below), then re-run step 1.
#    The case should flip FAIL -> PASS with no CSS_REGRESSION line.

# 4. Lock in the win (promote the new PASS into the gate) and gate the matrix:
bun run scripts/generate/css-conformance-baseline.ts --write
bun run scripts/check-compiler.ts --mode=full --domain=ts-native-ui --only=matrix --features=ts_native_ui_css_conformance_scoreboard
```

## Output grammar

```
CSS_EVAL id=<id>                                            # breadcrumb, printed BEFORE evaluating (localizes a native crash)
CSS_CASE id=<id> area=<area> status=PASS|FAIL|ERROR diffs=<n>
CSS_DIFF id=<id> sel=#<id> prop=x|y|width|height|presence|ambiguous expected=<n> actual=<n>   # up to 8 per case
CSS_ERROR id=<id> message=<text>                            # only for status=ERROR (a JS throw)
CSS_REGRESSION id=<id>                                      # a case that PASSED in the baseline no longer does
CSS_CONFORMANCE pass=<n> fail=<n> error=<n> total=<n>
TS_NATIVE_UI_CSS_CONFORMANCE_SCOREBOARD_DONE
```

FAILs are **expected** (they are the known gaps) and do not fail the matrix. The
matrix gate is only: the run completes (`..._DONE`) **and** nothing regressed
(no `CSS_REGRESSION`, enforced via `stdoutExcludes` in feature-matrix.json).

## Area → engine file map

| area | where the behavior lives |
| --- | --- |
| `flex`, `box`, `flow`, `sizing`, `overflow` | `packages/ts-native-ui-engine/src/box-tree/layout.ts` |
| `position` | `packages/ts-native-ui-engine/src/box-tree/out-of-flow.ts` |
| `border` | `packages/ts-native-ui-engine/src/box-tree/styles.ts` |
| `ua` (defaults by tag) | `packages/ts-native-ui-css/src/defaults/tag-defaults.ts` |
| `selector`, `inherit` | `packages/ts-native-ui-css/src/`, `packages/ts-native-ui-engine/src/box-tree/cascade.ts` |
| units (`em`/`rem`/`%`/`vh`/`vw`/`calc`) | `packages/ts-native-ui-css/src/values/` |

The role of every file is in `documentation/reference/TS_NATIVE_UI_MODULE_MAP.md`.

## Adding / editing cases

1. Edit `cases.ts` (rich, human-authored objects). Rules: `selectors` are `#id`
   only and present in the html; **no text content** in geometric cases (browser
   font metrics ≠ engine metrics); prefer divisible numbers; write a `notes` line.
2. Regenerate the browser target (needs Chrome / `CHROME_BIN`):
   ```bash
   bun run scripts/generate/css-conformance-oracle.ts --list-cases   # validate the catalog, no browser
   bun run scripts/generate/css-conformance-oracle.ts --write        # -> cases.generated.ts + expected.ts
   ```
3. Regenerate the baseline: `bun run scripts/generate/css-conformance-baseline.ts --write`.

## Visual view

```bash
bun run scripts/run-example.ts --example=css-conformance --screenshot --no-launch
```
Renders a colored row per case (green=pass, red=fail, amber=error) — the grid is
itself laid out by the engine, so it doubles as a smoke test.

## Compiler note — why the generated primitive modules

`cases.ts` is consumed **only** by the oracle (under bun). The compiled runner and
fixture read `cases.generated.ts` + `expected.ts` + `baseline.ts`, which are **flat
primitive arrays** (`string[]` / `number[]`), never object arrays. This is
deliberate: ts-native currently miscompiles cross-module object **property access**
when two imported object-array modules share a field name (e.g. both have `id`) —
it returns garbage or segfaults. A minimal reproducer: two modules each exporting
`{ id, ... }[]` with a third module reading `.id` on both. Primitive-array access
(array-slot codegen) is stable, so the runner is written to touch only primitives
and reach engine state through accessor functions that return primitives. If you
extend the runner, keep it object-property-free in compiled code.
