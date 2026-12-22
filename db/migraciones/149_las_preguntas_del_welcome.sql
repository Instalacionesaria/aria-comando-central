-- 149 · Las preguntas del Welcome que cada empresa ajusta (nivel 2, 2026-12-22).
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ
--
-- El Welcome le hace al comprador de una empresa las mismas 52 preguntas de welcome.ariaia.com. No a todas las empresas
-- les sirven todas, y algunas las dirían con otras palabras. Cada empresa puede ocultar las que no usa (no se muestran
-- ni se exigen; no se borran) y cambiar CÓMO se dice una pregunta. La clave, el tipo y las opciones no cambian: por eso
-- la ficha de cliente 2, los campos de GoHighLevel y los agentes siguen leyendo lo mismo.
--
-- Una columna en la organización y no una tabla: es un ajuste de la empresa entera, se lee junto con ella y casi siempre
-- está vacío. Sólo guarda lo que se aparta del original: {clave: {"oculta": true, "etiqueta": "…"}}. Vacío = las 52 tal
-- cual. Qué claves existen y cuáles no se pueden ocultar lo decide `lib/onboarding/preguntasDeLaEmpresa.ts`.
--
-- La escribe la ruta del panel (`/api/panel-mcp/preguntas`, con `cuentas.editar`) por identidad, que ya puede actualizar
-- la tabla entera: no hace falta ningún permiso nuevo. ARIA (la principal) no la usa: su Welcome es welcome.ariaia.com.
-- ═════════════════════════════════════════════════════════════════════════════

alter table identidad.organizaciones
  add column if not exists preguntas_del_welcome jsonb not null default '{}'::jsonb;

alter table identidad.organizaciones
  drop constraint if exists organizaciones_preguntas_del_welcome_objeto;

alter table identidad.organizaciones
  add constraint organizaciones_preguntas_del_welcome_objeto check (
    jsonb_typeof(preguntas_del_welcome) = 'object' and octet_length(preguntas_del_welcome::text) <= 40000
  );

comment on column identidad.organizaciones.preguntas_del_welcome is
  'Lo que la empresa ajustó de las 52 preguntas de su Welcome (149): {clave: {oculta, etiqueta}}. Vacío = tal cual.';
