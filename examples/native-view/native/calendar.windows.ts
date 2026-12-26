import { childWindow, destroyWindow, enableWindow, onControl } from "@meedwire/native-app/win32";
import { foreign } from "native:ffi";
import { mem } from "native:mem";
import { nativeView } from "@meedwire/ts-native-ui/native";

const initControls = foreign.lib("comctl32").fn<() => void>("InitCommonControls");
// MCN_SELECT, and where the day is in what comes with it (NMSELCHANGE).
const PICKED = -746, YEAR = 24, MONTH = 26, DAY = 30;

export const Calendar = nativeView({
  create: (_props: { enabled: boolean; onPick: (day: string) => void }, now) => {
    initControls();
    const view = childWindow("SysMonthCal32");
    onControl(view, (code, at) => { if (code === PICKED) now().onPick(`${mem.readU16(at, YEAR)}-${mem.readU16(at, MONTH)}-${mem.readU16(at, DAY)}`); });
    return view;
  },
  update: (view, props) => { enableWindow(view, props.enabled ? 1 : 0); },
  destroy: (view) => { destroyWindow(view); },
});
