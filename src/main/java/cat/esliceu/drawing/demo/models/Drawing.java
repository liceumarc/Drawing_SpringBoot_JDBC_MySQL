package cat.esliceu.drawing.demo.models;

import java.time.LocalDateTime;

public class Drawing {

    private Long id;
    private String name;
    private final Long ownerId;
    private int width;
    private int height;
    private int objectCount;
    private String json;
    private int versionActual;
    private boolean isPublic;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    // Dibujo nuevo: MySQL rellena el id, la versión y las fechas al insertarlo.
    public Drawing(String name, Long ownerId, int width, int height, int objectCount, String json) {
        this.name = name;
        this.ownerId = ownerId;
        this.width = width;
        this.height = height;
        this.objectCount = objectCount;
        this.json = json;
    }

    // Dibujo leído de la base de datos, con todos sus campos.
    public Drawing(Long id, String name, Long ownerId, int width, int height,
                   int objectCount, String json, int versionActual, boolean isPublic,
                   LocalDateTime createdAt, LocalDateTime updatedAt) {
        this(name, ownerId, width, height, objectCount, json);
        this.id = id;
        this.versionActual = versionActual;
        this.isPublic = isPublic;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
    }

    // Cambia el contenido en memoria. Después hay que guardarlo con DrawingRepo.update.
    public void update(String name, int width, int height, int objectCount, String json) {
        this.name = name;
        this.width = width;
        this.height = height;
        this.objectCount = objectCount;
        this.json = json;
    }

    public Long getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public Long getOwnerId() {
        return ownerId;
    }

    public int getWidth() {
        return width;
    }

    public int getHeight() {
        return height;
    }

    public int getObjectCount() {
        return objectCount;
    }

    public String getJson() {
        return json;
    }

    public int getVersionActual() {
        return versionActual;
    }

    public boolean isPublic() {
        return isPublic;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }
}
