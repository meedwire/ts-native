// JSON com chaves abertas. No ts-native não há objeto com chave que só se conhece rodando (como `fields` do Firestore), e o valor sem tipo
// de `JSON.parse` não se deixa percorrer; aqui o objeto é um `Map`. Nos outros ambientes o núcleo usa o `JSON` da linguagem.
import "native:string";
import { JSON } from "native:json";
import { Map } from "native:map";

export type Json = null | boolean | number | string | Json[] | Map<string, Json>;

// Os textos curtos lidos há pouco, cada um na vaga que a soma das letras dá. Milhares de documentos repetem os mesmos nomes de campo, a mesma
// empresa e a mesma categoria: quem lê recebe o texto que já existe, em vez de guardar uma cópia por documento.
const VAGAS = 2048, CURTO = 96;
const vistos: string[] = [];
for (let i = 0; i < VAGAS; i++) vistos.push("");

/** Anda por um texto JSON valor a valor, sem montar o que quem lê não quer. Objeto e lista: `if (l.entrar("{", "}")) do { … } while (l.seguir("}"))`. */
export class Leitor {
  private readonly texto: string;
  private i = 0;
  constructor(texto: string) { this.texto = texto; }

  private falhar(): never { throw new Error(`JSON inválido na posição ${this.i}`); }
  private pular(): void {
    const { texto } = this;
    let i = this.i;
    for (let c = texto.charCodeAt(i); c === 32 || c === 10 || c === 13 || c === 9; c = texto.charCodeAt(i)) i++;
    this.i = i;
  }
  private exigir(letra: string): void {
    if (this.texto.charAt(this.i) !== letra) this.falhar();
    this.i++;
  }

  /** `false`: vazio, e já passou por ele. */
  entrar(abre: string, fecha: string): boolean {
    this.pular();
    this.exigir(abre);
    this.pular();
    if (this.texto.charAt(this.i) !== fecha) return true;
    this.i++;
    return false;
  }
  /** Depois de um item: há outro? */
  seguir(fecha: string): boolean {
    this.pular();
    if (this.texto.charAt(this.i) === fecha) {
      this.i++;
      return false;
    }
    this.exigir(",");
    return true;
  }
  /** O nome de um campo, com os dois-pontos. */
  nome(): string {
    const nome = this.cadeia();
    this.pular();
    this.exigir(":");
    return nome;
  }
  /** Não sobra nada depois do valor. */
  fim(): void {
    this.pular();
    if (this.i !== this.texto.length) this.falhar();
  }

  private hexadecimal(): number {
    const trecho = this.texto.slice(this.i, this.i + 4), valor = parseInt(trecho, 16);
    if (trecho.length !== 4 || Number.isNaN(valor)) this.falhar();
    this.i += 4;
    return valor;
  }
  private escape(): string {
    const letra = this.texto.charAt(this.i++);
    if (letra === "n") return "\n";
    if (letra === "t") return "\t";
    if (letra === "r") return "\r";
    if (letra === "b") return "\b";
    if (letra === "f") return "\f";
    if (letra === "\"" || letra === "\\" || letra === "/") return letra;
    if (letra !== "u") this.falhar();
    const alto = this.hexadecimal();
    if (alto < 0xd800 || alto > 0xdbff || this.texto.slice(this.i, this.i + 2) !== "\\u") return String.fromCodePoint(alto);
    const volta = this.i;
    this.i += 2;
    const baixo = this.hexadecimal();
    if (baixo >= 0xdc00 && baixo <= 0xdfff) return String.fromCodePoint(0x10000 + (alto - 0xd800) * 1024 + (baixo - 0xdc00));
    this.i = volta;
    return String.fromCodePoint(alto);
  }
  /** De `inicio` a `fim`: o texto igual lido há pouco, se ainda está na vaga dele. */
  private trecho(inicio: number, fim: number, soma: number): string {
    const { texto } = this, tamanho = fim - inicio;
    if (tamanho > CURTO) return texto.slice(inicio, fim);
    const vaga = (soma ^ tamanho) & (VAGAS - 1), visto = vistos[vaga];
    if (visto !== undefined && visto.length === tamanho && texto.startsWith(visto, inicio)) return visto;
    const novo = texto.slice(inicio, fim);
    vistos[vaga] = novo;
    return novo;
  }
  cadeia(): string {
    this.pular();
    this.exigir("\"");
    const { texto } = this;
    let saida = "", inicio = this.i, i = inicio, soma = 0;
    for (;;) {
      const c = texto.charCodeAt(i);
      if (c === 34) {
        this.i = i + 1;
        return saida === "" ? this.trecho(inicio, i, soma) : saida + texto.slice(inicio, i);
      }
      if (c === 92) {
        this.i = i + 1;
        saida += texto.slice(inicio, i) + this.escape();
        inicio = i = this.i;
      } else if (c >= 32) {
        soma = (soma * 31 + c) & 0xffffff;
        i++;
      } else {
        this.i = i;
        this.falhar(); // fim do texto ou caractere de controle
      }
    }
  }
  private palavra(nome: string, valor: Json): Json {
    if (this.texto.slice(this.i, this.i + nome.length) !== nome) this.falhar();
    this.i += nome.length;
    return valor;
  }
  private numero(): number {
    const { texto } = this, inicio = this.i;
    let i = inicio;
    for (let n = texto.charCodeAt(i); (n >= 48 && n <= 57) || n === 43 || n === 45 || n === 46 || n === 69 || n === 101; n = texto.charCodeAt(i)) i++;
    const numero = Number(texto.slice(inicio, i));
    if (i === inicio || Number.isNaN(numero)) this.falhar();
    this.i = i;
    return numero;
  }

  /** O valor inteiro. O objeto de um campo chamado `cru` vem como o texto dele. */
  valor(cru = ""): Json {
    this.pular();
    const c = this.texto.charAt(this.i);
    if (c === "\"") return this.cadeia();
    if (c === "{") {
      const campos = new Map<string, Json>();
      if (this.entrar("{", "}")) do {
        const nome = this.nome();
        campos.set(nome, cru !== "" && nome === cru ? this.pedaco() : this.valor(cru));
      } while (this.seguir("}"));
      return campos;
    }
    if (c === "[") {
      const itens: Json[] = [];
      if (this.entrar("[", "]")) do itens.push(this.valor(cru)); while (this.seguir("]"));
      return itens;
    }
    if (c === "t") return this.palavra("true", true);
    if (c === "f") return this.palavra("false", false);
    if (c === "n") return this.palavra("null", null);
    return this.numero();
  }

  /** Passa por um valor sem montar nada, conferindo que ele está inteiro. */
  saltar(): void {
    this.pular();
    const { texto } = this, c = texto.charAt(this.i);
    if (c === "\"") {
      let i = this.i + 1;
      for (let n = texto.charCodeAt(i); n !== 34; n = texto.charCodeAt(i)) {
        if (!(n >= 32)) this.falhar();
        i += n === 92 ? 2 : 1;
      }
      this.i = i + 1;
    } else if (c === "{") {
      if (this.entrar("{", "}")) do {
        this.saltar();
        this.pular();
        this.exigir(":");
        this.saltar();
      } while (this.seguir("}"));
    } else if (c === "[") {
      if (this.entrar("[", "]")) do this.saltar(); while (this.seguir("]"));
    } else this.valor();
  }

  /** O texto de um valor, como veio. */
  pedaco(): string {
    this.pular();
    const inicio = this.i;
    this.saltar();
    return this.texto.slice(inicio, this.i);
  }
}

/** `cru`: o objeto de cada campo com esse nome fica como texto, para ser lido quando alguém pedir. */
export function lerJson(texto: string, cru = ""): Json {
  const leitor = new Leitor(texto), lido = leitor.valor(cru);
  leitor.fim();
  return lido;
}

/** Os itens de uma lista, um a cada chamada; `undefined` depois do último. `cru`: o de `lerJson`. */
export function lerUmPorVez(texto: string, cru = ""): () => Json | undefined {
  const leitor = new Leitor(texto);
  let ha = leitor.entrar("[", "]");
  return () => {
    if (!ha) {
      leitor.fim();
      return undefined;
    }
    const item = leitor.valor(cru);
    ha = leitor.seguir("]");
    return item;
  };
}

export function escreverJson(valor: Json): string {
  if (valor === null) return "null";
  if (typeof valor === "string") return JSON.stringify(valor);
  if (typeof valor === "number" || typeof valor === "boolean") return `${valor}`;
  if (Array.isArray(valor)) return `[${valor.map((item) => escreverJson(item)).join(",")}]`;
  const partes: string[] = [];
  valor.forEach((item, nome) => { partes.push(`${JSON.stringify(nome)}:${escreverJson(item)}`); });
  return `{${partes.join(",")}}`;
}

/** O campo de um objeto, ou `undefined` se o valor não é objeto ou não tem o campo. */
export function campo(valor: Json | undefined, nome: string): Json | undefined {
  // Por exclusão: `instanceof Map` não existe no ts-native.
  if (valor === undefined || valor === null || typeof valor === "string" || typeof valor === "number" || typeof valor === "boolean" || Array.isArray(valor)) return undefined;
  return valor.get(nome);
}
