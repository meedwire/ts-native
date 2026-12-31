/** The language of the system, as it says it (`pt_BR.UTF-8`, `pt-BR`), or "". In Linux it is what the environment asks for. */
import { __ntsc_intl_environment_locale } from "./environment-locale.ts";

export function __ntsc_intl_system_locale(): string {
  return __ntsc_intl_environment_locale();
}
