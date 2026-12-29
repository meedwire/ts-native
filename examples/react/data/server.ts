// What would be a server: it takes some time, and refuses when it is told to.
import { setTimeout } from "native:timers";

export interface Task { id: number; title: string; done: boolean }
export const server = { delay: 400, refuses: false };
let tasks: Task[] = [
  { id: 1, title: "Buy coffee", done: true },
  { id: 2, title: "Call the printer company", done: false },
  { id: 3, title: "Close the month", done: false },
];

function answer<T>(make: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    setTimeout(() => { if (server.refuses) reject(new Error("The server refused")); else resolve(make()); }, server.delay);
  });
}
export function loadTasks(): Promise<Task[]> { return answer(() => tasks); }
export function saveTask(task: Task): Promise<Task> {
  return answer(() => {
    tasks = tasks.some((one) => one.id === task.id) ? tasks.map((one) => (one.id === task.id ? task : one)) : [...tasks, task];
    return task;
  });
}
