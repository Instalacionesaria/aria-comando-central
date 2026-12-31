'use client';

/* El Welcome del comprador (tanda G del nivel 2, 2026-12-18): la página `/welcome`, dentro del armazón del panel. A la
 * izquierda el menú del panel (`Armazon.jsx`), con Estrategia › Brief marcado; a la derecha el formulario de las 51
 * preguntas (`FormularioDeOnboarding.jsx`), que pide todo a `/api/welcome`.
 *
 * Es la del cliente final y, desde el 2026-12-26, la de la empresa que le compró a ARIA (la abre quien la administra).
 * También la abren ARIA y la empresa cuando entran a un cliente (2026-12-23), y ARIA cuando entra a una empresa que le
 * compró: lo ven sin poder editarlo. Si no hay Welcome que mostrar (acaban de cambiar de empresa desde acá), van a su
 * panel. */

import { useEffect } from 'react';
import { useSesion } from '../../app/sesion-contexto.tsx';
import { clienteQueSeMira } from '../../lib/foco.ts';
import Armazon from '../mcp/Armazon.jsx';
import FormularioDeOnboarding from '../onboarding/FormularioDeOnboarding.jsx';

/** Su lugar en el menú. */
const DONDE = { area: 'estrategia', elemento: 'brief', pestana: null };

export default function Welcome() {
  const sesion = useSesion();
  const cliente = sesion?.cuentas ? clienteQueSeMira(sesion.cuentas) : null;
  // Al cliente final sin vínculo no se lo manda al panel: el formulario le explica cómo se abre su Welcome.
  const sinWelcome = Boolean(sesion) && sesion.cuentas?.limitado !== true && sesion.tieneWelcome !== true;
  // ARIA dentro de una empresa que le compró: a quién mira es a la empresa.
  const empresa = !cliente && sesion?.puedeCambiarDeEmpresa === true && sesion.organizacion?.esPrincipal !== true ? sesion.organizacion?.nombre : null;
  useEffect(() => {
    // Un literal, y navegación completa: el proxy vuelve a mirar la sesión.
    if (sinWelcome) window.location.replace('/mcp');
  }, [sinWelcome]);
  if (sinWelcome) {
    return (
      <main className="guardia">
        <div className="guardia-caja">
          <p className="guardia-sub">Abriendo tu panel…</p>
        </div>
      </main>
    );
  }
  return (
    <Armazon sesion={sesion} destino={DONDE} titulo="obTitulo" clase="ob-en-panel">
      <FormularioDeOnboarding cliente={cliente?.nombre ?? empresa ?? null} reabreEn={empresa ? 'ARIA' : 'la empresa'} />
    </Armazon>
  );
}
