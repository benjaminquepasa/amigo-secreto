# 🎁 Amigo Secreto

App web para hacer el sorteo de amigo secreto en familia, desde el celular o el computador.

- Cada persona entra, escribe **su nombre y 3 cosas que le gustaría recibir**.
- Cuando están todos listos, quien creó la sala (el **admin**) toca **“Comenzar el sorteo”**.
- A cada uno le aparece **a quién le toca y qué le gustaría recibir**.
- **Nadie ve la lista completa, ni siquiera el admin.** Antes del sorteo solo se ve *cuántas* personas hay (nunca los nombres ni los regalos), y después cada uno ve únicamente a su amigo secreto.

No necesita instalar nada más que Node.js (versión 18 o superior): no tiene dependencias.

## Cómo usarla

```bash
cd amigo-secreto
node server.js        # o: npm start
```

La terminal muestra dos direcciones:

```
En este computador:  http://localhost:3000
Desde tu red WiFi:   http://192.168.1.25:3000
```

1. Abre la dirección en tu navegador y toca **Crear una sala** (pones tu nombre y tus 3 regalos).
2. Toca **📨 Invitar** y manda el link por WhatsApp. Si están en la misma WiFi, pueden usar la dirección “Desde tu red WiFi”.
3. Cada familiar abre el link, escribe su nombre y sus 3 regalos.
4. Cuando estén todos (mínimo 3), el admin toca **Comenzar el sorteo**.
5. Cada uno toca el regalo 🎁 para descubrir su amigo secreto.

### ¿Y si no están todos en la misma WiFi?

Hay que dejar la app accesible desde internet. Dos opciones:

- **Túnel temporal** (lo más rápido): con el servidor corriendo, usa `cloudflared tunnel --url http://localhost:3000` o `ngrok http 3000` y comparte el link que te entregan.
- **Hosting** (Render, Railway, Fly.io, etc.): sube la carpeta y usa `npm start` como comando de inicio. La app lee la variable `PORT`. Para que las salas no se pierdan al reiniciar, guarda la carpeta `data/` en un disco persistente (o apunta `DATA_FILE` a uno).

## Estructura del proyecto

```
amigo-secreto/
├── server.js            # Punto de entrada: levanta el servidor y muestra las direcciones
├── package.json
├── README.md
├── .gitignore
├── src/
│   ├── app.js           # Servidor HTTP: rutas de la API, archivos estáticos y seguridad básica
│   ├── draw.js          # Algoritmo del sorteo (círculo aleatorio, nadie se saca a sí mismo)
│   ├── store.js         # Guarda las salas en data/rooms.json
│   └── validate.js      # Validación y limpieza de nombres y regalos
├── public/              # Lo que ve el navegador
│   ├── index.html       # Todas las pantallas (inicio, crear, unirse, sala, resultado)
│   ├── css/
│   │   └── styles.css   # Diseño navideño: verde, rojo, dorado, nieve y confeti
│   └── js/
│       └── app.js       # Lógica de la interfaz
├── data/
│   └── rooms.json       # Se crea solo al crear la primera sala
└── tests/
    ├── api.test.js      # Prueba el flujo completo y que nadie vea datos ajenos
    └── draw.test.js     # Prueba que el sorteo siempre sea válido
```

## Cómo funciona por dentro

- **Sesión sin registro:** al crear o unirse a una sala, el servidor entrega un token secreto que el navegador guarda. Si alguien recarga la página o vuelve más tarde, entra directo a su sala.
- **El admin no tiene superpoderes de lectura:** su único permiso extra es comenzar el sorteo. El servidor nunca envía nombres ni regalos de otros antes del sorteo.
- **El sorteo:** se mezcla la lista de participantes y cada uno le regala al siguiente (el último al primero). Así nadie se saca a sí mismo y nunca quedan dos personas regalándose entre sí.
- **Después del sorteo** la sala se bloquea: nadie puede entrar ni cambiar sus datos.

### API (por si quieres ampliarla)

| Método | Ruta | Qué hace |
|---|---|---|
| `POST` | `/api/rooms` | Crea la sala; quien la crea queda como admin |
| `GET` | `/api/rooms/:code/info` | Título y cantidad de personas (público) |
| `POST` | `/api/rooms/:code/join` | Se une con nombre y 3 regalos |
| `GET` | `/api/rooms/:code/status` | Estado de la sala y, tras el sorteo, tu amigo secreto (requiere `X-Token`) |
| `PUT` | `/api/rooms/:code/me` | Edita tus datos antes del sorteo |
| `DELETE` | `/api/rooms/:code/me` | Salir de la sala (el admin no puede) |
| `POST` | `/api/rooms/:code/start` | Comienza el sorteo (solo admin, mínimo 3 personas) |

## Pruebas

```bash
npm test
```

## Ajustes

| Variable | Por defecto | Para qué sirve |
|---|---|---|
| `PORT` | `3000` | Puerto del servidor |
| `HOST` | `0.0.0.0` | Usa `127.0.0.1` si no quieres que entren desde otros dispositivos |
| `DATA_FILE` | `data/rooms.json` | Dónde se guardan las salas |

Límites actuales: 30 personas por sala, nombres de hasta 30 caracteres, regalos de hasta 80. Las salas se borran solas a los 45 días.
