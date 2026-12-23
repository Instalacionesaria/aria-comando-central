-- ═════════════════════════════════════════════════════════════════════════════
-- 150 · EL FATHOM DE CADA CLIENTE (el nivel 3, 2026-12-23)
--
-- Decisión del usuario: la cuenta de nivel 3 conecta lo mismo que una empresa de nivel 2. El token y la subcuenta de un
-- cliente ya tenían dónde ir (`identidad.cuentas_credenciales`, 080); el Fathom no: la 143 lo guardó por empresa.
--
-- Las mismas dos columnas que la 143, en la cuenta. Su webhook es `/api/fathom/webhook?cuenta=[cuenta]&clave=[firma]`
-- (`lib/fathom/deLaEmpresa.ts`), y sus grabaciones se buscan y se guardan SÓLO en esa cuenta. El de la empresa no cambia.
--
-- ── UNA GRABACIÓN POR FATHOM, Y NO POR EMPRESA ─────────────────────────────
--
-- La 116 guardaba una recepción por `(org_id, recording_id)`. Con un Fathom por cliente, la grabación que mandara uno
-- taparía en silencio la de otro con el mismo id: si conectan la misma cuenta de Fathom, o si un cliente firma un envío
-- con el id de una grabación ajena. `origen` dice de qué Fathom llegó: `empresa` (el de la empresa, o el de ARIA) o el id
-- de la cuenta del cliente, y la idempotencia es por origen.
--
-- La restricción vieja la quita la 151, DESPUÉS de desplegar: el código anterior la nombra en su `on conflict`, y sin
-- ella el webhook de Fathom de ARIA fallaría entre la migración y el despliegue.
--
-- Sin permisos nuevos: `app_identidad` ya lee y escribe la tabla entera (080).
-- ═════════════════════════════════════════════════════════════════════════════

alter table identidad.cuentas_credenciales
  add column if not exists fathom_secreto_cifrado text,
  add column if not exists fathom_sufijo text;

alter table identidad.cuentas_credenciales
  drop constraint if exists cuentas_credenciales_fathom_sufijo_valido;
alter table identidad.cuentas_credenciales
  add constraint cuentas_credenciales_fathom_sufijo_valido
  check (fathom_sufijo is null or char_length(btrim(fathom_sufijo)) between 1 and 40);

comment on column identidad.cuentas_credenciales.fathom_secreto_cifrado is
  'El secreto del webhook de Fathom del cliente (whsec_…), cifrado con CLAVE_MAESTRA (150). El de la empresa está en organizaciones_credenciales (143).';
comment on column identidad.cuentas_credenciales.fathom_sufijo is
  'Lo que va después del guion en el título de una llamada de venta del cliente: «[nombre] - [sufijo]» (150). Nulo = ARIA.';

alter table negocio.recepciones_de_fathom
  add column if not exists origen text not null default 'empresa';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'recepciones_de_fathom_una_por_origen') then
    alter table negocio.recepciones_de_fathom
      add constraint recepciones_de_fathom_una_por_origen unique (org_id, origen, recording_id);
  end if;
end $$;
comment on column negocio.recepciones_de_fathom.origen is
  'De qué Fathom llegó (150): «empresa» (el de la empresa o el de ARIA) o el id de la cuenta del cliente. La idempotencia es por origen.';
