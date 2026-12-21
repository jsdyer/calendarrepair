# Calendar Repair

[Open Calendar Repair](https://coolcode.ca/calendarrepair/) · A local iCalendar workbench for inspecting imports, removing exact copies and correcting times on stand-alone events.

<!-- coolcode:guide -->
Try the Harbour walk example. Remove the second copy, then give Film club a Halifax time zone. A 19:30 start on January 14 becomes 23:30 UTC. Review the new start and end before saving a separate calendar and change report. All-day dates and recurring series keep their original times.
<!-- /coolcode:guide -->

## Before you import

Open a single UTF-8 ICS file, drop it in the file area or paste the whole calendar. Loading a new valid file replaces the preview. A failed import leaves the previous file clearly identified. Inspect dates, time zones, series entries and reminders before making changes. Use **Changed** to check the proposed edits, or undo individual changes. **Reset all** clears the edits. Search and filters affect the screen only.

**Save copy** downloads a separate ICS with every kept event. **Report** downloads JSON with the input filename and a list of actions, event numbers, titles and original timing fields, plus replacement times where relevant. Both downloads can contain private information. Keep your original. Import the copy into a separate empty test calendar first. Existing IDs are retained. Importing into a calendar that already has those IDs can update or duplicate entries depending on the application.

## Reviewing the copy

Select a count to clear the search and filter the original events, or select Changes for pending edits and removals. Review copy lists all kept entries even when a filter is active. It sorts by the proposed dates and times as written on each clock. Mixed time zones are not converted to a shared instant, and recurring entries are shown without expanding their occurrences. Select an entry to return to its numbered row. The saved file retains its original event order.

## Decisions and limits

- The parser handles one VCALENDAR at a time. It unfolds continuation lines and compares complete VEVENT blocks including reminders and extensions. An exact match is case- and order-sensitive. The first copy stays. Removing copies requires an explicit action. Restoring a copy also resets any shift on its first copy so the two cannot silently become different events.
- The title and start check flags possible matches under different identifiers. It never removes them. Records with differing versions under one UID are protected. The app does not expand recurring rules. Series, exclusions and exceptions retain their existing times. All-day dates remain dates. DTEND, when supplied for an all-day event, is the **first day outside** that event.
- **Shift by minutes** edits the written start and end values by the same amount. Use negative values to move earlier. The maximum shift is one week in either direction. For instance 00:45 minus 60 minutes becomes 23:45 on the previous date. UTC stays UTC. Floating times stay floating. A named zone stays named. A clock shift across daylight saving time may change the UTC offset. For named zones the app checks the old and new endpoints and rejects an adjustment that would change the elapsed interval.
- **Assign a zone** interprets a floating start and optional end as local wall times in a browser-supported IANA zone and stores explicit UTC instants. Check the browser’s time zone data against your intended dates. The app looks for skipped or repeated times by testing offsets sampled around the requested day. Unusual historical rules may require specialist review. Events using DURATION instead of an end time keep their duration on a shift and cannot be assigned a new zone.
- Bulk changes cover eligible events across the file, independent of search. Review the first 20 changes in the dialog and all affected events on the main page. If any selected conversion fails, the batch stays unchanged. Unrecognized zones, embedded time-zone definitions, contradictory fields, records with attendees or organizers, absolute alarm triggers and certain malformed events are protected from time edits. Scheduling messages other than PUBLISH are read-only.
- The copy preserves other components, property values and line folding outside the edits. Line endings become CRLF and edited lines fold at 75 UTF-8 bytes. A byte-order mark is omitted. The tool does not issue updates, revise SEQUENCE or DTSTAMP, resolve invitations or validate every property. It cannot infer which appointments you meant to keep or guarantee an import result.
- Format reference [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545.html), especially sections 3.1, 3.3.5, 3.6.1 and 3.8.4.4. The synthetic January 2027 example is embedded in the app.

## Privacy

Files, pasted text and edits are handled in this tab. The app does not write them to browser storage or send them to a server. The site’s standard navigation and aggregate visit count load independently of your data. Clear the file or reload to forget the working copy. Downloaded files remain wherever you saved them. Calendar links, attachments and alarms are preserved, so review your source before importing any file into a calendar client. This app never fetches event resources or sends invitations.

For a separate example try downloading an all-day reminder from [Return Ledger](https://coolcode.ca/returnledger/) and opening the file here. The two tools exchange no personal information automatically.

## Expand or customize

Edit [web/presets.mjs](web/presets.mjs) to change the local example, suggested zone list or resource limits. For example, append `'Asia/Kathmandu'` to `config.zones` to add a suggestion. Any browser-supported IANA name can also be entered directly. Default bounds are 5 MiB, 100,000 physical lines and 5,000 VEVENT entries, with 30 entries per page. Keep positive limits and test both sides of an altered limit. No credentials, runtime dependencies, scheduled refresh or external source files are required.

## Test and publish

Use Python 3.12+ and Node 24+. From the repository root run the following commands.

```sh
node --test tests/*.test.mjs
python3 -m unittest discover -s tests -v
python3 scripts/build.py
python3 -m pip install -r tests/browser-requirements.txt
python3 -m playwright install chromium
python3 tests/browser_smoke.py
python3 -m http.server 8000 --directory dist
```

Open http://localhost:8000/ to preview the static build. Browser tests run at the project subpath at phone and desktop widths. Set `CHROMIUM_PATH` to an existing Chromium executable if needed. The tests use only synthetic examples.

Commit source and tests together. The GitHub Pages workflow checks pull requests, tests the browser flow and deploys successful builds of `main` on push or manual dispatch. Keep Pages set to GitHub Actions. Generated `dist/` and screenshots stay out of git. After publication review the live calendar and both downloads. Update the CoolCode catalogue, README note and service registrations following the [tool lifecycle](https://github.com/jsdyer/jsdyer.github.io/blob/main/docs/tool-lifecycle.md).

By Jeffrey Dyer
