CREATE TABLE files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
 author_id uuid NOT NULL REFERENCES users(id), name text NOT NULL, object_key text NOT NULL UNIQUE,
 size bigint NOT NULL CHECK(size >= 0), content_type text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES users(id), title varchar(200) NOT NULL, content text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE diagrams (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES users(id), title varchar(200) NOT NULL, data jsonb NOT NULL DEFAULT '{}',
 source_file_id uuid REFERENCES files(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES users(id), title varchar(200) NOT NULL, content text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','in_progress','review','done')), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX files_workspace_idx ON files(workspace_id);
CREATE INDEX notes_workspace_idx ON notes(workspace_id);
CREATE INDEX diagrams_workspace_idx ON diagrams(workspace_id);
CREATE INDEX tasks_workspace_idx ON tasks(workspace_id);
