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
    if [[ "${CREATED_SIM:-0}" == "1" ]]; then
      xcrun simctl delete "$SIM_UDID" >/dev/null 2>&1 || true
    fi
  fi
  git -C "$PROJECT_ROOT" worktree remove --force "$WORK_DIR" >/dev/null 2>&1 || rm -rf "$WORK_DIR"
}
trap cleanup EXIT

: "${EDGEEVER_SCREENSHOT_INSTANCE_URL:?Set EDGEEVER_SCREENSHOT_INSTANCE_URL (private review/screenshot instance HTTPS URL)}"
: "${EDGEEVER_SCREENSHOT_USERNAME:?Set EDGEEVER_SCREENSHOT_USERNAME}"
: "${EDGEEVER_SCREENSHOT_PASSWORD:?Set EDGEEVER_SCREENSHOT_PASSWORD}"

# 1. Reset screenshot/review demo server so screenshots have pristine curated notes
python3 - <<'PY'
import json, os, urllib.request
UA = "EdgeEver-iOS/2.47.0"
base_url = os.environ["EDGEEVER_SCREENSHOT_INSTANCE_URL"].rstrip("/")
username = os.environ["EDGEEVER_SCREENSHOT_USERNAME"]
password = os.environ["EDGEEVER_SCREENSHOT_PASSWORD"]
login_req = urllib.request.Request(
    f"{base_url}/api/v1/auth/login",
    data=json.dumps({"username": username, "password": password}).encode(),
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
    f"{base_url}/api/v1/demo/reset",
    data=b"{}",
    headers=headers,
    method="POST",
)
with urllib.request.urlopen(reset_req, timeout=60) as resp:
    print("Demo reset:", resp.status, resp.read().decode())
PY

# 2. Add ephemeral XCUITest target in isolated worktree (zero permanent apps/ios diffs)
mkdir -p "$WORK_DIR/apps/ios/Tests/EdgeEverStoreScreenshotsUITests"
python3 - "$WORK_DIR/apps/ios/Tests/EdgeEverStoreScreenshotsUITests/ScreenshotCredentials.swift" <<'PY'
import json, os, sys
out_path = sys.argv[1]
with open(out_path, "w", encoding="utf-8") as fh:
    fh.write("enum ScreenshotCredentials {\n")
    fh.write(f"    static let instanceURL = {json.dumps(os.environ['EDGEEVER_SCREENSHOT_INSTANCE_URL'].rstrip('/'))}\n")
    fh.write(f"    static let username = {json.dumps(os.environ['EDGEEVER_SCREENSHOT_USERNAME'])}\n")
    fh.write(f"    static let password = {json.dumps(os.environ['EDGEEVER_SCREENSHOT_PASSWORD'])}\n")
    fh.write("}\n")
PY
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

    private func signInIfNeeded(_ app: XCUIApplication, signInLabel: String, switchLabel: String) {
        if app.buttons[switchLabel].waitForExistence(timeout: 4) {
            return
        }
        let signInButton = app.buttons[signInLabel]
        if !signInButton.waitForExistence(timeout: 6) {
            return
        }
        let urlField = app.textFields.element(boundBy: 0)
        XCTAssertTrue(urlField.waitForExistence(timeout: 10))
        urlField.tap()
        urlField.typeText(ScreenshotCredentials.instanceURL)

        let userField = app.textFields.element(boundBy: 1)
        userField.tap()
        userField.typeText(ScreenshotCredentials.username)

        let passField = app.secureTextFields.firstMatch
        passField.tap()
        passField.typeText(ScreenshotCredentials.password)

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

    private func openWelcomeDetailAndScrollToSection3(
        _ app: XCUIApplication,
        welcomeNeedle: String,
        inNoteSearchButtonLabel: String,
        inNoteSearchPlaceholder: String,
        targetPhrase: String
    ) {
        let cardText = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", welcomeNeedle)).firstMatch
        if cardText.waitForExistence(timeout: 8) {
            cardText.tap()
        } else {
            let cardBtn = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", welcomeNeedle)).firstMatch
            XCTAssertTrue(cardBtn.waitForExistence(timeout: 8))
            cardBtn.tap()
        }
        XCTAssertTrue(app.otherElements["detailSafeArea"].waitForExistence(timeout: 15))

        let searchBtn = app.buttons[inNoteSearchButtonLabel]
        XCTAssertTrue(searchBtn.waitForExistence(timeout: 10), "Expected in-note search button \(inNoteSearchButtonLabel)")

        var matched = false
        for attempt in 1...12 {
            if !app.textFields[inNoteSearchPlaceholder].exists {
                searchBtn.tap()
            }
            let field = app.textFields[inNoteSearchPlaceholder]
            XCTAssertTrue(field.waitForExistence(timeout: 6))
            field.tap()
            field.typeText("\(targetPhrase)\n")
            Thread.sleep(forTimeInterval: 1.8)
            if !app.staticTexts["0/0"].exists {
                matched = true
                break
            }
            print("Waiting for TipTap viewer bundle ready (attempt \(attempt)/12)...")
            searchBtn.tap()
            Thread.sleep(forTimeInterval: 2.0)
        }
        XCTAssertTrue(matched, "TipTap viewer did not match '\(targetPhrase)' within timeout")

        if app.textFields[inNoteSearchPlaceholder].exists {
            searchBtn.tap()
        }
        Thread.sleep(forTimeInterval: 0.8)
        dismissKeyboardIfNeeded(app)
        Thread.sleep(forTimeInterval: 1.5)
    }

    private func tapDetailBack(_ app: XCUIApplication, backLabel: String, switchLabel: String) {
        // MemoDetailView sets .accessibilityIdentifier("detailSafeArea") on its outer VStack,
        // which overrides child accessibilityIdentifier in SwiftUI while preserving accessibilityLabel.
        let byExactLabel = app.buttons[backLabel]
        if byExactLabel.waitForExistence(timeout: 6) {
            byExactLabel.tap()
        } else {
            let fallback = app.buttons.matching(
                NSPredicate(format: "label CONTAINS %@ OR identifier == 'detailHeaderBack'", backLabel)
            ).firstMatch
            if fallback.waitForExistence(timeout: 3) {
                fallback.tap()
            } else {
                let win = app.windows.firstMatch
                win.coordinate(withNormalizedOffset: CGVector(dx: 0.065, dy: 0.082)).tap()
            }
        }
        XCTAssertTrue(
            app.buttons[switchLabel].waitForExistence(timeout: 12),
            "Expected to return to workspace list (\(switchLabel))"
        )
        Thread.sleep(forTimeInterval: 1.0)
    }

    private func dismissKeyboardIfNeeded(_ app: XCUIApplication) {
        guard app.keyboards.firstMatch.exists else { return }
        for keyLabel in ["Return", "return", "换行", "确认", "Search", "搜索", "Done", "完成"] {
            let btn = app.keyboards.buttons[keyLabel]
            if btn.exists {
                btn.tap()
                Thread.sleep(forTimeInterval: 0.6)
                if !app.keyboards.firstMatch.exists {
                    return
                }
            }
        }
    }

    private func tapBottomTab(_ app: XCUIApplication, isHome: Bool, tabLabel: String) {
        let win = app.windows.firstMatch
        let winFrame = win.frame
        let minBottomY = winFrame.height - 105
        let allButtons = app.buttons.allElementsBoundByIndex
        for btn in allButtons where btn.exists {
            let frame = btn.frame
            guard frame.minY >= minBottomY, frame.width <= 160 else { continue }
            let matchesSide = isHome ? (frame.midX < winFrame.width * 0.38) : (frame.midX > winFrame.width * 0.62)
            if matchesSide && btn.label.contains(tabLabel) {
                btn.tap()
                return
            }
        }
        let dx: CGFloat = isHome ? 0.21 : 0.79
        win.coordinate(withNormalizedOffset: CGVector(dx: dx, dy: 0.935)).tap()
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
        signInIfNeeded(app, signInLabel: "登录", switchLabel: "切换笔记本")
        waitForWorkspace(app, switchLabel: "切换笔记本", syncingText: "正在同步笔记")
        selectNotebook(app, targetName: "功能演示", switchLabel: "切换笔记本", searchPlaceholder: "搜索笔记本")

        // 1. Notebook list
        try capture("zh/iphone-6.5-1-list.png")

        // 2. Rich Note Detail scrolled to Section 3 (zero competitor names + green Edit FAB)
        openWelcomeDetailAndScrollToSection3(
            app,
            welcomeNeedle: "欢迎使用 EdgeEver",
            inNoteSearchButtonLabel: "搜索当前笔记",
            inNoteSearchPlaceholder: "在当前笔记内搜索",
            targetPhrase: "Zen 专注模式"
        )
        try capture("zh/iphone-6.5-2-detail.png")

        tapDetailBack(app, backLabel: "返回列表", switchLabel: "切换笔记本")

        // 3. Search (send \n so single-line TextField resigns first responder and hides keyboard)
        let zhSearch = app.textFields["搜索笔记"]
        XCTAssertTrue(zhSearch.waitForExistence(timeout: 8))
        zhSearch.tap()
        zhSearch.typeText("AI\n")
        Thread.sleep(forTimeInterval: 1.0)
        dismissKeyboardIfNeeded(app)
        Thread.sleep(forTimeInterval: 1.5)
        try capture("zh/iphone-6.5-3-search.png")

        let zhExitSearch = app.buttons["退出搜索"]
        if zhExitSearch.waitForExistence(timeout: 5) {
            zhExitSearch.tap()
            Thread.sleep(forTimeInterval: 1.0)
        }

        // 4. Settings (Me -> General preferences)
        tapBottomTab(app, isHome: false, tabLabel: "我的")
        let zhGeneral = app.buttons.matching(NSPredicate(format: "label CONTAINS '常规设置'")).firstMatch
        if zhGeneral.waitForExistence(timeout: 8) {
            zhGeneral.tap()
            Thread.sleep(forTimeInterval: 1.2)
        } else {
            Thread.sleep(forTimeInterval: 1.5)
        }
        try capture("zh/iphone-6.5-4-settings.png")

        // 5. Dark Mode on 功能演示
        let zhDarkBtn = app.buttons.matching(NSPredicate(format: "label CONTAINS '深色模式'")).firstMatch
        XCTAssertTrue(zhDarkBtn.waitForExistence(timeout: 6), "Expected Chinese dark-mode toggle button")
        zhDarkBtn.tap()
        Thread.sleep(forTimeInterval: 1.0)

        tapBottomTab(app, isHome: true, tabLabel: "首页")
        XCTAssertTrue(app.buttons["切换笔记本"].waitForExistence(timeout: 10))
        Thread.sleep(forTimeInterval: 1.5)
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
        signInIfNeeded(app, signInLabel: "Sign in", switchLabel: "Switch notebook")
        waitForWorkspace(app, switchLabel: "Switch notebook", syncingText: "Syncing notes")
        selectNotebook(app, targetName: "Feature Demos", switchLabel: "Switch notebook", searchPlaceholder: "Search notebooks")

        // 1. Notebook list
        try capture("en-US/iphone-6.5-1-list.png")

        // 2. Rich Note Detail scrolled to Section 3 (zero competitor names + green Edit FAB)
        openWelcomeDetailAndScrollToSection3(
            app,
            welcomeNeedle: "Welcome to EdgeEver",
            inNoteSearchButtonLabel: "Search in note",
            inNoteSearchPlaceholder: "Search in this note",
            targetPhrase: "Zen Focus Mode"
        )
        try capture("en-US/iphone-6.5-2-detail.png")

        tapDetailBack(app, backLabel: "Back to list", switchLabel: "Switch notebook")

        // 3. Search
        let enSearch = app.textFields["Search notes"]
        XCTAssertTrue(enSearch.waitForExistence(timeout: 8))
        enSearch.tap()
        enSearch.typeText("AI\n")
        Thread.sleep(forTimeInterval: 1.0)
        dismissKeyboardIfNeeded(app)
        Thread.sleep(forTimeInterval: 1.5)
        try capture("en-US/iphone-6.5-3-search.png")

        let enExitSearch = app.buttons["Exit"]
        if enExitSearch.waitForExistence(timeout: 5) {
            enExitSearch.tap()
            Thread.sleep(forTimeInterval: 1.0)
        }

        // 4. Settings (Me -> General preferences)
        tapBottomTab(app, isHome: false, tabLabel: "Me")
        let enGeneral = app.buttons.matching(NSPredicate(format: "label CONTAINS 'General'")).firstMatch
        if enGeneral.waitForExistence(timeout: 8) {
            enGeneral.tap()
            Thread.sleep(forTimeInterval: 1.2)
        } else {
            Thread.sleep(forTimeInterval: 1.5)
        }
        try capture("en-US/iphone-6.5-4-settings.png")

        // 5. Dark Mode on Feature Demos
        let enDarkBtn = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Dark mode'")).firstMatch
        XCTAssertTrue(enDarkBtn.waitForExistence(timeout: 6), "Expected English dark-mode toggle button")
        enDarkBtn.tap()
        Thread.sleep(forTimeInterval: 1.0)

        tapBottomTab(app, isHome: true, tabLabel: "Home")
        XCTAssertTrue(app.buttons["Switch notebook"].waitForExistence(timeout: 10))
        Thread.sleep(forTimeInterval: 1.5)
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
    "      testTargets:\n        - EdgeEverStoreScreenshotsUITests",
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

# 3. Resolve matching iOS Simulator runtime (avoid booting iOS 26 runtime under Xcode 16)
export XCODE_MAJOR="$(xcodebuild -version | awk '/^Xcode / {split($2, a, "."); print a[1]}')"
export RUNTIME_ID="$(
  xcrun simctl list runtimes -j | python3 -c '
import json, os, re, sys
xcode_major = int(sys.argv[1] or "16")
max_preferred_ios = 18 if xcode_major <= 16 else 99
data = json.load(sys.stdin)
ios = []
for r in data.get("runtimes", []):
    if not r.get("isAvailable") or "iOS" not in (r.get("name") or ""):
        continue
    ver_str = r.get("version") or "0"
    parts = [int(p) for p in re.findall(r"\d+", ver_str)]
    ver_tuple = tuple(parts) if parts else (0,)
    ios.append((ver_tuple, r["identifier"]))
if not ios:
    raise SystemExit("No available iOS Simulator runtime found")
preferred = [item for item in ios if item[0][0] <= max_preferred_ios]
pool = preferred if preferred else ios
pool.sort(key=lambda item: item[0])
print(pool[-1][1])
' "$XCODE_MAJOR"
)"
echo "Selected Xcode major=$XCODE_MAJOR, Simulator runtime=$RUNTIME_ID"

EXISTING_UDID="$(
  xcrun simctl list devices available -j | python3 -c '
import json, sys
runtime_id = sys.argv[1]
candidates = [
    "com.apple.CoreSimulator.SimDeviceType.iPhone-14-Plus",
    "com.apple.CoreSimulator.SimDeviceType.iPhone-13-Pro-Max",
    "com.apple.CoreSimulator.SimDeviceType.iPhone-12-Pro-Max",
    "com.apple.CoreSimulator.SimDeviceType.iPhone-11-Pro-Max",
]
devices = (json.load(sys.stdin).get("devices") or {}).get(runtime_id) or []
for dt in candidates:
    for dev in devices:
        if dev.get("isAvailable") and dev.get("deviceTypeIdentifier") == dt:
            print(dev["udid"])
            raise SystemExit(0)
' "$RUNTIME_ID"
)"

CREATED_SIM=0
if [[ -n "$EXISTING_UDID" ]]; then
  SIM_UDID="$EXISTING_UDID"
  echo "Reusing pre-created 6.5-inch simulator $SIM_UDID on $RUNTIME_ID..."
  xcrun simctl shutdown "$SIM_UDID" >/dev/null 2>&1 || true
else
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
  CREATED_SIM=1
fi

# 4. Build while simulator is SHUT DOWN so 100% of runner CPU goes to compilation
cd "$WORK_DIR/apps/ios"
xcodegen generate

DERIVED_DATA="${RUNNER_TEMP:-/tmp}/edgeever-ios-derived"
SPM_CACHE="${EDGEEVER_SPM_CACHE_DIR:-${RUNNER_TEMP:-/tmp}/edgeever-spm-packages}"
rm -rf "$DERIVED_DATA"

echo "Building EdgeEver for testing (simulator shut down)..."
xcodebuild build-for-testing \
  -project EdgeEver.xcodeproj \
  -scheme EdgeEver \
  -derivedDataPath "$DERIVED_DATA" \
  -clonedSourcePackagesDirPath "$SPM_CACHE" \
  -destination "platform=iOS Simulator,id=$SIM_UDID" \
  -parallelizeTargets \
  ONLY_ACTIVE_ARCH=YES \
  CODE_SIGNING_ALLOWED=NO \
  COMPILER_INDEX_STORE_ENABLE=NO

# 5. Now boot simulator, set clean 9:41 status bar, and run UI tests without rebuilding
echo "Booting simulator $SIM_UDID..."
xcrun simctl boot "$SIM_UDID"
xcrun simctl bootstatus "$SIM_UDID" -b
open -a Simulator --args -CurrentDeviceUDID "$SIM_UDID" >/dev/null 2>&1 || true
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false || true
sleep 12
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

LOG_FILE="${RUNNER_TEMP:-/tmp}/edgeever-ios-uitest.log"
run_uitest() {
  xcodebuild test-without-building \
    -project EdgeEver.xcodeproj \
    -scheme EdgeEver \
    -derivedDataPath "$DERIVED_DATA" \
    -clonedSourcePackagesDirPath "$SPM_CACHE" \
    -destination "platform=iOS Simulator,id=$SIM_UDID" \
    CODE_SIGNING_ALLOWED=NO \
    -only-testing:EdgeEverStoreScreenshotsUITests/StoreScreenshotsUITests/testCaptureLocalizedStoreScreenshots \
    2>&1 | tee "$LOG_FILE"
}

if ! run_uitest; then
  echo "Retrying UI test once after SpringBoard accessibility warm-up..."
  sleep 15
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
  run_uitest
fi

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
