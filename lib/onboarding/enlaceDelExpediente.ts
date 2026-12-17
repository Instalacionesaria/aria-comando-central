// El enlace de onboarding que el Brief pone en la ficha de cliente 1 (tanda F del nivel 2, 2026-12-17).
//
// Cuando el Brief abre su corrida (`abrir_corrida`), el servidor del MCP le suma `enlace_de_onboarding` a la respuesta:
//   · ARIA (la organización principal): welcome.ariaia.com, como hoy;
//   · cualquier otra empresa: el enlace firmado del onboarding de ESE lead en la plataforma (`lib/onboarding/token.ts`).
//
// Va en la respuesta de `abrir_corrida` y no en una herramienta nueva a propósito: GHL guarda la lista de herramientas
// al conectar el MCP y no se entera de las nuevas, así que un agente ya conectado no la vería. `abrir_corrida` la llama
// siempre, y el Brief no lee el expediente.

import { conOrganizacion, datos } from '../datos/contexto.ts';
import { ambitoDelInquilino, type InquilinoDelMcp } from '../mcp/inquilino.ts';
import { enlaceDelOnboarding } from './token.ts';

/** El onboarding de ARIA, que sigue siendo welcome. */
export const ONBOARDING_DE_ARIA = 'https://welcome.ariaia.com';

/** El enlace de onboarding del lead de una corrida, o `null` si la corrida no es de esa cuenta o no tiene lead. */
export async function enlaceDelOnboardingDeLaCorrida(inquilino: InquilinoDelMcp, corridaId: string): Promise<string | null> {
  if (inquilino.esDeLaPrincipal) return ONBOARDING_DE_ARIA;
  const fila = await conOrganizacion(ambitoDelInquilino(inquilino), () =>
    datos().selectFrom('corridas_de_agente').select(['contacto_id', 'cuenta_id']).where('id', '=', corridaId).executeTakeFirst(),
  );
  if (!fila?.contacto_id) return null;
  return enlaceDelOnboarding({ orgId: inquilino.orgId, cuentaId: fila.cuenta_id, contactoId: fila.contacto_id });
}
