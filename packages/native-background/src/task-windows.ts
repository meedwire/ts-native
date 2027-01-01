// The text that the Task Scheduler of Windows takes for one task that opens the app each so many minutes.
import { Date } from "native:date";
import "native:string";

/** What a task opens. An `endless` one runs for as long as it wants; the scheduler ends any other after three days. */
export interface Opens { readonly program: string; readonly argument: string; readonly endless: boolean }
export interface Task extends Opens { /** The first time, in ms. */ readonly at: number; readonly minutes: number }

/** All of it in ASCII: `schtasks` reads the file in one encoding and the scheduler reads the text in another. */
function escaped(text: string): string {
  return Array.from(text, (letter) => {
    const code = letter.codePointAt(0) ?? 0;
    return code > 126 || "&<>".includes(letter) ? "&#" + code + ";" : letter;
  }).join("");
}

const FROM = "<StartBoundary>", EVERY = "<Interval>PT";

/** On a battery too, and after the hour if the computer was off in it. Two at once are of no use: the first one goes on. */
export function taskText({ program, argument, endless, at, minutes }: Task): string {
  return `<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers><TimeTrigger><Repetition>${EVERY}${minutes}M</Interval></Repetition>${FROM}${new Date(at).toISOString().slice(0, 19)}Z</StartBoundary></TimeTrigger></Triggers>
<Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable>${endless ? "<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>" : ""}</Settings>
<Actions Context="Author"><Exec><Command>${escaped(program)}</Command><Arguments>${argument}</Arguments></Exec></Actions>
</Task>
`;
}

/** The minutes between two times of the task of `text`; `undefined` if it is not one that this version writes for the same. */
export function minutesIn(text: string, opens: Opens): number | undefined {
  const from = text.indexOf(FROM), every = text.indexOf(EVERY);
  if (from < 0 || every < 0) return undefined;
  const at = Date.parse(text.slice(from + FROM.length, text.indexOf("<", from + FROM.length))), minutes = parseInt(text.slice(every + EVERY.length), 10);
  return Number.isNaN(at) || Number.isNaN(minutes) || text !== taskText({ ...opens, at, minutes }) ? undefined : minutes;
}
