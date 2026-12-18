// Historial para deshacer y rehacer (R08 y R09).
// history = { snapshots: [estado0, estado1, ...], index: posición del estado actual }

export function restoreHistory(draft, currentSnapshot) {
    const snapshots = draft?.history;
    const index = draft?.historyIndex;
    // Solo se recupera si el estado guardado en esa posición coincide con el estado actual.
    if (Array.isArray(snapshots) && snapshots[index] && sameSnapshot(snapshots[index], currentSnapshot)) {
        return { snapshots, index };
    }
    return { snapshots: [currentSnapshot], index: 0 };
}

export function addSnapshot(history, snapshot, maxEntries) {
    if (sameSnapshot(history.snapshots[history.index], snapshot)) {
        return; // no ha cambiado nada
    }
    // Si se había deshecho algo, los estados "de delante" se pierden.
    history.snapshots = history.snapshots.slice(0, history.index + 1);
    history.snapshots.push(snapshot);
    if (history.snapshots.length > maxEntries) {
        history.snapshots.shift();
    }
    history.index = history.snapshots.length - 1;
}

// distance = -1 para deshacer, +1 para rehacer. Devuelve null si no se puede.
export function moveHistory(history, distance) {
    const nextIndex = history.index + distance;
    if (nextIndex < 0 || nextIndex >= history.snapshots.length) {
        return null;
    }
    history.index = nextIndex;
    return history.snapshots[nextIndex];
}

function sameSnapshot(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
}
