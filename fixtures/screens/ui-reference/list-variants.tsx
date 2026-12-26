import { Link, signal, type UINode } from "@meedwire/ts-native-ui";
import { FlatList, Pressable, Text, View, type ListRenderItemInfo } from "@meedwire/ts-native-ui-react-native";

interface Chamado {
  numero: number;
  bloco: string;
  local: string;
  tarefa: string;
  nota: string;
  equipe: string;
}

interface Servico {
  local: string;
  tarefa: string;
  equipe: string;
  nota: string;
}

const servicos: Servico[] = [
  { local: "Portaria", tarefa: "Ajustar o interfone", equipe: "Elétrica",
    nota: "Testar a chamada nos dois sentidos." },
  { local: "Jardim", tarefa: "Revisar a irrigação", equipe: "Jardinagem",
    nota: "O canteiro junto ao muro continua seco após o ciclo da manhã." },
  { local: "Garagem", tarefa: "Trocar a luminária", equipe: "Elétrica",
    nota: "A luz da vaga coberta pisca quando o portão abre. Conferir também o encaixe da lâmpada." },
  { local: "Recepção", tarefa: "Regular a porta", equipe: "Manutenção",
    nota: "A folha de vidro não fecha por completo." },
  { local: "Corredor", tarefa: "Retocar a pintura", equipe: "Pintura",
    nota: "A parede ao lado do elevador ficou marcada durante a mudança." },
  { local: "Terraço", tarefa: "Limpar as calhas", equipe: "Limpeza",
    nota: "Remover as folhas acumuladas e testar o escoamento antes da próxima chuva." },
  { local: "Hall", tarefa: "Verificar o sensor", equipe: "Elétrica",
    nota: "A luz permanece acesa durante o dia." },
  { local: "Pátio", tarefa: "Reparar o piso", equipe: "Obras",
    nota: "Há duas peças soltas na passagem para o jardim." },
];

function chamadosPorBloco(): Chamado[] {
  const chamados: Chamado[] = [];
  for (const letra of ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"]) {
    for (const servico of servicos) {
      chamados.push({
        numero: chamados.length + 1, bloco: "Bloco " + letra, local: servico.local,
        tarefa: servico.tarefa, nota: servico.nota, equipe: servico.equipe,
      });
    }
  }
  return chamados;
}

const chamados = chamadosPorBloco();

function chave(item: Chamado): string {
  return "chamado-" + item.numero;
}

function Detalhes(props: { item: Chamado }): UINode {
  const item = props.item;
  return (
    <View className="lv-details">
      <Text className="lv-label">{"Vistoria " + item.numero}</Text>
      <Text className="lv-note">{item.nota}</Text>
      <Text className="lv-team">{"Equipe de " + item.equipe}</Text>
    </View>
  );
}

export function ListVariantsScreen(props: { mode: string }): UINode {
  const mode = props.mode;
  const aberto = signal(0);

  function renderChamado(info: ListRenderItemInfo<Chamado>): UINode {
    const item = info.item;
    const id = "lv-row-" + info.index;
    const endereco = item.bloco + " · " + item.local;
    if (mode === "groups") {
      const inicio = info.index % servicos.length === 0;
      return (
        <View nativeID={id} className="lv-section">
          {inicio ? (
            <View nativeID={"lv-group-" + info.index / servicos.length} className="lv-heading">
              <Text className="lv-block">{item.bloco}</Text>
              <Text className="lv-count">{servicos.length + " chamados"}</Text>
            </View>
          ) : null}
          <View nativeID={"lv-line-" + info.index} className="lv-line">
            <Text className="lv-place">{item.local}</Text>
            <Text className="lv-work">{item.tarefa}</Text>
          </View>
        </View>
      );
    }
    if (mode === "expand") {
      function alternar(): void {
        aberto.set(aberto.get() === item.numero ? 0 : item.numero);
      }
      return (
        <Pressable nativeID={id} className="lv-row" onPress={alternar}>
          <View className="lv-card">
            <View className="lv-heading">
              <Text className="lv-label">{endereco}</Text>
              <Text className="lv-action">{aberto.get() === item.numero ? "Fechar" : "Detalhes"}</Text>
            </View>
            <Text className="lv-task">{item.tarefa}</Text>
            {aberto.get() === item.numero ? <Detalhes item={item} /> : null}
          </View>
        </Pressable>
      );
    }
    const nivel = info.index % 3;
    return (
      <View nativeID={id} className="lv-row">
        <View className="lv-card">
          <View className="lv-heading">
            <Text className="lv-label">{"Chamado " + item.numero}</Text>
            <Text className="lv-place">{endereco}</Text>
          </View>
          <Text className="lv-task">{item.tarefa}</Text>
          {nivel > 0 ? <Text className="lv-note">{item.nota}</Text> : null}
          {nivel === 2 ? <Text className="lv-team">{"Equipe de " + item.equipe}</Text> : null}
        </View>
      </View>
    );
  }

  return (
    <div className="screen lv-screen">
      <div className="lv-tabs">
        <Link id="lv-link-alturas" className={mode === "variable" ? "lv-tab lv-active" : "lv-tab"} href="/lista-alturas">Alturas</Link>
        <Link id="lv-link-grupos" className={mode === "groups" ? "lv-tab lv-active" : "lv-tab"} href="/lista-grupos">Grupos</Link>
        <Link id="lv-link-expandir" className={mode === "expand" ? "lv-tab lv-active" : "lv-tab"} href="/lista-expandir">Expandir</Link>
      </div>
      <div className="lv-heading">
        <h1 className="lv-title">Manutenção</h1>
        <span className="lv-count">{chamados.length + " chamados"}</span>
      </div>
      <FlatList nativeID={"lv-" + mode} className="lv-list" data={chamados} keyExtractor={chave}
        estimatedItemSize={mode === "groups" ? 60 : mode === "expand" ? 80 : 120} renderItem={renderChamado} />
    </div>
  );
}
