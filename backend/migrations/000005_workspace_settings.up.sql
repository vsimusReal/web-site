ALTER TABLE workspaces ADD COLUMN retention_days integer NOT NULL DEFAULT 0 CHECK(retention_days BETWEEN 0 AND 3650), ADD COLUMN rules text NOT NULL DEFAULT '';
