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
        """width = (뿌리 굵기, 끝 굵기). 윤곽을 먼저 칠하고 그 위에 면을 칠한다."""
        line = scale(smooth(points, 40))
        for color, extra in ((LINE, 12), (fill, 0)):
            for i, (x, y) in enumerate(line):
                r = (width[0] + (width[1] - width[0]) * i / (len(line) - 1) + extra) * S / 2
                d.ellipse((x - r, y - r, x + r, y + r), fill=color)

    def shape(points, fill, outline=7):
        closed = scale(smooth([*points, points[0]]))
        d.polygon(closed, fill=fill)
        d.line(closed, fill=LINE, width=outline * S, joint="curve")

    # 좌표는 200x230 틀 기준: 옆에서 본 오른손. 손목이 아래, 엄지가 위, 손가락은 왼쪽으로 말린다.
    at = lambda pts: [(x * 4.2 + 90, y * 4.2 + 10) for x, y in pts]
    # 엄지 아래로 손가락 네 개: 새끼 → 약지 → 중지 → 검지 순서로 겹쳐 그린다
    finger(at([(96, 124), (72, 133), (54, 131), (42, 123)]), (66, 54), SHADE)
    finger(at([(98, 108), (72, 116), (47, 113), (31, 103)]), (74, 60), GLOVE)
    finger(at([(100, 92), (70, 97), (41, 93), (23, 82)]), (78, 62), GLOVE)
    finger(at([(102, 74), (72, 77), (43, 71), (26, 60)]), (80, 62), GLOVE)
    # 손바닥과 손등
    shape(at([(80, 58), (102, 40), (126, 48), (134, 68), (133, 100), (140, 128), (158, 165), (170, 196),
              (140, 204), (110, 202), (96, 172), (90, 145), (80, 126), (82, 90)]), GLOVE)
    # 엄지: 손목 쪽에서 올라와 왼쪽 위로 매끈하게 뻗는다
    finger(at([(122, 112), (112, 62), (80, 34), (38, 26)]), (130, 66), GLOVE)
    # 엄지 뿌리의 둥근 윤곽은 손바닥에 녹인다
    d.polygon(scale([(536, 440), (648, 440), (668, 500), (650, 556), (590, 572), (540, 540), (534, 480)]), fill=GLOVE)
    # 엄지 두덩의 주름
    d.line(scale(smooth(at([(112, 96), (106, 122), (110, 150), (124, 180)]))), fill=LINE, width=4 * S)
    # 흰 셔츠, 붉은 소맷단, 검은 코트 소매: 아래로 빠진다
    shape(at([(106, 188), (168, 180), (178, 204), (112, 214)]), (236, 232, 224))
    shape(at([(108, 204), (176, 196), (190, 226), (118, 236)]), (150, 20, 36))
    shape(at([(112, 226), (188, 218), (214, 270), (130, 280)]), (34, 28, 34))
    d.ellipse(scale(at([(168, 230), (178, 240)])), fill=(201, 162, 74), outline=LINE, width=4 * S)

    img.resize((W, H), Image.LANCZOS).save(path)


if __name__ == "__main__":
    main(sys.argv[1])
