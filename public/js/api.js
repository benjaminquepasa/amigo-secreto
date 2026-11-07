// Comunicación con Supabase.
//
// Cada acción del juego es una función de Postgres (ver supabase/migrations).
// Se llaman por HTTP con la API REST de Supabase, sin librerías externas.
(() => {
  'use strict';

  const cfg = window.AMIGO_CONFIG || {};

  // La base de datos marca cada error con un "hint"; aquí lo convertimos a un código HTTP
  // para que la interfaz sepa si la sesión dejó de ser válida (401/404) o fue otro problema.
  const HINT_STATUS = { auth: 401, notfound: 404, forbidden: 403, conflict: 409, bad: 400 };

  async function rpc(name, args) {
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_KEY) {
      throw new Error('Falta configurar Supabase en public/js/config.js');
    }

    let res;
    try {
      res = await fetch(`${cfg.SUPABASE_URL}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.SUPABASE_KEY },
        body: JSON.stringify(args),
      });
    } catch {
      const err = new Error('No pudimos conectarnos. Revisa tu internet e inténtalo de nuevo.');
      err.network = true;
      throw err;
    }

    let data = null;
    try {
      data = await res.json();
    } catch {
      /* sin cuerpo */
    }

    if (!res.ok) {
      // P0001 = error lanzado a propósito por nuestras funciones, con mensaje en español.
      const ours = data && data.code === 'P0001';
      const err = new Error(
        ours
          ? data.message
          : res.status === 429
            ? 'Demasiados intentos seguidos. Espera un minuto.'
            : 'Algo salió mal. Inténtalo otra vez.'
      );
      err.status = ours ? HINT_STATUS[data.hint] || 400 : 500;
      throw err;
    }
    return data;
  }

  window.AmigoAPI = {
    createRoom: ({ title, name, wishes }) =>
      rpc('create_room', { p_title: title, p_name: name, p_wishes: wishes }),

    joinRoom: (code, { name, wishes }) =>
      rpc('join_room', { p_code: code, p_name: name, p_wishes: wishes }),

    status: (code, token) => rpc('room_status', { p_code: code, p_token: token }),

    updateMe: (code, token, { name, wishes }) =>
      rpc('update_me', { p_code: code, p_token: token, p_name: name, p_wishes: wishes }),

    leave: (code, token) => rpc('leave_room', { p_code: code, p_token: token }),

    start: (code, token) => rpc('start_draw', { p_code: code, p_token: token }),
  };
})();
