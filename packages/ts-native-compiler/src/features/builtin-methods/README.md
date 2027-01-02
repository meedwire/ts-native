# Métodos de tipos embutidos, chamados por um tipo que diz só parte do valor

```ts
function dia(data: { getDate(): number }) { return data.getDate(); }
dia(new Date());
```

Um `Date`, um `Map`, um `Set`, uma lista, um texto, um número e uma `Promise` não guardam os seus métodos: o passe de cada tipo troca `data.getDate()` pela função certa, e para isso precisa saber o
tipo no código. Aqui o tipo diz só `{ getDate(): number }`, ou é uma união, e quem sabe o que o valor é, é o valor.

## Como funciona

- `asked.ts` pergunta, pelo tipo do receptor, quais embutidos podem estar ali. É por nome e número de argumentos, então pode sobrar um que não caberia; nunca falta um que caiba.
- `builtins.ts` tem uma entrada por tipo: os métodos, como reconhecer o valor e qual função chamar. As chamadas vêm do passe de cada tipo: há uma lista de métodos só. **Método novo num tipo embutido entra sozinho.**
- `index.ts` marca a chamada com `IRCall.builtin` e escreve as duas funções que ela usa. O emissor só chega a elas depois de não achar função na propriedade, onde antes lançava. Uma chamada que acha o método executa as
  mesmas instruções de antes.
- Um tipo só participa se o programa já traz o runtime dele: quem não usa `Date` não ganha `Date`.

| No código | O que acontece |
|---|---|
| `x.m(...)`, `x.m?.(...)`, `x["m"](...)`, `x.m(...lista)` | chama a função do tipo |
| `x.keys()` declarado `Iterable`, com um `Map` ou `Set` | vira lista, que é o que se percorre por índice |
| `x.m` ou `x[k]` sem chamar, `const { m } = x`, `({ m } = x)` | responde uma função, que lança se for chamada sem o valor, como no JavaScript |
| `"m" in x`, `k in x` | `true` |

## O que continua sem funcionar, com erro

- `f.call(...)` e `f.apply(...)` por um tipo que só diz `call`, e `.next()` no que `lista.values()` devolve: `TypeError: x.next is not a function`.
- `replace`, `replaceAll` e `split` com um argumento que pode ser `RegExp`, quando o texto vem por um tipo parcial: `TypeError`.
- `x[k](...)` com `k` podendo ser mais de um nome: `TypeError`.

Uma chave de tipo `string` aberto não diz nome nenhum: `k in x` e `Reflect.get(x, k)` respondem como num objeto sem métodos.
