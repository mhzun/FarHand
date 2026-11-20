"""lcov 行覆盖摘要（Flutter coverage/lcov.info → 控制台汇总）。"""
import io

LCOV = r"G:\File\Project\FarHand\client\coverage\lcov.info"
tot = 0
hit = 0
per = {}
cur = None
lf = 0
lh = 0
for line in io.open(LCOV, encoding="utf-8"):
    line = line.strip()
    if line.startswith("SF:"):
        cur = line[3:].replace("\\", "/").replace("G:/File/Project/FarHand/client/", "")
        lf = 0
        lh = 0
    elif line.startswith("LF:"):
        lf = int(line[3:])
    elif line.startswith("LH:"):
        lh = int(line[3:])
    elif line.startswith("end_of_record"):
        if cur:
            per[cur] = (lh, lf)
            tot += lf
            hit += lh
for k in sorted(per):
    l, f = per[k]
    print(f"{k}: {l}/{f} = {l * 100 // max(1, f)}%")
print(f"TOTAL: {hit}/{tot} = {hit * 100.0 / max(1, tot):.1f}%")
