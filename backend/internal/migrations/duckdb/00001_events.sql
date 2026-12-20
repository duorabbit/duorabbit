-- +goose Up
-- No indexes: events arrive in the order of time, and DuckDB skips the blocks outside a range of time by itself.
CREATE TABLE events (
	project_id   VARCHAR     NOT NULL,
	time         TIMESTAMPTZ NOT NULL,
	visitor      UBIGINT     NOT NULL,
	hostname     VARCHAR     NOT NULL,
	path         VARCHAR     NOT NULL,
	referrer     VARCHAR,
	utm_source   VARCHAR,
	utm_medium   VARCHAR,
	utm_campaign VARCHAR,
	utm_content  VARCHAR,
	utm_term     VARCHAR,
	browser      VARCHAR,
	os           VARCHAR,
	device       VARCHAR
);
