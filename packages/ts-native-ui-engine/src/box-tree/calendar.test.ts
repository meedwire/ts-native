import { expect, test } from "bun:test";
import { addMonths, dateOf, dayNumber, dayText, daysInMonth, NO_DAY, NO_TIME, parseDay, parseTime, timeText, weekdayOf } from "./calendar";

test("cada dia de 1899 a 2101 volta a ser ele mesmo, como no calendário do JS", () => {
  const first = dayNumber(1899, 1, 1), last = dayNumber(2101, 12, 31);
  for (let day = first; day <= last; day++) {
    const at = new Date(day * 86400000), date = at.getUTCFullYear() * 10000 + (at.getUTCMonth() + 1) * 100 + at.getUTCDate();
    if (dateOf(day) !== date || weekdayOf(day) !== at.getUTCDay() || parseDay(dayText(day)) !== day) expect([day, dateOf(day), weekdayOf(day)]).toEqual([day, date, at.getUTCDay()]);
  }
  expect(last - first).toBe(74143);
});

test("bissexto, virada de mês e de ano", () => {
  expect([daysInMonth(2000, 2), daysInMonth(1900, 2), daysInMonth(2024, 2), daysInMonth(2026, 2), daysInMonth(2026, 4)]).toEqual([29, 28, 29, 28, 30]);
  expect(dayText(parseDay("2024-02-28") + 1)).toBe("2024-02-29");
  expect(dayText(parseDay("2026-12-31") + 1)).toBe("2027-01-01");
  expect(dayText(addMonths(parseDay("2026-01-31"), 1))).toBe("2026-02-28");
  expect(dayText(addMonths(parseDay("2026-01-15"), -1))).toBe("2025-12-15");
  expect(dayText(addMonths(parseDay("2024-02-29"), 12))).toBe("2025-02-28");
});

test("o que não é data ou hora não é lido", () => {
  for (const text of ["", "2026-13-01", "2026-02-29", "2026-2-01", "26-02-01", "2026/02/01", "0000-01-01", "2026-02-01x", "amanhã"]) expect(parseDay(text)).toBe(NO_DAY);
  for (const text of ["", "24:00", "12:60", "9:00", "12:00 ", "12-00", "12:00:60"]) expect(parseTime(text)).toBe(NO_TIME);
  expect([parseTime("00:00"), parseTime("23:59"), parseTime("12:30:45"), parseTime("12:30:45.123")]).toEqual([0, 1439, 750, 750]);
  expect(timeText(65)).toBe("01:05");
});
