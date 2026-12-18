'use client';

/* El Fathom de la empresa (la 143, tanda F2 del nivel 2, 2026-12-17).
 *
 * Cada empresa de nivel 2 graba sus llamadas de venta con SU Fathom. Para que la llamada llegue al lead (y la lea el
 * Sales Coach), la empresa crea en Fathom un webhook hacia la dirección de abajo y pega aquí su secreto (`whsec_…`).
 * El título de sus llamadas de venta es «[nombre] - [sufijo]»: sin cargar el sufijo es «ARIA», que es lo que trae el
 * calendario del snapshot.
 *
 * La dirección sólo la ve quien carga credenciales: lleva la clave que deja pasar al webhook. El secreto nunca vuelve;
 * se ve sólo si está cargado. ARIA no ve este bloque: su Fathom está en Vercel. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';

const ESTADOS = {
  activa: { clase: 'ok', texto: 'Conectado' },
  ausente: { clase: 'warn', texto: 'Falta conectar' },
  ilegible: { clase: 'crit', texto: 'Hay que volver a cargarlo' },
};

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No se pudo contactar al servidor. No se guardó nada.';
}

export default function FathomDeLaEmpresa({ fathom, puedeEditar, alGuardar }) {
  const [editando, setEditando] = useState(false);
  const [secreto, setSecreto] = useState('');
  const [sufijo, setSufijo] = useState(fathom.sufijo ?? '');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [copiado, setCopiado] = useState(false);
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
      // Sin permiso para el portapapeles: se selecciona la dirección para copiarla con el teclado.
      campo.current?.select();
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
    const r = await pedir('/api/admin/credenciales', { metodo: 'PUT', cuerpo });
    setOcupado(false);
    if (r.tipo !== 'datos') {
      setAviso({ tipo: 'mal', texto: motivo(r) });
      return;
    }
    setSecreto('');
    setAviso({ tipo: 'bien', texto: 'Guardado.' });
    alGuardar();
  }, [alGuardar, fathom.sufijo, secreto, sufijo]);

  return (
    <div className="mcp-cuenta">
      <div className="mcp-cuenta-cabeza">
        <span className="mcp-cuenta-nombre">Fathom de la empresa</span>
        <span className={`chip ${estado.clase}`}>{estado.texto}</span>
      </div>
      <dl className="mcp-datos">
        <dt>Título de venta</dt>
        <dd>{`[nombre del lead] - ${fathom.sufijo ?? 'ARIA'}`}</dd>
      </dl>
      <p className="aj-ayuda">
        Las llamadas de venta que grabes con Fathom llegan al lead y las lee el Sales Coach. Sólo cuentan las que tienen ese
        título (el que pone el calendario de GoHighLevel al agendar).
      </p>
      {puedeEditar && fathom.direccion ? (
        <>
          <div className="fd-campo">
            <label htmlFor="fathomDireccion">Dirección del webhook</label>
            <div className="aj-fila">
              <input id="fathomDireccion" ref={campo} type="text" readOnly value={fathom.direccion} onFocus={(e) => e.target.select()} />
              <button type="button" className="fd-btn sec" onClick={() => void copiar()}>
                {copiado ? 'Copiada' : 'Copiar'}
              </button>
            </div>
          </div>
          <ol className="aj-ayuda mcp-pasos-fathom">
            <li>En Fathom (plan Team, como administrador): Settings → API Access → Webhooks → Add webhook.</li>
            <li>Pega la dirección de arriba. En «Triggered for», las grabaciones compartidas con el equipo, y marca «Include transcript».</li>
            <li>Copia el secreto que te da Fathom (empieza con whsec_) y pégalo aquí con «Editar».</li>
          </ol>
        </>
      ) : null}
      {aviso ? (
        <div className={`fd-aviso ${aviso.tipo}`} role={aviso.tipo === 'mal' ? 'alert' : 'status'}>
          {aviso.texto}
        </div>
      ) : null}
      {puedeEditar ? (
        editando ? (
          <div className="mcp-editar">
            <div className="aj-fila">
              <div className="fd-campo">
                <label htmlFor="fathomSecreto">Secreto del webhook</label>
                <input
                  id="fathomSecreto"
                  type="password"
                  autoComplete="off"
                  placeholder={fathom.estado === 'activa' ? 'Déjalo vacío para no cambiarlo' : 'whsec_…'}
                  value={secreto}
                  onChange={(e) => setSecreto(e.target.value)}
                />
              </div>
              <div className="fd-campo">
                <label htmlFor="fathomSufijo">Sufijo del título</label>
                <input id="fathomSufijo" type="text" maxLength={40} placeholder="ARIA" value={sufijo} onChange={(e) => setSufijo(e.target.value)} />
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
        ) : (
          <div className="aj-fila">
            <button type="button" className="fd-btn sec" onClick={() => setEditando(true)}>
              Editar
            </button>
          </div>
        )
      ) : null}
    </div>
  );
}
