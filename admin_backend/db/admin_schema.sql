-- SilentSignal admin-side schema (MASTER_PROMPT.md §3.2). Separate Postgres instance. Idempotent.
-- Deviations from §3.2 (logged in PROGRESS.md):
--   * admin_alert_records.resolution / resolved_at / is_test — analytics_daily_rollup needs
--     cancelled/confirmed counts and resolution time, which arrive via "resolved" queue events.

CREATE TABLE IF NOT EXISTS admin_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT CHECK (role IN ('super_admin','admin','operator')) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Mirrored alert records (populated by queue consumer, M18). No FK into the user DB.
CREATE TABLE IF NOT EXISTS admin_alert_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_alert_event_id UUID NOT NULL UNIQUE,  -- idempotency key = alert_events.id in user DB
    user_id UUID NOT NULL,
    triggered_at TIMESTAMPTZ NOT NULL,
    confidence_breakdown JSONB,
    location_lat DOUBLE PRECISION,
    location_lng DOUBLE PRECISION,
    status TEXT CHECK (status IN ('new','assigned','acknowledged','escalated','closed')) DEFAULT 'new',
    assigned_operator_id UUID REFERENCES admin_accounts(id),
    received_at TIMESTAMPTZ DEFAULT now(),
    resolution TEXT CHECK (resolution IN ('cancelled','confirmed','contact_acknowledged','timed_out')),
    resolved_at TIMESTAMPTZ,
    is_test BOOLEAN DEFAULT false
);

CREATE TABLE IF NOT EXISTS routing_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    rule_type TEXT CHECK (rule_type IN (
        'assign_available_operator',
        'escalate_unacknowledged',
        'route_by_location',
        'route_by_severity'
    )) NOT NULL,
    config JSONB NOT NULL,
    priority INT DEFAULT 0,
    active BOOLEAN DEFAULT true
);

CREATE TABLE IF NOT EXISTS audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID NOT NULL REFERENCES admin_accounts(id),
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id UUID,
    details JSONB,
    occurred_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS analytics_daily_rollup (
    day DATE PRIMARY KEY,
    total_alerts INT,
    alerts_cancelled INT,
    alerts_confirmed INT,
    alerts_escalated INT,
    avg_resolution_seconds NUMERIC
);

CREATE INDEX IF NOT EXISTS idx_admin_alerts_status ON admin_alert_records(status, triggered_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_alerts_operator ON admin_alert_records(assigned_operator_id);
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_log(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log(occurred_at DESC);
