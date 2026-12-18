// Punto de entrada del editor. Guarda el estado y coordina el resto de módulos:
//   shapes.js  -> crear, copiar, dibujar y exportar figuras
//   pointer.js -> ratón y dedo sobre el lienzo
//   view.js    -> pintar la interfaz
//   history.js -> deshacer y rehacer
//   storage.js -> borrador en localStorage
//
// REGLA DE ORO: para cambiar el dibujo, modifica this.state y llama a this.recordChange().
// recordChange se encarga del historial, de repintar y de guardar.
import { clearDraft, draftKey, loadDraft, saveDraft } from './storage.js';
import {
    DEFAULT_FILL,
    MAX_SHAPE_SIZE,
    MIN_SHAPE_SIZE,
    TYPE_LABELS,
    cloneShape,
    copyShape,
    createShape,
    findShapeAt,
    isPathType,
    normalizeRotation,
    sanitizeShapes,
    toSvg,
} from './shapes.js';
import { addSnapshot, moveHistory, restoreHistory } from './history.js';
import { DrawingPointerController } from './pointer.js';
import { DrawingEditorView } from './view.js';

const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 600;
const MIN_CANVAS_SIZE = 100;
const MAX_CANVAS_SIZE = 2000;
const MAX_NAME_LENGTH = 50;
const MAX_HISTORY_ENTRIES = 20;
const MAX_RECENT_COLORS = 10;
const PASTE_OFFSET = 20;        // px que se desplaza una figura pegada o duplicada
const SERVER_SAVE_DELAY = 1000; // ms sin cambios antes de guardar en el servidor
const CHECK_CHANGES_DELAY = 3000; // cada cuántos ms se pregunta si otro usuario ha guardado cambios

class DrawingEditor {
    constructor(root) {
        // 1. Datos que el servidor ha dejado en los atributos data-* de la plantilla.
        const data = root.dataset;
        this.user = data.user;
        this.mode = data.mode; // 'new', 'edit' o 'view'
        this.readOnly = this.mode === 'view';
        this.drawingId = data.drawingId || '';
        this.autoSaveUrl = data.autosaveUrl;
        this.drawingsUrl = data.drawingsUrl;
        this.currentVersion = Number(data.currentVersion) || 1;
        this.currentVersionDate = data.currentVersionDate || '';
        this.versionHistory = JSON.parse(data.versions || '[]');

        // Lo que hay guardado en el servidor. Sirve para saber si hay cambios pendientes.
        this.serverContent = {
            name: data.name || '',
            width: toSize(data.width, DEFAULT_WIDTH),
            height: toSize(data.height, DEFAULT_HEIGHT),
            objects: sanitizeShapes(JSON.parse(data.objects || '[]')),
        };

        // 2. Estado del editor: el borrador local si existe, si no lo del servidor.
        // Un borrador hecho sobre una versión antigua no sirve: taparía los cambios de otro usuario.
        this.storageKey = draftKey(this.user, this.drawingId || null);
        const savedDraft = this.readOnly ? null : loadDraft(this.storageKey);
        const draft = savedDraft?.baseVersion === this.currentVersion ? savedDraft : null;
        this.state = this.createState(draft);
        this.history = restoreHistory(draft, this.snapshot());
        this.clipboard = null; // figura copiada o cortada (R12)
        this.preview = null;   // versión antigua que se está viendo: { version, name, width, height, objects }

        // 3. Elementos de la página y módulos auxiliares.
        this.canvas = document.getElementById('canvas');
        this.context = this.canvas.getContext('2d');
        this.elements = collectElements();
        this.pointer = new DrawingPointerController(this);
        this.view = new DrawingEditorView(this);

        // 4. Control del guardado automático.
        this.autoSaveTimer = null;
        this.saving = false;    // hay una petición al servidor en curso
        this.saveAgain = false; // llegaron cambios mientras se guardaba

        this.view.syncInputs();
        this.view.renderAll();
        this.bindEvents();
        this.view.updateStatus(draft
            ? 'Borrador recuperado de este navegador'
            : 'Los cambios se guardan automáticamente en el servidor');
        this.scheduleAutoSave(); // por si el borrador tenía cambios sin enviar
        window.setInterval(() => this.checkForChanges(), CHECK_CHANGES_DELAY);
    }

    createState(draft) {
        const source = draft ?? this.serverContent;
        return {
            name: source.name,
            width: source.width,
            height: source.height,
            objects: sanitizeShapes(source.objects), // también hace una copia
            selectedId: draft?.selectedId ?? null,
            tool: draft?.tool ?? 'select',
            fill: draft?.fill ?? DEFAULT_FILL,
            recentColors: Array.isArray(draft?.recentColors) ? draft.recentColors : [],
        };
    }

    // Copia del contenido del dibujo (sin la herramienta ni la selección).
    snapshot() {
        return {
            name: this.state.name,
            width: this.state.width,
            height: this.state.height,
            objects: this.state.objects.map(cloneShape),
        };
    }

    // Lo que se ve en pantalla: la versión en vista previa o, si no hay, el dibujo actual.
    visibleContent() {
        return this.preview ?? this.state;
    }

    // ---------- Eventos ----------

    bindEvents() {
        const el = this.elements;
        el.versionHistoryList.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-version]');
            if (button) {
                this.openPreview(Number(button.dataset.version));
            }
        });
        el.closePreviewButton.addEventListener('click', () => this.closePreview());
        // Exportar también se puede en modo solo lectura (R18).
        el.exportSvgButton.addEventListener('click', () => this.exportSvg());
        el.exportJsonButton.addEventListener('click', () => this.exportJson());
        if (this.readOnly) {
            return;
        }

        this.canvas.style.touchAction = 'none'; // evita que el dedo haga scroll o zoom sobre el lienzo
        this.pointer.bindEvents();

        // Herramientas y color de las figuras nuevas
        el.toolButtons.forEach((button) => {
            button.addEventListener('click', () => this.setTool(button.dataset.tool));
        });
        el.fill.addEventListener('input', () => {
            this.state.fill = el.fill.value;
            this.persist();
        });
        el.fill.addEventListener('change', () => this.useColor(el.fill.value));
        el.recentColors.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-color]');
            if (button) {
                this.useColor(button.dataset.color);
            }
        });

        // Botones
        el.objectsList.addEventListener('click', (event) => this.onListClick(event));
        el.clearButton.addEventListener('click', () => this.clearAll());
        el.undoButton.addEventListener('click', () => this.undo());
        el.redoButton.addEventListener('click', () => this.redo());
        el.pasteButton.addEventListener('click', () => this.paste());
        el.copyButton.addEventListener('click', () => this.copySelected());
        el.cutButton.addEventListener('click', () => this.cutSelected());
        el.duplicateButton.addEventListener('click', () => this.duplicateSelected());
        el.deleteSelected.addEventListener('click', () => this.removeShape(this.state.selectedId));
        el.discardButton.addEventListener('click', () => this.discardDraft());
        el.copyForm.addEventListener('submit', (event) => this.onCopySubmit(event));
        el.restoreButton.addEventListener('click', () => this.restoreVersion(this.preview.version));
        el.helpButton.addEventListener('click', () => this.toggleHelp());

        // Importar JSON: el botón abre el selector de archivos, que está oculto.
        el.importJsonButton.addEventListener('click', () => el.importFile.click());
        el.importFile.addEventListener('change', () => {
            const file = el.importFile.files[0];
            el.importFile.value = ''; // así se puede volver a importar el mismo archivo
            if (file) {
                this.importJson(file);
            }
        });

        // Reordenar capas arrastrando en la lista (R13)
        el.objectsList.addEventListener('dragstart', (event) => {
            event.dataTransfer.setData('text/plain', event.target.closest('li').dataset.id);
            event.dataTransfer.effectAllowed = 'move';
        });
        el.objectsList.addEventListener('dragover', (event) => {
            if (event.target.closest('li')) {
                event.preventDefault(); // sin esto el navegador no deja soltar
            }
        });
        el.objectsList.addEventListener('drop', (event) => {
            const target = event.target.closest('li');
            if (target) {
                event.preventDefault();
                this.moveLayer(Number(event.dataTransfer.getData('text/plain')), Number(target.dataset.id));
            }
        });

        // Nombre y tamaño del dibujo.
        // 'input' salta con cada tecla; 'change' al terminar de editar. Solo 'change' va al historial.
        el.name.addEventListener('input', () => {
            this.state.name = el.name.value;
            this.persist();
        });
        el.name.addEventListener('change', () => this.recordChange());
        el.width.addEventListener('change', () => this.changeCanvasSize(el.width, 'width'));
        el.height.addEventListener('change', () => this.changeCanvasSize(el.height, 'height'));

        // Panel de propiedades de la figura seleccionada
        el.propName.addEventListener('input', () => {
            this.selectedShape().name = el.propName.value;
            this.persist();
        });
        el.propName.addEventListener('change', () => this.commitShapeName());
        for (const [key, input] of Object.entries(el.propNumbers)) {
            input.addEventListener('change', () => this.changeShapeNumber(key, input));
        }
        el.propFill.addEventListener('input', () => {
            this.selectedShape().fill = el.propFill.value;
            this.view.renderCanvas();
        });
        el.propFill.addEventListener('change', () => {
            this.addRecentColor(el.propFill.value);
            this.recordChange();
        });

        document.addEventListener('keydown', (event) => this.onKeyDown(event));
    }

    // La copia se hace en el servidor con lo que hay guardado. Si hay cambios pendientes, primero se guardan.
    async onCopySubmit(event) {
        if (this.preview || !this.hasUnsavedServerChanges()) {
            return; // el formulario se envía normalmente
        }
        event.preventDefault();
        if (await this.saveToServer()) {
            this.elements.copyForm.submit();
        }
    }

    onListClick(event) {
        const button = event.target.closest('button[data-action]');
        if (!button) {
            return;
        }
        const id = Number(button.closest('li').dataset.id);
        if (button.dataset.action === 'delete') {
            this.removeShape(id);
        } else {
            this.commitPendingEdit();
            this.state.selectedId = id;
            this.view.renderAll();
            this.persist();
        }
    }

    // Atajos de teclado (R19). Mientras se escribe en un campo no se interfiere.
    onKeyDown(event) {
        if (this.preview) {
            return; // una versión antigua se mira, no se edita
        }
        const target = event.target;
        if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) {
            return;
        }
        // Con la ayuda abierta solo funciona "?" (para cerrarla). Escape la cierra el propio <dialog>.
        if (this.elements.helpDialog.open && event.key !== '?') {
            return;
        }
        const action = this.shortcutFor(event);
        if (action) {
            event.preventDefault(); // evita la acción del navegador (Ctrl+D = marcador, flechas = scroll...)
            action();
        }
    }

    // Devuelve la función que corresponde a la tecla, o null si la tecla no hace nada.
    shortcutFor(event) {
        const shape = this.selectedShape();
        if (event.ctrlKey || event.metaKey) {
            switch (event.key.toLowerCase()) {
                case 'z': return event.shiftKey ? () => this.redo() : () => this.undo();
                case 'y': return () => this.redo();
                case 'c': return shape && (() => this.copySelected());
                case 'x': return shape && (() => this.cutSelected());
                case 'v': return this.clipboard && (() => this.paste());
                case 'd': return shape && (() => this.duplicateSelected());
                default: return null;
            }
        }
        const step = event.shiftKey ? 10 : 1;
        switch (event.key) {
            case '?': return () => this.toggleHelp();
            case 'Delete':
            case 'Backspace': return shape && (() => this.removeShape(shape.id));
            case 'ArrowLeft': return shape && (() => this.moveSelected(-step, 0));
            case 'ArrowRight': return shape && (() => this.moveSelected(step, 0));
            case 'ArrowUp': return shape && (() => this.moveSelected(0, -step));
            case 'ArrowDown': return shape && (() => this.moveSelected(0, step));
            default: return null;
        }
    }

    toggleHelp() {
        const dialog = this.elements.helpDialog;
        if (dialog.open) {
            dialog.close();
        } else {
            dialog.showModal();
        }
    }

    // Si un campo de propiedades tiene el foco, lo cerramos para que su 'change' se aplique
    // a la figura actual antes de seleccionar otra.
    commitPendingEdit() {
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && active !== this.elements.fill) {
            active.blur();
        }
    }

    // ---------- Acciones sobre el dibujo (todas siguen la regla de oro) ----------

    setTool(tool) {
        this.state.tool = tool;
        this.view.renderTools();
        this.persist();
    }

    addRegularShape(point) {
        const shape = createShape(this.state.tool, point.x, point.y, this.state.objects, this.state.fill);
        this.state.objects.push(shape);
        this.state.selectedId = shape.id;
        this.recordChange();
    }

    removeShape(id) {
        this.state.objects = this.state.objects.filter((shape) => shape.id !== id);
        if (this.state.selectedId === id) {
            this.state.selectedId = null;
        }
        this.recordChange();
    }

    clearAll() {
        if (this.state.objects.length === 0 || !confirm('¿Eliminar todos los objetos del dibujo?')) {
            return;
        }
        this.state.objects = [];
        this.state.selectedId = null;
        this.recordChange();
    }

    // Seleccionar no es un cambio del dibujo: se guarda en el borrador pero no va al historial.
    clearSelection() {
        if (this.state.selectedId !== null) {
            this.state.selectedId = null;
            this.view.renderAll();
            this.persist();
        }
    }

    commitShapeName() {
        const shape = this.selectedShape();
        shape.name = this.elements.propName.value.trim() || TYPE_LABELS[shape.type];
        this.recordChange();
    }

    changeShapeNumber(key, input) {
        const shape = this.selectedShape();
        const typed = Math.round(Number(input.value));
        if (input.value.trim() === '' || !Number.isFinite(typed)) {
            input.value = shape[key]; // valor no válido: se vuelve al anterior
            return;
        }
        const limits = {
            x: (value) => clamp(value, 0, this.state.width),
            y: (value) => clamp(value, 0, this.state.height),
            size: (value) => clamp(value, MIN_SHAPE_SIZE, MAX_SHAPE_SIZE),
            rotation: normalizeRotation,
        };
        shape[key] = limits[key](typed);
        input.value = String(shape[key]);
        this.recordChange();
    }

    // Mover con las flechas del teclado (R19)
    moveSelected(dx, dy) {
        const shape = this.selectedShape();
        shape.x = clamp(shape.x + dx, 0, this.state.width);
        shape.y = clamp(shape.y + dy, 0, this.state.height);
        this.recordChange();
    }

    // Reordenar capas (R13): la figura arrastrada ocupa el lugar de la figura sobre la que se suelta.
    moveLayer(draggedId, targetId) {
        const objects = this.state.objects;
        const from = objects.findIndex((shape) => shape.id === draggedId);
        const to = objects.findIndex((shape) => shape.id === targetId);
        if (from === -1 || from === to) {
            return; // se soltó sobre sí misma o se arrastró algo que no era una figura
        }
        const [shape] = objects.splice(from, 1);
        objects.splice(to, 0, shape);
        this.recordChange();
    }

    changeCanvasSize(input, key) {
        this.state[key] = toSize(input.value, this.state[key]);
        this.view.syncInputs();
        this.recordChange();
    }

    discardDraft() {
        const question = this.mode === 'edit'
            ? '¿Descartar los cambios locales y volver a la versión guardada en el servidor?'
            : '¿Vaciar el borrador local y empezar un dibujo vacío?';
        if (!confirm(question)) {
            return;
        }
        window.clearTimeout(this.autoSaveTimer);
        clearDraft(this.storageKey);
        this.state = this.createState(null);
        this.history = { snapshots: [this.snapshot()], index: 0 };
        this.view.syncInputs();
        this.view.renderAll();
        this.view.updateStatus('Borrador local eliminado');
    }

    // ---------- Copiar, cortar, pegar y duplicar (R12) ----------

    copySelected() {
        this.clipboard = cloneShape(this.selectedShape());
        this.view.updateButtons();
        this.view.updateStatus('Objeto copiado');
    }

    cutSelected() {
        this.copySelected();
        this.removeShape(this.state.selectedId);
    }

    paste() {
        // La copia pegada pasa al portapapeles: así cada pegado sale un poco más desplazado.
        this.clipboard = cloneShape(this.insertCopy(this.clipboard));
    }

    duplicateSelected() {
        this.insertCopy(this.selectedShape());
    }

    insertCopy(source) {
        const copy = copyShape(source, this.state.objects, PASTE_OFFSET);
        copy.x = clamp(copy.x, 0, this.state.width);
        copy.y = clamp(copy.y, 0, this.state.height);
        this.state.objects.push(copy);
        this.state.selectedId = copy.id;
        this.recordChange();
        return copy;
    }

    // ---------- Colores: cuentagotas y colores recientes (R15) ----------

    // Cuentagotas: el color de la figura pulsada pasa a ser el color de relleno.
    pickColorAt(point) {
        const shape = findShapeAt(this.context, this.state.objects, point.x, point.y);
        if (shape) {
            this.useColor(isPathType(shape.type) ? shape.stroke : shape.fill);
        }
    }

    // El color de relleno no forma parte del dibujo: no va al historial, solo al borrador.
    useColor(color) {
        this.state.fill = color;
        this.elements.fill.value = color;
        this.addRecentColor(color);
        this.view.renderRecentColors();
        this.persist();
    }

    addRecentColor(color) {
        const others = this.state.recentColors.filter((recent) => recent !== color);
        this.state.recentColors = [color, ...others].slice(0, MAX_RECENT_COLORS);
    }

    // ---------- Exportar e importar (R18) ----------

    exportSvg() {
        const { width, height, objects } = this.visibleContent();
        const svg = toSvg(width, height, objects);
        downloadFile(`${this.fileName()}.svg`, svg, 'image/svg+xml');
    }

    // El JSON tiene el mismo formato que se importa: { name, width, height, objects }.
    exportJson() {
        const { name, width, height, objects } = this.visibleContent();
        const json = JSON.stringify({ name, width, height, objects }, null, 2);
        downloadFile(`${this.fileName()}.json`, json, 'application/json');
    }

    fileName() {
        return this.visibleContent().name.trim().replace(/[^\w-]+/g, '_') || 'dibujo';
    }

    // El archivo viene de fuera: se limpia igual que lo que llega del servidor.
    async importJson(file) {
        try {
            const data = JSON.parse(await file.text());
            if (!Array.isArray(data?.objects)) {
                throw new Error('el archivo no tiene una lista "objects"');
            }
            if (typeof data.name === 'string') {
                this.state.name = data.name.slice(0, MAX_NAME_LENGTH);
            }
            this.state.width = toSize(data.width, this.state.width);
            this.state.height = toSize(data.height, this.state.height);
            this.state.objects = sanitizeShapes(data.objects);
            this.state.selectedId = null;
            this.view.syncInputs();
            this.recordChange(); // se puede deshacer y se guarda en el servidor como cualquier cambio
            this.view.updateStatus(`Importado "${file.name}"`);
        } catch (error) {
            this.view.updateStatus(`No se pudo importar: ${error.message}`);
        }
    }

    // ---------- Deshacer y rehacer ----------

    undo() {
        const snapshot = moveHistory(this.history, -1);
        if (snapshot) {
            this.applySnapshot(snapshot);
        }
    }

    redo() {
        const snapshot = moveHistory(this.history, 1);
        if (snapshot) {
            this.applySnapshot(snapshot);
        }
    }

    applySnapshot(snapshot) {
        this.state.name = snapshot.name;
        this.state.width = snapshot.width;
        this.state.height = snapshot.height;
        this.state.objects = snapshot.objects.map(cloneShape);
        if (!this.selectedShape()) {
            this.state.selectedId = null;
        }
        this.view.syncInputs();
        this.view.renderAll();
        this.persist();
    }

    // ---------- Guardado ----------

    // Se llama después de cada cambio del dibujo.
    recordChange() {
        addSnapshot(this.history, this.snapshot(), MAX_HISTORY_ENTRIES);
        this.view.renderAll();
        this.persist();
    }

    // Guarda el borrador en el navegador y programa el guardado en el servidor.
    persist() {
        if (this.readOnly) {
            return;
        }
        saveDraft(this.storageKey, {
            ...this.snapshot(),
            baseVersion: this.currentVersion, // versión del servidor sobre la que se han hecho los cambios
            selectedId: this.state.selectedId,
            tool: this.state.tool,
            fill: this.state.fill,
            recentColors: this.state.recentColors,
            history: this.history.snapshots,
            historyIndex: this.history.index,
        });
        if (this.hasUnsavedServerChanges()) {
            this.view.updateStatus('Borrador guardado en este navegador');
            this.scheduleAutoSave();
        } else {
            this.view.updateStatus('Dibujo guardado en el servidor');
        }
    }

    hasUnsavedServerChanges() {
        return JSON.stringify(this.snapshot()) !== JSON.stringify(this.serverContent);
    }

    // Espera SERVER_SAVE_DELAY sin cambios antes de enviar. Así no se envía una petición por tecla.
    scheduleAutoSave() {
        if (this.readOnly || !this.hasUnsavedServerChanges()) {
            return;
        }
        window.clearTimeout(this.autoSaveTimer);
        this.autoSaveTimer = window.setTimeout(() => this.saveToServer(), SERVER_SAVE_DELAY);
    }

    // Envía el dibujo con fetch (R02 y R04). Devuelve true si el servidor queda al día.
    async saveToServer() {
        if (this.saving) {
            this.saveAgain = true; // no enviamos dos peticiones a la vez
            return false;
        }
        if (!this.hasUnsavedServerChanges()) {
            return true;
        }

        const snapshot = this.snapshot();
        const form = new FormData();
        form.append('name', snapshot.name);
        form.append('width', snapshot.width);
        form.append('height', snapshot.height);
        form.append('objectCount', snapshot.objects.length);
        form.append('drawingJson', JSON.stringify(snapshot.objects));
        if (this.drawingId) {
            form.append('drawingId', this.drawingId);
            form.append('baseVersion', this.currentVersion);
        }

        this.saving = true;
        try {
            const response = await fetch(this.autoSaveUrl, { method: 'POST', body: form });
            if (response.status === 409) {
                await this.loadLatestAfterConflict();
                return false;
            }
            if (!response.ok) {
                throw new Error(await response.text());
            }
            const saved = await response.json();

            if (this.drawingId) {
                this.addCurrentVersionToHistory(); // la versión que había pasa al historial
            } else {
                this.activateSavedDrawing(saved);  // primer guardado de un dibujo nuevo
            }
            this.currentVersion = saved.version;
            this.currentVersionDate = saved.updatedAt;
            this.serverContent = { ...snapshot, name: saved.name };

            // El servidor pone un nombre aleatorio si estaba vacío, y quita espacios.
            if (this.state.name === snapshot.name) {
                this.state.name = saved.name;
                if (document.activeElement !== this.elements.name) {
                    this.elements.name.value = this.visibleContent().name;
                }
            }
            this.persist();
            this.view.updateDirtyBadge();
            this.view.renderVersionHistory();
            return true;
        } catch (error) {
            this.view.updateStatus(`No se pudo guardar: ${error.message}`);
            return false;
        } finally {
            this.saving = false;
            if (this.saveAgain) {
                this.saveAgain = false;
                this.scheduleAutoSave();
            }
        }
    }

    // Un dibujo nuevo ya existe en el servidor: pasa a modo edición y cambia la URL (R01).
    activateSavedDrawing(saved) {
        clearDraft(this.storageKey); // el borrador de "nuevo" ya no hace falta
        this.drawingId = String(saved.id);
        this.storageKey = draftKey(this.user, this.drawingId);
        this.mode = 'edit';

        const url = `${this.drawingsUrl}${this.drawingId}`;
        const el = this.elements;
        el.title.textContent = `Editar: ${saved.name}`;
        el.versionHistory.classList.remove('hidden');
        el.copyForm.action = `${url}/copy`;
        el.copyForm.classList.remove('hidden');
        el.discardButton.textContent = 'Descartar cambios';
        el.discardButton.title = 'Borra el borrador de este navegador y vuelve a la versión guardada en el servidor';
        // replaceState cambia la URL sin recargar y sin añadir una entrada al historial del navegador.
        window.history.replaceState(null, '', url);
    }

    // ---------- Cambios de otros usuarios ----------

    // Se ejecuta cada CHECK_CHANGES_DELAY. Si otro usuario ha guardado, carga su versión.
    async checkForChanges() {
        if (!this.drawingId || !this.canReceiveChanges()) {
            return;
        }
        const knownVersion = this.currentVersion;
        try {
            const changes = await this.fetchChanges();
            // Mientras llegaba la respuesta el usuario puede haber empezado a editar: se vuelve a comprobar.
            if (changes && knownVersion === this.currentVersion && this.canReceiveChanges()) {
                this.applyChanges(changes);
                this.view.updateStatus('Otro usuario ha modificado el dibujo: ya ves la última versión');
            }
        } catch {
            this.view.updateStatus('No se ha podido comprobar si hay cambios de otros usuarios');
        }
    }

    // No se cambia el dibujo mientras el usuario lo está modificando o guardando.
    canReceiveChanges() {
        return !this.saving && !this.pointer.drag && !this.pointer.gesture && !this.hasUnsavedServerChanges();
    }

    // Devuelve { drawing, versions } o null si el servidor no tiene nada más nuevo.
    async fetchChanges() {
        const response = await fetch(`${this.drawingsUrl}${this.drawingId}/changes?version=${this.currentVersion}`);
        if (!response.ok) {
            throw new Error('no se ha podido cargar la última versión');
        }
        return response.status === 204 ? null : response.json();
    }

    applyChanges({ drawing, versions }) {
        this.versionHistory.push(...versions);
        this.loadVersionContent(drawing);
        this.currentVersion = drawing.version;
        this.currentVersionDate = drawing.updatedAt;
        this.serverContent = this.snapshot();
        // Deshacer empieza de cero: si no, Ctrl+Z borraría los cambios del otro usuario.
        this.history = { snapshots: [this.snapshot()], index: 0 };
        this.elements.title.textContent = this.readOnly ? drawing.name : `Editar: ${drawing.name}`;
        this.view.renderAll();
        this.persist();
    }

    // Otro usuario guardó antes (409): gana su versión y se descarta el cambio que no se ha podido guardar.
    async loadLatestAfterConflict() {
        const changes = await this.fetchChanges();
        if (changes) {
            this.applyChanges(changes);
        }
        this.view.updateStatus('Otro usuario ha guardado antes que tú: se ha cargado su versión y tu último cambio no se ha guardado');
    }

    // ---------- Historial de versiones del servidor (R10 y R17) ----------

    // Añade a la lista la versión que acaba de dejar de ser la actual, con el mismo formato que el servidor.
    addCurrentVersionToHistory() {
        const old = this.serverContent;
        this.versionHistory.push({
            version: this.currentVersion,
            createdAt: this.currentVersionDate,
            json: JSON.stringify({
                name: old.name,
                width: old.width,
                height: old.height,
                objectCount: old.objects.length,
                drawingJson: JSON.stringify(old.objects),
            }),
        });
    }

    // Carga en el editor el contenido de una versión ({ name, width, height, drawingJson }).
    loadVersionContent(content) {
        this.state.name = content.name;
        this.state.width = content.width;
        this.state.height = content.height;
        this.state.objects = sanitizeShapes(JSON.parse(content.drawingJson));
        if (!this.selectedShape()) {
            this.state.selectedId = null;
        }
        this.view.syncInputs();
    }

    // Enseña una versión antigua. No toca this.state, así que no se guarda ni se pierde nada.
    openPreview(version) {
        const entry = this.versionHistory.find((item) => item.version === version);
        const { name, width, height, drawingJson } = JSON.parse(entry.json);
        this.preview = { version, name, width, height, objects: sanitizeShapes(JSON.parse(drawingJson)) };
        this.view.syncInputs();
        this.view.renderAll();
        this.elements.previewPanel.scrollIntoView({ block: 'start' }); // el historial está al final de la página
    }

    closePreview() {
        this.preview = null;
        this.view.syncInputs();
        this.view.renderAll();
    }

    // Botón "Restaurar" de la vista previa: el servidor convierte la versión en la actual.
    async restoreVersion(version) {
        if (this.saving) {
            this.view.updateStatus('Guardando cambios, vuelve a intentarlo en un momento');
            return;
        }
        // Primero se guardan los cambios pendientes para no perderlos.
        window.clearTimeout(this.autoSaveTimer);
        if (!(await this.saveToServer())) {
            return;
        }
        window.clearTimeout(this.autoSaveTimer);

        this.view.updateStatus(`Restaurando la versión ${version}…`);
        const form = new FormData();
        form.append('version', version);
        form.append('baseVersion', this.currentVersion);
        this.saving = true;
        try {
            const response = await fetch(`${this.drawingsUrl}${this.drawingId}/versions/restore`, {
                method: 'POST',
                body: form,
            });
            if (response.status === 409) {
                await this.loadLatestAfterConflict();
                return;
            }
            if (!response.ok) {
                throw new Error(await response.text());
            }
            const restored = await response.json();

            this.addCurrentVersionToHistory();
            this.preview = null;
            this.loadVersionContent(restored);
            this.currentVersion = restored.version;
            this.currentVersionDate = restored.updatedAt;
            this.serverContent = this.snapshot();
            this.recordChange(); // así también se puede deshacer la restauración
            this.view.updateStatus(`Se ha restaurado la versión ${version}`);
        } catch (error) {
            this.view.updateStatus(`No se pudo restaurar: ${error.message}`);
        } finally {
            this.saving = false;
        }
    }

    // ---------- Utilidades ----------

    selectedShape() {
        return this.findShape(this.state.selectedId);
    }

    findShape(id) {
        return this.state.objects.find((shape) => shape.id === id) ?? null;
    }
}

// En modo solo lectura muchos de estos elementos no existen y valen null.
function collectElements() {
    const byId = (id) => document.getElementById(id);
    return {
        title: byId('editor-title'),
        canvasInfo: byId('canvas-info'),
        name: byId('drawing-name'),
        width: byId('canvas-width'),
        height: byId('canvas-height'),
        objectsList: byId('objects-list'),
        objectsCount: byId('objects-count'),
        objectsEmpty: byId('objects-empty'),
        versionHistory: byId('version-history'),
        versionHistoryEmpty: byId('version-history-empty'),
        versionHistoryList: byId('version-history-list'),
        copyForm: byId('copy-form'),
        copyVersion: byId('copy-version'),
        previewPanel: byId('version-preview'),
        previewText: byId('version-preview-text'),
        restoreButton: byId('btn-restore-version'),
        closePreviewButton: byId('btn-close-preview'),
        editPanels: [...document.querySelectorAll('[data-edit-panel]')],
        exportSvgButton: byId('btn-export-svg'),
        exportJsonButton: byId('btn-export-json'),
        importJsonButton: byId('btn-import-json'),
        importFile: byId('import-file'),
        status: byId('save-status'),
        dirtyBadge: byId('dirty-badge'),
        discardButton: byId('btn-discard'),
        toolButtons: [...document.querySelectorAll('[data-tool]')],
        fill: byId('tool-fill'),
        recentColors: byId('recent-colors'),
        clearButton: byId('btn-clear'),
        undoButton: byId('btn-undo'),
        redoButton: byId('btn-redo'),
        pasteButton: byId('btn-paste'),
        helpButton: byId('btn-help'),
        helpDialog: byId('help-dialog'),
        propsEmpty: byId('props-empty'),
        propsForm: byId('props-form'),
        propName: byId('prop-name'),
        propFill: byId('prop-fill'),
        propFillRow: byId('prop-fill-row'),
        copyButton: byId('btn-copy'),
        cutButton: byId('btn-cut'),
        duplicateButton: byId('btn-duplicate'),
        deleteSelected: byId('btn-delete-selected'),
        propNumbers: {
            x: byId('prop-x'),
            y: byId('prop-y'),
            size: byId('prop-size'),
            rotation: byId('prop-rotation'),
        },
    };
}

// Convierte un texto a un tamaño de lienzo válido (entre 100 y 2000), o devuelve fallback.
function toSize(value, fallback) {
    const number = Math.round(Number(value));
    return value && Number.isFinite(number) ? clamp(number, MIN_CANVAS_SIZE, MAX_CANVAS_SIZE) : fallback;
}

function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
}

// Descarga un texto como archivo: se crea un enlace temporal con download y se pulsa.
function downloadFile(fileName, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
}

const root = document.getElementById('editor');
if (root) {
    new DrawingEditor(root);
}
