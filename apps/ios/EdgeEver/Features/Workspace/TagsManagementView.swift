import SwiftUI

struct TagsManagementView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var tags: [TagSummary] = []
    @State private var isLoading = true
    @State private var renameFrom = ""
    @State private var renameTo = ""
    @State private var error: String?

    var body: some View {
        VStack(spacing: 12) {
            if let error {
                Text(error).font(.system(size: 13)).foregroundStyle(AppTheme.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if isLoading && tags.isEmpty {
                settingsListCard {
                    HStack(spacing: 10) {
                        ProgressView()
                        Text(env.preferences.t("正在加载标签…", en: "Loading tags…", ja: "タグを読み込み中…", pl: "Wczytywanie tagów…"))
                            .font(.system(size: 13))
                            .foregroundStyle(AppTheme.secondary)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(20)
                }
            } else if tags.isEmpty {
                settingsListCard {
                    Text(env.preferences.t("暂无标签", en: "No tags yet", ja: "タグはまだありません", pl: "Brak tagów"))
                        .font(.system(size: 13))
                        .foregroundStyle(AppTheme.secondary)
                        .frame(maxWidth: .infinity)
                        .padding(20)
                }
            } else {
                settingsListCard {
                    ForEach(Array(tags.enumerated()), id: \.element.name) { index, tag in
                        HStack(spacing: 8) {
                            Text("#\(tag.name)")
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(AppTheme.title)
                            Spacer()
                            Text("\(tag.memoCount)")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(AppTheme.secondary)
                            Menu {
                                Button(env.preferences.t("重命名", en: "Rename", pl: "Zmień nazwę")) {
                                    renameFrom = tag.name
                                    renameTo = tag.name
                                }
                                Button(role: .destructive) {
                                    Task { await deleteTag(tag.name) }
                                } label: {
                                    Text(env.preferences.t("删除", en: "Delete", pl: "Usuń"))
                                }
                            } label: {
                                Image(systemName: "ellipsis")
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundStyle(AppTheme.secondary)
                                    .frame(minWidth: 44, minHeight: 44)
                                    .contentShape(Rectangle())
                            }
                            .accessibilityLabel(env.preferences.t("标签操作", en: "Tag actions", pl: "Działania na tagu"))
                        }
                        .padding(.leading, 16)
                        .padding(.trailing, 4)
                        .frame(minHeight: 52)
                        .overlay(alignment: .top) {
                            if index > 0 { Rectangle().fill(AppTheme.cardBorder).frame(height: 1) }
                        }
                        .contextMenu {
                            Button(env.preferences.t("重命名", en: "Rename", pl: "Zmień nazwę")) {
                                renameFrom = tag.name
                                renameTo = tag.name
                            }
                            Button(role: .destructive) {
                                Task { await deleteTag(tag.name) }
                            } label: {
                                Text(env.preferences.t("删除", en: "Delete", pl: "Usuń"))
                            }
                        }
                    }
                }
            }
        }
        .task { await load() }
        .alert(env.preferences.t("重命名标签", en: "Rename tag", pl: "Zmień nazwę tagu"), isPresented: Binding(
            get: { !renameFrom.isEmpty },
            set: { if !$0 { renameFrom = "" } }
        )) {
            TextField(env.preferences.t("新名称", en: "New name", pl: "Nowa nazwa"), text: $renameTo)
            Button(env.preferences.t("保存", en: "Save", pl: "Zapisz")) { Task { await rename() } }
            Button(env.preferences.t("取消", en: "Cancel", pl: "Anuluj"), role: .cancel) { renameFrom = "" }
        }
    }

    private func settingsListCard<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(spacing: 0) { content() }
            .background(AppTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
    }

    private func load() async {
        isLoading = true
        defer { isLoading = false }
        do { tags = try await env.session.client.listTags() }
        catch let err { error = err.localizedDescription }
    }

    private func rename() async {
        do {
            try await env.session.client.renameTag(tag: renameFrom, name: renameTo)
            renameFrom = ""
            await load()
            await env.runSyncCycle()
        } catch let err { error = err.localizedDescription }
    }

    private func deleteTag(_ name: String) async {
        do {
            try await env.session.client.deleteTag(tag: name)
            await load()
            await env.runSyncCycle()
        } catch let err { error = err.localizedDescription }
    }
}
