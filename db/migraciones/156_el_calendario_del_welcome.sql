-- 156 · El calendario del Welcome de cada empresa, y cuándo agendó el comprador.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (pedido del usuario, 2026-12-29)
--
-- Al terminar su Welcome, el comprador agenda la llamada de inicio. Sólo ARIA tenía ese calendario, escrito en el código. Cada
-- empresa agenda en el suyo: lo guarda en Conexiones, al lado de su página de captación (147), y sus compradores lo ven al
-- enviar. Es de la cuenta de la EMPRESA: la de un cliente (nivel 3) es la final y no le da un Welcome a nadie.
--
-- `agendado_el`: desde ahí el calendario ya no se muestra, para que no agende dos veces. Lo pone la plataforma cuando el
-- calendario avisa que terminó, cuando el comprador dice que ya agendó, o cuando su cita aparece en GoHighLevel
-- (`lib/onboarding/agenda.ts`). «Reabrir» no lo toca: corregir una respuesta no es volver a agendar. Lo suelta su empresa, aparte.
-- ═════════════════════════════════════════════════════════════════════════════

alter table identidad.cuentas add column if not exists calendario_del_welcome text;
alter table identidad.cuentas drop constraint if exists cuentas_calendario_del_welcome_https;
alter table identidad.cuentas add constraint cuentas_calendario_del_welcome_https check (
  calendario_del_welcome is null
  or (calendario_del_welcome ~ '^https://[^[:space:]]+$' and length(calendario_del_welcome) <= 500)
);
comment on column identidad.cuentas.calendario_del_welcome is
  'El calendario donde el comprador agenda su llamada de inicio al terminar el Welcome (156). Sólo https, y sólo en la cuenta por omisión de la empresa. Vacío = no se le muestra ninguno.';

alter table negocio.onboardings add column if not exists agendado_el timestamptz;
comment on column negocio.onboardings.agendado_el is
  'Cuándo se supo que el comprador agendó su llamada de inicio (156). Con esto el Welcome ya no le muestra el calendario. Lo suelta su empresa desde el panel.';
grant update (agendado_el) on negocio.onboardings to app_inquilino;
