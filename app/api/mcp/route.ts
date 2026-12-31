// El ARIA MCP (Paso 1): el endpoint al que se conectan los managed agents de GoHighLevel.
//
// No pasa por el portero: no hay sesión ni cookie, lo llama el servidor de GoHighLevel con un token Bearer, y el
// chequeo de `Origin` de `exigir` rechazaría toda llamada de servidor a servidor. Autentica con su propio token
// (`validarTokenDelMcp`), que dice la persona, la organización y la CUENTA: cada herramienta corre como `app_inquilino`
// con el ámbito de esa cuenta (`lib/mcp/ejecutar.ts`). Sin token, el 401 dice dónde están los metadatos para conectar.
//
// Cada llamada queda anotada en `identidad.llamadas_del_mcp`, sin argumentos ni respuesta.

import { respuestaDelProtocolo, sinCuerpoDelProtocolo } from '../../../lib/autorizacion/respuesta.ts';
import { conIdentidad } from '../../../lib/datos/capa.ts';
import { anotarLlamada, validarTokenDelMcp } from '../../../lib/mcp/autorizacion.ts';
import { ejecutarHerramienta, type Resultado } from '../../../lib/mcp/ejecutar.ts';
import { asegurarElContacto } from '../../../lib/mcp/asegurarElContacto.ts';
import { laQueToca, paradasDelResearch } from '../../../lib/mcp/minimosDelResearch.ts';
import { alAbrir, antesDeAbrir, CODIGO_DEL_PEDIDO, conLosPreEscapados, encadenar, loQueFaltaAlTerminar } from '../../../lib/mcp/pedidos.ts';
import { datosDelTest, pasarAlResearch } from '../../../lib/formCliente/delTest.ts';
import { enlaceDelOnboardingDeLaCorrida } from '../../../lib/onboarding/enlaceDelExpediente.ts';
import { conLaVersionDeLaCorrida, ejecutarDelServidor, esHerramientaDelServidor } from '../../../lib/mcp/instrucciones.ts';
import { urlDeLosMetadatosDelRecurso } from '../../../lib/mcp/oauth.ts';
import { ERROR_DE_PARSEO, procesarCuerpo, versionNegociada } from '../../../lib/mcp/protocolo.ts';

/** Una herramienta larga (guardar un Research entero) puede tardar: el máximo de Vercel por omisión. */
export const maxDuration = 300;

function bearerDe(peticion: Request): string | null {
  const h = peticion.headers.get('authorization');
  const m = h ? /^Bearer\s+(\S+)$/i.exec(h) : null;
  return m ? m[1]! : null;
}

function sinToken(): Response {
  return respuestaDelProtocolo(
    { error: 'invalid_token', error_description: 'Conecta el ARIA MCP con tu usuario de Comando Central.' },
    401,
    { 'www-authenticate': `Bearer resource_metadata="${urlDeLosMetadatosDelRecurso()}"` },
  );
}

export async function OPTIONS(): Promise<Response> {
  return sinCuerpoDelProtocolo();
}

/** Sin SSE: el servidor no abre un flujo de eventos. */
export async function GET(): Promise<Response> {
  return respuestaDelProtocolo({ error: 'method_not_allowed' }, 405, { allow: 'POST, OPTIONS' });
}

export async function POST(peticion: Request): Promise<Response> {
  const bearer = bearerDe(peticion);
  if (!bearer) return sinToken();
  const inquilino = await conIdentidad((db) => validarTokenDelMcp(db, bearer));
  if (!inquilino) return sinToken();

  let cuerpo: unknown;
  try {
    cuerpo = await peticion.json();
  } catch {
    return respuestaDelProtocolo(ERROR_DE_PARSEO, 400);
  }

  const anotadas: Parameters<typeof anotarLlamada>[1][] = [];
  const ejecutar = async (nombre: string, argumentos: unknown): Promise<Resultado> => {
    const inicio = performance.now();
    let args = (typeof argumentos === 'object' && argumentos !== null && !Array.isArray(argumentos) ? argumentos : {}) as Record<string, unknown>;
    // Paso 2 · la corrida anota con qué versión de las instrucciones corre el agente (`conLaVersionDeLaCorrida`). Es de
    // mejor esfuerzo: si la base falla acá, la corrida se abre igual.
    if (nombre === 'abrir_corrida') {
      try {
        const actual = args;
        args = await conIdentidad((db) => conLaVersionDeLaCorrida(db, inquilino.conexionId, actual));
      } catch (e) {
        console.error('[mcp] no se pudo leer la versión entregada', e);
      }
    }
    let r: Resultado;
    if (esHerramientaDelServidor(nombre)) {
      try {
        r = await conIdentidad((db) => ejecutarDelServidor(db, nombre, args, inquilino));
      } catch (e) {
        // Un error de la base no sale como un 500 sin JSON-RPC: el agente recibe un error que puede leer.
        console.error(`[mcp] falló ${nombre}`, e);
        r = { ok: false, error: 'No se pudo leer el documento ahora. Vuelve a intentarlo en un momento.', codigo: null };
      }
    } else {
      /* Antes de abrir una corrida, el lead tiene que estar en la base: si la cita llegó antes que él, se lo trae de GHL
         ahora (`lib/mcp/asegurarElContacto.ts`, tanda E). Mejor esfuerzo: si falla, la corrida sigue como antes. */
      if (nombre === 'abrir_corrida' && typeof args.ghl_contact_id === 'string') {
        try {
          await asegurarElContacto(inquilino, args.ghl_contact_id);
        } catch (e) {
          console.error('[mcp] no se pudo asegurar el contacto antes de abrir la corrida', e);
        }
      }
      /* El Funnel Builder y el Copywriter (155): la clave de su corrida sale del pedido que los arrancó, y el texto que se copia
         llega escapado (`lib/mcp/pedidos.ts`). La de otra versión del Research o del Estratega (160), también. */
      let pedidoId: string | null = null;
      if (nombre === 'abrir_corrida') {
        try {
          ({ args, pedidoId } = await antesDeAbrir(inquilino, args));
        } catch (e) {
          console.error('[mcp] no se pudo leer el pedido del agente', e);
        }
      }
      if (nombre === 'guardar_secciones') args = conLosPreEscapados(args) as Record<string, unknown>;
      /* Los dolores de un Research de una empresa: si le faltan las fuentes que pide su método, o si confirma uno sin haber
         releído sus citas, se le devuelve, una vez por corrida cada cosa (`lib/mcp/minimosDelResearch.ts`). Mejor esfuerzo:
         si no se puede mirar, se guarda como siempre. */
      let parada: { codigo: string; texto: string } | null = null;
      // La del pedido no tira lo que llegó: se guarda como una tanda y la corrida sigue abierta.
      let guardarIgual = false;
      if (nombre === 'guardar_secciones') {
        try {
          const paradas = await paradasDelResearch(inquilino, args);
          if (paradas.length > 0) parada = await conIdentidad((db) => laQueToca(db, inquilino.conexionId, args.corrida_id as string, paradas));
        } catch (e) {
          console.error('[mcp] no se pudo revisar la evidencia del Research', e);
        }
        try {
          const falta = parada === null ? await loQueFaltaAlTerminar(inquilino, args) : null;
          if (falta) {
            const p = { codigo: CODIGO_DEL_PEDIDO, texto: falta.texto };
            parada = falta.siempre ? p : await conIdentidad((db) => laQueToca(db, inquilino.conexionId, args.corrida_id as string, [p]));
            guardarIgual = parada !== null && falta.guardar && Array.isArray(args.secciones) && args.secciones.length > 0;
          }
        } catch (e) {
          console.error('[mcp] no se pudo revisar el pedido del agente', e);
        }
      }
      const tanda = guardarIgual ? await ejecutarHerramienta(nombre, { ...args, terminar: false }, inquilino) : null;
      const seGuardo = tanda?.ok === true && (tanda.valor as { ok?: unknown } | null)?.ok === true;
      r =
        tanda !== null && !seGuardo
          ? tanda
          : parada !== null
          ? { ok: false, error: seGuardo ? `${parada.texto} Lo que mandaste ahora ya quedó guardado.` : parada.texto, codigo: parada.codigo }
          : await ejecutarHerramienta(nombre, nombre === 'abrir_corrida' || nombre === 'guardar_secciones' ? args : argumentos, inquilino);
      /* La corrida del Brief lleva el enlace de onboarding del lead (tanda F): el de su Welcome en la
         plataforma, también para ARIA (`lib/onboarding/enlaceDelExpediente.ts`). Mejor esfuerzo: sin él, la
         corrida se abre igual y el Brief deja la línea sin enlace. */
      const corridaAbierta = r.ok && typeof r.valor === 'object' && r.valor !== null ? (r.valor as Record<string, unknown>).corrida_id : null;
      if (nombre === 'abrir_corrida' && args.agente === 'brief' && typeof corridaAbierta === 'string') {
        try {
          const enlace = await enlaceDelOnboardingDeLaCorrida(inquilino, corridaAbierta);
          if (enlace && r.ok) r = { ok: true, valor: { ...(r.valor as Record<string, unknown>), enlace_de_onboarding: enlace } };
        } catch (e) {
          console.error('[mcp] no se pudo armar el enlace de onboarding', e);
        }
      }
      /* La demostración de ARIA (`lib/formCliente/delTest.ts`): los datos del formulario de prueba al abrir la corrida y,
         cuando el Brief guarda su ficha, el paso al Research. Mejor esfuerzo, como lo de arriba. */
      if (nombre === 'abrir_corrida' && typeof args.agente === 'string' && typeof corridaAbierta === 'string') {
        try {
          const test = await datosDelTest(inquilino, corridaAbierta, args.agente);
          if (test && r.ok) r = { ok: true, valor: { ...(r.valor as Record<string, unknown>), datos_del_test: test } };
        } catch (e) {
          console.error('[mcp] no se pudieron leer los datos del test', e);
        }
      }
      if (nombre === 'abrir_corrida' && typeof args.agente === 'string' && typeof corridaAbierta === 'string') {
        try {
          const suyo = await alAbrir(inquilino, args.agente, corridaAbierta, pedidoId, r.ok && (r.valor as { reutilizada?: unknown }).reutilizada === true);
          if (suyo && r.ok) r = { ok: true, valor: { ...(r.valor as Record<string, unknown>), ...suyo } };
        } catch (e) {
          console.error('[mcp] no se pudo tomar el pedido del agente', e);
        }
      }
      // Terminó el Estratega o el Funnel Builder: arranca el que sigue. Mejor esfuerzo; desde Actividad se puede reintentar.
      if (nombre === 'guardar_secciones' && r.ok && (r.valor as { terminado?: unknown } | null)?.terminado === true && typeof args.corrida_id === 'string') {
        try {
          if ((await encadenar(inquilino, args.corrida_id)) === 'fallo') console.error('[mcp] no se pudo arrancar al agente que sigue');
        } catch (e) {
          console.error('[mcp] no se pudo arrancar al agente que sigue', e);
        }
      }
      if (nombre === 'guardar_respuesta' && r.ok && (r.valor as { ok?: unknown } | null)?.ok === true && typeof args.corrida_id === 'string') {
        try {
          if ((await pasarAlResearch(inquilino, args.corrida_id)) === 'fallo') console.error('[mcp] el test no pudo disparar al Research');
        } catch (e) {
          console.error('[mcp] no se pudo pasar el test al Research', e);
        }
      }
    }
    const valor = (r.ok && typeof r.valor === 'object' && r.valor !== null ? r.valor : {}) as Record<string, unknown>;
    const corrida = [args.corrida_id, valor.corrida_id].find((x) => typeof x === 'string');
    anotadas.push({
      conexionId: inquilino.conexionId,
      herramienta: nombre,
      agente: typeof args.agente === 'string' ? args.agente : null,
      ok: r.ok,
      codigo: r.ok ? null : r.codigo,
      ms: performance.now() - inicio,
      bytes: r.ok ? JSON.stringify(r.valor ?? null).length : r.error.length,
      corridaId: typeof corrida === 'string' && /^[0-9a-f-]{36}$/i.test(corrida) ? corrida : null,
    });
    return r;
  };

  const respuesta = await procesarCuerpo(cuerpo, { inquilino, ejecutar });

  if (anotadas.length > 0) {
    try {
      await conIdentidad(async (db) => {
        for (const a of anotadas) await anotarLlamada(db, a);
      });
    } catch {
      // Anotar es de mejor esfuerzo: el agente ya tiene su respuesta, y perderla por el registro sería peor.
    }
  }

  const version = versionNegociada(peticion.headers.get('mcp-protocol-version'));
  if (respuesta === null) return sinCuerpoDelProtocolo(202);
  return respuestaDelProtocolo(respuesta, 200, { 'mcp-protocol-version': version });
}
