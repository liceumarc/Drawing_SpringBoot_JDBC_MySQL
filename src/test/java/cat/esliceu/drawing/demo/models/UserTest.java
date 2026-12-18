package cat.esliceu.drawing.demo.models;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class UserTest {

    @Test
    void constructorSetsIdNameAndUsername() {
        User user = new User(42, "Nombre", "usuario", "password");

        assertEquals(42, user.getId());
        assertEquals("Nombre", user.getName());
        assertEquals("usuario", user.getUsername());
    }
}
