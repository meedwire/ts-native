// The scenes of `bun run test:ui-native`: one program, compiled once, whose output has to be, line by line, the one of Bun.
// A shape of code that was right in Bun and wrong compiled goes in `compiled_like_bun/shapes.tsx`; a scene that is a fixture already, here.
import { console } from "native:console";
import "./compiled_like_bun/shapes.tsx";
import "./ts_native_ui_jsx_attribute_once.tsx";
import "./ts_native_ui_jsx_spread_props.tsx";
import "./ts_native_ui_modal.tsx";
import "./ts_native_ui_on_layout.tsx";
import "./ts_native_ui_page_scroll.tsx";
import "./ts_native_ui_position_sticky.tsx";
import "./ts_native_ui_route_params.tsx";
import "./ts_native_ui_form_submit.tsx";
import "./ts_native_ui_scene_components.tsx";
import "./ts_native_ui_scene_input_typing.tsx";
import "./ts_native_ui_scene_motion_transition.tsx";
import "./ts_native_ui_scene_reactive_capture.tsx";
import "./ts_native_ui_scene_table.tsx";
import "./ts_native_ui_textarea_lines.tsx";

console.log("COMPILED_LIKE_BUN_DONE");
