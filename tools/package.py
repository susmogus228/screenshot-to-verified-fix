"""Build a deterministic skill archive from the runtime allowlist."""
from pathlib import Path
import zipfile
import hashlib

root = Path(__file__).resolve().parents[1]
name = "screenshot-to-verified-fix"
source = root / "skills" / name
files = [
    "SKILL.md", "agents/openai.yaml", "examples/checkout.html",
    "examples/checkout.json", "references/example.md", "references/usage.md",
    "scripts/demo.mjs", "scripts/probe.mjs", "scripts/verify.mjs",
]
target = root / "outputs" / (name + ".zip")
target.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(target, "w") as archive:
    for relative in files:
        path = source / relative
        if not path.resolve().is_relative_to(source) or path.is_symlink():
            raise ValueError(relative)
        item = zipfile.ZipInfo(relative, (2026, 1, 1, 0, 0, 0))
        item.create_system = 3
        item.external_attr = 0o100644 << 16
        raw = path.read_text(encoding="utf-8").encode("utf-8")
        archive.writestr(item, raw, compress_type=zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(target) as archive:
    assert archive.namelist() == files and not archive.testzip()
    for name in files:
        assert archive.read(name).decode() == (source / name).read_text(encoding="utf-8")
print(hashlib.sha256(target.read_bytes()).hexdigest(), target)
