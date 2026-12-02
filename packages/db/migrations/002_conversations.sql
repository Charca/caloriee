-- Conversations outlive browser sessions. A locked counter gives messages a stable order.
CREATE TABLE conversation (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES app_user(id),
 title text NOT NULL DEFAULT 'New conversation', next_sequence integer NOT NULL DEFAULT 0,
 summary text, summary_through_sequence integer NOT NULL DEFAULT 0,
 archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversation_user_idx ON conversation(user_id,updated_at DESC);
CREATE TABLE chat_message (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
 sequence integer NOT NULL, role text NOT NULL CHECK(role IN ('user','assistant')),
 parts jsonb NOT NULL, client_message_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(conversation_id,sequence), UNIQUE(conversation_id,client_message_id)
);
CREATE TABLE chat_attachment (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), message_id uuid NOT NULL REFERENCES chat_message(id) ON DELETE CASCADE,
 mime_type text NOT NULL CHECK(mime_type IN ('image/jpeg','image/png','image/webp')),
 data bytea NOT NULL, size_bytes integer NOT NULL CHECK(size_bytes>0 AND size_bytes<=5242880), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachment_message_idx ON chat_attachment(message_id);
CREATE TABLE agent_run (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
 user_message_id uuid NOT NULL UNIQUE REFERENCES chat_message(id) ON DELETE CASCADE,
 diary_date date NOT NULL, category text NOT NULL CHECK(category IN ('breakfast','lunch','dinner','snack')),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed','cancelled')),
 model text NOT NULL, checkpoint jsonb NOT NULL DEFAULT '[]', partial_text text NOT NULL DEFAULT '',
 step_count integer NOT NULL DEFAULT 0, attempts integer NOT NULL DEFAULT 0,
 lease_token uuid, lease_until timestamptz, error text, changed_diary boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz
);
CREATE INDEX run_queue_idx ON agent_run(status,created_at);
CREATE UNIQUE INDEX one_running_per_conversation ON agent_run(conversation_id) WHERE status='running';
CREATE TABLE agent_tool_call (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), run_id uuid NOT NULL REFERENCES agent_run(id) ON DELETE CASCADE,
 provider_call_id text NOT NULL, tool_name text NOT NULL, arguments jsonb NOT NULL,
 result jsonb, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','failed')),
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, UNIQUE(run_id,provider_call_id)
);
