package cat.esliceu.drawing.demo.models;

// Contenido completo de un dibujo en un momento concreto. Se guarda como JSON en drawings_versions.
public record DrawingSnapshot(String name, int width, int height, int objectCount, String drawingJson) {
}
