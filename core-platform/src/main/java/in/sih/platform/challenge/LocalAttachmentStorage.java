package in.sih.platform.challenge;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.web.servlet.MultipartProperties;
import org.springframework.core.env.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Component
public class LocalAttachmentStorage {
    private final Path root;
    private final int maxBytes;
    private final boolean production;

    public LocalAttachmentStorage(@Value("${storage.upload-dir}") String directory, Environment env,
                                  MultipartProperties multipart) throws IOException {
        Path configured=Path.of(directory);
        root=configured.toAbsolutePath().normalize();
        long limit=multipart.getMaxFileSize().toBytes();
        if(limit<1 || limit>=Integer.MAX_VALUE) throw new IllegalArgumentException("A positive multipart file limit is required");
        maxBytes=(int)limit;
        production=env.acceptsProfiles(Profiles.of("prod"));
        if(production) {
            if(!configured.isAbsolute() || !Files.isDirectory(root,LinkOption.NOFOLLOW_LINKS) || !Files.isWritable(root)
                    || !Files.getPosixFilePermissions(root).equals(PosixFilePermissions.fromString("rwx------")))
                throw new IllegalArgumentException("UPLOAD_DIR must be an existing absolute, writable private directory (0700)");
        }
    }
    private static boolean tag(byte[] data,int offset,String bytes) {
        byte[] expected=bytes.getBytes(StandardCharsets.ISO_8859_1);
        return data.length>=offset+expected.length && Arrays.equals(data,offset,offset+expected.length,expected,0,expected.length);
    }
    private static boolean matches(byte[] data,String type) {
        return switch(type) {
            case "image/png" -> tag(data,0,"\211PNG\r\n\032\n");
            case "image/jpeg" -> tag(data,0,"\377\330\377");
            case "image/webp" -> tag(data,0,"RIFF") && tag(data,8,"WEBP");
            case "image/gif" -> tag(data,0,"GIF87a") || tag(data,0,"GIF89a");
            case "audio/wav","audio/x-wav","audio/wave" -> tag(data,0,"RIFF") && tag(data,8,"WAVE");
            case "audio/webm" -> tag(data,0,"\032\105\337\243");
            case "audio/ogg" -> tag(data,0,"OggS");
            case "audio/mpeg" -> tag(data,0,"ID3") || (data.length>=4 && data[0]==(byte)0xff && (data[1]&0xe0)==0xe0);
            case "audio/mp4","audio/x-m4a" -> tag(data,4,"ftyp");
            default -> false;
        };
    }
    public record Attachment(byte[] bytes, String contentType) { }

    public Attachment readAudio(String storedPath) { return read(storedPath, "voice note", List.of("audio/webm", "audio/ogg", "audio/wav", "audio/mpeg", "audio/mp4")); }

    public Attachment readPhoto(String storedPath) { return read(storedPath, "photo", List.of("image/png", "image/jpeg", "image/webp", "image/gif")); }

    private Attachment read(String storedPath, String kind, List<String> types) {
        var missing = new ResponseStatusException(HttpStatus.NOT_FOUND, Character.toUpperCase(kind.charAt(0)) + kind.substring(1) + " unavailable");
        if (storedPath == null) throw missing;
        Path file;
        try { file = Path.of(storedPath).toAbsolutePath().normalize(); }
        catch (InvalidPathException ex) { throw missing; }
        if (!Files.isDirectory(root, LinkOption.NOFOLLOW_LINKS) || !root.equals(file.getParent())
                || !Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw missing;
        try (InputStream input = Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS)) {
            byte[] bytes = input.readAllBytes();
            for (String type : types) {
                if (matches(bytes, type)) return new Attachment(bytes, type);
            }
            throw missing;
        } catch (IOException ex) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Unable to read " + kind, ex);
        }
    }

    byte[] readUpload(MultipartFile file,String kind) {
        if(file==null) return null;
        if(file.getSize()>maxBytes) throw tooLarge();
        String type=Objects.toString(file.getContentType(),"").split(";",2)[0].strip().toLowerCase(Locale.ROOT);
        try(InputStream input=file.getInputStream()) {
            byte[] bytes=input.readNBytes(maxBytes+1);
            if(bytes.length>maxBytes) throw tooLarge();
            if(!type.startsWith(kind.equals("photo")?"image/":"audio/") || !matches(bytes,type))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Unsupported "+kind+" format or mismatched media contents");
            return bytes;
        } catch(IOException ex) {throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR,"Unable to store "+kind,ex);}
    }

    String store(byte[] bytes,String kind) {
        if(bytes==null) return null;
        try {
            if(!production) Files.createDirectories(root);
            // createTempFile creates a new private file and never uses the client filename.
            Path target=Files.createTempFile(root,"attachment-",null);
            try {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void afterCompletion(int status) {
                        if(status!=STATUS_COMMITTED) {
                            try {Files.deleteIfExists(target);}
                            catch(IOException ex) {org.slf4j.LoggerFactory.getLogger(LocalAttachmentStorage.class)
                                    .error("Could not remove rolled-back upload {}",target,ex);}
                        }
                    }
                });
                Files.write(target,bytes);
                return target.toString();
            } catch(IOException | RuntimeException ex) {
                Files.deleteIfExists(target);
                throw ex;
            }
        } catch(IOException ex) {throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR,"Unable to store "+kind,ex);}
    }
    private ResponseStatusException tooLarge() {
        return new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,"Attachment exceeds the upload size limit");
    }
}
