'use client';

/* El Fathom de la empresa (la 143, tanda F2 del nivel 2, 2026-12-17).
 *
 * Cada empresa de nivel 2 graba sus llamadas de venta con SU Fathom. Para que la llamada llegue al lead (y la lea el
 * Sales Coach), la empresa crea en Fathom un webhook hacia la dirección de abajo y pega aquí su secreto (`whsec_…`).
 * El título de sus llamadas de venta es «[nombre] - [sufijo]»: sin cargar el sufijo es «ARIA», que es lo que trae el
 * calendario del snapshot.
 *
 * La dirección sólo la ve quien carga credenciales: lleva la clave que deja pasar al webhook. El secreto nunca vuelve;
 * se ve sólo si está cargado. ARIA no ve este bloque: su Fathom está en Vercel.
 *
 * En pantalla la clave va tapada (2026-12-23): el panel se muestra en llamadas y demostraciones, y con ella cualquiera
 * puede llegar al webhook. «Copiar» copia la dirección entera; si el navegador no deja, se destapa para copiarla a mano.
 *
 * Con `cuentaId` es el de un CLIENTE (la 150, 2026-12-23): lo mismo, con la dirección de su cuenta y guardado en ella. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';

const ESTADOS = {
  activa: { clase: 'ok', texto: 'Conectado' },
  ausente: { clase: 'warn', texto: 'Falta conectar' },
  ilegible: { clase: 'crit', texto: 'Hay que volver a cargarlo' },
};

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No llegó la respuesta del servidor. Recarga la página para ver si se guardó.';
}

export default function FathomDeLaEmpresa({ fathom, puedeEditar, alGuardar, cuentaId = null, titulo = 'Fathom de la empresa' }) {
  const id = cuentaId ?? 'empresa';
  const [editando, setEditando] = useState(false);
  const [secreto, setSecreto] = useState('');
  const [sufijo, setSufijo] = useState(fathom.sufijo ?? '');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const [destapada, setDestapada] = useState(false);
  const campo = useRef(null);
  const reloj = useRef(null);
  useEffect(() => () => clearTimeout(reloj.current), []);

  const estado = ESTADOS[fathom.estado] ?? { clase: 'crit', texto: fathom.estado };

  const copiar = useCallback(async () => {
    let listo = false;
    try {
      await navigator.clipboard.writeText(fathom.direccion);
      listo = true;
    } catch {
      // Sin permiso para el portapapeles: se destapa y se selecciona la dirección, para copiarla con el teclado.
      setDestapada(true);
      requestAnimationFrame(() => campo.current?.select());
    }
    clearTimeout(reloj.current);
    setCopiado(listo);
    if (listo) reloj.current = setTimeout(() => setCopiado(false), 2000);
    else setAviso({ tipo: 'falta', texto: 'El navegador no dejó copiar. La dirección quedó seleccionada: cópiala con Ctrl+C (o Cmd+C).' });
  }, [fathom.direccion]);

  const guardar = useCallback(async () => {
    setAviso(null);
    const cuerpo = {};
    if (secreto.trim()) cuerpo.fathomSecreto = secreto.trim();
    const nuevoSufijo = sufijo.trim();
    if (nuevoSufijo !== (fathom.sufijo ?? '')) cuerpo.fathomSufijo = nuevoSufijo || null;
    if (Object.keys(cuerpo).length === 0) {
      setAviso({ tipo: 'falta', texto: 'No cambiaste nada.' });
      return;
    }
    setOcupado(true);
    const r =
      cuentaId === null
        ? await pedir('/api/admin/credenciales', { metodo: 'PUT', cuerpo })
        : await pedir('/api/panel-mcp/integracion', { metodo: 'PUT', cuerpo: { cuentaId, ...cuerpo } });
    setOcupado(false);
    if (r.tipo !== 'datos') {
      setAviso({ tipo: 'mal', texto: motivo(r) });
      return;
    }
    setSecreto('');
    setAviso({ tipo: 'bien', texto: 'Guardado.' });
    alGuardar();
  }, [alGuardar, cuentaId, fathom.sufijo, secreto, sufijo]);

  /* Ordenado (2026-12-21): qué hace, y debajo los tres pasos con su acción en el mismo paso (la dirección con «Copiar» en
     el 2, el secreto con su botón en el 3). */
  return (
    <div className="mcp-cuenta">
      <div className="mcp-cuenta-cabeza">
        <span className="mcp-cuenta-nombre">{titulo}</span>
        <span className={`chip ${estado.clase}`}>{estado.texto}</span>
      </div>
      <p className="aj-ayuda">
        Las llamadas de venta que grabes con Fathom llegan al lead y las lee el Sales Coach. Sólo cuentan las que se titulan{' '}
        <code className="mcp-codigo">{`[nombre del lead] - ${fathom.sufijo ?? 'ARIA'}`}</code>, el título que pone el calendario de
        GoHighLevel al agendar.
      </p>
      {puedeEditar && fathom.direccion ? (
        <ol className="mcp-pasos-fathom">
          <li>En Fathom (plan Team, como administrador): Settings → API Access → Webhooks → Add webhook.</li>
          <li>
            Pega esta dirección. En «Triggered for», las grabaciones compartidas con el equipo, y marca «Include transcript».
            <div className="mcp-copiable">
              <input
                id={`fathomDireccion-${id}`}
                aria-label="Dirección del webhook de Fathom"
                ref={campo}
                type="text"
                readOnly
                value={destapada ? fathom.direccion : fathom.direccion.replace(/(clave=).*$/, '$1••••••••')}
                onFocus={(e) => (destapada ? e.target.select() : undefined)}
              />
              <button type="button" className="fd-btn sec" onClick={() => void copiar()}>
                {copiado ? 'Copiada' : 'Copiar'}
              </button>
            </div>
          </li>
          <li>
            Copia el secreto que te da Fathom (empieza con whsec_) y pégalo aquí.
            {editando ? null : (
              <div className="mcp-copiable">
                <button type="button" className="fd-btn sec" onClick={() => setEditando(true)}>
                  {fathom.estado === 'activa' ? 'Cambiar el secreto o el sufijo' : 'Pegar el secreto'}
                </button>
              </div>
            )}
          </li>
        </ol>
      ) : null}
      {aviso ? (
        <div className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
          {aviso.texto}
        </div>
      ) : null}
      {puedeEditar && editando ? (
        <div className="mcp-editar">
          <div className="aj-fila">
            <div className="fd-campo">
              <label htmlFor={`fathomSecreto-${id}`}>Secreto del webhook</label>
              <input
                id={`fathomSecreto-${id}`}
                type="password"
                autoComplete="off"
                placeholder={fathom.estado === 'activa' ? 'Déjalo vacío para no cambiarlo' : 'whsec_…'}
                value={secreto}
                onChange={(e) => setSecreto(e.target.value)}
              />
            </div>
            <div className="fd-campo">
              <label htmlFor={`fathomSufijo-${id}`}>Sufijo del título</label>
              <input id={`fathomSufijo-${id}`} type="text" maxLength={40} placeholder="ARIA" value={sufijo} onChange={(e) => setSufijo(e.target.value)} />
            </div>
          </div>
          <div className="fd-acciones">
            <button type="button" className="fd-btn" disabled={ocupado} onClick={() => void guardar()}>
              {ocupado ? 'Guardando…' : 'Guardar'}
            </button>
            <button type="button" className="fd-btn sec" disabled={ocupado} onClick={() => setEditando(false)}>
              Cerrar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
