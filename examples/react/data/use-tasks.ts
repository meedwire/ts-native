// The state of the screen. A change shows at once; if the server refuses it, what was there comes back.
import { useCallback, useEffect, useRef, useState } from "react";
import { loadTasks, saveTask, type Task } from "./server.ts";

export function useTasks() {
  const [tasks, setTasks] = useState<Task[]>([]), [loading, setLoading] = useState(true), [problem, setProblem] = useState<string | null>(null);
  const lastId = useRef(100);

  useEffect(() => {
    let left = false;
    loadTasks().then((found) => { if (!left) setTasks(found); }, () => { if (!left) setProblem("The list did not load"); }).finally(() => { if (!left) setLoading(false); });
    return () => { left = true; };
  }, []);

  const save = useCallback(async (task: Task, before: Task | undefined) => {
    setProblem(null);
    setTasks((now) => (before === undefined ? [...now, task] : now.map((one) => (one.id === task.id ? task : one))));
    try {
      await saveTask(task);
    } catch {
      setTasks((now) => (before === undefined ? now.filter((one) => one.id !== task.id) : now.map((one) => (one.id === task.id ? before : one))));
      setProblem(`"${task.title}" was not saved`);
    }
  }, []);
  const add = useCallback((title: string) => { lastId.current += 1; void save({ id: lastId.current, title, done: false }, undefined); }, [save]);
  const toggle = useCallback((task: Task) => { void save({ ...task, done: !task.done }, task); }, [save]);

  return { tasks, loading, problem, add, toggle };
}
