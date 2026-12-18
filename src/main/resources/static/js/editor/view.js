// Pinta en pantalla el estado del editor: lienzo, lista de objetos, propiedades e historial.
// No cambia el estado; solo lo lee.
import { DEFAULT_STROKE, TYPE_LABELS, drawGesture, drawShape, drawThumbnail, isPathType } from './shapes.js';

const ACTIVE_TOOL_CLASSES = ['border-indigo-600', 'bg-indigo-600', 'text-white', 'hover:bg-indigo-700'];
const IDLE_TOOL_CLASSES = ['border-slate-300', 'bg-white', 'text-slate-700', 'hover:bg-slate-50'];
const THUMBNAIL_SIZE = 32;

export class DrawingEditorView {
    constructor(editor) {
        this.editor = editor;
    }

    renderAll() {
        this.renderCanvas();
        this.renderObjectList();
        this.renderVersionHistory();
        this.renderPreview();
        this.renderProperties();
        this.renderTools();
        this.renderRecentColors();
        this.updateDirtyBadge();
        this.updateButtons();
    }

    renderCanvas() {
        const { canvas, context, pointer } = this.editor;
        const content = this.editor.visibleContent();
        // Cambiar width o height borra el canvas, por eso solo se hace si el tamaño cambió.
        if (canvas.width !== content.width) {
            canvas.width = content.width;
        }
        if (canvas.height !== content.height) {
            canvas.height = content.height;
        }

        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        for (const shape of content.objects) {
            drawShape(context, shape); // el orden del array es el orden de las capas
        }
        if (pointer.gesture) {
            drawGesture(context, pointer.gesture.points, DEFAULT_STROKE);
        }
    }

    // La lista se muestra al revés que el array: arriba la figura que se dibuja delante (R13).
    renderObjectList() {
        const { elements } = this.editor;
        const { objects } = this.editor.visibleContent();
        const items = [...objects].reverse().map((shape) => this.buildListItem(shape));
        elements.objectsList.replaceChildren(...items);
        elements.objectsCount.textContent = `(${objects.length})`;
        elements.objectsEmpty.classList.toggle('hidden', objects.length > 0);
    }

    buildListItem(shape) {
        const isSelected = shape.id === this.editor.state.selectedId;
        const item = document.createElement('li');
        item.dataset.id = String(shape.id);
        item.className = 'flex items-center gap-2 rounded-lg border px-2 py-1 text-sm '
            + (isSelected ? 'border-indigo-500 bg-indigo-50' : 'border-transparent hover:bg-slate-50');

        // Miniatura de la figura (R14)
        const thumbnail = document.createElement('canvas');
        thumbnail.width = THUMBNAIL_SIZE;
        thumbnail.height = THUMBNAIL_SIZE;
        thumbnail.className = 'h-8 w-8 shrink-0 rounded border border-slate-200 bg-white';
        drawThumbnail(thumbnail, shape);
        item.append(thumbnail);

        if (this.editor.readOnly) {
            const label = document.createElement('span');
            label.className = 'min-w-0 flex-1 truncate';
            label.textContent = shape.name;
            item.append(label);
            return item;
        }

        item.draggable = true; // se puede arrastrar para cambiar de capa (R13)
        item.classList.add('cursor-move');

        const select = document.createElement('button');
        select.type = 'button';
        select.dataset.action = 'select';
        select.className = 'min-w-0 flex-1 truncate text-left';
        select.textContent = shape.name;
        select.title = `${TYPE_LABELS[shape.type]}: pulsa para seleccionarlo o arrástralo para cambiar su capa`;

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.dataset.action = 'delete';
        remove.className = 'shrink-0 rounded px-2 text-red-600 hover:bg-red-50';
        remove.textContent = '×';
        remove.title = 'Eliminar este objeto';
        remove.setAttribute('aria-label', `Eliminar ${shape.name}`);

        item.append(select, remove);
        return item;
    }

    renderVersionHistory() {
        const { elements, versionHistory, currentVersion, currentVersionDate } = this.editor;

        const current = document.createElement('li');
        current.className = 'rounded-lg bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700';
        current.textContent = `Versión actual ${currentVersion} · ${formatDate(currentVersionDate)}`;
        elements.versionHistoryList.replaceChildren(current);

        const entries = [...versionHistory].sort((a, b) => b.version - a.version);
        for (const entry of entries) {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.version = String(entry.version);
            button.className = 'w-full rounded-lg px-3 py-2 text-left text-sm text-indigo-700 hover:bg-indigo-50';
            button.textContent = `Ver versión ${entry.version} · ${formatDate(entry.createdAt)}`;
            const item = document.createElement('li');
            item.append(button);
            elements.versionHistoryList.append(item);
        }
        elements.versionHistoryEmpty.classList.toggle('hidden', entries.length > 0);
    }

    // Aviso con los botones Copiar, Restaurar y Volver mientras se mira una versión antigua.
    renderPreview() {
        const { elements, preview, readOnly } = this.editor;
        elements.previewPanel.classList.toggle('hidden', !preview);
        elements.previewText.textContent = preview
            ? `Estás viendo la versión ${preview.version}. El dibujo actual no ha cambiado.`
            : '';
        elements.copyVersion.value = preview ? preview.version : ''; // vacío = copiar el dibujo actual

        const locked = Boolean(preview) && !readOnly;
        for (const panel of elements.editPanels) {
            panel.inert = locked; // inert: no se puede pulsar ni escribir dentro
            panel.classList.toggle('opacity-50', locked);
        }
    }

    renderProperties() {
        const { elements, preview, readOnly } = this.editor;
        if (readOnly) {
            return;
        }
        const shape = preview ? null : this.editor.selectedShape();
        elements.propsEmpty.classList.toggle('hidden', Boolean(shape));
        elements.propsForm.classList.toggle('hidden', !shape);
        if (!shape) {
            return;
        }

        setField(elements.propName, shape.name);
        for (const [key, input] of Object.entries(elements.propNumbers)) {
            setField(input, shape[key]);
        }
        setField(elements.propFill, shape.fill);
        // Los trazos a mano alzada no tienen relleno.
        elements.propFillRow.classList.toggle('hidden', isPathType(shape.type));
    }

    renderTools() {
        const { elements, state, canvas, pointer } = this.editor;
        for (const button of elements.toolButtons) {
            const isActive = button.dataset.tool === state.tool;
            button.classList.remove(...(isActive ? IDLE_TOOL_CLASSES : ACTIVE_TOOL_CLASSES));
            button.classList.add(...(isActive ? ACTIVE_TOOL_CLASSES : IDLE_TOOL_CLASSES));
            button.setAttribute('aria-pressed', String(isActive));
        }
        if (state.tool !== 'select') {
            canvas.style.cursor = 'crosshair';
        } else if (!pointer.drag) {
            canvas.style.cursor = 'default';
        }
    }

    // Paleta con los últimos colores usados (R15). Al pulsar uno pasa a ser el color de relleno.
    renderRecentColors() {
        const { elements, state, readOnly } = this.editor;
        if (readOnly) {
            return;
        }
        const buttons = state.recentColors.map((color) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.color = color;
            button.className = 'h-6 w-6 rounded border border-slate-300';
            button.style.backgroundColor = color;
            button.title = `Usar ${color}`;
            return button;
        });
        elements.recentColors.replaceChildren(...buttons);
    }

    updateButtons() {
        const { elements, history, clipboard, readOnly } = this.editor;
        if (readOnly) {
            return;
        }
        elements.undoButton.disabled = history.index <= 0;
        elements.redoButton.disabled = history.index >= history.snapshots.length - 1;
        elements.pasteButton.disabled = !clipboard;
    }

    updateStatus(text) {
        if (this.editor.elements.status) {
            this.editor.elements.status.textContent = text;
        }
    }

    updateDirtyBadge() {
        const badge = this.editor.elements.dirtyBadge;
        if (badge) {
            badge.classList.toggle('hidden', !this.editor.hasUnsavedServerChanges());
        }
    }

    syncInputs() {
        const { elements, state } = this.editor;
        const { name, width, height } = this.editor.visibleContent();
        elements.name.value = name;
        elements.width.value = String(width);
        elements.height.value = String(height);
        elements.canvasInfo.textContent = `Lienzo lógico: ${width} × ${height} px`;
        if (elements.fill) {
            elements.fill.value = state.fill;
        }
    }
}

// Solo cambia el valor si es distinto, para no mover el cursor mientras el usuario escribe.
function setField(input, value) {
    const text = String(value);
    if (input.value !== text) {
        input.value = text;
    }
}

function formatDate(value) {
    return value ? new Date(value).toLocaleString('es-ES') : 'fecha no disponible';
}
