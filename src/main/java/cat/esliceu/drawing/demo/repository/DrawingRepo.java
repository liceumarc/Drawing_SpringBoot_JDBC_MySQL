package cat.esliceu.drawing.demo.repository;

import cat.esliceu.drawing.demo.models.Drawing;
import cat.esliceu.drawing.demo.models.DrawingVersion;

import java.time.LocalDateTime;
import java.util.List;

public interface DrawingRepo {

    /* Inserta un dibujo nuevo y devuelve el id que le ha dado MySQL. */
    Long create(Drawing drawing);

    /* Devuelve el dibujo si el usuario puede verlo, o null si no existe o no tiene acceso. */
    Drawing findVisibleById(Long id, Long userId);

    /* Dibujos activos del usuario, para la página "Mis dibujos". */
    List<Drawing> findByOwner(Long userId);

    /* Dibujos del usuario que están en la papelera. */
    List<Drawing> findTrashedByOwner(Long userId);

    /* Dibujos activos que el usuario puede ver: suyos, públicos o compartidos con él. */
    List<Drawing> findVisibleTo(Long userId);

    /* Nombre visible del autor de un dibujo. */
    String findAuthorName(Long ownerId);

    /* Guarda el contenido nuevo y suma 1 a la versión actual, solo si la versión actual sigue
       siendo baseVersion. Devuelve false si otro usuario ha guardado antes. */
    boolean update(Drawing drawing, int baseVersion);

    /* true si el dibujo está compartido con el usuario con permiso de escritura. */
    boolean hasWritePermission(Long drawingId, Long userId);

    /* Las operaciones de papelera solo afectan a dibujos del propietario; true si cambió una fila. */
    boolean moveToTrash(Long drawingId, Long ownerId);

    boolean restoreFromTrash(Long drawingId, Long ownerId);

    boolean deleteFromTrash(Long drawingId, Long ownerId);

    void setPublic(Long drawingId, boolean isPublic);

    /* Da o actualiza el permiso de lectura o escritura de un usuario. */
    void shareWithUser(Long drawingId, Long userId, String permission);

    /* Guarda una copia del estado anterior del dibujo para el historial. */
    void createVersion(Long drawingId, String json, int version, LocalDateTime createdAt);

    /* Versiones antiguas de un dibujo, de la más nueva a la más vieja. */
    List<DrawingVersion> findVersions(Long drawingId);

    /* Una versión concreta, o null si no existe. */
    DrawingVersion findVersion(Long drawingId, int version);
}
