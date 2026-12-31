'use client';

/* El armazón del panel (rediseño por áreas, 2026-12-30): la barra con las áreas, la columna con lo del área elegida, la franja
 * de «estás en la cuenta de» y el contenido. Lo usan `/mcp` (`PanelMcp.jsx`), `/welcome` y `/form-cliente`.
 *
 * Todo elemento del menú es un enlace común a `/mcp#área/elemento` (`lib/panelMcp/menu.ts`): dentro de `/mcp` sólo cambia el
 * `#`, desde otra página es una navegación completa, y abrirlo en otra pestaña o volver atrás funciona como en cualquier sitio.
 *
 * En el teléfono las áreas van en una barra fija abajo, y lo del área, en un desplegable arriba del contenido
 * (`app/mcp.css`): es la MISMA lista, no una copia. */

import { useEffect, useRef, useState } from 'react';
import { administraLasSuyas, clienteQueSeMira } from '../../lib/foco.ts';
import { entrarAlCliente, volverALaEmpresa, volverALaPropia } from '../../lib/panelMcp/entrar.ts';
import { ajustesDelPanel, direccionDe, menuDelPanel } from '../../lib/panelMcp/menu.ts';
import MenuDeUsuario from '../MenuDeUsuario.jsx';
import SelectorDeEmpresa from '../SelectorDeEmpresa.jsx';
import ClienteEnLaBarra from './ClienteEnLaBarra.jsx';
import IconoDelMenu from './IconoDelMenu.jsx';
import MascotaDelAgente from './MascotaDelAgente.jsx';
import { usarEnlaces } from './usarEnlaces.js';

/** La dirección de un elemento, desde cualquier página del panel. */
function caminoDe(area, elemento) {
  return elemento.pagina ?? `/mcp${direccionDe({ area, elemento: elemento.clave })}`;
}

/** De quién es el panel, cuando no hay un selector que lo diga: la cuenta del cliente final o la empresa. */
function duenoDelPanel(sesion) {
  const c = sesion?.cuentas;
  if (c && administraLasSuyas(c) && c.visibles.length === 1) return c.visibles[0].nombre;
  return sesion?.organizacion?.nombre ?? '';
}

/** `destino`: el elemento abierto. `aviso`: hay algo nuevo en Ajustes. `titulo`: el id del título de la página. */
export default function Armazon({ sesion, destino, aviso = false, titulo, clase = '', children }) {
  const areas = menuDelPanel(sesion);
  const ajustes = ajustesDelPanel(sesion);
  const enlaces = usarEnlaces(sesion, ajustes.length > 0);
  const area = areas.find((a) => a.clave === destino?.area) ?? null;
  // Todavía no terminó su Welcome (159): arriba, el logotipo y su cuenta; nada que abrir.
  const sinMenu = areas.length === 0 && ajustes.length === 0;
  const donde = destino ? direccionDe(destino) : '';

  // Otra sección empieza desde arriba.
  const contenido = useRef(null);
  useEffect(() => {
    contenido.current?.scrollTo(0, 0);
  }, [donde]);

  return (
    <div className={area ? 'mcp-app con-columna' : sinMenu ? 'mcp-app sin-menu' : 'mcp-app'}>
      <nav className="nav mcp-nav" aria-label="Principal">
        <div className="nb-cabeza">
          <img className="nb-logo" src="/brand/assets/logos/aria-wordmark-dark.svg" alt="ARIA" />
        </div>
        <div className="mcp-cuentas">
          {sesion?.puedeCambiarDeEmpresa === true ? (
            <div className="mcp-empresa">
              <SelectorDeEmpresa sesion={sesion} alEntrarAlCliente={entrarAlCliente} />
            </div>
          ) : (
            <span className="mcp-dueno">{duenoDelPanel(sesion)}</span>
          )}
          <ClienteEnLaBarra sesion={sesion} />
        </div>
        {areas.length > 0 ? (
          <ul className="mcp-areas">
            {areas.map((a) => (
              <li key={a.clave}>
                <a className="mcp-area" href={caminoDe(a.clave, a.elementos[0])} aria-current={a === area ? 'true' : undefined}>
                  <IconoDelMenu cual={a.clave} />
                  <span>{a.nombre}</span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="nav-foot">
          {enlaces.length > 0 ? (
            <div className="mcp-afuera">
              {enlaces.map((e) => (
                <a key={e.clave} className="mcp-area" href={e.href} {...(e.afuera ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                  <IconoDelMenu cual={e.clave} />
                  <span>{e.nombre}</span>
                  {e.afuera ? <IconoDelMenu cual="afuera" className="nb-ico mcp-sale" /> : null}
                </a>
              ))}
            </div>
          ) : null}
          <MenuDeUsuario
            sesion={sesion}
            abreConElNombre
            conAviso={aviso}
            engranaje={ajustes.map((e) => ({ seccion: e.clave, nombre: e.nombre, camino: caminoDe('ajustes', e) }))}
            enlaces={enlaces}
          />
        </div>
      </nav>

      {area ? <ColumnaDelArea area={area} elemento={destino.elemento} donde={donde} /> : null}

      <main className={`mcp-main ${clase}`} aria-labelledby={titulo} ref={contenido}>
        <FranjaDeLaCuenta sesion={sesion} />
        {children}
      </main>
    </div>
  );
}

/* Lo del área elegida. En el teléfono es un botón con lo que está abierto, que despliega la lista. */
function ColumnaDelArea({ area, elemento, donde }) {
  const [abierta, setAbierta] = useState(false);
  useEffect(() => setAbierta(false), [donde]);
  const actual = area.elementos.find((e) => e.clave === elemento);
  return (
    <nav className={abierta ? 'mcp-columna abierta' : 'mcp-columna'} aria-label={area.nombre}>
      <div className="mcp-columna-cabeza">
        <p className="mcp-columna-titulo">{area.nombre}</p>
        <p className="mcp-columna-bajada">{area.bajada}</p>
      </div>
      <button type="button" className="mcp-columna-boton" aria-expanded={abierta} aria-controls="mcpElementos" onClick={() => setAbierta((v) => !v)}>
        <span className="para-lectores">{area.nombre}: </span>
        {actual?.nombre ?? area.nombre}
        <IconoDelMenu cual="baja" />
      </button>
      <ul className="mcp-elementos" id="mcpElementos">
        {area.elementos.map((e) => (
          <li key={e.clave}>
            <a className="mcp-elemento" href={caminoDe(area.clave, e)} aria-current={e.clave === elemento ? 'page' : undefined} onClick={() => setAbierta(false)}>
              {e.figura === 'agente' || e.figura === 'conversa' ? (
                <MascotaDelAgente area={area.clave} conversa={e.figura === 'conversa'} />
              ) : (
                <span className="mcp-elemento-icono">
                  <IconoDelMenu cual={e.figura ?? 'formulario'} />
                </span>
              )}
              <span className="mcp-elemento-texto">
                <span className="mcp-elemento-nombre">{e.nombre}</span>
                <span className="mcp-elemento-bajada">{e.bajada}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* En qué cuenta ajena se está, y la salida: siempre a la vista, porque un estado sin salida es un defecto
   (`SelectorDeEmpresa.jsx`). Un cliente gana sobre su empresa: es donde se está. */
function FranjaDeLaCuenta({ sesion }) {
  const [yendo, setYendo] = useState(false);
  const [causa, setCausa] = useState(null);
  const cliente = sesion?.cuentas ? clienteQueSeMira(sesion.cuentas) : null;
  const empresa = sesion?.organizacion?.nombre ?? 'la empresa';
  const deOtra = sesion?.mirandoOtraOrganizacion === true;
  if (!cliente && !deOtra) return null;
  const volver = async () => {
    setYendo(true);
    setCausa(null);
    // Si salió bien, la página ya está navegando: el botón sigue ocupado hasta que se va.
    const error = await (cliente ? volverALaEmpresa() : volverALaPropia());
    if (error) {
      setYendo(false);
      setCausa(error);
    }
  };
  return (
    <div className="mcp-franja">
      <p>
        Estás en la cuenta de <b>{cliente?.nombre ?? empresa}</b>
        {cliente && deOtra ? `, cliente de ${empresa}` : ''}
      </p>
      <button type="button" className="mcp-volver" disabled={yendo} onClick={() => void volver()}>
        ← Volver a {cliente ? empresa : 'mi organización'}
      </button>
      {causa ? (
        <p className="mcp-cliente-causa" role="alert">
          {causa}
        </p>
      ) : null}
    </div>
  );
}
