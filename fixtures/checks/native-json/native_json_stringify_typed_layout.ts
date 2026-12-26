import { JSON } from "native:json";

type User = {
  id: number;
  name: string;
  active: boolean;
  meta?: string;
};

const user: User = {
  id: 7,
  name: "Ada",
  active: true,
  meta: undefined,
};

const text = JSON.stringify(user);
const __ntsc_native_json_stringify_typed_layout = text;
