'use client';

/* El panel que configura el AVISO DEL CRM: la cabecera y las URLs, una por evento.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LAS URLs SALEN DEL CATÁLOGO, NUNCA DE UNA LISTA DE ACÁ
 *
 * El archivo equivalente de la plataforma anterior abre contando el defecto que esto evita: los
 * nombres de evento vivían en DOS listas —el tipo y el array— y el panel necesitaba una TERCERA para
 * mostrar las URLs. Tres listas del mismo hecho divergen en silencio, y los dos síntomas son
 * indistinguibles de «el webhook no funciona»:
 *
 *   · un evento en el `switch` y no en el panel → la URL nunca se configura;
 *   · un evento en el panel y no en el `switch` → la URL responde 200 y no hace nada.
 *
 * Así que este componente importa `EVENTOS_DEL_AVISO` y no escribe un solo nombre de evento. Una
 * prueba de forma exige que no haya ninguna cadena literal de evento acá.
 *
 * ── Y NO SE OFRECE LA URL BASE, SIN `?evento=` ──────────────────────────────
 *
 * Es el único error silencioso que la referencia documentó de su propio panel: pegar la URL sin el
 * parámetro hace que GoHighLevel entregue, que nosotros respondamos 200, y que el aviso quede sin
 * interpretar **para siempre**. No hay error, no hay reintento, y la pantalla no dibuja nada.
 *
 * Por eso cada fila de abajo tiene su URL completa y no hay ningún «la base es ésta, agregale el
 * evento».
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL SECRETO SE MUESTRA UNA VEZ, Y SE MUESTRA LA CABECERA COMPLETA
 *
 * No es un campo de formulario: lo genera el servidor con 32 bytes al azar. La razón está en la
 * referencia y es corta — *«un campo que se puede dejar vacío se deja vacío»*, y una empresa sin
 * secreto no puede recibir avisos.
 *
 * Y lo que se muestra es la cabecera ARMADA (`<pimienta>.<secreto>`), no las dos mitades por
 * separado: la pimienta vive en una variable de entorno del servidor, así que pedirle a alguien que
 * la busque y la pegue con el secreto sería mandarlo a copiar un secreto por tres lugares. Acá se
 * copia una sola cosa.
 *
 * Después de recargar la pantalla ya no está — solo queda «configurado». Rotar invalida el anterior
 * en el acto. */

import { useCallback, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { EVENTOS_DEL_AVISO, urlDelEvento } from '../../lib/ghl/avisos.ts';

/**
 * La base de las URLs.
 *
 * Del navegador y no de una variable del servidor, y no es pereza: es el dominio por el que quien
 * está mirando llegó hasta acá, o sea el que de verdad funciona. Una variable podría decir un dominio
 * que no resuelve, y el síntoma sería un workflow configurado contra una URL que nunca entrega.
 */
function baseDeLaAplicacion() {
  return typeof window === 'undefined' ? '' : window.location.origin;
}

/* `ruta`: dónde se genera el secreto. La de la empresa por omisión; la conexión de un cliente (el nivel 3) pasa la
   suya, y su secreto es de ese cliente. `alMostrarCabecera`: avisa que hay una cabecera a la vista, que no se vuelve a
   mostrar, para que quien monta esto dentro de una ventana no la deje cerrar con un Escape (`cerrablePorFuera`). */
export default function AvisoDelCrm({ configurado, alGenerar, alMostrarCabecera, ruta = '/api/admin/credenciales' }) {
  const [cabecera, setCabecera] = useState(null);
  const [pimientaFalta, setPimientaFalta] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [copiado, setCopiado] = useState(null);
  /* Solo cuando YA hay un secreto configurado. Ver el botón de abajo. */
  const [confirmandoRotacion, setConfirmandoRotacion] = useState(false);

  const generar = useCallback(async () => {
    setConfirmandoRotacion(false);
    setGenerando(true);
    setAviso(null);
    const r = await pedir(ruta, { metodo: 'POST' });
    setGenerando(false);

    /* Las tres ramas sin colapsar (`ADR-0305`). Un rechazo por permiso no es «no se pudo»: con una
       sola rama, alguien sin `credenciales.editar` leería «probá de nuevo» para siempre. */
    if (r.tipo === 'sin_respuesta') {
      setAviso('No se pudo contactar al servidor. El secreto anterior sigue valiendo.');
      return;
    }
    if (r.tipo === 'rechazado') {
      setAviso(r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`);
      return;
    }
    setCabecera(r.datos.avisoCabecera ?? null);
    if (r.datos.avisoCabecera) alMostrarCabecera?.(true);
    setPimientaFalta(r.datos.avisoPimientaConfigurada === false);
    // Se recarga el estado de la pantalla: `avisoSecretoConfigurado` pasó a `true`, y quien rotó
    // tiene que ver que quedó.
    alGenerar?.();
  }, [alGenerar, alMostrarCabecera, ruta]);

  const copiar = useCallback(async (texto, cual) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(cual);
      // Se limpia solo: un «copiado» que se queda para siempre deja de significar algo.
      setTimeout(() => setCopiado((c) => (c === cual ? null : c)), 2000);
    } catch {
      // Sin portapapeles —contexto no seguro, permiso denegado— el texto está a la vista igual, así
      // que no se inventa un error: se dice que hay que copiarlo a mano.
      setAviso('El navegador no dejó copiar. El texto está acá arriba: selecciónalo y cópialo.');
    }
  }, []);

  const base = baseDeLaAplicacion();

  /* Plegado (2026-12-19): cerrado sólo se ve el título y si hay secreto; las URLs y la cabecera aparecen al abrirlo.
     Un <details> cerrado NO desmonta lo de adentro, así que una cabecera recién generada sigue en el estado. */
  return (
    <details className="pr-box aviso-plegable">
      <summary className="dw-sec-t">
        El aviso del CRM
        <span className="r">
          {configurado ? (
            <span className="tagx ag">secreto configurado</span>
          ) : (
            <span className="tagx nu">opcional · sin configurar</span>
          )}
        </span>
      </summary>

      <p className="aj-intro">
        Con esto, un mensaje que entra en GoHighLevel aparece acá en <b>segundos</b> en vez de esperar
        el próximo ciclo de diez minutos. No reemplaza al ciclo: lo complementa — el aviso trae rápido
        y el ciclo recoge lo que el aviso no pudo entregar.
      </p>
      <p className="aj-intro">
        El aviso de <b>contactos</b> (el workflow «ghl → supabase» del snapshot) <b>no necesita esto</b>: entra con
        la cabecera compartida y la plataforma reconoce la subcuenta. Este secreto es sólo para los demás avisos:
        mensajes, citas y oportunidades.
      </p>

      {/* ── PASO 1 · LA CABECERA ─────────────────────────────────────────── */}
      <div className="fd-campo">
        <label htmlFor="aviso-cabecera">1 · La cabecera, para pegar en cada workflow</label>
        {cabecera ? (
          <>
            <textarea id="aviso-cabecera" rows={2} readOnly value={cabecera} />
            <div className="aj-fila">
              <button type="button" className="fd-btn" onClick={() => void copiar(cabecera, 'cabecera')}>
                {copiado === 'cabecera' ? 'Copiado ✓' : 'Copiar la cabecera'}
              </button>
            </div>
            {/* SE MUESTRA UNA SOLA VEZ, y hay que decirlo ANTES de que la persona cierre la
                pantalla. Un aviso después de perderlo no sirve de nada. */}
            <div className="fd-aviso falta">
              <i>◍</i>
              <span>
                Cópiala ahora: <b>no se vuelve a mostrar</b>. Si la pierdes, generas otra — y la
                anterior deja de funcionar en el momento, así que hay que actualizar los workflows.
              </span>
            </div>
            {pimientaFalta ? (
              <div className="fd-aviso mal">
                <i>⚠</i>
                <span>
                  Falta la variable <code>AVISO_PIMIENTA</code> en el servidor, así que esta cabecera
                  NO va a funcionar todavía. El valor que dice <code>FALTA_LA_PIMIENTA</code> es el
                  hueco.
                </span>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <span className="aj-ayuda">
              {configurado
                ? 'Ya hay un secreto configurado, y no se puede volver a mostrar. Si lo perdiste, genera otro: el anterior deja de funcionar en el momento.'
                : 'Todavía no hay secreto: los avisos de mensajes, citas y oportunidades reciben un rechazo. El de contactos entra igual.'}
            </span>
            {/* ── ROTAR PIDE CONFIRMACIÓN; LA PRIMERA VEZ NO ────────────────────
                Generar cuando no hay nada no destruye nada: un clic y listo. Generar cuando YA hay
                un secreto configurado corta todas las entregas de GoHighLevel en el acto y no se
                puede deshacer, porque del anterior solo queda el hash.

                El texto de ayuda ya lo decía, y no alcanzó: un cartel al lado de un botón no frena
                un clic. Las dos ramas son distintas porque las consecuencias son distintas. */}
            {configurado && !confirmandoRotacion ? (
              <div className="aj-fila">
                <button type="button" className="fd-btn sec" onClick={() => setConfirmandoRotacion(true)}>
                  Generar otra cabecera
                </button>
              </div>
            ) : null}

            {configurado && confirmandoRotacion ? (
              <>
                <div className="fd-aviso mal" role="alert">
                  <i>⚠</i>
                  <span>
                    La cabecera actual va a dejar de funcionar <b>en el momento</b>, y GoHighLevel va
                    a empezar a recibir un rechazo en cada entrega hasta que pegues la nueva en los
                    workflows. Del secreto anterior solo queda su hash: no se puede recuperar.
                  </span>
                </div>
                <div className="aj-fila">
                  <button type="button" className="fd-btn" disabled={generando} onClick={() => void generar()}>
                    {generando ? 'Generando…' : 'Sí, generar una nueva'}
                  </button>
                  <button
                    type="button"
                    className="fd-btn sec"
                    disabled={generando}
                    onClick={() => setConfirmandoRotacion(false)}
                  >
                    Cancelar
                  </button>
                </div>
              </>
            ) : null}

            {configurado ? null : (
              <div className="aj-fila">
                <button type="button" className="fd-btn" disabled={generando} onClick={() => void generar()}>
                  {generando ? 'Generando…' : 'Generar la cabecera'}
                </button>
              </div>
            )}
          </>
        )}
        <span className="aj-ayuda">
          En GoHighLevel va en <b>Encabezados</b>, con el nombre <code>X-Webhook-Secret</code>.
        </span>
      </div>

      {aviso ? (
        <div className="fd-aviso mal" role="alert">
          <i>⚠</i>
          <span>{aviso}</span>
        </div>
      ) : null}

      {/* ── PASO 2 · LAS URLs, UNA POR EVENTO ─────────────────────────────── */}
      <div className="fd-campo">
        <label htmlFor="aviso-urls">2 · Una URL por workflow</label>
        <span className="aj-ayuda" id="aviso-urls">
          Cada workflow de GoHighLevel usa <b>su propia URL</b>. El método es <code>POST</code>. No
          hay una URL «general»: sin el <code>?evento=</code> del final, el aviso llega y no se
          interpreta — y eso no da ningún error.
        </span>
        <div className="kv-box">
          {EVENTOS_DEL_AVISO.map((e) => {
            const url = urlDelEvento(base, e.evento);
            return (
              <div className="kv" key={e.evento}>
                <span>
                  {e.titulo}
                  <br />
                  <small style={{ color: 'var(--txt-faint)' }}>{e.descripcion}</small>
                </span>
                <b>
                  <code style={{ wordBreak: 'break-all', fontSize: '11px' }}>{url}</code>
                  <br />
                  <button
                    type="button"
                    className="fd-btn sec"
                    style={{ marginTop: '6px' }}
                    onClick={() => void copiar(url, e.evento)}
                  >
                    {copiado === e.evento ? 'Copiada ✓' : 'Copiar'}
                  </button>
                  {/* Con un parámetro fijo (la etapa o la Salida de la oportunidad), una URL por clave: es la que va
                      en cada rama del workflow, y gana sobre lo que diga el cuerpo. También salen del catálogo. */}
                  {e.parametro ? (
                    <details style={{ marginTop: '6px' }}>
                      <summary>Con la {e.parametro.nombre} fija en la URL</summary>
                      {e.parametro.valores.map((v) => {
                        const fija = urlDelEvento(base, e.evento, { nombre: e.parametro.nombre, clave: v.clave });
                        const cual = `${e.evento}:${v.clave}`;
                        return (
                          <div key={v.clave} style={{ marginTop: '6px' }}>
                            <small style={{ color: 'var(--txt-faint)' }}>{v.nombre}</small>
                            <br />
                            <code style={{ wordBreak: 'break-all', fontSize: '11px' }}>{fija}</code>
                            <br />
                            <button type="button" className="fd-btn sec" onClick={() => void copiar(fija, cual)}>
                              {copiado === cual ? 'Copiada ✓' : 'Copiar'}
                            </button>
                          </div>
                        );
                      })}
                    </details>
                  ) : null}
                </b>
              </div>
            );
          })}
        </div>
      </div>

      <p className="aj-ayuda">
        El más importante es el primero. Con ese solo, un mensaje del cliente entra en segundos; los
        demás mantienen al día el territorio y las citas, y los de la oportunidad registran la etapa del Pipeline
        Maestro y su Salida con su hora.
      </p>
    </details>
  );
}
