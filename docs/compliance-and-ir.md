# Compliance Mapping & Incident Response

## GDPR & Danish NIS2 Act Mapping
Denmark's NIS2 Act (Act No. 434) entered into force on **July 1, 2025**. Below is how technical controls in this repository map to relevant regulatory obligations:

| Framework | Requirement / Principle | Implementation in Repository |
| :--- | :--- | :--- |
| **GDPR** | Data Minimization & Pseudonymization | `pseudonymize_patient()` replaces raw identifiers with `SUBJ-*` tokens at ingestion; sponsor endpoint omits clinical notes. |
| **GDPR** | Security of Processing (Encryption & Access Control) | AES-256-GCM field-level encryption for notes, Argon2 password hashing, strict RBAC/BOLA checks, network segmentation. |
| **GDPR** | Breach Notification (72h) | Structured audit logging (`LOGIN_FAILED`, `BOLA_BLOCKED`, `ACCESS_DENIED`) and incident playbook below. |
| **NIS2** | Access Control & Cryptography | Short-lived JWTs, role separation (`DOCTOR`, `SPONSOR_ANALYST`, `ADMIN`), AES-256-GCM encryption. |
| **NIS2** | Supply-Chain & Vulnerability Handling | GitHub Actions running Gitleaks, Bandit SAST, `pip-audit`, and Trivy container scans on every push/PR. |
| **NIS2** | Incident Handling & Reporting | Documented detection, containment, and 24h / 72h / 1-month escalation timeline below. |
| **GxP / GCP (Concept)** | Data Integrity & Audit Trail | Append-only PostgreSQL `audit_logs` with `NO UPDATE`/`NO DELETE` rules and SHA-256 hash chaining. |

## Incident Response Playbook (Summary)
1. **Detection & Triage:** Review ModSecurity JSON alerts (`docker logs trial-waf`) and `audit_logs` for repeated `403`/`429` spikes, `BOLA_BLOCKED`, or `ACCESS_DENIED` events.
2. **Containment:** Rotate compromised `JWT_SECRET_KEY` (invalidates active sessions), block offending source IPs at the WAF/edge firewall, and preserve container logs and DB audit snapshots.
3. **Regulatory Notification Timelines:**
   * **Within 24 hours (NIS2 Early Warning):** Submit initial alert to the competent sectoral authority / CSIRT indicating suspected malicious or unlawful activity.
   * **Within 72 hours (NIS2 & GDPR Notification):** Submit updated incident assessment (impact, severity, indicators of compromise) and GDPR personal data breach notification to Datatilsynet if applicable.
   * **Within 1 month (NIS2 Final Report):** Deliver root-cause analysis, applied mitigations, and lessons learned.
