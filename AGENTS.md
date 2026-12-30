# Agent Instructions

Repository: **Rajasthan Police Marathon 2027 — Run for Her** (`React 19 + Vite` frontend, `Node.js` HTTP router + `MySQL/MariaDB InnoDB` backend).

## Source-of-Truth Docs
- [PRODUCT.md](PRODUCT.md): Users, scope, bilingual plain-language voice, and accessibility commitments.
- [DESIGN.md](DESIGN.md): Visual tokens, solid civic button rules, elevation, and anti-patterns.
- [GLOSSARY.md](GLOSSARY.md): Canonical domain terminology.
- [THREAT-MODEL.md](THREAT-MODEL.md): Security boundaries and invariants.

## Hard Constraints
1. **Do NOT alter database schema, tables, or columns** (`m_*`, `t_*`, or views) without explicit user approval. Existing production schemas are live.
2. **OTP security:** Never reintroduce demo/simulated OTP fallbacks or expose active OTP codes in API responses. All `otp_codes` verification mutations must remain scoped by `mobile` and `sent_at` (which stores the 16-digit numeric `generationId` `<ms><3-digit-random>`).
3. **Per-category race clocks:** `21k`, `10k`, `5k`, and `2k` clocks and leaderboards are independent. Clearing a single category records an explicit cleared state and must not fall back to the `all` clock.
4. **Language & copy:** Keep Hindi and English UI copy simple, clear, and human. Avoid stiff or AI-sounding bureaucratic phrasing.
5. **Shell (Windows):** Use PowerShell 5.1 syntax (`;` instead of `&&`, `Select-String` / `Get-ChildItem` for searching and listing contents instead of `rg` / `grep`, and `Remove-Item -Recurse -Force` for removing directories instead of `rm -rf`).

## Validation Checklist
Run after backend or frontend edits:
```powershell
npm test
npx oxlint --quiet
node --check server/apiRouter.js
npm run build
```
