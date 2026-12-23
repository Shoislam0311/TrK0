# Security

If you find a vulnerability, report it privately before publishing details. Good reports help protect people’s devices, local libraries, and third-party accounts.

## Report a concern

Send a concise report through GitHub’s private vulnerability reporting at **<https://github.com/Shoislam0311/TrK0/security/advisories/new>**, or email **[sho.islam0311@proton.me](mailto:sho.islam0311@proton.me)** if you cannot use GitHub.

Include the affected version or commit, a clear description, reproduction steps, impact, and a safe proof of concept where possible. Do not include credentials, access tokens, private keys, user data, or destructive payloads.

| `SUPPORTED LINE` | `TRIAGE` | `DISCLOSURE` |
| --- | --- | --- |
| The `main` branch and the latest published release. | Reports are assessed for impact, reproducibility, affected scope, and a viable mitigation. | Credible findings are acknowledged and resolved responsibly before public disclosure where practical. |

## Client security boundary

TrK0 is serverless. The app includes only public client configuration and must never ship private server credentials, signing keys, or provider secrets.

- **No hosted backend.** There is no TrK0 account system, relay, or server-side secret. If a report depends on a TrK0-operated endpoint, double-check whether the request is actually going to a third-party provider.
- **Direct sources.** Audio and metadata endpoints are compile-time HTTPS constants. There is no user-supplied URL fetching in the sources engine, and provider responses are bounded and strictly parsed.
- **Loopback relay.** The on-device range relay used for throttled lossless hosts binds `127.0.0.1` only, on an ephemeral port, with a random per-session token, and closes when playback ends. It must never be reachable from the LAN or the internet.
- **Local data.** Library data stays on the device. Optional integration tokens live in app storage and must never be written to logs, crash reports, or plaintext backups.
- **Dependencies and CI.** Secrets belong in GitHub Actions secrets or local app settings, never in the repository. Report any credential or signing material accidentally committed to the repository as a high-priority issue.
- **Updates.** Releases and update checks use GitHub Releases. Official builds do not include Google Play update flows, upstream Sentry reporting, or hidden analytics.

## Out of scope

The following are generally not security issues for TrK0 itself, though we still welcome reports if the app handles them unsafely:

- Third-party provider outages, rate limits, or changes to their public endpoints.
- Accounts or data you gave to an optional third-party integration (contact that provider).
- Vulnerabilities in upstream MissingCore/Music code that have not been adapted in a way that affects TrK0 — still report them to us if TrK0 inherits the issue.
- Missing hardening headers on third-party websites opened from in-app links.

## Safe harbor

We will not pursue legal action against researchers who report findings in good faith, avoid privacy violations and service disruption, and give us reasonable time to resolve the issue before disclosure.

---

`See also`

[README](./README.md) · [Support](./SUPPORT.md) · [Privacy](./PRIVACY.md) · [Terms](./TERMS.md) · [Security](./SECURITY.md) · [Contributing](./CONTRIBUTING.md) · [Code of Conduct](./CODE_OF_CONDUCT.md)
