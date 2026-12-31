# taczhed tools

Static tools on GitHub Pages. User files are processed only on the user's device.

## Language

Write code, comments, test names, documentation and commit messages in English.
The user interface stays in Polish. Talk to the user in Polish.

## Priorities

1. Security and privacy
2. Up-to-date packages
3. Convenience and speed of work

## Build our own first

Before proposing a library, find out whether we can do without it:

1. Build a small prototype with browser APIs and our own code, outside `src/`.
2. Measure it on realistic data, including data that was not used for tuning.
3. Only when the prototype falls short, propose an existing library. Show the prototype's results next to it
   and say what the library gives and what it costs.

Our own is not always better: do not hand-write cryptography or parsers for untrusted formats
when the browser or a proven library has them.

## Before adding a package

- Check who publishes it, its dependencies, install scripts, provenance attestation, known vulnerabilities
  and latest release date. Star counts are not evidence.
- Search the published code for network access (`fetch`, `WebSocket`, `sendBeacon`, CDN addresses)
  and dynamic code (`eval`, `new Function`).
- Do not add a package that requires loosening the CSP.
- Adding a package needs the user's approval.

## Keeping packages current

- When working on dependencies, run `npm outdated` and `npm audit`, and report what is behind.
- Apply security fixes right away. Let other releases age at least 7 days,
  because hijacked packages are usually caught in the first few days.
- Pin packages that ship to the user's browser to an exact version, and review the changes before updating.
- Commit `package-lock.json`. Use `npm ci` in CI.

## Privacy of the tools

- No connections to other servers: no CDN, analytics or remote fonts.
- Every page, the home page included, has the strictest possible CSP in `<meta>`.
- Pages on the same origin share browser storage, so store as little as possible and let the user delete it.
- After changing a tool, check in a browser that processing a file sends no data.
