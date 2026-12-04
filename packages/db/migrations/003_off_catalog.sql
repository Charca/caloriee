-- Bulk reference data stays separate from foods selected for a diary.
CREATE TABLE off_catalog (
 barcode text PRIMARY KEY,
 name text NOT NULL,
 brand text,
 unit text NOT NULL CHECK (unit IN ('g', 'ml')),
 calories double precision,
 protein double precision,
 carbs double precision,
 fat double precision,
 search_vector tsvector GENERATED ALWAYS AS
   (to_tsvector('simple', name || ' ' || coalesce(brand, ''))) STORED
);
CREATE INDEX off_catalog_search_idx ON off_catalog USING gin(search_vector);
CREATE TABLE off_catalog_import (
 id boolean PRIMARY KEY DEFAULT true CHECK (id),
 imported_at timestamptz NOT NULL DEFAULT now(),
 product_count integer NOT NULL,
 source_file text NOT NULL
);
