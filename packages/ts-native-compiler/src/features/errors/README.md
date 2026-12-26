# Native Errors Feature Module

Responsabilidade:
- as peças do `lib/internal/errors.js` do Node que os runtimes compartilham, numa cópia só: `__ntsc_errors_received` (o `determineSpecificType`, a parte "Received ..." do `ERR_INVALID_ARG_TYPE`).
- os construtores dos erros dos validadores do Node (KNOWN_ISSUES §195): `__ntsc_errors_invalid_arg_type(name, expected, value)` ("property" para nome com ponto, "argument" sem), `__ntsc_errors_invalid_arg_value(name, inspected, reason?)` (corta em 128 caracteres) e `__ntsc_errors_out_of_range(name, range, value)` (o `addNumericalSeparator` acima de 2^32); `__ntsc_errors_json_string`. Os runtimes que ainda montam essas mensagens à mão migram para eles quando forem mexidos.

- `__ntsc_errors_abort_error(cause?, message?)`: o `AbortError` do Node (`ABORT_ERR`, KNOWN_ISSUES §201).

Fronteira:
- interno: sem d.ts nem nome do Node; tecido só quando o runtime de outra feature o importa (buffer, path, fs, net, http, tls...);
- o nome da classe de um objeto não é lido (o Node diz `an instance of Map`): aqui Array, Buffer (qualquer `Uint8Array`) ou Object.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
