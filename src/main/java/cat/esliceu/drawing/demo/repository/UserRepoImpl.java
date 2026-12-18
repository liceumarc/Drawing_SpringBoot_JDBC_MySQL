package cat.esliceu.drawing.demo.repository;

import cat.esliceu.drawing.demo.models.User;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public class UserRepoImpl implements UserRepo {

    @Autowired
    JdbcTemplate jdbcTemplate;

    @Override
    public User findByUserName(String username) {
        List<User> users = jdbcTemplate.query(
                "SELECT * FROM users WHERE username = ?",
                (rs, rowNumber) -> new User(
                        rs.getInt("id"),
                        rs.getString("name"),
                        rs.getString("username"),
                        rs.getString("password")),
                username
        );
        return users.isEmpty() ? null : users.get(0);
    }

    @Override
    public boolean register(User user) {
        try {
            jdbcTemplate.update(
                    "INSERT INTO users (username, name, password) VALUES (?, ?, ?)",
                    user.getUsername(),
                    user.getName(),
                    user.getPassword()
            );
            return true;
        } catch (DuplicateKeyException e) {
            // La columna username es UNIQUE: MySQL rechaza los duplicados.
            return false;
        }
    }
}
