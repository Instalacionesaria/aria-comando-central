/* Los íconos de línea del menú del panel: las cinco áreas, lo que no es un agente y los dos accesos de afuera. */
const TRAZOS = {
  estrategia: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  sistemas: 'M13 3L5 13h6l-1 8 8-10h-6z',
  marketing: 'M4 10v4h3l7 4V6l-7 4zM17.5 9a4 4 0 0 1 0 6',
  ventas: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z',
  escala: 'M4 19h16M6 15l4-4 3 3 6-7M15 7h4v4',
  formulario: 'M3 8h18v8H3zM7 10.5v3M10 12h7',
  lista: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M9 3v4M15 3v4',
  personas: 'M9 5a3.2 3.2 0 1 0 0 6.4A3.2 3.2 0 0 0 9 5zM3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.4c1.7.7 2.7 2.3 3 4.6',
  crm: 'M4 5h16v14H4zM4 10h16M10 10v9',
  academia: 'M3 9.5L12 5l9 4.5-9 4.5zM7 12v4.5c3 2 7 2 10 0V12',
  afuera: 'M8 16L16 8M9.5 8H16v6.5',
  baja: 'M6 9.5l6 6 6-6',
};

export default function IconoDelMenu({ cual, className = 'nb-ico' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d={TRAZOS[cual]} />
    </svg>
  );
}
