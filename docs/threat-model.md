# Threat Model (STRIDE)

## Scope & Trust Boundaries
1. **External Clients → WAF (`public-net`):** Untrusted internet/client traffic entering on port `8080`.
2. **WAF → FastAPI Backend (`public-net`):** Reverse-proxied HTTP traffic after OWASP CRS inspection.
3. **FastAPI Backend → PostgreSQL (`private-net`):** Internal-only database traffic with no direct external exposure.

## STRIDE Analysis

| Category | Threat | Mitigation Implemented |
| :--- | :--- | :--- |
| **Spoofing** | Attacker impersonates a doctor or sponsor via stolen/forged credentials | Argon2 password hashing, short-lived signed JWTs (`HS256`, 30 min expiry), `5/minute` login rate limiting. |
| **Tampering** | Malicious SQLi payloads or retroactive modification of audit records | ModSecurity CRS rule `942100` blocks SQLi (`403`), parameterized SQLAlchemy queries, PostgreSQL `NO UPDATE`/`NO DELETE` rules + SHA-256 hash-chained `audit_logs`. |
| **Repudiation** | User denies submitting feedback, failing logins, or exporting trial data | Every registration, login, failure, submission, RBAC denial, BOLA block, and sponsor export writes an immutable audit log entry with actor ID, role, IP, and timestamp. |
| **Information Disclosure** | Sponsor views raw patient PII/notes, or Doctor B reads Doctor A's patient record | Pseudonymization at ingestion (`SUBJ-*`), AES-256-GCM encryption for `encrypted_notes`, explicit sponsor SQL projection omitting notes, strict BOLA ownership check, disabled OpenAPI docs in production. |
| **Denial of Service** | Brute-force login floods or oversized request bodies | `slowapi` rate limiting (`429`), ModSecurity `MODSEC_REQ_BODY_LIMIT=1048576` (1 MB). |
| **Elevation of Privilege** | Container breakout or sponsor calling doctor-only endpoints | Non-root container user (`appuser`), `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, strict FastAPI role dependencies (`require_role`). |
