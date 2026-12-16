-- Migration 6: category aliases. A category merge/rename maps an old name to a
-- new one at read time, so existing rows, later imports, and derived values
-- agree without rewriting the source category on transactions.
CREATE TABLE category_aliases (
    from_category TEXT PRIMARY KEY CHECK (length(from_category) BETWEEN 1 AND 80),
    to_category TEXT NOT NULL CHECK (length(to_category) BETWEEN 1 AND 80),
    created_at TEXT NOT NULL CHECK (length(created_at) = 20),
    updated_at TEXT NOT NULL CHECK (length(updated_at) = 20),
    CHECK (from_category <> to_category)
) STRICT;
