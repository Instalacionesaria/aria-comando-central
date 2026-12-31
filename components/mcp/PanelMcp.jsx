'use client';

/* El panel de ARIA MCP, por áreas (rediseño, 2026-12-30): `/mcp`.
 *
 * Qué ve cada quien y con qué dirección se abre está en `lib/panelMcp/menu.ts`; la barra, la columna y la franja, en
 * `Armazon.jsx`. Este archivo reparte: lee el `#`, monta la sección que toca y le pasa sus datos.
 *
 *   · Un agente → lo que hizo PARA esta cuenta, si nació de una compra (`DocumentoDelAgente`), y debajo `TrabajoDelAgente`: lo
 *     que hizo con cada lead de ella. Antes era la pestaña «Actividad».
 *   · Ventas › Leads → `Leads`, y Escala › Clientes → `Clientes`.
 *   · Leadflow y Appflow → `ComoFunciona`.
 *   · Escala › Form de onboarding → `FormDeOnboarding`: los que enviaron los clientes, y las preguntas.
 *   · Ajustes → Conexiones (`PasosDeConexion`), Instrucciones, Empresas y Personas, como estaban.
 *
 * Una sección se monta la primera vez que se abre y queda MONTADA (`hidden`): cambiar no pierde un formulario a medio llenar,
 * una subida en curso ni el aviso de un «Reintentar». Montarlas todas al entrar pediría todo de una vez.
 *
 * Quien sólo tiene la pestaña del Welcome (un comprador activado antes del 2026-12-23), si llega acá, va a `/welcome`. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSesion } from '../../app/sesion-contexto.tsx';
import { clienteQueSeMira, esElPanelDeUnCliente } from '../../lib/foco.ts';
import { conPestanas } from '../../lib/panelMcp/pestanas.ts';
import { ajustesDelPanel, destinoDelHash, destinoInicial, direccionDe, menuDelPanel, soloTieneElWelcome } from '../../lib/panelMcp/menu.ts';
import { flujoDe } from '../../lib/panelMcp/flujos.ts';
import { usarActividad } from './usarActividad.js';
import Armazon from './Armazon.jsx';
import Pastillas from './Pastillas.jsx';
import TrabajoDelAgente from './TrabajoDelAgente.jsx';
import DocumentoDelAgente from './DocumentoDelAgente.jsx';
import ComoFunciona from './ComoFunciona.jsx';
import FormDeOnboarding from './FormDeOnboarding.jsx';
import Leads from './Leads.jsx';
import Clientes from './Clientes.jsx';
import PasosDeConexion from './PasosDeConexion.jsx';
import AltaDePersona from './AltaDePersona.jsx';
import Personas from './Personas.jsx';
import { AltaDeEmpresa, ListaDeEmpresas } from './EmpresasDelPanel.jsx';
import EditorDeInstrucciones from './EditorDeInstrucciones.jsx';
import Paso from './Paso.jsx';

export default function PanelMcp() {
  const sesion = useSesion();
  const soloWelcome = soloTieneElWelcome(sesion);
  useEffect(() => {
    // Un literal: ningún valor de la sesión llega al destino. Navegación completa, para que el proxy vea la petición.
    if (soloWelcome) window.location.replace('/welcome');
  }, [soloWelcome]);
  if (soloWelcome) {
    return (
      <main className="guardia">
        <div className="guardia-caja">
          <p className="guardia-sub">Abriendo tu Welcome…</p>
        </div>
      </main>
    );
  }
  return <Panel sesion={sesion} />;
}

/** El destino abierto, del `#`. La guarda monta el panel recién con la sesión, así que siempre hay `window`. */
function usarDestino(areas, ajustes) {
  const leer = () => destinoDelHash(window.location.hash, areas, ajustes) ?? destinoInicial(areas, ajustes);
  const [destino, setDestino] = useState(leer);
  const alCambiar = useRef(null);
  alCambiar.current = () => setDestino(leer());
  useEffect(() => {
    const mover = () => alCambiar.current();
    window.addEventListener('hashchange', mover);
    return () => window.removeEventListener('hashchange', mover);
  }, []);
  // La barra de direcciones dice lo que se ve: una dirección vieja o que no le toca queda corregida, sin sumar historia.
  const direccion = direccionDe(destino);
  useEffect(() => {
    if (window.location.hash !== direccion) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${direccion}`);
  }, [direccion]);
  return destino;
}

function Panel({ sesion }) {
  const areas = menuDelPanel(sesion);
  const ajustes = ajustesDelPanel(sesion);
  const destino = usarDestino(areas, ajustes);
  const area = areas.find((a) => a.clave === destino.area) ?? null;
  const elemento = (area ? area.elementos : ajustes).find((e) => e.clave === destino.elemento) ?? ajustes[0];
  const abierta = `${destino.area}/${elemento.clave}`;
  const cliente = sesion?.cuentas ? clienteQueSeMira(sesion.cuentas) : null;
  const actividad = usarActividad({ agentes: Boolean(elemento.agente), clientes: elemento.clave === 'onboarding', mirando: abierta });

  const visitadas = useRef(new Set());
  visitadas.current.add(abierta);

  /* Un aviso de «Instrucciones y skills» (una subida que terminó) que llega con otra sección abierta: la suya está oculta y
     su aviso no se ve ni se anuncia. Se marca junto al nombre de la persona, y se anuncia aquí. */
  const enInstrucciones = abierta === 'ajustes/instrucciones';
  const enInstruccionesAhora = useRef(enInstrucciones);
  enInstruccionesAhora.current = enInstrucciones;
  const [avisoDeFondo, setAvisoDeFondo] = useState(null);
  const alAvisar = useCallback((aviso) => {
    if (!enInstruccionesAhora.current) setAvisoDeFondo(aviso);
  }, []);
  useEffect(() => {
    if (enInstrucciones) setAvisoDeFondo(null);
  }, [enInstrucciones]);

  const pastillas = area
    ? (elemento.pestanas ?? []).map((p) => ({ ...p, camino: direccionDe({ ...destino, pestana: p.clave }) }))
    : ajustes.map((e) => ({ clave: e.clave, nombre: e.nombre, camino: direccionDe({ area: 'ajustes', elemento: e.clave }) }));
  const esFlujo = elemento.figura === 'conversa';

  return (
    <Armazon sesion={sesion} destino={destino} titulo="mcpTitulo" aviso={avisoDeFondo !== null}>
      <div className="mcp-contenido">
        <header className="mcp-cabecera">
          <span className="mcp-ceja">{area ? `${area.nombre} · ${elemento.nombre}` : 'Ajustes'}</span>
          <h1 className="mcp-titulo" id="mcpTitulo">
            {elemento.nombre}
          </h1>
          <p className="mcp-bajada">{esFlujo ? flujoDe(elemento.clave, cliente !== null).bajada : elemento.agente || area ? `${elemento.bajada}.` : elemento.bajada}</p>
          <Pastillas nombre={area ? elemento.nombre : 'Ajustes'} lista={pastillas} abierta={area ? destino.pestana : elemento.clave} conAviso={avisoDeFondo ? 'instrucciones' : null} />
          <div className="para-lectores" role={avisoDeFondo?.tipo === 'mal' ? 'alert' : 'status'}>
            {avisoDeFondo ? `Instrucciones y skills: ${avisoDeFondo.texto}` : ''}
          </div>
        </header>
        {[...areas, { clave: 'ajustes', elementos: ajustes }].flatMap((a) =>
          a.elementos.map((e) => {
            const clave = `${a.clave}/${e.clave}`;
            if (!visitadas.current.has(clave)) return null;
            return (
              <div className="mcp-seccion" key={clave} hidden={clave !== abierta}>
                <Seccion elemento={e} visible={clave === abierta} sesion={sesion} cliente={cliente} destino={destino} actividad={actividad} alAvisar={alAvisar} />
              </div>
            );
          }),
        )}
      </div>
    </Armazon>
  );
}

function Seccion({ elemento, visible, sesion, cliente, destino, actividad, alAvisar }) {
  if (elemento.agente) {
    return (
      <>
        {elemento.agente === 'brief' && sesion?.tieneWelcome === true ? <SuBrief sesion={sesion} cliente={cliente} /> : null}
        {conPestanas(elemento.agente) ? <ParaEstaCuenta agente={elemento.agente} sesion={sesion} cliente={cliente} actividad={actividad} /> : <TrabajoDelAgente agente={elemento.agente} sesion={sesion} actividad={actividad} />}
      </>
    );
  }
  switch (elemento.clave) {
    case 'leadflow':
    case 'appflow':
      return <ComoFunciona cual={elemento.clave} deOtro={cliente !== null} />;
    case 'leads':
      return <Leads sesion={sesion} visible={visible} />;
    case 'clientes':
      return <Clientes sesion={sesion} visible={visible} />;
    case 'onboarding':
      return <FormDeOnboarding sesion={sesion} pestana={destino.pestana ?? 'clientes'} conPreguntas={elemento.pestanas.some((p) => p.clave === 'preguntas')} actividad={actividad} />;
    case 'instrucciones':
      return <EditorDeInstrucciones alAvisar={alAvisar} />;
    case 'empresas':
      return <SeccionDeEmpresas sesion={sesion} />;
    case 'personas':
      return <SeccionDePersonas sesion={sesion} />;
    default:
      return (
        <>
          {/* Quien sólo mira la cuenta de la empresa no tiene áreas, y su Welcome no estaría en ningún otro lado. */}
          {sesion?.tieneWelcome === true && menuDelPanel(sesion).length === 0 ? <SuBrief sesion={sesion} cliente={cliente} /> : null}
          <PasosDeConexion sesion={sesion} />
        </>
      );
  }
}

/* Research, Estratega, Funnel Builder y Copywriter: arriba, el documento de ESTA cuenta; debajo, lo que hicieron para sus propios
   clientes. ARIA y las empresas creadas a mano no le compraron a nadie: ven sólo lo de abajo, como antes. */
function ParaEstaCuenta({ agente, sesion, cliente, actividad }) {
  const { documentos, causaDeLosDocumentos, corridas, pedidos } = actividad;
  const suyo = documentos?.documentos.find((d) => d.agente === agente) ?? null;
  const deUnCliente = Boolean(sesion?.cuentas) && esElPanelDeUnCliente(sesion.cuentas);
  const trabajo = <TrabajoDelAgente agente={agente} sesion={sesion} actividad={actividad} />;
  if (!suyo) {
    // Sin saber si hay documento, al cliente no se le dice «Todavía no corrió»: lo suyo puede estar hecho.
    if (documentos === null && deUnCliente && !causaDeLosDocumentos) return <p className="aj-ayuda">Cargando…</p>;
    return (
      <>
        {documentos === null && causaDeLosDocumentos ? (
          <div className="fd-aviso mal" role="alert">
            {causaDeLosDocumentos}
          </div>
        ) : null}
        {deUnCliente && documentos?.naceDeUnaCompra === false ? (
          <div className="mcp-documento-espera">Esta cuenta no nació de una compra: aquí no hay documentos hechos para ella.</div>
        ) : null}
        {trabajo}
      </>
    );
  }
  // El cliente final casi nunca le vende a otros: sin nada que mostrar, una lista vacía sólo estorba.
  const hizoAlgo = (corridas ?? []).some((c) => c.agente === agente) || pedidos.some((p) => p.agente === agente);
  // Con algo que avisar, no se esconde: es el único lugar donde se dice que su agente está fallando.
  const hayQueAvisar = actividad.situaciones.get(agente) === 'con_errores' || actividad.causa !== null;
  const deQuien = cliente?.nombre ?? (sesion.cuentas.limitado ? (sesion.cuentas.visibles[0]?.nombre ?? '') : (sesion.organizacion?.nombre ?? ''));
  return (
    <>
      <DocumentoDelAgente agente={agente} estado={suyo} deOtro={cliente !== null || sesion.mirandoOtraOrganizacion === true} deQuien={deQuien} />
      {!deUnCliente || hizoAlgo || hayQueAvisar ? (
        <section className="mcp-bloque">
          <h2 className="mcp-paso-titulo">Para {cliente ? 'sus' : 'tus'} propios clientes</h2>
          {trabajo}
        </section>
      ) : null}
    </>
  );
}

/* El Form de onboarding de quien se está mirando: el suyo o, al entrar a un cliente o a una empresa que le compró a ARIA, el de
   ellos (sólo para mirar). Tiene su propia página, `/welcome`: hasta el 2026-12-30 era una pestaña de la barra. */
function SuBrief({ sesion, cliente }) {
  const de = cliente?.nombre ?? (sesion.mirandoOtraOrganizacion ? sesion.organizacion?.nombre : null);
  return (
    <a className="mcp-su-brief" href="/welcome">
      <span>
        <b>{de ? `El brief de ${de}` : 'Tu brief'}</b>
        <span>{de ? 'Lo que respondió en su formulario de inicio.' : 'Tus respuestas del formulario de inicio: ábrelo para completarlo o revisarlo.'}</span>
      </span>
      <span aria-hidden="true">→</span>
    </a>
  );
}

function SeccionDeEmpresas({ sesion }) {
  const [vuelta, setVuelta] = useState(0);
  return (
    <>
      <Paso numero={1} titulo="Crea una empresa" ayuda="Quien le compra a ARIA no hace falta crearlo: su empresa nace sola cuando abre el enlace de su Brief. Si la creas antes a mano, dale un administrador con el mismo correo del lead, para que el Welcome se sume a ella.">
        <AltaDeEmpresa alCrear={() => setVuelta((v) => v + 1)} />
      </Paso>
      <Paso numero={2} titulo="Tus empresas" ayuda="Entra a una para administrarla, o a uno de sus clientes. «Revisar» dice si tiene todo conectado. Debajo del nombre, cómo va su Welcome.">
        <ListaDeEmpresas sesion={sesion} vuelta={vuelta} />
      </Paso>
    </>
  );
}

function SeccionDePersonas({ sesion }) {
  const [vuelta, setVuelta] = useState(0);
  const esDeLaPlataforma = sesion?.puedeCambiarDeEmpresa === true;
  const crea = sesion?.puedeCrearPersonas === true || esDeLaPlataforma;
  return (
    <>
      {crea ? (
        <Paso
          numero={1}
          titulo="Crear un usuario"
          ayuda={
            esDeLaPlataforma
              ? 'Entra en la empresa que estás mirando. Para otra empresa, cámbiala en la barra de la izquierda.'
              : 'Un cliente final de tu empresa: ve sólo las cuentas que marques.'
          }
        >
          <AltaDePersona sesion={sesion} alCrear={() => setVuelta((v) => v + 1)} />
        </Paso>
      ) : null}
      {sesion?.puedeVerPersonas === true ? (
        <Paso numero={crea ? 2 : 1} titulo="Las personas de la empresa" ayuda="Abre «Gestionar» para restablecer una contraseña, cambiar sus cuentas o desactivarla.">
          <Personas sesion={sesion} vuelta={vuelta} />
        </Paso>
      ) : null}
    </>
  );
}
