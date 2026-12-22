# Secure Clinical Trial Platform

A security-first clinical trial feedback and data ingestion platform modeled on real-world European pharmaceutical workflows. Healthcare investigators submit sensitive patient feedback through a WAF-protected, containerized API that pseudonymizes patient identifiers, encrypts clinical notes at rest, enforces strict role-based access control, and writes tamper-evident audit logs.

> **Disclaimer:** This is a portfolio architecture and cybersecurity demonstration project. It is not a certified medical device or legally audited GxP system.

## Architecture

```mermaid
flowchart LR
    D[Doctor / Investigator] -->|HTTPS/HTTP :8080| W[ModSecurity WAF\nOWASP CRS v4]
    S[Sponsor Analyst] -->|HTTPS/HTTP :8080| W
    A[Attacker / SQLi] -.->|403 Blocked| W

    subgraph public-net
        W --> API[FastAPI Backend\nNon-Root, Read-Only FS]
    end

    subgraph private-net [private-net internal: true]
        API -->|Parameterized SQL| DB[(PostgreSQL 18\nNo Exposed Port)]
    end
```

## Security Controls Implemented
* **WAF & Edge Protection:** Nginx + ModSecurity v3 with OWASP Core Rule Set v4 (`PARANOIA=1`, anomaly threshold `5` inbound / `4` outbound, 1 MB request body cap).
* **Network Segmentation & Container Hardening:** Isolated Docker `public-net` and `private-net` (`internal: true`); PostgreSQL has no host-exposed port. API runs as a non-root user with `read_only: true`, `cap_drop: [ALL]`, and `no-new-privileges:true`.
* **Auth, RBAC & BOLA Prevention:** Argon2 password hashing, short-lived pinned-algorithm (`HS256`) JWTs, strict `DOCTOR` vs. `SPONSOR_ANALYST` role enforcement, and ownership checks preventing doctors from accessing other doctors' submissions.
* **Privacy & Cryptography:** One-way salted pseudonymization (`SUBJ-XXXXXXXXXX`) at ingestion so raw patient names/CPRs never enter the database; AES-256-GCM field-level encryption for clinical notes.
* **Input Validation & Rate Limiting:** Strict Pydantic schemas (`extra="forbid"`), FastAPI docs disabled in production (`ENV=production`), and `slowapi` rate limiting (`5/minute` on `/auth/login`).
* **Tamper-Evident Audit Logging:** Append-only `audit_logs` table protected by PostgreSQL `NO UPDATE` / `NO DELETE` rules and SHA-256 hash chaining (`prev_hash` → `entry_hash`).
* **DevSecOps CI Pipeline:** GitHub Actions running Gitleaks, Bandit SAST, `pip-audit`, and Trivy container scanning.

## Quickstart

```bash
cp .env.example .env
# Generate real JWT_SECRET_KEY and FIELD_ENCRYPTION_KEY in .env before starting
docker compose up --build -d
python3 tests/security_tests.py
```

## Verified Security Test Results

```text
[PASS] 1. Health check returned 200 OK
[PASS] 2. WAF blocked SQLi payload (403 Forbidden)
[PASS] 3. Registered & authenticated DOCTOR A, DOCTOR B, and SPONSOR_ANALYST
[PASS] 4. Pseudonymized submission created (SUBJ-XXXXXXXXXX)
[PASS] 5. BOLA blocked: Doctor B cannot read Doctor A's submission (403)
[PASS] 6. RBAC blocked: Sponsor cannot access raw doctor notes (403)
[PASS] 7. Sponsor view returns only pseudonymized fields (no notes/PII)
[PASS] 8. Unauthenticated access rejected (401)
[PASS] 9. Brute-force login protection triggered (429 Too Many Requests)
```

## Documentation
* [Threat Model (STRIDE)](docs/threat-model.md)
* [GDPR, NIS2 Compliance Mapping & Incident Response](docs/compliance-and-ir.md)
