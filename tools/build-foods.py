"""Rebuild data/foods.json from USDA FoodData Central (FNDDS, public domain).

  python tools/build-foods.py            fetch, using DEMO_KEY (about 10 requests/hour)
  FDC_API_KEY=... python tools/...       fetch with your own free key from api.data.gov
  python tools/build-foods.py some/dir   use search responses already saved as *.json

Each food is [name, kcal, protein, carbs, fat (all per 100 g), [[portion, grams], ...]].
"""
import glob, json, os, sys, urllib.request

QUERIES = [
    "banana apple orange strawberries blueberries grapes pineapple mango pear peach watermelon avocado raspberries kiwi cherries plum raw",
    "chicken breast thigh wings beef steak ground pork chop bacon ham turkey sausage lamb salmon tuna shrimp cod tilapia egg boiled scrambled fried tofu",
    "milk whole skim almond oat soy cheese cheddar mozzarella cottage cream butter yogurt greek ice cream margarine half",
    "rice white brown cooked pasta spaghetti noodles bread wheat bagel tortilla oatmeal cereal quinoa pancakes waffle muffin croissant roll toast",
    "potato baked mashed fries sweet broccoli carrots green beans corn spinach peas cooked black chickpeas lentils hummus onions mushrooms cauliflower",
    "pizza hamburger cheeseburger sandwich burrito taco hot dog soup chili macaroni lasagna curry sushi salad nuggets quesadilla fried rice lo mein",
    "coffee latte tea cola soda beer wine vodka juice chips popcorn pretzels chocolate cookie brownie cake doughnut candy peanut butter almonds walnuts cashews",
    "sugar honey olive oil mayonnaise ketchup mustard ranch dressing salsa syrup jam jelly soy sauce gravy protein powder bar granola crackers hot sauce barbecue",
    # Plain staples the grouped searches above rank too low.
    "milk whole", "milk reduced fat", "egg whole boiled", "chicken breast baked", "butter stick",
    "cheese cheddar", "pasta cooked", "tortilla", "oatmeal cooked", "pizza cheese", "coffee brewed",
    "beer", "wine", "potato chips", "olive oil", "sugar white", "almonds", "peanut butter", "salmon baked",
]
KEY = os.environ.get("FDC_API_KEY", "DEMO_KEY")


def fetch(query):
    body = {"query": query, "dataType": ["Survey (FNDDS)"], "pageSize": 200, "pageNumber": 1}
    req = urllib.request.Request(
        "https://api.nal.usda.gov/fdc/v1/foods/search?api_key=" + KEY,
        data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def pages():
    if len(sys.argv) > 1:
        for path in sorted(glob.glob(os.path.join(sys.argv[1], "*.json"))):
            with open(path, encoding="utf-8") as f:
                yield json.load(f)
    else:
        for q in QUERIES:
            yield fetch(q)


def convert(food):
    n = {x["nutrientId"]: x.get("value") for x in food["foodNutrients"]}
    if n.get(1008) is None:
        return None
    portions = []
    for m in sorted(food.get("foodMeasures", []), key=lambda m: m.get("rank", 99)):
        text, grams = m.get("disseminationText", ""), m.get("gramWeight")
        if grams and text and "not specified" not in text.lower() and "guideline" not in text.lower():
            portions.append([text, grams])
    return [food["description"], n[1008], *(round(n.get(i) or 0, 1) for i in (1003, 1005, 1004)), portions[:6]]


out = {}
for page in pages():
    for food in page["foods"]:
        if food["description"].startswith("Baby Toddler"):
            continue
        row = convert(food)
        if row:
            out[row[0]] = row

target = os.path.join(os.path.dirname(__file__), "..", "data", "foods.json")
with open(target, "w", encoding="utf-8", newline="\n") as f:
    f.write("[\n" + ",\n".join(json.dumps(out[k], ensure_ascii=False, separators=(",", ":")) for k in sorted(out)) + "\n]\n")
print(len(out), "foods")
