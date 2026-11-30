# The Weekes Effect

A browser-based dashboard for the HTML saved from Roll20's Chat Archive. It compares raw dice averages by die size and breaks down D20 attacks, saving throws, ability checks and initiative. It also compares sheet bonuses and daily D20 averages. The archive is read locally. The site has no dependencies, backend or tracking.

## Import a campaign

1. In the Roll20 campaign's Chat Archive, select **Show on One Page**.
2. Save the page as HTML using your browser.
3. Open the dashboard and choose or drop the saved HTML. A new import replaces the previous scoreboard, so use the latest full archive after each session.

The importer supports embedded Roll20 roll data and the D&D 5e sheet templates used by this campaign. Other rolls with structured dice still appear in the raw averages. Use **Clear local data** to reset this browser.

## GitHub Pages

In the repository's **Settings → Pages**, set the source to **Deploy from a branch** and select **main** and **/(root)**. The project site is served at `https://saywhat36.github.io/weekes-effect/`.

To share a scoreboard, import a campaign, choose **Export scoreboard**, and add the resulting `stats.json` beside `index.html`. The published file contains player display names, aggregated dice counts, and daily D20 summaries. It is public on GitHub Pages. Keep the original chat archive on your device.

## Local preview

From this directory, run `python3 -m http.server 8000 --bind 127.0.0.1` and open `http://127.0.0.1:8000/`. Serving over HTTP enables JavaScript modules and the statistics worker.

The initial dashboard displays fictional dice rolls until an archive is imported or a published scoreboard is available.
