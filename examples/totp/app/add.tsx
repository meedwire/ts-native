import "native:string";
import type { UINode } from "@meedwire/ts-native-ui";
import { problemOf, readLink, type Draft, type Read } from "../src/accounts.ts";
import { seconds } from "../src/clock.ts";
import { held } from "../src/held.ts";
import { Choices, Field, Form } from "../src/parts.tsx";
import { codeAt, secondsLeft, spaced, type Algorithm } from "../src/totp.ts";
import { addAccount } from "../src/vault.ts";
import { showAll } from "../src/looking.ts";

const way = held<"Link" | "Manual">("Link"), link = held("");
const issuer = held(""), name = held(""), group = held(""), secret = held("");
const digits = held(6), period = held(30), algorithm = held<Algorithm>("SHA1");

function given(): Read {
  if (way.get() === "Link") {
    const read = readLink(link.get());
    return read.draft === undefined ? read : { draft: { ...read.draft, group: group.get() } };
  }
  const draft: Draft = {
    issuer: issuer.get(), name: name.get(), group: group.get(), secret: secret.get(), digits: digits.get(), period: period.get(), algorithm: algorithm.get(),
  };
  const problem = problemOf(draft);
  return problem === "" ? { draft } : { problem };
}
function save(): string {
  const { draft, problem } = given(), wrong = draft === undefined ? problem : addAccount(draft);
  if (wrong === "") showAll();
  return wrong;
}

function Preview(props: { draft: Draft }): UINode {
  const { draft } = props;
  return (
    <div className="panel">
      <div className="label">PRÉVIA</div>
      <div className="preview">
        <div className="who">
          <div className="issuer">{draft.issuer}</div>
          {draft.name === "" ? null : <div className="name">{draft.name}</div>}
        </div>
        <div id="preview-code" className="code">{spaced(codeAt(draft, seconds()) ?? "")}</div>
        <div className="left-number">{secondsLeft(draft.period, seconds())}s</div>
      </div>
    </div>
  );
}
export default function AddScreen(): UINode {
  const { draft } = given(), byHand = way.get() === "Manual";
  return (
    <Form title="Adicionar conta" button="Salvar" save={save}>
      <Choices of={["Link", "Manual"]} picked={way} />
      {byHand ? (
        <>
          <Field id="issuer" label="SERVIÇO *" hint="GitHub" text={issuer} focus={true} />
          <Field id="name" label="NOME DA CONTA" hint="voce@exemplo.com" text={name} />
          <Field id="secret" label="CHAVE SECRETA *" hint="JBSW Y3DP EHPK 3PXP" text={secret} />
        </>
      ) : <Field id="link" label="LINK OTPAUTH *" hint="otpauth://totp/..." text={link} focus={true} />}
      <Field id="group" label="GRUPO" hint="Trabalho" text={group} />
      {byHand ? (
        <>
          <Choices label="DÍGITOS" of={[6, 8]} picked={digits} />
          <Choices label="PERÍODO" of={[30, 60]} unit="s" picked={period} />
          <Choices label="ALGORITMO" of={["SHA1", "SHA256", "SHA512"]} picked={algorithm} />
        </>
      ) : null}
      {draft === undefined ? null : <Preview draft={draft} />}
    </Form>
  );
}
