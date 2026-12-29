// A React Native screen as it is written there, with the same imports: `react` and `react-native` are the packages of ts-native-ui in package.json.
import React, { createContext, memo, useCallback, useContext, useMemo, useState, type PropsWithChildren } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import type { Task } from "./data/server.ts";
import { useTasks } from "./data/use-tasks.ts";
import "@meedwire/ts-native-ui-react-native/style.css";
import "./app.css";

interface Theme { dark: boolean; toggle: () => void }
const ThemeContext = createContext<Theme>({ dark: false, toggle: () => {} });

function ThemeProvider({ children }: PropsWithChildren) {
  const [dark, setDark] = useState(true), toggle = useCallback(() => setDark((now) => !now), []);
  const theme = useMemo(() => ({ dark, toggle }), [dark, toggle]);
  return <ThemeContext.Provider value={theme}><View className={dark ? "page dark" : "page light"}>{children}</View></ThemeContext.Provider>;
}

interface TaskRowProps { task: Task; onToggle: (task: Task) => void }
const TaskRow = memo(function TaskRow({ task, onToggle }: TaskRowProps) {
  const [opened, setOpened] = useState(false);
  return (
    <View className="row">
      <Pressable testID={`check-${task.id}`} className={task.done ? "check checked" : "check"} onPress={() => onToggle(task)}>
        <Text className="mark">{task.done ? "x" : ""}</Text>
      </Pressable>
      <Pressable testID={`open-${task.id}`} className="words" onPress={() => setOpened(!opened)}>
        <Text className={task.done ? "title over" : "title"}>{task.title}</Text>
        {opened && <Text className="small">{`Task ${task.id}, ${task.done ? "done" : "to do"}`}</Text>}
      </Pressable>
    </View>
  );
});

const AddTask: React.FC<{ onAdd: (title: string) => void }> = ({ onAdd }) => {
  const [title, setTitle] = useState(""), [touched, setTouched] = useState(false), wrong = touched && title.trim().length < 3;
  const submit = () => {
    setTouched(true);
    if (title.trim().length < 3) return;
    onAdd(title.trim());
    setTitle("");
    setTouched(false);
  };
  return (
    <View className="form">
      <View className="line">
        <TextInput testID="new-task" className="field" value={title} placeholder="A new task" onChangeText={setTitle} onSubmitEditing={submit} />
        <Pressable testID="add" className="action" onPress={submit}><Text>Add</Text></Pressable>
      </View>
      {wrong && <Text testID="wrong" className="wrong">At least three letters</Text>}
    </View>
  );
};

function TaskScreen() {
  const { tasks, loading, problem, add, toggle } = useTasks(), { dark, toggle: toggleTheme } = useContext(ThemeContext);
  const [search, setSearch] = useState("");
  const shown = useMemo(() => tasks.filter((task) => task.title.toLowerCase().includes(search.trim().toLowerCase())), [tasks, search]);
  const left = useMemo(() => tasks.filter((task) => !task.done).length, [tasks]);
  const renderItem = useCallback(({ item }: { item: Task }) => <TaskRow task={item} onToggle={toggle} />, [toggle]);
  return (
    <>
      <View className="line">
        <Text testID="left" className="heading">{loading ? "Loading" : `${left} to do`}</Text>
        <Pressable testID="theme" className="action" onPress={toggleTheme}><Text>{dark ? "Light" : "Dark"}</Text></Pressable>
      </View>
      <TextInput testID="search" className="field" value={search} placeholder="Search" onChangeText={setSearch} />
      {problem !== null && <Text testID="problem" className="wrong">{problem}</Text>}
      <FlatList testID="tasks" className="list" data={shown} keyExtractor={(task) => String(task.id)} estimatedItemSize={52} renderItem={renderItem}
        ListEmptyComponent={<Text testID="empty" className="small">{loading ? "" : "Nothing here"}</Text>} />
      <AddTask onAdd={add} />
    </>
  );
}

export default function App() { return <ThemeProvider><TaskScreen /></ThemeProvider>; }
