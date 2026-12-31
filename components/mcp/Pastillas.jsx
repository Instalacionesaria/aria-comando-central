/* Las pestañas de una sección del panel, como botones redondeados. Son enlaces al `#` de cada una, con la abierta marcada. */
export default function Pastillas({ nombre, lista, abierta, conAviso = null }) {
  if (lista.length < 2) return null;
  return (
    <nav className="mcp-pastillas" aria-label={nombre}>
      {lista.map((p) => (
        <a key={p.clave} className="mcp-pastilla" href={p.camino} aria-current={p.clave === abierta ? 'page' : undefined}>
          {p.nombre}
          {conAviso === p.clave ? (
            <span className="mcp-menu-aviso" title="Hay un aviso nuevo">
              <span className="para-lectores"> (aviso nuevo)</span>
            </span>
          ) : null}
        </a>
      ))}
    </nav>
  );
}
