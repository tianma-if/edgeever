import SwiftUI

struct MemoOutlineNode: Identifiable, Equatable, Sendable {
    let item: TipTapOutlineItem
    var children: [MemoOutlineNode]

    var id: Int { item.pos }
}

struct MemoOutlineRow: Identifiable, Equatable, Sendable {
    let item: TipTapOutlineItem
    let depth: Int
    let hasChildren: Bool
    let isCollapsed: Bool

    var id: Int { item.pos }
}

enum MemoOutlineBuilder {
    static func buildTree(from items: [TipTapOutlineItem]) -> [MemoOutlineNode] {
        var roots: [MemoOutlineNode] = []
        var stack: [MemoOutlineNode] = []

        func flushTop() {
            guard let finished = stack.popLast() else { return }
            if stack.isEmpty {
                roots.append(finished)
            } else {
                stack[stack.count - 1].children.append(finished)
            }
        }

        for item in items {
            while let last = stack.last, last.item.level >= item.level {
                flushTop()
            }
            stack.append(MemoOutlineNode(item: item, children: []))
        }

        while !stack.isEmpty {
            flushTop()
        }

        return roots
    }

    static func collectParentPositions(in tree: [MemoOutlineNode]) -> [Int] {
        var positions: [Int] = []
        func visit(_ nodes: [MemoOutlineNode]) {
            for node in nodes {
                if !node.children.isEmpty {
                    positions.append(node.item.pos)
                    visit(node.children)
                }
            }
        }
        visit(tree)
        return positions
    }

    static func flattenVisible(
        tree: [MemoOutlineNode],
        collapsedPositions: Set<Int>,
        depth: Int = 0
    ) -> [MemoOutlineRow] {
        var rows: [MemoOutlineRow] = []
        for node in tree {
            let hasChildren = !node.children.isEmpty
            let isCollapsed = hasChildren && collapsedPositions.contains(node.item.pos)
            rows.append(
                MemoOutlineRow(
                    item: node.item,
                    depth: depth,
                    hasChildren: hasChildren,
                    isCollapsed: isCollapsed
                )
            )
            if hasChildren && !isCollapsed {
                rows.append(
                    contentsOf: flattenVisible(
                        tree: node.children,
                        collapsedPositions: collapsedPositions,
                        depth: depth + 1
                    )
                )
            }
        }
        return rows
    }

    static func stripLeadingEmoji(_ text: String) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return text }
        var index = trimmed.startIndex
        while index < trimmed.endIndex {
            let scalar = trimmed[index]
            let isLeadingSymbol = scalar.unicodeScalars.contains {
                $0.properties.isEmojiPresentation || $0.properties.isEmoji && !$0.isASCII
            }
            if isLeadingSymbol || scalar.isWhitespace {
                index = trimmed.index(after: index)
            } else {
                break
            }
        }
        let remainder = trimmed[index...].trimmingCharacters(in: .whitespacesAndNewlines)
        return remainder.isEmpty ? trimmed : remainder
    }
}

struct MemoOutlineSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss

    let items: [TipTapOutlineItem]
    let activePos: Int?
    @Binding var collapsedPositions: Set<Int>
    let onSelectHeading: (Int) -> Void

    private var tree: [MemoOutlineNode] {
        MemoOutlineBuilder.buildTree(from: items)
    }

    private var parentPositions: [Int] {
        MemoOutlineBuilder.collectParentPositions(in: tree)
    }

    private var visibleRows: [MemoOutlineRow] {
        MemoOutlineBuilder.flattenVisible(tree: tree, collapsedPositions: collapsedPositions)
    }

    private var allCollapsed: Bool {
        !parentPositions.isEmpty && parentPositions.allSatisfy { collapsedPositions.contains($0) }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Text(env.preferences.t("文档大纲", en: "Outline", ja: "アウトライン", pl: "Spis treści"))
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(AppTheme.title)

                Spacer()

                if !parentPositions.isEmpty {
                    Button {
                        collapsedPositions = Set(parentPositions)
                    } label: {
                        Image(systemName: "arrow.down.right.and.arrow.up.left")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(allCollapsed ? AppTheme.muted : AppTheme.slate)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(allCollapsed)
                    .accessibilityLabel(env.preferences.t("折叠全部标题", en: "Collapse all headings", ja: "すべての見出しを折りたたむ", pl: "Zwiń wszystkie nagłówki"))

                    Button {
                        collapsedPositions.removeAll()
                    } label: {
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(collapsedPositions.isEmpty ? AppTheme.muted : AppTheme.slate)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(collapsedPositions.isEmpty)
                    .accessibilityLabel(env.preferences.t("展开全部标题", en: "Expand all headings", ja: "すべての見出しを展開", pl: "Rozwiń wszystkie nagłówki"))
                }

                Button {
                    dismiss()
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(AppTheme.secondary)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(env.preferences.t("关闭", en: "Close", ja: "閉じる", pl: "Zamknij"))
            }
            .padding(.leading, 16)
            .padding(.trailing, 6)
            .padding(.top, 8)
            .padding(.bottom, 4)

            Rectangle()
                .fill(AppTheme.border)
                .frame(height: 0.5)

            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 2) {
                        ForEach(visibleRows) { row in
                            outlineRow(row)
                                .id(row.id)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                }
                .onAppear {
                    if let activePos {
                        proxy.scrollTo(activePos, anchor: .center)
                    }
                }
            }
        }
        .background(AppTheme.card)
        .preferredColorScheme(env.preferences.colorScheme)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func outlineRow(_ row: MemoOutlineRow) -> some View {
        let isActive = activePos == row.item.pos
        let displayText = MemoOutlineBuilder.stripLeadingEmoji(row.item.text)
        return HStack(spacing: 0) {
            if row.hasChildren {
                Button {
                    if collapsedPositions.contains(row.item.pos) {
                        collapsedPositions.remove(row.item.pos)
                    } else {
                        collapsedPositions.insert(row.item.pos)
                    }
                } label: {
                    Image(systemName: row.isCollapsed ? "chevron.right" : "chevron.down")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(AppTheme.secondary)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(
                    row.isCollapsed
                        ? env.preferences.t("展开 \(row.item.text)", en: "Expand \(row.item.text)", pl: "Rozwiń \(row.item.text)")
                        : env.preferences.t("收起 \(row.item.text)", en: "Collapse \(row.item.text)", pl: "Zwiń \(row.item.text)")
                )
            } else {
                Color.clear
                    .frame(width: 44, height: 44)
            }

            Button {
                let targetPos = row.item.pos
                dismiss()
                DispatchQueue.main.async {
                    onSelectHeading(targetPos)
                }
            } label: {
                Text(displayText)
                    .font(.system(size: 14, weight: isActive ? .bold : .medium))
                    .foregroundStyle(isActive ? AppTheme.title : AppTheme.meta)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .padding(.vertical, 4)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.leading, CGFloat(row.depth) * 14)
        .padding(.trailing, 10)
        .background(
            RoundedRectangle(cornerRadius: 8)
                .fill(isActive ? AppTheme.searchFill : Color.clear)
        )
    }
}
