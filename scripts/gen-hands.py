"""단테의 손 이미지를 ComfyUI 로 만든다. ART 폴더의 설정은 읽기만 한다.

  python scripts/gen-hands.py gen <ART 폴더> <후보 저장 폴더> [장수]
  python scripts/gen-hands.py pick <후보.png>   # 손 하나만 남기고 배경 제거 후 public/assets/hands/hand.webp
"""
import json
import random
import sys
import time
from pathlib import Path

import requests

COMFY = "http://127.0.0.1:8188"
REPO = Path(__file__).resolve().parent.parent

POSITIVE = (
    "(one white glove:1.4), (white cloth gloved left hand:1.3), back of the hand, (open hand:1.4), "
    "(all five fingers extended:1.4), (spread fingers:1.2), palm facing away, relaxed flat hand, "
    "wrist, black coat sleeve with dark red cuff, forearm entering from the bottom edge, "
    "first-person view, pov hands, out of frame body, limbusstyle, masterpiece, best quality, "
    "anime illustration, cel shading, clean bold lineart, flat plain grey background"
)
NEGATIVE = (
    "(pointing:1.6), (index finger raised:1.6), fist, clenched hand, (black gloves:1.5), (coin:1.5), "
    "(button on hand:1.4), gem, sparkle, floating object, ribbon, scarf, white cloth strip, nsfw, 1girl, "
    "1boy, person, face, torso, two hands, multiple hands, extra fingers, missing fingers, fused fingers, "
    "six fingers, bad hands, bare skin, holding, glass, table, text, watermark, signature, "
    "worst quality, low quality, lowres, blurry, monochrome, sketch, scenery, shadow"
)


def generate(art: Path, out: Path, count: int) -> None:
    base = json.loads((art / "base_api.json").read_text(encoding="utf-8"))
    style = json.loads((art / "lora_config.json").read_text(encoding="utf-8")).get("style_lora") or {}
    out.mkdir(parents=True, exist_ok=True)
    jobs = []
    for i in range(1, count + 1):
        wf = json.loads(json.dumps(base))
        wf["3"]["inputs"]["text"] = POSITIVE
        wf["4"]["inputs"]["text"] = NEGATIVE
        wf["6"]["inputs"]["seed"] = seed = random.randint(0, 2**32 - 1)
        wf["5"]["inputs"].update(width=832, height=1216, batch_size=1)
        wf["2"]["inputs"].update(strength_model=0.0, strength_clip=0.0)  # 캐릭터 로라 끔
        if style.get("lora"):
            wf["11"]["inputs"].update(lora_name=style["lora"], strength_model=0.25, strength_clip=0.25)
            wf["2"]["inputs"]["lora_name"] = style["lora"]
        wf["8"]["inputs"]["filename_prefix"] = "psst_hand"
        r = requests.post(f"{COMFY}/prompt", json={"prompt": wf}, timeout=30)
        if r.status_code != 200:
            sys.exit(f"ComfyUI 오류: {r.text}")
        jobs.append((i, seed, r.json()["prompt_id"]))
    for i, seed, pid in jobs:
        while True:
            history = requests.get(f"{COMFY}/history/{pid}", timeout=30).json()
            if pid in history:
                break
            time.sleep(1)
        for img in history[pid]["outputs"].get("8", {}).get("images", []):
            data = requests.get(f"{COMFY}/view", params=img, timeout=60).content
            path = out / f"hand_c{i}_seed{seed}.png"
            path.write_bytes(data)
            print("저장:", path)


# 고른 그림(seed 1455324789)에는 위쪽에 손이 하나 더 있고, 쓰는 손의 손가락이 그 소매 앞에 겹쳐 있다.
# 상자 안을 지우되 손가락 다각형은 남긴다. 좌표는 원본 픽셀.
ERASE = {
    "seed2393620692": {
        "boxes": [(0, 0, 832, 600), (366, 600, 527, 692)],
        "keep": [
            [(340, 700), (343, 657), (351, 647), (362, 647), (370, 656), (377, 678), (383, 700)],
            [(454, 700), (465, 672), (473, 646), (482, 633), (492, 629), (501, 633), (506, 644), (502, 676), (497, 700)],
        ],
    },
}


def erase_extra(solid, source: Path):
    from PIL import Image, ImageDraw
    import numpy as np

    for seed, rule in ERASE.items():
        if seed not in source.stem:
            continue
        height, width = solid.shape
        gone = Image.new("1", (width, height), 0)
        draw = ImageDraw.Draw(gone)
        for x0, y0, x1, y1 in rule["boxes"]:
            draw.rectangle((x0, y0, x1 - 1, y1 - 1), fill=1)
        for polygon in rule["keep"]:
            draw.polygon(polygon, fill=0)
        solid = solid & ~np.array(gone)
    return solid


def pick(source: Path) -> None:
    import numpy as np
    from PIL import Image, ImageFilter
    from scipy import ndimage

    img = Image.open(source).convert("RGB")
    rgb = np.array(img).astype(int)
    # 흰 장갑은 rembg 가 배경으로 오인한다. 배경이 단색이므로 가장자리에서 이어진 배경색만 지운다.
    corner = np.median(rgb[:40, :40].reshape(-1, 3), axis=0)
    close = np.abs(rgb - corner).max(axis=2) <= 14
    labels, _ = ndimage.label(close)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    solid = ~np.isin(labels, edge[edge > 0])
    solid = erase_extra(solid, source)
    # 떨어져 남은 조각은 버리고 가장 큰 덩어리(손)만 남긴다.
    parts, count = ndimage.label(solid)
    if count > 1:
        sizes = ndimage.sum_labels(solid, parts, range(1, count + 1))
        solid = parts == 1 + int(np.argmax(sizes))
    alpha = Image.fromarray((solid * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(0.8))
    img.putalpha(alpha)
    img = img.crop(img.getchannel("A").getbbox())
    img.thumbnail((640, 900), Image.LANCZOS)
    out = REPO / "public" / "assets" / "hands" / "hand.webp"
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, "WEBP", quality=88, method=6)
    print("저장:", out, img.size)


if __name__ == "__main__":
    if sys.argv[1] == "gen":
        generate(Path(sys.argv[2]), Path(sys.argv[3]), int(sys.argv[4]) if len(sys.argv) > 4 else 6)
    else:
        pick(Path(sys.argv[2]))
