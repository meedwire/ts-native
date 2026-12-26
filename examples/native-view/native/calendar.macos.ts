import { NSDatePicker, NSDatePickerElementFlagYearMonthDay, NSDatePickerStyleClockAndCalendar } from "apple:AppKit";
import { NSCalendar, NSCalendarUnitDay, NSCalendarUnitMonth, NSCalendarUnitYear, NSDate } from "apple:Foundation";
import { nativeView } from "@meedwire/ts-native-ui/native";

export const Calendar = nativeView({
  create: (_props: { enabled: boolean; onPick: (day: string) => void }, now) => {
    const picker = NSDatePicker.new();
    picker.datePickerStyle = NSDatePickerStyleClockAndCalendar;
    picker.datePickerElements = NSDatePickerElementFlagYearMonthDay;
    picker.drawsBackground = true;
    picker.dateValue = NSDate.date();
    picker.onAction(() => {
      const calendar = NSCalendar.currentCalendar, date = picker.dateValue;
      now().onPick(`${calendar.componentFromDate(NSCalendarUnitYear, date)}-${calendar.componentFromDate(NSCalendarUnitMonth, date)}-${calendar.componentFromDate(NSCalendarUnitDay, date)}`);
    });
    return picker;
  },
  update: (picker, props) => { picker.enabled = props.enabled; },
});
