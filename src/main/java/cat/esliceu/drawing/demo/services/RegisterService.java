package cat.esliceu.drawing.demo.services;

import cat.esliceu.drawing.demo.models.User;
import cat.esliceu.drawing.demo.repository.UserRepo;
import org.springframework.stereotype.Service;

@Service
public class RegisterService {

    private final UserRepo userRepo;

    public RegisterService(UserRepo userRepo) {
        this.userRepo = userRepo;
    }

    /* Devuelve false si el nombre de usuario ya está registrado. */
    public boolean register(String name, String username, String password) {
        return userRepo.register(new User(0, name, username.trim(), password));
    }
}
