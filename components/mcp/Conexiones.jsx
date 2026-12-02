'use client';

/* Las conexiones del ARIA MCP: qué subcuentas de GoHighLevel están conectadas, con qué usuario y cuándo se usaron por
 * última vez (panel de ARIA MCP, F0).
 *
 * En F0 no hay ninguna, porque el servidor llega con el Paso 1: la tarjeta existe para que el panel ya tenga su forma,
 * y se llena cuando exista la tabla de conexiones. */

export default function Conexiones() {
  return (
    <section className="card mcp-tarjeta" aria-labelledby="mcpConexiones">
      <div className="card-head" id="mcpConexiones">
        Conexiones
        <span className="hint">0</span>
      </div>
      <div className="card-body aj-cuerpo">
        <div className="aj-valor vacio">
          Todavía no hay conexiones. Aparecerán aquí cuando un agente de GoHighLevel se conecte con tu usuario, y desde
          aquí podrás desconectarlas.
        </div>
      </div>
    </section>
  );
}
