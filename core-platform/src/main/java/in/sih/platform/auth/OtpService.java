package in.sih.platform.auth;

import in.sih.platform.config.OperationalMetrics;
import in.sih.platform.user.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.*;
import java.util.HexFormat;
import java.util.Locale;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class OtpService {
    private final SecureRandom random = new SecureRandom();
    private final Clock clock;
    private final Duration ttl, cooldown;
    private final int maxAttempts;
    private final OtpDelivery delivery;
    private final UserRepository users;
    private final AccountOtpRepository pending;
    private final SecretKeySpec otpKey;

    public OtpService(Clock clock, OtpDelivery delivery, UserRepository users, AccountOtpRepository pending,
            SecretKeySpec jwtKey, org.springframework.core.env.Environment environment, @Value("${auth.otp-ttl}") Duration ttl,
            @Value("${auth.otp-resend-delay}") Duration cooldown, @Value("${auth.otp-max-attempts}") int maxAttempts) {
        if (ttl.isNegative() || ttl.isZero() || cooldown.isNegative() || maxAttempts < 1
                || (cooldown.isZero() && environment.matchesProfiles("prod")))
            throw new IllegalArgumentException("Invalid OTP settings");
        this.clock=clock; this.delivery=delivery; this.users=users; this.pending=pending;
        this.ttl=ttl; this.cooldown=cooldown; this.maxAttempts=maxAttempts;
        otpKey=new SecretKeySpec(hmac(jwtKey,"sih-platform/otp/v1"),"HmacSHA256");
    }

    private static byte[] hmac(SecretKeySpec key,String message) {
        try {
            Mac mac=Mac.getInstance("HmacSHA256");
            mac.init(key);
            return mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
        } catch(GeneralSecurityException ex) { throw new IllegalStateException("Unable to authenticate OTP",ex); }
    }
    private byte[] digest(AccountOtp state,String code) {
        return hmac(otpKey,state.userId+":"+state.expiresAt.toEpochMilli()+":"+code);
    }
    private User lockAccount(String phone) {
        // The account row exists even on first issue, so competing instances lock the same row.
        return users.findLockedByPhoneAndActiveTrue(phone).filter(user -> user.getEmail() == null)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Account is unavailable"));
    }

    public record OtpResponse(Instant expiresAt, Instant resendAfter) { }

    @Transactional(noRollbackFor=ResponseStatusException.class)
    public OtpResponse issue(String phone) {
        User user=lockAccount(phone);
        Instant now=clock.instant();
        var state=pending.findById(user.getId()).orElseGet(()->new AccountOtp(user.getId()));
        if(state.resendAfter!=null && now.isBefore(state.resendAfter))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Please wait before requesting another code");
        String code=String.format(Locale.ROOT,"%06d",random.nextInt(1_000_000));
        state.expiresAt=Instant.ofEpochMilli(now.plus(ttl).toEpochMilli());
        state.resendAfter=now.plus(cooldown);
        state.attempts=0;
        state.digest=HexFormat.of().formatHex(digest(state,code));
        state=pending.saveAndFlush(state);
        long started = System.nanoTime();
        try { delivery.send(phone,code); }
        catch(RuntimeException ex) {
            OperationalMetrics.record("otp.delivery.failures", "send", started);
            // Never propagate provider diagnostics, which can contain the destination or message.
            state.digest=null;
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"OTP delivery unavailable");
        }
        return new OtpResponse(state.expiresAt, state.resendAfter);
    }

    @Transactional(noRollbackFor=ResponseStatusException.class)
    public User verify(String phone,String code) {
        User user=lockAccount(phone);
        var state=pending.findById(user.getId()).orElse(null);
        if(state!=null && state.digest!=null) {
            if(!clock.instant().isBefore(state.expiresAt)) state.digest=null;
            else if(MessageDigest.isEqual(HexFormat.of().parseHex(state.digest),digest(state,code))) {
                state.digest=null;
                return user;
            } else if(++state.attempts>=maxAttempts) state.digest=null;
        }
        // The rejected attempt must commit for the limit to be shared across requests.
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Invalid or expired OTP");
    }
}
