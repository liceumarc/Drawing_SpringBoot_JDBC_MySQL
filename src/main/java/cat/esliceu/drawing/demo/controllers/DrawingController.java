package cat.esliceu.drawing.demo.controllers;

import cat.esliceu.drawing.demo.models.Drawing;
import cat.esliceu.drawing.demo.models.DrawingVersion;
import cat.esliceu.drawing.demo.others.DrawingAccessDeniedException;
import cat.esliceu.drawing.demo.others.DrawingConflictException;
import cat.esliceu.drawing.demo.others.DrawingForm;
import cat.esliceu.drawing.demo.others.DrawingNotFoundException;
import cat.esliceu.drawing.demo.others.SessionKeys;
import cat.esliceu.drawing.demo.services.DrawingService;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.validation.BindingResult;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.util.List;

@Controller
@RequestMapping("/drawings")
public class DrawingController {

    private final DrawingService drawingService;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public DrawingController(DrawingService drawingService) {
        this.drawingService = drawingService;
    }

    // ---------- Páginas ----------

    @GetMapping
    public String myDrawings(HttpSession session, Model model) {
        model.addAttribute("drawings", drawingService.findMine(currentUser(session)));
        return "drawings";
    }

    @GetMapping("/trash")
    public String trash(HttpSession session, Model model) {
        model.addAttribute("drawings", drawingService.findTrash(currentUser(session)));
        return "trash";
    }

    @GetMapping("/gallery")
    public String gallery(HttpSession session, Model model) {
        model.addAttribute("entries", drawingService.findGallery(currentUser(session)));
        return "gallery";
    }

    @GetMapping("/new")
    public String newDrawing(Model model) {
        model.addAttribute("mode", "new");
        model.addAttribute("isOwner", false);
        model.addAttribute("versionsJson", "[]");
        return "editor";
    }

    @GetMapping("/{id}")
    public String openDrawing(@PathVariable long id, HttpSession session, Model model) throws JsonProcessingException {
        String user = currentUser(session);
        Drawing drawing = drawingService.getById(id, user);

        List<VersionHistoryEntry> versions = drawingService.findVersions(id, user).stream()
                .map(VersionHistoryEntry::from)
                .toList();

        model.addAttribute("drawing", drawing);
        model.addAttribute("authorName", drawingService.getAuthorName(drawing.getOwnerId()));
        model.addAttribute("isOwner", drawingService.isOwner(drawing, user));
        model.addAttribute("mode", drawingService.canEdit(drawing, user) ? "edit" : "view");
        model.addAttribute("versionsJson", objectMapper.writeValueAsString(versions));
        return "editor";
    }

    // ---------- Peticiones fetch del editor ----------

    @PostMapping("/autosave")
    @ResponseBody
    public ResponseEntity<?> autoSave(@RequestParam(required = false) Long drawingId, @RequestParam(defaultValue = "0") int baseVersion, @Valid @ModelAttribute DrawingForm form, HttpSession session) {
        try {
            Drawing drawing = drawingService.autoSave(drawingId, baseVersion, currentUser(session), form);
            return ResponseEntity.ok(new AutoSaveResponse(drawing.getId(), drawing.getName(), drawing.getVersionActual(), drawing.getUpdatedAt().toString()));
        } catch (DrawingAccessDeniedException e) {
            return ResponseEntity.status(403).body("No tienes permiso para editar este dibujo.");
        } catch (DrawingConflictException e) {
            return ResponseEntity.status(409).body("Otro usuario ha modificado el dibujo.");
        }
    }

    /* El editor pregunta cada pocos segundos si hay algo más nuevo que su versión. 204 = no hay cambios. */
    @GetMapping("/{id}/changes")
    @ResponseBody
    public ResponseEntity<DrawingChangesResponse> changes(@PathVariable long id, @RequestParam int version, HttpSession session) {
        String user = currentUser(session);
        Drawing drawing = drawingService.getById(id, user);
        if (drawing.getVersionActual() == version) {
            return ResponseEntity.noContent().build();
        }
        // Las versiones que faltan en el historial del editor
        List<VersionHistoryEntry> newVersions = drawingService.findVersions(id, user).stream()
                .filter(v -> v.version() >= version && v.version() < drawing.getVersionActual())
                .map(VersionHistoryEntry::from)
                .toList();
        return ResponseEntity.ok(new DrawingChangesResponse(DrawingContentResponse.from(drawing), newVersions));
    }

    @PostMapping("/{id}/versions/restore")
    @ResponseBody
    public ResponseEntity<?> restoreVersion(@PathVariable long id, @RequestParam int version, @RequestParam int baseVersion, HttpSession session) {
        try {
            Drawing drawing = drawingService.restoreVersion(id, version, baseVersion, currentUser(session));
            return ResponseEntity.ok(DrawingContentResponse.from(drawing));
        } catch (DrawingAccessDeniedException e) {
            return ResponseEntity.status(403).body("No tienes permiso para restaurar versiones de este dibujo.");
        } catch (DrawingConflictException e) {
            return ResponseEntity.status(409).body("Otro usuario ha modificado el dibujo.");
        }
    }

    // ---------- Formularios (POST y redirección) ----------

    @PostMapping("/{id}/copy")
    public String copy(@PathVariable long id, @RequestParam(required = false) Integer version, HttpSession session, RedirectAttributes redirectAttributes) {
        Drawing copy = drawingService.copy(id, version, currentUser(session));
        redirectAttributes.addFlashAttribute("message", "Copia creada correctamente.");
        return "redirect:/drawings/" + copy.getId();
    }

    @PostMapping("/{id}/delete")
    public String delete(@PathVariable long id, @RequestParam(defaultValue = "mine") String from, HttpSession session, RedirectAttributes redirectAttributes) {
        try {
            drawingService.delete(id, currentUser(session));
            redirectAttributes.addFlashAttribute("message", "Dibujo borrado correctamente.");
        } catch (DrawingAccessDeniedException e) {
            redirectAttributes.addFlashAttribute("errorMessage", "No tienes permiso para borrar este dibujo.");
        }
        return "gallery".equals(from) ? "redirect:/drawings/gallery" : "redirect:/drawings";
    }

    @PostMapping("/{id}/permanent-delete")
    public String permanentlyDelete(@PathVariable long id, HttpSession session, RedirectAttributes redirectAttributes) {
        try {
            drawingService.permanentlyDelete(id, currentUser(session));
            redirectAttributes.addFlashAttribute("message", "Dibujo eliminado definitivamente.");
        } catch (DrawingNotFoundException e) {
            redirectAttributes.addFlashAttribute("errorMessage", "El dibujo no está en tu papelera o ya no existe.");
        }
        return "redirect:/drawings/trash";
    }

    @PostMapping("/{id}/restore-from-trash")
    public String restoreFromTrash(@PathVariable long id, HttpSession session, RedirectAttributes redirectAttributes) {
        try {
            drawingService.restoreFromTrash(id, currentUser(session));
            redirectAttributes.addFlashAttribute("message", "Dibujo recuperado correctamente.");
        } catch (DrawingNotFoundException e) {
            redirectAttributes.addFlashAttribute("errorMessage", "El dibujo no está en tu papelera o ya no existe.");
        }
        return "redirect:/drawings/trash";
    }

    @PostMapping("/{id}/share")
    public String share(@PathVariable long id, @RequestParam String username, @RequestParam String permission, HttpSession session, RedirectAttributes redirectAttributes) {
        if (!permission.equals("read") && !permission.equals("write")) {
            redirectAttributes.addFlashAttribute("errorMessage", "El permiso debe ser de lectura o escritura.");
        } else if (drawingService.shareWithUser(id, currentUser(session), username.trim(), permission)) {
            redirectAttributes.addFlashAttribute("message", "Permiso actualizado correctamente.");
        } else {
            redirectAttributes.addFlashAttribute("errorMessage", "No existe ese usuario.");
        }
        return "redirect:/drawings/" + id;
    }

    @PostMapping("/{id}/visibility")
    public String setVisibility(@PathVariable long id, @RequestParam boolean isPublic, HttpSession session, RedirectAttributes redirectAttributes) {
        drawingService.setPublic(id, currentUser(session), isPublic);
        redirectAttributes.addFlashAttribute("message",
                isPublic ? "El dibujo ahora es público." : "El dibujo ahora es privado.");
        return "redirect:/drawings/" + id;
    }

    private String currentUser(HttpSession session) {
        return (String) session.getAttribute(SessionKeys.AUTHENTICATED_USERNAME);
    }

    public record AutoSaveResponse(long id, String name, int version, String updatedAt) {
    }

    public record DrawingContentResponse(String name, int width, int height, String drawingJson,
                                         int version, String updatedAt) {
        static DrawingContentResponse from(Drawing drawing) {
            return new DrawingContentResponse(drawing.getName(), drawing.getWidth(), drawing.getHeight(),
                    drawing.getJson(), drawing.getVersionActual(), drawing.getUpdatedAt().toString());
        }
    }

    public record DrawingChangesResponse(DrawingContentResponse drawing, List<VersionHistoryEntry> versions) {
    }

    public record VersionHistoryEntry(int version, String createdAt, String json) {
        static VersionHistoryEntry from(DrawingVersion version) {
            return new VersionHistoryEntry(version.version(), version.createdAt().toString(), version.json());
        }
    }
}
