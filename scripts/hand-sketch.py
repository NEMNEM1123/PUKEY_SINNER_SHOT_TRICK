"""잔을 쥐듯 손가락을 말고 가만히 세워 둔 오른손 밑그림. gen-hands.py 의 img2img 입력으로 쓴다.

  python scripts/hand-sketch.py <저장할.png>
"""
import sys

from PIL import Image, ImageDraw

W, H, S = 1024, 1024, 3  # S 배로 그려 줄여서 선을 매끈하게
BG, LINE = (190, 190, 190), (20, 16, 18)
GLOVE, SHADE = (244, 242, 238), (200, 198, 200)


def smooth(points, steps=16):
    """점들을 지나는 부드러운 곡선(Catmull-Rom)."""
    p = [points[0], *points, points[-1]]
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for i in range(steps):
            t = i / steps
            out.append(tuple(
                0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t
                       + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)
                for k in range(2)))
    out.append(points[-1])
    return out


def main(path):
    img = Image.new("RGB", (W * S, H * S), BG)
    d = ImageDraw.Draw(img)
    scale = lambda pts: [(x * S, y * S) for x, y in pts]

    def finger(points, width, fill):
        for color, size in ((LINE, width + 12), (fill, width)):
            line = scale(smooth(points))
            r = size * S / 2
            for x, y in line:
                d.ellipse((x - r, y - r, x + r, y + r), fill=color)

    def shape(points, fill, outline=7):
        closed = scale(smooth([*points, points[0]]))
        d.polygon(closed, fill=fill)
        d.line(closed, fill=LINE, width=outline * S, joint="curve")

    # 좌표는 200x230 틀 기준: 옆에서 본 오른손. 손목이 아래, 엄지가 위, 손가락은 왼쪽으로 말린다.
    at = lambda pts: [(x * 4.2 + 90, y * 4.2 + 10) for x, y in pts]
    # 약지·새끼 → 중지 → 검지
    finger(at([(82, 100), (60, 112), (40, 108), (34, 99)]), 62, SHADE)
    finger(at([(88, 88), (62, 98), (38, 96), (22, 84)]), 74, SHADE)
    finger(at([(95, 72), (66, 80), (36, 77), (17, 66)]), 82, GLOVE)
    # 손바닥과 손등
    shape(at([(66, 58), (98, 40), (124, 46), (134, 66), (133, 100), (140, 128), (158, 165), (170, 196),
              (140, 204), (110, 202), (94, 172), (84, 140), (70, 116), (76, 84)]), GLOVE)
    # 엄지: 위에서 왼쪽 위로 뻗어 검지 끝과 마주 본다
    finger(at([(114, 62), (84, 48), (60, 40), (36, 30)]), 92, GLOVE)
    finger(at([(36, 30), (26, 36)]), 70, GLOVE)
    # 엄지 뿌리의 주름
    d.line(scale(smooth(at([(96, 66), (108, 90), (110, 124), (122, 156)]))), fill=LINE, width=4 * S)
    # 흰 셔츠, 붉은 소맷단, 검은 코트 소매: 아래로 빠진다
    shape(at([(106, 188), (168, 180), (178, 204), (112, 214)]), (236, 232, 224))
    shape(at([(108, 204), (176, 196), (190, 226), (118, 236)]), (150, 20, 36))
    shape(at([(112, 226), (188, 218), (214, 270), (130, 280)]), (34, 28, 34))
    d.ellipse(scale(at([(168, 230), (178, 240)])), fill=(201, 162, 74), outline=LINE, width=4 * S)

    img.resize((W, H), Image.LANCZOS).save(path)


if __name__ == "__main__":
    main(sys.argv[1])
