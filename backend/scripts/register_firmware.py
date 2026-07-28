"""Register a trusted, locally built firmware release.

This deliberately remains a developer/admin CLI because the application has no
administrator role suitable for accepting executable firmware uploads.
"""
import argparse
import hashlib
from pathlib import Path
import shutil
import sys


BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from app.config import settings  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.firmware_types import FirmwareChannel  # noqa: E402
from app.models import FirmwareRelease  # noqa: E402
from app.services.firmware import (  # noqa: E402
    SAFE_HARDWARE_PATTERN,
    parse_semver,
)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(128 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("firmware", type=Path, help="Path to the compiled .bin")
    result.add_argument("--version", required=True)
    result.add_argument("--hardware", default="esp32-generic")
    result.add_argument(
        "--channel",
        choices=[item.value for item in FirmwareChannel],
        default=FirmwareChannel.STABLE.value,
    )
    result.add_argument("--minimum-current-version")
    result.add_argument("--notes", default="")
    result.add_argument("--disabled", action="store_true")
    return result


def main() -> int:
    args = parser().parse_args()
    source = args.firmware.expanduser().resolve()
    if not source.is_file() or source.suffix.lower() != ".bin":
        raise SystemExit("Firmware must be an existing .bin file.")
    parse_semver(args.version)
    if args.minimum_current_version:
        parse_semver(args.minimum_current_version)
    if not SAFE_HARDWARE_PATTERN.fullmatch(args.hardware):
        raise SystemExit("Hardware ID must contain only lowercase letters, numbers, ._-")
    size = source.stat().st_size
    if size <= 0 or size > settings.firmware_max_bytes:
        raise SystemExit(
            f"Firmware size must be between 1 and {settings.firmware_max_bytes} bytes."
        )
    checksum = sha256_file(source)
    destination_name = (
        f"{args.hardware}-{args.version}-{checksum[:12]}.bin"
    )
    storage = settings.firmware_storage_dir
    storage.mkdir(parents=True, exist_ok=True)
    destination = (storage / destination_name).resolve()
    if destination.parent != storage.resolve():
        raise SystemExit("Generated firmware destination escaped the storage directory.")
    if destination.exists():
        if sha256_file(destination) != checksum:
            raise SystemExit("Destination exists with different contents.")
    else:
        shutil.copyfile(source, destination)

    with SessionLocal() as db:
        existing = db.query(FirmwareRelease).filter(
            FirmwareRelease.hardware_model == args.hardware,
            FirmwareRelease.version == args.version,
            FirmwareRelease.channel == args.channel,
        ).one_or_none()
        if existing:
            if existing.sha256 != checksum:
                raise SystemExit(
                    "That target/version/channel is already registered with a different hash."
                )
            print(f"Release already registered: id={existing.id} sha256={checksum}")
            return 0
        release = FirmwareRelease(
            version=args.version,
            release_notes=args.notes,
            file_name=destination_name,
            sha256=checksum,
            file_size=size,
            hardware_model=args.hardware,
            minimum_current_version=args.minimum_current_version,
            channel=args.channel,
            enabled=not args.disabled,
        )
        db.add(release)
        db.commit()
        db.refresh(release)
        print(
            f"Registered release id={release.id} version={release.version} "
            f"target={release.hardware_model} bytes={size} sha256={checksum}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
