"""从 Bal 扩展 DLL 的内嵌 zip 资源中解出 .wixlib（供 wix build 直接链接）。
背景：WiX 5.0.2 以裸 DLL 方式 -ext 时，Burn 标准 BA 的 bas.wixlib 未被自动解链
（见 RUNLOG 卡2）；此脚本用 DLL 自带的内嵌资源补齐，属同一工具链数据的显式提取。
"""
import io
import os
import zipfile

DLL = r"G:\File\Project\FarHand\_tools_install\ext\wixext5\WixToolset.BootstrapperApplications.wixext.dll"
OUT = r"G:\File\Project\FarHand\_tools_install\ext\wixlibs"

data = open(DLL, "rb").read()
os.makedirs(OUT, exist_ok=True)

off = 0
candidates = 0
extracted = 0
while True:
    i = data.find(b"PK\x03\x04", off)
    if i < 0:
        break
    candidates += 1
    try:
        z = zipfile.ZipFile(io.BytesIO(data[i:]))
        names = z.namelist()
        print("OPEN OK at", i, "entries:", len(names), "first:", names[:3])
        for n in names:
            base = os.path.basename(n)
            if ".wixlib" in base or "wixlib" in n:
                outp = os.path.join(OUT, base)
                with open(outp, "wb") as f:
                    f.write(z.read(n))
                extracted += 1
                print("EXTRACTED", n, "->", outp)
    except Exception as e:
        print("skip at", i, type(e).__name__, str(e)[:80])
    off = i + 4

print(f"zip candidates: {candidates}, extracted: {extracted}")
