// El pedido de conexión del ARIA MCP no se pudo aceptar (Paso 1): el cliente no está registrado o la dirección de
// retorno no coincide. No se redirige al retorno —sería un redirector abierto—: se dice acá.

export const metadata = { title: 'Conectar ARIA MCP' };

export default function Page() {
  return (
    <main className="guardia">
      <div className="guardia-caja">
        <p className="guardia-titulo">No se pudo conectar</p>
        <p className="guardia-sub">
          El pedido de conexión no es válido. Vuelve a GoHighLevel y conecta el ARIA MCP otra vez desde Agent Studio.
        </p>
      </div>
    </main>
  );
}
