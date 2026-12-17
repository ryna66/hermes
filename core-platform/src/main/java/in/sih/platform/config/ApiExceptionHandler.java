package in.sih.platform.config;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.dao.OptimisticLockingFailureException;
@RestControllerAdvice
public class ApiExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(AsyncRequestNotUsableException.class)
    void responseClosed() {
        log.debug("Response is no longer writable");
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<java.util.Map<String,Object>> error(Exception ex,HttpServletRequest request) {
        int status=500;String message="Internal server error";
        if(ex instanceof ResponseStatusException e){status=e.getStatusCode().value();message=e.getReason();}
        else if(ex instanceof org.springframework.security.access.AccessDeniedException){status=403;message="Forbidden";}
        else if(ex instanceof OptimisticLockingFailureException){status=409;message="Challenge changed concurrently; reload and retry";}
        else if(ex instanceof org.springframework.web.method.annotation.MethodArgumentTypeMismatchException || ex instanceof org.springframework.http.converter.HttpMessageNotReadableException){status=400;message="Invalid request";}
        else if(ex instanceof org.springframework.web.ErrorResponse e){status=e.getStatusCode().value();message=HttpStatus.valueOf(status).getReasonPhrase();}
        if(status==500)message="Internal server error";
        var body=ApiErrors.body(status,message,request.getRequestURI());
        if(ex instanceof MethodArgumentNotValidException e)body.put("fieldErrors",e.getBindingResult().getFieldErrors().stream().map(f->java.util.Map.of("field",f.getField(),"message",f.getDefaultMessage())).toList());
        var response=ResponseEntity.status(status);
        if(status==500) {
            String requestId=UUID.randomUUID().toString();
            var route=request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
            var origin=ex.getStackTrace().length==0?null:ex.getStackTrace()[0];
            log.error("Unexpected server failure requestId={} method={} route={} exception={} origin={}",
                    requestId,request.getMethod(),route==null?"unmapped":route,ex.getClass().getName(),
                    origin==null?"unknown":origin.getClassName()+":"+origin.getLineNumber());
            body.put("requestId",requestId);
            response.header("X-Request-Id",requestId);
        }
        return response.body(body);
    }
}
