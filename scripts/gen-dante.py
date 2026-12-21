"""단테 그림을 ComfyUI 로 만든다. 캐릭터 로라 없이 키워드로만, 화풍 로라는 낮게. ART 폴더는 읽기만 한다.

  python scripts/gen-dante.py gen <ART 폴더> <후보 저장 폴더> [장수] [화풍 로라 강도]
  python scripts/gen-dante.py ref <ART 폴더> <기준 그림> <후보 저장 폴더> [seed 수] [denoise 쉼표목록]
      기준 그림(전신 스프라이트)의 허리 위를 잘라 img2img 로 화풍만 맞춘다. 디자인은 기준 그림을 따른다.
  python scripts/gen-dante.py states <ART 폴더> <확정한 기본 그림.png> <후보 저장 폴더> [상태별 장수] [상태,상태...]
      기본 그림(idle_0)에서 나머지 8개 상태를 img2img 로 뽑는다.
  python scripts/gen-dante.py sheet <후보 저장 폴더>      # 상태별 후보를 한 장으로 모아 본다
  python scripts/gen-dante.py build <상태=파일> ...         # 고른 그림으로 sprites 를 만든다
  python scripts/gen-dante.py scene <ART 폴더> <후보 저장 폴더> <normal|clockwork|spring_out|all> [장수]
      엔딩 일러스트(가로 1344x768, 배경과 인물이 함께 있는 한 장)를 키워드로 뽑는다.
"""
import json
import random
import sys
import time
from pathlib import Path

import requests

COMFY = "http://127.0.0.1:8188"

POSITIVE = (
    "1other, solo, (clock head:1.5), (analog clock face for a head:1.4), (faceless:1.3), clock hands, roman numerals, "
    "black long coat, high collar, white shirt, red necktie, black gloves, upper body, standing, facing viewer, "
    "limbusstyle, masterpiece, best quality, amazing quality, anime coloring, cel shading, detailed shading, "
    "simple background, grey background"
)
NEGATIVE = (
    "(human face:1.6), eyes, nose, mouth, hair, skin, 1girl, 1boy, multiple people, hat, helmet, mask, nsfw, "
    "full body, cropped, text, watermark, signature, extra arms, bad anatomy, bad hands, worst quality, low quality, "
    "lowres, blurry, sketch, monochrome"
)


def generate(art: Path, out: Path, count: int, strength: float) -> None:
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
            wf["2"]["inputs"]["lora_name"] = style["lora"]
            wf["11"]["inputs"].update(lora_name=style["lora"], strength_model=strength, strength_clip=strength)
        wf["8"]["inputs"]["filename_prefix"] = "psst_dante"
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
            path = out / f"dante_c{i}_seed{seed}.png"
            path.write_bytes(data)
            print("저장:", path)


REF_POSITIVE = (
    "1other, solo, (clock head:1.4), (burning clock head, flames:1.2), faceless, clock hands, "
    "long red coat, yellow trim, black gloves, black shirt, red necktie, white belt, upper body, standing, "
    "limbusstyle, masterpiece, best quality, amazing quality, anime coloring, cel shading, detailed shading, "
    "simple background, grey background"
)
REF_NEGATIVE = (
    "(human face:1.6), eyes, nose, mouth, hair, skin, 1girl, 1boy, multiple people, hat, helmet, mask, nsfw, "
    "full body, cropped head, text, watermark, signature, extra arms, bad anatomy, bad hands, worst quality, "
    "low quality, lowres, blurry, sketch, monochrome"
)


def prepare(ref: Path, out: Path) -> Path:
    """전신 스프라이트의 허리 위를 잘라 회색 배경에 얹고 832x1216 비율로 맞춘다."""
    from PIL import Image

    img = Image.open(ref).convert("RGBA")
    img = img.crop((0, 0, img.width, int(img.width * 1.9)))  # 머리부터 허리 아래까지
    w = round(img.height * 832 / 1216)
    canvas = Image.new("RGBA", (w, img.height), (150, 150, 150, 255))
    canvas.alpha_composite(img, ((w - img.width) // 2, 0))
    canvas = canvas.convert("RGB").resize((832, 1216), Image.LANCZOS)
    out.mkdir(parents=True, exist_ok=True)
    path = out / "ref_input.png"
    canvas.save(path)
    return path


def refine(art: Path, ref: Path, out: Path, seeds: int, denoises: list[float]) -> None:
    variant = json.loads((art / "variant_api.json").read_text(encoding="utf-8"))
    style = json.loads((art / "lora_config.json").read_text(encoding="utf-8")).get("style_lora") or {}
    source = prepare(ref, out)
    with open(source, "rb") as f:
        up = requests.post(f"{COMFY}/upload/image", files={"image": ("psst_dante_ref.png", f, "image/png")},
                           data={"overwrite": "true"}, timeout=60)
    up.raise_for_status()
    uploaded = up.json()["name"]
    jobs = []
    for denoise in denoises:
        for _ in range(seeds):
            wf = json.loads(json.dumps(variant))
            wf["3"]["inputs"]["text"] = REF_POSITIVE
            wf["4"]["inputs"]["text"] = REF_NEGATIVE
            wf["6"]["inputs"]["seed"] = seed = random.randint(0, 2**32 - 1)
            wf["6"]["inputs"]["denoise"] = denoise
            wf["9"]["inputs"]["image"] = uploaded
            wf["2"]["inputs"].update(strength_model=0.0, strength_clip=0.0)  # 캐릭터 로라 끔
            if style.get("lora"):
                wf["2"]["inputs"]["lora_name"] = style["lora"]
                wf["11"]["inputs"].update(lora_name=style["lora"], strength_model=0.3, strength_clip=0.3)
            wf["8"]["inputs"]["filename_prefix"] = "psst_dante_ref"
            r = requests.post(f"{COMFY}/prompt", json={"prompt": wf}, timeout=30)
            if r.status_code != 200:
                sys.exit(f"ComfyUI 오류: {r.text}")
            jobs.append((denoise, seed, r.json()["prompt_id"]))
    for denoise, seed, pid in jobs:
        while True:
            history = requests.get(f"{COMFY}/history/{pid}", timeout=30).json()
            if pid in history:
                break
            time.sleep(1)
        for img in history[pid]["outputs"].get("8", {}).get("images", []):
            data = requests.get(f"{COMFY}/view", params=img, timeout=60).content
            path = out / f"dante_ref_d{int(denoise * 100)}_seed{seed}.png"
            path.write_bytes(data)
            print("저장:", path)


# 얼굴이 없는 시계 머리라 표정 대신 자세, 불꽃, 시계 판으로 상태를 나타낸다. (태그, denoise)
STATES = {
    "idle_1": ("slightly drunk, leaning a little, head tilted, flames a bit brighter", 0.45),
    "idle_2": ("very drunk, swaying, head tilted heavily, big flaring flames, cracked clock glass, spinning clock hands", 0.60),
    "strong": ("recoiling backwards, leaning back, one hand pressed on own chest, flames flaring up violently, sparks flying", 0.68),
    "weak": ("unimpressed, head tilted, relaxed shoulders, one hand in pocket, flames low and calm", 0.45),
    "rule": ("pointing forward with one arm outstretched, dynamic confident pose, glowing clock face, blazing flames", 0.75),
    "lose": ("bent forward, hunched over, one hand covering the clock face, gears and sparks leaking from the clock, weak flames", 0.8),
    "defeat": ("collapsing forward, head bowed down toward the chest, shoulders slumped, flames almost out, smoke", 0.85),
    "win": ("right arm raised high holding a shot glass, triumphant pose, blazing flames", 0.78),
}


def states(art: Path, base: Path, out: Path, tries: int, only: list[str] | None = None) -> None:
    variant = json.loads((art / "variant_api.json").read_text(encoding="utf-8"))
    style = json.loads((art / "lora_config.json").read_text(encoding="utf-8")).get("style_lora") or {}
    out.mkdir(parents=True, exist_ok=True)
    with open(base, "rb") as f:
        up = requests.post(f"{COMFY}/upload/image", files={"image": ("psst_dante_base.png", f, "image/png")},
                           data={"overwrite": "true"}, timeout=60)
    up.raise_for_status()
    uploaded = up.json()["name"]
    jobs = []
    for state, (tags, denoise) in STATES.items():
        if only and state not in only:
            continue
        for t in range(1, tries + 1):
            wf = json.loads(json.dumps(variant))
            wf["3"]["inputs"]["text"] = f"{REF_POSITIVE}, {tags}"
            wf["4"]["inputs"]["text"] = REF_NEGATIVE
            wf["6"]["inputs"]["seed"] = seed = random.randint(0, 2**32 - 1)
            wf["6"]["inputs"]["denoise"] = denoise
            wf["9"]["inputs"]["image"] = uploaded
            wf["2"]["inputs"].update(strength_model=0.0, strength_clip=0.0)
            if style.get("lora"):
                wf["2"]["inputs"]["lora_name"] = style["lora"]
                wf["11"]["inputs"].update(lora_name=style["lora"], strength_model=0.3, strength_clip=0.3)
            wf["8"]["inputs"]["filename_prefix"] = f"psst_dante_{state}"
            r = requests.post(f"{COMFY}/prompt", json={"prompt": wf}, timeout=30)
            if r.status_code != 200:
                sys.exit(f"ComfyUI 오류: {r.text}")
            jobs.append((state, t, seed, r.json()["prompt_id"]))
    for state, t, seed, pid in jobs:
        while True:
            history = requests.get(f"{COMFY}/history/{pid}", timeout=30).json()
            if pid in history:
                break
            time.sleep(1)
        for img in history[pid]["outputs"].get("8", {}).get("images", []):
            data = requests.get(f"{COMFY}/view", params=img, timeout=60).content
            path = out / f"state_{state}_t{t}_seed{seed}.png"
            path.write_bytes(data)
            print("저장:", path.name)


def sheet(folder: Path) -> None:
    """상태별 후보를 한 줄씩 모아 contact sheet 로 만든다."""
    from PIL import Image, ImageDraw

    files = sorted(folder.glob("state_*.png"))
    names = [f.stem.split("_t")[0].replace("state_", "") for f in files]
    order = [n for n in STATES if n in names]
    cell = (208, 304)
    per = max(names.count(n) for n in order)
    sheet_img = Image.new("RGB", (cell[0] * per, (cell[1] + 18) * len(order)), (30, 30, 30))
    draw = ImageDraw.Draw(sheet_img)
    for row, state in enumerate(order):
        for col, f in enumerate([f for f in files if f.stem.startswith(f"state_{state}_")]):
            im = Image.open(f).convert("RGB").resize(cell, Image.LANCZOS)
            sheet_img.paste(im, (col * cell[0], row * (cell[1] + 18) + 18))
            draw.text((col * cell[0] + 4, row * (cell[1] + 18) + 2), f"{state} {f.stem.split('_seed')[0].split('_')[-1]}", fill=(255, 255, 255))
    path = folder / "sheet.png"
    sheet_img.save(path)
    print("저장:", path)


def build(picks: dict[str, Path]) -> None:
    """고른 그림에서 배경을 지우고 768x1152 투명 캔버스 webp 로 저장한다 (머리 위치는 그림마다 조금씩 다르다)."""
    from PIL import Image
    from rembg import new_session, remove

    repo = Path(__file__).resolve().parent.parent
    out = repo / "public" / "assets" / "sprites" / "dante"
    out.mkdir(parents=True, exist_ok=True)
    session = new_session("isnet-general-use")
    for state, src in picks.items():
        img = Image.open(src).convert("RGBA")
        alpha = remove(img, session=session).getchannel("A").point(lambda a: 0 if a < 40 else a)
        img.putalpha(alpha)
        img = img.resize((768, round(img.height * 768 / img.width)), Image.LANCZOS)
        canvas = Image.new("RGBA", (768, 1152), (0, 0, 0, 0))
        canvas.alpha_composite(img, (0, 0))
        path = out / f"dante_{state}.webp"
        canvas.save(path, "WEBP", quality=88, method=6)
        print("저장:", path)


SCENE_BASE = (
    "1other, solo, (clock head:1.4), (burning clock head, flames:1.2), faceless, long red coat, yellow trim, "
    "black gloves, black shirt, red necktie, limbusstyle, masterpiece, best quality, amazing quality, "
    "anime coloring, cel shading, detailed shading, cinematic composition, wide shot, detailed background"
)
SCENE_NEGATIVE = (
    "(human face:1.6), eyes, nose, mouth, hair, nsfw, text, watermark, signature, bad anatomy, bad hands, "
    "worst quality, low quality, lowres, blurry, sketch, monochrome, close-up, portrait"
)
SCENES = {
    "normal": (
        "walking away down a rainy back alley at night, seen from behind, red paper lanterns, wet street reflections, "
        "golden glowing fragments floating around, a small bar entrance behind with a dark silhouette standing in the "
        "doorway watching, a large bus waiting at the end of the alley with headlights, warm golden light, hopeful and eerie"
    ),
    "clockwork": (
        "standing in the middle of a dim bar, giant red clock springs and gears bursting out of the clock head, "
        "coil springs wrapped around the whole body, rows of glasses and bottles on the counter trembling, "
        "ominous red light, dark, unsettling, fate sealed"
    ),
    "spring_out": (
        "slumped sitting on a metal bench inside a dim bus interior, clock head with the flame almost out, "
        "one unwound clock spring and loose gears scattered on the floor, rain on the window, cold blue-grey light, "
        "melancholic, quiet, exhausted"
    ),
}


def scene(art: Path, out: Path, key: str, count: int) -> None:
    base = json.loads((art / "base_api.json").read_text(encoding="utf-8"))
    style = json.loads((art / "lora_config.json").read_text(encoding="utf-8")).get("style_lora") or {}
    out.mkdir(parents=True, exist_ok=True)
    jobs = []
    for k in (SCENES if key == "all" else [key]):
        for i in range(1, count + 1):
            wf = json.loads(json.dumps(base))
            wf["3"]["inputs"]["text"] = f"{SCENE_BASE}, {SCENES[k]}"
            wf["4"]["inputs"]["text"] = SCENE_NEGATIVE
            wf["6"]["inputs"]["seed"] = seed = random.randint(0, 2**32 - 1)
            wf["5"]["inputs"].update(width=1344, height=768, batch_size=1)
            wf["2"]["inputs"].update(strength_model=0.0, strength_clip=0.0)
            if style.get("lora"):
                wf["2"]["inputs"]["lora_name"] = style["lora"]
                wf["11"]["inputs"].update(lora_name=style["lora"], strength_model=0.4, strength_clip=0.4)
            wf["8"]["inputs"]["filename_prefix"] = f"psst_end_{k}"
            r = requests.post(f"{COMFY}/prompt", json={"prompt": wf}, timeout=30)
            if r.status_code != 200:
                sys.exit(f"ComfyUI 오류: {r.text}")
            jobs.append((k, i, seed, r.json()["prompt_id"]))
    for k, i, seed, pid in jobs:
        while True:
            history = requests.get(f"{COMFY}/history/{pid}", timeout=30).json()
            if pid in history:
                break
            time.sleep(1)
        for img in history[pid]["outputs"].get("8", {}).get("images", []):
            data = requests.get(f"{COMFY}/view", params=img, timeout=60).content
            path = out / f"end_{k}_c{i}_seed{seed}.png"
            path.write_bytes(data)
            print("저장:", path.name)


if __name__ == "__main__":
    if sys.argv[1] == "scene":
        scene(Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4], int(sys.argv[5]) if len(sys.argv) > 5 else 4)
        sys.exit(0)
    if sys.argv[1] == "states":
        states(Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]), int(sys.argv[5]) if len(sys.argv) > 5 else 2,
               sys.argv[6].split(',') if len(sys.argv) > 6 else None)
        sys.exit(0)
    if sys.argv[1] == "sheet":
        sheet(Path(sys.argv[2]))
        sys.exit(0)
    if sys.argv[1] == "build":
        build({a.split("=")[0]: Path(a.split("=", 1)[1]) for a in sys.argv[2:]})
        sys.exit(0)
    if sys.argv[1] == "ref":
        refine(
            Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]),
            int(sys.argv[5]) if len(sys.argv) > 5 else 2,
            [float(x) for x in (sys.argv[6] if len(sys.argv) > 6 else "0.5,0.65").split(",")],
        )
        sys.exit(0)
    if sys.argv[1] != "gen":
        sys.exit(__doc__)
    generate(
        Path(sys.argv[2]), Path(sys.argv[3]),
        int(sys.argv[4]) if len(sys.argv) > 4 else 6,
        float(sys.argv[5]) if len(sys.argv) > 5 else 0.3,
    )
