import json
import urllib.error
import urllib.request
import uuid

BASE_URL = "http://localhost:8080"


def req(method: str, path: str, body: dict | None = None, token: str | None = None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    r = urllib.request.Request(f"{BASE_URL}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw.startswith(("{", "[")) else raw
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8")
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = raw
        return e.code, parsed


def register_and_login(email: str, password: str, role: str):
    status, _ = req("POST", "/auth/register", {"email": email, "password": password, "role": role})
    assert status in (201, 409), f"Register failed: {status}"
    status, data = req("POST", "/auth/login", {"email": email, "password": password})
    assert status == 200 and "access_token" in data, f"Login failed: {status} {data}"
    return data["access_token"]


def main():
    run_id = uuid.uuid4().hex[:6]
    pw = "StrongPass!2026"

    # 1. Health check
    status, data = req("GET", "/health")
    assert status == 200, f"Health check failed: {status}"
    print("[PASS] 1. Health check returned 200 OK")

    # 2. WAF SQL injection block
    status, _ = req("GET", "/health?id=1'%20OR%201=1--")
    assert status == 403, f"Expected 403 from WAF, got {status}"
    print("[PASS] 2. WAF blocked SQLi payload (403 Forbidden)")

    # 3. Create users (Doctor A, Doctor B, Sponsor Analyst)
    doc_a = register_and_login(f"doc_a_{run_id}@hospital.dk", pw, "DOCTOR")
    doc_b = register_and_login(f"doc_b_{run_id}@hospital.dk", pw, "DOCTOR")
    sponsor = register_and_login(f"analyst_{run_id}@sponsor.dk", pw, "SPONSOR_ANALYST")
    print("[PASS] 3. Registered & authenticated DOCTOR A, DOCTOR B, and SPONSOR_ANALYST")

    # 4. Doctor A submits sensitive clinical feedback
    status, sub = req(
        "POST",
        "/submissions",
        {
            "patient_identifier": "CPR-123456-7890",
            "dosage_mg": 50,
            "adverse_event": True,
            "severity": "MILD",
            "notes": "Patient reported mild nausea 2 hours after dose.",
        },
        token=doc_a,
    )
    assert status == 201 and sub["subject_code"].startswith("SUBJ-"), f"Submission failed: {status} {sub}"
    sub_id = sub["id"]
    print(f"[PASS] 4. Pseudonymized submission created ({sub['subject_code']})")

    # 5. BOLA test: Doctor B tries to read Doctor A's submission
    status, _ = req("GET", f"/submissions/{sub_id}", token=doc_b)
    assert status == 403, f"Expected 403 for BOLA attempt, got {status}"
    print("[PASS] 5. BOLA blocked: Doctor B cannot read Doctor A's submission (403)")

    # 6. RBAC test: Sponsor tries to access doctor-only endpoint
    status, _ = req("GET", f"/submissions/{sub_id}", token=sponsor)
    assert status == 403, f"Expected 403 for sponsor on doctor endpoint, got {status}"
    print("[PASS] 6. RBAC blocked: Sponsor cannot access raw doctor notes (403)")

    # 7. Sponsor overview leaks no raw patient ID or notes
    status, rows = req("GET", "/sponsor/submissions", token=sponsor)
    assert status == 200 and len(rows) > 0, f"Sponsor overview failed: {status}"
    for row in rows:
        assert "notes" not in row and "patient_identifier" not in row, "Data leak detected!"
    print("[PASS] 7. Sponsor view returns only pseudonymized fields (no notes/PII)")

    # 8. Unauthenticated access blocked
    status, _ = req("GET", "/sponsor/submissions")
    assert status in (401, 403), f"Expected 401/403 without token, got {status}"
    print(f"[PASS] 8. Unauthenticated access rejected ({status})")

    # 9. Rate limit on /auth/login (limit is 5/minute)
    hit_429 = False
    for _ in range(7):
        status, _ = req("POST", "/auth/login", {"email": f"doc_a_{run_id}@hospital.dk", "password": "wrong"})
        if status == 429:
            hit_429 = True
            break
    assert hit_429, "Expected HTTP 429 rate limit on /auth/login"
    print("[PASS] 9. Brute-force login protection triggered (429 Too Many Requests)")

    print("\nAll 9 security verification tests passed.")


if __name__ == "__main__":
    main()
