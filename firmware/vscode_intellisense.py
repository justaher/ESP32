"""Sinh .vscode/c_cpp_properties.json cho VS Code (C/C++ IntelliSense) từ mọi project PlatformIO trong firmware/.

Vì sao cần: VS Code chỉ đọc .vscode/ ở THƯ MỤC ĐANG MỞ (ESP32-main hoặc ESP32), còn PlatformIO chỉ sinh cấu hình
bên trong từng project. Mở cả repo thì IntelliSense không thấy Arduino.h, PZEM004Tv30.h (-> WProgram.h vì thiếu
define ARDUINO), LoRa_E32.h (-> SoftwareSerial.h vì thiếu define ESP32)... Script này hỏi PlatformIO đường dẫn
include/define thật của từng project (`pio project metadata`) rồi gộp thành một cấu hình dùng chung.

Chạy lại sau khi thêm thư viện / project hoặc nâng phiên bản platform:
    python firmware/vscode_intellisense.py            # ghi vào ESP32/.vscode và ESP32-main/.vscode
    python firmware/vscode_intellisense.py --workspace <thư mục mở trong VS Code>
Yêu cầu: đã build mỗi project ít nhất một lần (`pio run`) để có .pio/libdeps.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

FIRMWARE = Path(__file__).resolve().parent
REPO = FIRMWARE.parent
HOME = Path.home()


def find_pio() -> str:
    for cand in (shutil.which("pio"), shutil.which("platformio"),
                 HOME / ".platformio/penv/Scripts/pio.exe", HOME / ".platformio/penv/bin/pio"):
        if cand and Path(cand).exists():
            return str(cand)
    sys.exit("Không tìm thấy PlatformIO Core (pio). Cài PlatformIO IDE hoặc thêm pio vào PATH.")


def projects() -> list[Path]:
    return sorted(p.parent for p in FIRMWARE.rglob("platformio.ini") if ".pio" not in p.parts)


def metadata(pio: str, project: Path) -> dict:
    out = subprocess.run([pio, "project", "metadata", "-d", str(project), "--json-output"],
                         capture_output=True, text=True, encoding="utf-8")
    if out.returncode:
        raise RuntimeError(f"{project}: {out.stderr.strip() or out.stdout.strip()}")
    data = json.loads(out.stdout)
    return next(iter(data.values()))  # môi trường đầu tiên (esp32dev)


def portable(path: str, workspace: Path) -> str:
    """Đường dẫn trong workspace -> ${workspaceFolder}/..., trong thư mục người dùng -> ${env:USERPROFILE}/..."""
    p = Path(path).resolve()
    for base, var in ((workspace, "${workspaceFolder}"), (HOME, "${env:USERPROFILE}" if os.name == "nt" else "${env:HOME}")):
        try:
            return f"{var}/{p.relative_to(base).as_posix()}"
        except ValueError:
            pass
    return p.as_posix()


def build_config(metas: list[tuple[Path, dict]], workspace: Path) -> dict:
    includes: list[str] = []
    defines: dict[str, str] = {}
    libs: set[str] = set()
    for project, m in metas:
        inc = m["includes"]
        for path in [*inc.get("build", []), *inc.get("compatlib", []), *inc.get("toolchain", [])]:
            # Thư mục mã nguồn của project không đưa vào: #include "protocol.h" tự tìm cạnh file đang mở,
            # nếu thêm thì các project có protocol.h khác nhau sẽ lẫn sang nhau.
            if Path(path).resolve() in (project.resolve(), (project / "src").resolve()):
                continue
            parts = Path(path).parts
            if "libdeps" in parts:  # mỗi thư viện (PZEM, LoRa_E32, ArduinoJson) chỉ lấy một bản
                lib = parts[parts.index("libdeps") + 2] if len(parts) > parts.index("libdeps") + 2 else path
                if lib in libs:
                    continue
                libs.add(lib)
            ip = portable(path, workspace)
            if ip not in includes:
                includes.append(ip)
        for d in m["defines"]:
            defines.setdefault(d.split("=", 1)[0], d)
    first = metas[0][1]
    flags = first["cxx_flags"] if isinstance(first["cxx_flags"], list) else first["cxx_flags"].split()
    std = next((f.split("=", 1)[1] for f in flags if f.startswith("-std=")), "gnu++11")
    std = {"gnu++0x": "gnu++11", "gnu++1y": "gnu++14", "gnu++1z": "gnu++17", "gnu++2a": "gnu++20"}.get(std, std)
    arduino_h = next((i for i in includes if i.endswith("cores/esp32")), None)
    config = {
        "name": "ESP32 (PlatformIO)",
        "includePath": includes,
        "browse": {"path": includes, "limitSymbolsToIncludedHeaders": True},
        "defines": list(defines.values()),
        "compilerPath": portable(first["cxx_path"], workspace),
        "compilerArgs": [f for f in flags if f.startswith("-m")],
        "cStandard": "gnu99",
        "cppStandard": std,
    }
    if arduino_h:
        # .ino được PlatformIO tự thêm #include <Arduino.h>; IntelliSense cũng cần biết.
        config["forcedInclude"] = [f"{arduino_h}/Arduino.h"]
    return {"configurations": [config], "version": 4}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--workspace", action="append", type=Path,
                    help="thư mục mở trong VS Code (mặc định: ESP32 và thư mục cha ESP32-main)")
    args = ap.parse_args()
    workspaces = args.workspace or [REPO, REPO.parent]
    pio = find_pio()
    metas = []
    for project in projects():
        if not (project / ".pio" / "libdeps").exists() and "lib_deps" in (project / "platformio.ini").read_text("utf-8"):
            print(f"! {project.relative_to(REPO)}: chưa có .pio/libdeps, hãy chạy `pio run` trong project này trước")
        metas.append((project, metadata(pio, project)))
        print(f"  {project.relative_to(REPO).as_posix()}")
    for ws in workspaces:
        target = ws.resolve() / ".vscode" / "c_cpp_properties.json"
        target.parent.mkdir(exist_ok=True)
        target.write_text(json.dumps(build_config(metas, ws.resolve()), indent=2, ensure_ascii=False) + "\n", "utf-8")
        print(f"-> {target}")


if __name__ == "__main__":
    main()
