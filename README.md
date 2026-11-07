# 🎁 Amigo Secreto

Sorteo de amigo secreto en familia. Cada uno anota su nombre y 3 cosas que le gustaría recibir; cuando están todos, el admin toca **Comenzar** y a cada uno le aparece a quién le toca.

- **Frontend:** página estática (HTML, CSS y JS), sin librerías.
- **Backend:** [Supabase](https://supabase.com) (Postgres). Toda la lógica del juego vive en 6 funciones SQL.
- **Privacidad:** nadie ve los datos de los demás, ni siquiera el admin. Antes del sorteo solo se ve *cuántas* personas hay.

## Probarlo en tu computador

Necesitas Node.js 18 o más (solo para servir la página; no hay que instalar nada).

```bash
cd amigo-secreto
node server.js
```

Abre http://localhost:3000. El proyecto ya viene conectado a Supabase (`public/js/config.js`).

## Estructura

```
amigo-secreto/
├── server.js                 # servidor mínimo para ver la página en local
├── package.json
├── netlify.toml / vercel.json  # para publicar la carpeta public/
├── public/                   # la página
│   ├── index.html
│   ├── css/styles.css
│   └── js/
│       ├── config.js         # URL y clave pública de Supabase
│       ├── api.js            # llamadas a las funciones de Supabase
│       └── app.js            # lógica de la interfaz
└── supabase/
    ├── migrations/           # SQL que crea tablas y funciones
    └── tests/smoke_test.sql  # prueba completa del juego (se revierte sola)
```

## Usar tu propio proyecto de Supabase

1. Crea un proyecto en https://supabase.com/dashboard.
2. **SQL Editor → New query**: pega y ejecuta, en orden, los dos archivos de `supabase/migrations/`.
3. (Opcional) Pega `supabase/tests/smoke_test.sql` y ejecútalo. Debe terminar con un "error" que empieza con `OK: todas las pruebas pasaron`; es intencional, así se revierten los datos de prueba.
4. **Project Settings → API Keys**: copia la *Project URL* y la clave *publishable* (`sb_publishable_...`) a `public/js/config.js`.

> La clave publishable es pública por diseño. Es seguro porque las tablas están en un esquema privado y solo se pueden usar las 6 funciones, que validan el token secreto de cada persona. **Nunca pongas la clave `secret` o `service_role` en el frontend.**

## Publicarlo en internet

Para que tu familia entre desde sus celulares, publica la carpeta `public/` (es una página estática):

- **Netlify:** https://app.netlify.com/drop y arrastra la carpeta `public`. O conecta el repo de GitHub (usa `netlify.toml`).
- **Vercel / Cloudflare Pages:** importa el repo de GitHub; la carpeta de salida es `public`.
- **GitHub Pages:** en el repo, Settings → Pages, y publica desde la carpeta `/public` (o copia su contenido a la raíz).

Después, quien crea la sala toca **📨 Invitar** y manda el link por WhatsApp.

## Cómo funciona el juego

| Función SQL | Qué hace |
|---|---|
| `create_room` | Crea la sala; quien la crea es admin y participante |
| `join_room` | Entra con nombre y 3 regalos |
| `room_status` | Devuelve solo lo que *esa* persona puede ver |
| `update_me` | Edita tus datos antes del sorteo |
| `leave_room` | Salir de la sala (el admin no puede) |
| `start_draw` | Hace el sorteo (solo admin, mínimo 3 personas) |

El sorteo mezcla a los participantes y cada uno le regala al siguiente (el último al primero): nadie se saca a sí mismo y nunca quedan dos personas regalándose entre sí. Máximo 30 personas por sala.

> En el plan gratis, Supabase **pausa** el proyecto tras una semana sin uso. Si pasa, entra al dashboard y toca *Restore project* antes de jugar.
