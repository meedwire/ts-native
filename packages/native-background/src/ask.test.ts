import { expect, test } from "bun:test";
import { minutesIn, taskText } from "./task-windows.ts";
import { secondsFor } from "./wait.ts";

test("a computer is asked again only when what is asked is too late, or far too often", () => {
  const minute = 60_000;
  expect(secondsFor(15 * minute, 0, undefined)).toBe(900);
  expect(secondsFor(10 * minute, 0, 600)).toBe(600);
  // A minute later the same hour is nearer, and the wake that is asked still comes in time.
  expect(secondsFor(10 * minute, minute, 600)).toBe(600);
  expect(secondsFor(2 * minute, 0, 900)).toBe(120);
  expect(secondsFor(60 * minute, 0, 300)).toBe(3600);
  expect(secondsFor(0, minute, undefined)).toBe(300);
});

test("the text of the task of Windows says what is asked, and one of another version or place does not count", () => {
  const opens = { program: "C:\\Usuários\\a & b\\app.exe", argument: "--native-background", endless: false }, text = taskText({ ...opens, at: Date.UTC(2026, 11, 31, 12), minutes: 15 });
  expect(text).toContain("<Command>C:\\Usu&#225;rios\\a &#38; b\\app.exe</Command>");
  expect(minutesIn(text, opens)).toBe(15);
  expect(minutesIn(text, { ...opens, program: "D:\\app.exe" })).toBeUndefined();
  expect(minutesIn("", opens)).toBeUndefined();
  // The scheduler ends after three days a task that does not say this.
  expect(taskText({ ...opens, endless: true, at: 0, minutes: 1 })).toContain("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>");
});
