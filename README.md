# Crumb

An open source calorie tracker for your phone. Scan a barcode, search for a food, or quick add a number. No account, no ads, and your diary stays on your phone.

- **Scan** barcodes with the camera, from a photo, or by typing the number
- **Quick add** calories, with macros if you want them
- **429,000 US products** by barcode, drinks included, plus everything in Open Food Facts
- **Estimates** (optional): calories from up to six pictures of a meal or a description like "Big Mac, medium fries", or a food filled in from its label. Needs your own Claude API key
- **Search** 5,300 everyday foods offline (USDA) and packaged foods online (Open Food Facts)
- **Fix or add** a food once and it is remembered, barcode included
- **Goals** for calories, protein, carbs and fat; a weekly chart; a weight log
- **Copy** the previous day's meal; back up and restore everything as one file
- Opens offline once installed

## Put it on your iPhone

The camera only works on a secure (https) address, so the app needs to be hosted. GitHub Pages does this for free.

1. Sign in at [github.com](https://github.com), open this repository and press **Fork**.
2. In your fork, go to **Settings > Pages**. Under **Branch** pick `main`, then **Save**.
3. After a minute or two the page shows your address, like `https://YOUR-NAME.github.io/crumb/`.
4. Open that address in **Safari** on your iPhone, tap **Share**, then **Add to Home Screen**.

Add it to the Home Screen before you start logging. The Home Screen app and the Safari page keep separate diaries.

The site is public, but it holds only the app. What you log is never uploaded.

## Your data

Everything is stored in the app on your phone. Deleting the app deletes the diary, so use **Settings > Save a backup** now and then. Search words, and barcodes that are not in the US list, are sent to Open Food Facts to look foods up. Nothing else leaves the phone unless you turn on estimates.

## Estimates with Claude

Off until you add a key. Create one in the [Claude Console](https://platform.claude.com/keys/api-keys) with its scope set to a single workspace, add some credit, and paste the key into **Settings** in the app. Anthropic bills you directly, up to a few cents per estimate.

The key is stored only on your phone and is left out of backups. Set a monthly spend limit in the Console, and never put a key in this repository. Photos are shrunk and stripped of their location first. They and your descriptions go straight to Anthropic, which keeps API data for up to 30 days.

A photo cannot show oil, sugar or what is underneath, so treat the number as a rough guess. Weighing the food first helps: zero the scale with the empty plate on it, then type the food's weight before you take the photo. Several photos of one meal go in one estimate, such as each dish, or the same plate from another angle; each extra photo adds about a cent. You can change every amount before it is saved. If Claude Opus 5.6 declines, the request is set to retry on another Claude model.

## Change it

Plain HTML, CSS and JavaScript, with no build step.

| File | What it does |
|---|---|
| `js/app.js` | Diary, quick add, search, scan and settings screens |
| `js/progress.js` | Weekly chart and weight log |
| `js/scanner.js` | Camera and barcode reading |
| `js/foods.js` | Food lookups |
| `js/photo.js` | Estimates from photos and descriptions, through the Claude API |
| `js/nutrition.js` | The math, with tests |
| `js/store.js` | Storage and backups |
| `data/upc/` | US products by barcode, in 1000 small files so a scan loads one |
| `sw.js` | Offline support. New files must be added to its list |

Run it on your computer with `python -m http.server 8123`, then open <http://localhost:8123>. Run the tests with `node --test test/*.mjs`. To refresh the food lists, follow the notes at the top of `tools/build-foods.py` and `tools/build-barcodes.py`.

After you upload a change, the phone picks it up in the background and shows it the next time you open the app.

## Credits

- Packaged foods: [Open Food Facts](https://world.openfoodfacts.org), under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). Anyone can edit it, so check values against the label.
- US products and everyday foods: [USDA FoodData Central](https://fdc.nal.usda.gov) (Branded Foods and FNDDS), public domain.
- Barcode reading: [zxing-wasm](https://github.com/Sec-ant/zxing-wasm), MIT.
- Estimates: [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript), bundled in `vendor/` with its [license](vendor/anthropic-sdk-LICENSE.txt).

Crumb is released under the [MIT license](LICENSE).
