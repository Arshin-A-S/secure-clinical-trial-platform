import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  api,
  type DoctorSubmissionDetail,
  type Role,
  type Severity,
  type SponsorSubmissionRow,
} from './api'

const SEVERITY_RANK: Record<Severity, number> = {
  NONE: 0,
  MILD: 1,
  MODERATE: 2,
  SEVERE: 3,
}

type DoctorSortField = 'created_at' | 'severity'
type SponsorSortField = 'created_at' | 'severity' | 'dosage_mg'
type SortDir = 'asc' | 'desc'

function severityBadge(severity: Severity) {
  switch (severity) {
    case 'SEVERE':
      return 'bg-red-100 text-red-800 border-red-200'
    case 'MODERATE':
      return 'bg-amber-100 text-amber-800 border-amber-200'
    case 'MILD':
      return 'bg-blue-100 text-blue-800 border-blue-200'
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200'
  }
}

export default function App() {
  const [token, setToken] = useState<string | null>(null)
  const [role, setRole] = useState<Role | null>(null)
  const [userEmail, setUserEmail] = useState<string>('')
  const [apiStatus, setApiStatus] = useState<'checking' | 'ok' | 'offline'>('checking')

  // Auth form state
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [regRole, setRegRole] = useState<'DOCTOR' | 'SPONSOR_ANALYST'>('DOCTOR')
  const [siteId, setSiteId] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [authSuccess, setAuthSuccess] = useState<string | null>(null)
  const [authLoading, setAuthLoading] = useState(false)

  // Doctor state
  const [patientId, setPatientId] = useState('')
  const [dosageMg, setDosageMg] = useState('50')
  const [adverseEvent, setAdverseEvent] = useState(false)
  const [severity, setSeverity] = useState<Severity>('NONE')
  const [notes, setNotes] = useState('')
  const [submitLoading, setSubmitLoading] = useState(false)
  const [submitMsg, setSubmitMsg] = useState<string | null>(null)
  const [submitErr, setSubmitErr] = useState<string | null>(null)
  const [lastCreated, setLastCreated] = useState<{ id: string; subject_code: string } | null>(null)

  const [lookupId, setLookupId] = useState('')
  const [lookupResult, setLookupResult] = useState<DoctorSubmissionDetail | null>(null)
  const [lookupErr, setLookupErr] = useState<string | null>(null)
  const [lookupLoading, setLookupLoading] = useState(false)

  const [myRows, setMyRows] = useState<SponsorSubmissionRow[]>([])
  const [myRowsLoading, setMyRowsLoading] = useState(false)
  const [myRowsErr, setMyRowsErr] = useState<string | null>(null)
  const [sortField, setSortField] = useState<DoctorSortField>('created_at')
  const [sortDir, setSortDir] = useState<SortDir>('desc')

  // Sponsor state
  const [sponsorRows, setSponsorRows] = useState<SponsorSubmissionRow[]>([])
  const [sponsorLoading, setSponsorLoading] = useState(false)
  const [sponsorErr, setSponsorErr] = useState<string | null>(null)
  const [sponsorSortField, setSponsorSortField] = useState<SponsorSortField>('created_at')
  const [sponsorSortDir, setSponsorSortDir] = useState<SortDir>('desc')

  useEffect(() => {
    api
      .health()
      .then(() => setApiStatus('ok'))
      .catch(() => setApiStatus('offline'))
  }, [])

  useEffect(() => {
    if (!token) return
    if (role === 'SPONSOR_ANALYST' || role === 'ADMIN') {
      loadSponsorData(token)
    } else if (role === 'DOCTOR') {
      loadMySubmissions(token)
    }
  }, [token, role])

  async function loadMySubmissions(activeToken: string) {
    setMyRowsLoading(true)
    setMyRowsErr(null)
    try {
      const rows = await api.getMySubmissions(activeToken)
      setMyRows(rows)
    } catch (err) {
      setMyRowsErr(err instanceof Error ? err.message : 'Failed to load submissions')
    } finally {
      setMyRowsLoading(false)
    }
  }

  async function loadSponsorData(activeToken: string) {
    setSponsorLoading(true)
    setSponsorErr(null)
    try {
      const rows = await api.getSponsorSubmissions(activeToken)
      setSponsorRows(rows)
    } catch (err) {
      setSponsorErr(err instanceof Error ? err.message : 'Failed to load submissions')
    } finally {
      setSponsorLoading(false)
    }
  }

  async function handleAuth(e: FormEvent) {
    e.preventDefault()
    setAuthError(null)
    setAuthSuccess(null)
    setAuthLoading(true)
    try {
      if (authMode === 'register') {
        await api.register({
          email,
          password,
          role: regRole,
          site_id: siteId.trim() || undefined,
        })
        setAuthSuccess('Account created. You can now sign in.')
        setAuthMode('login')
      } else {
        const res = await api.login(email, password)
        setToken(res.access_token)
        setRole(res.role)
        setUserEmail(email)
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setAuthLoading(false)
    }
  }

  function handleLogout() {
    setToken(null)
    setRole(null)
    setUserEmail('')
    setPassword('')
    setLastCreated(null)
    setLookupResult(null)
    setLookupErr(null)
    setMyRows([])
    setMyRowsErr(null)
    setSponsorRows([])
    setSubmitMsg(null)
    setSubmitErr(null)
  }

  async function handleCreateSubmission(e: FormEvent) {
    e.preventDefault()
    if (!token) return
    setSubmitLoading(true)
    setSubmitMsg(null)
    setSubmitErr(null)
    try {
      const res = await api.createSubmission(
        {
          patient_identifier: patientId,
          dosage_mg: Number(dosageMg),
          adverse_event: adverseEvent,
          severity,
          notes,
        },
        token,
      )
      setLastCreated(res)
      setLookupId(res.id)
      setSubmitMsg(`Submission recorded. Subject code: ${res.subject_code}`)
      setPatientId('')
      setNotes('')
      await loadMySubmissions(token)
    } catch (err) {
      setSubmitErr(err instanceof Error ? err.message : 'Failed to create submission')
    } finally {
      setSubmitLoading(false)
    }
  }

  async function handleLookup(e: FormEvent) {
    e.preventDefault()
    if (!token || !lookupId.trim()) return
    setLookupLoading(true)
    setLookupErr(null)
    setLookupResult(null)
    try {
      const detail = await api.getSubmission(lookupId.trim(), token)
      setLookupResult(detail)
    } catch (err) {
      setLookupErr(err instanceof Error ? err.message : 'Lookup failed')
    } finally {
      setLookupLoading(false)
    }
  }

  function handleSort(field: DoctorSortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDir('desc')
    }
  }

  function sortArrow(field: DoctorSortField) {
    if (sortField !== field) return '↕'
    return sortDir === 'asc' ? '↑' : '↓'
  }

  function handleSponsorSort(field: SponsorSortField) {
    if (sponsorSortField === field) {
      setSponsorSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSponsorSortField(field)
      setSponsorSortDir('desc')
    }
  }

  function sponsorSortArrow(field: SponsorSortField) {
    if (sponsorSortField !== field) return '↕'
    return sponsorSortDir === 'asc' ? '↑' : '↓'
  }

  const sortedMyRows = useMemo(() => {
    const copy = [...myRows]
    copy.sort((a, b) => {
      let cmp = 0
      if (sortField === 'created_at') {
        cmp = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      } else if (sortField === 'severity') {
        cmp = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
      }
      return sortDir === 'asc' ? cmp : -cmp
    })
    return copy
  }, [myRows, sortField, sortDir])

  const sortedSponsorRows = useMemo(() => {
    const copy = [...sponsorRows]
    copy.sort((a, b) => {
      let cmp = 0
      if (sponsorSortField === 'created_at') {
        cmp = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      } else if (sponsorSortField === 'severity') {
        cmp = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
      } else if (sponsorSortField === 'dosage_mg') {
        cmp = a.dosage_mg - b.dosage_mg
      }
      return sponsorSortDir === 'asc' ? cmp : -cmp
    })
    return copy
  }, [sponsorRows, sponsorSortField, sponsorSortDir])

  const totalCount = sponsorRows.length
  const aeCount = sponsorRows.filter((r) => r.adverse_event).length
  const severeCount = sponsorRows.filter((r) => r.severity === 'SEVERE').length

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
              CT
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-900">
                Secure Clinical Trial Platform
              </h1>
              <p className="text-xs text-slate-500">
                RBAC · BOLA Protection · Encrypted Notes · Hash-Chained Audit Log
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                apiStatus === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : apiStatus === 'offline'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-slate-200 bg-slate-100 text-slate-600'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  apiStatus === 'ok'
                    ? 'bg-emerald-500'
                    : apiStatus === 'offline'
                      ? 'bg-red-500'
                      : 'bg-slate-400'
                }`}
              />
              {apiStatus === 'ok'
                ? 'API Connected'
                : apiStatus === 'offline'
                  ? 'API Offline'
                  : 'Checking API...'}
            </span>

            {token && role && (
              <div className="flex items-center gap-3 border-l border-slate-200 pl-3">
                <div className="text-right">
                  <div className="text-xs font-medium text-slate-800">{userEmail}</div>
                  <div className="text-[11px] font-semibold text-indigo-700">{role}</div>
                </div>
                <button
                  onClick={handleLogout}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="mx-auto max-w-6xl px-6 py-10">
        {!token ? (
          /* Auth View */
          <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="mb-6 flex rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login')
                  setAuthError(null)
                  setAuthSuccess(null)
                }}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition ${
                  authMode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register')
                  setAuthError(null)
                  setAuthSuccess(null)
                }}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition ${
                  authMode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Register
              </button>
            </div>

            {authError && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {authError}
              </div>
            )}
            {authSuccess && (
              <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                {authSuccess}
              </div>
            )}

            <form onSubmit={handleAuth} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="clinician@hospital.dk"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Password {authMode === 'register' && '(min 12 chars)'}
                </label>
                <input
                  type="password"
                  required
                  minLength={authMode === 'register' ? 12 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              {authMode === 'register' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Role</label>
                    <select
                      value={regRole}
                      onChange={(e) => setRegRole(e.target.value as 'DOCTOR' | 'SPONSOR_ANALYST')}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    >
                      <option value="DOCTOR">DOCTOR (Submit &amp; Read Own)</option>
                      <option value="SPONSOR_ANALYST">SPONSOR_ANALYST (Pseudonymized View)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Site ID (optional)
                    </label>
                    <input
                      type="text"
                      value={siteId}
                      onChange={(e) => setSiteId(e.target.value)}
                      placeholder="CPH-SITE-01"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {authLoading
                  ? 'Please wait...'
                  : authMode === 'login'
                    ? 'Sign in'
                    : 'Create account'}
              </button>
            </form>

            <p className="mt-5 text-center text-[11px] text-slate-500">
              Tokens are stored in memory only (not localStorage) to mitigate XSS token theft.
            </p>
          </div>
        ) : role === 'DOCTOR' ? (
          /* Doctor Dashboard */
          <div className="space-y-8">
            <div className="grid gap-8 lg:grid-cols-2">
              {/* Create Submission */}
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-lg font-semibold text-slate-900">New Trial Submission</h2>
                <p className="mb-5 text-xs text-slate-500">
                  Patient identifiers are pseudonymized and clinical notes are encrypted at rest.
                </p>

                {submitErr && (
                  <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {submitErr}
                  </div>
                )}
                {submitMsg && (
                  <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                    <div>{submitMsg}</div>
                    {lastCreated && (
                      <div className="mt-1 font-mono text-xs text-emerald-800">
                        ID: {lastCreated.id}
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleCreateSubmission} className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Patient Identifier
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={patientId}
                      onChange={(e) => setPatientId(e.target.value)}
                      placeholder="PAT-2026-001"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Dosage (mg)
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        max={10000}
                        value={dosageMg}
                        onChange={(e) => setDosageMg(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Severity
                      </label>
                      <select
                        value={severity}
                        onChange={(e) => setSeverity(e.target.value as Severity)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                      >
                        <option value="NONE">NONE</option>
                        <option value="MILD">MILD</option>
                        <option value="MODERATE">MODERATE</option>
                        <option value="SEVERE">SEVERE</option>
                      </select>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={adverseEvent}
                      onChange={(e) => setAdverseEvent(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    Adverse event observed
                  </label>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Clinical Notes (encrypted before storage)
                    </label>
                    <textarea
                      required
                      rows={4}
                      maxLength={2000}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Patient tolerated dose well with no dizziness..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitLoading}
                    className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {submitLoading ? 'Submitting...' : 'Submit Record'}
                  </button>
                </form>
              </section>

              {/* BOLA-protected Lookup */}
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-lg font-semibold text-slate-900">Lookup Submission by ID</h2>
                <p className="mb-5 text-xs text-slate-500">
                  Enforces BOLA protection: you can only decrypt and read your own submissions.
                </p>

                <form onSubmit={handleLookup} className="mb-5 flex gap-2">
                  <input
                    type="text"
                    required
                    value={lookupId}
                    onChange={(e) => setLookupId(e.target.value)}
                    placeholder="Submission UUID"
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={lookupLoading}
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {lookupLoading ? 'Loading...' : 'Fetch'}
                  </button>
                </form>

                {lookupErr && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {lookupErr}
                  </div>
                )}

                {lookupResult && (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-slate-700">
                        {lookupResult.subject_code}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${severityBadge(lookupResult.severity)}`}
                      >
                        {lookupResult.severity}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                      <div>
                        <span className="font-medium text-slate-800">Dosage:</span>{' '}
                        {lookupResult.dosage_mg} mg
                      </div>
                      <div>
                        <span className="font-medium text-slate-800">Adverse Event:</span>{' '}
                        {lookupResult.adverse_event ? 'Yes' : 'No'}
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 text-xs font-medium text-slate-700">
                        Decrypted Clinical Notes
                      </div>
                      <p className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-800">
                        {lookupResult.notes}
                      </p>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Created: {new Date(lookupResult.created_at).toLocaleString()}
                    </div>
                  </div>
                )}
              </section>
            </div>

            {/* My Submissions Table */}
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">My Submissions</h2>
                  <p className="text-xs text-slate-500">
                    Click any row to decrypt and view its clinical notes via the lookup endpoint.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => token && loadMySubmissions(token)}
                  disabled={myRowsLoading}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {myRowsLoading ? 'Refreshing...' : 'Refresh'}
                </button>
              </div>

              {myRowsErr && (
                <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {myRowsErr}
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Subject Code</th>
                      <th className="px-4 py-3">Dosage</th>
                      <th className="px-4 py-3">Adverse Event</th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleSort('severity')}
                          className="inline-flex items-center gap-1 uppercase hover:text-slate-900"
                        >
                          Severity <span className="text-[10px]">{sortArrow('severity')}</span>
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleSort('created_at')}
                          className="inline-flex items-center gap-1 uppercase hover:text-slate-900"
                        >
                          Date Added <span className="text-[10px]">{sortArrow('created_at')}</span>
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedMyRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                          {myRowsLoading ? 'Loading your submissions...' : 'No submissions yet.'}
                        </td>
                      </tr>
                    ) : (
                      sortedMyRows.map((row) => (
                        <tr
                          key={row.id}
                          onClick={async () => {
                            if (!token) return
                            setLookupId(row.id)
                            setLookupLoading(true)
                            setLookupErr(null)
                            try {
                              const detail = await api.getSubmission(row.id, token)
                              setLookupResult(detail)
                            } catch (err) {
                              setLookupErr(err instanceof Error ? err.message : 'Lookup failed')
                            } finally {
                              setLookupLoading(false)
                            }
                          }}
                          className="cursor-pointer hover:bg-indigo-50/60"
                        >
                          <td className="px-4 py-3 font-mono text-xs text-slate-800">
                            {row.subject_code}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">{row.dosage_mg} mg</td>
                          <td className="px-4 py-3 text-xs">
                            {row.adverse_event ? (
                              <span className="font-medium text-amber-700">Yes</span>
                            ) : (
                              <span className="text-slate-500">No</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${severityBadge(row.severity)}`}
                            >
                              {row.severity}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {new Date(row.created_at).toLocaleString()}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : (
          /* Sponsor Analyst / Admin Dashboard */
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  Sponsor Trial Overview
                </h2>
                <p className="text-xs text-slate-500">
                  Pseudonymized dataset only — raw patient IDs and encrypted notes are stripped.
                </p>
              </div>
              <button
                onClick={() => token && loadSponsorData(token)}
                disabled={sponsorLoading}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {sponsorLoading ? 'Refreshing...' : 'Refresh Data'}
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs text-slate-500">Total Submissions</div>
                <div className="mt-1 text-2xl font-semibold text-slate-900">{totalCount}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs text-slate-500">Adverse Events</div>
                <div className="mt-1 text-2xl font-semibold text-amber-700">{aeCount}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs text-slate-500">Severe Events</div>
                <div className="mt-1 text-2xl font-semibold text-red-700">{severeCount}</div>
              </div>
            </div>

            {sponsorErr && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {sponsorErr}
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Subject Code</th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleSponsorSort('dosage_mg')}
                          className="inline-flex items-center gap-1 uppercase hover:text-slate-900"
                        >
                          Dosage <span className="text-[10px]">{sponsorSortArrow('dosage_mg')}</span>
                        </button>
                      </th>
                      <th className="px-4 py-3">Adverse Event</th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleSponsorSort('severity')}
                          className="inline-flex items-center gap-1 uppercase hover:text-slate-900"
                        >
                          Severity <span className="text-[10px]">{sponsorSortArrow('severity')}</span>
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleSponsorSort('created_at')}
                          className="inline-flex items-center gap-1 uppercase hover:text-slate-900"
                        >
                          Created <span className="text-[10px]">{sponsorSortArrow('created_at')}</span>
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedSponsorRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                          {sponsorLoading ? 'Loading submissions...' : 'No submissions yet.'}
                        </td>
                      </tr>
                    ) : (
                      sortedSponsorRows.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-mono text-xs text-slate-800">
                            {row.subject_code}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">{row.dosage_mg} mg</td>
                          <td className="px-4 py-3 text-xs">
                            {row.adverse_event ? (
                              <span className="font-medium text-amber-700">Yes</span>
                            ) : (
                              <span className="text-slate-500">No</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${severityBadge(row.severity)}`}
                            >
                              {row.severity}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {new Date(row.created_at).toLocaleString()}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
