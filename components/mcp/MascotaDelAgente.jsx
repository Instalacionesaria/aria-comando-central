/* La mascota de un agente en el menú del panel (rediseño, 2026-12-30): un círculo del color de su área con dos ojos. La que
 * CONVERSA (Leadflow y Appflow) lleva auricular. Es plana a propósito: `<aria-mascot>` (`components/marca/Mascota.jsx`) sale
 * sin ojos por debajo de 48 px. Los colores los pone `app/mcp.css` (`--area-*`); acá no se escribe ninguno. Decorativa: el
 * nombre va siempre al lado. */
export default function MascotaDelAgente({ area, conversa = false, tamano = 40 }) {
  return (
    <span className={`mcp-mascota de-${area}`} style={{ width: tamano, height: tamano }} aria-hidden="true">
      <svg viewBox="0 0 112 112">
        <rect className="ojo" x="40" y="39" width="9" height="19" rx="4.5" />
        <rect className="ojo" x="63" y="39" width="9" height="19" rx="4.5" />
        {conversa ? (
          <>
            <path className="vincha" d="M4 54A52 52 0 0 1 108 54" strokeWidth="8" />
            <rect className="orejera" x="-7" y="44" width="16" height="30" rx="7" />
            <rect className="orejera" x="103" y="44" width="16" height="30" rx="7" />
            <path className="vincha" d="M111 74Q111 97 82 97" strokeWidth="6" />
            <rect className="orejera" x="66" y="91" width="20" height="12" rx="6" />
          </>
        ) : null}
      </svg>
    </span>
  );
}
