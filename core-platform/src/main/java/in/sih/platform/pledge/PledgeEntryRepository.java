package in.sih.platform.pledge;

import java.util.*;
import java.math.BigDecimal;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.domain.*;

public interface PledgeEntryRepository extends JpaRepository<PledgeEntry,UUID> {
    Optional<PledgeEntry> findByPledgeIdAndSubmissionKey(UUID pledge,UUID key);
    Page<PledgeEntry> findByPledgeId(UUID id,Pageable page);
    interface Total { UUID getPledge(); BigDecimal getDelivered(); BigDecimal getReceived(); }
    @Query("""
        select e.pledgeId as pledge,
        sum(case when e.deliveryId is null then e.value else 0 end) as delivered,
        sum(case when e.deliveryId is not null then e.value else 0 end) as received
        from PledgeEntry e where e.pledgeId in :ids group by e.pledgeId
        """)
    List<Total> totals(Collection<UUID> ids);
    interface ReceiptTotal {UUID getDelivery(); BigDecimal getValue();}
    @Query("select e.deliveryId as delivery, sum(e.value) as value from PledgeEntry e where e.deliveryId in :ids group by e.deliveryId")
    List<ReceiptTotal> receiptTotals(Collection<UUID> ids);
    @Query("select coalesce(sum(e.value),0) from PledgeEntry e where e.deliveryId=:id")
    BigDecimal received(UUID id);
}
