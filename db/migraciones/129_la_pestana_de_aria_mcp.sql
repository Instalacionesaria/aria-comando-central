-- La pestaña de ARIA MCP, para que se pueda conceder (F0, 2026-12-01).
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ
--
-- Desde F0 el login lleva siempre al panel `/mcp` (`lib/autorizacion/frente.ts`), que es la sección `mcp` de
-- `lib/autorizacion/secciones.ts`. `identidad.usuarios_secciones` sólo acepta las claves que su `check` nombra, y la
-- prueba 31 cruza ese `check` con el catálogo de secciones: una sección que se puede conceder y que el `check` no
-- conoce no se puede guardar en el alcance de nadie.
--
-- Esta migración no le da la pestaña a nadie: sólo deja que se pueda guardar. A quienes ya tienen pestañas
-- recortadas se la concede la fase `conceder-mcp` (`db/arranque/012_la_pestana_de_aria_mcp.sql`), porque el migrador
-- no tiene política en `identidad.usuarios_secciones`. La capacidad `mcp.usar` tampoco va acá: `identidad.permisos`
-- tiene RLS forzada sin política para `migrador`; la carga `db/arranque/001_catalogo.sql`.
-- ═════════════════════════════════════════════════════════════════════════════

alter table identidad.usuarios_secciones
  drop constraint if exists usuarios_secciones_seccion_check;

alter table identidad.usuarios_secciones
  add constraint usuarios_secciones_seccion_check check (seccion in (
    'usuarios', 'empresas', 'credenciales',
    'executive', 'contacts', 'icp',
    'acquisition', 'creative', 'conversion', 'conversation', 'sales',
    'setter', 'closer', 'analizadores', 'tools', 'monitoreo',
    'incidentes',
    'clientes', 'negocios',
    'mcp'
  ));
