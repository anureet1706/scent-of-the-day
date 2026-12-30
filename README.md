# Scent of the Day

A fragrance picker, shelf and wear journal. It uses plain browser JavaScript and can run on GitHub Pages or on the local Node.js server.

## Open on your phone

Open [Scent of the Day](https://anureet1706.github.io/scent-of-the-day/) in your browser. GitHub Pages publishes the static files from the root of `main`. Your wear log and settings are stored locally on each device. Transfer them from another address or browser with **Settings → Export JSON** and **Import backup**.

## Run locally

With Node.js 18 or later, open a terminal in the repository and run:

```sh
node server.mjs
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). No dependencies, build step or API key are required.

To open it on a phone connected to the same trusted Wi-Fi, set `HOST=0.0.0.0` for the server and open your computer's LAN address on port 4173. On Windows PowerShell, run `$env:HOST='0.0.0.0'; node server.mjs`. Stop the server when finished. Keep port 4173 off the public internet.

## Everyday use

- **Today** lets you choose an occasion or search by plan, notes, scent family, performance or similarity. Try “vanilla but not too sweet” or “summer beach vacation.” Remove a search chip to rerun the picks without that criterion. Tap a fragrance name or photo for details, **Not this one** to replace that pick, or **Wore today** to log it. The weather pill opens location search, device location and a one-tap reset to Sherwood Park.
- **Wear log** lets you select a fragrance and set the date, occasion, optional spray count (1–20), rating, compliments, context and notes before saving. The date defaults to today and can be changed to any past date when logging or editing. Each wear gets its own entry, including repeat wears of the same fragrance on the same day. Quick logging blocks a rapid second tap on the same vessel for three seconds. The log groups entries by date, newest first. Long notes can be expanded. Search labels the exact formats worn in the past 14 days as **Recently used**. A quick log offers **Undo** and **Add details**.
- **Insights** counts every wear for totals, most-worn fragrances and occasions. The **Compliments** section totals recorded compliments and groups them by fragrance. The calendar and streak count each worn date once. **Neglected shelf** offers **Details** and **Log wear** for each format. After three skips, a fragrance ranks lower when evaluating otherwise suitable picks. Use **Clear skip history** and **Undo clear** to reset that history during the current session.
- **Collection** shows physical vessels and unique fragrances. Filter by brand, kind, season or occasion, or sort by brand, name, size, last worn, community rating or my rating. Both rating sorts put unrated vessels last. Community ratings are published Parfumo scent scores out of ten. My rating uses your wear log for the exact vessel. The empty search screen can carry your text to **Describe your plans**. Tap a card for its dossier.

## Data and backups

`data/collection.json` is the bundled shelf. To load another shelf without changing files, choose **Import collection** in the app. A collection file is a JSON array with `id`, `house`, `name`, `kind`, `size_ml`, `seasons`, `occasions`, `longevity`, `notes`, `photo_url`, `status` and `want_full_bottle` fields. The app also accepts `projection`, `projection_score`, `scent_family`, `scent_rating` (verified community scent score out of ten), `profile_id`, `remaining_ml` and `note_layers` (`top`, `heart`, `base`). Only records marked `owned` enter the app. Unsupported fields are discarded on import.

Keep raw exports outside the repository. To replace the bundled file, save a curated JSON array containing just the shelf fields above and optional source citations. Preserve IDs when editing existing items so their wear history stays linked.

Fragrance metadata uses `unknown` where a source could not verify a field. Projection and longevity are separate properties. Ratings on fragrance databases reflect reported experience and can vary by application, skin and environment. The picker rates notes and weather when wearability tags are missing.

## Collection research handoff

The bundled inventory preserves the 133 rows from the supplied export, including separate formats of the same scent. The export had no ownership field, so the supplied shelf was marked `owned`. Each row preserves the original name, brand, format and volume. The UI displays an item explicitly labeled “Travel Spray” in its name under the travel-spray filter. Keep item IDs stable. Use `profile_id` to link verified copies of the same formula and concentration.

1. Check the exact concentration and flanker first. Leave an ambiguous rendition unverified until the bottle or sample can disambiguate it.
2. Prefer official brand pages for names, notes and product images. Use Parfumo and Fragrantica for community performance and wearability evidence. Preserve an exact page link and the supported fields in the row's `sources` array. Treat a named season or setting as a source's recommendation.
3. Record longevity, scent ratings and projection independently. Keep community scores on their original scale and identify the source. The app groups verified sillage below 6.3 as Soft, 6.3 to below 7.3 as Moderate and 7.3 and above as Strong for picking. The original sillage score remains in the dataset. Leave any unsupported field `unknown`.
4. Prefer the direct HTTPS image from the verified product or database page. Verify that it depicts the same edition. Work in small batches and commit the curated JSON and any progress changes here.

The review relies on official brand pages and Parfumo. Fragrantica blocked direct automated access to its fragrance listings, though an illustrated Fragrantica article also corroborated a bottle image. The local `data/research/` folder is ignored by Git. The curated file retains the evidence used by the app. When Parfumo reports a numeric sillage rating, the app favors the lower end of the rating scale for a low-projection request.

- `data/collection.json` contains the shelf, enrichment and source links. Row order follows the supplied inventory.
- [Collection research gaps](data/collection-unknowns.md) lists the unknown fields for every affected entry. Regenerate it with `node scripts/merge-research.mjs audit data/collection-unknowns.md`.
- `scripts/merge-research.mjs` merges a batch keyed by one-based inventory row number. Give each verified field a matching entry in `sources[].supports`. Omitted fields retain their current values, while an explicit `unknown` clears a field. If a record is the same fragrance in another format, use `{"same_as": 7}` with its verified profile in the same batch file. Run `node scripts/merge-research.mjs merge path/to/research.json 1 22` for a range.
- `data.js` defines validation, display names and backup state. `search-intent.js` parses instructions and maps the recorded notes and families to searchable accords. `picks.js` ranks candidates. `weather.js` handles Open-Meteo. `insights.js` computes wear summaries. `app.js` wires up the screens.
- After data edits, run `node scripts/check-picks.mjs`. It checks Office in cold and windy weather, a family dinner with a low-projection request, and a long flight in close quarters. It prints each pick and its rationale.
- Run `node scripts/check-search.mjs` to print the ten benchmark searches and verify negation, compound requests, weather overrides, chip removal, similarity and wear rotation.
- Run `node scripts/check-dec29.mjs` to print the 50-query release table. It checks intent chips, projection limits, similarity modifiers, fallback, and Soft-only shuffle.

**Research progress** · All 133 inventory entries reviewed, with source links on 123. Verified fields include 118 note profiles and 105 photo links. The field report records every gap.

## GitHub handoff

For future changes intended for GitHub, start from a fresh checkout of the repository. The initial workspace retains the original local commits. The GitHub connection recreated their file trees and commit messages on `main` with different commit IDs.

After changing a browser JavaScript module or the stylesheet, run `node scripts/build-release.mjs` and commit the generated changes with the source edits. The stylesheet URL changes when its contents change. `node scripts/build-release.mjs --check` verifies that the selected release matches the source. Keep earlier release directories available for cached pages.

The wear log, skips, forecast location and imported shelf are saved in localStorage for the browser profile and exact address you visit. They stay on that device until you transfer a **Settings → Export JSON** backup. **Import backup** replaces the current browser data. Wear dates follow the device calendar.

Settings records the date a backup download was started. It marks backups as due after 30 days and prompts for a first export once there is personal data to save. The JSON includes compliments, their context and the export date.

Open tabs at the same address sync changes to the wear log, settings and shelf. Every write reads the latest browser data. Browsers with Web Locks also serialize simultaneous writes. If you export a backup before the bundled shelf loads, the backup restores using the bundled shelf on the receiving device.

## Weather and recommendations

[Open-Meteo](https://open-meteo.com/) supplies the local daily low, high, weather code and maximum wind speed. Sherwood Park, Alberta, is the default. The app remembers your latest forecast location. When you use device location on HTTPS or localhost, [BigDataCloud](https://www.bigdatacloud.com/docs/free-api/free-reverse-geocode-to-city-api) resolves the coordinates to a named city or locality. City search works without device location permission.

Family, Office, Casual and weddings target up to moderate projection. Flight-only, religious, gym, interview, funeral, hospital and explicitly soft searches require verified Soft. Clubbing and an explicit request for strong projection select verified Strong unless a tighter setting applies. An ordinary quiet request such as “office safe” still prefers Soft and can show labeled Moderate choices. Flight plus dinner balances projection and longevity. Scent-only queries ignore the remembered occasion. Unrecognized text returns labeled fallback picks for the selected pill.

The search uses recorded note lists and scent families. It favors headline notes and explicit top and heart notes. For flat note lists it uses the recorded order as a prominence signal. “Without” and “avoid” exclude profiles containing those markers. “Not too sweet” weights the candidates toward less sweetness. Beach searches emphasize marine, salty and solar notes. Longevity requirements use a sourced 8/10 score, a stated minimum of eight hours, or a sourced long-lasting description. A score out of ten is a rating. Stated season or weather controls scoring and suppresses the separate weather sentence. Similarity compares shared notes and accords and removes the reference fragrance and its matching formats. The preceding 14 calendar dates, including today, demote recently worn profiles across all their formats.

Pick cards show projection and longevity. If the Soft pool runs short, Moderate alternatives are marked **Not recommended here** in the separate near-miss section. Note exclusions and similarity exclusions still apply. The similarity modifier “fresher” requires a fresh, citrus or aquatic profile within the moderate projection cap.

`picks.js` exposes the advisory engine as `recommend({ collection, selectedOccasion, instruction, weather, date, wears, skips, occasionIsExplicit, dismissed })`. Set `occasionIsExplicit` when the selected pill comes from the user’s saved choice. `dismissed` contains the IDs of removed chips. The function returns the context, ranked matches and separate near misses with reasons. Another recommendation provider can implement the same contract.

The hero artwork was generated with the built-in ImageGen tool. The brief was a wide editorial photo of an unbranded amber perfume bottle on wine velvet with warm side light and dark negative space.
