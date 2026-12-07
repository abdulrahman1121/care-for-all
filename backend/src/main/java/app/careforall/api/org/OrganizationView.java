package app.careforall.api.org;

import java.util.List;

/** What the API tells a member about their organization. */
public record OrganizationView(String id, String name, String type, List<String> modules, String role) {}
