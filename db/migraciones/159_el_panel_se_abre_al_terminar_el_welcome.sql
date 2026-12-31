-- 159 · El panel se abre al terminar el Welcome (rediseño del panel, V3, 2026-12-31).
--
-- Decisión del usuario (2026-12-30): el comprador no usa el sistema antes de terminar su onboarding. Hasta hoy el panel se le
-- abría al ACTIVAR su acceso; ahora, al ENVIAR su Welcome.
--
-- La marca va en el VÍNCULO de la compra —el del cliente final (145) y el de la empresa que le compró a ARIA (152)— y no en la
-- persona ni en la empresa: una empresa creada a mano no tiene vínculo, así que nunca se le cierra nada.
--
-- «false» por omisión es lo que separa a los de antes de los nuevos: quien ya activó, haya enviado o no, conserva su panel sin
-- que haya que rellenar nada. La activación nueva la pone en «true» (`lib/welcome/activar.ts`) y el envío la vuelve a «false».
-- Reabrir un Welcome o permitir otra cita no la tocan.
--
-- Va ANTES que el código: la sesión la lee en cada petición. El código de antes la ignora. Reaplicable.
-- ═════════════════════════════════════════════════════════════════════════════

alter table identidad.compradores add column if not exists panel_cerrado boolean not null default false;
alter table identidad.empresas_compradoras add column if not exists panel_cerrado boolean not null default false;

comment on column identidad.compradores.panel_cerrado is
  'El comprador activó su acceso y todavía no envió su Welcome (159): hasta que lo envíe sólo entra a /welcome. Quien activó antes de la 159 está en false.';
comment on column identidad.empresas_compradoras.panel_cerrado is
  'La empresa que le compró a ARIA todavía no envió su Welcome (159). Con otra compra ya abierta, su panel sigue abierto.';

-- Sólo esta columna: el vínculo no se edita.
grant update (panel_cerrado) on identidad.compradores to app_identidad;
grant update (panel_cerrado) on identidad.empresas_compradoras to app_identidad;
