# Security Policy

## Supported Versions

Security updates are applied to the latest `main` branch.

## Reporting a Vulnerability

If you discover a security vulnerability in FreshRoute, **please do not open a public GitHub issue with exploit details**.

Instead, please report it privately using GitHub's **Private Vulnerability Reporting** (Security Advisories) on the repository, or contact the maintainers directly through GitHub.

Please include:
- A description of the vulnerability and its potential impact
- Steps to reproduce or a minimal proof of concept
- Any suggested remediation if known

We aim to acknowledge reports within **72 hours** and provide a fix or mitigation plan as quickly as possible.

## Security Best Practices for Contributors & Self-Hosters

- **Never commit secrets:** Keep `.env`, `backend/.env`, and `frontend/.env.local` untracked.
- **Server-side keys only:** Keep `GEMINI_API_KEY`, `GEMINI_4_API_KEY`, `TELEGRAM_BOT_TOKEN`, `DATABASE_URL`, and any Supabase `service_role` keys strictly on the backend.
- **Frontend keys:** Only public client keys (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, referrer-restricted `VITE_GOOGLE_MAPS_API_KEY`) belong in `frontend/.env.local`.
- **Prompt injection guard:** Database-sourced text sent to LLM agents is wrapped in `<db_data>...</db_data>` tags and plan changes remain gated behind explicit dispatcher approval.
