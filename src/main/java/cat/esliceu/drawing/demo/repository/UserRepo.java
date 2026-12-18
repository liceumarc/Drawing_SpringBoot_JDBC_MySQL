package cat.esliceu.drawing.demo.repository;

import cat.esliceu.drawing.demo.models.User;

public interface UserRepo {

    /* Devuelve el usuario o null si no existe. */
    User findByUserName(String username);

    /* Devuelve false si el nombre de usuario ya existe. */
    boolean register(User user);
}
