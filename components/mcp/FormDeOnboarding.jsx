/* Escala › Form de onboarding (rediseño, 2026-12-30): lo que responde un cliente después de comprar.
 *
 *   · «Tus clientes»: quién falta que lo llene, con su enlace para volver a mandárselo, y los que ya lo enviaron, con su ficha y todo lo que se puede hacer con cada uno;
 *   · «Preguntas» (149): cada empresa decide cuáles hace y con qué palabras. Las de ARIA no se ajustan. */
import OnboardingsDeClientes from './OnboardingsDeClientes.jsx';
import PendientesDelWelcome from './PendientesDelWelcome.jsx';
import PreguntasDelWelcome from './PreguntasDelWelcome.jsx';

/** Cuántos trae la API como mucho (`TOPE_DE_ONBOARDINGS`, `lib/panelMcp/actividad.ts`): desde ahí, «50+». */
const TOPE_DE_LA_LISTA = 50;

export default function FormDeOnboarding({ sesion, pestana, conPreguntas, actividad }) {
  const { onboardings, deN8n, causaDeLosOnboardings, pendientes, causaDeLosPendientes, releerClientes } = actividad;
  const cuantas = onboardings === null ? null : onboardings.length + deN8n.length;
  return (
    <>
      <section className="mcp-bloque" hidden={pestana !== 'clientes'}>
        <h2 className="mcp-paso-titulo">Falta que lo llenen</h2>
        <PendientesDelWelcome lista={pendientes} causa={causaDeLosPendientes} />
      </section>
      <section className="mcp-bloque" hidden={pestana !== 'clientes'}>
        <h2 className="mcp-paso-titulo">
          Los que ya lo enviaron
          {cuantas ? <span className="mcp-paso-opcional">{` · ${cuantas === 1 ? '1 ficha' : `${cuantas}${onboardings.length >= TOPE_DE_LA_LISTA ? '+' : ''} fichas`}`}</span> : null}
        </h2>
        <div className="card mcp-tarjeta mcp-con-aire">
          <OnboardingsDeClientes sesion={sesion} lista={onboardings} deN8n={deN8n} causa={causaDeLosOnboardings} leer={releerClientes} />
        </div>
      </section>
      {conPreguntas ? (
        <section className="mcp-bloque" hidden={pestana !== 'preguntas'}>
          <h2 className="mcp-paso-titulo">Las preguntas de tu formulario</h2>
          <p className="mcp-paso-ayuda">
            Las que responde tu cliente en app.ariaia.com/welcome. Puedes ocultar las que no te sirven y decirlas con tus palabras; tus agentes siguen funcionando igual.
          </p>
          <PreguntasDelWelcome />
        </section>
      ) : null}
    </>
  );
}
