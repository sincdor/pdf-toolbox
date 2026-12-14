package com.apedro.pdftoolbox;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.notNullValue;

import io.quarkus.test.junit.QuarkusTest;
import org.junit.jupiter.api.Test;

@QuarkusTest
class CapabilitiesResourceTest {

    @Test
    void returnsCapabilities() {
        given().when().get("/api/capabilities")
                .then().statusCode(200)
                .body("version", is("0.1.0"))
                .body("features", notNullValue());
    }
}
