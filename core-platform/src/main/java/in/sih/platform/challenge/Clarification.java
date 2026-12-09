package in.sih.platform.challenge;

import in.sih.platform.config.MutableEntity;
import in.sih.platform.user.User;
import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name="challenge_clarification")
public class Clarification extends MutableEntity {
    @ManyToOne(fetch=FetchType.LAZY,optional=false) @JoinColumn(name="challenge_id",nullable=false)
    private Challenge challenge;
    @ManyToOne(fetch=FetchType.LAZY,optional=false) @JoinColumn(name="asked_by_id",nullable=false)
    private User askedBy;
    @Column(nullable=false,length=2000) private String question;
    @Column(length=5000) private String reply;
    private Instant repliedAt;

    public Challenge getChallenge() { return challenge; }
    public void setChallenge(Challenge challenge) { this.challenge=challenge; }
    public User getAskedBy() { return askedBy; }
    public void setAskedBy(User askedBy) { this.askedBy=askedBy; }
    public String getQuestion() { return question; }
    public void setQuestion(String question) { this.question=question; }
    public String getReply() { return reply; }
    public void setReply(String reply) { this.reply=reply; }
    public Instant getRepliedAt() { return repliedAt; }
    public void setRepliedAt(Instant repliedAt) { this.repliedAt=repliedAt; }
}
