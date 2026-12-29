// A copy by `...` takes the own fields of a value, and a getter of its class is not one. Where the type of the value says it as a field too, TypeScript
// believes that the copy has it: it compiled, and the read broke at run time. It is refused, with what to do.
import { console } from "native:console";

class View {
  readonly size = 1;
  get status(): string { return "ok"; }
}
type Ok = View & { readonly status: "ok" };
const isOk = (view: View): view is Ok => view.status === "ok";

const view = new View();
if (isOk(view)) {
  const copy = { ...view };
  const { size, ...rest } = view;
  console.log(copy.status, size, rest.status);
}
