-- =====================================================================
--  Endurecimiento tras revisar los avisos de seguridad de Supabase
--
--  1) Fija el search_path de las funciones internas (evita que alguien
--     las engañe creando objetos con el mismo nombre en otro esquema).
--  2) La app no usa inicio de sesión de Supabase, así que el rol
--     "authenticated" no necesita llamar a las funciones públicas.
--
--  Los avisos que quedan son esperados:
--   · "anon puede ejecutar SECURITY DEFINER": las 6 funciones públicas son
--     justamente la API del juego, y cada una valida el token de la persona.
--   · "RLS sin políticas" en private.*: es a propósito; nadie lee las
--     tablas directamente.
-- =====================================================================

alter function private.min_players() set search_path = '';
alter function private.max_players() set search_path = '';
alter function private.fail(text, text) set search_path = '';
alter function private.clean_text(text, int) set search_path = '';
alter function private.fold_name(text) set search_path = '';
alter function private.clean_name(text) set search_path = '';
alter function private.clean_wishes(text[]) set search_path = '';
alter function private.new_code() set search_path = '';
alter function private.new_token() set search_path = '';
alter function private.lock_room(text, boolean) set search_path = '';
alter function private.authenticate(private.rooms, text) set search_path = '';
alter function private.require_waiting(private.rooms) set search_path = '';
alter function private.assert_name_free(text, text, uuid) set search_path = '';

revoke execute on function public.create_room(text, text, text[]) from authenticated;
revoke execute on function public.join_room(text, text, text[]) from authenticated;
revoke execute on function public.room_status(text, text) from authenticated;
revoke execute on function public.update_me(text, text, text, text[]) from authenticated;
revoke execute on function public.leave_room(text, text) from authenticated;
revoke execute on function public.start_draw(text, text) from authenticated;
