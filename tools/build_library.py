#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""构建内置写作资料库 assets/library.json。

数据来源：
- 成语 / 歇后语：chinese-xinhua（MIT，Copyright (c) 2018 PWXCOO），
  仓库 https://github.com/cuixin/chinese-xinhua
- 诗词：chinese-poetry 唐诗三百首（MIT 代码 / 公有领域原文），
  仓库 https://github.com/chinese-poetry/chinese-poetry
- 人名：Chinese-Names-Corpus（Apache-2.0），
  仓库 https://github.com/wainshine/Chinese-Names-Corpus
- 传统色：chinese-colors（Apache-2.0），
  仓库 https://github.com/ZxBing0066/chinese-colors
- 行政区划：Administrative-divisions-of-China（WTFPL），
  仓库 https://github.com/modood/Administrative-divisions-of-China
- 经典：道教 / 佛教典籍节选，原文公有领域，参校 Kanripo（CC BY-SA 4.0）
- 描写与写作技巧：墨织原创

用法：
    python tools/build_library.py [--idiom PATH] [--xiehouyu PATH] [--out PATH]
不传路径时读取 .build/data/ 下的数据（存在才用）。
"""
import argparse
import colorsys
import json
import os
import random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DATA = os.path.join(ROOT, ".build", "data")

try:  # 可选依赖：繁转简；缺失时保留原文
    from zhconv import convert as _zh_convert

    def t2s(text):
        return _zh_convert(text, "zh-cn")
except Exception:  # pragma: no cover - 离线构建兜底
    def t2s(text):
        return text


COMMON_IDIOMS = [
    "画蛇添足", "守株待兔", "亡羊补牢", "掩耳盗铃", "刻舟求剑", "井底之蛙", "塞翁失马",
    "对牛弹琴", "杯弓蛇影", "草木皆兵", "一箭双雕", "三顾茅庐", "卧薪尝胆", "破釜沉舟",
    "背水一战", "四面楚歌", "指鹿为马", "纸上谈兵", "滥竽充数", "望梅止渴", "名落孙山",
    "程门立雪", "东施效颦", "邯郸学步", "买椟还珠", "南辕北辙", "鹬蚌相争", "螳螂捕蝉",
    "朝三暮四", "杞人忧天", "愚公移山", "精卫填海", "夸父逐日", "叶公好龙", "唇亡齿寒",
    "图穷匕见", "完璧归赵", "负荆请罪", "围魏救赵", "声东击西", "暗度陈仓", "金蝉脱壳",
    "调虎离山", "欲擒故纵", "抛砖引玉", "顺手牵羊", "打草惊蛇", "借刀杀人", "以逸待劳",
    "趁火打劫", "无中生有", "隔岸观火", "笑里藏刀", "李代桃僵", "指桑骂槐", "假痴不癫",
    "上屋抽梯", "反客为主", "空城计", "反间计", "苦肉计", "连环计", "走为上计",
    "画龙点睛", "胸有成竹", "熟能生巧", "水滴石穿", "铁杵成针", "闻鸡起舞", "悬梁刺股",
    "凿壁偷光", "囊萤映雪", "手不释卷", "废寝忘食", "全神贯注", "专心致志", "一丝不苟",
    "精益求精", "锲而不舍", "持之以恒", "坚持不懈", "迎难而上", "知难而退", "审时度势",
    "随机应变", "当机立断", "犹豫不决", "深思熟虑", "三思而行", "一意孤行", "固执己见",
    "虚怀若谷", "从善如流", "刚愎自用", "目中无人", "妄自菲薄", "自惭形秽", "自暴自弃",
    "发愤图强", "励精图治", "卧虎藏龙", "深藏不露", "锋芒毕露", "崭露头角", "名不虚传",
    "名副其实", "徒有虚名", "华而不实", "表里如一", "口是心非", "阳奉阴违", "两面三刀",
    "忠言逆耳", "良药苦口", "苦口婆心", "语重心长", "旁敲侧击", "开门见山", "单刀直入",
    "拐弯抹角", "含糊其辞", "直言不讳", "一针见血", "入木三分", "淋漓尽致", "恰到好处",
    "过犹不及", "画饼充饥", "望洋兴叹", "无能为力", "力挽狂澜", "扭转乾坤", "化险为夷",
    "绝处逢生", "柳暗花明", "峰回路转", "一波三折", "跌宕起伏", "扣人心弦", "引人入胜",
]

COMPOUND_SURNAMES = [
    "欧阳", "太史", "端木", "上官", "司马", "东方", "独孤", "南宫", "万俟", "闻人",
    "夏侯", "诸葛", "尉迟", "公羊", "赫连", "澹台", "皇甫", "宗政", "濮阳", "公冶",
    "太叔", "申屠", "公孙", "慕容", "仲孙", "钟离", "长孙", "宇文", "司徒", "鲜于",
    "司空", "闾丘", "子车", "亓官", "司寇", "巫马", "公西", "颛孙", "壤驷", "公良",
    "漆雕", "乐正", "宰父", "谷梁", "拓跋", "夹谷", "轩辕", "令狐", "段干", "百里",
    "呼延", "东郭", "南门", "羊舌", "微生", "梁丘", "左丘", "东门", "西门", "南荣",
]


COMMON_SURNAMES = set(
    "赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳酆鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣邓郁单杭洪包诸左石崔吉钮龚程嵇邢裴陆荣翁荀羊惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰从鄂索咸籍赖卓蔺屠蒙池乔阴胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍却璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷訾辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯相查后荆红游竺权逯盖益桓公"
)


def read_json(path):
    with open(path, "r", encoding="utf-8-sig") as handle:
        return json.load(handle)


def clean(text):
    return " ".join((text or "").replace("\r", " ").split())


def build_items(seed, idiom_path, xiehouyu_path):
    items = []
    counter = {"idiom": 0, "xiehouyu": 0}

    seed_items = seed.get("items", [])
    for item in seed_items:
        items.append({
            "id": "lib-seed-%04d" % (len(items) + 1),
            "category": item["category"],
            "title": item["title"],
            "content": item["content"],
            "tags": item.get("tags", []),
            "source": "公有领域 / 墨织原创",
        })

    if idiom_path and os.path.exists(idiom_path):
        try:
            raw = read_json(idiom_path)
        except Exception:
            raw = []
        index = {}
        for row in raw:
            word = clean(row.get("word"))
            if word and word not in index:
                index[word] = row
        picked = []
        for word in COMMON_IDIOMS:
            row = index.get(word)
            if row:
                picked.append(row)
        # 常见词不足时，用有例句的四字成语补齐
        if len(picked) < 300:
            seen = {clean(r.get("word")) for r in picked}
            for row in raw:
                word = clean(row.get("word"))
                if len(word) != 4 or word in seen:
                    continue
                if not clean(row.get("explanation")) or not clean(row.get("example")):
                    continue
                picked.append(row)
                seen.add(word)
                if len(picked) >= 300:
                    break
        for row in picked[:300]:
            word = clean(row.get("word"))
            explanation = clean(row.get("explanation"))
            pinyin = clean(row.get("pinyin"))
            example = clean(row.get("example"))
            if not word or not explanation:
                continue
            counter["idiom"] += 1
            content = "释义：" + explanation
            if pinyin:
                content += "\n拼音：" + pinyin
            if example and example != "无":
                content += "\n例句：" + example
            items.append({
                "id": "lib-idiom-%04d" % counter["idiom"],
                "category": "成语",
                "title": word,
                "content": content,
                "tags": ["成语", "典故"],
                "source": "chinese-xinhua（MIT）",
            })

    if xiehouyu_path and os.path.exists(xiehouyu_path):
        try:
            raw = read_json(xiehouyu_path)
        except Exception:
            raw = []
        random.Random(20261210).shuffle(raw)
        for row in raw:
            riddle = clean(row.get("riddle"))
            answer = clean(row.get("answer"))
            if not riddle or not answer:
                continue
            if len(answer) > 28 or len(riddle) > 36:
                continue
            counter["xiehouyu"] += 1
            items.append({
                "id": "lib-xhy-%04d" % counter["xiehouyu"],
                "category": "歇后语",
                "title": riddle,
                "content": "谜面：" + riddle + "\n谜底：" + answer,
                "tags": ["歇后语", "民间"],
                "source": "chinese-xinhua（MIT）",
            })
            if counter["xiehouyu"] >= 200:
                break

    return items


def build_poems(path, limit=300, exclude_titles=None):
    """唐诗三百首：繁转简、按标题+作者去重，取前 limit 首（跳过 seed 中已有的）。"""
    if not path or not os.path.exists(path):
        return []
    try:
        raw = read_json(path)
    except Exception:
        return []
    exclude_titles = exclude_titles or set()
    items = []
    seen = set()
    for row in raw:
        title = t2s(clean(row.get("title")))
        author = t2s(clean(row.get("author")))
        paragraphs = [t2s(clean(p)) for p in row.get("paragraphs", []) if clean(p)]
        if not title or not paragraphs:
            continue
        display_title = "%s · %s" % (title, author) if author else title
        if display_title in exclude_titles:
            continue
        key = (title, author)
        if key in seen:
            continue
        seen.add(key)
        tags = []
        for tag in row.get("tags", []):
            tag = t2s(clean(tag))
            if tag and tag not in ("唐诗三百首",) and tag not in tags:
                tags.append(tag)
        tags = tags[:4] or ["唐诗"]
        items.append({
            "id": "lib-poem-%04d" % (len(items) + 1),
            "category": "诗词",
            "title": display_title,
            "content": "\n".join(paragraphs),
            "tags": tags,
            "source": "chinese-poetry（MIT）/ 公有领域",
        })
        if len(items) >= limit:
            break
    return items


def split_name(name):
    for surname in COMPOUND_SURNAMES:
        if name.startswith(surname) and len(name) > len(surname):
            return surname, name[len(surname):]
    return name[0], name[1:]


def build_names(path, limit=1000):
    """古代人名语料：均匀抽样 limit 条两到四字姓名。"""
    if not path or not os.path.exists(path):
        return []
    try:
        with open(path, "r", encoding="utf-8-sig", errors="replace") as handle:
            lines = handle.read().splitlines()
    except Exception:
        return []
    names = []
    seen = set()
    for line in lines:
        name = t2s(line.strip())
        if not (2 <= len(name) <= 4):
            continue
        if not all("\u4e00" <= char <= "\u9fff" for char in name):
            continue
        if name in seen:
            continue
        surname = next((s for s in COMPOUND_SURNAMES if name.startswith(s)), name[0])
        if surname not in COMMON_SURNAMES and not any(name.startswith(s) for s in COMPOUND_SURNAMES):
            continue
        seen.add(name)
        names.append(name)
    if len(names) < limit:  # 姓氏过滤过严时，用剩余两到四字姓名补齐
        for line in lines:
            name = t2s(line.strip())
            if name in seen or not (2 <= len(name) <= 4):
                continue
            if not all("\u4e00" <= char <= "\u9fff" for char in name):
                continue
            seen.add(name)
            names.append(name)
            if len(names) >= limit:
                break
    if len(names) > limit:
        step = len(names) / float(limit)
        names = [names[int(index * step)] for index in range(limit)]
    items = []
    for name in names:
        surname, given = split_name(name)
        items.append({
            "id": "lib-name-%04d" % (len(items) + 1),
            "category": "人名",
            "title": name,
            "content": "姓氏：%s\n名字：%s\n风格：古风 / 历史人名\n用法：可直接用作角色名，也可拆字重组。" % (surname, given),
            "tags": ["人名", "古风", surname + "姓"],
            "source": "Chinese-Names-Corpus（Apache-2.0）",
        })
    return items


def color_family(red, green, blue):
    hue, _lightness, saturation = colorsys.rgb_to_hls(red / 255.0, green / 255.0, blue / 255.0)
    if saturation < 0.12:
        return "黑白灰"
    hue *= 360
    if hue < 15 or hue >= 345:
        return "红"
    if hue < 40:
        return "橙"
    if hue < 65:
        return "黄"
    if hue < 150:
        return "绿"
    if hue < 200:
        return "青"
    if hue < 260:
        return "蓝"
    if hue < 300:
        return "紫"
    return "粉"


def build_colors(path, limit=300):
    """中国传统色：均匀抽取 limit 色，附十六进制、RGB、色系。"""
    if not path or not os.path.exists(path):
        return []
    try:
        raw = read_json(path)
    except Exception:
        return []
    if len(raw) > limit:
        step = len(raw) / float(limit)
        raw = [raw[int(index * step)] for index in range(limit)]
    items = []
    for row in raw:
        name = clean(row.get("name"))
        hex_value = clean(row.get("hex"))
        rgb = row.get("RGB") or []
        if not name or not hex_value or len(rgb) != 3:
            continue
        family = color_family(int(rgb[0]), int(rgb[1]), int(rgb[2]))
        content = "色值：%s\nRGB：%s\n色系：%s" % (hex_value, " / ".join(str(v) for v in rgb), family)
        pinyin = clean(row.get("pinyin"))
        if pinyin:
            content += "\n拼音：" + pinyin
        content += "\n用途：服饰、器物、环境与光影描写。"
        items.append({
            "id": "lib-color-%04d" % (len(items) + 1),
            "category": "传统色",
            "title": name,
            "content": content,
            "tags": ["传统色", "配色", family],
            "source": "chinese-colors（Apache-2.0）",
        })
    return items


def build_divisions(path, limit=1000):
    """行政区划：省 + 地级市 + 均匀抽样的区县，合计 limit 条。"""
    if not path or not os.path.exists(path):
        return []
    try:
        provinces = read_json(path)
    except Exception:
        return []
    items = []
    cities = []
    areas = []
    for province in provinces:
        name = clean(province.get("name"))
        code = clean(province.get("code"))
        if name:
            items.append({
                "id": "lib-div-%04d" % (len(items) + 1),
                "category": "行政区划",
                "title": name,
                "content": "行政区划代码：%s\n层级：省级\n所属：中国\n用途：地名设定、地图标注、籍贯参考。" % code,
                "tags": ["地名", "行政区划", "省级"],
                "source": "Administrative-divisions-of-China（WTFPL）",
            })
        for city in province.get("children", []):
            city_name = clean(city.get("name"))
            city_code = clean(city.get("code"))
            if not city_name:
                continue
            cities.append((name, city_name, city_code))
            for area in city.get("children", []):
                area_name = clean(area.get("name"))
                area_code = clean(area.get("code"))
                if area_name:
                    areas.append((name, city_name, area_name, area_code))
    for province_name, city_name, city_code in cities:
        if len(items) >= limit:
            break
        items.append({
            "id": "lib-div-%04d" % (len(items) + 1),
            "category": "行政区划",
            "title": "%s · %s" % (province_name, city_name),
            "content": "行政区划代码：%s\n层级：地级\n所属：%s\n用途：地名设定、地图标注、籍贯参考。" % (city_code, province_name),
            "tags": ["地名", "行政区划", "地级"],
            "source": "Administrative-divisions-of-China（WTFPL）",
        })
    remaining = limit - len(items)
    if remaining > 0 and areas:
        if len(areas) > remaining:
            step = len(areas) / float(remaining)
            areas = [areas[int(index * step)] for index in range(remaining)]
        for province_name, city_name, area_name, area_code in areas:
            if len(items) >= limit:
                break
            title = "%s · %s" % (province_name, area_name) if city_name in ("市辖区", "县") else "%s · %s" % (city_name, area_name)
            items.append({
                "id": "lib-div-%04d" % (len(items) + 1),
                "category": "行政区划",
                "title": title,
                "content": "行政区划代码：%s\n层级：县级\n所属：%s / %s\n用途：地名设定、地图标注、籍贯参考。" % (area_code, province_name, city_name),
                "tags": ["地名", "行政区划", "县级"],
                "source": "Administrative-divisions-of-China（WTFPL）",
            })
    return items


def build_classics(path):
    """道教 / 佛教经典节选（原文公版，标注出处）。"""
    if not path or not os.path.exists(path):
        return []
    try:
        seed = read_json(path)
    except Exception:
        return []
    items = []
    for item in seed.get("items", []):
        title = clean(item.get("title"))
        content = (item.get("content") or "").strip()
        if not title or not content:
            continue
        items.append({
            "id": "lib-classic-%04d" % (len(items) + 1),
            "category": "经典",
            "title": title,
            "content": content,
            "tags": item.get("tags", []),
            "source": item.get("source", "公有领域"),
        })
    return items


def interleave_by_category(items):
    """按分类轮流取一条，保证「全部」首屏能覆盖所有分类（接口只返回前 1,000 条）。"""
    buckets = {}
    order = []
    for item in items:
        category = item["category"]
        if category not in buckets:
            buckets[category] = []
            order.append(category)
        buckets[category].append(item)
    merged = []
    index = 0
    while True:
        added = False
        for category in order:
            if index < len(buckets[category]):
                merged.append(buckets[category][index])
                added = True
        if not added:
            break
        index += 1
    return merged


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--idiom", default=os.path.join(DEFAULT_DATA, "idiom.json"))
    parser.add_argument("--xiehouyu", default=os.path.join(DEFAULT_DATA, "xiehouyu.json"))
    parser.add_argument("--poems", default=os.path.join(DEFAULT_DATA, "tangshi300.json"))
    parser.add_argument("--names", default=os.path.join(DEFAULT_DATA, "names_ancient.txt"))
    parser.add_argument("--colors", default=os.path.join(DEFAULT_DATA, "colors.json"))
    parser.add_argument("--divisions", default=os.path.join(DEFAULT_DATA, "pca-code.json"))
    parser.add_argument("--out", default=os.path.join(ROOT, "assets", "library.json"))
    args = parser.parse_args()

    seed_path = os.path.join(ROOT, "tools", "seed_materials.json")
    seed = read_json(seed_path)
    items = build_items(seed, args.idiom, args.xiehouyu)
    seed_poem_titles = {item["title"] for item in items if item["category"] == "诗词"}
    items += build_poems(args.poems, 300, seed_poem_titles)
    items += build_names(args.names, 1000)
    items += build_colors(args.colors, 300)
    items += build_divisions(args.divisions, 1000)
    items += build_classics(os.path.join(ROOT, "tools", "seed_classics.json"))
    items = interleave_by_category(items)

    library = {
        "version": 1,
        "sources": [
            {
                "name": "chinese-xinhua",
                "url": "https://github.com/cuixin/chinese-xinhua",
                "license": "MIT",
                "copyright": "Copyright (c) 2018 PWXCOO",
                "note": "成语与歇后语数据；本项目摘录并改写为资料库条目。",
            },
            {
                "name": "chinese-poetry",
                "url": "https://github.com/chinese-poetry/chinese-poetry",
                "license": "MIT（代码）/ 公有领域（诗词原文）",
                "note": "《唐诗三百首》原文；繁转简、按标题与作者去重后取 300 首。",
            },
            {
                "name": "Chinese-Names-Corpus",
                "url": "https://github.com/wainshine/Chinese-Names-Corpus",
                "license": "Apache-2.0",
                "note": "古代人名语料；均匀抽样 1,000 条两到四字姓名。",
            },
            {
                "name": "chinese-colors",
                "url": "https://github.com/ZxBing0066/chinese-colors",
                "license": "Apache-2.0",
                "note": "中国传统色；均匀抽样 300 色，附色值与色系。",
            },
            {
                "name": "Administrative-divisions-of-China",
                "url": "https://github.com/modood/Administrative-divisions-of-China",
                "license": "WTFPL",
                "note": "省 / 地级市 / 区县行政区划；合计 1,000 条。",
            },
            {
                "name": "道教 / 佛教经典",
                "url": "https://github.com/kanripo",
                "license": "公有领域原文；参校 Kanripo（CC BY-SA 4.0）",
                "note": "知名典籍节选，标注出处，共 20 条。",
            },
            {"name": "古诗词", "license": "public domain", "note": "唐宋诗词原文。"},
            {"name": "墨织原创", "license": "MIT", "note": "环境、动作、神态、心理、声音描写与写作技巧。"},
        ],
        "items": items,
    }

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(library, handle, ensure_ascii=False, indent=1)
    size = os.path.getsize(args.out)
    counts = {}
    for item in items:
        counts[item["category"]] = counts.get(item["category"], 0) + 1
    print("wrote %s (%.1f KB)" % (args.out, size / 1024))
    print("items:", len(items), counts)


if __name__ == "__main__":
    main()
