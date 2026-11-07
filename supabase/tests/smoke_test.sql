-- =====================================================================
--  Prueba de humo de Amigo Secreto
--
--  Pégala completa en Supabase → SQL Editor y ejecútala.
--  Simula una familia de 5 personas y comprueba las reglas del juego.
--  Todo ocurre dentro de una transacción que se revierte al final, así que
--  no deja datos de prueba.
--
--  Resultado esperado: un error que empieza con  "OK: todas las pruebas pasaron".
--  Si algo falla, el error empieza con "FAIL" o con "Assert failure".
-- =====================================================================

create or replace function pg_temp.hint_of(p_sql text) returns text
language plpgsql as $$
declare
  v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return coalesce(v_hint, 'sql:' || sqlstate);
end $$;

do $$
declare
  v_code text;
  tok    jsonb := '{}';
  sts    jsonb := '{}';
  real   jsonb := '{}';
  tmap   jsonb := '{}';
  r      jsonb;
  st     jsonb;
  k      text;
  o      text;
  tgt    text;
  own    text;
  seen   text[] := '{}';
  allnm  text[] := '{}';
begin
  -- 1. Crear sala y unirse ---------------------------------------------
  r := public.create_room('Navidad', 'Ana', array['Libro', 'Taza', 'Calcetines']);
  v_code := r->>'code';
  tok := tok || jsonb_build_object('Ana', r->>'token');
  assert v_code ~ '^[A-Z0-9]{5}$', 'el código de sala tiene formato inválido';

  r := public.join_room(v_code, 'Beto', array['Beto 1', 'Beto 2', 'Beto 3']);
  tok := tok || jsonb_build_object('Beto', r->>'token');

  assert pg_temp.hint_of(format('select public.start_draw(%L,%L)', v_code, tok->>'Ana')) = 'bad',
         'FAIL: con 2 personas no debería poder sortear';

  r := public.join_room(lower(v_code), 'Carla', array['Carla 1', 'Carla 2', 'Carla 3']);
  tok := tok || jsonb_build_object('Carla', r->>'token');

  -- 2. Validaciones ----------------------------------------------------
  foreach o in array array['ana', 'Ána', 'ANA '] loop
    assert pg_temp.hint_of(format('select public.join_room(%L,%L,array[''x'',''y'',''z''])', v_code, o)) = 'conflict',
           'FAIL: "' || o || '" debería contar como nombre repetido';
  end loop;
  assert pg_temp.hint_of(format('select public.join_room(%L,''Zoe'',array[''solo uno'','''',''''])', v_code)) = 'bad',
         'FAIL: faltan regalos y debería rechazarlo';
  assert pg_temp.hint_of(format('select public.join_room(%L,''   '',array[''a'',''b'',''c''])', v_code)) = 'bad',
         'FAIL: nombre vacío debería rechazarse';
  assert pg_temp.hint_of(format('select public.room_status(%L,''falso'')', v_code)) = 'auth',
         'FAIL: token falso debería dar auth';
  assert pg_temp.hint_of('select public.room_status(''ZZZZZ'',''x'')') = 'notfound',
         'FAIL: sala inexistente debería dar notfound';
  assert pg_temp.hint_of(format('select public.start_draw(%L,%L)', v_code, tok->>'Beto')) = 'forbidden',
         'FAIL: un participante normal no puede comenzar';
  assert pg_temp.hint_of(format('select public.leave_room(%L,%L)', v_code, tok->>'Ana')) = 'bad',
         'FAIL: el admin no puede salirse';

  -- Salir de la sala y volver a entrar
  r := public.join_room(v_code, 'Dani', array['Dani 1', 'Dani 2', 'Dani 3']);
  assert pg_temp.hint_of(format('select public.leave_room(%L,%L)', v_code, r->>'token')) = 'ok',
         'FAIL: un participante sí puede salirse';
  r := public.join_room(v_code, 'Dani', array['Dani 1', 'Dani 2', 'Dani 3']);
  tok := tok || jsonb_build_object('Dani', r->>'token');

  r := public.join_room(v_code, 'Eli', array['Eli 1', 'Eli 2', 'Eli 3']);
  tok := tok || jsonb_build_object('Eli', r->>'token');

  -- Editar datos (y no poder quitarle el nombre a otro)
  perform public.update_me(v_code, tok->>'Eli', 'Elisa', array['Elisa 1', 'Elisa 2', 'Elisa 3']);
  assert pg_temp.hint_of(format('select public.update_me(%L,%L,''beto'',array[''a'',''b'',''c''])', v_code, tok->>'Eli')) = 'conflict',
         'FAIL: no se puede tomar el nombre de otro';

  -- 3. Antes del sorteo: el admin ve la cantidad, nunca nombres ajenos ---
  st := public.room_status(v_code, tok->>'Ana');
  assert (st->>'count')::int = 5, 'FAIL: deberían ser 5 participantes';
  assert (st->'me'->>'isAdmin')::boolean, 'FAIL: Ana debería ser admin';
  assert not (st ? 'assignment'), 'FAIL: aún no debería haber asignación';
  foreach o in array array['Beto', 'Carla', 'Dani', 'Elisa'] loop
    assert position(o in st::text) = 0, 'FAIL: el admin ve a ' || o || ' antes del sorteo';
  end loop;

  -- 4. Sorteo ----------------------------------------------------------
  perform public.start_draw(v_code, tok->>'Ana');

  for k in select jsonb_object_keys(tok) loop
    st := public.room_status(v_code, tok->>k);
    assert st->>'status' = 'started', 'FAIL: la sala debería estar iniciada';
    sts := sts || jsonb_build_object(k, st);
    own := st->'me'->>'name';
    real := real || jsonb_build_object(k, own);
    allnm := allnm || own;
  end loop;

  for k in select jsonb_object_keys(tok) loop
    st  := sts->k;
    own := real->>k;
    tgt := st->'assignment'->>'name';
    assert tgt is not null, 'FAIL: ' || own || ' no tiene amigo secreto';
    assert tgt <> own, 'FAIL: ' || own || ' se sacó a sí mismo';
    assert (st->'assignment'->'wishes') = (
             select to_jsonb(wishes) from private.participants where room_code = v_code and name = tgt),
           'FAIL: los regalos mostrados no son los de ' || tgt;
    seen := seen || tgt;
    tmap := tmap || jsonb_build_object(own, tgt);

    foreach o in array allnm loop
      if o <> own and o <> tgt then
        assert position(o in st::text) = 0, 'FAIL: ' || own || ' puede ver a ' || o;
      end if;
    end loop;
  end loop;

  assert (select array_agg(x order by x) from unnest(seen) x) = (select array_agg(x order by x) from unnest(allnm) x),
         'FAIL: cada persona debe recibir exactamente un regalo';

  for k in select jsonb_object_keys(tmap) loop
    assert tmap->>(tmap->>k) <> k, 'FAIL: ' || k || ' y ' || (tmap->>k) || ' se regalan entre sí';
  end loop;

  -- 5. Sala bloqueada tras el sorteo -------------------------------------
  assert pg_temp.hint_of(format('select public.join_room(%L,''Tarde'',array[''a'',''b'',''c''])', v_code)) = 'conflict',
         'FAIL: no se puede entrar después del sorteo';
  assert pg_temp.hint_of(format('select public.update_me(%L,%L,''X'',array[''a'',''b'',''c''])', v_code, tok->>'Beto')) = 'conflict',
         'FAIL: no se puede editar después del sorteo';
  assert pg_temp.hint_of(format('select public.start_draw(%L,%L)', v_code, tok->>'Ana')) = 'conflict',
         'FAIL: no se puede sortear dos veces';
  assert pg_temp.hint_of(format('select public.leave_room(%L,%L)', v_code, tok->>'Beto')) = 'conflict',
         'FAIL: no se puede salir después del sorteo';

  -- 6. Permisos: el navegador (rol anon) no lee las tablas, solo usa las funciones
  set local role anon;

  begin
    perform count(*) from private.participants;
    raise exception 'FAIL: anon pudo leer private.participants';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform private.fold_name('x');
    raise exception 'FAIL: anon pudo llamar funciones internas';
  exception when insufficient_privilege then
    null;
  end;

  perform public.room_status(v_code, tok->>'Ana');  -- las funciones públicas sí funcionan
  reset role;

  -- La app no usa inicio de sesión de Supabase: el rol "authenticated" tampoco entra.
  set local role authenticated;
  begin
    perform public.room_status(v_code, tok->>'Ana');
    raise exception 'FAIL: authenticated no debería poder llamar la API';
  exception when insufficient_privilege then
    null;
  end;
  reset role;

  raise exception 'OK: todas las pruebas pasaron (sala %, % personas). Se revirtieron los datos de prueba.',
    v_code, jsonb_array_length(to_jsonb(allnm));
end $$;
