-- 138 · La contraseña temporal vence.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (análisis del nivel 2, tanda C, 2026-12-16)
--
-- El alta de una persona y el restablecimiento le dan una contraseña temporal con `debe_cambiar_password = true`, y
-- nada más: no había ni columna ni comprobación de vencimiento. Una temporal mandada por chat a un cliente que nunca
-- entra seguía sirviendo meses después para quien la leyera; esa persona la cambiaba y entraba con la cuenta de la
-- empresa.
--
-- Desde ahora la base anota cuándo se emitió (`temporal_emitida_el`) y el login rechaza una temporal de más de 7 días
-- (`app/api/auth/login/route.ts`, código `temporal_vencida`). Se arregla pidiendo una nueva.
--
-- ─── POR QUÉ UN DISPARADOR Y NO DOS LÍNEAS EN LAS RUTAS ─────────────────────
--
-- Las temporales no las emiten sólo las dos rutas del repositorio: el alta externa de n8n escribe personas con una
-- función de `postgres` que no está acá (comentarios de la 080 y la 087). Un disparador sella a todos los escritores,
-- también a los que no se ven. Sella cuando la persona queda con una temporal nueva (alta, o `debe_cambiar_password`
-- que pasa a verdadero, o un hash nuevo mientras sigue en verdadero) y limpia cuando deja de tenerla.
--
-- ─── SIN RELLENO ────────────────────────────────────────────────────────────
--
-- Las personas que hoy ya tienen una temporal quedan con la columna en nulo, y el login trata el nulo como «no
-- vence»: no se encierra a nadie el día de la subida. Vencen las que se emitan desde ahora.
-- ═════════════════════════════════════════════════════════════════════════════

alter table identidad.usuarios add column if not exists temporal_emitida_el timestamptz;

comment on column identidad.usuarios.temporal_emitida_el is
  'Cuándo se emitió la contraseña temporal vigente (138). La sella el disparador usuarios_sellan_la_temporal; nulo = sin temporal, o una de antes de la 138 (no vence).';

create or replace function identidad._sellar_la_temporal() returns trigger
language plpgsql
as $$
begin
  if new.debe_cambiar_password then
    if tg_op = 'INSERT'
       or not old.debe_cambiar_password
       or new.password_hash is distinct from old.password_hash then
      new.temporal_emitida_el := now();
    end if;
  else
    new.temporal_emitida_el := null;
  end if;
  return new;
end;
$$;

comment on function identidad._sellar_la_temporal() is
  'Sella temporal_emitida_el cuando la persona recibe una contraseña temporal y lo limpia cuando la cambia (138).';

drop trigger if exists usuarios_sellan_la_temporal on identidad.usuarios;
create trigger usuarios_sellan_la_temporal
  before insert or update of debe_cambiar_password, password_hash on identidad.usuarios
  for each row execute function identidad._sellar_la_temporal();
