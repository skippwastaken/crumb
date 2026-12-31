# Crumb

An open source calorie tracker for your phone. Scan a barcode, search for a food, or quick add a number. No account, no ads, and your diary stays on your phone.

- **Scan** barcodes with the camera, from a photo, or by typing the number
- **Quick add** calories, with macros if you want them
- **Search** everyday foods offline (USDA) and packaged foods online (Open Food Facts)
- **Fix or add** a food once and it is remembered, barcode included
- **Goals** for calories, protein, carbs and fat; a weekly chart; a weight log
- **Copy** the previous day's meal; back up and restore everything as one file
- Opens offline once installed

## Put it on your iPhone

The camera only works on a secure (https) address, so the app needs to be hosted. GitHub Pages does this for free.

1. Sign in at [github.com](https://github.com) and create a new **public** repository called `crumb`.
2. Choose **uploading an existing file**, drag in everything inside this folder, and commit.
3. Go to **Settings > Pages**. Under **Branch** pick `main`, then **Save**.
4. After a minute or two the page shows your address, like `https://YOUR-NAME.github.io/crumb/`.
5. Open that address in **Safari** on your iPhone, tap **Share**, then **Add to Home Screen**.

Add it to the Home Screen before you start logging. The Home Screen app and the Safari page keep separate diaries.

The site is public, but it holds only the app. What you log is never uploaded.

## Your data

Everything is stored in the app on your phone. Deleting the app deletes the diary, so use **Settings > Save a backup** now and then. Searches and barcodes are sent to Open Food Facts to look foods up; nothing else leaves the phone.

## Change it

Plain HTML, CSS and JavaScript, with no build step.

| File | What it does |
|---|---|
| `js/app.js` | Diary, quick add, search, scan and settings screens |
| `js/progress.js` | Weekly chart and weight log |
| `js/scanner.js` | Camera and barcode reading |
| `js/foods.js` | Food lookups |
| `js/nutrition.js` | The math, with tests |
| `js/store.js` | Storage and backups |
| `sw.js` | Offline support. New files must be added to its list |

Run it on your computer with `python -m http.server 8123`, then open <http://localhost:8123>. Run the tests with `node --test test/*.mjs`. Rebuild the everyday foods with `python tools/build-foods.py`.

After you upload a change, the phone picks it up in the background and shows it the next time you open the app.

## Credits

- Packaged foods: [Open Food Facts](https://world.openfoodfacts.org), under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). Anyone can edit it, so check values against the label.
- Everyday foods: [USDA FoodData Central](https://fdc.nal.usda.gov) (FNDDS), public domain.
- Barcode reading: [zxing-wasm](https://github.com/Sec-ant/zxing-wasm), MIT.

Crumb is released under the [MIT license](LICENSE).
