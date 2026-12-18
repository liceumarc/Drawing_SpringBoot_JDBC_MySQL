package cat.esliceu.drawing.demo.models;

public class GalleryEntry {

    private final Drawing drawing;
    private final String authorName;
    private final boolean mine;
    private final boolean canEdit;

    public GalleryEntry(Drawing drawing, String authorName, boolean mine, boolean canEdit) {
        this.drawing = drawing;
        this.authorName = authorName;
        this.mine = mine;
        this.canEdit = canEdit;
    }

    public Drawing getDrawing() {
        return drawing;
    }

    public String getAuthorName() {
        return authorName;
    }

    public boolean isMine() {
        return mine;
    }

    public boolean getCanEdit() {
        return canEdit;
    }
}