import { activity } from "android:app";
import { CalendarView } from "android:android.widget";
import { nativeView } from "@meedwire/ts-native-ui/native";

export const Calendar = nativeView({
  create: (_props: { enabled: boolean; onPick: (day: string) => void }, now) => {
    const view = new CalendarView(activity);
    view.setBackgroundColor(0xe2e8f0 - 0x1000000);
    view.setOnDateChangeListener((_view, year, month, day) => { now().onPick(`${year}-${month + 1}-${day}`); });
    return view;
  },
  update: (view, props) => { view.setEnabled(props.enabled); },
});
