// Borrador del editor en localStorage. Permite cerrar la página sin perder nada (R03).

export function draftKey(username, drawingId) {
    return `drawings:${username}:${drawingId ?? 'new'}`;
}

export function loadDraft(key) {
    try {
        return JSON.parse(localStorage.getItem(key)); // null si no hay borrador
    } catch {
        return null; // el texto guardado no es JSON válido
    }
}

export function saveDraft(key, content) {
    try {
        localStorage.setItem(key, JSON.stringify(content));
    } catch (error) {
        // Puede fallar si localStorage está lleno o desactivado. El editor sigue funcionando.
        console.warn('No se pudo guardar el borrador', error);
    }
}

export function clearDraft(key) {
    localStorage.removeItem(key);
}
