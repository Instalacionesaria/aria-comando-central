'use client';

/* El panel de ARIA MCP (F0, 2026-12-01; menú por secciones, 2026-12-10).
 *
 * Una barra a la izquierda con UNA pestaña —ARIA MCP— y, a la derecha, el título y, debajo, un menú con las secciones
 * del panel. Cada sección se lee de arriba abajo como un paso a paso:
 *
 *   · «Conexiones e integraciones» — todos: la integración de GoHighLevel, el cascarón de cada agente (2026-12-15), la
 *     dirección para conectar el ARIA MCP, las conexiones y el estado de los agentes. Con una sola sección no se dibuja
 *     el menú.
 *   · «Actividad» — ARIA, la empresa y el cliente final en su cuenta (tanda E, 2026-12-16; el cliente, desde el
 *     2026-12-23): «¿está todo listo?» por cuenta y las corridas de los agentes con su ficha.
 *   · «Clientes» — ARIA y la empresa (2026-12-23): las cuentas de nivel 3 y «Entrar».
 *   · «Instrucciones y skills» — sólo ARIA (`puedeAdministrarElMcp`): lo que recibe cada agente.
 *   · «Empresas» — sólo ARIA (tanda B, 2026-12-15): crear una empresa, editarla y entrar a ella.
 *   · «Personas» — ARIA y, desde la tanda B, la administración de la empresa (`puedeCrearPersonas` o
 *     `puedeVerPersonas`): el alta y la lista de la empresa que se está mirando, con restablecer, activar y desactivar.
 *
 * Las secciones ocultas siguen MONTADAS (`hidden`): cambiar de pestaña no pierde un formulario a medio llenar ni una
 * subida en curso. La abierta va en el `#` de la dirección, para que recargar no la cierre.
 *
 * Tiene su propio armazón (`.mcp-app`, `app/mcp.css`) y no el del centro de mando: no usa `lib/aios/shell.js`, la
 * navegación por departamentos ni la barra vieja, que siguen intactas detrás del interruptor. El menú copia el aspecto
 * de las pestañas de un departamento (`.cd-pestanas`, `app/departamentos.css`). La barra de la izquierda es la de
 * `BarraDelPanel.jsx`, compartida con `/welcome` desde la tanda G.
 *
 * EL PANEL DE UN CLIENTE (nivel 3, decisión del usuario del 2026-12-23): el mismo que el de una empresa sobre su cuenta,
 * sin personas, empresas, clientes ni las preguntas del Welcome (es la cuenta final). Lo ve el cliente en la suya, y
 * ARIA o la empresa cuando entran a él: `esElPanelDeUnCliente` (`lib/foco.ts`).
 *
 * Quien sólo tiene la pestaña del Welcome (un comprador activado antes de eso): si llega acá, se lo manda a `/welcome`. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSesion } from '../../app/sesion-contexto.tsx';
import { administraLasSuyas, clienteQueSeMira, esElPanelDeUnCliente } from '../../lib/foco.ts';
import BarraDelPanel from './BarraDelPanel.jsx';
import Cascarones from './Cascarones.jsx';
import Clientes from './Clientes.jsx';
import Conectar from './Conectar.jsx';
import Conexiones from './Conexiones.jsx';
import Integracion from './Integracion.jsx';
import PaginaDeCaptacion from './PaginaDeCaptacion.jsx';
import PreguntasDelWelcome from './PreguntasDelWelcome.jsx';
import HerramientasDeLosAgentes from './HerramientasDeLosAgentes.jsx';
import Agentes from './Agentes.jsx';
import AltaDePersona from './AltaDePersona.jsx';
import Personas from './Personas.jsx';
import { Corridas, Onboardings, Requisitos } from './Actividad.jsx';
import { AltaDeEmpresa, ListaDeEmpresas } from './EmpresasDelPanel.jsx';
import EditorDeInstrucciones from './EditorDeInstrucciones.jsx';
import Paso from './Paso.jsx';

/** Las secciones que ve la sesión, en el orden del menú. */
export function seccionesDelPanel(sesion) {
  const lista = [
    {
      clave: 'conexiones',
      nombre: 'Conexiones e integraciones',
      bajada: 'Sigue los pasos en orden para que tus agentes de GoHighLevel trabajen con ARIA.',
    },
  ];
  // El panel de un cliente (el suyo, o el de uno al que se entró): lo mismo que una empresa, menos lo que sigue abajo.
  const deUnCliente = sesion?.cuentas ? esElPanelDeUnCliente(sesion.cuentas) : true;
  // La actividad de los agentes: ARIA, la empresa y el cliente final que administra lo suyo.
  if (sesion && (sesion.cuentas?.limitado !== true || administraLasSuyas(sesion.cuentas))) {
    lista.push({
      clave: 'actividad',
      nombre: 'Actividad',
      bajada: 'Qué hicieron tus agentes y si a cada cuenta le falta algo para que trabajen.',
    });
  }
  if (deUnCliente) return lista;
  // Las preguntas del Welcome (149) y los clientes: cada empresa, los suyos. ARIA no: sus clientes son las empresas.
  if (sesion && sesion.organizacion?.esPrincipal !== true) {
    lista.push({
      clave: 'clientes',
      nombre: 'Clientes',
      bajada: 'Las cuentas de tus clientes. Entra a una para ver el mismo panel que ve tu cliente y ayudarle a conectar lo suyo.',
    });
    lista.push({
      clave: 'preguntas',
      nombre: 'Welcome',
      bajada: 'Lo que tu cliente responde después de comprarte. Elige qué le preguntas y con qué palabras.',
    });
  }
  if (sesion?.puedeAdministrarElMcp === true) {
    lista.push({
      clave: 'instrucciones',
      nombre: 'Instrucciones y skills',
      bajada: 'Lo que recibe cada agente cuando pide sus instrucciones. Subes el .md y el agente lo usa en su próxima corrida, sin tocar código.',
    });
  }
  if (sesion?.puedeCambiarDeEmpresa === true && sesion?.puedeCrearEmpresas === true) {
    lista.push({
      clave: 'empresas',
      nombre: 'Empresas',
      bajada: 'Tus clientes. Crea una empresa y entra a ella para darle sus personas y su integración.',
    });
  }
  if (sesion?.puedeCambiarDeEmpresa === true || sesion?.puedeCrearPersonas === true || sesion?.puedeVerPersonas === true) {
    lista.push({
      clave: 'personas',
      nombre: 'Personas',
      bajada: 'Quién entra a la empresa que estás mirando: crea su acceso, restablece su contraseña o desactívalo.',
    });
  }
  return lista;
}

function seccionDeLaDireccion(claves) {
  if (typeof window === 'undefined') return claves[0];
  const pedida = window.location.hash.replace(/^#/, '');
  return claves.includes(pedida) ? pedida : claves[0];
}

/** ¿Es alguien que sólo tiene su Welcome? (El comprador de una empresa: la sección `welcome` y no la del panel.) */
export function soloTieneElWelcome(sesion) {
  return sesion?.tieneWelcome === true && !(sesion?.secciones ?? []).some((s) => s.clave === 'mcp');
}

export default function PanelMcp() {
  const sesion = useSesion();
  const soloWelcome = soloTieneElWelcome(sesion);
  useEffect(() => {
    // Un literal: ningún valor de la sesión llega al destino. Navegación completa, para que el proxy vea la petición.
    if (soloWelcome) window.location.replace('/welcome');
  }, [soloWelcome]);
  const esDeLaPlataforma = sesion?.puedeCambiarDeEmpresa === true;
  const secciones = seccionesDelPanel(sesion);
  const claves = secciones.map((s) => s.clave);
  const clavesJuntas = claves.join(' ');

  // Arranca en la primera y, ya en el navegador, toma la del `#`: así el HTML del servidor y el primer dibujo coinciden.
  const deUnCliente = sesion?.cuentas ? esElPanelDeUnCliente(sesion.cuentas) : true;
  // De quién es lo que se ve: el cliente al que se entró, la cuenta del cliente final, o la empresa.
  const deQuien =
    (sesion?.cuentas ? clienteQueSeMira(sesion.cuentas)?.nombre : null) ??
    (sesion?.cuentas && administraLasSuyas(sesion.cuentas) && sesion.cuentas.visibles.length === 1 ? sesion.cuentas.visibles[0].nombre : null) ??
    sesion?.organizacion?.nombre ??
    '';
  const [abierta, setAbierta] = useState('conexiones');
  useEffect(() => {
    const lista = clavesJuntas.split(' ');
    const alCambiar = () => setAbierta(seccionDeLaDireccion(lista));
    alCambiar();
    window.addEventListener('hashchange', alCambiar);
    return () => window.removeEventListener('hashchange', alCambiar);
  }, [clavesJuntas]);

  const elegida = secciones.find((s) => s.clave === abierta) ?? secciones[0];
  const [vueltaDePersonas, setVueltaDePersonas] = useState(0);
  const [vueltaDeEmpresas, setVueltaDeEmpresas] = useState(0);

  /* Un aviso de «Instrucciones y skills» (una subida que terminó) que llega con otra pestaña
     abierta: la sección está oculta y su aviso no se ve ni se anuncia. Se marca la pestaña y se anuncia aquí. */
  const abiertaAhora = useRef(elegida.clave);
  abiertaAhora.current = elegida.clave;
  const [avisoDeFondo, setAvisoDeFondo] = useState(null);
  const alAvisar = useCallback((aviso) => {
    if (abiertaAhora.current !== 'instrucciones') setAvisoDeFondo(aviso);
  }, []);
  useEffect(() => {
    if (elegida.clave === 'instrucciones') setAvisoDeFondo(null);
  }, [elegida.clave]);

  const abrir = useCallback((clave) => {
    setAbierta(clave);
    // Sin `location.hash =`: eso suma una entrada a la historia por cada clic y salta al elemento con ese id.
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${clave}`);
  }, []);

  if (soloWelcome) {
    return (
      <main className="guardia">
        <div className="guardia-caja">
          <p className="guardia-sub">Abriendo tu Welcome…</p>
        </div>
      </main>
    );
  }

  return (
    <div className="mcp-app">
      <BarraDelPanel sesion={sesion} actual="mcp" />

      <main className="mcp-main" aria-labelledby="mcpTitulo">
        <div className="mcp-contenido">
          <header className={`mcp-cabecera${secciones.length > 1 ? '' : ' sin-menu'}`}>
            <span className="mcp-ceja">{deQuien}</span>
            <h1 className="mcp-titulo" id="mcpTitulo">
              ARIA MCP
            </h1>
            <p className="mcp-bajada">{elegida.bajada}</p>
            {secciones.length > 1 ? (
              <MenuDeSecciones secciones={secciones} abierta={elegida.clave} alAbrir={abrir} conAviso={avisoDeFondo ? 'instrucciones' : null} />
            ) : null}
            <div className="para-lectores" role={avisoDeFondo?.tipo === 'mal' ? 'alert' : 'status'}>
              {avisoDeFondo ? `Instrucciones y skills: ${avisoDeFondo.texto}` : ''}
            </div>
          </header>

          <div
            className="mcp-seccion"
            id="mcpSeccion-conexiones"
            role={secciones.length > 1 ? 'tabpanel' : undefined}
            aria-labelledby={secciones.length > 1 ? 'mcpPestana-conexiones' : undefined}
            hidden={elegida.clave !== 'conexiones'}
          >
            <Paso
              numero={1}
              titulo="Tu página de captación"
              ayuda="La página pública donde llegan tus leads: el formulario y el calendario para agendar (la de ARIA es accelerator.ariaia.com). Es la que ven tus clientes; la armas en tu subcuenta de GoHighLevel y aquí guardas su enlace."
            >
              <PaginaDeCaptacion />
            </Paso>
            <Paso numero={2} titulo="Integración privada de GoHighLevel" ayuda="El token y la subcuenta de cada cuenta. Sin la subcuenta vinculada no se puede conectar el ARIA MCP.">
              <Integracion sesion={sesion} />
            </Paso>
            <Paso numero={3} titulo="Crea cada agente y pega su cascarón" ayuda="El texto que va en las instrucciones de cada agente de GoHighLevel. Si alguien lo cambió, vuelve a copiarlo de aquí.">
              <Cascarones />
            </Paso>
            <Paso numero={4} titulo="Conecta el ARIA MCP en tu agente" ayuda="Copia la dirección y sigue los pasos dentro de GoHighLevel.">
              <Conectar />
            </Paso>
            <Paso
              numero={5}
              titulo="Fathom y Apify"
              ayuda="Lo que tu empresa conecta con sus propias cuentas: Fathom graba las llamadas de venta que lee el Sales Coach, y Apify deja investigar a los agentes."
            >
              <HerramientasDeLosAgentes />
            </Paso>
            <Paso numero={6} titulo="Revisa las conexiones" ayuda="Las subcuentas de GoHighLevel conectadas: si están vivas, qué agentes las usan y desde cuándo. Una conexión sirve a todos los agentes de su subcuenta.">
              <Conexiones />
            </Paso>
            <Paso numero={7} titulo="Comprueba tus agentes" ayuda="Un agente queda activo cuando el ARIA MCP le responde bien. Si dice «Falta conectar», vuelve al paso 4; si dice «Con errores», avisa a ARIA.">
              <Agentes />
            </Paso>
          </div>

          {claves.includes('actividad') ? (
            <div className="mcp-seccion" id="mcpSeccion-actividad" role="tabpanel" aria-labelledby="mcpPestana-actividad" hidden={elegida.clave !== 'actividad'}>
              <Paso numero={1} titulo="¿Está todo listo?" ayuda="Por cada cuenta, lo que el snapshot y la integración tienen que traer. «Revisar» lo comprueba ahora.">
                <Requisitos sesion={sesion} />
              </Paso>
              <Paso numero={2} titulo="Corridas de los agentes" ayuda="Las últimas, con su estado y por qué fallaron. «Ver ficha» abre lo que guardó el agente.">
                <Corridas sesion={sesion} />
              </Paso>
              {/* ARIA no: sus compradores van por welcome.ariaia.com y el n8n de Walter (tanda F4). */}
              {sesion?.organizacion?.esPrincipal !== true && !deUnCliente ? (
                <Paso numero={3} titulo="Onboardings" ayuda="Los Welcome que enviaron los compradores de tus clientes, y si quedaron escritos en GoHighLevel. «Reintentar» vuelve a escribir los que fallaron; «Reabrir» deja que el comprador lo corrija (sin volver a disparar el Research); «Ver ficha 2» abre su ficha de cliente 2.">
                  <Onboardings sesion={sesion} />
                </Paso>
              ) : null}
            </div>
          ) : null}

          {claves.includes('clientes') ? (
            <div className="mcp-seccion" id="mcpSeccion-clientes" role="tabpanel" aria-labelledby="mcpPestana-clientes" hidden={elegida.clave !== 'clientes'}>
              <Paso numero={1} titulo="Tus clientes" ayuda="Cada cliente tiene su propio panel, igual al tuyo. «Entrar» te lleva ahí; para volver, usa el botón de la barra.">
                <Clientes />
              </Paso>
            </div>
          ) : null}

          {claves.includes('preguntas') ? (
            <div className="mcp-seccion" id="mcpSeccion-preguntas" role="tabpanel" aria-labelledby="mcpPestana-preguntas" hidden={elegida.clave !== 'preguntas'}>
              <Paso
                numero={1}
                titulo="Las preguntas de tu Welcome"
                ayuda="Las que responde tu cliente en app.ariaia.com/welcome. Puedes ocultar las que no te sirven y decirlas con tus palabras; tus agentes siguen funcionando igual."
              >
                <PreguntasDelWelcome />
              </Paso>
            </div>
          ) : null}

          {claves.includes('instrucciones') ? (
            <div className="mcp-seccion" id="mcpSeccion-instrucciones" role="tabpanel" aria-labelledby="mcpPestana-instrucciones" hidden={elegida.clave !== 'instrucciones'}>
              <EditorDeInstrucciones alAvisar={alAvisar} />
            </div>
          ) : null}

          {claves.includes('empresas') ? (
            <div className="mcp-seccion" id="mcpSeccion-empresas" role="tabpanel" aria-labelledby="mcpPestana-empresas" hidden={elegida.clave !== 'empresas'}>
              <Paso numero={1} titulo="Crea una empresa" ayuda="Un cliente nuevo de ARIA. Nace con su cuenta; después le das sus personas y su integración.">
                <AltaDeEmpresa alCrear={() => setVueltaDeEmpresas((v) => v + 1)} />
              </Paso>
              <Paso numero={2} titulo="Tus empresas" ayuda="Entra a una para administrarla, o edítala.">
                <ListaDeEmpresas sesion={sesion} vuelta={vueltaDeEmpresas} />
              </Paso>
            </div>
          ) : null}

          {claves.includes('personas') ? (
            <div className="mcp-seccion" id="mcpSeccion-personas" role="tabpanel" aria-labelledby="mcpPestana-personas" hidden={elegida.clave !== 'personas'}>
              {sesion?.puedeCrearPersonas === true || esDeLaPlataforma ? (
                <Paso
                  numero={1}
                  titulo="Crear un usuario"
                  ayuda={
                    esDeLaPlataforma
                      ? 'Entra en la empresa que estás mirando. Para otra empresa, cámbiala en la barra de la izquierda.'
                      : 'Un cliente final de tu empresa: ve sólo las cuentas que marques.'
                  }
                >
                  <AltaDePersona sesion={sesion} alCrear={() => setVueltaDePersonas((v) => v + 1)} />
                </Paso>
              ) : null}
              {sesion?.puedeVerPersonas === true ? (
                <Paso
                  numero={sesion?.puedeCrearPersonas === true || esDeLaPlataforma ? 2 : 1}
                  titulo="Las personas de la empresa"
                  ayuda="Abre «Gestionar» para restablecer una contraseña, cambiar sus cuentas o desactivarla."
                >
                  <Personas sesion={sesion} vuelta={vueltaDePersonas} />
                </Paso>
              ) : null}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}

/* El menú de secciones, debajo del título: pestañas de verdad (`tablist`), con las flechas, Inicio y Fin para moverse
   entre ellas como pide el patrón de ARIA. */
function MenuDeSecciones({ secciones, abierta, alAbrir, conAviso }) {
  const fila = useRef(null);

  /* En el teléfono la fila se desliza: la abierta (también la que llega por el `#`) se trae a la vista. Se mueve sólo
     la fila, no la página, y otra vez cuando carga la letra: antes la fila es más angosta y no se desliza. */
  useEffect(() => {
    const traer = () => {
      const f = fila.current;
      const p = f?.querySelector(`#mcpPestana-${abierta}`);
      if (!f || !p || f.scrollWidth <= f.clientWidth) return;
      const izquierda = p.getBoundingClientRect().left - f.getBoundingClientRect().left + f.scrollLeft;
      if (izquierda < f.scrollLeft) f.scrollLeft = izquierda;
      else if (izquierda + p.offsetWidth > f.scrollLeft + f.clientWidth) f.scrollLeft = izquierda + p.offsetWidth - f.clientWidth;
    };
    traer();
    let vigente = true;
    document.fonts?.ready.then(() => {
      if (vigente) traer();
    });
    return () => {
      vigente = false;
    };
  }, [abierta]);

  const alTeclear = (e) => {
    const i = secciones.findIndex((s) => s.clave === abierta);
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % secciones.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + secciones.length) % secciones.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = secciones.length - 1;
    if (j === null) return;
    e.preventDefault();
    alAbrir(secciones[j].clave);
    fila.current?.querySelector(`#mcpPestana-${secciones[j].clave}`)?.focus();
  };

  return (
    <div className="mcp-menu" role="tablist" aria-label="Secciones de ARIA MCP" ref={fila} onKeyDown={alTeclear}>
      {secciones.map((s) => {
        const marcada = s.clave === abierta;
        return (
          <button
            type="button"
            role="tab"
            id={`mcpPestana-${s.clave}`}
            key={s.clave}
            className={marcada ? 'mcp-menu-pestana on' : 'mcp-menu-pestana'}
            aria-selected={marcada}
            aria-controls={`mcpSeccion-${s.clave}`}
            tabIndex={marcada ? 0 : -1}
            onClick={() => alAbrir(s.clave)}
          >
            {s.nombre}
            {conAviso === s.clave ? (
              <span className="mcp-menu-aviso" title="Hay un aviso nuevo">
                <span className="para-lectores"> (aviso nuevo)</span>
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
