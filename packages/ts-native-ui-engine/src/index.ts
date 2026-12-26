// What an app takes from the engine by name: the text of its fields, by the id of the field (`#mail`). Everything else an app uses is in
// `ts-native-ui`; the engine itself is put in the program by `ts-native-ui-app`.
export { ntuiInputGetValue, ntuiInputModelReset as ntuiInputReset, ntuiInputModelSetValue as ntuiInputSetValue } from "./input/text-editing";
