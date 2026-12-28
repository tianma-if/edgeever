import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActivityIndicator, Download, ExternalLink, FileText, MoreHorizontal, Pencil, PlayCircle, Share2, Trash2, X } from "./icons";
import { Alert, Pressable, Text, TextInput } from "./LocalizedText";
import {
  formatMobileAttachmentCacheSize,
  formatMobileResourceErrorMessage,
  MobileResourceCancelledError,
  MobileResourceDownloadError,
  MobileResourceOpenWithUnavailableError,
  type MobileAttachmentTarget,
  type MobileResourceDownloadProgress,
  type MobileResourceTarget,
  type MobileResourceTransferHooks,
} from "../lib/mobile-attachments";
import { isVideoMobileResourceTarget } from "../lib/mobile-video";
import { useMobileLocale, getMobileCatalog } from "../lib/mobile-locale";
import { resolveMobileThemeStyles, useMobileTheme } from "../lib/mobile-theme";

type MobileResourceActionsProps = {
  canMutate: boolean;
  onClose: () => void;
  onDelete?: (target: MobileResourceTarget) => Promise<void>;
  onDownload: (target: MobileResourceTarget, hooks?: MobileResourceTransferHooks) => Promise<void>;
  onOpenWith: (target: MobileResourceTarget, hooks?: MobileResourceTransferHooks) => Promise<void>;
  onPlay?: (target: MobileResourceTarget) => void;
  onRename?: (target: MobileResourceTarget, filename: string) => Promise<void>;
  onSaveAs: (target: MobileResourceTarget, hooks?: MobileResourceTransferHooks) => Promise<void>;
  target: MobileResourceTarget | null;
};

const copy = {
  "zh-CN": {
    attachmentActions: "附件操作",
    imageActions: "图片操作",
    cancel: "取消",
    delete: "删除",
    attachmentDeleteConfirm: "附件会从存储空间和当前笔记中永久删除，此操作无法撤销。",
    attachmentDeleteTitle: "删除附件",
    // Opens the file directly via Android ACTION_VIEW (or iOS preview/share sheet).
    play: "播放视频",
    openWith: "用其他应用打开",
    openWithFailed: "无法打开",
    openWithFailedMessage: "无法调用外部应用打开该文件，请尝试「分享」或「下载」。",
    openWithUnavailableTitle: "没有可用应用",
    openWithUnavailableMessage: "当前设备没有可打开此类型文件的应用，请尝试「分享」或「下载」。",
    // Opens the system share sheet (not a silent save-to-folder).
    share: "分享",
    // Saves to a user-chosen folder (Android SAF) or share-as-save fallback.
    download: "下载",
    downloadFailed: "无法下载",
    downloadFailedMessage: "下载失败，请重试",
    downloadingTitle: "正在下载",
    preparingDownload: "正在准备下载…",
    failed: "资源操作失败，请重试。",
    filename: "文件名",
    rename: "重命名",
    attachmentRenameTitle: "重命名附件",
    imageDeleteConfirm: "图片会从存储空间和当前笔记中永久删除，此操作无法撤销。",
    imageDeleteTitle: "删除图片",
    imageRenameTitle: "重命名图片",
    save: "保存",
    syncedOnly: "资源同步完成后才能重命名或删除。",
  },
  "en-US": {
    attachmentActions: "Attachment actions",
    imageActions: "Image actions",
    cancel: "Cancel",
    delete: "Delete",
    attachmentDeleteConfirm: "The attachment will be permanently removed from storage and this note. This cannot be undone.",
    attachmentDeleteTitle: "Delete attachment",
    // Opens the file directly via Android ACTION_VIEW (or iOS preview/share sheet).
    play: "Play video",
    openWith: "Open with",
    openWithFailed: "Unable to open",
    openWithFailedMessage: "Could not open this file with an external app. Try Share or Download.",
    openWithUnavailableTitle: "No app available",
    openWithUnavailableMessage: "No installed app can open this file type. Try Share or Download.",
    // Opens the system share sheet (not a silent save-to-folder).
    share: "Share",
    // Saves to a user-chosen folder (Android SAF) or share-as-save fallback.
    download: "Download",
    downloadFailed: "Unable to download",
    downloadFailedMessage: "Download failed. Please try again.",
    downloadingTitle: "Downloading",
    preparingDownload: "Preparing download…",
    failed: "The resource action failed. Try again.",
    filename: "Filename",
    rename: "Rename",
    attachmentRenameTitle: "Rename attachment",
    imageDeleteConfirm: "The image will be permanently removed from storage and this note. This cannot be undone.",
    imageDeleteTitle: "Delete image",
    imageRenameTitle: "Rename image",
    save: "Save",
    syncedOnly: "Rename and delete are available after the resource has synced.",
  },
  ja: {
    attachmentActions: "添付の操作",
    imageActions: "画像の操作",
    cancel: "キャンセル",
    delete: "削除",
    attachmentDeleteConfirm: "添付は保存領域とこのノートから完全に削除され、元に戻せません。",
    attachmentDeleteTitle: "添付を削除",
    play: "動画を再生",
    openWith: "他のアプリで開く",
    openWithFailed: "開けません",
    openWithFailedMessage: "外部アプリでこのファイルを開けませんでした。「共有」または「ダウンロード」をお試しください。",
    openWithUnavailableTitle: "対応アプリがありません",
    openWithUnavailableMessage: "この種類のファイルを開けるアプリが端末に見つかりません。「共有」または「ダウンロード」をお試しください。",
    share: "共有",
    download: "ダウンロード",
    downloadFailed: "ダウンロードできません",
    downloadFailedMessage: "ダウンロードに失敗しました。再試行してください。",
    downloadingTitle: "ダウンロード中",
    preparingDownload: "ダウンロードを準備しています…",
    failed: "リソース操作に失敗しました。再試行してください。",
    filename: "ファイル名",
    rename: "名前を変更",
    attachmentRenameTitle: "添付の名前を変更",
    imageDeleteConfirm: "画像は保存領域とこのノートから完全に削除され、元に戻せません。",
    imageDeleteTitle: "画像を削除",
    imageRenameTitle: "画像の名前を変更",
    save: "保存",
    syncedOnly: "リソースの同期が終わってから、名前の変更と削除ができます。",
  },
  pl: {
    attachmentActions: "Działania na załączniku",
    imageActions: "Działania na obrazie",
    cancel: "Anuluj",
    delete: "Usuń",
    attachmentDeleteConfirm: "Załącznik zostanie trwale usunięty z magazynu i z tej notatki. Tej operacji nie można cofnąć.",
    attachmentDeleteTitle: "Usuń załącznik",
    play: "Odtwórz wideo",
    openWith: "Otwórz w innej aplikacji",
    openWithFailed: "Nie można otworzyć",
    openWithFailedMessage: "Nie udało się otworzyć pliku w zewnętrznej aplikacji. Spróbuj opcji Udostępnij lub Pobierz.",
    openWithUnavailableTitle: "Brak dostępnej aplikacji",
    openWithUnavailableMessage: "Na tym urządzeniu nie ma aplikacji obsługującej ten typ pliku. Spróbuj opcji Udostępnij lub Pobierz.",
    share: "Udostępnij",
    download: "Pobierz",
    downloadFailed: "Nie można pobrać",
    downloadFailedMessage: "Pobieranie nie powiodło się. Spróbuj ponownie.",
    downloadingTitle: "Pobieranie",
    preparingDownload: "Przygotowywanie pobierania…",
    failed: "Działanie na zasobie nie powiodło się. Spróbuj ponownie.",
    filename: "Nazwa pliku",
    rename: "Zmień nazwę",
    attachmentRenameTitle: "Zmień nazwę załącznika",
    imageDeleteConfirm: "Obraz zostanie trwale usunięty z magazynu i z tej notatki. Tej operacji nie można cofnąć.",
    imageDeleteTitle: "Usuń obraz",
    imageRenameTitle: "Zmień nazwę obrazu",
    save: "Zapisz",
    syncedOnly: "Zmiana nazwy i usuwanie będą dostępne po zsynchronizowaniu zasobu.",
  },
  ru: {
    attachmentActions: "Действия с вложением",
    imageActions: "Действия с изображением",
    cancel: "Отмена",
    delete: "Удалить",
    attachmentDeleteConfirm: "Вложение будет безвозвратно удалено из хранилища и этой заметки. Это действие нельзя отменить.",
    attachmentDeleteTitle: "Удалить вложение",
    play: "Воспроизвести видео",
    openWith: "Открыть в другом приложении",
    openWithFailed: "Не удалось открыть",
    openWithFailedMessage: "Не удалось открыть файл во внешнем приложении. Попробуйте «Поделиться» или «Скачать».",
    openWithUnavailableTitle: "Нет подходящего приложения",
    openWithUnavailableMessage: "На устройстве нет приложения для открытия файлов этого типа. Попробуйте «Поделиться» или «Скачать».",
    share: "Поделиться",
    download: "Скачать",
    downloadFailed: "Не удалось скачать",
    downloadFailedMessage: "Не удалось загрузить файл. Попробуйте еще раз.",
    downloadingTitle: "Загрузка",
    preparingDownload: "Подготовка к загрузке…",
    failed: "Не удалось выполнить действие с ресурсом. Попробуйте снова.",
    filename: "Имя файла",
    rename: "Переименовать",
    attachmentRenameTitle: "Переименовать вложение",
    imageDeleteConfirm: "Изображение будет безвозвратно удалено из хранилища и этой заметки. Это действие нельзя отменить.",
    imageDeleteTitle: "Удалить изображение",
    imageRenameTitle: "Переименовать изображение",
    save: "Сохранить",
    syncedOnly: "Переименование и удаление будут доступны после синхронизации ресурса.",
  },
  "zh-TW": {
    attachmentActions: "附件操作",
    imageActions: "圖片操作",
    cancel: "取消",
    delete: "刪除",
    attachmentDeleteConfirm: "附件會從儲存空間和當前筆記中永久刪除，此操作無法撤銷。",
    attachmentDeleteTitle: "刪除附件",
    play: "播放影片",
    openWith: "用其他應用程式開啟",
    openWithFailed: "無法開啟",
    openWithFailedMessage: "無法呼叫外部應用程式開啟此檔案，請嘗試「分享」或「下載」。",
    openWithUnavailableTitle: "沒有可用應用程式",
    openWithUnavailableMessage: "目前裝置沒有可開啟此類型檔案的應用程式，請嘗試「分享」或「下載」。",
    share: "分享",
    download: "下載",
    downloadFailed: "無法下載",
    downloadFailedMessage: "下載失敗，請重試",
    downloadingTitle: "正在下載",
    preparingDownload: "正在準備下載…",
    failed: "資源操作失敗，請重試。",
    filename: "檔案名稱",
    rename: "重新命名",
    attachmentRenameTitle: "重新命名附件",
    imageDeleteConfirm: "圖片會從儲存空間和當前筆記中永久刪除，此操作無法撤銷。",
    imageDeleteTitle: "刪除圖片",
    imageRenameTitle: "重新命名圖片",
    save: "儲存",
    syncedOnly: "資源同步完成後才能重新命名或刪除。",
  },
  es: {
    attachmentActions: "Acciones del archivo adjunto",
    imageActions: "Acciones de la imagen",
    cancel: "Cancelar",
    delete: "Eliminar",
    attachmentDeleteConfirm: "El archivo adjunto se eliminará permanentemente del almacenamiento y de esta nota. Esta acción no se puede deshacer.",
    attachmentDeleteTitle: "Eliminar archivo adjunto",
    play: "Reproducir vídeo",
    openWith: "Abrir con otra aplicación",
    openWithFailed: "No se puede abrir",
    openWithFailedMessage: "No se pudo abrir este archivo con una aplicación externa. Prueba Compartir o Descargar.",
    openWithUnavailableTitle: "No hay ninguna aplicación disponible",
    openWithUnavailableMessage: "No hay ninguna aplicación instalada que pueda abrir este tipo de archivo. Prueba Compartir o Descargar.",
    share: "Compartir",
    download: "Descargar",
    downloadFailed: "No se puede descargar",
    downloadFailedMessage: "Error al descargar. Inténtalo de nuevo.",
    downloadingTitle: "Descargando",
    preparingDownload: "Preparando descarga…",
    failed: "Error al realizar la acción con el recurso. Inténtelo de nuevo.",
    filename: "Nombre de archivo",
    rename: "Renombrar",
    attachmentRenameTitle: "Renombrar archivo adjunto",
    imageDeleteConfirm: "La imagen se eliminará permanentemente del almacenamiento y de esta nota. Esta acción no se puede deshacer.",
    imageDeleteTitle: "Eliminar imagen",
    imageRenameTitle: "Renombrar imagen",
    save: "Guardar",
    syncedOnly: "Renombrar y eliminar están disponibles después de sincronizar el recurso.",
  },
  de: {
    attachmentActions: "Anhang-Aktionen",
    imageActions: "Bild-Aktionen",
    cancel: "Abbrechen",
    delete: "Löschen",
    attachmentDeleteConfirm: "Der Anhang wird dauerhaft aus dem Speicher und dieser Notiz entfernt. Dies kann nicht rückgängig gemacht werden.",
    attachmentDeleteTitle: "Anhang löschen",
    play: "Video abspielen",
    openWith: "Mit anderer App öffnen",
    openWithFailed: "Öffnen fehlgeschlagen",
    openWithFailedMessage: "Diese Datei konnte nicht mit einer externen App geöffnet werden. Versuchen Sie „Teilen“ oder „Herunterladen“.",
    openWithUnavailableTitle: "Keine App verfügbar",
    openWithUnavailableMessage: "Auf diesem Gerät ist keine App zum Öffnen dieses Dateityps installiert. Versuchen Sie „Teilen“ oder „Herunterladen“.",
    share: "Teilen",
    download: "Herunterladen",
    downloadFailed: "Herunterladen fehlgeschlagen",
    downloadFailedMessage: "Download fehlgeschlagen. Bitte erneut versuchen.",
    downloadingTitle: "Wird heruntergeladen",
    preparingDownload: "Download wird vorbereitet…",
    failed: "Ressourcenaktion fehlgeschlagen. Bitte versuchen Sie es erneut.",
    filename: "Dateiname",
    rename: "Umbenennen",
    attachmentRenameTitle: "Anhang umbenennen",
    imageDeleteConfirm: "Das Bild wird dauerhaft aus dem Speicher und dieser Notiz entfernt. Dies kann nicht rückgängig gemacht werden.",
    imageDeleteTitle: "Bild löschen",
    imageRenameTitle: "Bild umbenennen",
    save: "Speichern",
    syncedOnly: "Umbenennen und Löschen sind nach der Synchronisierung der Ressource verfügbar.",
  },
  fr: {
    attachmentActions: "Actions sur la pièce jointe",
    imageActions: "Actions sur l'image",
    cancel: "Annuler",
    delete: "Supprimer",
    attachmentDeleteConfirm: "La pièce jointe sera définitivement supprimée de l'espace de stockage et de cette note. Cette action est irréversible.",
    attachmentDeleteTitle: "Supprimer la pièce jointe",
    play: "Lire la vidéo",
    openWith: "Ouvrir avec une autre application",
    openWithFailed: "Impossible d'ouvrir",
    openWithFailedMessage: "Impossible d'ouvrir ce fichier avec une application externe. Essayez Partager ou Télécharger.",
    openWithUnavailableTitle: "Aucune application disponible",
    openWithUnavailableMessage: "Aucune application installée ne peut ouvrir ce type de fichier. Essayez Partager ou Télécharger.",
    share: "Partager",
    download: "Télécharger",
    downloadFailed: "Impossible de télécharger",
    downloadFailedMessage: "Échec du téléchargement. Veuillez réessayer.",
    downloadingTitle: "Téléchargement",
    preparingDownload: "Préparation du téléchargement…",
    failed: "L'action sur la ressource a échoué. Veuillez réessayer.",
    filename: "Nom du fichier",
    rename: "Renommer",
    attachmentRenameTitle: "Renommer la pièce jointe",
    imageDeleteConfirm: "L'image sera définitivement supprimée de l'espace de stockage et de cette note. Cette action est irréversible.",
    imageDeleteTitle: "Supprimer l'image",
    imageRenameTitle: "Renommer l'image",
    save: "Enregistrer",
    syncedOnly: "Le renommage et la suppression ne sont disponibles qu'après la synchronisation de la ressource.",
  },
} as const;

export const MobileAttachmentCard = ({
  busy = false,
  onActions,
  onOpen,
  target,
}: {
  busy?: boolean;
  onActions: () => void;
  onOpen: () => void;
  target: MobileAttachmentTarget;
}) => {
  const { resolvedTheme } = useMobileTheme();
  const styles = useMemo(() => resolveMobileThemeStyles(baseStyles, resolvedTheme), [resolvedTheme]);
  const { resolvedLocale } = useMobileLocale();
  const extension = target.filename.includes(".") ? target.filename.split(".").pop()?.toUpperCase() : "FILE";
  const longPressAtRef = useRef(0);

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityHint={getMobileCatalog(resolvedLocale).mobile.resources.shareAttachmentHint}
        accessibilityLabel={target.filename}
        accessibilityRole="button"
        disabled={busy}
        onLongPress={() => {
          longPressAtRef.current = Date.now();
          onActions();
        }}
        onPress={() => {
          if (Date.now() - longPressAtRef.current < 800) return;
          onOpen();
        }}
        style={styles.cardMain}
      >
        <View style={styles.fileIcon}>
          {busy ? <ActivityIndicator color="#363c44" size="small" /> : <FileText color="#363c44" size={20} />}
        </View>
        <View style={styles.cardText}>
          <Text numberOfLines={2} style={styles.filename}>{target.filename}</Text>
          <Text style={styles.fileType}>{extension || "FILE"}</Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityLabel={getMobileCatalog(resolvedLocale).mobile.resources.attachmentActions}
        accessibilityRole="button"
        disabled={busy}
        onPress={onActions}
        style={styles.moreButton}
      >
        <MoreHorizontal color="#525b66" size={21} />
      </Pressable>
    </View>
  );
};

export const MobileResourceActions = ({
  canMutate,
  onClose,
  onDelete,
  onDownload,
  onOpenWith,
  onPlay,
  onRename,
  onSaveAs,
  target,
}: MobileResourceActionsProps) => {
  const { resolvedTheme } = useMobileTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => resolveMobileThemeStyles(baseStyles, resolvedTheme), [resolvedTheme]);
  const { resolvedLocale } = useMobileLocale();
  const labels = copy[resolvedLocale];
  const selectionColor = resolvedTheme === "dark" ? "#f2f2f2" : "#2a3037";
  const [mode, setMode] = useState<"actions" | "rename" | "downloading">("actions");
  const [filename, setFilename] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<MobileResourceDownloadProgress | null>(null);
  const cancelDownloadRef = useRef<(() => Promise<void>) | null>(null);
  const modalDismissedRef = useRef(false);

  useEffect(() => {
    if (!target) return;
    setMode("actions");
    setFilename(target.filename);
    setError(null);
    setDownloadProgress(null);
    cancelDownloadRef.current = null;
    modalDismissedRef.current = false;
  }, [target]);

  if (!target) return null;

  const isImage = target.kind === "image";
  const actionsTitle = isImage ? labels.imageActions : labels.attachmentActions;
  const deleteTitle = isImage ? labels.imageDeleteTitle : labels.attachmentDeleteTitle;
  const deleteConfirm = isImage ? labels.imageDeleteConfirm : labels.attachmentDeleteConfirm;
  const renameTitle = isImage ? labels.imageRenameTitle : labels.attachmentRenameTitle;
  const sheetTitle = mode === "rename"
    ? renameTitle
    : mode === "downloading"
      ? labels.downloadingTitle
      : actionsTitle;

  const cancelActiveDownload = () => {
    void cancelDownloadRef.current?.();
  };

  const run = async (action: () => Promise<void>, closeAfter = true) => {
    setPending(true);
    setError(null);
    try {
      await action();
      if (closeAfter) onClose();
    } catch (actionError) {
      if (actionError instanceof MobileResourceCancelledError) {
        return;
      }
      setError(formatMobileResourceErrorMessage(actionError, labels.failed));
    } finally {
      setPending(false);
    }
  };

  /**
   * Share / download open Android system UI (share sheet or SAF folder picker).
   * Keep the Modal open while downloading so progress and cancel stay visible, then
   * dismiss it right before opening system UI so Android's activity-result channel is free.
   */
  const runSystemUiAction = async (
    action: (current: MobileResourceTarget, hooks: MobileResourceTransferHooks) => Promise<void>,
    failureTitle: string,
    failureMessage: string = labels.downloadFailedMessage,
  ) => {
    const current = target;
    if (!current || pending) return;
    setPending(true);
    setError(null);
    setDownloadProgress(null);
    cancelDownloadRef.current = null;
    modalDismissedRef.current = false;

    const dismissBeforeSystemUi = async () => {
      if (modalDismissedRef.current) return;
      modalDismissedRef.current = true;
      onClose();
      await new Promise((resolve) => setTimeout(resolve, 150));
    };

    try {
      await action(current, {
        onProgress: (progress) => {
          setMode("downloading");
          setDownloadProgress(progress);
        },
        onRegisterCancel: (cancel) => {
          cancelDownloadRef.current = cancel;
          if (cancel) {
            setMode("downloading");
          }
        },
        beforeSystemUi: dismissBeforeSystemUi,
      });
      if (!modalDismissedRef.current) {
        onClose();
      }
    } catch (actionError) {
      if (actionError instanceof MobileResourceCancelledError) {
        if (!modalDismissedRef.current) {
          setMode("actions");
          setDownloadProgress(null);
        }
        return;
      }
      if (!modalDismissedRef.current) {
        onClose();
      }
      if (actionError instanceof MobileResourceOpenWithUnavailableError) {
        Alert.alert(labels.openWithUnavailableTitle, labels.openWithUnavailableMessage);
        return;
      }
      Alert.alert(
        actionError instanceof MobileResourceDownloadError ? labels.downloadFailed : failureTitle,
        formatMobileResourceErrorMessage(actionError, failureMessage)
      );
    } finally {
      cancelDownloadRef.current = null;
      setPending(false);
      setDownloadProgress(null);
    }
  };

  const confirmDelete = () => {
    if (!onDelete) return;
    Alert.alert(deleteTitle, deleteConfirm, [
      { text: labels.cancel, style: "cancel" },
      { text: labels.delete, style: "destructive", onPress: () => void run(() => onDelete(target)) },
    ]);
  };

  const progressFraction = downloadProgress?.progress;
  const progressPercent = typeof progressFraction === "number" ? Math.round(progressFraction * 100) : null;
  const progressText = downloadProgress?.totalBytes
    ? `${progressPercent ?? 0}% · ${formatMobileAttachmentCacheSize(downloadProgress.bytesWritten)} / ${formatMobileAttachmentCacheSize(downloadProgress.totalBytes)}`
    : downloadProgress && downloadProgress.bytesWritten > 0
      ? formatMobileAttachmentCacheSize(downloadProgress.bytesWritten)
      : labels.preparingDownload;

  return (
    <Modal
      animationType="fade"
      onRequestClose={mode === "downloading" ? cancelActiveDownload : pending ? undefined : onClose}
      transparent
      visible
    >
      <KeyboardAvoidingView behavior="padding" style={styles.keyboard}>
        <Pressable disabled={pending} onPress={onClose} style={styles.backdrop}>
          <Pressable
            onPress={(event) => event.stopPropagation()}
            style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]}
          >
            <View style={styles.handle} />
            <View style={styles.sheetHeader}>
              <View style={styles.sheetHeaderText}>
                <Text style={styles.sheetTitle}>{sheetTitle}</Text>
                <Text numberOfLines={1} style={styles.sheetSubtitle}>{target.filename}</Text>
              </View>
              <Pressable
                accessibilityLabel={labels.cancel}
                accessibilityRole="button"
                disabled={pending && mode !== "downloading"}
                hitSlop={8}
                onPress={mode === "downloading" ? cancelActiveDownload : onClose}
                style={styles.closeButton}
              >
                <X color="#525b66" size={19} />
              </Pressable>
            </View>

            {mode === "actions" ? (
              <View style={styles.actions}>
                {onPlay && isVideoMobileResourceTarget(target) ? (
                  <ResourceActionRow
                    icon={<PlayCircle color="#2a3037" size={19} />}
                    label={labels.play}
                    onPress={() => {
                      const current = target;
                      onClose();
                      onPlay(current);
                    }}
                    pending={pending}
                    styles={styles}
                  />
                ) : null}
                <ResourceActionRow
                  icon={<ExternalLink color="#2a3037" size={19} />}
                  label={labels.openWith}
                  onPress={() => void runSystemUiAction(
                    (current, hooks) => onOpenWith(current, hooks),
                    labels.openWithFailed,
                    labels.openWithFailedMessage,
                  )}
                  pending={pending}
                  styles={styles}
                />
                <ResourceActionRow
                  icon={<Share2 color="#2a3037" size={19} />}
                  label={labels.share}
                  onPress={() => void runSystemUiAction((current, hooks) => onDownload(current, hooks), labels.failed)}
                  pending={pending}
                  styles={styles}
                />
                <ResourceActionRow
                  icon={<Download color="#2a3037" size={19} />}
                  label={labels.download}
                  onPress={() => void runSystemUiAction((current, hooks) => onSaveAs(current, hooks), labels.downloadFailed)}
                  pending={pending}
                  styles={styles}
                />
                {onRename && onDelete ? (
                  <>
                    <ResourceActionRow disabled={!canMutate} icon={<Pencil color={canMutate ? "#2a3037" : "#94a3b8"} size={19} />} label={labels.rename} onPress={() => setMode("rename")} pending={pending} styles={styles} />
                    <View style={styles.divider} />
                    <ResourceActionRow danger disabled={!canMutate} icon={<Trash2 color={canMutate ? "#be123c" : "#94a3b8"} size={19} />} label={labels.delete} onPress={confirmDelete} pending={pending} styles={styles} />
                    {!canMutate ? <Text style={styles.hint}>{labels.syncedOnly}</Text> : null}
                  </>
                ) : null}
              </View>
            ) : mode === "downloading" ? (
              <View style={styles.downloadPanel}>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: progressPercent !== null ? `${Math.max(4, progressPercent)}%` : "35%" },
                    ]}
                  />
                </View>
                <View style={styles.downloadMetaRow}>
                  <ActivityIndicator color="#363c44" size="small" />
                  <Text style={styles.downloadMetaText}>{progressText}</Text>
                </View>
                <View style={styles.formButtons}>
                  <Pressable accessibilityRole="button" onPress={cancelActiveDownload} style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>{labels.cancel}</Text>
                  </Pressable>
                </View>
              </View>
            ) : onRename ? (
              <View style={styles.renameForm}>
                <Text style={styles.inputLabel}>{labels.filename}</Text>
                <TextInput
                  autoFocus
                  editable={!pending}
                  maxLength={160}
                  onChangeText={setFilename}
                  selectionColor={selectionColor}
                  selectTextOnFocus
                  style={styles.input}
                  value={filename}
                />
                <View style={styles.formButtons}>
                  <Pressable disabled={pending} onPress={() => setMode("actions")} style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>{labels.cancel}</Text>
                  </Pressable>
                  <Pressable
                    disabled={pending || !filename.trim()}
                    onPress={() => void run(() => onRename(target, filename.trim()))}
                    style={[styles.primaryButton, (pending || !filename.trim()) && styles.disabled]}
                  >
                    {pending ? <ActivityIndicator color="#ffffff" size="small" /> : <Text style={styles.primaryButtonText}>{labels.save}</Text>}
                  </Pressable>
                </View>
              </View>
            ) : null}
            {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const ResourceActionRow = ({
  danger = false,
  disabled = false,
  icon,
  label,
  onPress,
  pending,
  styles,
}: {
  danger?: boolean;
  disabled?: boolean;
  icon: ReactNode;
  label: string;
  onPress: () => void;
  pending: boolean;
  styles: typeof baseStyles;
}) => (
  <Pressable
    accessibilityRole="button"
    disabled={disabled || pending}
    onPress={onPress}
    style={[styles.actionRow, disabled && styles.disabled]}
  >
    {icon}
    <Text style={[styles.actionLabel, danger && styles.dangerText]}>{label}</Text>
  </Pressable>
);

const baseStyles = StyleSheet.create({
  actionLabel: { color: "#2a3037", fontSize: 16, fontWeight: "600" },
  actionRow: { alignItems: "center", flexDirection: "row", gap: 14, minHeight: 52, paddingHorizontal: 6 },
  actions: { gap: 2, paddingTop: 8 },
  backdrop: { backgroundColor: "rgba(15,23,42,0.34)", flex: 1, justifyContent: "flex-end" },
  card: { alignItems: "center", backgroundColor: "#f7f8fa", borderColor: "#e4e7ec", borderRadius: 12, borderWidth: 1, flexDirection: "row", marginVertical: 6, minHeight: 64 },
  cardMain: { alignItems: "center", flex: 1, flexDirection: "row", gap: 12, minHeight: 62, paddingHorizontal: 12, paddingVertical: 9 },
  cardText: { flex: 1, gap: 3 },
  closeButton: { alignItems: "center", borderRadius: 8, height: 40, justifyContent: "center", width: 40 },
  dangerText: { color: "#be123c" },
  disabled: { opacity: 0.45 },
  divider: { backgroundColor: "#e4e7ec", height: 1, marginVertical: 4 },
  downloadMetaRow: { alignItems: "center", flexDirection: "row", gap: 8 },
  downloadMetaText: { color: "#525b66", flex: 1, fontSize: 13, fontWeight: "600" },
  downloadPanel: { gap: 12, paddingTop: 18 },
  error: { color: "#be123c", fontSize: 13, marginTop: 10 },
  fileIcon: { alignItems: "center", backgroundColor: "#f1f5f9", borderRadius: 10, height: 42, justifyContent: "center", width: 42 },
  filename: { color: "#2a3037", fontSize: 15, fontWeight: "700" },
  fileType: { color: "#7b8490", fontSize: 11, fontWeight: "700", letterSpacing: 0.6 },
  formButtons: { flexDirection: "row", gap: 10, justifyContent: "flex-end", marginTop: 14 },
  handle: { alignSelf: "center", backgroundColor: "#cbd5e1", borderRadius: 999, height: 4, marginBottom: 14, width: 42 },
  hint: { color: "#7b8490", fontSize: 12, lineHeight: 18, marginTop: 4 },
  input: { backgroundColor: "#f7f8fa", borderColor: "#cbd5e1", borderRadius: 9, borderWidth: 1, color: "#2a3037", fontSize: 16, minHeight: 46, paddingHorizontal: 12 },
  inputLabel: { color: "#525b66", fontSize: 13, fontWeight: "600" },
  keyboard: { flex: 1 },
  moreButton: { alignItems: "center", alignSelf: "stretch", justifyContent: "center", minWidth: 48 },
  primaryButton: { alignItems: "center", backgroundColor: "#2a3037", borderRadius: 9, justifyContent: "center", minHeight: 42, minWidth: 84, paddingHorizontal: 16 },
  primaryButtonText: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
  progressFill: { backgroundColor: "#2a3037", borderRadius: 999, height: "100%" },
  progressTrack: { backgroundColor: "#e4e7ec", borderRadius: 999, height: 8, overflow: "hidden", width: "100%" },
  renameForm: { gap: 8, paddingTop: 14 },
  secondaryButton: { alignItems: "center", borderColor: "#cbd5e1", borderRadius: 9, borderWidth: 1, justifyContent: "center", minHeight: 42, minWidth: 84, paddingHorizontal: 16 },
  secondaryButtonText: { color: "#525b66", fontSize: 14, fontWeight: "700" },
  sheet: { backgroundColor: "#ffffff", borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 24, paddingHorizontal: 20, paddingTop: 10 },
  sheetHeader: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  sheetHeaderText: { flex: 1, gap: 3 },
  sheetSubtitle: { color: "#7b8490", fontSize: 13 },
  sheetTitle: { color: "#2a3037", fontSize: 19, fontWeight: "800" },
});
