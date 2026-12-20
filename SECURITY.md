# Security policy

Ragavan is a single-user personal application. Use a dedicated strong password,
HTTPS, an exact trusted APP_ORIGIN, restricted DATA_DIR and a single Node process.
Do not put keys, password, tokens, database files or data exports in GitHub issues,
client builds or repository variables.

Report suspected vulnerabilities privately using GitHub's private vulnerability
reporting if enabled, or contact the repository owner privately. Include affected
version, reproducible steps with synthetic data and impact; do not include secrets
or real personal records. Avoid testing against the public production deployment
without the owner's permission.

Security boundary: GitHub Pages origins are shared across all Pages projects on
that account. Keep every project served from the trusted origin trustworthy;
for stronger cross-project isolation use a dedicated frontend origin. Server-side
bearer authentication, not CORS alone, protects private data. Session tokens are
memory-only; browser refresh requires fresh login for cross-origin clients.
Rate limits are process-local and should be supplemented by ingress limits.
Ragavan does not currently provide multi-user isolation, distributed sessions,
at-rest encryption, a hardware-backed secret store or guaranteed offline alarms.
