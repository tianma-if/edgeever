import XCTest
@testable import EdgeEver

final class MemoOutlineTests: XCTestCase {
    private let sample: [TipTapOutlineItem] = [
        TipTapOutlineItem(level: 1, pos: 1, text: "Intro"),
        TipTapOutlineItem(level: 3, pos: 20, text: "Deep Child"),
        TipTapOutlineItem(level: 2, pos: 40, text: "Section B"),
        TipTapOutlineItem(level: 2, pos: 60, text: "Section C"),
    ]

    func testBuildTreeNormalizesSkippedLevels() {
        let tree = MemoOutlineBuilder.buildTree(from: sample)
        XCTAssertEqual(tree.count, 1)
        XCTAssertEqual(tree.first?.item.text, "Intro")
        XCTAssertEqual(
            tree.first?.children.map(\.item.text),
            ["Deep Child", "Section B", "Section C"]
        )
    }

    func testFlattenVisibleRespectsCollapsedParents() {
        let tree = MemoOutlineBuilder.buildTree(from: sample)
        XCTAssertEqual(MemoOutlineBuilder.collectParentPositions(in: tree), [1])

        let expanded = MemoOutlineBuilder.flattenVisible(tree: tree, collapsedPositions: [])
        XCTAssertEqual(expanded.map(\.item.pos), [1, 20, 40, 60])
        XCTAssertEqual(expanded.map(\.depth), [0, 1, 1, 1])
        XCTAssertEqual(expanded.first?.hasChildren, true)
        XCTAssertEqual(expanded.first?.isCollapsed, false)

        let collapsed = MemoOutlineBuilder.flattenVisible(tree: tree, collapsedPositions: [1])
        XCTAssertEqual(collapsed.map(\.item.pos), [1])
        XCTAssertEqual(collapsed.first?.isCollapsed, true)
    }

    func testStripLeadingEmojiKeepsFallbackText() {
        XCTAssertEqual(MemoOutlineBuilder.stripLeadingEmoji("🚀 Launch Plan"), "Launch Plan")
        XCTAssertEqual(MemoOutlineBuilder.stripLeadingEmoji("Plain Title"), "Plain Title")
        XCTAssertEqual(MemoOutlineBuilder.stripLeadingEmoji("🚀"), "🚀")
    }

    func testDetailChromeDefinesOutlineIdentifier() {
        XCTAssertEqual(DetailMemoChrome.outline, "detailHeaderOutline")
    }
}
