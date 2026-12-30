# Changelog

All notable changes to **FreshRoute** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.0] - 2026-12-30

### Added
- Open-source repository structure (`LICENSE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `.editorconfig`, `.gitattributes`, `.github/` CI workflow & issue/PR templates).
- Cross-platform `backend/pyproject.toml` and `scripts/setup.sh` / `scripts/run.sh` alongside Windows `setup.bat` / `run.bat`.
- Auth gate (`AuthGate.tsx`) with Supabase Auth + local fallback and 1-click Demo mode, plus login-free `/driver/:vehicleCode` mobile view.
- Strategy-synced A4 Driver Trip Sheet PDF generator (`pdf_export.py`) and 2-PDF-per-driver Telegram Bot API dispatch (`telegram_dispatch.py`).
- 3-agent shared-memory AI copilot (`Orchestrator`, `Inventory & Cold-Chain Manager`, `Fleet & Route Manager`), bilingual EN/HI/Hinglish routing, and Live Voice Agent (`Aoede` TTS + `faster-whisper` STT fallback).
- Q10 + chilling-injury shelf-life engine (`shelf_life.py`), OR-Tools PDP + pure-Python VRP fallback (`planner.py`), and 50-scenario fair benchmark runner (`benchmark.py`).
