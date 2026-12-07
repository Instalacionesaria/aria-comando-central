// El protocolo MCP del ARIA MCP, escrito a mano (Paso 1): JSON-RPC 2.0 sobre HTTP, sin estado y sin sesiones.
//
// ═══════════════════════════════════════════════════════════════════════════════
// POR QUÉ A MANO
//
// El repositorio tiene seis dependencias, versiones exactas y `ignore-scripts`; un SDK con su propio transporte,
// sesiones y validador para cuatro métodos es más superficie que el problema. Lo que el ARIA MCP habla:
//
//   · `initialize` (y `server/discover` de la versión 2026-07-28): quién es y qué versión del protocolo usa;
//   · `tools/list`: la lista cerrada de `herramientas.ts`, con sus esquemas;
//   · `tools/call`: corre una herramienta como el inquilino de la conexión;
//   · `ping`, y las notificaciones (`notifications/*`), que no llevan respuesta.
//
// Sin SSE ni `Mcp-Session-Id`: cada POST es una transacción completa (Streamable HTTP sin estado). Sin prompts ni
// resources: GoHighLevel sólo usa herramientas.
// ═══════════════════════════════════════════════════════════════════════════════

import { esquemaDe, herramientasDe } from './herramientas.ts';
import { HERRAMIENTAS_DEL_SERVIDOR } from './instrucciones.ts';
import type { InquilinoDelMcp } from './inquilino.ts';
import type { Resultado } from './ejecutar.ts';

/** Las versiones del protocolo que acepta, de la más vieja a la más nueva. Se responde con la del cliente si está. */
export const VERSIONES = ['2025-03-26', '2025-06-18', '2025-11-25', '2026-07-28'] as const;
const ULTIMA = VERSIONES[VERSIONES.length - 1]!;

export const SERVIDOR = { name: 'ARIA MCP', version: '1.0.0' } as const;

const INSTRUCCIONES =
  'Herramientas de ARIA para los managed agents. Lo primero, siempre: leer_instrucciones con tu clave de agente, y ' +
  'seguirlas. Después abre una corrida con abrir_corrida, lee con expediente y leer_*, y guarda con registrar_* o ' +
  'guardar_*. La subcuenta la pone el servidor: nunca mandes location_id.';

/** Lo que el endpoint le pasa al protocolo: quién llama y cómo se corre una herramienta. */
export interface ContextoDelProtocolo {
  inquilino: InquilinoDelMcp;
  ejecutar: (nombre: string, argumentos: unknown) => Promise<Resultado>;
}

type Id = string | number | null;
type Respuesta = { jsonrpc: '2.0'; id: Id; result?: unknown; error?: { code: number; message: string } };

const resultado = (id: Id, result: unknown): Respuesta => ({ jsonrpc: '2.0', id, result });
const falla = (id: Id, code: number, message: string): Respuesta => ({ jsonrpc: '2.0', id, error: { code, message } });

/** La versión a usar: la que pidió el cliente si la conocemos, si no la última (el cliente decide si sigue). */
export function versionNegociada(pedida: unknown): string {
  return typeof pedida === 'string' && (VERSIONES as readonly string[]).includes(pedida) ? pedida : ULTIMA;
}

/** Procesa UN mensaje JSON-RPC. Devuelve la respuesta, o `null` si era una notificación. */
export async function procesarMensaje(mensaje: unknown, ctx: ContextoDelProtocolo): Promise<Respuesta | null> {
  if (typeof mensaje !== 'object' || mensaje === null || Array.isArray(mensaje)) {
    return falla(null, -32600, 'Pedido inválido.');
  }
  const m = mensaje as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
  const esNotificacion = !('id' in m);
  const id: Id = typeof m.id === 'string' || typeof m.id === 'number' ? m.id : null;
  if (m.jsonrpc !== '2.0' || typeof m.method !== 'string') return esNotificacion ? null : falla(id, -32600, 'Pedido inválido.');
  const params = (typeof m.params === 'object' && m.params !== null ? m.params : {}) as Record<string, unknown>;

  if (esNotificacion) return null;

  switch (m.method) {
    case 'initialize':
      return resultado(id, {
        protocolVersion: versionNegociada(params.protocolVersion),
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVIDOR,
        instructions: INSTRUCCIONES,
      });
    case 'server/discover':
      return resultado(id, {
        supportedVersions: VERSIONES,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVIDOR,
        instructions: INSTRUCCIONES,
      });
    case 'ping':
      return resultado(id, {});
    case 'tools/list':
      return resultado(id, {
        tools: [
          // Las del servidor primero: `leer_instrucciones` es lo primero que tiene que hacer el agente (Paso 2).
          ...HERRAMIENTAS_DEL_SERVIDOR.map((h) => ({ name: h.nombre, description: h.descripcion, inputSchema: h.esquema })),
          ...herramientasDe(ctx.inquilino).map((h) => ({ name: h.nombre, description: h.descripcion, inputSchema: esquemaDe(h) })),
        ],
      });
    case 'tools/call': {
      if (typeof params.name !== 'string') return falla(id, -32602, 'Falta el nombre de la herramienta.');
      const r = await ctx.ejecutar(params.name, params.arguments);
      if (r.ok) return resultado(id, { content: [{ type: 'text', text: JSON.stringify(r.valor) }], isError: false });
      return resultado(id, { content: [{ type: 'text', text: r.error }], isError: true });
    }
    default:
      return falla(id, -32601, `Método no soportado: ${m.method}.`);
  }
}

/** Procesa el cuerpo de un POST: un mensaje o un lote. Devuelve lo que hay que responder, o `null` (sólo notificaciones). */
export async function procesarCuerpo(cuerpo: unknown, ctx: ContextoDelProtocolo): Promise<unknown> {
  if (Array.isArray(cuerpo)) {
    if (cuerpo.length === 0 || cuerpo.length > 20) return falla(null, -32600, 'Lote vacío o demasiado grande.');
    const respuestas: Respuesta[] = [];
    // En serie: cada herramienta es su transacción, y el orden del lote es el orden en que el agente las pidió.
    for (const m of cuerpo) {
      const r = await procesarMensaje(m, ctx);
      if (r) respuestas.push(r);
    }
    return respuestas.length > 0 ? respuestas : null;
  }
  return procesarMensaje(cuerpo, ctx);
}

/** La respuesta a un cuerpo que no es JSON. */
export const ERROR_DE_PARSEO = falla(null, -32700, 'El cuerpo no es JSON.');
