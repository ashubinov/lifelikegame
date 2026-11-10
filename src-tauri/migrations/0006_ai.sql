-- M8 (AI agent): what a conversation needs to be continued after a restart, and what is needed to
-- trace behaviour changes of the prompts.
--   ai_conversations.mode    which agent mode started it (`chat`, `goal_interview`, `day_planner`, …)
--   ai_messages.model        the model that wrote an assistant message (the footer shows it)
--   ai_messages.prompt_version  the PROMPT_VERSION in force when it was written
ALTER TABLE ai_conversations ADD COLUMN mode TEXT NOT NULL DEFAULT 'chat';
ALTER TABLE ai_messages ADD COLUMN model TEXT;
ALTER TABLE ai_messages ADD COLUMN prompt_version INTEGER;
