# TicketToMail — Complaint Routing Assistant

[![tests](https://github.com/hggag/TicketToMail/actions/workflows/test.yml/badge.svg)](https://github.com/hggag/TicketToMail/actions/workflows/test.yml)
![Manifest V3](https://img.shields.io/badge/Chrome_Extension-Manifest_V3-4285F4?logo=googlechrome&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-Vanilla-F7DF1E?logo=javascript&logoColor=black)

A Chrome extension (Manifest V3) that turns a closed customer-complaint ticket into a ready-to-send Outlook e-mail: it reads the ticket and order data off the pages, decides **who** must receive the complaint (To / CC), picks the right Arabic e-mail template, and hands everything to Outlook.

> **About this repository:** a sanitized portfolio version of a tool used in production. Staff e-mails, distribution lists, branches, domains, field ids and page selectors are fictional placeholders, and no customer data is included. It must be configured (see [Configuration](#configuration)) before it can run against a real system.

## The problem

Escalating a complaint meant collecting data from the helpdesk, the saved resolution notes and the order-tracking site; working out the right recipients; building the e-mail by hand; and copying it all into Outlook. The correct recipients depend on many things at once: the branch, delivery vs. in-store, product quality vs. staff behavior, dark store vs. regular store, tax invoices, returns, and whether an order was even created. Manual routing led to wrong recipients, missed CCs and inconsistent wording.

## The solution

A floating **Generate Email** button on the helpdesk and order pages. The agent works through three short steps:

1. **Ticket page** — saves the ticket's structured fields (number, date, branch, category, responsibility, ...).
2. **Resolution tab** — reads the agent's resolution note and splits it into *review details* and *action taken*.
3. **Order page** — merges the order data, runs the routing engine, builds the e-mail, and opens an Outlook compose window.

On Outlook a small helper widget fills the subject and copies the **To**, **CC** and the formatted HTML body with one click each.

## Features

- **Rule-based routing engine** in three stages: primary destination → department escalation → order / return handling.
- Handles delivery, operations, quality, behavior, call-center, tax-invoice, return, dark-store and zero-order cases.
- **Tells the agent what to complete by hand.** An unknown branch or a missing accounting contact is reported with a warning instead of silently producing an empty To field.
- Three reusable Arabic HTML e-mail templates, picked automatically.
- **Resolution-note parser** that works whether the text is on the same line as its marker or on the lines after it.
- **HTML-escaped e-mail body:** text typed into a ticket can't inject markup into the message.
- Starter text for an empty resolution editor (also escaped).
- Draggable floating UI and a "clear data" button; temporary data lives in `chrome.storage.local` and is removed after use.

## How it works

```
Helpdesk ticket ──┐                      ┌── Branch routing
Resolution note ──┼─► merged ticket ─►   ├── Department escalation ─► To / CC / subject
Order page ───────┘   data object        └── Order / return handling
                            │
                            ▼
                  e-mail template (HTML)
                            │
                            ▼
              chrome.storage.local ─► Outlook compose ─► helper widget (copy To / CC / body)
```

## Tech stack

| Area | Tools |
|---|---|
| Platform | Chrome Extension, Manifest V3, content scripts |
| Language | Vanilla JavaScript (ES2020) |
| Browser APIs | `chrome.storage.local`, Clipboard API, DOM extraction |
| Patterns | Rules engine over boolean flags, `Set`-based merging, dependency injection of configuration |
| Testing | Node.js built-in test runner (`node:test`), GitHub Actions |

## Project structure

```
├── manifest.json            Extension configuration (Manifest V3, https hosts only)
├── content.js               Page access (DOM, storage, UI) — configured via APP_CONFIG
├── lib/
│   ├── helpers.js           Escaping, address cleaning, resolution-note parser, page detection
│   ├── routing.js           The routing engine (configuration is injected)
│   ├── routing-config.js    Sample branches, role mailboxes, fixed CCs, branch-name matcher
│   └── templates.js         E-mail templates and the resolution starter text
├── test/                    Unit and integration tests (no dependencies)
└── .github/workflows/       CI: runs the tests on every push
```

Everything that decides correctness (routing, parsing, templates) is in `lib/` with **no DOM or `chrome.*` dependency**, so it is tested in plain Node. `content.js` only reads the page and connects the pieces.

## Configuration

1. **`APP_CONFIG` in `content.js`** — domains of the helpdesk, order-tracking site and hosted ticketing backend; how each ticket field is found in the markup (`ticketPage`); URL fragments that tell the ticket tabs apart (`urlHints`); selectors and labels of the order page (`orderPage`).
2. **`lib/routing-config.js`** — your branches (`BRANCH_ROUTING_CONFIG`), role mailboxes (`ROLE_EMAILS`), mailboxes copied on every e-mail (`FIXED_CCS`) and `getStoreKey`, which maps a free-text branch name to a branch.
3. **`manifest.json`** — the same hosts as in `APP_CONFIG`. A test fails if they disagree.

## Install (developer mode)

1. Download or clone this repository.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the project folder.

## Run the tests

Requires Node.js 18+; nothing to install:

```bash
npm test
```

What is covered:

- **Routing engine:** each escalation path (delivery, operations, quality, behavior, call center, tax invoice, return, dark store, zero order), the warnings for incomplete routing, and **invariants checked over 1,000+ generated combinations** (no duplicate addresses, no address in both To and CC, fixed CCs always present, never an empty To without a warning).
- **Resolution-note parser:** both note layouts, multi-line text, quotes, missing sections, empty input.
- **E-mail templates:** template selection, content, line breaks, missing data, and **HTML-injection checks** on every field of every template.
- **Helpers:** escaping, address cleaning, responsibility classification, page detection.
- **`content.js` wiring:** runs the real scripts in a sandbox with a fake page and clicks through the three-step flow.
- **Repository hygiene:** the manifest is valid and matches the configured domains, hosts are https only, and no real e-mail addresses or non-placeholder URLs are committed. Set `FORBIDDEN_TERMS=term1,term2` locally to scan for specific words too.

## Notes

- Designed, tested and maintained by me from daily agent feedback. AI assistance was used for refactoring and code review.
- The sample branches, mailboxes and field ids are invented; the routing *logic* mirrors the production rules.

## Author

**Mohamed Hagag** — Front-End Developer moving into Software Testing / QA  
[GitHub](https://github.com/hggag) · [LinkedIn](#) <!-- add your LinkedIn URL -->

© 2026 Mohamed Hagag. Portfolio sample, all rights reserved.
