# Biblioteca Comunitaria EscenaCR · SBCECR

Aplicación web para gestionar la biblioteca de la comunidad EscenaCR y el fondo donado por **Carter Johnson Library**. Permite administrar usuarios y libros, prestar y devolver ejemplares, solicitar y aprobar ampliaciones, consultar estadísticas y revisar un registro de auditoría.

Está construida con **Node.js sin dependencias externas**: `node:http`, plantillas HTML con template literals, CSS propio, `node:sqlite` en local y PostgreSQL cuando existe `DATABASE_URL`.

![Pantalla de inicio de sesión de la Biblioteca Comunitaria EscenaCR](docs/inicio-sesion.png)

## Inicio rápido en Windows

1. Verifica que tengas Node.js **22.13 o posterior** (recomendado: 22 LTS). En PowerShell:

   ```powershell
   node --version
   ```

2. Haz doble clic en [`iniciar.bat`](iniciar.bat) o abre una terminal en esta carpeta y ejecuta:

   ```powershell
   cd "C:\Users\flaco\Downloads\Actividades 2026\Programa Biblioteca"
   node server.js
   ```

3. Abre **http://localhost:3000** en el navegador. Para detener el servidor, presiona `Ctrl+C` en la ventana donde se está ejecutando.

No hace falta ejecutar `npm install`: el archivo `package.json` no tiene dependencias. La base local se crea automáticamente en `data/library.db`.

> **Primer ingreso:** si la base de datos está recién creada, entra con usuario `admin` y contraseña `admin123`. La consola muestra una advertencia. Cambia la contraseña de inmediato desde el chip de tu cuenta, arriba a la derecha → **Mi cuenta**.

## Qué incluye

- Roles **administrador**, **bibliotecario** y **miembro**, con permisos comprobados en el servidor.
- Usuarios con contraseña cifrada con `scrypt`, sesiones en cookies `HttpOnly`, protección CSRF y eliminación lógica.
- Lista de usuarios eliminados con fecha, rol y persona que realizó la baja.
- Catálogo con búsqueda por título, autoría, ISBN o categoría, filtros por disponibilidad y conteos de copias: total, prestados y disponibles.
- Préstamos de 14 días, devoluciones, solicitudes de ampliación con motivo, aprobación (+7 días) o rechazo con motivo obligatorio.
- Avisos en rojo para préstamos que vencen dentro de los próximos 3 días y para préstamos vencidos.
- Estadísticas, historial de eliminados y auditoría de todas las altas, modificaciones y bajas.
- Diseño propio, adaptable a móvil y sin JavaScript en el navegador.
- Despliegue en Render mediante [`render.yaml`](render.yaml), con SQLite en el plan gratuito o PostgreSQL configurando `DATABASE_URL`.

## Configuración y documentación

- **Guía paso a paso, configuración, respaldos, publicación en línea y solución de problemas:** [`BITACORA.md`](BITACORA.md).
- **Variables disponibles:** [`.env.example`](.env.example). La aplicación no lee automáticamente un archivo `.env`; se configuran en la terminal o en el panel de Render.
- **Render:** [`render.yaml`](render.yaml) usa `echo "no build"` y `node server.js`. El almacenamiento SQLite del plan gratuito es efímero; para conservar los datos usa PostgreSQL.

## Pruebas

```powershell
npm test
```

La batería recorre los flujos de aceptación de principio a fin y usa una base temporal; no toca `data/library.db`. Para ejecutarla contra PostgreSQL se define `TEST_DATABASE_URL` apuntando a una base **desechable**, porque la prueba reinicia su esquema. En la [bitácora](BITACORA.md#9-pruebas-y-verificación) se explica cómo hacerlo.

## Estructura

```text
server.js              Entrada HTTP, enrutamiento, sesiones y manejo de errores
config.js              Lectura y validación de variables de entorno
db.js                  Esquema y capa de base de datos SQLite / PostgreSQL
auth.js                scrypt, sesiones, cookies, CSRF y admin inicial
lib/pg-client.js       Cliente PostgreSQL mínimo con node:net/node:tls
routes/                Rutas de autenticación, usuarios, libros, préstamos y admin
views/                 Plantillas HTML con template literals
public/                Hoja de estilos y logotipo
data/                  Base SQLite local (se crea al iniciar)
tests/                 Pruebas de aceptación
BITACORA.md            Guía de uso, despliegue y registro de verificación
render.yaml            Blueprint de Render
iniciar.bat            Atajo para iniciar en Windows
```
