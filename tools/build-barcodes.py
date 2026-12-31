"""Rebuild data/upc/, US packaged foods and drinks by barcode, from USDA FoodData Central (public domain).

  python tools/build-barcodes.py FoodData_Central_branded_food_json_2026-10-29.zip

Get the zip ("Branded foods", JSON) from https://fdc.nal.usda.gov/download-datasets
It is read without unpacking (it holds about 3 GB) and takes about a minute.

Products are split over 1000 small files by the three digits before the check digit, so
a scan downloads only one of them. Each file maps a barcode to
[name, brand, kcal, protein, carbs, fat, serving size, 1 if ml else 0, serving text],
with the nutrition for one serving, as printed on the label.
"""
import collections, json, os, re, sys, zipfile

SMALL = {"and", "with", "of", "in", "the", "for", "a", "an", "or", "to", "on", "from"}
KEEP = {"BBQ", "USDA", "XL", "II", "BLT"}
stats = collections.Counter()


def check_digit(body):
    return str(-sum(int(d) * (1 if i % 2 else 3) for i, d in enumerate(reversed(body))) % 10)


def valid(code):
    return check_digit(code[:-1]) == code[-1]


def expand_upce(c):
    d, last = c[1:7], c[6]
    if last in "012":
        body = d[:2] + last + "0000" + d[2:5]
    elif last == "3":
        body = d[:3] + "00000" + d[3:5]
    elif last == "4":
        body = d[:4] + "00000" + d[4]
    else:
        body = d[:5] + "0000" + last
    return "00" + body + c[7]


def codes(raw):
    """The forms the scanner may report for this barcode, and whether the match is certain."""
    if not raw.isdigit():
        return [], True
    if len(raw) == 14:
        if raw[0] == "0":
            return ([raw[1:]] if valid(raw) else []), True
        # A case of the product: same item number, different first and last digit.
        return [raw[1:13] + check_digit(raw[1:13])], False
    if len(raw) in (12, 13):
        return ([raw.zfill(13)] if valid(raw) else []), True
    if len(raw) in (10, 11):  # listed without its check digit
        return [(raw + check_digit(raw)).zfill(13)], False
    if len(raw) == 8:
        found = [raw] if valid(raw) else []
        if raw[0] == "0" and valid(expand_upce(raw)):
            found.append(expand_upce(raw))
        return found, True
    return [], True


def tidy(text):
    text = re.sub(r"\s+", " ", text or "").strip(" ,")
    if text.upper() == text:
        def word(m):
            w = m.group()
            if w in KEEP:
                return w
            return w.lower() if w.lower() in SMALL and m.start() else w[0] + w[1:].lower()
        text = re.sub(r"[^\W\d_][^\W\d_]*(?:['’][^\W\d_]+)?", word, text)
    return text


def tidy_name(text):
    """Drops the repeats USDA appends: 'Watermelon Lemonade, Watermelon' -> 'Watermelon Lemonade'."""
    kept, seen = [], set()
    for part in tidy(text).split(", "):
        w = set(re.findall(r"\w+", part.lower()))
        if not kept or w - seen:
            kept.append(part)
            seen |= w
    return ", ".join(kept)[:90]


def number(v, digits=1):
    if v is None:
        return None
    v = round(v, digits)
    return int(v) if v == int(v) else v


def nutrition(food, size):
    """Per serving. The label's own number wins unless it contradicts the per-100 value."""
    per100 = {x["nutrient"]["id"]: x.get("amount") for x in food.get("foodNutrients", []) if "nutrient" in x}
    label = food.get("labelNutrients") or {}
    out = []
    for nid, key, slack in ((1008, "calories", 8), (1003, "protein", 1), (1005, "carbohydrates", 1), (1004, "fat", 1)):
        printed = (label.get(key) or {}).get("value")
        computed = per100.get(nid)
        computed = None if computed is None else computed * size / 100
        if printed is not None and computed is not None and abs(printed - computed) > max(slack, 0.1 * computed):
            stats[key + " label ignored"] += 1
            printed = None
        value = printed if printed is not None else computed
        if nid == 1008 and value is not None and food.get("marketCountry") != "New Zealand":
            # US labels round calories to 5, or to 10 above 50; USDA often holds 138 for a printed 140.
            step = 5 if value <= 50 else 10
            value = step * round(value / step)
        out.append(None if value is None or value < 0 else number(value, 0 if nid == 1008 else 1))
    return out


def rows(path):
    decode = json.JSONDecoder().raw_decode
    with zipfile.ZipFile(path) as z, z.open(z.infolist()[0]) as f:
        for line in f:
            if line.startswith(b'{"foodClass"'):
                yield decode(line.decode("utf-8"))[0]


best = {}
for food in rows(sys.argv[1]):
    stats["read"] += 1
    size = food.get("servingSize") or 0
    found, certain = codes(food.get("gtinUpc") or "")
    if not found or size < 0.001:
        stats["skipped, unusable barcode or serving"] += 1
        continue
    kcal, protein, carbs, fat = nutrition(food, size)
    if kcal is not None and size >= 10 and kcal / size > 9.5:  # more than pure fat
        stats["skipped, impossible calories"] += 1
        continue
    household = tidy(food.get("householdServingFullText"))
    household = re.sub(r"\bOza\b", "fl oz", re.sub(r"\bOnz\b", "oz", household, flags=re.I), flags=re.I)[:40]
    row = [tidy_name(food["description"]), tidy(food.get("brandName") or food.get("brandOwner"))[:40],
           kcal, protein, carbs, fat, number(size, 1 if size >= 1 else 3), int(food.get("servingSizeUnit") in ("ml", "MLT")), household]
    rank = (certain, kcal is not None, food["fdcId"])
    for code in found:
        if code not in best or rank > best[code][0]:
            best[code] = (rank, row)

folder = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "upc")
os.makedirs(folder, exist_ok=True)
shards = {f"{i:03d}": {} for i in range(1000)}
for code in sorted(best):
    shards[code[-4:-1]][code] = best[code][1]
for name, items in shards.items():
    with open(os.path.join(folder, name + ".json"), "w", encoding="utf-8", newline="\n") as f:
        f.write("{" + ",\n".join(f'"{c}":' + json.dumps(r, ensure_ascii=False, separators=(",", ":")) for c, r in items.items()) + "}\n")
stats["barcodes written"] = len(best)
for k, v in stats.items():
    print(f"{v:>8}  {k}")
