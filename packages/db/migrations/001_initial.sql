CREATE TABLE app_user (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL,
 timezone text NOT NULL DEFAULT 'America/Los_Angeles', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE food (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_user_id uuid REFERENCES app_user(id),
 name text NOT NULL, brand text, unit text NOT NULL CHECK(unit IN ('g','ml')), emoji text NOT NULL DEFAULT '🥣',
 calories numeric CHECK(calories >= 0), protein numeric CHECK(protein >= 0), carbs numeric CHECK(carbs >= 0), fat numeric CHECK(fat >= 0),
 source text NOT NULL CHECK(source IN ('usda','open_food_facts','user_entry','label_extraction','ai_estimate','seed')),
 external_id text, source_url text, source_license text, source_updated_at timestamptz, last_fetched_at timestamptz,
 derived_from_food_id uuid REFERENCES food(id), nutrition_notes text, archived_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX food_provider_identity ON food(source,external_id) WHERE owner_user_id IS NULL AND external_id IS NOT NULL;
CREATE INDEX food_owner_idx ON food(owner_user_id);
CREATE TABLE food_barcode (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), food_id uuid NOT NULL REFERENCES food(id), barcode text NOT NULL, UNIQUE(food_id,barcode));
CREATE INDEX barcode_idx ON food_barcode(barcode);
CREATE TABLE food_concept (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, normalized_name text NOT NULL UNIQUE);
CREATE TABLE user_food_default (user_id uuid NOT NULL REFERENCES app_user(id), food_concept_id uuid NOT NULL REFERENCES food_concept(id), food_id uuid NOT NULL REFERENCES food(id), PRIMARY KEY(user_id,food_concept_id));
CREATE TABLE user_food_alias (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES app_user(id),normalized_alias text NOT NULL,food_id uuid REFERENCES food(id),food_concept_id uuid REFERENCES food_concept(id),CHECK((food_id IS NULL) <> (food_concept_id IS NULL)),UNIQUE(user_id,normalized_alias));
CREATE TABLE saved_meal (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES app_user(id),name text NOT NULL,description text,yield_count numeric NOT NULL DEFAULT 1 CHECK(yield_count>0),emoji text NOT NULL DEFAULT '🥣',archived_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE saved_meal_item (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),saved_meal_id uuid NOT NULL REFERENCES saved_meal(id) ON DELETE CASCADE,food_id uuid NOT NULL REFERENCES food(id),quantity numeric NOT NULL CHECK(quantity>0),position integer NOT NULL DEFAULT 0);
CREATE INDEX saved_meal_user_idx ON saved_meal(user_id);
CREATE INDEX saved_meal_item_parent_idx ON saved_meal_item(saved_meal_id);
CREATE TABLE meal_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES app_user(id),eaten_at timestamptz NOT NULL,local_date date NOT NULL,timezone text NOT NULL,category text NOT NULL CHECK(category IN ('breakfast','lunch','dinner','snack')),name text NOT NULL,entry_channel text NOT NULL DEFAULT 'ui' CHECK(entry_channel IN ('ui','assistant')),notes text,version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX diary_idx ON meal_log(user_id,local_date);
CREATE TABLE meal_log_item (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),meal_log_id uuid NOT NULL REFERENCES meal_log(id) ON DELETE CASCADE,food_id uuid REFERENCES food(id),source_saved_meal_id uuid REFERENCES saved_meal(id),quantity numeric NOT NULL CHECK(quantity>0),unit text NOT NULL CHECK(unit IN ('g','ml')),quantity_source text NOT NULL CHECK(quantity_source IN ('user_provided','ai_estimated','saved_meal')),quantity_notes text,snapshot jsonb NOT NULL,nutrition_estimated boolean NOT NULL DEFAULT false,original_description text,position integer NOT NULL DEFAULT 0);
CREATE INDEX meal_log_item_parent_idx ON meal_log_item(meal_log_id);
CREATE TABLE nutrition_target (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES app_user(id),effective_from_date date NOT NULL,calories numeric NOT NULL CHECK(calories>0),protein numeric CHECK(protein>=0),carbs numeric CHECK(carbs>=0),fat numeric CHECK(fat>=0),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(user_id,effective_from_date));
CREATE TABLE mutation_request (user_id uuid NOT NULL REFERENCES app_user(id),idempotency_key text NOT NULL,operation text NOT NULL,payload_hash text NOT NULL,result_reference jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(user_id,idempotency_key));
