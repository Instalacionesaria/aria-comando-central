// Entrar a un cliente (el nivel 3) desde el panel, y volver (2026-12-23). Corre en el navegador.
//
// Entrar es enfocar la sesión en la cuenta del cliente (`PATCH /api/auth/cliente`): el servidor sólo deja enfocar una
// cuenta que la sesión ve. Desde otra empresa, primero hay que pasar la sesión a la suya, porque el foco vive dentro de
// una empresa. Después, el panel, que con un cliente enfocado es el de ese cliente (`lib/foco.ts`).
//
// Los destinos son literales: ningún valor de la sesión llega a una dirección. Cada función navega si salió bien y
// devuelve el motivo si no.

import { pedir, type Respuesta } from '../http/cliente.ts';

function motivo(r: Respuesta<unknown>): string {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó al servidor. No se cambió nada.';
}

/** Al panel, en su sección inicial. En la misma página se saca el `#` y se recarga: la sesión ya cambió. */
function alPanel(): void {
  if (window.location.pathname === '/mcp') {
    window.history.replaceState(null, '', '/mcp');
    window.location.reload();
    return;
  }
  window.location.assign('/mcp');
}

/** @param orgId la empresa del cliente, si no es la que se está mirando; si lo es, `null`. */
export async function entrarAlCliente(cuentaId: string, orgId: string | null = null): Promise<string | null> {
  if (orgId !== null) {
    const r = await pedir('/api/auth/sesion', { metodo: 'PATCH', cuerpo: { orgId } });
    if (r.tipo !== 'datos') return motivo(r);
  }
  const r = await pedir('/api/auth/cliente', { metodo: 'PATCH', cuerpo: { cuentaId } });
  if (r.tipo !== 'datos') {
    // La sesión ya está en la otra empresa: quedarse acá mostraría los datos de la anterior. Se recarga en la suya.
    if (orgId !== null) {
      alPanel();
      return null;
    }
    return motivo(r);
  }
  alPanel();
  return null;
}

/** Vuelve a la empresa: quita el foco y abre su panel. */
export async function volverALaEmpresa(): Promise<string | null> {
  const r = await pedir('/api/auth/cliente', { metodo: 'PATCH', cuerpo: { cuentaId: null } });
  if (r.tipo !== 'datos') return motivo(r);
  alPanel();
  return null;
}

/** Vuelve a la organización propia (ARIA, después de entrar a una empresa): quita la otra y abre su panel. */
export async function volverALaPropia(): Promise<string | null> {
  const r = await pedir('/api/auth/sesion', { metodo: 'PATCH', cuerpo: { orgId: null } });
  if (r.tipo !== 'datos') return motivo(r);
  alPanel();
  return null;
}
