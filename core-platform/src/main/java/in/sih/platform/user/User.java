package in.sih.platform.user;
import in.sih.platform.config.MutableEntity;
import in.sih.platform.organization.Organization;
import jakarta.persistence.*;
@Entity
@Table(name = "app_user")
public class User extends MutableEntity {
    @Column(name = "name", nullable = false)
    private String name;
    @Column(unique = true)
    private String phone;
    @Column(length = 254, unique = true)
    private String email;
    private String passwordHash;
    @Column(nullable = false)
    private int credentialVersion;
    @Enumerated(EnumType.STRING) @Column(name = "role", nullable = false)
    private Role role;
    @ManyToOne(fetch = FetchType.LAZY, optional = true) @JoinColumn(name = "organization_id", nullable = true)
    private Organization organization;
    @Column(name = "active", nullable = false)
    private boolean active;
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getPhone() { return phone; }
    public void setPhone(String phone) { this.phone = phone; }
    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }
    public String getPasswordHash() { return passwordHash; }
    public int getCredentialVersion() { return credentialVersion; }
    public void changePassword(String hash) { passwordHash = hash; credentialVersion++; }
    public Role getRole() { return role; }
    public void setRole(Role role) { this.role = role; }
    public Organization getOrganization() { return organization; }
    public void setOrganization(Organization organization) { this.organization = organization; }
    public boolean getActive() { return active; }
    public void setActive(boolean active) { this.active = active; }
}
