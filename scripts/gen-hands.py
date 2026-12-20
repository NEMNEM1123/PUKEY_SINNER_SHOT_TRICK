"""단테의 손 이미지를 ComfyUI 로 만든다. ART 폴더의 설정은 읽기만 한다.

  python scripts/gen-hands.py gen <ART 폴더> <후보 저장 폴더> [장수]
  python scripts/gen-hands.py pick <후보.png>   # 배경 제거 후 public/assets/hands/hand.webp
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
    "no humans, hand focus, (one single hand:1.4), (white glove:1.3), (hand resting flat on a table:1.3), "
    "(back of hand:1.2), relaxed natural pose, fingers together and slightly bent, thumb to the side, "
    "black sleeve with red cuff, arm from the bottom of the picture, still life, limbusstyle, masterpiece, "
    "best quality, amazing quality, anime coloring, cel shading, detailed shading, correct anatomy, "
    "simple background, grey background"
)
NEGATIVE = (
    "(two hands:1.6), (multiple hands:1.6), (spread fingers:1.3), open palm, pointing, fist, holding, "
    "glass, cup, tool, coin, jewelry, nsfw, 1girl, 1boy, person, face, torso, extra fingers, "
    "missing fingers, fused fingers, six fingers, bad hands, bad anatomy, bare skin, text, watermark, "
    "signature, worst quality, low quality, lowres, blurry, sketch, monochrome"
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


# 고른 그림(seed)마다 rembg 가 놓치는 부분을 다각형(원본 픽셀)으로 되살린다. 검은 소매가 탁자와 함께 지워진다.
RESTORE = {
    "seed4218319176": [(0, 648), (45, 673), (105, 701), (165, 718), (200, 728), (150, 790), (135, 830), (112, 896), (0, 885)],
}


def pick(source: Path) -> None:
    from PIL import Image, ImageChops, ImageDraw, ImageFilter
    from rembg import new_session, remove

    img = Image.open(source).convert("RGBA")
    alpha = remove(img, session=new_session("isnet-general-use")).getchannel("A")
    alpha = alpha.point(lambda a: 0 if a < 40 else a)
    for seed, polygon in RESTORE.items():
        if seed in source.stem:
            extra = Image.new("L", img.size, 0)
            ImageDraw.Draw(extra).polygon(polygon, fill=255)
            alpha = ImageChops.lighter(alpha, extra.filter(ImageFilter.GaussianBlur(0.8)))
    img.putalpha(alpha)
    img = img.crop(alpha.point(lambda a: 255 if a > 40 else 0).getbbox())
    img.thumbnail((640, 640), Image.LANCZOS)
    out = REPO / "public" / "assets" / "hands" / "hand.webp"
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, "WEBP", quality=90, method=6)
    print("저장:", out, img.size)


if __name__ == "__main__":
    if sys.argv[1] == "gen":
        generate(Path(sys.argv[2]), Path(sys.argv[3]), int(sys.argv[4]) if len(sys.argv) > 4 else 6)
    else:
        pick(Path(sys.argv[2]))
