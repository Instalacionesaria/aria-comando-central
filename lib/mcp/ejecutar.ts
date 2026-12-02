// Ejecutar una herramienta del ARIA MCP como el inquilino de la conexión (Paso 1).
//
// Cada llamada es UNA transacción de `conOrganizacion`, como `app_inquilino`, con el ámbito de la cuenta de la
// conexión: la RLS acota cada lectura y cada escritura a esa cuenta, y las funciones de `agentes` comparan además la
// organización de la sesión con la de la corrida (42501). Nada de SQL libre: sólo la llamada que arma `llamadaDe`.
//
// ── Los errores ─────────────────────────────────────────────────────────────
// Las funciones de `agentes` escriben sus rechazos PARA EL AGENTE («el lead no está en la base», «la corrida ya
// cerró»): ésos vuelven tal cual, como error de la herramienta, porque el agente sabe qué hacer con ellos. Un rechazo
// por permiso vuelve sin detalle. Cualquier otro error es un defecto nuestro: el agente recibe un mensaje genérico y
// el detalle queda en el registro del servidor, nunca en la respuesta.

import { conOrganizacion, datos } from '../datos/contexto.ts';
import { ambitoDelInquilino, type InquilinoDelMcp } from './inquilino.ts';
import { herramientaDe, llamadaDe, validarArgumentos } from './herramientas.ts';

/** El resultado de una herramienta: lo que devolvió la función, o el texto del error para el agente. */
export type Resultado = { ok: true; valor: unknown } | { ok: false; error: string; codigo: string | null };

/** Los códigos de Postgres cuyos mensajes escribimos nosotros, para el agente, en las funciones de `agentes`. */
const DEL_AGENTE: readonly string[] = ['22023', 'P0002', '22004', '55000'];

function codigoDe(e: unknown): string | null {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === 'string' ? c : null;
}

/** El texto de un error para el agente. */
export function errorParaElAgente(e: unknown): { error: string; codigo: string | null } {
  const codigo = codigoDe(e);
  if (codigo !== null && DEL_AGENTE.includes(codigo)) {
    const mensaje = (e as { message?: unknown }).message;
    return { error: typeof mensaje === 'string' ? mensaje : 'La base rechazó la llamada.', codigo };
  }
  if (codigo === '42501') return { error: 'Sin permiso para eso en esta subcuenta.', codigo };
  return { error: 'No se pudo completar la llamada. Reintenta en un momento.', codigo };
}

/** Ejecuta la herramienta `nombre` con `argumentos` para el inquilino. Nunca lanza por culpa del agente. */
export async function ejecutarHerramienta(
  nombre: string,
  argumentos: unknown,
  inquilino: InquilinoDelMcp,
): Promise<Resultado> {
  const h = herramientaDe(nombre, inquilino);
  if (!h) return { ok: false, error: `No existe la herramienta ${nombre}.`, codigo: null };
  const valores = validarArgumentos(h, argumentos);
  if (typeof valores === 'string') return { ok: false, error: valores, codigo: null };
  try {
    const { rows } = await conOrganizacion(ambitoDelInquilino(inquilino), () =>
      llamadaDe(h, valores, inquilino).execute(datos()),
    );
    return { ok: true, valor: rows[0]?.r ?? null };
  } catch (e) {
    const { error, codigo } = errorParaElAgente(e);
    if (codigo === null || !DEL_AGENTE.includes(codigo)) {
      // El detalle va al registro del servidor, nunca al agente. Sin los argumentos: llevan datos de personas.
      console.error(`ARIA MCP: la herramienta ${nombre} falló (${codigo ?? 'sin código'}):`, (e as Error)?.message);
    }
    return { ok: false, error, codigo };
  }
}
