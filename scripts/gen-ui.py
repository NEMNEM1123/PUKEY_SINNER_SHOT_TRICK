"""UI 그림(카드 프레임, 카드 뒷면, 액자 테두리, 종이 버튼)을 ComfyUI 로 뽑는다. 키워드만 쓴다. ART 폴더는 읽기만 한다.

  python scripts/gen-ui.py gen <ART 폴더> <후보 저장 폴더> <종류|all> [장수]
  종류: card_frame, card_back, frame, button
"""
import json
import random
import sys
import time
from pathlib import Path

import requests

COMFY = "http://127.0.0.1:8188"
STYLE = "masterpiece, best quality, amazing quality, no humans, flat design, game ui asset, symmetrical, centered"
NEG = (
    "human, 1girl, 1boy, face, character, text, letters, watermark, signature, logo, rose, flower, thorns, "
    "clock, clock face, gears in center, leaves in center, tape, hanging, scroll, banner, kanji, calligraphy, worst quality, low quality, lowres, blurry, sketch, cropped, perspective, 3d render"
)
KINDS = {
    # 이름: (가로, 세로, 프롬프트)
    "card_frame": (768, 1152, "ornate vertical playing card border, empty center, antique brass and dark iron frame, clockwork gears in corners, "
                              "golden branch leaves along the edges, small flame ornament at top center, four small round gem sockets in a row at the top, "
                              "dark red enamel inner edge, front view, blank black center"),
    "card_back": (768, 1152, "vertical playing card back design, ornate symmetrical pattern, large clock face in the center, roman numerals, "
                             "burning flame around the clock, gears, golden branch border, dark red and gold, front view"),
    "frame": (1344, 768, "(picture frame only:1.4), ornate rectangular border frame, (completely empty center:1.5), (flat black center:1.4), aged dark iron and brass, "
                         "clockwork gears and cogs only in the four corners, golden branch leaves along the border, riveted metal, front view"),
    "button": (1024, 512, "(seamless paper texture:1.5), flat lay, close-up, full frame, aged dark grey stained parchment, fibers, ink stains, "
                          "no edges, no border, no objects, no writing, uniform surface"),
}


def gen(art: Path, out: Path, kind: str, count: int) -> None:
    base = json.loads((art / "base_api.json").read_text(encoding="utf-8"))
    style = json.loads((art / "lora_config.json").read_text(encoding="utf-8")).get("style_lora") or {}
    w, h, prompt = KINDS[kind]
    out.mkdir(parents=True, exist_ok=True)
    jobs = []
    for i in range(1, count + 1):
        wf = json.loads(json.dumps(base))
        wf["3"]["inputs"]["text"] = f"{prompt}, {STYLE}"
        wf["4"]["inputs"]["text"] = NEG
        wf["6"]["inputs"]["seed"] = seed = random.randint(0, 2**32 - 1)
        wf["5"]["inputs"].update(width=w, height=h, batch_size=1)
        wf["2"]["inputs"].update(strength_model=0.0, strength_clip=0.0)  # 캐릭터 로라 끔
        if style.get("lora"):
            wf["2"]["inputs"]["lora_name"] = style["lora"]
            wf["11"]["inputs"].update(lora_name=style["lora"], strength_model=0.3, strength_clip=0.3)
        wf["8"]["inputs"]["filename_prefix"] = f"psst_ui_{kind}"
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
            path = out / f"{kind}_c{i}_seed{seed}.png"
            path.write_bytes(data)
            print("저장:", path)


if __name__ == "__main__":
    if len(sys.argv) < 5 or sys.argv[1] != "gen":
        sys.exit(__doc__)
    art, out, kind = Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4]
    count = int(sys.argv[5]) if len(sys.argv) > 5 else 4
    for k in (KINDS if kind == "all" else [kind]):
        gen(art, out, k, count)
