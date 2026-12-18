-- ═════════════════════════════════════════════════════════════════════════════
-- 143 · FATHOM DE CADA EMPRESA (tanda F2 del nivel 2, 2026-12-17)
--
-- Decisión del usuario: cada empresa de nivel 2 tiene su propio Fathom. Hasta hoy el webhook estaba atado a ARIA: un
-- solo secreto (en Vercel), las llamadas a la organización principal, el equipo = sus usuarios y el título de venta
-- terminado en «- ARIA».
--
-- Cada empresa carga ahora en el panel:
--   · el secreto de SU webhook de Fathom (`whsec_…`), cifrado como los tokens;
--   · el sufijo de sus llamadas de venta: el título es «[nombre] - [sufijo]». Nulo = «ARIA», que es lo que trae el
--     calendario del snapshot.
--
-- Su webhook es `/api/fathom/webhook?empresa=[org]&clave=[firma de la dirección]` (lib/fathom/deLaEmpresa.ts). ARIA no
-- cambia: sin `?empresa=`, todo sigue como en la 116 (el secreto de Vercel y la organización principal).
--
-- Sin permisos nuevos: `app_identidad` ya tiene select/insert/update/delete sobre la tabla entera (006).
-- ═════════════════════════════════════════════════════════════════════════════

alter table identidad.organizaciones_credenciales
  add column if not exists fathom_secreto_cifrado text,
  add column if not exists fathom_sufijo text;

alter table identidad.organizaciones_credenciales
  drop constraint if exists organizaciones_credenciales_fathom_sufijo_valido;
alter table identidad.organizaciones_credenciales
  add constraint organizaciones_credenciales_fathom_sufijo_valido
  check (fathom_sufijo is null or char_length(btrim(fathom_sufijo)) between 1 and 40);
-- Que tenga una letra lo mira la ruta con `\p{L}`: `[[:alpha:]]` depende del ctype de la base y en una con ctype C sólo
-- reconoce letras ASCII («Ñú» pasaría la ruta y chocaría acá con un 500).

comment on column identidad.organizaciones_credenciales.fathom_secreto_cifrado is
  'El secreto del webhook de Fathom de la empresa (whsec_…), cifrado con CLAVE_MAESTRA (143). Varios separados por coma, para rotarlo. ARIA usa FATHOM_SECRETO_WEBHOOK de Vercel.';
comment on column identidad.organizaciones_credenciales.fathom_sufijo is
  'Lo que va después del guion en el título de una llamada de venta: «[nombre] - [sufijo]» (143). Nulo = ARIA.';
