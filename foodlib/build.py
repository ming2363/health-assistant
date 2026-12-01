"""把 raw/ 下各国公开食物成分数据统一整理成 foods.jsonl。

运行（需要 openpyxl 与 opencc-python-reimplemented，用独立虚拟环境即可）：
    python -I build.py raw foods.jsonl

输出每行一个 JSON，字段见 README.md「统一字段」。只做格式统一，不改数值。
"""
import csv
import io
import json
import zipfile
import re
import sys
from pathlib import Path

import openpyxl
from opencc import OpenCC

t2s = OpenCC("t2s").convert
RAW = Path(sys.argv[1])
OUT = Path(sys.argv[2])


def num(v):
    """把各表里的数值文本转成数字：Tr/微量 记 0，-、—、空 记 None，去掉括号（推算值）。"""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(",", "")
    if s in ("", "-", "—", "–", "*", "N", "NA", "n/a"):
        return None
    if s.lower() in ("tr", "trace", "(tr)"):
        return 0.0
    s = s.strip("()（）")
    try:
        return float(s)
    except ValueError:
        m = re.match(r"^-?\d+(\.\d+)?", s)
        return float(m.group(0)) if m else None


def zcsv(zip_path, name, encoding="utf-8"):
    """直接从压缩包里按文件名读取 CSV，原始数据只保留压缩包。"""
    z = zipfile.ZipFile(RAW / zip_path)
    member = next((m for m in z.namelist() if m.rsplit("/", 1)[-1] == name), None)
    return None if member is None else io.TextIOWrapper(z.open(member), encoding=encoding)


def r1(v):
    return None if v is None else round(v, 1)


def record(source, code, name, *, nameZh=None, nameEn=None, aliases=(), category=None, kind="food",
           kcal=None, protein=None, fat=None, carb=None, fiber=None, sodium=None, ediblePct=None, portions=(), recipe=None):
    if kcal is None or protein is None or fat is None or carb is None:
        return None  # 四项核心营养缺任何一项就不收录
    if not (0 <= kcal <= 900) or min(protein, fat, carb) < 0:
        return None
    return {
        "id": f"{source}:{code}",
        "source": source,
        "code": str(code),
        "name": name.strip(),
        "nameZh": nameZh.strip() if nameZh else None,
        "nameEn": nameEn.strip() if nameEn else None,
        "aliases": [a for a in dict.fromkeys(a.strip() for a in aliases if a and a.strip())],
        "category": category,
        "kind": kind,
        "kcal": round(kcal),
        "protein": r1(protein),
        "fat": r1(fat),
        "carb": r1(carb),
        "fiber": r1(fiber),
        "sodium": r1(sodium),
        "ediblePct": r1(ediblePct),
        "portions": [p for p in portions if p["grams"] > 0][:8],
        **({"recipe": recipe} if recipe else {}),
    }


# ---------- 中国食物成分表标准版第 6 版 ----------
def cn_fct6():
    with open(RAW / "cn_fct6/food_composition_full.csv", encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            yield record("cn_fct6", r["foodCode"], r["foodName"], nameZh=r["foodName"], nameEn=r["englishName"] or None,
                         category=r["category"], kcal=num(r["energyKCal"]), protein=num(r["protein"]), fat=num(r["fat"]),
                         carb=num(r["CHO"]), fiber=num(r["dietaryFiber"]), sodium=num(r["Na"]), ediblePct=num(r["edible"]))


# ---------- 台湾食品营养成分资料库 ----------
def tw_fda():
    foods = {}
    with zcsv("tw_fda/tw_fda_20.zip", "20_2.csv", "utf-8-sig") as f:
        for r in csv.DictReader(f):
            d = foods.setdefault(r["整合編號"], {"meta": r, "n": {}})
            d["n"][r["分析項"]] = num(r["每100克含量"])
    for code, d in foods.items():
        m, n = d["meta"], d["n"]
        name = t2s(m["樣品名稱"])
        alias = [t2s(a) for a in re.split(r"[,，、;；]", m["俗名"] or "")]
        waste = num(m["廢棄率"])
        yield record("tw_fda", code, name, nameZh=name, nameEn=(m["樣品英文名稱"] or "").split(";")[0] or None, aliases=alias,
                     category=t2s(m["食品分類"]), kind="dish" if m["食品分類"] == "加工調理食品及其他類" else "food",
                     kcal=n.get("修正熱量") if n.get("修正熱量") is not None else n.get("熱量"),
                     protein=n.get("粗蛋白"), fat=n.get("粗脂肪"), carb=n.get("總碳水化合物"), fiber=n.get("膳食纖維"),
                     sodium=n.get("鈉"), ediblePct=None if waste is None else 100 - waste)


# ---------- 新加坡/马来西亚小贩中心 45 道常见餐（Foods 2021, 10(7):1659, CC BY 4.0）----------
def sg_hawker():
    with open(RAW / "sg_hawker45/meals.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            yield record("sg_hawker", r["code"], r["nameZh"], nameZh=r["nameZh"], nameEn=r["nameEn"], aliases=r["aliases"].split("|"),
                         category=r["cuisine"], kind="dish", kcal=float(r["kj100"]) / 4.184, protein=float(r["protein100"]),
                         fat=float(r["fat100"]), carb=float(r["carb100"]),
                         portions=[{"label": "一份（实测）", "grams": float(r["portion"])}])


# ---------- 美国 USDA FoodData Central（SR Legacy / FNDDS / Foundation）----------
USDA_ENERGY = ("1008", "2048", "2047")


def usda(source, zip_name, kind):
    zp = f"us_usda/{zip_name}"
    nut = {}
    with zcsv(zp, "nutrient.csv") as f:
        for r in csv.DictReader(f):
            nut[r["id"]] = r["id"]
            # FNDDS 的 food_nutrient 用的是旧编号；205 与 205.2 是两种碳水，必须按原样匹配
            nut.setdefault(r["nutrient_nbr"].removesuffix(".0"), r["id"])
    want = {"1008": "kcal", "2048": "kcal2048", "2047": "kcal2047", "1003": "protein", "1004": "fat", "1005": "carb", "1079": "fiber", "1093": "sodium"}
    vals = {}
    with zcsv(zp, "food_nutrient.csv") as f:
        for r in csv.DictReader(f):
            k = want.get(nut.get(r["nutrient_id"], r["nutrient_id"]))
            if k:
                vals.setdefault(r["fdc_id"], {})[k] = num(r["amount"])
    units = {}
    if (f := zcsv(zp, "measure_unit.csv")) is not None:
        with f:
            units = {r["id"]: r["name"] for r in csv.DictReader(f)}
    portions = {}
    with zcsv(zp, "food_portion.csv") as f:
        for r in csv.DictReader(f):
            g = num(r["gram_weight"]) or 0
            desc = r["portion_description"]
            if not desc:  # SR Legacy / Foundation：数量 + 单位 + 修饰语，例如 "1 cup chopped"
                unit = units.get(r["measure_unit_id"], "")
                unit = "" if unit in ("undetermined", "") else unit
                mod = "" if r["modifier"].isdigit() else r["modifier"]
                desc = " ".join(x for x in (r["amount"].removesuffix(".0"), unit, mod) if x)
            desc = desc.replace("Quantity not specified", "常见一份").strip()
            if g > 0 and desc:
                portions.setdefault(r["fdc_id"], []).append({"label": desc, "grams": round(g, 1)})
    with zcsv(zp, "food.csv") as f:
        for r in csv.DictReader(f):
            v = vals.get(r["fdc_id"], {})
            kcal = next((v[k] for k in ("kcal", "kcal2048", "kcal2047") if v.get(k) is not None), None)
            yield record(source, r["fdc_id"], r["description"], nameEn=r["description"], category=r["food_category_id"], kind=kind,
                         kcal=kcal, protein=v.get("protein"), fat=v.get("fat"), carb=v.get("carb"), fiber=v.get("fiber"),
                         sodium=v.get("sodium"), portions=portions.get(r["fdc_id"], []))


# ---------- 日本食品标准成分表（八订）增补 2023 ----------
def jp_mext():
    wb = openpyxl.load_workbook(RAW / "jp_mext/mext_2023_ch2.xlsx", read_only=True, data_only=True)
    ws = wb["表全体"]
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i < 12 or not row[1]:
            continue
        name = re.sub(r"\s+", " ", str(row[3]).replace("　", " ")).strip()
        prot = num(row[9]) if num(row[9]) is not None else num(row[8])
        fat = num(row[12]) if num(row[12]) is not None else num(row[10])
        refuse = num(row[4])
        group = str(row[0])
        yield record("jp_mext", row[1], name, category=wb.sheetnames[int(group)] if group.isdigit() and int(group) < len(wb.sheetnames) else group,
                     kind="dish" if group == "18" else "food", kcal=num(row[6]), protein=prot, fat=fat, carb=num(row[20]),
                     fiber=num(row[18]), sodium=num(row[23]), ediblePct=None if refuse is None else 100 - refuse)


# ---------- 英国 CoFID 2021 ----------
def uk_cofid():
    wb = openpyxl.load_workbook(RAW / "uk_cofid/CoFID_2021.xlsx", read_only=True, data_only=True)
    sodium = {}
    for i, row in enumerate(wb["1.4 Inorganics"].iter_rows(values_only=True)):
        if i >= 3 and row[0]:
            sodium[row[0]] = num(row[7])
    for i, row in enumerate(wb["1.3 Proximates"].iter_rows(values_only=True)):
        if i < 3 or not row[0]:
            continue
        yield record("uk_cofid", row[0], row[1], nameEn=row[1], category=row[3], kcal=num(row[12]), protein=num(row[9]),
                     fat=num(row[10]), carb=num(row[11]), fiber=num(row[25]), sodium=sodium.get(row[0]))


# ---------- 澳大利亚 AFCD Release 3 ----------
def au_afcd():
    wb = openpyxl.load_workbook(RAW / "au_afcd/AFCD_R3_Nutrient_profiles.xlsx", read_only=True, data_only=True)
    for i, row in enumerate(wb["All solids & liquids per 100 g"].iter_rows(values_only=True)):
        if i < 3 or not row[0]:
            continue
        kj = num(row[4])
        yield record("au_afcd", row[0], row[3], nameEn=row[3], category=str(row[1]), kcal=None if kj is None else kj / 4.184,
                     protein=num(row[7]), fat=num(row[9]), carb=num(row[39]), fiber=num(row[11]), sodium=num(row[72]))


SOURCES = [
    ("cn_fct6", cn_fct6), ("tw_fda", tw_fda), ("sg_hawker", sg_hawker),
    ("us_fndds", lambda: usda("us_fndds", "survey_fndds_csv_2024-10-31.zip", "dish")),
    ("us_foundation", lambda: usda("us_foundation", "foundation_csv_2025-12-18.zip", "food")),
    ("us_sr", lambda: usda("us_sr", "sr_legacy_csv_2018-04.zip", "food")),
    ("jp_mext", jp_mext), ("uk_cofid", uk_cofid), ("au_afcd", au_afcd),
]

# ---------- 中式菜品库（HowToCook 菜谱 + 经验配方，按原料数据计算）----------
def cn_dish(base):
    import importlib.util
    here = Path(__file__).resolve().parent
    spec = importlib.util.spec_from_file_location("dishes", here / "dishes.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    rules = json.load(open(here / "ingredient_map.json", encoding="utf-8"))["items"]
    out, dropped = mod.build_dishes(RAW / "howtocook", base, rules, here / "cn_dishes_extra.txt")
    print(f"cn_dish: 菜谱解析后放弃 {len(dropped)} 道（原料用量不全或对不上）")
    for d in out:
        p = d["per"]
        yield record("cn_dish", d["name"], d["name"], nameZh=d["name"], aliases=d["aliases"], category=d["category"], kind="dish",
                     kcal=p["kcal"], protein=p["protein"], fat=p["fat"], carb=p["carb"], portions=d["portions"], recipe=d["recipe"])


if __name__ == "__main__":
    stats = {}
    base = {}
    with open(OUT, "w", encoding="utf-8") as out:
        for key, fn in SOURCES + [("cn_dish", lambda: cn_dish(base))]:
            ok = skip = 0
            for rec in fn():
                if rec is None:
                    skip += 1
                    continue
                if rec["id"] in base:  # 原表偶有编号重复（如英国 13-669），后出现的加后缀
                    rec["id"] += "-2"
                base[rec["id"]] = rec
                out.write(json.dumps(rec, ensure_ascii=False) + "\n")
                ok += 1
            stats[key] = (ok, skip)
            print(f"{key}: 收录 {ok}，跳过 {skip}")
    print("合计", sum(v[0] for v in stats.values()))
