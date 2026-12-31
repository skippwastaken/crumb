"""Rebuild data/foods.json, the everyday foods, from USDA FoodData Central (FNDDS, public domain).

  python tools/build-foods.py FoodData_Central_survey_food_json_2024-10-31.zip

Get the zip ("Survey foods", JSON) from https://fdc.nal.usda.gov/download-datasets
Each food is [name, kcal, protein, carbs, fat (all per 100 g), [[portion, grams], ...]].
"""
import json, os, re, sys, zipfile

with zipfile.ZipFile(sys.argv[1]) as z, z.open(z.infolist()[0]) as f:
    foods = json.loads(f.read())["SurveyFoods"]

out = {}
for food in foods:
    n = {x["nutrient"]["id"]: x.get("amount") for x in food["foodNutrients"] if "nutrient" in x}
    if n.get(1008) is None or food["description"].startswith("Baby Toddler"):
        continue
    portions = []
    for p in sorted(food.get("foodPortions", []), key=lambda p: p.get("sequenceNumber", 99)):
        text, grams = p.get("portionDescription", ""), round(p.get("gramWeight") or 0, 1)
        if grams and text and not re.search("not specified|guideline", text, re.I):
            portions.append([text, int(grams) if grams == int(grams) else grams])
    # "NFS" is survey jargon for the ordinary version of a food.
    name = re.sub(r",? NFS\b", "", food["description"]).strip()
    row = [name, round(n[1008]), *(round(n.get(i) or 0, 1) for i in (1003, 1005, 1004)), portions[:6]]
    if name not in out or "NFS" in food["description"]:
        out[name] = row

target = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "foods.json")
with open(target, "w", encoding="utf-8", newline="\n") as f:
    f.write("[\n" + ",\n".join(json.dumps(out[k], ensure_ascii=False, separators=(",", ":")) for k in sorted(out)) + "\n]\n")
print(len(out), "foods")
