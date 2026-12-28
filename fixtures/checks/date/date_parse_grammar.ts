// Every text of a date that engines take beyond the ISO format, against Node: days, times and zones in all combinations.
// Local times are compared by their local parts, so the result is the same in every zone.
import { console } from "native:console";
import { Date } from "native:date";
import { JSON } from "native:json";
import "native:string";

// A day and an offset, without a time: no engine reads the offset there, it is not a date. And with a zone by name, or a time, it is.
const offset = [
  "2026-11-08-03:00", "2026-11-08+03:00", "2026-11-08-0300", "2026-11-08 -03:00", "2026-11-08 +03:00", "2026-11-08-03", "2026-11-08Z", "2026-11-08 Z",
  "2026-11-08 GMT-3", "2026-11-08T10:20-03:00", "2026-11-08T10:20-03", "2026-11-08 10:20-03", "2026-11-08T10:20:30.5+0530",
];
for (const text of offset) {
  const time = new Date(text).getTime();
  console.log(text, Number.isNaN(time) ? "invalid" : new Date(time).toISOString());
}

const zoned = [
  "Sun, 08 Nov 2026 10:20:30 GMT", "Sun, 08 Nov 2026 10:20:30 -0300", "08 Nov 26 10:20 EST", "Nov 8, 2026 10:20 PM UTC", "November 8 2026 12:00 am PDT",
  "Sun Nov 08 2026 10:20:30 GMT-0300 (Brasilia Standard Time)", "11/08/2026 10:20:30.25 UT+1", "2026/11/08 24:00 GMT", "2026 Nov 8 1:2:3 Z",
  "at 11/08/2026 10:20 GMT", "at11/08/2026 10:20 GMT", "11/08/2026 at 10:20 GMT", "11/08/2026 13:00 PM GMT", "11/08/2026 10:20\u202fPM GMT",
  "31/12/2026 GMT", "12/31/49 GMT", "12/31/50 GMT", "Feb 31 2026 GMT", "1 GMT", "13 GMT", "Nov GMT", "(a (b) c) 11/08/2026 GMT", "11/08/2026) GMT",
  "2026-11-08T10:20:30.123456789Z", "2026-11-08T10:20:30.Z", "2026-11-08T24:00:01Z", "2026-11-08T10:20:30 Z", "2026-1-8T10:20Z", "2026-1-8 10:20Z",
  "+002026-11-08", "-000001-11-08T00:00Z", "-000000-01-01T00:00Z", "", " ", "GMT", "tomorrow", "NaN", "275760-09-13T00:00Z", "+275760-09-13T00:00:00.001Z",
];
for (const text of zoned) {
  const time = Date.parse(text);
  console.log(JSON.stringify(text), Number.isNaN(time) ? "invalid" : new Date(time).toISOString());
}

const days = [
  "2026", "2026-11", "2026-11-08", "2026-1-8", "2026/11/08", "11/08/2026", "8/11/26", "Nov 8, 2026", "8 Nov 2026", "Sun, 08 Nov 2026", "8-Nov-2026",
  "+002026-11-08", "2026-13-01", "2026-02-30", "2026-02-32", "20261108", "2026.11.08", "Nov 2026", "2026-11-", "99-11-08", "foo 11/08/2026",
];
const seps = ["T", " ", ", ", "-", " at "];
const hours = ["10:20", "10:20:30", "10:20:30.1234567", "10:20:30.", "24:00", "24:01", "10:60", "1:2", "10:20 PM", "12:00am", "13:00 PM", "10::30", "10.20", "10:20.030"];
const names = ["Z", " Z", " GMT", " GMT-3", " GMT-0300 (x)", " UTC", " EST", " PDT", " BRT", " UT+1"];
const offsets = ["+03:00", " -03:00", "-0300", "-03", "+3", "+24:00", "-03:60", "+030", "-12345"];
let valid = 0, sum = 0, count = 0;
function add(value: number): void {
  count += 1;
  if (Number.isNaN(value)) return;
  valid += 1;
  sum = (sum * 31 + (value % 1000003) + 1000003) % 4294967296;
}
for (const day of days) {
  for (const sep of seps) {
    for (const hour of hours) {
      for (const zone of names) add(Date.parse(day + sep + hour + zone));
      // After `10:60` the dash is not of a zone: 60 is taken as a day.
      if (hour.includes(":") && hour !== "10:60") for (const zone of offsets) add(Date.parse(day + sep + hour + zone));
      const date = new Date(day + sep + hour);
      add((((date.getFullYear() * 12 + date.getMonth()) * 31 + date.getDate()) * 1440 + date.getHours() * 60 + date.getMinutes()) * 60 + date.getSeconds());
    }
  }
}
console.log(count, valid, sum);
