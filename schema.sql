-- daily cap, and one row per read: the outcome only (no image, no extracted text)
CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reads (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, approve INTEGER NOT NULL, failed TEXT, ms INTEGER);
