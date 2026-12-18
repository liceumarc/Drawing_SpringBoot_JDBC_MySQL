package cat.esliceu.drawing.demo.models;

import java.time.LocalDateTime;

// Estado antiguo de un dibujo. El json guarda un DrawingSnapshot.
public record DrawingVersion(String json, int version, LocalDateTime createdAt) {
}
