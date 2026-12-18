package cat.esliceu.drawing.demo.services;

import cat.esliceu.drawing.demo.models.Drawing;
import cat.esliceu.drawing.demo.models.DrawingSnapshot;
import cat.esliceu.drawing.demo.models.DrawingVersion;
import cat.esliceu.drawing.demo.models.GalleryEntry;
import cat.esliceu.drawing.demo.models.User;
import cat.esliceu.drawing.demo.others.DrawingAccessDeniedException;
import cat.esliceu.drawing.demo.others.DrawingConflictException;
import cat.esliceu.drawing.demo.others.DrawingForm;
import cat.esliceu.drawing.demo.others.DrawingNotFoundException;
import cat.esliceu.drawing.demo.repository.DrawingRepo;
import cat.esliceu.drawing.demo.repository.UserRepo;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class DrawingService {

    private final DrawingRepo drawingRepo;
    private final UserRepo userRepo;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public DrawingService(DrawingRepo drawingRepo, UserRepo userRepo) {
        this.drawingRepo = drawingRepo;
        this.userRepo = userRepo;
    }

    public List<Drawing> findMine(String username) {
        return drawingRepo.findByOwner(getUserId(username));
    }

    public List<Drawing> findTrash(String username) {
        return drawingRepo.findTrashedByOwner(getUserId(username));
    }

    public List<GalleryEntry> findGallery(String username) {
        Long userId = getUserId(username);
        return drawingRepo.findVisibleTo(userId).stream()
                .map(drawing -> new GalleryEntry(
                        drawing,
                        getAuthorName(drawing.getOwnerId()),
                        isOwner(drawing, userId),
                        canEdit(drawing, userId)))
                .toList();
    }

    public Drawing getById(long id, String username) {
        Drawing drawing = drawingRepo.findVisibleById(id, getUserId(username));
        if (drawing == null) {
            throw new DrawingNotFoundException(id);
        }
        return drawing;
    }

    public boolean isOwner(Drawing drawing, String username) {
        return isOwner(drawing, getUserId(username));
    }

    public boolean canEdit(Drawing drawing, String username) {
        return canEdit(drawing, getUserId(username));
    }

    public String getAuthorName(Long ownerId) {
        return drawingRepo.findAuthorName(ownerId);
    }

    public List<DrawingVersion> findVersions(long drawingId, String username) {
        return drawingRepo.findVersions(drawingId);
    }

    // ---------- Crear y guardar ----------

    /* baseVersion es la versión que el usuario tenía delante cuando hizo los cambios. */
    @Transactional
    public Drawing autoSave(Long drawingId, int baseVersion, String username, DrawingForm form) {
        if (drawingId == null) {
            return create(username, form.getName(), form.getWidth(), form.getHeight(),
                    form.getObjectCount(), form.getDrawingJson());
        }

        Drawing drawing = getEditableDrawing(drawingId, username);
        saveNewContent(drawing, baseVersion, resolveName(form.getName()), form.getWidth(), form.getHeight(),
                form.getObjectCount(), form.getDrawingJson());
        return getById(drawingId, username);
    }

    /* Copia el dibujo actual, o una versión antigua si se indica. Basta con poder ver el dibujo. */
    @Transactional
    public Drawing copy(long id, Integer version, String username) {
        Drawing original = getById(id, username);
        if (version != null) {
            DrawingSnapshot old = findSnapshot(id, version);
            return create(username, old.name(), old.width(), old.height(), old.objectCount(), old.drawingJson());
        }
        return create(username, original.getName(), original.getWidth(), original.getHeight(), original.getObjectCount(), original.getJson());
    }

    @Transactional
    public Drawing restoreVersion(long id, int version, int baseVersion, String username) {
        Drawing drawing = getEditableDrawing(id, username);
        DrawingSnapshot old = findSnapshot(id, version);
        saveNewContent(drawing, baseVersion, old.name(), old.width(), old.height(), old.objectCount(), old.drawingJson());
        return getById(id, username);
    }

    private DrawingSnapshot findSnapshot(long id, int version) {
        DrawingVersion oldVersion = drawingRepo.findVersion(id, version);
        if (oldVersion == null) {
            throw new DrawingNotFoundException(id);
        }
        return fromJson(oldVersion.json());
    }

    private Drawing create(String username, String name, int width, int height,
                           int objectCount, String json) {
        Drawing drawing = new Drawing(resolveName(name), getUserId(username), width, height, objectCount, json);
        Long id = drawingRepo.create(drawing);
        return getById(id, username);
    }

    /* Guarda el contenido nuevo y deja el anterior en el historial. Si otro usuario guardó antes, no guarda nada. */
    private void saveNewContent(Drawing drawing, int baseVersion, String name, int width, int height,
                                int objectCount, String json) {
        DrawingSnapshot previous = new DrawingSnapshot(drawing.getName(), drawing.getWidth(),
                drawing.getHeight(), drawing.getObjectCount(), drawing.getJson());

        drawing.update(name, width, height, objectCount, json);
        if (!drawingRepo.update(drawing, baseVersion)) {
            throw new DrawingConflictException(drawing.getId(), baseVersion);
        }
        drawingRepo.createVersion(drawing.getId(), toJson(previous), baseVersion, drawing.getUpdatedAt());
    }

    // ---------- Papelera ----------

    public void delete(long id, String username) {
        Long userId = getUserId(username);
        if (!drawingRepo.moveToTrash(id, userId)) {
            throw new DrawingAccessDeniedException(id, username);
        }
    }

    public void permanentlyDelete(long id, String username) {
        if (!drawingRepo.deleteFromTrash(id, getUserId(username))) {
            throw new DrawingNotFoundException(id);
        }
    }

    public void restoreFromTrash(long id, String username) {
        if (!drawingRepo.restoreFromTrash(id, getUserId(username))) {
            throw new DrawingNotFoundException(id);
        }
    }

    // ---------- Compartir ----------

    /* Devuelve false si el usuario destino no existe. */
    public boolean shareWithUser(long drawingId, String ownerUsername, String targetUsername, String permission) {
        getOwnedDrawing(drawingId, ownerUsername);
        User target = userRepo.findByUserName(targetUsername);
        if (target == null) {
            return false;
        }
        drawingRepo.shareWithUser(drawingId, (long) target.getId(), permission);
        return true;
    }

    public void setPublic(long drawingId, String ownerUsername, boolean isPublic) {
        getOwnedDrawing(drawingId, ownerUsername);
        drawingRepo.setPublic(drawingId, isPublic);
    }

    // ---------- Permisos ----------

    private Drawing getOwnedDrawing(long id, String username) {
        Drawing drawing = getById(id, username);
        if (!isOwner(drawing, username)) {
            throw new DrawingAccessDeniedException(id, username);
        }
        return drawing;
    }

    private Drawing getEditableDrawing(long id, String username) {
        Drawing drawing = getById(id, username);
        if (!canEdit(drawing, username)) {
            throw new DrawingAccessDeniedException(id, username);
        }
        return drawing;
    }

    private boolean isOwner(Drawing drawing, Long userId) {
        return drawing.getOwnerId().equals(userId);
    }

    private boolean canEdit(Drawing drawing, Long userId) {
        return isOwner(drawing, userId) || drawingRepo.hasWritePermission(drawing.getId(), userId);
    }

    // ---------- Utilidades ----------

    private Long getUserId(String username) {
        User user = userRepo.findByUserName(username);
        if (user == null) {
            throw new IllegalStateException("El usuario de la sesión no existe: " + username);
        }
        return (long) user.getId();
    }

    private String resolveName(String name) {
        if (name == null || name.isBlank()) {
            return "dibujo-" + (int) (Math.random() * 10000);
        }
        return name.trim();
    }

    private String toJson(DrawingSnapshot snapshot) {
        try {
            return objectMapper.writeValueAsString(snapshot);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private DrawingSnapshot fromJson(String json) {
        try {
            return objectMapper.readValue(json, DrawingSnapshot.class);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
