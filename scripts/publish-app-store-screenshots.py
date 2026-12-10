#!/usr/bin/env python3
"""Inspect and sync iOS App Store Connect screenshots across localizations."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import re
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

DEFAULT_APP_ID = "6792625631"
API_ROOT = "https://api.appstoreconnect.apple.com"
PRIMARY_DISPLAY_TYPE = "APP_IPHONE_65"
IPAD_DISPLAY_TYPE = "APP_IPAD_PRO_3GEN_129"
ACCEPTED_65_DIMENSIONS = {(1242, 2688), (1284, 2778)}
ACCEPTED_IPAD_129_DIMENSIONS = {(2048, 2732)}
EDITABLE_STATES = {
    "PREPARE_FOR_SUBMISSION",
    "DEVELOPER_REJECTED",
    "REJECTED",
    "METADATA_REJECTED",
    "INVALID_BINARY",
}

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_APP_STORE_DIR = PROJECT_ROOT / "apps/mobile/store-assets/app-store"
VERSION_XCCONFIG_PATH = PROJECT_ROOT / "apps/ios/Config/Version.xcconfig"


def load_jwt():
    try:
        import jwt  # type: ignore

        return jwt
    except ImportError:
        import subprocess

        subprocess.check_call(
            [sys.executable, "-m", "pip", "install", "PyJWT", "cryptography", "-q"],
            stdout=subprocess.DEVNULL,
        )
        import jwt  # type: ignore

        return jwt


def natural_key(path: Path) -> list:
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\d+)", path.name)]


def read_default_marketing_version() -> str:
    text = VERSION_XCCONFIG_PATH.read_text(encoding="utf-8")
    match = re.search(r"^MARKETING_VERSION\s*=\s*(\S+)", text, re.MULTILINE)
    if not match:
        raise SystemExit("apps/ios/Config/Version.xcconfig is missing MARKETING_VERSION")
    return match.group(1)


def inspect_image_header(file_path: Path) -> tuple[str, int, int, bool]:
    data = file_path.read_bytes()
    if len(data) < 24:
        raise SystemExit(f"Image file is too small: {file_path}")
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        width, height, bit_depth, color_type = struct.unpack(">IIBB", data[16:26])
        has_alpha = color_type in (4, 6) or b"tRNS" in data[:4096]
        return ("png", width, height, has_alpha)
    if data[:2] == b"\xff\xd8":
        index = 2
        while index < len(data) - 9:
            if data[index] != 0xFF:
                index += 1
                continue
            marker = data[index + 1]
            while marker == 0xFF and index + 2 < len(data):
                index += 1
                marker = data[index + 1]
            if marker in (0xD8, 0xD9):
                index += 2
                continue
            length = struct.unpack(">H", data[index + 2 : index + 4])[0]
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                height, width = struct.unpack(">HH", data[index + 5 : index + 9])
                return ("jpeg", width, height, False)
            index += 2 + length
    raise SystemExit(f"Unsupported or unreadable image format: {file_path}")


def collect_local_screenshots(app_store_dir: Path) -> dict[str, list[Path]]:
    iphone_pattern = re.compile(r"^iphone-6\.5-\d+.*\.(?:jpe?g|png)$", re.IGNORECASE)
    ipad_pattern = re.compile(r"^ipad-pro-129-\d+.*\.(?:jpe?g|png)$", re.IGNORECASE)

    def scan(directory: Path, pattern: re.Pattern[str], accepted: set[tuple[int, int]], label: str) -> list[Path]:
        if not directory.is_dir():
            return []
        files = sorted(
            [entry for entry in directory.iterdir() if entry.is_file() and pattern.match(entry.name)],
            key=natural_key,
        )
        for shot in files:
            fmt, width, height, has_alpha = inspect_image_header(shot)
            if has_alpha:
                raise SystemExit(f"App Store screenshot must not have alpha channel: {shot}")
            if (width, height) not in accepted:
                raise SystemExit(
                    f"App Store {label} screenshot {shot} has invalid dimensions {width}x{height}; "
                    f"expected one of {sorted(accepted)} ({fmt})"
                )
        return files

    zh_files = scan(app_store_dir, iphone_pattern, ACCEPTED_65_DIMENSIONS, "6.5-inch")
    en_files = scan(app_store_dir / "en-US", iphone_pattern, ACCEPTED_65_DIMENSIONS, "6.5-inch")
    zh_ipad = scan(app_store_dir, ipad_pattern, ACCEPTED_IPAD_129_DIMENSIONS, "iPad Pro 12.9-inch")
    en_ipad = scan(app_store_dir / "en-US", ipad_pattern, ACCEPTED_IPAD_129_DIMENSIONS, "iPad Pro 12.9-inch")
    if not (1 <= len(zh_files) <= 10):
        raise SystemExit(f"Expected 1..10 screenshots in {app_store_dir}, found {len(zh_files)}")
    if en_files and not (1 <= len(en_files) <= 10):
        raise SystemExit(f"Expected 0 or 1..10 screenshots in {app_store_dir / 'en-US'}, found {len(en_files)}")
    return {
        "zh": zh_files,
        "default": en_files if en_files else zh_files,
        "zh_ipad": zh_ipad,
        "default_ipad": en_ipad if en_ipad else zh_ipad,
    }


def ipad_screenshots_for_locale(bundles: dict[str, list[Path]], locale: str) -> list[Path]:
    return bundles["zh_ipad"] if locale.lower().startswith("zh") else bundles["default_ipad"]


def screenshots_for_locale(bundles: dict[str, list[Path]], locale: str) -> list[Path]:
    return bundles["zh"] if locale.lower().startswith("zh") else bundles["default"]


class AppStoreConnect:
    def __init__(self) -> None:
        self.app_id = os.environ.get("ASC_APP_ID", DEFAULT_APP_ID).strip()
        self.issuer = (
            os.environ.get("ASC_API_ISSUER")
            or os.environ.get("APP_STORE_CONNECT_API_ISSUER_ID")
            or ""
        ).strip()
        self.key_id = (
            os.environ.get("ASC_API_KEY_ID")
            or os.environ.get("APP_STORE_CONNECT_API_KEY_ID")
            or ""
        ).strip()
        raw_key = (
            os.environ.get("ASC_API_KEY_BASE64")
            or os.environ.get("APP_STORE_CONNECT_API_KEY_P8_BASE64")
            or ""
        ).strip()
        if not (self.issuer and self.key_id and raw_key):
            raise SystemExit("ASC_API_ISSUER, ASC_API_KEY_ID, and ASC_API_KEY_BASE64 are required")
        self.private_key = base64.b64decode(raw_key).decode()
        self.jwt = load_jwt()
        self.token = None
        self.token_exp = 0

    def ensure_token(self) -> str:
        now = int(time.time())
        if self.token and now < self.token_exp - 60:
            return self.token
        self.token_exp = now + 15 * 60
        encoded = self.jwt.encode(
            {"iss": self.issuer, "iat": now, "exp": self.token_exp, "aud": "appstoreconnect-v1"},
            self.private_key,
            algorithm="ES256",
            headers={"kid": self.key_id, "typ": "JWT"},
        )
        self.token = encoded.decode() if isinstance(encoded, bytes) else encoded
        return self.token

    def invalidate_token(self) -> None:
        self.token = None
        self.token_exp = 0

    def request(self, method: str, path_or_url: str, body=None, attempts: int = 5):
        url = path_or_url if path_or_url.startswith("http") else API_ROOT + path_or_url
        last_error = None
        for attempt in range(1, attempts + 1):
            req = urllib.request.Request(
                url,
                data=None if body is None else json.dumps(body).encode("utf-8"),
                method=method,
            )
            req.add_header("Authorization", f"Bearer {self.ensure_token()}")
            if body is not None:
                req.add_header("Content-Type", "application/json")
            try:
                with urllib.request.urlopen(req, timeout=60) as response:
                    payload = response.read().decode("utf-8")
                    return json.loads(payload) if payload else {}
            except urllib.error.HTTPError as error:
                details = error.read().decode("utf-8")
                last_error = f"App Store Connect API {method} {path_or_url} failed ({error.code}): {details}"
                if error.code in (401, 429, 500, 502, 503, 504) and attempt < attempts:
                    if error.code == 401:
                        self.invalidate_token()
                    time.sleep(min(30, 2**attempt))
                    continue
                raise SystemExit(last_error)
        raise SystemExit(last_error or f"App Store Connect API {method} {path_or_url} failed")

    def collect(self, path: str) -> list:
        items = []
        next_path = path
        while next_path:
            payload = self.request("GET", next_path)
            items.extend(payload.get("data") or [])
            next_path = (payload.get("links") or {}).get("next")
        return items


def upload_chunk(operation: dict, data: bytes) -> None:
    url = operation["url"]
    method = operation.get("method", "PUT")
    offset = int(operation.get("offset", 0))
    length = int(operation.get("length", len(data)))
    chunk = data[offset : offset + length]
    headers = {
        header["name"]: header["value"]
        for header in (operation.get("requestHeaders") or [])
        if header.get("name") and header.get("value") is not None
    }
    last_error = None
    for attempt in range(1, 5):
        req = urllib.request.Request(url, data=chunk, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                if 200 <= resp.status < 300:
                    return
                last_error = f"HTTP {resp.status}"
        except urllib.error.HTTPError as err:
            last_error = f"HTTP {err.code}: {err.read().decode('utf-8', errors='replace')}"
        except Exception as err:  # noqa: BLE001
            last_error = str(err)
        if attempt < 4:
            time.sleep(2**attempt)
    raise SystemExit(f"Screenshot binary chunk upload failed: {last_error}")


def cancel_waiting_review_submission(client: AppStoreConnect, version_id: str, version_string: str) -> str:
    query = urllib.parse.urlencode(
        {
            "filter[platform]": "IOS",
            "filter[state]": "WAITING_FOR_REVIEW",
            "fields[reviewSubmissions]": "state,appStoreVersionForReview",
            "include": "appStoreVersionForReview",
            "limit": 50,
        }
    )
    submissions = client.request("GET", f"/v1/apps/{client.app_id}/reviewSubmissions?{query}").get("data") or []
    matching = [
        sub
        for sub in submissions
        if (((sub.get("relationships") or {}).get("appStoreVersionForReview") or {}).get("data") or {}).get("id")
        == version_id
    ]
    if len(matching) != 1:
        raise SystemExit(
            f"Expected 1 WAITING_FOR_REVIEW submission for {version_string} ({version_id}), found {len(matching)}"
        )
    submission_id = matching[0]["id"]
    items_query = urllib.parse.urlencode(
        {"fields[reviewSubmissionItems]": "state,appStoreVersion", "include": "appStoreVersion", "limit": 50}
    )
    items = client.request("GET", f"/v1/reviewSubmissions/{submission_id}/items?{items_query}").get("data") or []
    if len(items) != 1 or (
        (((items[0].get("relationships") or {}).get("appStoreVersion") or {}).get("data") or {}).get("id")
        != version_id
    ):
        raise SystemExit(f"Refusing to cancel review submission {submission_id}: unexpected submission items")

    client.request(
        "PATCH",
        f"/v1/reviewSubmissions/{submission_id}",
        {"data": {"type": "reviewSubmissions", "id": submission_id, "attributes": {"canceled": True}}},
    )
    for _ in range(20):
        ver = client.request("GET", f"/v1/appStoreVersions/{version_id}?fields[appStoreVersions]=appStoreState")
        state = ((ver.get("data") or {}).get("attributes") or {}).get("appStoreState")
        if state in EDITABLE_STATES:
            return submission_id
        time.sleep(3)
    raise SystemExit(f"Timed out waiting for App Store version {version_string} to become editable after cancel")


def submit_version_for_review(client: AppStoreConnect, version_id: str) -> dict:
    created = client.request(
        "POST",
        "/v1/reviewSubmissions",
        {
            "data": {
                "type": "reviewSubmissions",
                "attributes": {"platform": "IOS"},
                "relationships": {
                    "app": {"data": {"type": "apps", "id": client.app_id}},
                },
            }
        },
    )["data"]
    submission_id = created["id"]
    client.request(
        "POST",
        "/v1/reviewSubmissionItems",
        {
            "data": {
                "type": "reviewSubmissionItems",
                "relationships": {
                    "reviewSubmission": {"data": {"type": "reviewSubmissions", "id": submission_id}},
                    "appStoreVersion": {"data": {"type": "appStoreVersions", "id": version_id}},
                },
            }
        },
    )
    submitted = client.request(
        "PATCH",
        f"/v1/reviewSubmissions/{submission_id}",
        {"data": {"type": "reviewSubmissions", "id": submission_id, "attributes": {"submitted": True}}},
    )["data"]
    return {
        "submissionId": submission_id,
        "state": (submitted.get("attributes") or {}).get("state"),
    }


def upload_screenshot(client: AppStoreConnect, set_id: str, file_path: Path) -> str:
    raw = file_path.read_bytes()
    md5_hex = hashlib.md5(raw).hexdigest()
    reserved = client.request(
        "POST",
        "/v1/appScreenshots",
        {
            "data": {
                "type": "appScreenshots",
                "attributes": {"fileName": file_path.name, "fileSize": len(raw)},
                "relationships": {
                    "appScreenshotSet": {"data": {"type": "appScreenshotSets", "id": set_id}},
                },
            }
        },
    )["data"]
    shot_id = reserved["id"]
    operations = (reserved.get("attributes") or {}).get("uploadOperations") or []
    if not operations:
        raise SystemExit(f"App Store Connect returned no uploadOperations for {file_path.name}")
    for op in operations:
        upload_chunk(op, raw)
    client.request(
        "PATCH",
        f"/v1/appScreenshots/{shot_id}",
        {
            "data": {
                "type": "appScreenshots",
                "id": shot_id,
                "attributes": {"uploaded": True, "sourceFileChecksum": md5_hex},
            }
        },
    )
    for _ in range(45):
        current = client.request(
            "GET",
            f"/v1/appScreenshots/{shot_id}?fields[appScreenshots]=assetDeliveryState,fileName",
        )["data"]
        delivery = (current.get("attributes") or {}).get("assetDeliveryState") or {}
        state = delivery.get("state")
        if state == "COMPLETE":
            return shot_id
        if state == "FAILED":
            raise SystemExit(
                f"App Store Connect failed processing screenshot {file_path.name}: {delivery.get('errors')}"
            )
        time.sleep(2)
    raise SystemExit(f"Timed out waiting for App Store Connect screenshot {file_path.name} to reach COMPLETE")


def sync_localization_screenshots(
    client: AppStoreConnect,
    localization_id: str,
    locale: str,
    files: list[Path],
    ipad_files: list[Path],
    dry_run: bool,
) -> dict:
    sets = client.collect(
        f"/v1/appStoreVersionLocalizations/{localization_id}/appScreenshotSets"
        "?fields[appScreenshotSets]=screenshotDisplayType"
    )
    existing_sets_summary = []
    primary_set_id = None
    ipad_129_set_id = None
    extra_sets = []
    for item in sets:
        display_type = (item.get("attributes") or {}).get("screenshotDisplayType") or ""
        shots = client.collect(
            f"/v1/appScreenshotSets/{item['id']}/appScreenshots?fields[appScreenshots]=fileName,assetDeliveryState"
        )
        existing_sets_summary.append(
            {
                "displayType": display_type,
                "count": len(shots),
                "files": [(s.get("attributes") or {}).get("fileName") for s in shots],
            }
        )
        if display_type == PRIMARY_DISPLAY_TYPE:
            primary_set_id = item["id"]
        elif display_type == IPAD_DISPLAY_TYPE:
            ipad_129_set_id = item["id"]
            if not ipad_files and shots:
                extra_sets.append((item["id"], display_type, shots))
        elif (display_type.startswith("APP_IPHONE_") or display_type.startswith("APP_IPAD_")) and shots:
            extra_sets.append((item["id"], display_type, shots))

    if dry_run:
        return {
            "locale": locale,
            "existingSets": existing_sets_summary,
            "plannedDisplayType": PRIMARY_DISPLAY_TYPE,
            "plannedFiles": [f.name for f in files],
            "plannedIpadFiles": [f.name for f in ipad_files] if ipad_129_set_id else [],
        }

    if not primary_set_id:
        created_set = client.request(
            "POST",
            "/v1/appScreenshotSets",
            {
                "data": {
                    "type": "appScreenshotSets",
                    "attributes": {"screenshotDisplayType": PRIMARY_DISPLAY_TYPE},
                    "relationships": {
                        "appStoreVersionLocalization": {
                            "data": {"type": "appStoreVersionLocalizations", "id": localization_id}
                        }
                    },
                }
            },
        )["data"]
        primary_set_id = created_set["id"]

    existing_primary_shots = client.collect(
        f"/v1/appScreenshotSets/{primary_set_id}/appScreenshots?fields[appScreenshots]=fileName"
    )
    for shot in existing_primary_shots:
        client.request("DELETE", f"/v1/appScreenshots/{shot['id']}")

    for extra_set_id, _, extra_shots in extra_sets:
        for shot in extra_shots:
            client.request("DELETE", f"/v1/appScreenshots/{shot['id']}")
        try:
            client.request("DELETE", f"/v1/appScreenshotSets/{extra_set_id}")
        except SystemExit:
            pass

    uploaded_ids = []
    for file_path in files:
        shot_id = upload_screenshot(client, primary_set_id, file_path)
        uploaded_ids.append(shot_id)

    client.request(
        "PATCH",
        f"/v1/appScreenshotSets/{primary_set_id}/relationships/appScreenshots",
        {"data": [{"type": "appScreenshots", "id": sid} for sid in uploaded_ids]},
    )

    uploaded_ipad_ids = []
    if ipad_129_set_id and ipad_files:
        existing_ipad_shots = client.collect(
            f"/v1/appScreenshotSets/{ipad_129_set_id}/appScreenshots?fields[appScreenshots]=fileName"
        )
        for shot in existing_ipad_shots:
            client.request("DELETE", f"/v1/appScreenshots/{shot['id']}")
        for file_path in ipad_files:
            shot_id = upload_screenshot(client, ipad_129_set_id, file_path)
            uploaded_ipad_ids.append(shot_id)
        client.request(
            "PATCH",
            f"/v1/appScreenshotSets/{ipad_129_set_id}/relationships/appScreenshots",
            {"data": [{"type": "appScreenshots", "id": sid} for sid in uploaded_ipad_ids]},
        )

    return {
        "locale": locale,
        "existingSets": existing_sets_summary,
        "updatedDisplayType": PRIMARY_DISPLAY_TYPE,
        "uploadedCount": len(uploaded_ids),
        "uploadedFiles": [f.name for f in files],
        "uploadedIpadCount": len(uploaded_ipad_ids),
    }


def bump_patch_version(version_string: str) -> str:
    match = re.match(r"^(\d+)\.(\d+)\.(\d+)$", version_string.strip())
    if not match:
        raise SystemExit(f"Cannot auto-compute next patch version from '{version_string}'")
    major, minor, patch = int(match.group(1)), int(match.group(2)), int(match.group(3))
    return f"{major}.{minor}.{patch + 1}"


def ensure_editable_draft_version(client: AppStoreConnect, base_version_string: str) -> tuple[str, str, bool]:
    query = urllib.parse.urlencode(
        {
            "filter[platform]": "IOS",
            "fields[appStoreVersions]": "platform,versionString,appStoreState",
            "limit": 20,
        }
    )
    all_versions = client.request("GET", f"/v1/apps/{client.app_id}/appStoreVersions?{query}").get("data") or []
    for item in all_versions:
        attrs = item.get("attributes") or {}
        if (attrs.get("appStoreState") or "") in EDITABLE_STATES:
            return (item["id"], attrs.get("versionString") or "", False)

    next_version = bump_patch_version(base_version_string)
    created = client.request(
        "POST",
        "/v1/appStoreVersions",
        {
            "data": {
                "type": "appStoreVersions",
                "attributes": {
                    "platform": "IOS",
                    "versionString": next_version,
                },
                "relationships": {
                    "app": {"data": {"type": "apps", "id": client.app_id}},
                },
            }
        },
    )["data"]
    return (created["id"], next_version, True)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", default="", help="App Store version string (defaults to Version.xcconfig)")
    parser.add_argument("--app-store-dir", default=str(DEFAULT_APP_STORE_DIR))
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--inspect", action="store_true")
    parser.add_argument(
        "--no-pause-waiting-review",
        action="store_true",
        help="Do not cancel & re-submit a WAITING_FOR_REVIEW version",
    )
    parser.add_argument(
        "--no-stage-next-if-live",
        action="store_true",
        help="Do not create/reuse a PREPARE_FOR_SUBMISSION draft when target version is already READY_FOR_SALE",
    )
    return parser


def main(argv: list[str] | None = None) -> None:
    args = build_parser().parse_args(argv)
    version_string = args.version.strip() or read_default_marketing_version()
    app_store_dir = Path(args.app_store_dir).resolve()
    bundles = collect_local_screenshots(app_store_dir)
    dry_run = args.dry_run or args.inspect

    has_creds = bool(
        (os.environ.get("ASC_API_ISSUER") or os.environ.get("APP_STORE_CONNECT_API_ISSUER_ID"))
        and (os.environ.get("ASC_API_KEY_ID") or os.environ.get("APP_STORE_CONNECT_API_KEY_ID"))
        and (os.environ.get("ASC_API_KEY_BASE64") or os.environ.get("APP_STORE_CONNECT_API_KEY_P8_BASE64"))
    )
    if dry_run and not has_creds:
        print(
            json.dumps(
                {
                    "dryRunLocalOnly": True,
                    "version": version_string,
                    "zhScreenshots": [p.name for p in bundles["zh"]],
                    "defaultScreenshots": [p.name for p in bundles["default"]],
                },
                indent=2,
            )
        )
        return

    client = AppStoreConnect()
    query = urllib.parse.urlencode(
        {
            "filter[platform]": "IOS",
            "filter[versionString]": version_string,
            "fields[appStoreVersions]": "platform,versionString,appStoreState,releaseType,build",
            "include": "build",
            "limit": 10,
        }
    )
    versions = client.request("GET", f"/v1/apps/{client.app_id}/appStoreVersions?{query}").get("data") or []
    if len(versions) != 1:
        raise SystemExit(f"Expected 1 iOS App Store version {version_string}, found {len(versions)}")
    version = versions[0]
    version_id = version["id"]
    attrs = version.get("attributes") or {}
    initial_state = attrs.get("appStoreState") or ""
    linked_build_id = (((version.get("relationships") or {}).get("build") or {}).get("data") or {}).get("id")

    localizations = client.collect(
        f"/v1/appStoreVersions/{version_id}/appStoreVersionLocalizations"
        "?fields[appStoreVersionLocalizations]=locale"
    )
    localizations.sort(key=lambda item: (item.get("attributes") or {}).get("locale") or "")

    if dry_run:
        summary = [
            sync_localization_screenshots(
                client,
                loc["id"],
                (loc.get("attributes") or {}).get("locale") or "",
                screenshots_for_locale(bundles, (loc.get("attributes") or {}).get("locale") or ""),
                ipad_screenshots_for_locale(bundles, (loc.get("attributes") or {}).get("locale") or ""),
                dry_run=True,
            )
            for loc in localizations
        ]
        print(
            json.dumps(
                {
                    "committed": False,
                    "version": version_string,
                    "versionId": version_id,
                    "appStoreState": initial_state,
                    "linkedBuildId": linked_build_id,
                    "localizations": summary,
                },
                indent=2,
            )
        )
        return

    canceled_submission_id = None
    resubmitted = None
    staged_draft = None
    target_version_id = version_id
    target_version_string = version_string

    if initial_state == "WAITING_FOR_REVIEW":
        if args.no_pause_waiting_review:
            raise SystemExit(
                f"App Store version {version_string} is WAITING_FOR_REVIEW and --no-pause-waiting-review was set"
            )
        if not linked_build_id:
            raise SystemExit(f"App Store version {version_string} is WAITING_FOR_REVIEW without a linked build")
        canceled_submission_id = cancel_waiting_review_submission(client, version_id, version_string)
    elif initial_state == "READY_FOR_SALE" and not args.no_stage_next_if_live:
        expected_locales = {
            (loc.get("attributes") or {}).get("locale") or ""
            for loc in localizations
            if (loc.get("attributes") or {}).get("locale")
        }
        draft_id, draft_ver, created_new = ensure_editable_draft_version(client, version_string)
        target_version_id = draft_id
        target_version_string = draft_ver
        staged_draft = {
            "draftVersionId": draft_id,
            "draftVersionString": draft_ver,
            "createdNewDraft": created_new,
            "liveVersionAlreadyReadyForSale": version_string,
        }
        for _ in range(15):
            localizations = client.collect(
                f"/v1/appStoreVersions/{target_version_id}/appStoreVersionLocalizations"
                "?fields[appStoreVersionLocalizations]=locale"
            )
            found_locales = {
                (loc.get("attributes") or {}).get("locale") or ""
                for loc in localizations
                if (loc.get("attributes") or {}).get("locale")
            }
            if expected_locales and expected_locales.issubset(found_locales):
                break
            if not expected_locales and localizations:
                break
            time.sleep(2)
        if created_new:
            # Give App Store Connect background cloning a moment to finish copying old screenshot sets
            # so sync_localization_screenshots replaces every cloned screenshot cleanly.
            time.sleep(6)
        localizations.sort(key=lambda item: (item.get("attributes") or {}).get("locale") or "")
    elif initial_state not in EDITABLE_STATES:
        raise SystemExit(
            f"App Store version {version_string} is in non-editable state '{initial_state}'. "
            "Screenshots can only be modified on editable, WAITING_FOR_REVIEW, or READY_FOR_SALE (via next draft) versions."
        )

    try:
        locale_results = []
        for loc in localizations:
            locale = (loc.get("attributes") or {}).get("locale") or ""
            files = screenshots_for_locale(bundles, locale)
            ipad_files = ipad_screenshots_for_locale(bundles, locale)
            locale_results.append(
                sync_localization_screenshots(
                    client, loc["id"], locale, files, ipad_files, dry_run=False
                )
            )
    finally:
        if canceled_submission_id:
            resubmitted = submit_version_for_review(client, version_id)

    final_ver = client.request(
        "GET", f"/v1/appStoreVersions/{target_version_id}?fields[appStoreVersions]=appStoreState"
    )
    final_state = ((final_ver.get("data") or {}).get("attributes") or {}).get("appStoreState")

    print(
        json.dumps(
            {
                "committed": True,
                "requestedVersion": version_string,
                "version": target_version_string,
                "versionId": target_version_id,
                "initialState": initial_state,
                "finalState": final_state,
                "canceledSubmissionId": canceled_submission_id,
                "resubmitted": resubmitted,
                "stagedDraft": staged_draft,
                "localizations": locale_results,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
