CREATE TABLE users (
    id UUID PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(32) NOT NULL CHECK (role IN ('DOCTOR', 'SPONSOR_ANALYST', 'ADMIN')),
    site_id VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE submissions (
    id UUID PRIMARY KEY,
    doctor_id UUID NOT NULL REFERENCES users(id),
    subject_code VARCHAR(64) NOT NULL,         -- pseudonymized ID (never raw name/CPR)
    dosage_mg INTEGER NOT NULL CHECK (dosage_mg > 0),
    adverse_event BOOLEAN NOT NULL DEFAULT FALSE,
    severity VARCHAR(16) CHECK (severity IN ('NONE', 'MILD', 'MODERATE', 'SEVERE')),
    encrypted_notes BYTEA NOT NULL,            -- AES-256 encrypted at app layer
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_id UUID,
    actor_role VARCHAR(32),
    action VARCHAR(64) NOT NULL,               -- e.g. SUBMISSION_CREATED, ACCESS_DENIED
    resource_id VARCHAR(128),
    source_ip INET,
    details JSONB,
    prev_hash CHAR(64) NOT NULL,
    entry_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce append-only behavior at the DB level
CREATE RULE no_update_audit_logs AS ON UPDATE TO audit_logs DO INSTEAD NOTHING;
CREATE RULE no_delete_audit_logs AS ON DELETE TO audit_logs DO INSTEAD NOTHING;
