# Security Policy

## Supported versions

Only the latest version on the `main` branch is supported. Fixes are not backported.

## Reporting a vulnerability

Please report security issues privately, not in public issues or pull requests.

Use GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**.

Include, where possible:

- A description of the issue and its impact.
- Steps to reproduce, or a proof of concept.
- The affected file, version, or commit.

You can expect an acknowledgement within a few days. We will keep you informed while the issue is investigated and fixed, and will credit you in the release notes if you wish.

## Scope and notes

- Chess runs in the browser and, with the optional Cloudflare Worker, on your own Cloudflare account. Keys and tokens belong in Cloudflare secrets or the ignored `.dev.vars` file, never in the repository.
- Do not include real API keys, tokens, or personal data in a report.
