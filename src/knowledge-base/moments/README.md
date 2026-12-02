# Calendar moments

Market files cover India, the US, the UK, the UAE and the EU. Use one JSON array per file. The events file contains sports, cultural and shopping events relevant to one or more markets.

- Give each entry a stable `id`, a `name`, relevant `categories`, a minimum `leadDays`, `riskNotes` and an official HTTPS `source`.
- Put confirmed dates in `date` as YYYY-MM-DD or documented fixed annual dates in `annual` as MM-DD. Use `dateRule` and a `confirmBy` month for announcements still pending. Pending dates stay out of suggestions.
- Use `markets` on event entries. Use `global` for events that apply to all markets.
- Mark sensitive topics in `riskTags`. Tragedy, war, religion, caste and protests are excluded before scoring.
- For protected events, supply a neutral `publicName` and list the names and marks in `protectedTerms`. The agent uses only the neutral description in suggestions and public copy. A reference link may identify the source event.
- Confirm dates directly with the organiser or government. If a date changes, update the existing ID so prior suggestions can still be found.
- Calendar files supply current data. The search source interface is available for a future provider.
