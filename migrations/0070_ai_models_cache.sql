-- 0070: evergreen Workers AI model catalog (S267 spec M2).
-- Single-row global cache: the auto-refreshed free text-gen model registry.
-- The row is written by refreshAiCatalog (cron 04:47 UTC + boot-if-stale + the owner
-- admin POST); readers NEVER hit the network — GET /api/ai/models + the settings
-- overview serve this row. A failed refresh keeps the old row untouched (the stale
-- row beats a 500). EXCLUDED from backups: a self-healing derived cache (the
-- mcp_tokens/mcp_audit_log excluded-class precedent, S266) — the table is empty at
-- boot, seeds from the static registry, and re-populates on the next refresh.
CREATE TABLE ai_models_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  models_json TEXT NOT NULL,            -- the registry array (AiModelInfo[] shape)
  default_model TEXT NOT NULL,          -- the live-probed default model id
  fetched_at TEXT NOT NULL,             -- ISO timestamp of the last successful refresh
  source TEXT NOT NULL DEFAULT 'seed'   -- 'binding' | 'seed' (static fallback served)
                                        -- 'seed' rows are written at boot if the table is empty
);
