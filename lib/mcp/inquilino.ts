// Quién llama al ARIA MCP: la conexión de una subcuenta de GoHighLevel con una persona de Comando Central (Paso 1).
//
// ═══════════════════════════════════════════════════════════════════════════════
// EL INQUILINO SALE DEL TOKEN, NUNCA DEL AGENTE
//
// Con el Supabase MCP, el agente mandaba la location en cada `abrir_corrida` y la base la resolvía a una cuenta. Con
// el ARIA MCP la cuenta queda atada a la conexión cuando la persona aprueba (pantalla `/conectar`), y el servidor la
// pone en cada llamada: ninguna herramienta recibe `location_id`, así que un agente no puede escribir en otra cuenta
// aunque se lo pidan en el chat.
//
// El ámbito es el mismo que tendría la sesión de esa persona mirando esa cuenta:
//   · el cliente final (limitado a sus cuentas) → sólo esa cuenta, sin lo de la organización entera;
//   · la empresa y ARIA → la organización entera enfocada en esa cuenta (`ambitoDeUnCliente`).
// En los dos, las tablas de cuenta quedan acotadas a ESA cuenta por la RLS (`negocio.politica_de_cuenta`, la 086).
// ═══════════════════════════════════════════════════════════════════════════════

import type { Ambito } from '../datos/contexto.ts';
import { ambitoDeUnCliente } from '../negocio/ambitoDelCliente.ts';

/** La conexión ya validada: la persona, su organización, la cuenta y su subcuenta de GoHighLevel. */
export interface InquilinoDelMcp {
  conexionId: string;
  usuarioId: string;
  orgId: string;
  cuentaId: string;
  /** La subcuenta (location) de GoHighLevel de la cuenta. La pone el servidor en las funciones que la piden. */
  locationId: string;
  /** Si la persona es un cliente final (limitado a sus cuentas). */
  limitado: boolean;
  /** Si la organización es la principal (ARIA): sólo ella lee la ficha de cliente 2 de la tabla de Walter. */
  esDeLaPrincipal: boolean;
  /** Si es la empresa de nivel 2 que vende con la marca ARIA (158). Sin el dato, no. */
  vendeComoAria?: boolean;
}

/** El ámbito de la transacción de una llamada: la cuenta de la conexión, con o sin la organización entera. */
export function ambitoDelInquilino(inquilino: InquilinoDelMcp): Ambito {
  if (inquilino.limitado) {
    return { orgId: inquilino.orgId, todaLaOrganizacion: false, cuentas: [inquilino.cuentaId] };
  }
  return ambitoDeUnCliente(inquilino.orgId, inquilino.cuentaId);
}
