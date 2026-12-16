# Security policy

## Report a vulnerability

Report it privately through GitHub: open [Report a vulnerability](https://github.com/jiaweing/ground/security/advisories/new) on this repository. Do not open a public issue, pull request or discussion for it.

Include:

- What is affected: the app (desktop, web or Android), the CLI, the local service, sync or pairing, or the docs site.
- The version (Settings > General in the desktop app, or `ground --version`) and your operating system.
- Steps or a small proof of concept that show the problem.
- What an attacker gains: for example reading notes, writing files outside the notes folder, or running code.

You get a reply in the advisory within 7 days. Once a fix is released, the advisory is published with credit to you, unless you ask to stay anonymous. Please wait for the fix before you disclose the issue anywhere else.

## Supported versions

Fixes go into the latest release only. The desktop app updates itself; the CLI and Android app need the new release from [Releases](https://github.com/jiaweing/ground/releases/latest).

## In scope

- The desktop, web and Android apps, the CLI and the local service in this repository.
- Notion import and Markdown parsing of files you did not write.
- Device pairing and sync between your devices.
- Model downloads and the local AI server the app starts.
- The release pipeline and the signed update feed.

## Out of scope

- Someone who already controls your computer or your account on it. Ground keeps your notes as plain files in a folder you choose and does not encrypt them at rest.
- What an AI provider you connect yourself does with the text you send it.
- Reports from automated scanners without a way to exploit them.
