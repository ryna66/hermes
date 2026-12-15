package in.sih.platform.config;

import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

public enum ListOrder {
    NEWEST, OLDEST, TITLE;

    public Sort byDate() {
        return byDateOrTitle("createdAt", null);
    }

    public Sort byTitleOrDate() {
        return byDateOrTitle("createdAt", "title");
    }

    public Sort byDateOrTitle(String date, String title) {
        Sort.Order first = switch (this) {
            case NEWEST -> Sort.Order.desc(date);
            case OLDEST -> Sort.Order.asc(date);
            case TITLE -> {
                if (title == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Title sorting is unavailable");
                yield Sort.Order.asc(title).ignoreCase();
            }
        };
        return Sort.by(first, Sort.Order.asc("id"));
    }
}
