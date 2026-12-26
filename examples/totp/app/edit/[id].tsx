import { effect, type UINode } from "@meedwire/ts-native-ui";
import { back, useLocalSearchParams } from "@meedwire/ts-native-ui/router";
import { held, problem } from "../../src/held.ts";
import { Field, Form } from "../../src/parts.tsx";
import { accounts, removeAccount, renameAccount } from "../../src/vault.ts";

const issuer = held(""), name = held(""), group = held(""), sure = held(false);

function begin(id: string): void {
  const account = accounts().find((one) => one.id === id);
  if (account === undefined) return;
  issuer.set(account.issuer);
  name.set(account.name);
  group.set(account.group);
}
function remove(id: string): void {
  problem.set(removeAccount(id));
  if (problem.get() === "") back();
}

function Delete(props: { id: string }): UINode {
  if (!sure.get()) return <button type="button" id="delete" className="action action-quiet danger" onClick={() => sure.set(true)}>Excluir conta</button>;
  return (
    <div className="panel">
      <div className="note">Sem esta chave você pode perder o acesso a {issuer}. Não dá para desfazer.</div>
      <div className="choices">
        <button type="button" id="keep" className="action action-quiet" onClick={() => sure.set(false)}>Manter</button>
        <button type="button" id="delete-sure" className="action action-danger" onClick={() => remove(props.id)}>Excluir</button>
      </div>
    </div>
  );
}
export default function EditScreen(): UINode {
  const id = useLocalSearchParams().id ?? "";
  effect(() => begin(id));
  return (
    <Form title="Editar conta" button="Salvar alterações" save={() => renameAccount(id, issuer.get(), name.get(), group.get())} after={<Delete id={id} />}>
      <Field id="issuer" label="SERVIÇO *" hint="GitHub" text={issuer} focus={true} />
      <Field id="name" label="NOME DA CONTA" hint="voce@exemplo.com" text={name} />
      <Field id="group" label="GRUPO" hint="Trabalho" text={group} />
      <div className="note">A chave secreta continua a mesma. Para trocá-la, exclua esta conta e adicione de novo.</div>
    </Form>
  );
}
