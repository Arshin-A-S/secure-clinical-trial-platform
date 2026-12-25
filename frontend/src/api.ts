export type Role = 'DOCTOR' | 'SPONSOR_ANALYST' | 'ADMIN'
export type Severity = 'NONE' | 'MILD' | 'MODERATE' | 'SEVERE'

export interface HealthResponse {
  status: string
  db: string
}

export interface LoginResponse {
  access_token: string
  token_type: string
  role: Role
}

export interface RegisterRequest {
  email: string
  password: string
  role: 'DOCTOR' | 'SPONSOR_ANALYST'
  site_id?: string
}

export interface SubmissionCreate {
  patient_identifier: string
  dosage_mg: number
  adverse_event: boolean
  severity: Severity
  notes: string
}

export interface SubmissionCreatedResponse {
  id: string
  subject_code: string
}

export interface DoctorSubmissionDetail {
  id: string
  subject_code: string
  dosage_mg: number
  adverse_event: boolean
  severity: Severity
  notes: string
  created_at: string
}

export interface SponsorSubmissionRow {
  id: string
  subject_code: string
  dosage_mg: number
  adverse_event: boolean
  severity: Severity
  created_at: string
}

const API_BASE = '/api'

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  })

  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const data = await res.json()
      if (typeof data.detail === 'string') {
        message = data.detail
      } else if (Array.isArray(data.detail) && data.detail[0]?.msg) {
        message = data.detail[0].msg
      }
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(message)
  }

  return res.json() as Promise<T>
}

export const api = {
  health: () => request<HealthResponse>('/health'),

  register: (body: RegisterRequest) =>
    request<{ id: string; role: Role }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (email: string, password: string) =>
    request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  createSubmission: (body: SubmissionCreate, token: string) =>
    request<SubmissionCreatedResponse>(
      '/submissions',
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),

  getSubmission: (submissionId: string, token: string) =>
    request<DoctorSubmissionDetail>(`/submissions/${encodeURIComponent(submissionId)}`, {}, token),

  getSponsorSubmissions: (token: string) =>
    request<SponsorSubmissionRow[]>('/sponsor/submissions', {}, token),
  
  getMySubmissions: (token: string) =>
    request<SponsorSubmissionRow[]>('/submissions', {}, token),

}