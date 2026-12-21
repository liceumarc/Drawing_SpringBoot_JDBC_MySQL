# Drawings

Drawings es una aplicación web para crear, editar y compartir dibujos en un lienzo mediante el navegador.

## Funcionalidades

- Registro e inicio de sesión de usuarios.
- Creación de dibujos con círculos, cuadrados, triángulos, estrellas y trazos a mano alzada.
- Edición de objetos, colores, tamaño, posición y rotación.
- Deshacer, rehacer y guardar borradores localmente.
- Visualización de los dibujos propios y de la galería.
- Copia, actualización y eliminación de dibujos propios.
- Papelera de dibujos borrados y eliminación definitiva con su historial.
- Acceso a los dibujos ajenos en modo solo lectura.

## Tecnologías

- Java 25
- Spring Boot
- Spring MVC
- Thymeleaf
- Tailwind CSS
- JavaScript y Canvas API
- Maven

## Persistencia

La primera vez iniciado el compose crear la tabla demodb e importar el schema.sql

### Archivo compose.yml

services:
  mysql:
    image: mysql
    ports:
      - "3306:3306"
    volumes:
      - ./mysqlData:/var/lib/mysql
    environment:
      MYSQL_ROOT_PASSWORD: root

  phpmyadmin:
    image: phpmyadmin/phpmyadmin
    environment:
      - PMA_HOST=mysql
      - UPLOAD_LIMIT=300M
    # restart: always
    ports:
      - 8083:80


### Archivo schema.sql

CREATE DATABASE IF NOT EXISTS demodb;
USE demodb;

CREATE TABLE IF NOT EXISTS users (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(100) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    password VARCHAR(255) NOT NULL
);

CREATE TABLE IF NOT EXISTS drawings (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100),
    owner_id BIGINT NOT NULL,
    width INT NOT NULL,
    height INT NOT NULL,
    object_count INT NOT NULL,
    version_actual INT DEFAULT 1,
    json JSON NOT NULL,
    public BOOLEAN DEFAULT FALSE,
    bin BOOLEAN DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_drawing_user
        FOREIGN KEY (owner_id) REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS drawings_versions (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    drawing_id BIGINT NOT NULL,
    json JSON NOT NULL,
    version INT NOT NULL,
    created_at DATETIME NOT NULL,

    CONSTRAINT fk_drawing_id_drawing
        FOREIGN KEY (drawing_id) REFERENCES drawings(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE
    
);

CREATE TABLE IF NOT EXISTS images_shared (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    drawing_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    permission ENUM('read','write') DEFAULT 'read',

    CONSTRAINT fk_gallery_drawing
        FOREIGN KEY (drawing_id) REFERENCES drawings(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_gallery_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
);

- Les imatges es guarden al servidor automàticament cada vegada que s’afegeix o
  s’elimina un objecte (o bé cada cert temps, per exemple, cada minut).

- Cada vegada que es guarda una imatge, s’emmagatzema també la versió anterior,
  de manera que tindrem un historial dels canvis que hem fet. Aquestes versions s’han
  de poder consultar quan es veu o s’edita la imatge. Cada imatge té sempre una
  versió “actual”, que és la darrera de totes.

- L’usuari ha de poder recuperar qualsevol versió anterior de la imatge. Cada versió
  tindrà una marca de temps (timestamp) associada.

- Quan s’esborra una imatge, també s’esborren totes les seves versions anteriors.

- Quan l’usuari esborra una imatge, aquesta no s’eliminar de la base de dades, sinó
  que va a la paperera de l’usuari. L’usuari pot decidir eliminar definitivament la imatge
  si l’esborra també de la paperera.

- La informació en el servidor s’emmagatzemarà a una base de dades mysql. Així,
  cada vegada que s’inicii l’aplicació al servidor no perdem les dades.

- Les imatges es podran compartir en mode “lectura” i “escriptura”. És a dir, un usuari
  només podrà veure les imatges que siguin “públiques” (compartides a tothom) o
  s’hagin compartit directament amb ell.

- Hi haurà un sistema de permisos (lectura/escriptura) sobre cada imatge compartida.
  Els usuaris que tinguin permís d’escriptura podran modificar la imatge, però només
  el propietari la podrà esborrar.

- Només podran compartir les imatges els “propietaris” de les imatges. És a dir, un
  usuari no podrà compartir amb altres usuaris una imatge que no sigui seva.

- Un usuari ha de poder fer còpies de les imatges (no s’inclou l’historial) d’una imatge
  qualsevol (sigui seva o compartida).

- Per defecte, una imatge creada per un usuari és privada (és a dir, només visible i
  editable pel propi usuari).


Javascript

Todo lo que hay en pantalla sale de un único objeto en memoria llamado this.state :  

- El canvas la lista de objetos y el panel de propiedades son solo dibujos de ese estado. 
- El estado se crea en createState

Así se ve el dibujo: 

```javascript
this.state = {
    name: 'Mi dibujo',      // nombre del dibujo
    width: 800,             // ancho lógico del canvas
    height: 600,            // alto lógico del canvas
    objects: [ ... ],       // array con todas las figuras
    selectedId: 3,          // id de la figura seleccionada, o null
    tool: 'select',         // herramienta activa
    fill: '#818cf8',        // color para las figuras nuevas
};
```

Cada figura del array objects es un objeto simple, createShape 

```javascript
{ id: 3, type: 'circle', name: 'Círculo 1', x: 200, y: 150,
  size: 50, rotation: 0, fill: '#818cf8', stroke: '#312e81' }
```

Para cambiar cualquier cosa en el editor el codigo sigue tres pasos

1. Modificar el estado: como añadir una figura al array o cambiar el x de una figura
2. Registrar el cambio: es la funcion llamada recordChange
3. Repintar y guardar: la funcion recordChange se encarga de los dos

```javascript
recordChange() {
    addSnapshot(this.history, this.snapshot(), MAX_HISTORY_ENTRIES); // guarda para deshacer
    this.pendingPropertyEdit = null;
    this.view.renderAll();   // repinta canvas, lista y propiedades
    this.persist();          // guarda en localStorage y programa el guardado en el servidor
}
```

Gracias a ello si quiero modificar o añadir codigo solo tengo que modificar this.state y recordChange

# Click to Mysql

NAVEGADOR (JavaScript)
 1. pointer.js:19      onPointerDown        → detecta el clic y calcula el punto
 2. pointer.js:31      editor.addRegularShape(point)
 3. main.js:239        addRegularShape      → modifica this.state.objects
 4. main.js:350        recordChange         → historial + repintar + persist
 5. main.js:382        scheduleAutoSave     → espera 1 segundo (debounce)
 6. main.js:391        saveToServer         → crea un FormData y hace fetch POST /drawings/autosave
        │
        ▼  HTTP
SERVIDOR (Java)
 7. DrawingController.java:87   @PostMapping("/autosave")   → valida el formulario (@Valid)
 8. DrawingService.java:83      autoSave
        ├─ sin drawingId → create()          → dibujo nuevo
        └─ con drawingId → getEditableDrawing (¿tiene permiso?)
                           → saveNewContent
 9. DrawingRepoImpl            createVersion → INSERT INTO drawings_versions (guarda lo anterior)
                               update        → UPDATE drawings ... version_actual + 1
        │
        ▼
10. MySQL
        │
        ▼  respuesta JSON (id, name, version, updatedAt)
11. main.js   el editor guarda el id y cambia la URL con history.replaceState

# Consultas SQL del programa

Un ejemplo de cada tipo, sacados de `DrawingRepoImpl`. Los `?` son los valores que se pasan desde Java.

**SELECT**: leer datos. Los dibujos del usuario que no están en la papelera, el más reciente primero (`findByOwner`).

```sql
SELECT * FROM drawings WHERE owner_id = ? AND bin = FALSE ORDER BY updated_at DESC
```

**INSERT**: crear datos. Un dibujo nuevo; MySQL pone solo el id, la versión 1 y las fechas (`create`).

```sql
INSERT INTO drawings (name, owner_id, width, height, object_count, json) VALUES (?, ?, ?, ?, ?, ?)
```

**UPDATE**: modificar datos. Mandar un dibujo a la papelera, solo si es del usuario (`moveToTrash`).

```sql
UPDATE drawings SET bin = TRUE WHERE id = ? AND owner_id = ? AND bin = FALSE
```

**DELETE**: borrar datos. Eliminar para siempre un dibujo de la papelera; sus versiones se borran solas por el `ON DELETE CASCADE` (`deleteFromTrash`).

```sql
DELETE FROM drawings WHERE id = ? AND owner_id = ? AND bin = TRUE
```

- R01. Para que la url sea unica y no tenga que recargar la pagina uso window.history.replaceState y el numero que sale viene del fetch del primer guardado 
- R02. Para que la pagina no se recarge al guardar ni al editar uso fetch y no un formulario, cuando hay un cambio Javascript modifica el estado y repinta el canvas y finalmente saveToServer envía el dibujo
- R03. Cada cambio se guarda en localStorage del navegador, storage.js
- R04. Cada acción que cambia el dibujo llama a recordChange, esa funcion llama a persist que guarda el borrador y el programa guarda en el servidor con scheduleAutoSave
- R05. Puedo seleccionar una figura de dos formas: con un click en la lista de objetos o en el canvas, las dos hacen lo mismo guardan el id de state.selectedId
- R06. Uso tres eventos para mover el dibujo: al pulsar, al mover y al soltar. Pointerdown, pointermove, pointerup
- R07. El usuario escribe el ancho y alto en los campos. changeCanvasSize comprueba que esten dentro del rango y recordChange lo cambia
- R08, R09. Se realiza en history.js
- R10. Cada vez que se guarda el dibujo se envia mediante un fetch se puede ver en renderVersionHistory
- R11. No esta hecho
- R12. Copiar, cortar, pegar, duplicar figuras: Lo que hago es guardar una copia de la figura con un nombre e id nuevo y luego lo inserto
- R13. El orden de las capas es el orden del array state.objects
- R14. Cada fila de la lista tiene su propio canvas de 32x32 pixeles. drawThumbnail
- R15. Identifico el color cuando clico encima de una figura, asi la funcion pickColorAt identifica cual figura es y cojo su state.fill
- R16. No esta hecho
- R17. Al pulsar una version se abre una vista previa y si pulsas restaurarVersion hago un fetch al servidor y crea una version nuevo con la version anterior
- R18. Blob + createObjectURL + input type file
- R19. Tengo todos los eventos en shortcutFor, cuando copia un elemento esta creando una copia nunca modifica un elemento
- R20. Uso pointer events para que sea compatibles con movil
