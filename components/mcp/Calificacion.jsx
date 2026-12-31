/* La calificación de un lead, con las palabras del CRM (`lib/negocio/cuadrantesDelIcp.ts`). */
import { CUADRANTES } from '../../lib/negocio/cuadrantesDelIcp.ts';

const CLASE = { prioriza: 'lleno', valida: 'suave', financia: 'borde', descarta: 'apagado' };

export default function Calificacion({ cual }) {
  if (!cual) return <span className="mcp-calificacion nada">Sin clasificar</span>;
  return <span className={`mcp-calificacion ${CLASE[cual] ?? 'apagado'}`}>{CUADRANTES.find((c) => c.clave === cual)?.rotulo ?? cual}</span>;
}
