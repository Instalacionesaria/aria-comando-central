-- La pestaña de ARIA MCP para quienes ya tienen pestañas recortadas (F0, 2026-12-01). Corre como `app_identidad`.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ ES UNA FASE Y NO UNA MIGRACIÓN
--
-- Desde F0 el login lleva siempre al panel `/mcp`, que es la sección `mcp`. A quien tiene el rol restringido por
-- pestañas (el `usuario`: el cliente final y el equipo con pestañas recortadas) hay que concedérsela como cualquier
-- otra: el alcance falla CERRADO —cero filas son cero pestañas— y eso no se toca. La `129` sólo deja que se pueda
-- guardar; el migrador no tiene política en `identidad.usuarios_secciones` y la RLS está forzada, así que su `insert`
-- sería rechazado. Mismo camino que `006_la_cuenta_por_omision.sql`.
--
--   local:        node scripts/db.mjs conceder-mcp           (NO la corre `reset`: la suite parte del sembrado)
--   producción:   node --env-file=.env.supabase scripts/db.mjs conceder-mcp   (después de la `129`)
--
-- A quién: a toda persona con AL MENOS una pestaña concedida. Quien tiene cero sigue en cero —falla cerrado— y quien
-- no está restringido no necesita filas. Las personas nuevas la reciben en el alta del panel.
--
-- Idempotente: correrla diez veces deja lo mismo que correrla una.
-- ═════════════════════════════════════════════════════════════════════════════

do $$
declare
  v_concedidas int;
begin
  insert into identidad.usuarios_secciones (usuario_id, seccion)
  select distinct s.usuario_id, 'mcp'
    from identidad.usuarios_secciones s
  on conflict (usuario_id, seccion) do nothing;
  get diagnostics v_concedidas = row_count;

  raise notice '% persona(s) con la pestaña de ARIA MCP concedida', v_concedidas;
end
$$;
