// Ratón, lápiz y dedo sobre el lienzo. Pointer Events funciona igual con los tres (R06 y R20).
import { createPathShape, findShapeAt } from './shapes.js';

export class DrawingPointerController {
    constructor(editor) {
        this.editor = editor;
        this.drag = null;    // figura que se está arrastrando
        this.gesture = null; // trazo a mano alzada en curso
    }

    bindEvents() {
        const { canvas } = this.editor;
        canvas.addEventListener('pointerdown', (event) => this.onPointerDown(event));
        canvas.addEventListener('pointermove', (event) => this.onPointerMove(event));
        canvas.addEventListener('pointerup', (event) => this.onPointerEnd(event));
        canvas.addEventListener('pointercancel', (event) => this.onPointerEnd(event));
    }

    onPointerDown(event) {
        // Solo el primer dedo y el botón izquierdo.
        if (!event.isPrimary || event.button !== 0) {
            return;
        }
        const editor = this.editor;
        if (editor.preview) {
            return; // una versión antigua se mira, no se edita
        }
        editor.commitPendingEdit();
        const point = pointFromEvent(editor.canvas, event);

        if (editor.state.tool === 'freehand') {
            this.beginFreehand(event, point);
        } else if (editor.state.tool === 'eyedropper') {
            editor.pickColorAt(point); // R15
        } else if (editor.state.tool !== 'select') {
            editor.addRegularShape(point);
        } else {
            this.selectShapeAtPoint(event, point);
        }
    }

    selectShapeAtPoint(event, point) {
        const editor = this.editor;
        const shape = findShapeAt(editor.context, editor.state.objects, point.x, point.y);
        if (!shape) {
            editor.clearSelection();
            return;
        }

        editor.state.selectedId = shape.id;
        // Guardamos la distancia entre el clic y el centro para que la figura no "salte" al cursor.
        this.drag = {
            pointerId: event.pointerId,
            shapeId: shape.id,
            offsetX: shape.x - point.x,
            offsetY: shape.y - point.y,
        };
        // Seguimos recibiendo eventos aunque el puntero salga del lienzo.
        editor.canvas.setPointerCapture(event.pointerId);
        editor.canvas.style.cursor = 'grabbing';
        editor.view.renderAll();
        editor.persist();
    }

    onPointerMove(event) {
        const point = pointFromEvent(this.editor.canvas, event);
        if (this.drag?.pointerId === event.pointerId) {
            this.moveDraggedShape(point);
        } else if (this.gesture?.pointerId === event.pointerId) {
            this.gesture.points.push(point);
            this.editor.view.renderCanvas();
        } else {
            this.updateCursor(point);
        }
    }

    // Durante el arrastre solo se repinta. El cambio se registra al soltar (onPointerEnd).
    moveDraggedShape(point) {
        const editor = this.editor;
        const shape = editor.findShape(this.drag.shapeId);
        if (!shape) {
            this.drag = null; // la figura desapareció durante el arrastre, por ejemplo con Ctrl+Z
            return;
        }
        shape.x = clamp(Math.round(point.x + this.drag.offsetX), 0, editor.state.width);
        shape.y = clamp(Math.round(point.y + this.drag.offsetY), 0, editor.state.height);
        editor.view.renderCanvas();
        editor.view.renderProperties();
    }

    updateCursor(point) {
        const editor = this.editor;
        if (editor.state.tool !== 'select') {
            return;
        }
        const shape = findShapeAt(editor.context, editor.state.objects, point.x, point.y);
        editor.canvas.style.cursor = shape ? 'grab' : 'default';
    }

    onPointerEnd(event) {
        if (this.drag?.pointerId === event.pointerId) {
            this.drag = null;
            this.editor.canvas.style.cursor = 'grab';
            this.editor.recordChange();
        } else if (this.gesture?.pointerId === event.pointerId) {
            this.finishFreehand(event);
        }
    }

    beginFreehand(event, point) {
        this.gesture = { pointerId: event.pointerId, points: [point] };
        this.editor.canvas.setPointerCapture(event.pointerId);
        this.editor.view.renderCanvas();
    }

    finishFreehand(event) {
        const editor = this.editor;
        const points = this.gesture.points;
        this.gesture = null;

        // pointercancel: el navegador interrumpió el gesto, así que se descarta.
        const shape = event.type === 'pointercancel'
            ? null
            : createPathShape('freehand', points, editor.state.objects);
        if (!shape) {
            editor.view.renderCanvas();
            return;
        }
        editor.state.objects.push(shape);
        editor.state.selectedId = shape.id;
        editor.recordChange();
    }
}

// Convierte la posición del puntero en pantalla a coordenadas LÓGICAS del lienzo.
// Hace falta porque el CSS puede mostrar el canvas más pequeño que su tamaño real.
function pointFromEvent(canvas, event) {
    const rect = canvas.getBoundingClientRect();
    const contentWidth = rect.width - canvas.clientLeft * 2;   // sin el borde
    const contentHeight = rect.height - canvas.clientTop * 2;
    return {
        x: ((event.clientX - rect.left - canvas.clientLeft) * canvas.width) / contentWidth,
        y: ((event.clientY - rect.top - canvas.clientTop) * canvas.height) / contentHeight,
    };
}

function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
}
