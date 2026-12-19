-- 146 · La pestaña del Welcome, para que se pueda conceder (tanda G del nivel 2, 2026-12-18).
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ
--
-- El Welcome del comprador pasa a la plataforma con sesión (`app.ariaia.com/welcome`) y es una sección propia, `welcome`
-- (`lib/autorizacion/secciones.ts`), no colgada del panel: falla cerrada. La activación (`lib/welcome/activar.ts`, 145)
-- crea al comprador con el rol `usuario`, restringido por pestañas, y le concede ésta: por ahora es lo único que ve.
--
-- `identidad.usuarios_secciones` sólo acepta las claves que su `check` nombra, y la prueba 31 cruza ese `check` con el
-- catálogo de secciones: sin esto la activación fallaría al conceder la pestaña (y, como va en la misma transacción, no
-- crearía nada). Esta migración no le da la pestaña a nadie: sólo deja que se pueda guardar. No hay fase de arranque:
-- en producción no hay compradores activados todavía, y nadie más la necesita (el Welcome sólo se abre con un vínculo).
--
-- Va DESPUÉS de la 145 y antes de subir el código: con el código nuevo y sin esta migración, ninguna activación pasa.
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
    'mcp',
    'welcome'
  ));
