package cat.esliceu.drawing.demo.repository;

import cat.esliceu.drawing.demo.models.Drawing;
import cat.esliceu.drawing.demo.models.DrawingVersion;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;

@Repository
public class DrawingRepoImpl implements DrawingRepo {

    /* Condición SQL que se repite: el dibujo es mío, es público o me lo han compartido. */
    private static final String VISIBLE_TO_USER =
            "(d.owner_id = ? OR d.`public` = TRUE OR EXISTS (" +
            "SELECT 1 FROM images_shared s WHERE s.drawing_id = d.id AND s.user_id = ?))";

    @Autowired
    JdbcTemplate jdbcTemplate;

    @Override
    public Long create(Drawing drawing) {
        jdbcTemplate.update(
                "INSERT INTO drawings (name, owner_id, width, height, object_count, `json`) " +
                        "VALUES (?, ?, ?, ?, ?, ?)",
                drawing.getName(),
                drawing.getOwnerId(),
                drawing.getWidth(),
                drawing.getHeight(),
                drawing.getObjectCount(),
                drawing.getJson()
        );
        return jdbcTemplate.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    }

    @Override
    public Drawing findVisibleById(Long id, Long userId) {
        List<Drawing> drawings = jdbcTemplate.query(
                "SELECT * FROM drawings d WHERE d.id = ? AND d.`bin` = FALSE AND " + VISIBLE_TO_USER,
                (rs, rowNumber) -> mapDrawing(rs),
                id, userId, userId
        );
        return drawings.isEmpty() ? null : drawings.get(0);
    }

    @Override
    public List<Drawing> findByOwner(Long userId) {
        return jdbcTemplate.query(
                "SELECT * FROM drawings WHERE owner_id = ? AND `bin` = FALSE ORDER BY updated_at DESC",
                (rs, rowNumber) -> mapDrawing(rs),
                userId
        );
    }

    @Override
    public List<Drawing> findTrashedByOwner(Long userId) {
        return jdbcTemplate.query(
                "SELECT * FROM drawings WHERE owner_id = ? AND `bin` = TRUE ORDER BY updated_at DESC",
                (rs, rowNumber) -> mapDrawing(rs),
                userId
        );
    }

    @Override
    public List<Drawing> findVisibleTo(Long userId) {
        return jdbcTemplate.query(
                "SELECT d.* FROM drawings d WHERE d.`bin` = FALSE AND " + VISIBLE_TO_USER +
                        " ORDER BY d.updated_at DESC",
                (rs, rowNumber) -> mapDrawing(rs),
                userId, userId
        );
    }

    @Override
    public String findAuthorName(Long ownerId) {
        return jdbcTemplate.queryForObject("SELECT name FROM users WHERE id = ?", String.class, ownerId);
    }

    @Override
    public boolean update(Drawing drawing, int baseVersion) {
        return jdbcTemplate.update(
                "UPDATE drawings SET name = ?, width = ?, height = ?, object_count = ?, `json` = ?, " +
                        "version_actual = version_actual + 1 WHERE id = ? AND version_actual = ?",
                drawing.getName(),
                drawing.getWidth(),
                drawing.getHeight(),
                drawing.getObjectCount(),
                drawing.getJson(),
                drawing.getId(),
                baseVersion
        ) == 1;
    }

    @Override
    public boolean hasWritePermission(Long drawingId, Long userId) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM images_shared " +
                        "WHERE drawing_id = ? AND user_id = ? AND permission = 'write'",
                Integer.class,
                drawingId, userId
        );
        return count > 0;
    }

    @Override
    public boolean moveToTrash(Long drawingId, Long ownerId) {
        return jdbcTemplate.update(
                "UPDATE drawings SET `bin` = TRUE WHERE id = ? AND owner_id = ? AND `bin` = FALSE",
                drawingId, ownerId
        ) == 1;
    }

    @Override
    public boolean restoreFromTrash(Long drawingId, Long ownerId) {
        return jdbcTemplate.update(
                "UPDATE drawings SET `bin` = FALSE WHERE id = ? AND owner_id = ? AND `bin` = TRUE",
                drawingId, ownerId
        ) == 1;
    }

    @Override
    public boolean deleteFromTrash(Long drawingId, Long ownerId) {
        return jdbcTemplate.update(
                "DELETE FROM drawings WHERE id = ? AND owner_id = ? AND `bin` = TRUE",
                drawingId, ownerId
        ) == 1;
    }

    @Override
    public void setPublic(Long drawingId, boolean isPublic) {
        jdbcTemplate.update("UPDATE drawings SET `public` = ? WHERE id = ?", isPublic, drawingId);
    }

    @Override
    public void shareWithUser(Long drawingId, Long userId, String permission) {
        int updated = jdbcTemplate.update(
                "UPDATE images_shared SET permission = ? WHERE drawing_id = ? AND user_id = ?",
                permission, drawingId, userId
        );
        if (updated == 0) {
            jdbcTemplate.update(
                    "INSERT INTO images_shared (drawing_id, user_id, permission) VALUES (?, ?, ?)",
                    drawingId, userId, permission
            );
        }
    }

    @Override
    public void createVersion(Long drawingId, String json, int version, LocalDateTime createdAt) {
        jdbcTemplate.update(
                "INSERT INTO drawings_versions (drawing_id, `json`, version, created_at) VALUES (?, ?, ?, ?)",
                drawingId, json, version, Timestamp.valueOf(createdAt)
        );
    }

    @Override
    public List<DrawingVersion> findVersions(Long drawingId) {
        return jdbcTemplate.query(
                "SELECT * FROM drawings_versions WHERE drawing_id = ? ORDER BY version DESC",
                (rs, rowNumber) -> mapVersion(rs),
                drawingId
        );
    }

    @Override
    public DrawingVersion findVersion(Long drawingId, int version) {
        List<DrawingVersion> versions = jdbcTemplate.query(
                "SELECT * FROM drawings_versions WHERE drawing_id = ? AND version = ?",
                (rs, rowNumber) -> mapVersion(rs),
                drawingId, version
        );
        return versions.isEmpty() ? null : versions.getFirst();
    }

    private Drawing mapDrawing(ResultSet rs) throws SQLException {
        return new Drawing(
                rs.getLong("id"),
                rs.getString("name"),
                rs.getLong("owner_id"),
                rs.getInt("width"),
                rs.getInt("height"),
                rs.getInt("object_count"),
                rs.getString("json"),
                rs.getInt("version_actual"),
                rs.getBoolean("public"),
                rs.getTimestamp("created_at").toLocalDateTime(),
                rs.getTimestamp("updated_at").toLocalDateTime()
        );
    }

    private DrawingVersion mapVersion(ResultSet rs) throws SQLException {
        return new DrawingVersion(
                rs.getString("json"),
                rs.getInt("version"),
                rs.getTimestamp("created_at").toLocalDateTime()
        );
    }
}
