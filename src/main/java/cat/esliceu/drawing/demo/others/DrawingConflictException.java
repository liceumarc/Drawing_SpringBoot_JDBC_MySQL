package cat.esliceu.drawing.demo.others;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ResponseStatus;

/* Se intenta guardar partiendo de una versión que ya no es la última: otro usuario guardó antes. */
@ResponseStatus(HttpStatus.CONFLICT)
public class DrawingConflictException extends RuntimeException {

    public DrawingConflictException(long id, int baseVersion) {
        super("Drawing " + id + " has changed since version " + baseVersion);
    }
}
