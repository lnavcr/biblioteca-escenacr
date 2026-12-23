# Bitácora · Biblioteca Comunitaria EscenaCR (SBCECR)

**Versión:** 1.0.0  
**Fecha:** diciembre de 2026  
**Carpeta del proyecto:** `C:\Users\flaco\Downloads\Actividades 2026\Programa Biblioteca`  
**Dirección local:** http://localhost:3000  
**Colección:** Fondo Carter Johnson Library

Esta bitácora explica, en orden, cómo iniciar la aplicación, cómo usarla, cómo respaldarla y cómo publicarla en línea. Al final incluye el registro de las verificaciones realizadas.

---

## 1. Lo primero: iniciar la biblioteca

### Requisitos

- Windows, macOS o Linux.
- **Node.js 22.13 o posterior**. Se recomendó y probó con Node 22 LTS; también funciona con versiones más recientes (se probó con Node 26).
- No se necesita instalar nada con npm. La aplicación usa solo módulos integrados de Node.js.

Para comprobar la versión, abre PowerShell y escribe:

```powershell
node --version
```

Debe mostrar `v22.13.0` o un número mayor.

### Forma fácil en Windows

1. Abre la carpeta `Programa Biblioteca`.
2. Haz doble clic en **`iniciar.bat`**.
3. Espera a ver un mensaje como:

   ```text
   [OK] SBCECR escuchando en http://localhost:3000
   ```

4. Abre **http://localhost:3000** en Chrome, Edge o Firefox.
5. Para apagar la biblioteca, vuelve a la ventana negra y presiona **Ctrl+C**. Si Windows pide confirmación, acepta.

### Forma manual

Abre PowerShell, entra a la carpeta y ejecuta el servidor:

```powershell
cd "C:\Users\flaco\Downloads\Actividades 2026\Programa Biblioteca"
node server.js
```

La consola debe mostrar la base de datos utilizada y la dirección donde escucha. Si aparece un error, revisa la sección [Solución de problemas](#8-solución-de-problemas).

### Primer ingreso

- Si la base de datos local se acaba de crear, la cuenta inicial es:
  - **Usuario:** `admin`
  - **Contraseña:** `admin123`
- En la consola aparecerá una advertencia indicando que se creó esa cuenta con la contraseña predeterminada.
- Entra y cambia la contraseña de inmediato: haz clic en tu nombre o inicial, arriba a la derecha → **Mi cuenta** → **Cambiar contraseña**.

La contraseña inicial solo se crea cuando no existe ninguna cuenta administradora activa. Si la base ya tiene administrador, cambiar `ADMIN_PASSWORD` no modificará su contraseña.

> **Importante:** la aplicación no envía correos ni tiene recuperación automática de contraseña. Guarda la nueva contraseña en un lugar seguro. Si se pierde el acceso y no hay respaldo, habría que reiniciar la base local (lo que borra los datos) o restaurar una copia.

Al cierre de esta entrega, el servidor se inició desde esta carpeta y la página de inicio de sesión se verificó en `http://localhost:3000`. Si el equipo se reinicia o la ventana se cierra, vuelve a usar `iniciar.bat`.

---

## 2. Un recorrido recomendado para dejarla lista

Estos pasos se hacen una sola vez, desde la interfaz, y no requieren conocimientos técnicos.

### 2.1 Entra como administrador y protege la cuenta

1. Abre http://localhost:3000.
2. Inicia sesión con `admin` / `admin123`.
3. Haz clic en el chip de tu cuenta (arriba a la derecha).
4. En **Mi cuenta**, escribe la contraseña actual y una contraseña nueva de al menos 8 caracteres. Repítela y guarda los cambios.
5. Cierra la sesión y vuelve a entrar con la contraseña nueva para comprobar que la recuerdas.

### 2.2 Crea las cuentas del equipo

1. En la barra superior entra a **Usuarios** → **Nuevo usuario**.
2. Elige el rol:
   - **Bibliotecario:** podrá agregar y editar libros, registrar devoluciones, ver todos los préstamos y crear/editar/eliminar cuentas de miembro.
   - **Miembro:** solo podrá ver el catálogo, solicitar préstamos, devolver sus propios libros y pedir ampliaciones.
3. La persona administradora crea bibliotecarios y miembros. Una persona bibliotecaria solo puede crear miembros. Nadie crea administradores desde la interfaz.
4. Escribe una contraseña temporal de 8 a 128 caracteres, repítela y compártela por un canal privado. La otra persona podrá cambiarla en **Mi cuenta**.

### 2.3 Agrega los libros

1. Ve a **Libros** → **Agregar libro**.
2. Completa:
   - **Título:** obligatorio.
   - **Autoría, categoría e ISBN:** opcionales.
   - **Número total de copias:** entero entre 1 y 1000.
   - **Estado:** disponible, en mantenimiento o retirado.
3. Guarda. El libro aparecerá de inmediato en el catálogo.

En el catálogo, **Disponibles = Total − Prestados**. Los préstamos vencidos siguen contando como prestados mientras el libro no se devuelva. Los tres números se muestran en cada tarjeta.

### 2.4 Comprueba el circuito completo

1. Crea un miembro y entra con esa cuenta en otra ventana o navegador.
2. Desde **Catálogo**, pulsa **Solicitar préstamo** en un libro disponible.
3. En **Mis préstamos** aparecerá el préstamo con su fecha de devolución (14 días por defecto).
4. Pulsa **Solicitar ampliación**, escribe un motivo y envía.
5. Vuelve a la cuenta administradora → **Solicitudes**. Allí puedes:
   - **Aprobar y sumar 7 días:** la fecha se extiende y la solicitud desaparece de pendientes.
   - **Rechazar solicitud:** el motivo del rechazo es obligatorio y la persona lo verá en **Mis préstamos**.
6. En **Mis préstamos**, la persona puede pulsar **Devolver libro**. La copia vuelve a estar disponible al instante.
7. En **Préstamos**, el personal también puede consultar todos los préstamos vigentes, ver vencimientos y registrar devoluciones en nombre de la persona que entrega el libro.

---

## 3. Cómo se usa cada sección

### Catálogo

- La barra de búsqueda encuentra por **título, autoría, ISBN o categoría**, sin distinguir mayúsculas ni tildes.
- Los filtros permiten ver todos, disponibles, sin existencias, en mantenimiento o retirados.
- Cada tarjeta muestra título, autoría, ISBN, categoría, total de copias, copias prestadas, copias disponibles y estado.
- Colores de estado:
  - **Verde — Disponible:** hay al menos una copia y el estado permite prestar.
  - **Amarillo — Sin existencias:** el libro está disponible, pero todas sus copias están prestadas.
  - **Gris — En mantenimiento / Retirado:** no se permiten préstamos nuevos.
- En mantenimiento o retirado, las devoluciones de préstamos ya existentes sí se pueden registrar. Los libros no se borran: para sacarlos de circulación se elige **Retirado**, así se conserva el historial.
- No se puede reducir el total de copias por debajo de la cantidad de préstamos activos. La aplicación lo impide y muestra el motivo.

### Mis préstamos (miembro)

- **Préstamos vigentes:** los que aún no se han devuelto. Se ordenan por fecha de vencimiento más cercana.
- **Historial de devoluciones:** los que ya fueron devueltos.
- Los préstamos que vencen en menos de 3 días se resaltan en rojo. Los vencidos también, con la etiqueta **Vencido**.
- **Solicitar ampliación:** se abre un pequeño formulario desplegable. El motivo debe tener entre 5 y 500 caracteres.
- **Devolver libro:** registra la devolución inmediatamente.
- Cada préstamo admite una ampliación aprobada. Si una solicitud es rechazada, la persona puede enviar una nueva. Si devuelve el libro mientras hay una solicitud pendiente, esa solicitud se cancela.
- Si se aprueba una ampliación, los días se suman a la fecha de vencimiento que ya tenía el préstamo. Si la nueva fecha siguiera siendo pasada, el préstamo continúa como vencido.

### Solicitudes de ampliación (solo administración)

- Muestra las solicitudes pendientes con el motivo de la persona, la fecha actual de vencimiento y la fecha que quedaría si se aprueba.
- **Aprobar:** suma los días configurados (7 por defecto) y marca el préstamo como ampliado.
- **Rechazar:** exige un motivo de 3 a 500 caracteres. La persona verá ese motivo en **Mis préstamos** y en la sección de decisiones recientes.
- En **Estadísticas** y en la barra de navegación se muestra cuántas solicitudes están pendientes.

### Préstamos (administración y biblioteca)

- Lista los préstamos vigentes con libro, persona, fechas, estado y situación de la ampliación.
- Permite registrar devoluciones. Queda guardado quién las registró en la auditoría.
- Incluye un historial desplegable de devoluciones.
- Una persona bibliotecaria puede ver si una ampliación está pendiente, pero solo la administración puede aprobarla o rechazarla.

### Usuarios

- **Usuarios activos:** lista las cuentas habilitadas. El administrador puede editar nombre para mostrar, correo y rol de bibliotecario/miembro, y eliminar cuentas. La persona bibliotecaria solo puede gestionar cuentas de miembro.
- **Nombre de usuario:** no se puede modificar después de crear la cuenta. Siempre se guarda en minúsculas.
- **Usuarios eliminados:** muestra nombre de usuario, nombre para mostrar, rol, fecha de eliminación y quién la realizó.
- La eliminación es **lógica**: la cuenta queda marcada como eliminada, no se borra de la base. La persona no puede iniciar sesión, se cierran sus sesiones abiertas y su nombre de usuario queda reservado. Sus préstamos, devoluciones y auditoría se conservan.
- Si se elimina una persona con préstamos activos, el personal todavía puede registrar la devolución de esos libros desde **Préstamos**.
- No se puede eliminar la propia cuenta de administración desde la interfaz.

### Estadísticas y auditoría

- **Estadísticas** muestra en tiempo real: títulos en catálogo, copias totales y disponibles, préstamos activos, préstamos vencidos, usuarios activos, cuentas eliminadas y solicitudes pendientes.
- **Registro de auditoría** está disponible para la administración desde el botón **Ver todo** de estadísticas. Muestra quién hizo cada operación, qué hizo, sobre qué registro y cuándo.
- Se auditan las creaciones, modificaciones, eliminaciones, préstamos, devoluciones, solicitudes y decisiones de ampliación. Las contraseñas nunca se guardan en la auditoría.

---

## 4. Configuración local opcional

La aplicación funciona sin configurar nada. Las variables se leen del entorno del proceso. **No se lee automáticamente un archivo `.env`**; `.env.example` es solo una lista de referencia.

| Variable | Valor predeterminado | Para qué sirve |
|---|---|---|
| `PORT` | `3000` | Puerto HTTP local. Render lo asigna automáticamente. |
| `HOST` | `0.0.0.0` | Interfaz de red donde escucha el servidor. |
| `DATABASE_PATH` | `./data/library.db` | Archivo SQLite local. |
| `DATABASE_URL` | vacío | Si tiene valor, se usa PostgreSQL en lugar de SQLite. |
| `LOAN_DAYS` | `14` | Días de un préstamo nuevo. |
| `EXTENSION_DAYS` | `7` | Días que suma una ampliación aprobada. |
| `DUE_SOON_DAYS` | `3` | Umbral para resaltar próximos vencimientos. |
| `SESSION_DAYS` | `7` | Duración de la sesión y de la cookie. |
| `APP_TIMEZONE` | `America/Costa_Rica` | Zona horaria para mostrar fechas. |
| `ADMIN_USERNAME` | `admin` | Usuario administrador que se crea en la primera inicialización. |
| `ADMIN_PASSWORD` | `admin123` | Contraseña del administrador **solo al crearlo por primera vez**. |
| `COOKIE_SECURE` | `auto` | `auto` activa `Secure` cuando la solicitud llega por HTTPS; también admite `true` o `false`. |
| `PGSSLMODE` | según URL | Alternativa a `sslmode` de la URL de PostgreSQL. |
| `PGSSLROOTCERT` | vacío | Ruta a un certificado raíz para `verify-ca` o `verify-full`. |

### Ejemplo: cambiar la duración de préstamos y usar otro puerto en PowerShell

```powershell
cd "C:\Users\flaco\Downloads\Actividades 2026\Programa Biblioteca"
$env:LOAN_DAYS = "21"
$env:PORT = "3001"
node server.js
```

En ese caso la dirección local sería http://localhost:3001. Las variables de esa ventana de PowerShell dejan de aplicarse al cerrarla.

### Ejemplo: definir una contraseña inicial distinta antes del primer arranque

Con la base todavía sin crear (o sin administradores):

```powershell
$env:ADMIN_PASSWORD = "UnaClaveLargaYUnica2026!"
node server.js
```

La cuenta sería `admin` con esa contraseña. Si la base ya fue creada, este cambio no modifica la contraseña existente. Para cambiarla después se usa **Mi cuenta**.

### Ejemplo: usar PostgreSQL en local

```powershell
$env:DATABASE_URL = "postgresql://usuario:contrasena@127.0.0.1:5432/biblioteca_escenacr?sslmode=disable"
node server.js
```

La aplicación crea las tablas automáticamente si no existen. No hay migración automática de los datos que ya estén en SQLite: son motores distintos.

---

## 5. Respaldar, restaurar o reiniciar los datos locales

### Respaldo (SQLite)

1. Detén el servidor con **Ctrl+C** en su ventana. No copies la base mientras la aplicación está escribiendo.
2. Copia toda la carpeta `data` a otro lugar, por ejemplo:

   ```powershell
   Copy-Item -Recurse ".\data" ".\respaldos\data-2026-12-23"
   ```

3. Guarda también una copia fuera del equipo si los datos son importantes.

La carpeta puede contener `library.db`, `library.db-wal` y `library.db-shm`. Copia la carpeta completa; no separar esos archivos.

### Restaurar

1. Detén el servidor.
2. Renombra la carpeta `data` actual (por ejemplo, a `data-antes-de-restaurar`).
3. Copia la carpeta de respaldo en su lugar y vuelve a iniciar con `iniciar.bat`.
4. Comprueba que puedes iniciar sesión con la contraseña que correspondía a ese respaldo.

### Empezar de cero en local

> Esta operación borra los usuarios, libros, préstamos y auditoría locales. Hazlo solo si es lo que deseas.

1. Detén el servidor.
2. Cambia el nombre de la carpeta `data` por `data-anterior`.
3. Inicia de nuevo. Se creará una base nueva con `admin` / `admin123`.

Si usas PostgreSQL, los respaldos se hacen desde el proveedor de la base de datos (copias automáticas o exportación). No copies `data/library.db` pensando que contiene los datos en línea: en ese caso los datos están en PostgreSQL.

---

## 6. Habilitar la aplicación en línea (Render)

Render es una opción gratuita para empezar. El proyecto incluye `render.yaml` para desplegar con un Blueprint. El plan gratuito puede cambiar sus condiciones; si una opción no aparece igual en el panel, usa la alternativa manual indicada.

### 6.1 Subir el proyecto a GitHub

Render despliega desde un repositorio. Crea un repositorio en GitHub (preferiblemente **privado**, porque el proyecto incluye el nombre y la identidad visual de la comunidad) y sube esta carpeta.

Desde PowerShell, dentro de la carpeta del proyecto:

```powershell
git init
git add .
git commit -m "Biblioteca Comunitaria EscenaCR: version inicial"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/biblioteca-escenacr.git
git push -u origin main
```

Reemplaza `TU-USUARIO` por tu cuenta real. Si Git pide iniciar sesión, usa tu cuenta de GitHub.

Antes de subir, revisa que no se incluyan datos privados:

- `.gitignore` ya excluye `data/*.db*`, `.env`, `.test-data/` y `node_modules/`.
- No subas `data/library.db`, que puede contener nombres, correos, historial de préstamos y hashes de contraseñas.
- No subas la carpeta `.test-data`, que se usa solo para pruebas locales.

### 6.2 Opción A — Render gratuito con SQLite (la más simple)

1. Entra a https://render.com e inicia sesión con GitHub.
2. En el panel, elige **New → Blueprint**.
3. Conecta el repositorio de GitHub donde subiste la carpeta.
4. Render leerá `render.yaml`. Si el nombre `biblioteca-escenacr` ya está ocupado, cambia el nombre del servicio en ese archivo (o en el formulario) y vuelve a aplicar.
5. Revisa que quede:
   - Runtime: **Node**
   - Plan: **Free**
   - Build Command: `echo "no build"`
   - Start Command: `node server.js`
   - Health Check Path: `/login`
   - `NODE_VERSION`: `22.13.0`
   - `NODE_ENV`: `production`
   - `APP_TIMEZONE`: `America/Costa_Rica`
6. Pulsa **Apply** / **Create Web Service** y espera a que termine el despliegue.
7. Copia la dirección que termina en `.onrender.com` y ábrela en el navegador. Debe aparecer la página de inicio de sesión.

**Alternativa manual (si no usas Blueprint):**

1. **New → Web Service** → conecta el repositorio.
2. Language/Runtime: **Node**.
3. Build Command: `echo "no build"`.
4. Start Command: `node server.js`.
5. Instance Type: **Free**.
6. En **Environment**, agrega las variables de la lista anterior. No hace falta configurar `PORT`: Render lo inyecta.
7. Health Check Path: `/login`. Crea el servicio.

**Primer acceso en línea:**

- Si no configuraste `ADMIN_PASSWORD` antes del primer despliegue, entra con `admin` / `admin123`.
- Si la configuraste, la contraseña inicial es la que pusiste en esa variable.
- Cambia la contraseña en **Mi cuenta** inmediatamente.
- Si el servicio gratuito estuvo inactivo, la primera visita puede tardar mientras Render lo reactiva. Es normal en el plan gratuito.

**Limitación importante del plan gratuito:** el sistema de archivos del servicio es efímero. La base SQLite puede perderse al redesplegar, reiniciar o cuando Render recree la instancia. Si eso ocurre, la aplicación vuelve a crear las tablas y la cuenta `admin` inicial, pero se pierden usuarios, libros, préstamos y auditoría. Para datos reales usa la Opción B o un disco persistente/VM.

### 6.3 Opción B — Render + PostgreSQL (recomendada para conservar los datos)

La aplicación detecta automáticamente PostgreSQL cuando existe `DATABASE_URL`. No hay que instalar `pg` ni ningún paquete: el cliente mínimo propio está incluido en `lib/pg-client.js`.

1. Crea una base de datos PostgreSQL gestionada. Puede ser Render Postgres, Neon, Supabase u otro proveedor con una URL de conexión estándar. Para probar sin costo, elige un plan gratuito vigente del proveedor.
2. Copia la **URL de conexión directa** (no la de un pooler transaccional, salvo que el proveedor indique que es compatible). Debe verse parecida a:

   ```text
   postgresql://usuario:contrasena@servidor:5432/basedatos?sslmode=require
   ```

3. En Render, abre tu servicio → **Environment** → **Add Environment Variable**:
   - Key: `DATABASE_URL`
   - Value: la URL completa de conexión.
4. Guarda. Render hará un nuevo despliegue. Si el servicio todavía no existe, crea primero un Web Service con la Opción A y luego agrega esta variable.
5. En los logs debes ver `Base de datos: PostgreSQL (DATABASE_URL)` y después `SBCECR escuchando`. Las tablas se crean solas en la primera conexión.
6. Entra a la dirección `.onrender.com`, inicia sesión, crea un libro de prueba, espera unos segundos y redespliega el servicio. Si el libro sigue ahí, la persistencia está funcionando.

**Notas para PostgreSQL en línea:**

- Usa la URL tal como la entrega el proveedor; si editas una contraseña con caracteres especiales, codifícala en la URL (`@` → `%40`, `#` → `%23`, etc.).
- La mayoría de proveedores actuales piden TLS: agrega `?sslmode=require` si tu URL no lo trae. Para una verificación estricta de certificado se admite `sslmode=verify-full` y `sslrootcert`, aunque en Render lo habitual es `require`.
- El cliente incluido admite autenticación SCRAM-SHA-256, MD5, contraseña y `trust`, además de TLS. Se probó contra PostgreSQL 17.6 con SCRAM-SHA-256 y TLS.
- Los datos que ya tengas en SQLite local **no pasan automáticamente** a PostgreSQL. Al cambiar de motor se empieza con la base en línea vacía y se vuelven a registrar usuarios y libros desde la aplicación, o se realiza una migración manual con conocimiento técnico.
- No compartas `DATABASE_URL` ni la publiques en capturas o repositorios: permite acceder directamente a la base.
- Un proveedor gratuito puede pausar, limitar o eliminar bases inactivas según sus condiciones vigentes. Revisa su panel y configura alertas o respaldos si los datos son importantes.

### 6.4 Opción C — Disco persistente o VM

- Si tu plan de Render incluye un **disco persistente**, móntalo por ejemplo en `/var/data` y configura `DATABASE_PATH=/var/data/library.db`. En ese caso SQLite sí conserva los datos entre despliegues.
- Otra alternativa es una máquina virtual gratuita con disco persistente (por ejemplo, una instancia Always Free de Oracle Cloud u otro proveedor). Allí se instala Node.js 22, se copia el proyecto, se ejecuta `node server.js` como servicio y se publica detrás de HTTPS. La configuración de servidores web, TLS y del cortafuegos depende del proveedor y queda fuera de esta bitácora.

Para visitas esporádicas de pocas personas, la combinación recomendada es **Render + PostgreSQL gestionado** si los datos importan, o **Render + SQLite** solo para una demostración.

### 6.5 Lista de comprobación después de publicar

- [ ] La URL `.onrender.com/login` carga por HTTPS y muestra el logotipo.
- [ ] Inicié sesión y cambié la contraseña inicial.
- [ ] Creé un bibliotecario y un miembro de prueba.
- [ ] Agregué un libro y comprobé que aparece en el catálogo.
- [ ] Hice un préstamo de prueba, una devolución y una ampliación.
- [ ] Si necesito conservar datos, configuré `DATABASE_URL` y confirmé que un libro sobrevive a un redespliegue.
- [ ] No subí `data/library.db`, `.env` ni `.test-data` al repositorio.
- [ ] Anoté la dirección y las credenciales en un gestor de contraseñas seguro.

---

## 7. Seguridad y comportamiento que conviene conocer

- **Contraseñas:** se guardan con `scrypt` y sal aleatoria; nunca en texto plano en la base. La longitud permitida es de 8 a 128 caracteres.
- **Sesiones:** se crean con un token aleatorio de 32 bytes, se guardan en la tabla `sessions` y viajan en una cookie `HttpOnly` y `SameSite=Lax`. En HTTPS se agrega `Secure` automáticamente. Al eliminar una cuenta o cambiar la contraseña se invalidan las sesiones correspondientes.
- **Permisos:** se comprueban en el servidor en cada solicitud; esconder un botón no es la única protección. Un miembro que escriba una dirección de administración recibe una página de acceso restringido.
- **CSRF:** todos los formularios que cambian datos, excepto el inicio de sesión, incluyen un token asociado a la sesión. Los formularios sin token o con token incorrecto se rechazan.
- **XSS e inyección SQL:** los datos se escapan al generar HTML, las consultas usan parámetros y la política CSP bloquea JavaScript y recursos externos.
- **Privacidad:** el catálogo no muestra quién tiene prestado cada libro; un miembro solo ve sus propios préstamos. El correo es opcional. La aplicación envía `X-Robots-Tag: noindex, nofollow` y `robots.txt` para desalentar buscadores.
- **Auditoría:** las acciones relevantes guardan actor, acción, tipo e identificador del objetivo, detalle y fecha. La interfaz no permite editar ni borrar la auditoría.
- **Un solo administrador desde la interfaz:** el administrador inicial se crea automáticamente. La interfaz permite crear bibliotecarios y miembros, pero no promueve cuentas a administrador. El rol de una cuenta administradora existente no se degrada desde la pantalla de edición.
- **Límites de uso:** el cliente PostgreSQL propio usa una conexión por proceso y serializa las operaciones. Está pensado para el uso esporádico de una biblioteca pequeña. Si en el futuro hay muchas personas conectadas a la vez, convendría migrar a un driver con pool o a otro proveedor.

---

## 8. Solución de problemas

| Síntoma | Qué revisar o hacer |
|---|---|
| `node` no se reconoce | Instala Node.js 22 LTS desde https://nodejs.org, cierra y vuelve a abrir PowerShell. Comprueba `node --version`. |
| Error `No such built-in module: node:sqlite` o similar | La versión de Node es demasiado antigua. Instala 22.13 o posterior. |
| `EADDRINUSE` o el puerto 3000 está ocupado | Usa otro puerto: `$env:PORT = "3001"; node server.js` y abre http://localhost:3001. |
| La página no carga | Verifica que la ventana del servidor sigue abierta y muestra `SBCECR escuchando`. Abre exactamente http://localhost:3000 (no `https` en local). |
| El inicio de sesión dice «Usuario o contraseña incorrectos» | Revisa mayúsculas y espacios. Si es la base nueva, usa `admin` / `admin123`. Si ya cambiaste la contraseña, usa la nueva. |
| Olvidé la contraseña de administración | No hay recuperación por correo. Si tienes un respaldo, restáuralo. Si es una instalación de prueba sin datos que conservar, reinicia la base local según la sección 5. |
| La consola muestra `ExperimentalWarning: SQLite is an experimental feature` en Node 22 | Es un aviso normal de Node 22; SQLite funciona. No es un error de la aplicación. |
| Error al conectar con PostgreSQL | Revisa que `DATABASE_URL` esté completa, que la contraseña esté codificada y que el proveedor permita conexiones desde Render. Prueba agregando `?sslmode=require`. Mira los logs del servicio. |
| En Render no aparecen mis datos después de un tiempo | Probablemente estás usando SQLite en el almacenamiento efímero. Configura `DATABASE_URL` con PostgreSQL (sección 6.3) o un disco persistente/VM. |
| No veo el menú de administración | Tu cuenta es de miembro. Solo administración y biblioteca ven los menús de gestión. |
| No aparece «Solicitar ampliación» en un préstamo | Ya hay una solicitud pendiente, ya se aprobó una ampliación para ese préstamo o el libro ya fue devuelto. Si fue rechazada, sí vuelve a aparecer. |
| No aparece «Solicitar préstamo» en un libro | El libro está en mantenimiento/retirado o no quedan copias disponibles. |
| Render muestra el servicio dormido o tarda en abrir | Es el comportamiento del plan gratuito tras un periodo de inactividad. Espera a que reactive; si urge, revisa las opciones de plan del proveedor. |
| El Blueprint no acepta `plan: free` | El nombre del plan o las condiciones pueden haber cambiado. Elige el plan gratuito equivalente o el más económico en el panel de Render, o crea el Web Service manualmente con la Opción A. |

---

## 9. Pruebas y verificación

### Prueba automática local (SQLite)

Desde la carpeta del proyecto:

```powershell
npm test
```

No instala nada. Crea una base SQLite temporal dentro de `.test-data`, ejecuta el servidor en un puerto libre y recorre los flujos reales por HTTP. No usa ni modifica `data/library.db`.

La batería cubre:

1. Arranque, creación de tablas, cuenta inicial, ausencia de dependencias y página de inicio de sesión.
2. El administrador crea un bibliotecario; el bibliotecario crea un miembro; bloqueos por rol y escalamiento de privilegios.
3. Alta y edición de libros, búsqueda, filtros y conteos de copias.
4. Préstamo del miembro, protección CSRF y panel de préstamos.
5. Solicitud de ampliación, rechazo con motivo, nueva solicitud y aprobación de +7 días.
6. Segunda copia, «sin existencias», devoluciones y reposición.
7. Aviso rojo por vencer, vencimiento, mantenimiento, retiro y límite de copias.
8. Eliminación lógica, lista de eliminados, bloqueo de acceso e historial conservado.
9. Cambio de contraseña, cierre de sesión, estadísticas y auditoría.
10. Persistencia tras reiniciar el servidor sin volver a crear el administrador.

**Resultado registrado en esta entrega:**

- Node **v26.15.1** sobre Windows: **11/11** pruebas aprobadas.
- Node **v22.13.0 LTS** sobre Windows: **11/11** pruebas aprobadas.
- PostgreSQL **17.6** local, con TLS y autenticación SCRAM-SHA-256: **11/11** escenarios aprobados usando la misma batería.
- Pruebas adicionales de concurrencia en PostgreSQL: 12 solicitudes simultáneas de préstamo sobre 3 copias produjeron exactamente 3 préstamos; 6 aprobaciones simultáneas de la misma solicitud extendieron la fecha una sola vez; 6 devoluciones simultáneas del mismo préstamo repusieron una sola copia y generaron una sola entrada de auditoría.

### Probar la misma batería contra PostgreSQL

La prueba borra y vuelve a crear el esquema `public` de la base indicada. **Usa únicamente una base de datos desechable creada para pruebas. Nunca apuntes a la base de producción.**

```powershell
$env:TEST_DATABASE_URL = "postgresql://usuario:contrasena@servidor:5432/basedatos_de_prueba?sslmode=require"
npm test
Remove-Item Env:TEST_DATABASE_URL
```

La batería detecta `TEST_DATABASE_URL` y usa PostgreSQL en lugar de SQLite. Al terminar, la base de prueba queda con los datos del último escenario. Si el proveedor no permite `DROP SCHEMA`, usa un PostgreSQL local o una base dedicada.

### Revisión visual realizada

Se abrió la aplicación en Chrome sin interfaz y se recorrieron las pantallas principales:

- Inicio de sesión, catálogo y «Mis préstamos» en vista de miembro.
- Estadísticas, solicitudes, préstamos, libros, usuarios, eliminados, auditoría, cuenta y edición de libro como administración.
- Inicio de sesión, catálogo, préstamos, estadísticas, libros y solicitudes en ancho de móvil (390 px).

No hubo errores de consola, excepciones de JavaScript ni recursos fallidos. Después de esa revisión se ajustó la navegación móvil para que todos los accesos queden visibles en varias filas y se diferenciaron mejor los libros en mantenimiento/retirados.

### Cómo comprobar la página de inicio de sesión manualmente

Con el servidor iniciado:

- http://localhost:3000 debe redirigir a http://localhost:3000/login.
- La página muestra el logotipo de EscenaCR, el mensaje «Bienvenido de nuevo», los campos Usuario y Contraseña y el botón **Entrar a la biblioteca**.
- Una contraseña incorrecta muestra un mensaje genérico, sin decir si el usuario existe.
- Un usuario eliminado tampoco puede entrar, aunque escriba su contraseña anterior.

---

## 10. Registro de construcción de esta entrega

1. **Revisión inicial.** Se comprobó la carpeta de trabajo, la versión de Node y el logotipo adjunto. La imagen se copió a `public/logo-escenacr.jpg`; su SHA-256 es `e52af074b9f080623f4f6bf1dabd3f59bf7ab34054b2e7607eb6049fb12744eb`.
2. **Estructura.** Se creó `Programa Biblioteca` con las carpetas `routes`, `views`, `public`, `data`, `lib`, `tests` y `docs`.
3. **Base de datos y autenticación.** Se implementaron `db.js`, `auth.js`, el esquema SQLite/PostgreSQL, transacciones serializadas, contraseñas con scrypt, sesiones, CSRF y el administrador inicial.
4. **Rutas y vistas.** Se implementaron las rutas de autenticación, administración, usuarios, libros y préstamos, junto con las plantillas y la hoja de estilos.
5. **Primera ejecución.** Se inició el servidor en un puerto de prueba, se comprobó que `/login` respondiera y se revisó el diseño en Chrome. Se corrigieron detalles de formularios y de redondeo de días antes de continuar.
6. **Pruebas funcionales.** La batería de aceptación pasó completa en SQLite. Después se ejecutó contra PostgreSQL 17.6 real con TLS/SCRAM y también pasó completa.
7. **Concurrencia.** Se probaron préstamos, aprobaciones y devoluciones simultáneas contra PostgreSQL para confirmar que no se sobrevenden copias ni se duplican ampliaciones o devoluciones.
8. **Revisión visual final.** Se capturaron capturas de escritorio y móvil, se revisó la consola del navegador y se ajustó la navegación en pantallas pequeñas. La captura final del inicio de sesión se guardó en `docs/inicio-sesion.png`.
9. **Documentación.** Se redactaron este documento, `README.md`, `.env.example`, `render.yaml` y `iniciar.bat`.
10. **Entrega.** Se inició el servidor local en el puerto 3000 y se dejó disponible para abrirlo desde el navegador.

### Archivos principales

| Archivo | Contenido |
|---|---|
| `server.js` | Servidor HTTP, enrutamiento manual, cookies, archivos estáticos, errores y cierre ordenado. |
| `config.js` | Lectura y validación de variables de entorno. |
| `db.js` | Esquema, adaptadores SQLite y PostgreSQL, reparación de disponibilidad al iniciar. |
| `auth.js` | scrypt, sesiones, cookies, CSRF y creación/restauración del administrador inicial. |
| `lib/pg-client.js` | Cliente PostgreSQL mínimo con `node:net`/`node:tls` y protocolo v3. |
| `routes/*.js` | Rutas de autenticación, administración, usuarios, libros y préstamos. |
| `views/*.js` | Plantillas HTML con template literals y componentes de interfaz. |
| `public/styles.css` | Diseño responsive completo, sin recursos externos. |
| `public/logo-escenacr.jpg` | Logotipo suministrado para EscenaCR. |
| `tests/acceptance.test.js` | Pruebas de aceptación para SQLite y PostgreSQL. |
| `BITACORA.md` | Esta guía. |
| `README.md` | Presentación breve y inicio rápido. |

---

## 11. Resumen para volver a consultar

```text
Iniciar en local       → doble clic en iniciar.bat → http://localhost:3000
Primer usuario         → admin / admin123  (cambiar en Mi cuenta)
Detener                → Ctrl+C en la ventana del servidor
Probar                 → npm test
Publicar rápido        → GitHub → Render → Blueprint → render.yaml
Conservar datos        → configurar DATABASE_URL de PostgreSQL en Render
Respaldo local         → detener, copiar la carpeta data completa
Documentación          → README.md y esta BITACORA.md
```

La biblioteca está lista para usarse. Lo más importante antes de compartir la dirección en línea es cambiar la contraseña inicial y decidir si se usará SQLite efímero o PostgreSQL persistente.
