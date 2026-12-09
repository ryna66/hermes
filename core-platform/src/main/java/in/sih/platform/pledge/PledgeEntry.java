package in.sih.platform.pledge;

import in.sih.platform.config.BaseEntity;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.util.UUID;

@Entity @Table(uniqueConstraints=@UniqueConstraint(columnNames={"pledgeId","submissionKey"}))
public class PledgeEntry extends BaseEntity {
    @Column(nullable=false) UUID pledgeId;
    UUID deliveryId;
    @Column(nullable=false) UUID actorId;
    @Column(nullable=false) UUID submissionKey;
    @Column(name="entry_value",nullable=false,precision=19,scale=2) BigDecimal value;
}
