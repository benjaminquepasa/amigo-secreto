-- =====================================================================
--  Amigo Secreto · esquema y funciones
--
--  Seguridad: las tablas viven en el esquema "private", que la API pública
--  de Supabase NO expone. La única puerta de entrada son las funciones del
--  final (esquema "public"): validan el token secreto de cada persona y
--  solo devuelven lo que esa persona puede ver:
--    · antes del sorteo: sus propios datos y cuántos participantes hay
--    · después del sorteo: además, a quién le toca (y sus regalos)
--  Nadie, ni el admin, puede leer los nombres ni los regalos de los demás.
-- =====================================================================

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------
--  Utilidades internas
-- ---------------------------------------------------------------------

create or replace function private.min_players() returns int
language sql immutable as $$ select 3 $$;

create or replace function private.max_players() returns int
language sql immutable as $$ select 30 $$;

-- Lanza un error con un mensaje en español y un "hint" que el frontend
-- traduce a un tipo de error (auth, notfound, forbidden, conflict, bad).
create or replace function private.fail(p_message text, p_kind text default 'bad')
returns void language plpgsql as $$
begin
  raise exception '%', p_message using hint = p_kind;
end $$;

-- Quita caracteres de control, junta espacios y recorta el largo.
create or replace function private.clean_text(p_text text, p_max int)
returns text language sql immutable as $$
  select btrim(left(
    btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g')),
    p_max
  ))
$$;

-- Para comparar nombres sin importar mayúsculas ni tildes ("Ána" = "ana").
create or replace function private.fold_name(p_name text)
returns text language sql immutable as $$
  select translate(lower(p_name),
                   'áàäâãéèëêíìïîóòöôõúùüûñç',
                   'aaaaaeeeeiiiiooooouuuunc')
$$;

create or replace function private.clean_name(p_name text)
returns text language plpgsql as $$
declare
  v text := private.clean_text(p_name, 30);
begin
  if v = '' then
    perform private.fail('Escribe tu nombre.');
  end if;
  return v;
end $$;

create or replace function private.clean_wishes(p_wishes text[])
returns text[] language plpgsql as $$
declare
  v text[];
begin
  select coalesce(array_agg(s.w order by s.ord), '{}')
    into v
    from (
      select private.clean_text(x, 80) as w, ord
      from unnest(coalesce(p_wishes, '{}')) with ordinality as t(x, ord)
    ) s
   where s.w <> '';

  if cardinality(v) < 3 then
    perform private.fail('Escribe las 3 cosas que te gustaría recibir.');
  end if;
  return v[1:3];
end $$;

-- Código de sala de 5 caracteres, sin 0/O ni 1/I/L para dictarlo fácil.
create or replace function private.new_code()
returns text language plpgsql as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes bytea := uuid_send(gen_random_uuid());
  result text := '';
  i int;
begin
  for i in 0..4 loop
    result := result || substr(alphabet, 1 + (get_byte(bytes, i) % length(alphabet)), 1);
  end loop;
  return result;
end $$;

-- Token secreto de cada persona (64 caracteres hexadecimales aleatorios).
create or replace function private.new_token()
returns text language sql as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
$$;

-- ---------------------------------------------------------------------
--  Tablas
-- ---------------------------------------------------------------------

create table if not exists private.rooms (
  code        text primary key check (code ~ '^[A-Z0-9]{5}$'),
  title       text not null default 'Amigo Secreto',
  status      text not null default 'waiting' check (status in ('waiting', 'started')),
  created_at  timestamptz not null default now(),
  started_at  timestamptz
);

create table if not exists private.participants (
  id         uuid primary key default gen_random_uuid(),
  room_code  text not null references private.rooms (code) on delete cascade,
  token      text not null unique,
  name       text not null,
  wishes     text[] not null check (cardinality(wishes) = 3),
  is_admin   boolean not null default false,
  target_id  uuid unique references private.participants (id) on delete set null,
  joined_at  timestamptz not null default now(),
  check (target_id is distinct from id)
);

create index if not exists participants_room_idx on private.participants (room_code);

-- Dos personas de la misma sala no pueden llamarse igual.
create unique index if not exists participants_room_name_key
  on private.participants (room_code, private.fold_name(name));

-- Defensa extra: aunque algún día se exponga el esquema por error, sin
-- políticas nadie puede leer ni escribir directamente.
alter table private.rooms enable row level security;
alter table private.participants enable row level security;

-- ---------------------------------------------------------------------
--  Ayudantes que usan las tablas
-- ---------------------------------------------------------------------

create or replace function private.lock_room(p_code text, p_lock boolean)
returns private.rooms language plpgsql as $$
declare
  r private.rooms;
  v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if p_lock then
    select * into r from private.rooms where code = v_code for update;
  else
    select * into r from private.rooms where code = v_code;
  end if;

  if not found then
    perform private.fail('No encontramos esa sala. Revisa el código.', 'notfound');
  end if;
  return r;
end $$;

create or replace function private.authenticate(p_room private.rooms, p_token text)
returns private.participants language plpgsql as $$
declare
  p private.participants;
begin
  select * into p
    from private.participants
   where room_code = p_room.code
     and token = coalesce(p_token, '');

  if not found then
    perform private.fail('Tu sesión no es válida en esta sala.', 'auth');
  end if;
  return p;
end $$;

create or replace function private.require_waiting(p_room private.rooms)
returns void language plpgsql as $$
begin
  if p_room.status <> 'waiting' then
    perform private.fail('El sorteo ya comenzó, ya no se puede cambiar nada.', 'conflict');
  end if;
end $$;

create or replace function private.assert_name_free(p_code text, p_name text, p_except uuid)
returns void language plpgsql as $$
begin
  if exists (
    select 1
      from private.participants
     where room_code = p_code
       and private.fold_name(name) = private.fold_name(p_name)
       and id is distinct from p_except
  ) then
    perform private.fail('Ya hay alguien con ese nombre en la sala. Agrega una inicial o apellido.', 'conflict');
  end if;
end $$;

-- ---------------------------------------------------------------------
--  API pública (lo único que puede llamar el navegador)
-- ---------------------------------------------------------------------

-- Crea la sala. Quien la crea queda como admin y como participante.
create or replace function public.create_room(p_title text, p_name text, p_wishes text[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_name   text := private.clean_name(p_name);
  v_wishes text[] := private.clean_wishes(p_wishes);
  v_title  text := coalesce(nullif(private.clean_text(p_title, 40), ''), 'Amigo Secreto');
  v_token  text := private.new_token();
  v_code   text;
  v_tries  int := 0;
begin
  loop
    v_code := private.new_code();
    begin
      insert into private.rooms (code, title) values (v_code, v_title);
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 20 then
        perform private.fail('No se pudo generar un código de sala. Inténtalo otra vez.');
      end if;
    end;
  end loop;

  insert into private.participants (room_code, token, name, wishes, is_admin)
  values (v_code, v_token, v_name, v_wishes, true);

  return jsonb_build_object('code', v_code, 'token', v_token);
end $$;

-- Se une a una sala con nombre y 3 regalos.
create or replace function public.join_room(p_code text, p_name text, p_wishes text[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_room   private.rooms;
  v_name   text;
  v_wishes text[];
  v_token  text := private.new_token();
begin
  v_room := private.lock_room(p_code, true);
  perform private.require_waiting(v_room);

  if (select count(*) from private.participants where room_code = v_room.code) >= private.max_players() then
    perform private.fail(format('La sala está llena (máximo %s personas).', private.max_players()), 'conflict');
  end if;

  v_name := private.clean_name(p_name);
  v_wishes := private.clean_wishes(p_wishes);
  perform private.assert_name_free(v_room.code, v_name, null);

  insert into private.participants (room_code, token, name, wishes)
  values (v_room.code, v_token, v_name, v_wishes);

  return jsonb_build_object('code', v_room.code, 'token', v_token);
end $$;

-- Lo ÚNICO que ve cada persona: sus datos, cuántos hay y (al final) a quién le toca.
-- Nunca devuelve nombres ni regalos de otros participantes antes del sorteo.
create or replace function public.room_status(p_code text, p_token text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_room   private.rooms;
  v_me     private.participants;
  v_target private.participants;
  v_count  int;
  v_out    jsonb;
begin
  v_room := private.lock_room(p_code, false);
  v_me := private.authenticate(v_room, p_token);

  select count(*) into v_count from private.participants where room_code = v_room.code;

  v_out := jsonb_build_object(
    'code', v_room.code,
    'title', v_room.title,
    'status', v_room.status,
    'count', v_count,
    'minPlayers', private.min_players(),
    'maxPlayers', private.max_players(),
    'me', jsonb_build_object('name', v_me.name, 'wishes', to_jsonb(v_me.wishes), 'isAdmin', v_me.is_admin)
  );

  if v_room.status = 'started' then
    select * into v_target from private.participants where id = v_me.target_id;
    v_out := v_out || jsonb_build_object(
      'assignment',
      case when v_target.id is null then null
           else jsonb_build_object('name', v_target.name, 'wishes', to_jsonb(v_target.wishes))
      end
    );
  end if;

  return v_out;
end $$;

-- Edita tus propios datos (solo antes del sorteo).
create or replace function public.update_me(p_code text, p_token text, p_name text, p_wishes text[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_room   private.rooms;
  v_me     private.participants;
  v_name   text;
  v_wishes text[];
begin
  v_room := private.lock_room(p_code, true);
  v_me := private.authenticate(v_room, p_token);
  perform private.require_waiting(v_room);

  v_name := private.clean_name(p_name);
  v_wishes := private.clean_wishes(p_wishes);
  perform private.assert_name_free(v_room.code, v_name, v_me.id);

  update private.participants set name = v_name, wishes = v_wishes where id = v_me.id;
  return jsonb_build_object('ok', true);
end $$;

-- Salir de la sala (el admin no puede; solo antes del sorteo).
create or replace function public.leave_room(p_code text, p_token text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_room private.rooms;
  v_me   private.participants;
begin
  v_room := private.lock_room(p_code, true);
  v_me := private.authenticate(v_room, p_token);
  perform private.require_waiting(v_room);

  if v_me.is_admin then
    perform private.fail('Quien creó la sala no puede salirse.');
  end if;

  delete from private.participants where id = v_me.id;
  return jsonb_build_object('ok', true);
end $$;

-- Hace el sorteo (solo el admin, con mínimo 3 personas).
--
-- Se mezcla la lista y cada uno le regala al siguiente (el último al primero).
-- Así nadie se saca a sí mismo y nunca quedan dos personas regalándose entre sí.
create or replace function public.start_draw(p_code text, p_token text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_room  private.rooms;
  v_me    private.participants;
  v_count int;
begin
  v_room := private.lock_room(p_code, true);
  v_me := private.authenticate(v_room, p_token);

  if not v_me.is_admin then
    perform private.fail('Solo quien creó la sala puede comenzar el sorteo.', 'forbidden');
  end if;
  perform private.require_waiting(v_room);

  select count(*) into v_count from private.participants where room_code = v_room.code;
  if v_count < private.min_players() then
    perform private.fail(format('Se necesitan al menos %s personas para sortear.', private.min_players()));
  end if;

  with shuffled as materialized (
    select id,
           row_number() over (order by gen_random_uuid()) as rn,
           count(*) over () as n
      from private.participants
     where room_code = v_room.code
  )
  update private.participants p
     set target_id = t.id
    from shuffled s
    join shuffled t on t.rn = (s.rn % s.n) + 1
   where p.id = s.id;

  update private.rooms set status = 'started', started_at = now() where code = v_room.code;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
--  Permisos: el navegador (rol "anon") solo puede llamar las 6 funciones.
-- ---------------------------------------------------------------------

revoke all on all functions in schema private from public, anon, authenticated;

revoke all on function public.create_room(text, text, text[]) from public;
revoke all on function public.join_room(text, text, text[]) from public;
revoke all on function public.room_status(text, text) from public;
revoke all on function public.update_me(text, text, text, text[]) from public;
revoke all on function public.leave_room(text, text) from public;
revoke all on function public.start_draw(text, text) from public;

grant execute on function public.create_room(text, text, text[]) to anon, authenticated;
grant execute on function public.join_room(text, text, text[]) to anon, authenticated;
grant execute on function public.room_status(text, text) to anon, authenticated;
grant execute on function public.update_me(text, text, text, text[]) to anon, authenticated;
grant execute on function public.leave_room(text, text) to anon, authenticated;
grant execute on function public.start_draw(text, text) to anon, authenticated;
