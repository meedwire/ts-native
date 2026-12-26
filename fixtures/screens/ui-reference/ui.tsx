import { Link, usePathname, type UINode } from "@meedwire/ts-native-ui";
import { EffectsScreen } from "./effects-screen";
import { FormDoneScreen, FormScreen } from "./form-screen";
import { LayoutScreen } from "./layout-screen";
import { ListVariantsScreen } from "./list-variants";
import { ListScreen } from "./list-screen";
import { ModalScreen } from "./modal-screen";
import { StaticScreen, ThemeScreen, escuro } from "./theme-screen";
import { TextScreen } from "./text-screen";
import { ProjectsScreen } from "./projects-screen";
import "../../../packages/ts-native-ui-react-native/src/style.css";
import "./app.css";
import "../../../examples/ts-native-ui-example/components/project-row.css";
import "./list-variants.css";

// ui-reference: app pequeno e exigente, escrito como um dev web escreveria. Roteiros em screens.ts; README.md explica o fluxo.
function route(pathname: string): UINode {
  if (pathname === "/form/ok") return <FormDoneScreen />;
  if (pathname === "/lista") return <ListScreen total={300} />;
  if (pathname === "/lista-100") return <ListScreen total={100} />;
  if (pathname === "/lista-alturas") return <ListVariantsScreen mode="variable" />;
  if (pathname === "/lista-grupos") return <ListVariantsScreen mode="groups" />;
  if (pathname === "/lista-expandir") return <ListVariantsScreen mode="expand" />;
  if (pathname === "/rich") return <ProjectsScreen total={100} />;
  if (pathname === "/rich-1000") return <ProjectsScreen total={1000} />;
  if (pathname === "/modal") return <ModalScreen />;
  if (pathname === "/texto") return <TextScreen />;
  if (pathname === "/layout") return <LayoutScreen />;
  if (pathname === "/tema") return <ThemeScreen />;
  if (pathname === "/estatica") return <StaticScreen />;
  if (pathname === "/efeitos") return <EffectsScreen />;
  return <FormScreen />;
}

export default function App(): UINode {
  const pathname = usePathname();
  return (
    <div id="app" className={escuro.get() ? "app dark" : "app"}>
      <nav id="nav" className="nav">
        <Link id="nav-form" className="nav-item" href="/">Form</Link>
        <Link id="nav-lista" className="nav-item" href="/lista">Lista</Link>
        <Link id="nav-lista100" className="nav-item" href="/lista-100">Lista 100</Link>
        <Link id="nav-modal" className="nav-item" href="/modal">Modal</Link>
        <Link id="nav-texto" className="nav-item" href="/texto">Texto</Link>
        <Link id="nav-layout" className="nav-item" href="/layout">Layout</Link>
        <Link id="nav-tema" className="nav-item" href="/tema">Tema</Link>
        <Link id="nav-estatica" className="nav-item" href="/estatica">Estatica</Link>
        <Link id="nav-efeitos" className="nav-item" href="/efeitos">Efeitos</Link>
        <Link id="nav-rich" className="nav-item" href="/rich">Rich</Link>
      </nav>
      {route(pathname)}
    </div>
  );
}
