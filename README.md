# Scent of the Day

A private fragrance picker, shelf and wear journal. It uses plain browser JavaScript and a small Node.js static server.

## Run locally

With Node.js 18 or later, open a terminal in the repository and run:

```sh
node server.mjs
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). No dependencies, build step or API key are required.

To open it on a phone connected to the same trusted Wi-Fi, set `HOST=0.0.0.0` for the server and open your computer's LAN address on port 4173. On Windows PowerShell, run `$env:HOST='0.0.0.0'; node server.mjs`. Stop the server when finished. Keep port 4173 off the public internet.

## Everyday use

- **Today** lets you choose an occasion or describe your plans. You can shuffle for up to three different fragrances and tap **Wore today** to log one immediately. Tap again to edit the entry.
- **Wear log** lets you search the shelf, add a wear, and edit its date, occasion, rating and note. An individual item can have one log entry per calendar day.
- **Insights** shows your most-worn fragrances, those last worn at least 60 days ago, the fragrances you have never logged, occasion totals and a four-week calendar. The current streak can continue from yesterday until you log today.
- **Collection** supports search across names, houses and notes, plus house, format, season and occasion filters.

## Data and backups

`data/collection.json` is the bundled shelf. To load another shelf without changing files, choose **Import collection** in the app. A collection file is a JSON array with `id`, `house`, `name`, `kind`, `size_ml`, `seasons`, `occasions`, `longevity`, `notes`, `photo_url`, `status` and `want_full_bottle` fields. The app also accepts `projection`, `scent_family` and `profile_id`. Only records marked `owned` enter the app. Unsupported fields are discarded on import.

Keep raw exports outside the repository. To replace the bundled file, save a curated JSON array containing just the shelf fields above and optional source citations. Preserve IDs when editing existing items so their wear history stays linked.

Fragrance metadata uses `unknown` where a source could not verify a field. Projection and longevity are separate properties. Ratings on fragrance databases reflect reported experience and can vary by application, skin and environment. The picker rates notes and weather when wearability tags are missing.

The wear log, city and imported shelf are saved in localStorage for the browser profile and exact address you visit. They stay on that device until you transfer a **Settings → Export JSON** backup. **Import backup** replaces the current browser data. Wear dates follow the device calendar.

## Weather and recommendations

[Open-Meteo](https://open-meteo.com/) supplies the local daily low, high, weather code and maximum wind speed. Sherwood Park, Alberta, is the default. Use the forecast button to search for another city. Picks still work with seasonal and occasion cues if weather is unavailable.

`picks.js` exposes the advisory engine as `recommend({ collection, selectedOccasion, instruction, weather, date, wears })`. It returns the interpreted context and ranked fragrances with a one-line reason. Another recommendation provider can implement the same contract.

The hero artwork was generated with the built-in ImageGen tool. The brief was a wide editorial photo of an unbranded amber perfume bottle on wine velvet with warm side light and dark negative space.
