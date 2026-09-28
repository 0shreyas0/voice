-- SilentSignal user-side schema (MASTER_PROMPT.md §3.1). Idempotent: safe to re-run.
-- Deviations from §3.1 (logged in PROGRESS.md):
--   * trusted_contacts: role CHECK + UNIQUE(user_id, phone) (duplicate-phone rejection, §8 config validation)
--   * alert_events.resolution_method (Incident Review input in §5.4 uses it)
--   * alert_dispatches.contact_id nullable + ON DELETE SET NULL (deleting a contact keeps dispatch history)
--   * sessions.scope ('full' | 'read') — read-only tokens provisioned at DB level (§5.2)
--   * device_keys, beacon_deliveries: Beacon Link (docs/superpowers/specs/2026-09-28-beacon-link-design.md)

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    device_type TEXT CHECK (device_type IN ('ios','android','web')),
    push_token TEXT,
    last_seen_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trusted_contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    role TEXT CHECK (role IN ('primary','secondary','workplace','other')),
    priority_order INT DEFAULT 0,
    is_verified BOOLEAN DEFAULT false,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (user_id, phone)
);

CREATE TABLE IF NOT EXISTS safety_config (
    user_id UUID PRIMARY KEY REFERENCES users(id),
    codeword TEXT,
    cancelword TEXT,
    sensitivity_level TEXT CHECK (sensitivity_level IN ('low','medium','high')) DEFAULT 'medium',
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS alert_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    triggered_at TIMESTAMPTZ NOT NULL,
    resolved_at TIMESTAMPTZ,
    resolution TEXT CHECK (resolution IN ('cancelled','confirmed','contact_acknowledged','timed_out')),
    resolution_method TEXT,
    confidence_breakdown JSONB,
    location_lat DOUBLE PRECISION,
    location_lng DOUBLE PRECISION,
    is_test BOOLEAN DEFAULT false,
    summary_text TEXT,
    queue_published_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS alert_dispatches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    alert_event_id UUID NOT NULL REFERENCES alert_events(id),
    contact_id UUID REFERENCES trusted_contacts(id) ON DELETE SET NULL,
    message_sent TEXT NOT NULL,
    sent_via TEXT CHECK (sent_via IN ('sms','push','call')),
    sent_at TIMESTAMPTZ DEFAULT now(),
    used_fallback_template BOOLEAN DEFAULT false,
    contact_reply TEXT,
    delivery_status TEXT CHECK (delivery_status IN ('sent','delivered','failed','unknown')) DEFAULT 'unknown'
);

CREATE TABLE IF NOT EXISTS sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    token_hash TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT 'full' CHECK (scope IN ('full','read')),
    created_at TIMESTAMPTZ DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id);
CREATE INDEX IF NOT EXISTS idx_contacts_user ON trusted_contacts(user_id, priority_order);
CREATE INDEX IF NOT EXISTS idx_alerts_user_time ON alert_events(user_id, triggered_at DESC);
CREATE INDEX IF NOT EXISTS idx_dispatches_alert ON alert_dispatches(alert_event_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

CREATE TABLE IF NOT EXISTS device_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    device_id TEXT NOT NULL UNIQUE,
    public_key TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS beacon_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    msg_id TEXT NOT NULL UNIQUE,
    packet_type TEXT NOT NULL CHECK (packet_type IN ('sos','cancel')),
    user_id UUID NOT NULL REFERENCES users(id),
    client_alert_id TEXT NOT NULL,
    alert_event_id UUID REFERENCES alert_events(id),
    device_id TEXT NOT NULL,
    hop_count INT NOT NULL,
    relay_path JSONB NOT NULL DEFAULT '[]'::jsonb,
    packet_created_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_beacon_client_alert ON beacon_deliveries(user_id, client_alert_id);
CREATE INDEX IF NOT EXISTS idx_beacon_alert ON beacon_deliveries(alert_event_id);
