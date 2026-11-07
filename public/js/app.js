(() => {
  'use strict';

  /* ============================== utilidades ============================== */

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const SESSION_KEY = 'amigo-secreto:sesion';
  const POLL_MS = 3000;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let session = loadSession(); // { code, token }
  let pollTimer = null;

  function loadSession() {
    try {
      const data = JSON.parse(localStorage.getItem(SESSION_KEY));
      return data && data.code && data.token ? data : null;
    } catch {
      return null;
    }
  }

  function saveSession(value) {
    session = value;
    try {
      if (value) localStorage.setItem(SESSION_KEY, JSON.stringify(value));
      else localStorage.removeItem(SESSION_KEY);
    } catch {
      /* modo privado: la sesión solo vive mientras la pestaña esté abierta */
    }
  }

  async function api(path, { method = 'GET', body, token } = {}) {
    let res;
    try {
      res = await fetch(`/api${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'X-Token': token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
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
      const err = new Error((data && data.error) || 'Algo salió mal. Inténtalo otra vez.');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  let toastTimer = null;
  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 2800);
  }

  /* ================================ vistas ================================ */

  const VIEWS = ['home', 'create', 'join', 'room', 'reveal'];

  function show(name) {
    VIEWS.forEach((v) => {
      $(`#view-${v}`).hidden = v !== name;
    });
    window.scrollTo({ top: 0 });
  }

  function inviteCode() {
    return (new URLSearchParams(location.search).get('sala') || '').trim().toUpperCase();
  }

  function go(name) {
    if (name === 'join') {
      const input = $('#form-join [name="code"]');
      if (!input.value) input.value = inviteCode();
    }
    show(name);
  }

  /* ============================ formularios ============================== */

  // Inserta "nombre + 3 regalos" en todos los formularios que lo necesitan.
  function mountFields() {
    const template = $('#tpl-fields');
    $$('.js-fields').forEach((slot) => slot.replaceChildren(template.content.cloneNode(true)));
  }

  function readProfile(form) {
    const data = new FormData(form);
    return {
      name: data.get('name') || '',
      wishes: [data.get('wish1'), data.get('wish2'), data.get('wish3')].map((w) => w || ''),
    };
  }

  function fillProfile(form, me) {
    form.elements.namedItem('name').value = me.name;
    me.wishes.forEach((wish, i) => {
      form.elements.namedItem(`wish${i + 1}`).value = wish;
    });
  }

  // Ejecuta la acción de un formulario mostrando errores y bloqueando el botón.
  async function submitForm(form, action) {
    const errorBox = $('.form-error', form);
    const buttons = $$('button[type="submit"]', form);
    errorBox.hidden = true;
    buttons.forEach((b) => (b.disabled = true));
    try {
      await action();
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.hidden = false;
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }

  /* ============================== sala / sorteo ============================ */

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(async () => {
      if (document.hidden) return;
      try {
        await refresh();
      } catch (err) {
        if (err.status === 401 || err.status === 404) dropSession('Esa sala ya no está disponible.');
        /* errores de red: se reintenta solo en el siguiente ciclo */
      }
    }, POLL_MS);
  }

  function dropSession(message) {
    stopPolling();
    saveSession(null);
    if (message) toast(message);
    show('home');
  }

  async function refresh() {
    const data = await api(`/rooms/${encodeURIComponent(session.code)}/status`, { token: session.token });
    render(data);
  }

  async function enterRoom() {
    stopPolling();
    try {
      await refresh();
    } catch (err) {
      if (err.status === 401 || err.status === 404) return dropSession('Esa sala ya no está disponible.');
      toast(err.message);
      return show('home');
    }
    if (!$('#view-reveal').hidden) return; // el sorteo ya se hizo: no hace falta seguir consultando
    startPolling();
  }

  function render(data) {
    if (data.status === 'started') {
      stopPolling();
      renderReveal(data);
      return;
    }
    renderRoom(data);
  }

  function renderRoom(data) {
    $('#room-title').textContent = data.title;
    $('#room-code').textContent = data.code;
    $('#count').textContent = data.count;

    // Solo círculos: nadie ve los nombres de los demás antes del sorteo.
    const dots = $('#dots');
    const shown = dots.children.length;
    if (shown !== data.count) {
      dots.replaceChildren(
        ...Array.from({ length: data.count }, (_, i) => {
          const dot = document.createElement('span');
          dot.style.setProperty('--i', i >= shown ? i - shown : 0);
          return dot;
        })
      );
    }

    const missing = data.minPlayers - data.count;
    $('#count-hint').textContent =
      missing > 0
        ? `Faltan ${missing} ${missing === 1 ? 'persona' : 'personas'} más para poder sortear (mínimo ${data.minPlayers}).`
        : 'Ya se puede sortear. Pueden seguir entrando hasta que el admin comience.';

    const isAdmin = data.me.isAdmin;
    $('#admin-box').hidden = !isAdmin;
    $('#wait-box').hidden = isAdmin;
    $('#btn-start').disabled = missing > 0;
    $('#btn-leave').hidden = isAdmin;

    $('#me-name').textContent = data.me.name;
    $('#me-wishes').replaceChildren(
      ...data.me.wishes.map((wish) => {
        const li = document.createElement('li');
        li.textContent = wish;
        return li;
      })
    );

    if ($('#view-room').hidden) show('room');
    renderRoom.me = data.me;
  }

  function renderReveal(data) {
    if ($('#view-reveal').hidden) {
      $('#reveal-closed').hidden = false;
      $('#reveal-open').hidden = true;
    }
    const target = data.assignment;
    $('#reveal-name').textContent = target ? target.name : '—';
    $('#reveal-wishes').replaceChildren(
      ...(target ? target.wishes : []).map((wish) => {
        const li = document.createElement('li');
        li.textContent = wish;
        return li;
      })
    );
    show('reveal');
  }

  /* ============================== eventos ================================= */

  function bindEvents() {
    $$('[data-go]').forEach((btn) => btn.addEventListener('click', () => go(btn.dataset.go)));

    // Crear sala (quien la crea queda como admin y como participante)
    $('#form-create').addEventListener('submit', (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      submitForm(form, async () => {
        const body = { title: new FormData(form).get('title') || '', ...readProfile(form) };
        const { code, token } = await api('/rooms', { method: 'POST', body });
        saveSession({ code, token });
        history.replaceState(null, '', location.pathname);
        form.reset();
        await enterRoom();
      });
    });

    // Unirse a una sala existente
    $('#form-join').addEventListener('submit', (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      submitForm(form, async () => {
        const code = String(new FormData(form).get('code') || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{3,10}$/.test(code)) throw new Error('Revisa el código de la sala.');
        const { token } = await api(`/rooms/${encodeURIComponent(code)}/join`, {
          method: 'POST',
          body: readProfile(form),
        });
        saveSession({ code, token });
        history.replaceState(null, '', location.pathname);
        form.reset();
        await enterRoom();
      });
    });

    // El código se escribe siempre en mayúsculas
    $('#form-join [name="code"]').addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });

    // Invitar: usa el menú de compartir del celular o copia el mensaje
    $('#btn-share').addEventListener('click', async () => {
      const code = session.code;
      const link = `${location.origin}/?sala=${code}`;
      const text = `¡Te invito a nuestro Amigo Secreto! 🎁\nEntra aquí: ${link}\nCódigo de la sala: ${code}`;
      try {
        if (navigator.share) {
          await navigator.share({ text });
        } else {
          await navigator.clipboard.writeText(text);
          toast('Invitación copiada 📋');
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        window.prompt('Copia la invitación y mándala por WhatsApp:', text);
      }
    });

    // Editar mis datos
    const editForm = $('#form-edit');
    $('#btn-edit').addEventListener('click', () => {
      fillProfile(editForm, renderRoom.me);
      $('#form-edit .form-error').hidden = true;
      editForm.hidden = false;
      $('#btn-edit').hidden = true;
      $('#me-summary').hidden = true;
    });
    const closeEdit = () => {
      editForm.hidden = true;
      $('#btn-edit').hidden = false;
      $('#me-summary').hidden = false;
    };
    $('#btn-cancel-edit').addEventListener('click', closeEdit);
    editForm.addEventListener('submit', (e) => {
      e.preventDefault();
      submitForm(editForm, async () => {
        await api(`/rooms/${encodeURIComponent(session.code)}/me`, {
          method: 'PUT',
          body: readProfile(editForm),
          token: session.token,
        });
        await refresh();
        closeEdit();
        toast('Datos guardados ✅');
      });
    });

    // Comenzar el sorteo (solo admin; el servidor también lo valida)
    $('#btn-start').addEventListener('click', async () => {
      const ok = window.confirm('¿Comenzar el sorteo?\n\nDespués nadie podrá entrar ni cambiar sus datos.');
      if (!ok) return;
      const btn = $('#btn-start');
      btn.disabled = true;
      try {
        await api(`/rooms/${encodeURIComponent(session.code)}/start`, {
          method: 'POST',
          token: session.token,
        });
        await refresh();
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
      }
    });

    // Salir de la sala
    $('#btn-leave').addEventListener('click', async () => {
      if (!window.confirm('¿Seguro que quieres salir de la sala?')) return;
      try {
        await api(`/rooms/${encodeURIComponent(session.code)}/me`, {
          method: 'DELETE',
          token: session.token,
        });
        dropSession('Saliste de la sala.');
      } catch (err) {
        toast(err.message);
      }
    });

    // Revelar / ocultar el resultado
    $('#btn-reveal').addEventListener('click', () => {
      $('#reveal-closed').hidden = true;
      $('#reveal-open').hidden = false;
      burstConfetti();
    });
    $('#btn-hide').addEventListener('click', () => {
      $('#reveal-open').hidden = true;
      $('#reveal-closed').hidden = false;
    });

    // Al volver a la pestaña, actualizar de inmediato
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && pollTimer) refresh().catch(() => {});
    });
  }

  /* ============================ efectos visuales ========================== */

  function makeSnow() {
    if (reduceMotion) return;
    const snow = $('#snow');
    const flakes = Array.from({ length: 34 }, () => {
      const flake = document.createElement('span');
      flake.className = 'flake';
      flake.style.setProperty('--x', `${Math.random() * 100}%`);
      flake.style.setProperty('--s', `${3 + Math.random() * 6}px`);
      flake.style.setProperty('--o', (0.25 + Math.random() * 0.55).toFixed(2));
      flake.style.setProperty('--d', `${9 + Math.random() * 12}s`);
      flake.style.setProperty('--delay', `${-Math.random() * 20}s`);
      return flake;
    });
    snow.replaceChildren(...flakes);
  }

  function burstConfetti() {
    if (reduceMotion) return;
    const box = $('#confetti');
    const colors = ['#c8102e', '#f4c05a', '#2f8f62', '#fffaf0', '#e0213f'];
    const bits = Array.from({ length: 60 }, () => {
      const bit = document.createElement('span');
      bit.className = 'bit';
      bit.style.setProperty('--x', `${Math.random() * 100}%`);
      bit.style.setProperty('--c', colors[Math.floor(Math.random() * colors.length)]);
      bit.style.setProperty('--d', `${1.6 + Math.random() * 1.4}s`);
      bit.style.setProperty('--delay', `${Math.random() * 0.35}s`);
      bit.style.setProperty('--r', `${(Math.random() - 0.5) * 900}deg`);
      return bit;
    });
    box.replaceChildren(...bits);
    setTimeout(() => box.replaceChildren(), 3600);
  }

  /* ================================= inicio =============================== */

  function init() {
    mountFields();
    bindEvents();
    makeSnow();

    const invite = inviteCode();

    if (session && (!invite || invite === session.code)) {
      enterRoom();
    } else if (invite) {
      go('join'); // llegó por link de invitación: el código viene precargado
    } else {
      show('home');
    }
  }

  init();
})();
