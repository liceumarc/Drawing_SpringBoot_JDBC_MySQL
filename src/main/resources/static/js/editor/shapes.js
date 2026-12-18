// Todo lo relacionado con una figura: crearla, copiarla, dibujarla, exportarla a SVG
// y saber si un punto cae dentro.

export const TYPE_LABELS = Object.freeze({
    circle: 'Círculo',
    square: 'Cuadrado',
    triangle: 'Triángulo',
    star: 'Estrella',
    freehand: 'Dibujo a mano alzada',
});

export const DEFAULT_FILL = '#818cf8';
export const DEFAULT_STROKE = '#312e81';
export const MIN_SHAPE_SIZE = 1;
export const MAX_SHAPE_SIZE = 2000;

const DEFAULT_SIZES = Object.freeze({
    circle: 50,
    square: 100,
    triangle: 60,
    star: 60,
    freehand: 10,
});
const STAR_POINTS = 7;
const STAR_INNER_RATIO = 0.45;
const HIT_MARGIN = 4;
const LINE_WIDTH = 2;

// Las figuras "de trazo" se definen con una lista de puntos en vez de una forma fija.
export function isPathType(type) {
    return type === 'freehand';
}

export function createShape(type, x, y, existing, fill) {
    return {
        id: nextId(existing),
        type,
        name: nextName(type, existing),
        x: Math.round(x),
        y: Math.round(y),
        size: DEFAULT_SIZES[type],
        rotation: 0,
        fill,
        stroke: DEFAULT_STROKE,
    };
}

// Convierte los puntos de un gesto a mano alzada en una figura.
// Los puntos se guardan relativos al centro y divididos por size, para poder mover y escalar el trazo.
export function createPathShape(type, points, existing) {
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const y = (Math.min(...ys) + Math.max(...ys)) / 2;
    const size = Math.round(Math.max(...points.map((point) => Math.hypot(point.x - x, point.y - y))));
    if (size < 2) {
        return null; // un clic sin mover el ratón no crea ningún trazo
    }

    return {
        id: nextId(existing),
        type,
        name: nextName(type, existing),
        x: Math.round(x),
        y: Math.round(y),
        size,
        rotation: 0,
        fill: DEFAULT_FILL,
        stroke: DEFAULT_STROKE,
        points: points.map((point) => ({
            x: round3((point.x - x) / size),
            y: round3((point.y - y) / size),
        })),
    };
}

// Copia una figura para que cambiar la copia no cambie el original (incluida la lista de puntos).
export function cloneShape(shape) {
    return shape.points ? { ...shape, points: shape.points.map((point) => ({ ...point })) } : { ...shape };
}

// Copia para pegar o duplicar (R12): id y nombre nuevos y un poco desplazada para que se vea.
export function copyShape(shape, existing, offset) {
    return {
        ...cloneShape(shape),
        id: nextId(existing),
        name: nextName(shape.type, existing),
        x: shape.x + offset,
        y: shape.y + offset,
    };
}

// Limpia una lista de figuras que viene de fuera (servidor, localStorage o un JSON importado).
// Descarta las que no se pueden dibujar y garantiza que cada id sea único.
export function sanitizeShapes(shapes) {
    if (!Array.isArray(shapes)) {
        return [];
    }
    const result = [];
    for (const raw of shapes) {
        const shape = cleanShape(raw);
        if (!shape) {
            continue;
        }
        if (result.some((other) => other.id === shape.id)) {
            shape.id = nextId(result);
        }
        result.push(shape);
    }
    return result;
}

export function normalizeRotation(degrees) {
    return ((Math.round(degrees) % 360) + 360) % 360;
}

export function drawShape(ctx, shape) {
    ctx.save();
    ctx.translate(shape.x, shape.y);
    ctx.rotate(toRadians(shape.rotation));
    paintShape(ctx, shape, LINE_WIDTH);
    ctx.restore();
}

// Miniatura para la lista de objetos (R14): la figura centrada y escalada para caber en el canvas.
export function drawThumbnail(canvas, shape) {
    const ctx = canvas.getContext('2d');
    const scale = (canvas.width / 2 - 2) / shape.size; // size es el radio de todas las figuras
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(scale, scale);
    ctx.rotate(toRadians(shape.rotation));
    paintShape(ctx, shape, 1.5 / scale); // el borde se ve igual de grueso en todas las miniaturas
    ctx.restore();
}

// Devuelve la figura de más arriba que contiene el punto, o null.
export function findShapeAt(ctx, shapes, x, y) {
    for (let index = shapes.length - 1; index >= 0; index--) {
        if (containsPoint(ctx, shapes[index], x, y)) {
            return shapes[index];
        }
    }
    return null;
}

// Dibuja el trazo mientras el usuario todavía está dibujando a mano alzada.
export function drawGesture(ctx, points, color) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) {
        ctx.lineTo(point.x, point.y);
    }
    ctx.lineWidth = LINE_WIDTH;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
}

// Documento SVG con el dibujo completo (R18). El orden del array es el orden de las capas.
export function toSvg(width, height, shapes) {
    const body = shapes.map((shape) => `  ${shapeToSvg(shape)}`).join('\n');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n`
        + `  <rect width="${width}" height="${height}" fill="#ffffff"/>\n`
        + `${body}\n</svg>\n`;
}

function shapeToSvg(shape) {
    const fill = isPathType(shape.type) ? 'none' : escapeXml(shape.fill);
    const attributes = `fill="${fill}" stroke="${escapeXml(shape.stroke)}" stroke-width="${LINE_WIDTH}" `
        + 'stroke-linejoin="round" stroke-linecap="round" '
        + `transform="translate(${shape.x} ${shape.y}) rotate(${shape.rotation})"`;

    switch (shape.type) {
        case 'circle':
            return `<circle r="${shape.size}" ${attributes}/>`;
        case 'square': {
            const half = shape.size / 2;
            return `<rect x="${-half}" y="${-half}" width="${shape.size}" height="${shape.size}" ${attributes}/>`;
        }
        default: {
            const points = outlinePoints(shape).map((point) => `${round3(point.x)},${round3(point.y)}`).join(' ');
            const tag = isPathType(shape.type) ? 'polyline' : 'polygon';
            return `<${tag} points="${points}" ${attributes}/>`;
        }
    }
}

function paintShape(ctx, shape, lineWidth) {
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = shape.stroke;
    ctx.fillStyle = shape.fill;

    const path = createShapePath(shape);
    if (!isPathType(shape.type)) {
        ctx.fill(path);
    }
    ctx.stroke(path);
}

function cleanShape(raw) {
    if (!raw || !Object.hasOwn(TYPE_LABELS, raw.type)) {
        return null;
    }
    if (isPathType(raw.type) && !(Array.isArray(raw.points) && raw.points.length >= 2)) {
        return null;
    }

    const shape = {
        id: Number.isInteger(raw.id) && raw.id > 0 ? raw.id : 0,
        type: raw.type,
        name: raw.name || TYPE_LABELS[raw.type],
        x: Number(raw.x) || 0,
        y: Number(raw.y) || 0,
        size: Number(raw.size) || DEFAULT_SIZES[raw.type],
        rotation: Number(raw.rotation) || 0,
        fill: raw.fill || DEFAULT_FILL,
        stroke: raw.stroke || DEFAULT_STROKE,
    };
    if (isPathType(raw.type)) {
        shape.points = raw.points.map((point) => ({ x: Number(point.x), y: Number(point.y) }));
    }
    return shape;
}

function createShapePath(shape) {
    const path = new Path2D();
    if (shape.type === 'circle') {
        path.arc(0, 0, shape.size, 0, Math.PI * 2);
    } else if (shape.type === 'square') {
        const half = shape.size / 2;
        path.rect(-half, -half, shape.size, shape.size);
    } else {
        const [first, ...rest] = outlinePoints(shape);
        path.moveTo(first.x, first.y);
        for (const point of rest) {
            path.lineTo(point.x, point.y);
        }
        if (!isPathType(shape.type)) {
            path.closePath();
        }
    }
    return path;
}

// Vértices de las figuras hechas de puntos (triángulo, estrella y mano alzada), centradas en (0, 0).
// Los usan tanto el canvas como el SVG, así los dos dibujan exactamente lo mismo.
function outlinePoints(shape) {
    switch (shape.type) {
        case 'freehand':
            return shape.points.map((point) => ({ x: point.x * shape.size, y: point.y * shape.size }));
        case 'triangle':
            return regularPolygon(3, () => shape.size);
        case 'star':
            return regularPolygon(STAR_POINTS * 2, (index) => (
                index % 2 === 0 ? shape.size : shape.size * STAR_INNER_RATIO
            ));
    }
}

// count vértices repartidos en un círculo, empezando arriba.
function regularPolygon(count, radiusAt) {
    const points = [];
    for (let index = 0; index < count; index++) {
        const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
        const radius = radiusAt(index);
        points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
    }
    return points;
}

// Un punto está "dentro" si cae en el relleno o cerca del borde (HIT_MARGIN).
function containsPoint(ctx, shape, x, y) {
    const local = toLocalPoint(shape, x, y);
    const path = createShapePath(shape);
    ctx.save();
    ctx.lineWidth = LINE_WIDTH + HIT_MARGIN * 2;
    const isInside = !isPathType(shape.type) && ctx.isPointInPath(path, local.x, local.y);
    const isOnStroke = ctx.isPointInStroke(path, local.x, local.y);
    ctx.restore();
    return isInside || isOnStroke;
}

// Pasa un punto del lienzo al sistema de la figura (centrado en ella y sin rotación).
function toLocalPoint(shape, x, y) {
    const angle = toRadians(shape.rotation);
    const dx = x - shape.x;
    const dy = y - shape.y;
    return {
        x: dx * Math.cos(angle) + dy * Math.sin(angle),
        y: -dx * Math.sin(angle) + dy * Math.cos(angle),
    };
}

function nextId(shapes) {
    return shapes.reduce((maximum, shape) => Math.max(maximum, shape.id), 0) + 1;
}

function nextName(type, shapes) {
    const names = new Set(shapes.map((shape) => shape.name));
    let number = shapes.filter((shape) => shape.type === type).length + 1;
    while (names.has(`${TYPE_LABELS[type]} ${number}`)) {
        number++;
    }
    return `${TYPE_LABELS[type]} ${number}`;
}

// Los colores vienen de datos que puede editar el usuario: se escapan antes de meterlos en el SVG.
function escapeXml(text) {
    return String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function round3(value) {
    return Math.round(value * 1000) / 1000;
}

function toRadians(degrees) {
    return (degrees * Math.PI) / 180;
}
