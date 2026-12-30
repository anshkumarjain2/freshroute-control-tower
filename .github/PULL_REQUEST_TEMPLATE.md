## Summary

<!-- Describe what this PR changes and why. -->

## Type of Change

- [ ] Bug fix (non-breaking change)
- [ ] New feature (non-breaking change)
- [ ] Documentation / open-source maintenance
- [ ] Breaking change (explain migration impact below)

## Verification

- [ ] `PYTHONPATH=backend python -m pytest backend/tests -v` passes
- [ ] `cd frontend && npm run build` passes (`tsc && vite build`)
- [ ] Verified no secrets, `.env` files, or private chat IDs/tokens are included
- [ ] Preserved deterministic Python math (zero LLM math) and approval-gated re-planning
