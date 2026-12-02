// El pedido de autorización del ARIA MCP (Paso 1): GoHighLevel manda acá a la persona para que apruebe la conexión.
//
// No pide sesión: valida el pedido (cliente, retorno exacto, PKCE S256, recurso), lo guarda y lleva a la persona a la
// pantalla `/conectar/<id>`, que sí pide entrar. El id va en el CAMINO y no en la consulta: el proxy, al mandar a
// entrar, guarda sólo el camino en `?volver=`.
//
// Un pedido con el cliente o el retorno mal NUNCA redirige al retorno (sería un redirector abierto): va a una
// pantalla que lo dice. Los demás errores vuelven al retorno, con su `state`, como pide OAuth.

import { redireccion } from '../../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../../lib/datos/capa.ts';
import { abrirPedido } from '../../../../lib/mcp/autorizacion.ts';

export async function GET(peticion: Request): Promise<Response> {
  const parametros = new URL(peticion.url).searchParams;
  const r = await conIdentidad((db) => abrirPedido(db, parametros));
  if (r.tipo === 'pantalla') return redireccion(`/conectar/${r.id}`);
  if (r.tipo === 'error_al_retorno') return redireccion(r.url);
  return redireccion('/conectar/no-valido');
}
