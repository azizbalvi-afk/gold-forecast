# Raporlarım (formerly تقاريري): weekly reports app

A phone web app (PWA) under `/reports/` that shows the user's weekly research reports.
Live at `https://azizbalvi-afk.github.io/gold-forecast/reports/`.

The reports are stored in the database of the user's private Claude page
**"قفل تقاريري"** (artifact slug `11f9aec0-7499-4634-ad88-66a53f0d305e`):

- `series/<seriesId>`: one document per weekly report type (a category in the app).
- `reports/<reportId>`: one document per weekly report.
- `config/lock`: optional. If the user sets a password on that page, the app data is encrypted.

`reports/data.json` in this repo is generated from that database. Never edit it by hand.

## How a weekly task adds its report

1. If its series doesn't exist yet, write `series/<seriesId>`:
   `{"id","name","short","desc","color":"#rrggbb","day":"Her pazartesi","order":N}`
2. Write the report as `reports/<seriesId>-<YYYY-MM-DD>` (week end date, Istanbul) with `db_write_files` (op `set`):

```json
{
  "id": "transplant-2026-12-21",
  "series": "transplant",
  "title": "Short headline for the week, in Turkish",
  "weekStart": "2026-12-14",
  "weekEnd": "2026-12-21",
  "published": "2026-12-21T01:50:00Z",
  "highlights": ["takeaway 1", "takeaway 2", "takeaway 3"],
  "sections": [
    {"title": "Section title", "items": [
      {"title": "", "summary": "", "evidence": "Güçlü|Orta|Zayıf|Sadece iddia",
       "relevance": "", "url": "https://...", "source": "Journal / site", "date": "YYYY-MM-DD", "update": false}
    ]},
    {"title": "Empty section", "items": []}
  ],
  "note": "Bu rapor yalnızca bilgilendirme amaçlıdır, tıbbi tavsiye değildir.",
  "docUrl": "https://docs.google.com/... (optional, full version)"
}
```

The app interface is in Turkish, and reports are written in Turkish: evidence ratings are
`Güçlü` / `Orta` / `Zayıf` / `Sadece iddia`, and an empty section can carry `"note"` (e.g. "Bu hafta yeni bir gelişme yok").
Series documents (`name`, `short`, `desc`, `day`) are in Turkish too. Optional `"lang": "ar"` shows one report's text right to left.

3. Publish:
   - `db_list` collection `series` with `as_file: true` → file A
   - `db_list` collection `reports` with `as_file: true` → file B (follow `nextCursor` if any, concatenate)
   - `db_get` path `config/lock` with `as_file: true` → file C (if it doesn't exist, skip C). Never print its contents.
   - `bash reports/tools/publish.sh A B [C]`

The script builds `reports/data.json` (encrypted when a lock exists), commits only that file and pushes.
