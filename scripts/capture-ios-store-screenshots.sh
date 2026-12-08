#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${1:-$PROJECT_ROOT/apps/mobile/store-assets/app-store}"
WORK_DIR="${RUNNER_TEMP:-/tmp}/edgeever-ios-shot-worktree"

rm -rf "$WORK_DIR"
git -C "$PROJECT_ROOT" worktree add --detach "$WORK_DIR" HEAD
cleanup() {
  if [[ -n "${SIM_UDID:-}" ]]; then
    xcrun simctl status_bar "$SIM_UDID" clear >/dev/null 2>&1 || true
    xcrun simctl shutdown "$SIM_UDID" >/dev/null 2>&1 || true
    xcrun simctl delete "$SIM_UDID" >/dev/null 2>&1 || true
  fi
  git -C "$PROJECT_ROOT" worktree remove --force "$WORK_DIR" >/dev/null 2>&1 || rm -rf "$WORK_DIR"
}
trap cleanup EXIT

# 1. Reset public demo server so screenshots have pristine curated notes
python3 - <<'PY'
import json, urllib.request
UA = "EdgeEver-iOS/2.47.0"
login_req = urllib.request.Request(
    "https://demo.edgeever.org/api/v1/auth/login",
    data=json.dumps({"username": "ee-demo", "password": "demo#dZ6Q29Zjfor%"}).encode(),
    headers={"Content-Type": "application/json", "User-Agent": UA},
    method="POST",
)
with urllib.request.urlopen(login_req, timeout=30) as resp:
    cookie = resp.headers.get("Set-Cookie", "")
    body = json.loads(resp.read().decode())
token = body.get("token") or (body.get("session") or {}).get("token") or ""
headers = {"Content-Type": "application/json", "User-Agent": UA}
if cookie:
    headers["Cookie"] = cookie
if token:
    headers["Authorization"] = f"Bearer {token}"
reset_req = urllib.request.Request(
    "https://demo.edgeever.org/api/v1/demo/reset",
    data=b"{}",
    headers=headers,
    method="POST",
)
with urllib.request.urlopen(reset_req, timeout=60) as resp:
    print("Demo reset:", resp.status, resp.read().decode())
PY

# 2. Add ephemeral XCUITest target in isolated worktree (zero permanent apps/ios diffs)
mkdir -p "$WORK_DIR/apps/ios/Tests/EdgeEverStoreScreenshotsUITests"
cat > "$WORK_DIR/apps/ios/Tests/EdgeEverStoreScreenshotsUITests/StoreScreenshotsUITests.swift" <<'SWIFT'
import XCTest

final class StoreScreenshotsUITests: XCTestCase {
    private var shotsRoot: URL!

    override func setUpWithError() throws {
        continueAfterFailure = false
        shotsRoot = FileManager.default.temporaryDirectory.appendingPathComponent("edgeever-store-shots", isDirectory: true)
        try? FileManager.default.removeItem(at: shotsRoot)
        try FileManager.default.createDirectory(at: shotsRoot.appendingPathComponent("zh", isDirectory: true), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: shotsRoot.appendingPathComponent("en-US", isDirectory: true), withIntermediateDirectories: true)
        print("EDGEEVER_SHOTS_DIR=\(shotsRoot.path)")
    }

    private func capture(_ relativePath: String) throws {
        Thread.sleep(forTimeInterval: 1.0)
        let data = XCUIScreen.main.screenshot().pngRepresentation
        let dest = shotsRoot.appendingPathComponent(relativePath)
        try data.write(to: dest)
        print("CAPTURED_SHOT=\(dest.path) bytes=\(data.count)")
    }

    private func signInIfNeeded(_ app: XCUIApplication, signInLabel: String) {
        let signInButton = app.buttons[signInLabel]
        if !signInButton.waitForExistence(timeout: 6) {
            return
        }
        let urlField = app.textFields.element(boundBy: 0)
        XCTAssertTrue(urlField.waitForExistence(timeout: 10))
        urlField.tap()
        urlField.typeText("https://demo.edgeever.org")

        let userField = app.textFields.element(boundBy: 1)
        userField.tap()
        userField.typeText("ee-demo")

        let passField = app.secureTextFields.firstMatch
        passField.tap()
        passField.typeText("demo#dZ6Q29Zjfor%")

        let titleHeader = app.staticTexts["EdgeEver"].firstMatch
        if titleHeader.exists {
            titleHeader.tap()
        }
        Thread.sleep(forTimeInterval: 0.6)
        signInButton.tap()
    }

    private func waitForWorkspace(_ app: XCUIApplication, switchLabel: String, syncingText: String) {
        let switchBtn = app.buttons[switchLabel]
        XCTAssertTrue(switchBtn.waitForExistence(timeout: 60), "Workspace notebook switcher did not appear")
        let deadline = Date().addingTimeInterval(45)
        while Date() < deadline {
            if !app.staticTexts[syncingText].exists {
                break
            }
            Thread.sleep(forTimeInterval: 1.0)
        }
        Thread.sleep(forTimeInterval: 2.5)
    }

    private func selectNotebook(_ app: XCUIApplication, targetName: String, switchLabel: String, searchPlaceholder: String) {
        let switchBtn = app.buttons[switchLabel]
        XCTAssertTrue(switchBtn.waitForExistence(timeout: 15))
        switchBtn.tap()

        let searchField = app.textFields[searchPlaceholder]
        XCTAssertTrue(searchField.waitForExistence(timeout: 10))
        searchField.tap()
        searchField.typeText(targetName)
        Thread.sleep(forTimeInterval: 1.0)

        let matchBtn = app.buttons.matching(NSPredicate(format: "label == %@", targetName)).firstMatch
        if matchBtn.waitForExistence(timeout: 5) {
            matchBtn.tap()
        } else {
            let matchText = app.staticTexts[targetName].firstMatch
            XCTAssertTrue(matchText.waitForExistence(timeout: 5))
            matchText.tap()
        }
        Thread.sleep(forTimeInterval: 2.0)
    }

    func testCaptureLocalizedStoreScreenshots() throws {
        let app = XCUIApplication()

        // === PASS 1: Simplified Chinese (zh-Hans) ===
        app.launchArguments = [
            "-edgeever.ios.locale", "zh-CN",
            "-edgeever.ios.theme", "light",
            "-AppleLanguages", "(zh-Hans)",
            "-AppleLocale", "zh_CN",
        ]
        app.launch()
        signInIfNeeded(app, signInLabel: "登录")
        waitForWorkspace(app, switchLabel: "切换笔记本", syncingText: "正在同步笔记")
        selectNotebook(app, targetName: "功能演示", switchLabel: "切换笔记本", searchPlaceholder: "搜索笔记本")

        // 1. Notebook list
        try capture("zh/iphone-6.5-1-list.png")

        // 2. Structured Table / Rich Note Detail (zero competitor names)
        let zhTableCard = app.staticTexts.matching(NSPredicate(format: "label CONTAINS '交付追踪'")).firstMatch
        if zhTableCard.waitForExistence(timeout: 8) {
            zhTableCard.tap()
        } else {
            let zhWelcome = app.staticTexts.matching(NSPredicate(format: "label CONTAINS '欢迎使用 EdgeEver'")).firstMatch
            XCTAssertTrue(zhWelcome.waitForExistence(timeout: 8))
            zhWelcome.tap()
        }
        XCTAssertTrue(app.otherElements["detailSafeArea"].waitForExistence(timeout: 15))
        Thread.sleep(forTimeInterval: 5.0)
        try capture("zh/iphone-6.5-2-detail.png")

        let backBtn = app.buttons["detailHeaderBack"]
        XCTAssertTrue(backBtn.waitForExistence(timeout: 8))
        backBtn.tap()
        Thread.sleep(forTimeInterval: 1.5)

        // 3. Search
        let zhSearch = app.textFields["搜索笔记"]
        XCTAssertTrue(zhSearch.waitForExistence(timeout: 8))
        zhSearch.tap()
        zhSearch.typeText("AI")
        Thread.sleep(forTimeInterval: 1.2)
        let zhSearchingChip = app.staticTexts["正在搜索"].firstMatch
        if zhSearchingChip.waitForExistence(timeout: 5) {
            zhSearchingChip.tap()
        }
        Thread.sleep(forTimeInterval: 1.5)
        try capture("zh/iphone-6.5-3-search.png")

        let zhExitSearch = app.buttons["退出搜索"]
        if zhExitSearch.waitForExistence(timeout: 5) {
            zhExitSearch.tap()
            Thread.sleep(forTimeInterval: 1.0)
        }

        // 4. Settings (Me)
        let zhMe = app.buttons.matching(NSPredicate(format: "label CONTAINS '我的'")).firstMatch
        if zhMe.waitForExistence(timeout: 5) {
            zhMe.tap()
        } else {
            app.staticTexts["我的"].firstMatch.tap()
        }
        Thread.sleep(forTimeInterval: 1.5)
        try capture("zh/iphone-6.5-4-settings.png")

        // 5. Dark Mode on 功能演示
        let zhDarkBtn = app.buttons.matching(NSPredicate(format: "label CONTAINS '深色模式'")).firstMatch
        if zhDarkBtn.waitForExistence(timeout: 5) {
            zhDarkBtn.tap()
            Thread.sleep(forTimeInterval: 1.0)
        }
        let zhHome = app.buttons.matching(NSPredicate(format: "label CONTAINS '首页'")).firstMatch
        if zhHome.waitForExistence(timeout: 5) {
            zhHome.tap()
        } else {
            app.staticTexts["首页"].firstMatch.tap()
        }
        Thread.sleep(forTimeInterval: 1.5)
        selectNotebook(app, targetName: "功能演示", switchLabel: "切换笔记本", searchPlaceholder: "搜索笔记本")
        try capture("zh/iphone-6.5-5-dark.png")

        app.terminate()

        // === PASS 2: English (en-US) ===
        app.launchArguments = [
            "-edgeever.ios.locale", "en-US",
            "-edgeever.ios.theme", "light",
            "-AppleLanguages", "(en-US)",
            "-AppleLocale", "en_US",
        ]
        app.launch()
        signInIfNeeded(app, signInLabel: "Sign in")
        waitForWorkspace(app, switchLabel: "Switch notebook", syncingText: "Syncing notes")
        selectNotebook(app, targetName: "Feature Demos", switchLabel: "Switch notebook", searchPlaceholder: "Search notebooks")

        // 1. Notebook list
        try capture("en-US/iphone-6.5-1-list.png")

        // 2. Structured Table / Rich Note Detail
        let enTableCard = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Delivery Tracking'")).firstMatch
        if enTableCard.waitForExistence(timeout: 8) {
            enTableCard.tap()
        } else {
            let enWelcome = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Welcome to EdgeEver'")).firstMatch
            XCTAssertTrue(enWelcome.waitForExistence(timeout: 8))
            enWelcome.tap()
        }
        XCTAssertTrue(app.otherElements["detailSafeArea"].waitForExistence(timeout: 15))
        Thread.sleep(forTimeInterval: 5.0)
        try capture("en-US/iphone-6.5-2-detail.png")

        let enBackBtn = app.buttons["detailHeaderBack"]
        XCTAssertTrue(enBackBtn.waitForExistence(timeout: 8))
        enBackBtn.tap()
        Thread.sleep(forTimeInterval: 1.5)

        // 3. Search
        let enSearch = app.textFields["Search notes"]
        XCTAssertTrue(enSearch.waitForExistence(timeout: 8))
        enSearch.tap()
        enSearch.typeText("AI")
        Thread.sleep(forTimeInterval: 1.2)
        let enSearchingChip = app.staticTexts["Searching"].firstMatch
        if enSearchingChip.waitForExistence(timeout: 5) {
            enSearchingChip.tap()
        }
        Thread.sleep(forTimeInterval: 1.5)
        try capture("en-US/iphone-6.5-3-search.png")

        let enExitSearch = app.buttons["Exit"]
        if enExitSearch.waitForExistence(timeout: 5) {
            enExitSearch.tap()
            Thread.sleep(forTimeInterval: 1.0)
        }

        // 4. Settings (Me)
        let enMe = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Me'")).firstMatch
        if enMe.waitForExistence(timeout: 5) {
            enMe.tap()
        } else {
            app.staticTexts["Me"].firstMatch.tap()
        }
        Thread.sleep(forTimeInterval: 1.5)
        try capture("en-US/iphone-6.5-4-settings.png")

        // 5. Dark Mode on Feature Demos
        let enDarkBtn = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Dark mode'")).firstMatch
        if enDarkBtn.waitForExistence(timeout: 5) {
            enDarkBtn.tap()
            Thread.sleep(forTimeInterval: 1.0)
        }
        let enHome = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Home'")).firstMatch
        if enHome.waitForExistence(timeout: 5) {
            enHome.tap()
        } else {
            app.staticTexts["Home"].firstMatch.tap()
        }
        Thread.sleep(forTimeInterval: 1.5)
        selectNotebook(app, targetName: "Feature Demos", switchLabel: "Switch notebook", searchPlaceholder: "Search notebooks")
        try capture("en-US/iphone-6.5-5-dark.png")
    }
}
SWIFT

python3 - "$WORK_DIR/apps/ios/project.yml" <<'PY'
import sys
from pathlib import Path
p = Path(sys.argv[1])
text = p.read_text(encoding="utf-8")
text = text.replace(
    "      testTargets:\n        - EdgeEverTests",
    "      testTargets:\n        - EdgeEverTests\n        - EdgeEverStoreScreenshotsUITests",
)
text += """
  EdgeEverStoreScreenshotsUITests:
    type: bundle.ui-testing
    platform: iOS
    sources:
      - path: Tests/EdgeEverStoreScreenshotsUITests
    dependencies:
      - target: EdgeEver
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: org.edgeever.mobile.screenshots-uitests
        GENERATE_INFOPLIST_FILE: true
        TEST_TARGET_NAME: EdgeEver
"""
p.write_text(text, encoding="utf-8")
PY

# 3. Create exact 6.5-inch iPhone Simulator (iPhone 14 Plus = 1284x2778 or iPhone 11 Pro Max = 1242x2688)
RUNTIME_ID="$(
  xcrun simctl list runtimes -j | python3 -c '
import json, sys
data = json.load(sys.stdin)
ios = [r for r in data.get("runtimes", []) if r.get("isAvailable") and "iOS" in (r.get("name") or "")]
if not ios:
    raise SystemExit("No available iOS Simulator runtime found")
ios.sort(key=lambda r: r.get("version", ""))
print(ios[-1]["identifier"])
'
)"
DEVICE_TYPE="$(
  xcrun simctl list devicetypes -j | python3 -c '
import json, sys
data = json.load(sys.stdin)
types = {d.get("identifier") for d in data.get("devicetypes", [])}
for candidate in (
    "com.apple.CoreSimulator.SimDeviceType.iPhone-14-Plus",
    "com.apple.CoreSimulator.SimDeviceType.iPhone-13-Pro-Max",
    "com.apple.CoreSimulator.SimDeviceType.iPhone-12-Pro-Max",
    "com.apple.CoreSimulator.SimDeviceType.iPhone-11-Pro-Max",
):
    if candidate in types:
        print(candidate)
        break
else:
    raise SystemExit("No 6.5-inch iPhone SimDeviceType found")
'
)"
echo "Creating 6.5-inch simulator ($DEVICE_TYPE) on $RUNTIME_ID..."
SIM_UDID="$(xcrun simctl create "EdgeEver-Store-65" "$DEVICE_TYPE" "$RUNTIME_ID")"
xcrun simctl boot "$SIM_UDID"
xcrun simctl bootstatus "$SIM_UDID" -b
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false || true
xcrun simctl status_bar "$SIM_UDID" override \
  --time "9:41" \
  --dataNetwork wifi \
  --wifiMode active \
  --wifiBars 3 \
  --cellularMode active \
  --cellularBars 4 \
  --operatorName "" \
  --batteryState charged \
  --batteryLevel 100

# 4. Build and run XCUITest
cd "$WORK_DIR/apps/ios"
xcodegen generate
xcodebuild -project EdgeEver.xcodeproj -scheme EdgeEver \
  -resolvePackageDependencies \
  -destination "platform=iOS Simulator,id=$SIM_UDID"

LOG_FILE="${RUNNER_TEMP:-/tmp}/edgeever-ios-uitest.log"
xcodebuild test \
  -project EdgeEver.xcodeproj \
  -scheme EdgeEver \
  -destination "platform=iOS Simulator,id=$SIM_UDID" \
  CODE_SIGNING_ALLOWED=NO \
  -only-testing:EdgeEverStoreScreenshotsUITests/StoreScreenshotsUITests/testCaptureLocalizedStoreScreenshots \
  2>&1 | tee "$LOG_FILE"

SHOTS_SRC="$(sed -n 's/.*EDGEEVER_SHOTS_DIR=\([^[:space:]]*\).*/\1/p' "$LOG_FILE" | tail -1)"
if [[ -z "$SHOTS_SRC" || ! -d "$SHOTS_SRC" ]]; then
  SHOTS_SRC="$(find "$HOME/Library/Developer/CoreSimulator/Devices/$SIM_UDID/data" -type d -name "edgeever-store-shots" | head -1)"
fi
test -n "$SHOTS_SRC" && test -d "$SHOTS_SRC"

# 5. Flatten PNGs to opaque 24-bit RGB JPEGs (App Store Connect rejects alpha channels)
#    and also produce proportional 2048x2732 iPad compatibility-stage JPEGs for APP_IPAD_PRO_3GEN_129
mkdir -p "$OUT_DIR" "$OUT_DIR/en-US"
rm -f "$OUT_DIR"/iphone-6.5-*.jpg "$OUT_DIR"/ipad-pro-129-*.jpg \
  "$OUT_DIR"/en-US/iphone-6.5-*.jpg "$OUT_DIR"/en-US/ipad-pro-129-*.jpg

make_ipad_card() {
  local src_png="$1"
  local dst_jpg="$2"
  local pad_hex="F8FAFC"
  if [[ "$(basename "$src_png")" == *"-dark"* ]]; then
    pad_hex="121315"
  fi
  local tmp_jpg="${RUNNER_TEMP:-/tmp}/ipad-card-$$.jpg"
  sips -s format jpeg -s formatOptions 92 --resampleHeight 2440 "$src_png" --out "$tmp_jpg" >/dev/null
  sips --padToHeightWidth 2732 2048 --padColor "$pad_hex" "$tmp_jpg" --out "$dst_jpg" >/dev/null
  rm -f "$tmp_jpg"
}

for png in "$SHOTS_SRC"/zh/iphone-6.5-*.png; do
  base="$(basename "${png%.png}").jpg"
  ipad_base="${base/iphone-6.5-/ipad-pro-129-}"
  sips -s format jpeg -s formatOptions 92 "$png" --out "$OUT_DIR/$base" >/dev/null
  make_ipad_card "$png" "$OUT_DIR/$ipad_base"
done
for png in "$SHOTS_SRC"/en-US/iphone-6.5-*.png; do
  base="$(basename "${png%.png}").jpg"
  ipad_base="${base/iphone-6.5-/ipad-pro-129-}"
  sips -s format jpeg -s formatOptions 92 "$png" --out "$OUT_DIR/en-US/$base" >/dev/null
  make_ipad_card "$png" "$OUT_DIR/en-US/$ipad_base"
done

python3 "$PROJECT_ROOT/scripts/publish-app-store-screenshots.py" --app-store-dir "$OUT_DIR" --dry-run
echo "Saved verified 6.5-inch iOS screenshots to $OUT_DIR"
