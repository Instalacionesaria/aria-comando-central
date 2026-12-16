-- 139 · El índice de las llamadas del ARIA MCP por agente.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (análisis del nivel 2, tanda D, 2026-12-16)
--
-- El panel /mcp calcula el estado de cada agente con su ÚLTIMA llamada en cada subcuenta (`lib/panelMcp/agentes.ts`,
-- tanda A) y, en cada conexión, los agentes que la usaron en 30 días (`conexionesDe`, tanda D). El único índice de la
-- tabla era (conexion_id, ocurrio_el desc), sin el agente: para quedarse con la última llamada de un agente había que
-- leer y ordenar todas las del mes. Con muchas subcuentas, cada carga del panel recorría cinco veces el mes entero.
--
-- Parcial (`agente is not null`): las llamadas sin agente —las de las herramientas que no lo declaran— no lo usan.
-- ═════════════════════════════════════════════════════════════════════════════

create index if not exists llamadas_del_mcp_por_agente
  on identidad.llamadas_del_mcp (conexion_id, agente, ocurrio_el desc, id desc)
  where agente is not null;
