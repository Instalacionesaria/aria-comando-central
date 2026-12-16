-- 141 · La zona de la cita se comprueba sin la vista de zonas.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (subida de la 140, 2026-12-16)
--
-- La 140 comprobaba la zona de la cuenta con `exists (select 1 from pg_timezone_names …)` dentro de
-- negocio._fecha_de_la_cita. Esa vista lee los archivos de zonas del servidor en CADA consulta, y la función corre por
-- cada contacto que se sincroniza: el relleno de la 140 (9.316 filas) se cortó por el tiempo máximo de la sentencia, y
-- cada aviso de contacto pagaba esa lectura.
--
-- Ahora la zona se comprueba con la conversión misma (`now() at time zone v_local`) en un bloque que atrapa el error:
-- una zona que Postgres no conoce cae en Lima, igual que antes, sin leer ningún archivo. Lo demás de la función no
-- cambia.
-- ═════════════════════════════════════════════════════════════════════════════

create or replace function negocio._fecha_de_la_cita(p_fecha text, p_dia text default null, p_hora text default null,
  p_referencia timestamptz default null, p_zona text default 'America/Lima') returns timestamptz
language plpgsql stable security invoker set search_path = pg_catalog, pg_temp
as $$
declare
  v_ref    timestamptz := coalesce(p_referencia, now());
  -- La zona de la cuenta (140). Se comprueba abajo, sin la vista de zonas (141).
  v_local  text := coalesce(nullif(btrim(p_zona), ''), 'America/Lima');
  v_fuente text;
  v_t      text;
  v_m      text[];
  v_dia    integer;
  v_mes    integer;
  v_anio   integer;
  v_resto  text;
  v_h      integer;
  v_mi     integer;
  v_mer    text;
  v_zona   text;
  v_cand   timestamptz;
  v_mejor  timestamptz;
  v_anios  integer[];
  a        integer;
begin
  -- Una zona que Postgres no conoce cae en Lima: nunca rompe la sincronización. Con la conversión misma y no con
  -- `pg_timezone_names`, que lee los archivos de zonas en cada consulta (141).
  begin
    perform now() at time zone v_local;
  exception when others then
    v_local := 'America/Lima';
  end;
  foreach v_fuente in array array[p_fecha, p_dia] loop
    continue when nullif(btrim(coalesce(v_fuente, '')), '') is null;
    v_t := lower(translate(btrim(v_fuente), 'ÁÉÍÓÚÜáéíóúü', 'AEIOUUaeiouu'));
    v_t := regexp_replace(v_t, '\m(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\M', ' ', 'g');
    v_dia := null; v_mes := null; v_anio := null; v_resto := null;
    v_m := regexp_match(v_t, '([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(.*)$');
    if v_m is not null then
      v_anio := v_m[1]::integer; v_mes := v_m[2]::integer; v_dia := v_m[3]::integer; v_resto := v_m[4];
    else
      v_m := regexp_match(v_t, '([0-9]{1,2})/([0-9]{1,2})/([0-9]{4})(.*)$');
      if v_m is not null then
        v_dia := v_m[1]::integer; v_mes := v_m[2]::integer; v_anio := v_m[3]::integer; v_resto := v_m[4];
      else
        -- El día antes del mes: «9 de septiembre de 2026 15:00».
        v_m := regexp_match(v_t,
          '(^|[^0-9:])([0-9]{1,2})[[:space:]]+(de[[:space:]]+)?([a-z]{3,10})\.?([[:space:]]*,?[[:space:]]*(de|del)?[[:space:]]*([0-9]{4}))?(.*)$');
        if v_m is not null and negocio._mes_de_la_cita(v_m[4]) is not null then
          v_dia := v_m[2]::integer; v_mes := negocio._mes_de_la_cita(v_m[4]); v_anio := v_m[7]::integer; v_resto := v_m[8];
        else
          -- El mes antes del día: «sep. 2, 9:00 AM (-05)».
          v_m := regexp_match(v_t,
            '([a-z]{3,10})\.?[[:space:]]+([0-9]{1,2})(?![0-9:])([[:space:]]*,?[[:space:]]*(de|del)?[[:space:]]*([0-9]{4}))?(.*)$');
          if v_m is not null and negocio._mes_de_la_cita(v_m[1]) is not null then
            v_dia := v_m[2]::integer; v_mes := negocio._mes_de_la_cita(v_m[1]); v_anio := v_m[5]::integer; v_resto := v_m[6];
          end if;
        end if;
      end if;
    end if;
    continue when v_dia is null or v_mes is null;

    -- La hora: en lo que sigue a la fecha; si no está, la hora suelta.
    v_m := regexp_match(coalesce(v_resto, ''),
      '([0-9]{1,2})[[:space:]]*[:h][[:space:]]*([0-9]{2})[[:space:]]*((a\.?[[:space:]]*m|p\.?[[:space:]]*m)\.?(?![a-z]))?');
    if v_m is null then
      v_m := regexp_match(lower(coalesce(p_hora, '')),
        '([0-9]{1,2})[[:space:]]*[:h][[:space:]]*([0-9]{2})[[:space:]]*((a\.?[[:space:]]*m|p\.?[[:space:]]*m)\.?(?![a-z]))?');
    end if;
    -- Sin hora no se inventa la medianoche.
    if v_m is null then
      return null;
    end if;
    v_h := v_m[1]::integer; v_mi := v_m[2]::integer; v_mer := left(coalesce(v_m[3], ''), 1);
    if v_mer = 'p' and v_h < 12 then v_h := v_h + 12; end if;
    if v_mer = 'a' and v_h = 12 then v_h := 0; end if;
    if v_h > 23 or v_mi > 59 or v_dia < 1 or v_dia > 31 or v_mes < 1 or v_mes > 12 then
      return null;
    end if;
    -- Una zona escrita, como «(-05)» o «(-05:00)»; si no, la de la cuenta.
    v_m := regexp_match(coalesce(v_resto, ''), '\(([+-])([0-9]{1,2})(:?([0-9]{2}))?\)');
    v_zona := case when v_m is not null and v_m[2]::integer <= 14 and coalesce(v_m[4], '00')::integer <= 59
                then v_m[1] || lpad(v_m[2], 2, '0') || ':' || coalesce(v_m[4], '00') end;
    -- O la de un ISO, pegada a la hora: «…T20:00:00.000Z» o «…T15:00:00-03:00».
    if v_zona is null then
      v_m := regexp_match(coalesce(v_resto, ''), '[0-9]{2}(\.[0-9]+)?(z|([+-])([0-9]{2}):?([0-9]{2}))[[:space:]]*$');
      if v_m is not null and (v_m[2] = 'z' or (v_m[4]::integer <= 14 and v_m[5]::integer <= 59)) then
        v_zona := case when v_m[2] = 'z' then '+00:00' else v_m[3] || v_m[4] || ':' || v_m[5] end;
      end if;
    end if;

    v_anios := case when v_anio is not null then array[v_anio]
                    else array[extract(year from v_ref at time zone v_local)::integer - 1,
                               extract(year from v_ref at time zone v_local)::integer,
                               extract(year from v_ref at time zone v_local)::integer + 1] end;
    v_mejor := null;
    foreach a in array v_anios loop
      -- Un día que el mes no tiene (31 de febrero) no es una fecha: sin excepciones, que en un disparador cuestan.
      continue when a < 1900 or a > 2200
                 or v_dia > extract(day from (make_date(a, v_mes, 1) + interval '1 month - 1 day'))::integer;
      if v_zona is not null then
        v_cand := format('%s-%s-%s %s:%s:00%s', a, lpad(v_mes::text, 2, '0'), lpad(v_dia::text, 2, '0'),
                         lpad(v_h::text, 2, '0'), lpad(v_mi::text, 2, '0'), v_zona)::timestamptz;
      else
        v_cand := make_timestamp(a, v_mes, v_dia, v_h, v_mi, 0) at time zone v_local;
      end if;
      if v_mejor is null or abs(extract(epoch from v_cand - v_ref)) < abs(extract(epoch from v_mejor - v_ref)) then
        v_mejor := v_cand;
      end if;
    end loop;
    return v_mejor;
  end loop;
  return null;
end $$;
