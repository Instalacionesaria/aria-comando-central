/* «Cómo funciona» de Leadflow y Appflow: la página fija de cada flujo del snapshot (`lib/panelMcp/flujos.ts`). */
import { flujoDe } from '../../lib/panelMcp/flujos.ts';

export default function ComoFunciona({ cual, deOtro }) {
  const f = flujoDe(cual, deOtro);
  return (
    <div className="mcp-flujo">
      <ol className="mcp-flujo-pasos">
        {f.pasos.map((p) => (
          <li key={p.titulo}>
            <h2>{p.titulo}</h2>
            <p>{p.explica}</p>
          </li>
        ))}
      </ol>
      <section className="mcp-flujo-nota">
        <h2>Si responde, conversa el agente</h2>
        <p>La secuencia se pausa y el agente de WhatsApp sigue la conversación en el mismo chat.</p>
      </section>
      <section className="mcp-flujo-nota">
        <h2>Cómo {deOtro ? 'se sabe' : 'sabes'} que funciona</h2>
        <p>
          <b>{f.mide}.</b> Ese número está en {deOtro ? 'su' : 'tu'} cuenta de GoHighLevel.
        </p>
      </section>
    </div>
  );
}
