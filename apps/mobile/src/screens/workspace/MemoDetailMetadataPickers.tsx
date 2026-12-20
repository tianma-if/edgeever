import type { MemoDetail, Notebook } from "@edgeever/shared/mobile-native";
import { View } from "react-native";
import { ChevronDown } from "../../components/icons";
import { Pressable, Text } from "../../components/LocalizedText";
import { styles } from "../workspace-styles";
import { parseTags } from "../workspace-utils";
import { NotebookPickerModal, TagPickerModal } from "../WorkspacePickers";

export const MemoDetailMetadataPickers = ({
  dataScope,
  editorNotebookId,
  editorNotebookPickerOpen,
  editorTagPickerOpen,
  editorTagsText,
  editorUploadSourcePicker,
  handleViewerNotebookSelect,
  isEditing,
  isSaving,
  markEditorDirty,
  metadataActionsStyle,
  metadataCancelStyle,
  metadataCancelTextStyle,
  metadataSaving,
  notebookName,
  notebooks,
  saveViewerMetadata,
  setEditorNotebookId,
  setEditorNotebookPickerOpen,
  setEditorTagPickerOpen,
  setEditorTagsText,
  setViewerNotebookPickerOpen,
  setViewerTags,
  setViewerTagsOpen,
  viewerNotebookId,
  viewerNotebookPickerOpen,
  viewerTags,
  viewerTagsOpen,
}: {
  dataScope: string;
  editorNotebookId: string;
  editorNotebookPickerOpen: boolean;
  editorTagPickerOpen: boolean;
  editorTagsText: string;
  editorUploadSourcePicker: React.ReactNode;
  handleViewerNotebookSelect: (nextNotebookId: string) => void;
  isEditing: boolean;
  isSaving: boolean;
  markEditorDirty: () => void;
  metadataActionsStyle: object;
  metadataCancelStyle: object;
  metadataCancelTextStyle: object;
  metadataSaving: boolean;
  notebookName: string;
  notebooks: Notebook[];
  saveViewerMetadata: () => Promise<void>;
  setEditorNotebookId: (id: string) => void;
  setEditorNotebookPickerOpen: (open: boolean) => void;
  setEditorTagPickerOpen: (open: boolean) => void;
  setEditorTagsText: (text: string) => void;
  setViewerNotebookPickerOpen: (open: boolean) => void;
  setViewerTags: (tags: string[]) => void;
  setViewerTagsOpen: (open: boolean) => void;
  viewerNotebookId: string;
  viewerNotebookPickerOpen: boolean;
  viewerTags: string[];
  viewerTagsOpen: boolean;
  memo?: MemoDetail | null;
}) => (
  isEditing ? (
    <>
      <NotebookPickerModal
        activeNotebookId={editorNotebookId}
        includeAllNotes={false}
        notebooks={notebooks}
        onClose={() => setEditorNotebookPickerOpen(false)}
        onSelect={(nextNotebookId) => {
          if (!nextNotebookId || nextNotebookId === "all") {
            setEditorNotebookPickerOpen(false);
            return;
          }
          setEditorNotebookId(nextNotebookId);
          setEditorNotebookPickerOpen(false);
          markEditorDirty();
        }}
        visible={editorNotebookPickerOpen}
      />
      <TagPickerModal
        dataScope={dataScope}
        onChange={(nextTags) => {
          setEditorTagsText(nextTags.join(", "));
          markEditorDirty();
        }}
        onClose={() => setEditorTagPickerOpen(false)}
        selectedTags={parseTags(editorTagsText)}
        visible={editorTagPickerOpen}
      />
      {editorUploadSourcePicker}
    </>
  ) : (
    <>
      <TagPickerModal
        dataScope={dataScope}
        disabled={metadataSaving}
        headerContent={(
          <Pressable
            accessibilityLabel="所在笔记本"
            accessibilityRole="button"
            disabled={metadataSaving}
            onPress={() => {
              setViewerTagsOpen(false);
              setViewerNotebookPickerOpen(true);
            }}
            style={styles.detailNotebookButton}
          >
            <Text numberOfLines={1} style={styles.detailNotebookName}>
              {notebooks.find((notebook) => notebook.id === viewerNotebookId)?.name ?? notebookName}
            </Text>
            <ChevronDown color="#64748b" size={14} />
          </Pressable>
        )}
        footerContent={(
          <View style={metadataActionsStyle}>
            <Pressable accessibilityRole="button" disabled={metadataSaving} onPress={() => setViewerTagsOpen(false)} style={[styles.createMemoDoneButton, metadataCancelStyle]}>
              <Text style={[styles.createMemoDoneText, metadataCancelTextStyle]}>取消</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={metadataSaving || isSaving} onPress={() => void saveViewerMetadata()} style={[styles.createMemoDoneButton, (metadataSaving || isSaving) && styles.createMemoDoneButtonDisabled]}>
              <Text style={[styles.createMemoDoneText, (metadataSaving || isSaving) && styles.createMemoDoneTextDisabled]}>{metadataSaving ? "保存中" : "保存"}</Text>
            </Pressable>
          </View>
        )}
        onChange={setViewerTags}
        onClose={() => { if (!metadataSaving) setViewerTagsOpen(false); }}
        selectedTags={viewerTags}
        visible={viewerTagsOpen}
      />
      <NotebookPickerModal
        activeNotebookId={viewerNotebookId}
        includeAllNotes={false}
        notebooks={notebooks}
        onClose={() => {
          setViewerNotebookPickerOpen(false);
          setViewerTagsOpen(true);
        }}
        onSelect={handleViewerNotebookSelect}
        visible={viewerNotebookPickerOpen}
      />
    </>
  )
);
