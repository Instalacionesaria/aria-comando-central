'use client';

/* Fathom y Apify, las dos herramientas que la empresa conecta por su cuenta (panel de ARIA MCP, 2026-12-21).
 *
 * Fathom estaba dentro de la tarjeta de la integración, mezclado con las cuentas y «Agregar cuenta». Aquí va solo, y
 * debajo Apify: los agentes que lo llevan (los del cascarón con la app «Apify») y el enlace a Apify para crear o abrir
 * la cuenta de la empresa. Apify no se puede comprobar desde aquí: se configura dentro de cada agente en GoHighLevel.
 *
 * ARIA no ve Fathom (el suyo está en Vercel; la ruta devuelve `fathom: null`), pero sí Apify. En el panel de un cliente
 * (el nivel 3, la 150) va el Fathom de su cuenta. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { AGENTES_DEL_CASCARON } from '../../lib/mcp/cascaron.ts';
import FathomDeLaEmpresa from './FathomDeLaEmpresa.jsx';

/** La página de Apify: ahí la empresa crea su cuenta (o entra a la que tiene) para conectarla en sus agentes. */
export const ENLACE_DE_APIFY = 'https://apify.com/';

/** Los agentes que llevan Apify, en el orden del flujo: salen del cascarón, así no se desalinean. */
export const AGENTES_CON_APIFY = AGENTES_DEL_CASCARON.filter((a) => a.apps.includes('Apify'));

function motivo(r) {
  if (r.tipo === 'rechazado') return r.detalle ?? `El servidor respondió ${r.estado} · ${r.codigo}.`;
  return 'No se pudo contactar al servidor.';
}

function nombreCorto(agente) {
  return agente.nombreEnGhl.replace(/^MCP · /, '');
}

function Apify() {
  const nombres = AGENTES_CON_APIFY.map(nombreCorto);
  const lista = nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}` : nombres.join('');

  return (
    <div className="mcp-cuenta">
      <div className="mcp-cuenta-cabeza">
        <span className="mcp-cuenta-nombre">Apify</span>
        <span className="chip warn">Se revisa en GoHighLevel</span>
      </div>
      <p className="aj-ayuda">
        {lista} lo necesitan para investigar lo público del lead (su web, su Instagram, sus reseñas). Sin Apify esos agentes
        corren, pero no pueden investigar. Se conecta con la cuenta de Apify de tu empresa: las ejecuciones se cobran ahí.
      </p>
      <ol className="mcp-pasos-fathom">
        <li>
          Crea la cuenta de Apify de tu empresa, o entra a la que ya tienes:{' '}
          <a className="mcp-enlace" href={ENLACE_DE_APIFY} target="_blank" rel="noopener noreferrer">
            {ENLACE_DE_APIFY}
          </a>
        </li>
        <li>En GoHighLevel, abre {nombres.length > 1 ? 'cada uno de esos agentes' : 'ese agente'} y conecta la app de Apify con esa cuenta.</li>
      </ol>
    </div>
  );
}

export default function HerramientasDeLosAgentes({ alLeer }) {
  const [datos, setDatos] = useState(null);
  const [causa, setCausa] = useState(null);

  const leer = useCallback(async () => {
    const r = await pedir('/api/panel-mcp/integracion');
    if (r.tipo === 'datos') {
      setDatos(r.datos);
      setCausa(null);
      alLeer?.(r.datos);
    } else setCausa(motivo(r));
  }, [alLeer]);

  useEffect(() => {
    void leer();
  }, [leer]);

  return (
    <div className="card mcp-tarjeta">
      <div className="card-body aj-cuerpo">
        {causa ? (
          <div className="fd-aviso mal" role="alert">
            {causa}
          </div>
        ) : null}
        {datos?.fathom ? <FathomDeLaEmpresa fathom={datos.fathom} puedeEditar={datos.puedeEditar} alGuardar={() => void leer()} /> : null}
        {(datos?.fathomDeClientes ?? []).map((f) => (
          <FathomDeLaEmpresa
            key={f.cuentaId}
            fathom={f}
            cuentaId={f.cuentaId}
            titulo={datos.fathomDeClientes.length > 1 ? `Fathom · ${f.nombre}` : 'Fathom'}
            puedeEditar={f.direccion !== null}
            alGuardar={() => void leer()}
          />
        ))}
        <Apify />
      </div>
    </div>
  );
}
