import { NSCalendar, NSCalendarUnitDay, NSCalendarUnitMonth, NSCalendarUnitYear, NSDate } from "apple:Foundation";
import { UIColor, UIControlEventValueChanged, UIDatePicker, UIDatePickerModeDate, UIDatePickerStyleInline } from "apple:UIKit";
import { nativeView } from "@meedwire/ts-native-ui/native";

export const Calendar = nativeView({
  create: (_props: { enabled: boolean; onPick: (day: string) => void }, now) => {
    const picker = UIDatePicker.new();
    picker.datePickerMode = UIDatePickerModeDate;
    picker.preferredDatePickerStyle = UIDatePickerStyleInline;
    picker.backgroundColor = UIColor.systemBackgroundColor;
    picker.date = NSDate.date();
    picker.addTargetActionForControlEvents(() => {
      const calendar = NSCalendar.currentCalendar, date = picker.date;
      now().onPick(`${calendar.componentFromDate(NSCalendarUnitYear, date)}-${calendar.componentFromDate(NSCalendarUnitMonth, date)}-${calendar.componentFromDate(NSCalendarUnitDay, date)}`);
    }, UIControlEventValueChanged);
    return picker;
  },
  update: (picker, props) => { picker.enabled = props.enabled; },
});
