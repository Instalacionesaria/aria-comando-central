// El enlace de onboarding que el Brief pone en la ficha de cliente 1 (tanda F del nivel 2, 2026-12-17; tanda G, 2026-12-18).
//
// Cuando el Brief abre su corrida (`abrir_corrida`), el servidor del MCP le suma `enlace_de_onboarding` a la respuesta:
//   · ARIA (la organización principal): welcome.ariaia.com, como hoy;
//   · cualquier otra empresa: desde la tanda G, el enlace de ACTIVACIÓN del Welcome de ESE lead en la plataforma,
//     `app.ariaia.com/welcome/activar/[token]` (`lib/welcome/activar.ts`). El token es el mismo de F1
//     (`lib/onboarding/token.ts`, firmado y con vencimiento): la primera vez el comprador elige su contraseña y entra a
//     su Welcome; después, el enlace lo manda a entrar.
//   · la cuenta de un cliente (el nivel 3): ninguno. Es la cuenta final y no tiene Welcome para sus
//     compradores (2026-12-23); sin enlace, la ficha dice que se lo manda su equipo, como ya sabe hacer el Brief.
//
// Va en la respuesta de `abrir_corrida` y no en una herramienta nueva a propósito: GHL guarda la lista de herramientas
// al conectar el MCP y no se entera de las nuevas, así que un agente ya conectado no la vería. `abrir_corrida` la llama
// siempre, y el Brief no lee el expediente.

import { conOrganizacion, datos } from '../datos/contexto.ts';
import { ambitoDelInquilino, type InquilinoDelMcp } from '../mcp/inquilino.ts';
import { origenPublico } from '../mcp/oauth.ts';
import { vigente } from './enviar.ts';
import { tokenDelOnboarding, type DestinoDelOnboarding } from './token.ts';

/** El onboarding de ARIA, que sigue siendo welcome. */
export const ONBOARDING_DE_ARIA = 'https://welcome.ariaia.com';

/** El enlace de activación del Welcome de un comprador, con el origen público de la aplicación (como el del MCP). */
export function enlaceDeActivacion(d: DestinoDelOnboarding, origen = origenPublico()): string {
  return `${origen.replace(/\/$/, '')}/welcome/activar/${tokenDelOnboarding(d)}`;
}

/** El enlace de onboarding del lead de una corrida, o `null` si la corrida no es de esa cuenta o no tiene lead. */
export async function enlaceDelOnboardingDeLaCorrida(inquilino: InquilinoDelMcp, corridaId: string): Promise<string | null> {
  if (inquilino.esDeLaPrincipal) return ONBOARDING_DE_ARIA;
  const fila = await conOrganizacion(ambitoDelInquilino(inquilino), () =>
    datos().selectFrom('corridas_de_agente').select(['contacto_id', 'cuenta_id']).where('id', '=', corridaId).executeTakeFirst(),
  );
  if (!fila?.contacto_id) return null;
  const d = { orgId: inquilino.orgId, cuentaId: fila.cuenta_id, contactoId: fila.contacto_id };
  // La misma condición con que se abre: un enlace que no va a abrir no se le manda a nadie.
  return (await vigente(d)) ? enlaceDeActivacion(d) : null;
}
