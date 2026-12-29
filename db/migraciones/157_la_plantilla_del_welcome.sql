-- 157 · Con qué plantilla se llenó cada Welcome (2026-12-29)
--
-- Las 51 preguntas de siempre quedan para quien le compra a ARIA. El comprador de una empresa responde otra plantilla
-- (`lib/onboarding/plantillas.ts`). La fila guarda cuál usó: lo ya enviado se sigue leyendo, reabriendo y rearmando con la
-- suya, aunque la de su empresa cambie después.
--
-- Todo lo guardado hasta hoy es de la original: por eso es el valor por omisión, y el código la escribe siempre al crear.

alter table negocio.onboardings add column if not exists plantilla text not null default 'original';

alter table negocio.onboardings drop constraint if exists onboardings_plantilla_conocida;
alter table negocio.onboardings add constraint onboardings_plantilla_conocida check (plantilla in ('original', 'negocios'));

comment on column negocio.onboardings.plantilla is
  'Con qué preguntas se llenó (157): `original` (las 51 de ARIA) o `negocios` (la de los compradores de una empresa). Se pone al crear la fila y no cambia.';

-- Sólo al insertar: una fila no cambia de plantilla.
grant insert (plantilla) on negocio.onboardings to app_inquilino;
