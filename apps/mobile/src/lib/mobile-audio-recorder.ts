import type { MobileEditorLocale } from "@edgeever/shared/mobile-editor";
import type { MobileImageUploadAsset } from "./mobile-image-upload";

export const MOBILE_AUDIO_RECORDING_MIME_TYPE = "audio/mp4";
export const MIN_AUDIO_RECORDING_DURATION_MS = 300;

export type MobileAudioRecorderCopy = {
  toolbarAction: string;
  title: string;
  subtitle: string;
  preparing: string;
  recording: string;
  paused: string;
  pause: string;
  resume: string;
  finish: string;
  cancel: string;
  retry: string;
  close: string;
  tooShort: string;
  startFailed: string;
  finishFailed: string;
  permissionTitle: string;
  permissionAskMessage: string;
  permissionSettingsMessage: string;
  openSettings: string;
  confirm: string;
  syncingNoteTitle: string;
  syncingNoteMessage: string;
};

export const MOBILE_AUDIO_RECORDER_COPY: Record<MobileEditorLocale, MobileAudioRecorderCopy> = {
  "zh-CN": {
    toolbarAction: "录制音频",
    title: "录制音频",
    subtitle: "录完后将自动上传并插入当前笔记",
    preparing: "正在准备麦克风...",
    recording: "正在录音",
    paused: "已暂停",
    pause: "暂停",
    resume: "继续",
    finish: "完成并插入",
    cancel: "取消",
    retry: "重试",
    close: "关闭",
    tooShort: "录音时间太短，请再多录制一点。",
    startFailed: "无法启动录音，请检查麦克风是否被其他应用占用。",
    finishFailed: "未能保存本次录音，请重试。",
    permissionTitle: "需要麦克风权限",
    permissionAskMessage: "允许 EdgeEver 使用麦克风后，才能在笔记中录制音频。",
    permissionSettingsMessage: "麦克风权限已被关闭。请前往系统设置允许 EdgeEver 使用麦克风。",
    openSettings: "前往设置",
    confirm: "确定",
    syncingNoteTitle: "正在同步新笔记",
    syncingNoteMessage: "首次同步完成后即可上传本地录音。",
  },
  "zh-TW": {
    toolbarAction: "錄製音訊",
    title: "錄製音訊",
    subtitle: "錄製完成後將自動上傳並插入目前筆記",
    preparing: "正在準備麥克風...",
    recording: "正在錄音",
    paused: "已暫停",
    pause: "暫停",
    resume: "繼續",
    finish: "完成並插入",
    cancel: "取消",
    retry: "重試",
    close: "關閉",
    tooShort: "錄音時間太短，請再多錄製一點。",
    startFailed: "無法啟動錄音，請檢查麥克風是否正被其他應用使用。",
    finishFailed: "無法儲存本次錄音，請重試。",
    permissionTitle: "需要麥克風權限",
    permissionAskMessage: "允許 EdgeEver 使用麥克風後，才能在筆記中錄製音訊。",
    permissionSettingsMessage: "麥克風權限已關閉。請前往系統設定允許 EdgeEver 使用麥克風。",
    openSettings: "前往設定",
    confirm: "確定",
    syncingNoteTitle: "正在同步新筆記",
    syncingNoteMessage: "首次同步完成後即可上傳本地錄音。",
  },
  "en-US": {
    toolbarAction: "Record audio",
    title: "Record audio",
    subtitle: "Uploads and inserts into the note when finished",
    preparing: "Preparing microphone...",
    recording: "Recording",
    paused: "Paused",
    pause: "Pause",
    resume: "Resume",
    finish: "Finish & insert",
    cancel: "Cancel",
    retry: "Retry",
    close: "Close",
    tooShort: "Recording is too short. Please record a bit longer.",
    startFailed: "Could not start recording. Check if another app is using the microphone.",
    finishFailed: "Could not save this recording. Please try again.",
    permissionTitle: "Microphone access required",
    permissionAskMessage: "Allow EdgeEver to access your microphone to record audio in notes.",
    permissionSettingsMessage: "Microphone permission is turned off. Allow EdgeEver to use your microphone in Settings.",
    openSettings: "Open settings",
    confirm: "OK",
    syncingNoteTitle: "New note is syncing",
    syncingNoteMessage: "Wait for the first sync to finish before uploading recordings.",
  },
  ja: {
    toolbarAction: "音声を録音",
    title: "音声を録音",
    subtitle: "録音完了後に自動アップロードしてノートに挿入します",
    preparing: "マイクを準備しています...",
    recording: "録音中",
    paused: "一時停止中",
    pause: "一時停止",
    resume: "再開",
    finish: "完了して挿入",
    cancel: "キャンセル",
    retry: "再試行",
    close: "閉じる",
    tooShort: "録音が短すぎます。もう少し長く録音してください。",
    startFailed: "録音を開始できませんでした。他のアプリがマイクを使用していないか確認してください。",
    finishFailed: "録音を保存できませんでした。もう一度お試しください。",
    permissionTitle: "マイクの許可が必要です",
    permissionAskMessage: "ノートに音声を録音するには、EdgeEver にマイクへのアクセスを許可してください。",
    permissionSettingsMessage: "マイクの許可がオフになっています。設定から EdgeEver のマイクアクセスを許可してください。",
    openSettings: "設定を開く",
    confirm: "OK",
    syncingNoteTitle: "新しいノートを同期しています",
    syncingNoteMessage: "初回の同期が完了すると録音をアップロードできます。",
  },
  pl: {
    toolbarAction: "Nagraj dźwięk",
    title: "Nagraj dźwięk",
    subtitle: "Po zakończeniu nagranie zostanie przesłane i wstawione do notatki",
    preparing: "Przygotowywanie mikrofonu...",
    recording: "Nagrywanie",
    paused: "Wstrzymano",
    pause: "Wstrzymaj",
    resume: "Wznów",
    finish: "Zakończ i wstaw",
    cancel: "Anuluj",
    retry: "Ponów",
    close: "Zamknij",
    tooShort: "Nagranie jest zbyt krótkie. Nagraj chwilę dłużej.",
    startFailed: "Nie udało się rozpocząć nagrywania. Sprawdź, czy inna aplikacja nie używa mikrofonu.",
    finishFailed: "Nie udało się zapisać nagrania. Spróbuj ponownie.",
    permissionTitle: "Wymagany dostęp do mikrofonu",
    permissionAskMessage: "Zezwól aplikacji EdgeEver na dostęp do mikrofonu, aby nagrywać dźwięk w notatkach.",
    permissionSettingsMessage: "Dostęp do mikrofonu jest wyłączony. Włącz go dla aplikacji EdgeEver w ustawieniach.",
    openSettings: "Otwórz ustawienia",
    confirm: "OK",
    syncingNoteTitle: "Trwa synchronizacja nowej notatki",
    syncingNoteMessage: "Poczekaj na zakończenie pierwszej synchronizacji przed przesłaniem nagrania.",
  },
  ru: {
    toolbarAction: "Записать аудио",
    title: "Запись аудио",
    subtitle: "После завершения запись будет загружена и вставлена в заметку",
    preparing: "Подготовка микрофона...",
    recording: "Идёт запись",
    paused: "Пауза",
    pause: "Пауза",
    resume: "Продолжить",
    finish: "Готово и вставить",
    cancel: "Отмена",
    retry: "Повторить",
    close: "Закрыть",
    tooShort: "Запись слишком короткая. Запишите немного дольше.",
    startFailed: "Не удалось начать запись. Проверьте, не использует ли микрофон другое приложение.",
    finishFailed: "Не удалось сохранить запись. Попробуйте ещё раз.",
    permissionTitle: "Требуется доступ к микрофону",
    permissionAskMessage: "Разрешите EdgeEver доступ к микрофону для записи аудио в заметках.",
    permissionSettingsMessage: "Доступ к микрофону отключён. Разрешите его для EdgeEver в настройках устройства.",
    openSettings: "Открыть настройки",
    confirm: "ОК",
    syncingNoteTitle: "Синхронизация новой заметки",
    syncingNoteMessage: "Дождитесь первой синхронизации, чтобы загружать аудиозаписи.",
  },
  es: {
    toolbarAction: "Grabar audio",
    title: "Grabar audio",
    subtitle: "Se subirá e insertará en la nota al finalizar",
    preparing: "Preparando micrófono...",
    recording: "Grabando",
    paused: "En pausa",
    pause: "Pausar",
    resume: "Reanudar",
    finish: "Finalizar e insertar",
    cancel: "Cancelar",
    retry: "Reintentar",
    close: "Cerrar",
    tooShort: "La grabación es demasiado corta. Graba un poco más.",
    startFailed: "No se pudo iniciar la grabación. Comprueba si otra app está usando el micrófono.",
    finishFailed: "No se pudo guardar la grabación. Inténtalo de nuevo.",
    permissionTitle: "Se requiere acceso al micrófono",
    permissionAskMessage: "Permite que EdgeEver use tu micrófono para grabar audio en las notas.",
    permissionSettingsMessage: "El permiso del micrófono está desactivado. Actívalo para EdgeEver en Ajustes.",
    openSettings: "Abrir ajustes",
    confirm: "Aceptar",
    syncingNoteTitle: "Sincronizando nueva nota",
    syncingNoteMessage: "Espera a que termine la primera sincronización para subir grabaciones.",
  },
  de: {
    toolbarAction: "Audio aufnehmen",
    title: "Audio aufnehmen",
    subtitle: "Wird nach Abschluss hochgeladen und in die Notiz eingefügt",
    preparing: "Mikrofon wird vorbereitet...",
    recording: "Aufnahme läuft",
    paused: "Pausiert",
    pause: "Pause",
    resume: "Fortsetzen",
    finish: "Fertig & einfügen",
    cancel: "Abbrechen",
    retry: "Erneut versuchen",
    close: "Schließen",
    tooShort: "Die Aufnahme ist zu kurz. Bitte etwas länger aufnehmen.",
    startFailed: "Aufnahme konnte nicht gestartet werden. Prüfe, ob eine andere App das Mikrofon nutzt.",
    finishFailed: "Aufnahme konnte nicht gespeichert werden. Bitte erneut versuchen.",
    permissionTitle: "Mikrofonzugriff erforderlich",
    permissionAskMessage: "Erlaube EdgeEver den Zugriff auf das Mikrofon, um Audio in Notizen aufzunehmen.",
    permissionSettingsMessage: "Der Mikrofonzugriff ist deaktiviert. Bitte aktiviere ihn für EdgeEver in den Einstellungen.",
    openSettings: "Einstellungen öffnen",
    confirm: "OK",
    syncingNoteTitle: "Neue Notiz wird synchronisiert",
    syncingNoteMessage: "Warte auf den Abschluss der ersten Synchronisierung, bevor du Aufnahmen hochlädst.",
  },
  fr: {
    toolbarAction: "Enregistrer un audio",
    title: "Enregistrer un audio",
    subtitle: "L'enregistrement sera importé et inséré dans la note une fois terminé",
    preparing: "Préparation du microphone...",
    recording: "Enregistrement",
    paused: "En pause",
    pause: "Pause",
    resume: "Reprendre",
    finish: "Terminer et insérer",
    cancel: "Annuler",
    retry: "Réessayer",
    close: "Fermer",
    tooShort: "L'enregistrement est trop court. Enregistrez un peu plus longtemps.",
    startFailed: "Impossible de démarrer l'enregistrement. Vérifiez qu'aucune autre app n'utilise le micro.",
    finishFailed: "Impossible d'enregistrer ce fichier audio. Veuillez réessayer.",
    permissionTitle: "Accès au microphone requis",
    permissionAskMessage: "Autorisez EdgeEver à accéder au microphone pour enregistrer de l'audio dans vos notes.",
    permissionSettingsMessage: "L'autorisation du microphone est désactivée. Activez-la pour EdgeEver dans les Réglages.",
    openSettings: "Ouvrir les réglages",
    confirm: "OK",
    syncingNoteTitle: "Synchronisation de la nouvelle note",
    syncingNoteMessage: "Attendez la fin de la première synchronisation pour importer des enregistrements.",
  },
};

export const getMobileAudioRecorderCopy = (locale: MobileEditorLocale): MobileAudioRecorderCopy =>
  MOBILE_AUDIO_RECORDER_COPY[locale] ?? MOBILE_AUDIO_RECORDER_COPY["en-US"];

export const getMobileAudioRecorderActionLabel = (locale: MobileEditorLocale): string =>
  getMobileAudioRecorderCopy(locale).toolbarAction;

export const formatAudioRecordingFilename = (timestamp = Date.now()): string =>
  `recording-${new Date(timestamp).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}.m4a`;

export const formatAudioRecordingDuration = (durationMillis: number): string => {
  const safeSeconds = Math.max(0, Math.floor(durationMillis / 1000));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
};

export const createRecordedAudioUploadAsset = (
  uri: string,
  timestamp = Date.now(),
): MobileImageUploadAsset => ({
  uri,
  name: formatAudioRecordingFilename(timestamp),
  mimeType: MOBILE_AUDIO_RECORDING_MIME_TYPE,
});
