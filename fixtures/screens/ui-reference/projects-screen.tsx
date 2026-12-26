import { Link, signal, type UINode } from "@meedwire/ts-native-ui";
import { FlatList, type ListRenderItemInfo } from "@meedwire/ts-native-ui-react-native";
import { projectRow } from "../../../examples/ts-native-ui-example/components/project-row";

function projectKey(index: number): string {
  return "lab-row-" + index;
}

interface ProjectsProps {
  total: number;
}

export function ProjectsScreen(props: ProjectsProps): UINode {
  const total = props.total;
  const selected = signal("Toque em um cartão");
  const projects: number[] = [];
  for (let i = 0; i < total; i++) projects.push(i);

  function renderProject(info: ListRenderItemInfo<number>): UINode {
    const index = info.item;
    return projectRow(index, () => selected.set("Projeto " + (index + 1)));
  }

  return (
    <div id="projects-screen" className="screen">
      <div className="projects-head">
        <h1 className="title">Projetos</h1>
        <span className="projects-selection" value={selected} />
        <Link id="projects-count" className="nav-item projects-count" href={total === 100 ? "/rich-1000" : "/rich"}>
          {total === 100 ? "Ver 1000" : "Ver 100"}
        </Link>
      </div>
      <FlatList nativeID="projects" className="projects-list" data={projects}
        keyExtractor={projectKey} estimatedItemSize={96} renderItem={renderProject} />
    </div>
  );
}
