"""단테의 손 이미지를 ComfyUI 로 만든다. ART 폴더의 설정은 읽기만 한다.

  python scripts/gen-hands.py gen <ART 폴더> <후보 저장 폴더> [장수]
  python scripts/gen-hands.py i2i <ART 폴더> <밑그림.png> <후보 저장 폴더> [장수]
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
    "(hand focus:1.3), a single gloved hand, (white cloth glove:1.3), hand resting on a counter, "
    "side view, thumb on top, (four curled fingers below the thumb:1.3), five fingers, calm relaxed pose, "
    "soft cel shading, soft fabric wrinkles, glove seams, "
    "white shirt cuff, dark red coat cuff, black coat sleeve with one gold button, limbusstyle, "
    "masterpiece, best quality, anime illustration, cel shading, clean bold lineart, "
    "flat plain grey background"
)
NEGATIVE = (
    "glass, cup, bottle, holding object, open palm, spread fingers, black gloves, nsfw, person, face, "
    "torso, two hands, multiple hands, extra fingers, six fingers, bad hands, bare skin, text, "
    "watermark, signature, worst quality, low quality, lowres, blurry, sketch, scenery"
)


def img2img(art: Path, sketch: Path, out: Path, count: int) -> None:
    """밑그림의 자세를 유지한 채 화풍을 입힌다. denoise 가 낮을수록 밑그림에 가깝다."""
    with sketch.open("rb") as f:
        name = requests.post(f"{COMFY}/upload/image", files={"image": ("psst_hand_sketch.png", f, "image/png")},
                             data={"overwrite": "true"}, timeout=60).json()["name"]
    levels = (0.45, 0.52, 0.6)
    generate(art, out, count, load=name, denoise=[levels[i % len(levels)] for i in range(count)])


def generate(art: Path, out: Path, count: int, load: str | None = None, denoise=None) -> None:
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
        if load:  # 빈 그림 대신 밑그림에서 시작한다
            wf["9"] = {"class_type": "LoadImage", "inputs": {"image": load}}
            wf["5"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["9", 0], "vae": ["1", 2]}}
            wf["6"]["inputs"]["denoise"] = denoise[i - 1]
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
    elif sys.argv[1] == "i2i":
        img2img(Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 9)
    else:
        pick(Path(sys.argv[2]))
