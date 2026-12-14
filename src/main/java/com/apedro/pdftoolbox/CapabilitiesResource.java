package com.apedro.pdftoolbox;

import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.List;

/**
 * Indica ao frontend que ferramentas do servidor estão disponíveis.
 * As ferramentas que correm no browser não dependem disto.
 */
@Path("/api/capabilities")
public class CapabilitiesResource {

    public record Capabilities(String version, List<String> features) {}

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    public Capabilities get() {
        return new Capabilities("0.1.0", List.of());
    }
}
