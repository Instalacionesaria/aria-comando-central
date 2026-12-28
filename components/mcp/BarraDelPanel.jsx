'use client';

/* La barra de la izquierda del panel (F0; compartida desde la tanda G del nivel 2, 2026-12-18): el logotipo, el selector
 * de empresa (sólo la plataforma), los clientes de la empresa (ARIA y la empresa, 2026-12-23), las pestañas y el menú de la cuenta. La usan `/mcp` (`PanelMcp.jsx`) y `/welcome`
 * (`components/welcome/Welcome.jsx`).
 *
 * Las pestañas, en este orden:
 *   · «ARIA MCP», si la sesión tiene la sección `mcp`;
 *   · «Form cliente» (2026-12-28), debajo: ARIA y la administración de cada empresa. El cliente final no, ni quien entró a
 *     mirarlo: el formulario es de la empresa que vendió;
 *   · «Welcome», debajo, sólo si la sesión tiene un Welcome, suyo o de a quien entró para mirarlo (`tieneWelcome`: el
 *     vínculo del comprador, decidido en el servidor). Nadie más la ve.
 *
 * La pestaña de la página abierta es un botón marcado (`aria-current`); las otras, enlaces: cambiar de página es una
 * navegación completa, y el proxy y la guarda vuelven a mirar la sesión. */

import MenuDeUsuario from '../MenuDeUsuario.jsx';
import SelectorDeEmpresa from '../SelectorDeEmpresa.jsx';
import ClienteEnLaBarra from './ClienteEnLaBarra.jsx';
import { entrarAlCliente } from '../../lib/panelMcp/entrar.ts';
import { esElPanelDeUnCliente } from '../../lib/foco.ts';

/** Las pestañas que ve la sesión, en orden. En `/mcp`, la suya siempre (como antes de la tanda G). */
export function pestanasDeLaBarra(sesion, actual) {
  const lista = [];
  if (actual === 'mcp' || (sesion?.secciones ?? []).some((s) => s.clave === 'mcp')) {
    lista.push({ clave: 'mcp', nombre: 'ARIA MCP', camino: '/mcp', icono: 'M5 12h4M15 12h4M9 8v8M15 8v8M9 12h6' });
  }
  if (lista.length > 0 && sesion?.cuentas && !esElPanelDeUnCliente(sesion.cuentas)) {
    lista.push({ clave: 'form-cliente', nombre: 'Form cliente', camino: '/form-cliente', icono: 'M4 6h16v12H4zM4 10h16M8 14h4' });
  }
  if (sesion?.tieneWelcome === true) {
    lista.push({ clave: 'welcome', nombre: 'Welcome', camino: '/welcome', icono: 'M5 5h14v14H5zM9 10h6M9 14h4' });
  }
  return lista;
}

export default function BarraDelPanel({ sesion, actual }) {
  const esDeLaPlataforma = sesion?.puedeCambiarDeEmpresa === true;
  const pestanas = pestanasDeLaBarra(sesion, actual);
  return (
    <nav className="nav mcp-nav" aria-label="Principal">
      <div className="nb-cabeza">
        <img className="nb-logo" src="/brand/assets/logos/aria-wordmark-dark.svg" alt="ARIA" />
      </div>
      {esDeLaPlataforma ? (
        <div className="mcp-empresa">
          <SelectorDeEmpresa sesion={sesion} alEntrarAlCliente={entrarAlCliente} />
        </div>
      ) : null}
      <ClienteEnLaBarra sesion={sesion} />
      <div className="mcp-pestanas">
        <span className="nb-rotulo">PANEL</span>
        {pestanas.map((p) => {
          const icono = (
            <svg className="nb-ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d={p.icono} />
            </svg>
          );
          return p.clave === actual ? (
            <button key={p.clave} type="button" className="nb-cabecera abierta mcp-pestana" aria-current="page">
              {icono}
              <span className="n">{p.nombre}</span>
            </button>
          ) : (
            <a key={p.clave} className="nb-cabecera mcp-pestana" href={p.camino}>
              {icono}
              <span className="n">{p.nombre}</span>
            </a>
          );
        })}
      </div>
      <div className="nav-foot">
        <MenuDeUsuario sesion={sesion} engranaje={[]} alIrALaSeccion={() => {}} />
      </div>
    </nav>
  );
}
