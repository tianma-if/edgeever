import type { Editor } from "@tiptap/core";
import type {} from "@tiptap/extension-details";
import type {} from "@tiptap/extension-table";
import { EditorState, Selection, TextSelection } from "@tiptap/pm/state";
import type { ImageWidthPresetId } from "./image-display";

export type MobileEditorLocale = "zh-CN" | "zh-TW" | "en-US" | "ja" | "pl" | "ru" | "es" | "de" | "fr";

export type MobileEditorToolbarActionId =
  | "undo"
  | "redo"
  | "image"
  | "bold"
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "increaseListIndent"
  | "decreaseListIndent"
  | "blockquote"
  | "codeBlock"
  | "table"
  | "details"
  | "horizontalRule";

export type MobileSlashCommandId =
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "table"
  | "codeBlock"
  | "blockquote"
  | "details"
  | "horizontalRule"
  | "image";

export const MOBILE_EDITOR_ACTIVE_FLAGS = {
  bold: 1,
  taskList: 2,
  bulletList: 8,
  blockquote: 16,
  heading1: 32,
  heading2: 64,
  heading3: 128,
  orderedList: 256,
  codeBlock: 512,
  table: 1024,
  details: 2048,
} as const;

export const MOBILE_EDITOR_TOOLBAR_ACTIONS = [
  { id: "undo", activeFlag: 0 },
  { id: "redo", activeFlag: 0 },
  { id: "image", activeFlag: 0 },
  { id: "bold", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.bold },
  { id: "heading1", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.heading1 },
  { id: "heading2", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.heading2 },
  { id: "heading3", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.heading3 },
  { id: "bulletList", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.bulletList },
  { id: "orderedList", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.orderedList },
  { id: "taskList", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.taskList },
  { id: "increaseListIndent", activeFlag: 0 },
  { id: "decreaseListIndent", activeFlag: 0 },
  { id: "blockquote", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.blockquote },
  { id: "codeBlock", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.codeBlock },
  { id: "table", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.table },
  { id: "details", activeFlag: MOBILE_EDITOR_ACTIVE_FLAGS.details },
  { id: "horizontalRule", activeFlag: 0 },
] as const satisfies ReadonlyArray<{
  id: MobileEditorToolbarActionId;
  activeFlag: number;
}>;

export const MOBILE_SLASH_COMMANDS: ReadonlyArray<{
  id: MobileSlashCommandId;
  badge: string;
  aliases: readonly string[];
}> = [
  { id: "heading1", badge: "H1", aliases: ["h1", "heading1", "title", "bt1"] },
  { id: "heading2", badge: "H2", aliases: ["h2", "heading2", "bt2"] },
  { id: "heading3", badge: "H3", aliases: ["h3", "heading3", "bt3"] },
  { id: "bulletList", badge: "•", aliases: ["ul", "bullet", "list", "wxlb"] },
  { id: "orderedList", badge: "1.", aliases: ["ol", "ordered", "number", "yxlb"] },
  { id: "taskList", badge: "☑", aliases: ["todo", "task", "check", "rw", "db"] },
  { id: "table", badge: "⊞", aliases: ["table", "grid", "bg"] },
  { id: "codeBlock", badge: "</>", aliases: ["code", "codeblock", "pre", "dm"] },
  { id: "blockquote", badge: "❝", aliases: ["quote", "blockquote", "yy"] },
  { id: "details", badge: "▸", aliases: ["details", "toggle", "collapse", "zd"] },
  { id: "horizontalRule", badge: "—", aliases: ["hr", "divider", "line", "fgx"] },
  { id: "image", badge: "IMG", aliases: ["image", "img", "photo", "tp"] },
];

const MOBILE_EDITOR_COPY = {
  "zh-CN": {
    placeholder: "开始记录...",
    noteLink: {
      menu: "引用笔记",
      empty: "没有找到可引用的笔记",
      close: "关闭",
      untitled: "无标题笔记",
      createNote: "新建笔记",
      createNotePlaceholder: "输入新笔记名称",
      createNoteHint: "按回车创建并引用",
      createNoteCreating: "正在创建…",
      createNoteFailed: "创建失败，请重试。",
    },
    toolbar: "编辑器工具栏",
    actions: {
      undo: "撤销",
      redo: "重做",
      image: "上传图片",
      bold: "加粗",
      bulletList: "无序列表",
      taskList: "任务清单",
      increaseListIndent: "增加列表层级（Tab）",
      decreaseListIndent: "减少列表层级（Shift + Tab）",
      blockquote: "引用",
      horizontalRule: "分割线",
      heading1: "一级标题",
      heading2: "二级标题",
      heading3: "三级标题",
      orderedList: "有序列表",
      codeBlock: "代码块",
      table: "表格",
      details: "折叠块",
    },
    slash: {
      title: "插入块",
      empty: "没有匹配的命令",
    },
    imageScale: "图片显示尺寸",
    imageSizes: {
      small: "较小",
      medium: "适中",
      large: "较大",
      full: "铺满",
    },
    attachmentPrefix: "附件：",
    close: "关闭",
    ai: {
      generationFailed: "AI 生成失败。",
      promptMissing: "所选指令已不存在，请重新选择。",
      selectionExpired: "笔记内容已变化，选区已失效，请重新选择文本。",
      incompleteTruncated: "结果不完整：模型达到了输出上限。可以插入到后面，但不能用它替换选中内容。",
      incompleteStopped: "生成已停止，结果不完整。可以插入到后面，但不能用它替换选中内容。",
      incompleteInterrupted: "结果不完整：生成中途中断。可以插入到后面，但不能用它替换选中内容。",
      progressPart: "正在生成第 {{part}}/{{parts}} 段…",
      incompleteParts: "结果不完整：第 {{parts}} 段未能完成，保留了原文。可以插入到后面，但不能用它替换选中内容。",
      openForNote: "用 AI 处理正文或选中内容",
      openForSelection: "用 AI 处理选中内容",
      emptyNote: "请先输入正文内容。",
      selectionUpdated: "AI 已更新选中内容。",
      actions: {
        summarize: "精简总结",
        "extract-key-points": "提炼要点",
        "extract-todos": "提取待办",
        "rewrite-proofread": "改写与校对",
        translate: "全文翻译",
        "improve-writing": "润色表达",
        "fix-spelling-grammar": "修正错别字与语法",
        "make-shorter": "精炼表达",
        "make-longer": "扩写内容",
        "simplify-language": "简化表达",
        "change-tone": "改变语气",
        "continue-writing": "继续写作",
        custom: "自定义指令",
      },
      languages: {
        en: "英语",
        "zh-CN": "简体中文",
        "zh-TW": "繁体中文",
        ja: "日语",
        ko: "韩语",
        es: "西班牙语",
        fr: "法语",
        de: "德语",
        pt: "葡萄牙语",
        pl: "波兰语",
      },
      tones: {
        professional: "专业",
        friendly: "友好",
        casual: "轻松",
        direct: "直接",
      },
      chooseAction: "选择处理方式",
      chooseTargetLanguage: "选择目标语言",
      chooseTone: "选择语气",
      noteTitle: "AI 全文助手",
      selectionTitle: "AI 选区助手",
      noteScopeHint: "未选择文字，将处理整篇正文。",
      selectionScopeHint: "只处理当前选中的正文。",
      action: "处理方式",
      targetLanguage: "目标语言",
      tone: "语气",
      instruction: "告诉 AI 你想怎么处理",
      instructionPlaceholder: "例如：改写成一封简洁的邮件。",
      draft: "AI 草稿",
      generating: "生成中…",
      draftPlaceholder: "生成的草稿会显示在这里。",
      refineResult: "继续调整",
      refinePlaceholder: "例如：再简洁一点",
      refine: "调整",
      insertAfter: "插入到选区后",
      replaceSelection: "替换选中内容",
      stop: "停止",
      regenerate: "重新生成",
      generate: "生成",
    },
    codeBlock: {
      mermaidPreview: "Mermaid 图表预览",
      copy: "复制代码",
      copied: "已复制",
      copyFailed: "复制失败",
      mermaidSource: "Mermaid 源码",
      codeSource: "代码源码",
      mermaidEmpty: "请在下方输入 Mermaid 源码。",
      rendering: "正在渲染图表…",
      renderFailed: "无法渲染此图表，请检查语法。",
    },
    diagram: {
      mindMap: "思维导图",
      architecture: "架构图",
      flowchart: "流程图",
    },
    image: {
      loadFailed: "图片加载失败",
      uploading: "图片上传中…",
      actions: "图片操作",
    },
  },
"zh-TW": {
    placeholder: "開始記錄...",
    noteLink: {
      menu: "引用筆記",
      empty: "找不到可引用的筆記",
      close: "關閉",
      untitled: "無標題筆記",
      createNote: "新建筆記",
      createNotePlaceholder: "輸入新筆記名稱",
      createNoteHint: "按 Enter 建立並引用",
      createNoteCreating: "正在建立…",
      createNoteFailed: "建立失敗，請重試。",
    },
    toolbar: "編輯器工具欄",
    actions: {
      undo: "撤銷",
      redo: "重做",
      image: "上傳圖片",
      bold: "加粗",
      bulletList: "無序列表",
      taskList: "任務清單",
      increaseListIndent: "增加列表層級（Tab）",
      decreaseListIndent: "減少列表層級（Shift + Tab）",
      blockquote: "引用",
      horizontalRule: "分割線",
      heading1: "一級標題",
      heading2: "二級標題",
      heading3: "三級標題",
      orderedList: "有序清單",
      codeBlock: "程式碼區塊",
      table: "表格",
      details: "折疊區塊",
    },
    slash: {
      title: "插入區塊",
      empty: "沒有相符的指令",
    },
    imageScale: "圖片顯示尺寸",
    imageSizes: {
      small: "較小",
      medium: "適中",
      large: "較大",
      full: "鋪滿",
    },
    attachmentPrefix: "附件：",
    close: "關閉",
    ai: {
      generationFailed: "AI 生成失敗。",
      promptMissing: "所選指令已不存在，請重新選擇。",
      selectionExpired: "筆記內容已變化，選區已失效，請重新選擇文字。",
      incompleteTruncated: "結果不完整：模型達到了輸出上限。可以插入到後面，但不能用它替換選中內容。",
      incompleteStopped: "生成已停止，結果不完整。可以插入到後面，但不能用它替換選中內容。",
      incompleteInterrupted: "結果不完整：生成中途中斷。可以插入到後面，但不能用它替換選中內容。",
      progressPart: "正在生成第 {{part}}/{{parts}} 段…",
      incompleteParts: "結果不完整：第 {{parts}} 段未能完成，保留了原文。可以插入到後面，但不能用它替換選中內容。",
      openForNote: "用 AI 處理正文或選中內容",
      openForSelection: "用 AI 處理選中內容",
      emptyNote: "請先輸入正文內容。",
      selectionUpdated: "AI 已更新選中內容。",
      actions: {
        summarize: "精簡總結",
        "extract-key-points": "提煉要點",
        "extract-todos": "提取待辦",
        "rewrite-proofread": "改寫與校對",
        translate: "全文翻譯",
        "improve-writing": "潤色表達",
        "fix-spelling-grammar": "修正錯別字與語法",
        "make-shorter": "精煉表達",
        "make-longer": "擴寫內容",
        "simplify-language": "簡化表達",
        "change-tone": "改變語氣",
        "continue-writing": "繼續寫作",
        custom: "自定義指令",
      },
      languages: {
        en: "英語",
        "zh-CN": "簡體中文",
        "zh-TW": "繁體中文",
        ja: "日語",
        ko: "韓語",
        es: "西班牙語",
        fr: "法語",
        de: "德語",
        pt: "葡萄牙語",
        pl: "波蘭語",
      },
      tones: {
        professional: "專業",
        friendly: "友好",
        casual: "輕鬆",
        direct: "直接",
      },
      chooseAction: "選擇處理方式",
      chooseTargetLanguage: "選擇目標語言",
      chooseTone: "選擇語氣",
      noteTitle: "AI 全文助手",
      selectionTitle: "AI 選區助手",
      noteScopeHint: "未選擇文字，將處理整篇正文。",
      selectionScopeHint: "只處理當前選中的正文。",
      action: "處理方式",
      targetLanguage: "目標語言",
      tone: "語氣",
      instruction: "告訴 AI 你想怎麼處理",
      instructionPlaceholder: "例如：改寫成一封簡潔的郵件。",
      draft: "AI 草稿",
      generating: "生成中…",
      draftPlaceholder: "生成的草稿會顯示在這裡。",
      refineResult: "繼續調整",
      refinePlaceholder: "例如：再簡潔一點",
      refine: "調整",
      insertAfter: "插入到選區後",
      replaceSelection: "替換選中內容",
      stop: "停止",
      regenerate: "重新生成",
      generate: "生成",
    },
    codeBlock: {
      mermaidPreview: "Mermaid 圖表預覽",
      copy: "複製程式碼",
      copied: "已複製",
      copyFailed: "複製失敗",
      mermaidSource: "Mermaid 原始碼",
      codeSource: "程式碼原始碼",
      mermaidEmpty: "請在下方輸入 Mermaid 原始碼。",
      rendering: "正在渲染圖表…",
      renderFailed: "無法渲染此圖表，請檢查語法。",
    },
    diagram: {
      mindMap: "思維導圖",
      architecture: "架構圖",
      flowchart: "流程圖",
    },
    image: {
      loadFailed: "圖片載入失敗",
      uploading: "圖片上傳中…",
      actions: "圖片操作",
    },
  },
  "en-US": {
    placeholder: "Start writing...",
    noteLink: {
      menu: "Link a note",
      empty: "No notes found",
      close: "Close",
      untitled: "Untitled note",
      createNote: "New note",
      createNotePlaceholder: "Name the new note",
      createNoteHint: "Enter to create and link",
      createNoteCreating: "Creating note…",
      createNoteFailed: "Could not create the note. Try again.",
    },
    toolbar: "Editor toolbar",
    actions: {
      undo: "Undo",
      redo: "Redo",
      image: "Upload image",
      bold: "Bold",
      bulletList: "Bullet list",
      taskList: "Task list",
      increaseListIndent: "Increase list level (Tab)",
      decreaseListIndent: "Decrease list level (Shift + Tab)",
      blockquote: "Quote",
      horizontalRule: "Horizontal rule",
      heading1: "Heading 1",
      heading2: "Heading 2",
      heading3: "Heading 3",
      orderedList: "Ordered list",
      codeBlock: "Code block",
      table: "Table",
      details: "Toggle section",
    },
    slash: {
      title: "Insert block",
      empty: "No matching commands",
    },
    imageScale: "Image display size",
    imageSizes: {
      small: "Small",
      medium: "Medium",
      large: "Large",
      full: "Full",
    },
    attachmentPrefix: "Attachment: ",
    close: "Close",
    ai: {
      generationFailed: "AI generation failed.",
      promptMissing: "The selected prompt no longer exists. Choose another prompt.",
      selectionExpired: "The selection expired because the note changed. Select the text again.",
      incompleteTruncated: "This result is incomplete: the model reached its output limit. You can insert it after the selection, but it can't replace the selection.",
      incompleteStopped: "Generation was stopped, so this result is incomplete. You can insert it after the selection, but it can't replace the selection.",
      incompleteInterrupted: "This result is incomplete: generation was interrupted. You can insert it after the selection, but it can't replace the selection.",
      progressPart: "Working on part {{part}} of {{parts}}…",
      incompleteParts: "This result is incomplete: part {{parts}} could not be finished and keeps the original text. You can insert it after the selection, but it can't replace the selection.",
      openForNote: "Use AI on the note or selected text",
      openForSelection: "Use AI on selected text",
      emptyNote: "Add some note content first.",
      selectionUpdated: "AI updated the selection.",
      actions: {
        summarize: "Summarize",
        "extract-key-points": "Key points",
        "extract-todos": "Extract tasks",
        "rewrite-proofread": "Rewrite & proofread",
        translate: "Translate",
        "improve-writing": "Polish",
        "fix-spelling-grammar": "Fix spelling & grammar",
        "make-shorter": "Make concise",
        "make-longer": "Make longer",
        "simplify-language": "Simplify language",
        "change-tone": "Change tone",
        "continue-writing": "Continue writing",
        custom: "Custom prompt",
      },
      languages: {
        en: "English",
        "zh-CN": "Simplified Chinese",
        "zh-TW": "Traditional Chinese",
        ja: "Japanese",
        ko: "Korean",
        es: "Spanish",
        fr: "French",
        de: "German",
        pt: "Portuguese",
        pl: "Polish",
      },
      tones: {
        professional: "Professional",
        friendly: "Friendly",
        casual: "Casual",
        direct: "Direct",
      },
      chooseAction: "Choose an action",
      chooseTargetLanguage: "Choose target language",
      chooseTone: "Choose tone",
      noteTitle: "AI whole-note assistant",
      selectionTitle: "AI selection assistant",
      noteScopeHint: "No text selected; the whole note will be processed.",
      selectionScopeHint: "Only the selected text will be processed.",
      action: "Action",
      targetLanguage: "Target language",
      tone: "Tone",
      instruction: "Tell AI what to do",
      instructionPlaceholder: "For example: Rewrite this as a concise email.",
      draft: "AI draft",
      generating: "Generating…",
      draftPlaceholder: "The generated draft will appear here.",
      refineResult: "Refine result",
      refinePlaceholder: "Make it more concise",
      refine: "Refine",
      insertAfter: "Insert after",
      replaceSelection: "Replace selection",
      stop: "Stop",
      regenerate: "Regenerate",
      generate: "Generate",
    },
    codeBlock: {
      mermaidPreview: "Mermaid diagram preview",
      copy: "Copy code",
      copied: "Copied",
      copyFailed: "Copy failed",
      mermaidSource: "Mermaid source",
      codeSource: "Code source",
      mermaidEmpty: "Enter Mermaid source below.",
      rendering: "Rendering diagram…",
      renderFailed: "Unable to render this diagram. Check its syntax.",
    },
    diagram: {
      mindMap: "Mind map",
      architecture: "Architecture diagram",
      flowchart: "Flowchart",
    },
    image: {
      loadFailed: "Image failed to load",
      uploading: "Uploading image…",
      actions: "Image actions",
    },
  },
  ja: {
    placeholder: "書き始める...",
    noteLink: {
      menu: "ノートを引用",
      empty: "引用できるノートがありません",
      close: "閉じる",
      untitled: "無題のノート",
      createNote: "新規ノート",
      createNotePlaceholder: "新しいノートの名前",
      createNoteHint: "Enter で作成して引用",
      createNoteCreating: "作成中…",
      createNoteFailed: "作成に失敗しました。もう一度お試しください。",
    },
    toolbar: "エディタのツールバー",
    actions: {
      undo: "元に戻す",
      redo: "やり直す",
      image: "画像をアップロード",
      bold: "太字",
      bulletList: "箇条書き",
      taskList: "タスクリスト",
      increaseListIndent: "リストの階層を上げる（Tab）",
      decreaseListIndent: "リストの階層を下げる（Shift + Tab）",
      blockquote: "引用",
      horizontalRule: "区切り線",
      heading1: "見出し 1",
      heading2: "見出し 2",
      heading3: "見出し 3",
      orderedList: "番号付きリスト",
      codeBlock: "コードブロック",
      table: "表",
      details: "折りたたみ",
    },
    slash: {
      title: "ブロックを挿入",
      empty: "一致するコマンドがありません",
    },
    imageScale: "画像の表示サイズ",
    imageSizes: {
      small: "小",
      medium: "中",
      large: "大",
      full: "幅いっぱい",
    },
    attachmentPrefix: "添付: ",
    close: "閉じる",
    ai: {
      generationFailed: "AI の生成に失敗しました。",
      promptMissing: "選択したプロンプトはもう存在しません。別のプロンプトを選んでください。",
      selectionExpired: "ノートが変更されたため選択範囲が無効になりました。もう一度テキストを選択してください。",
      incompleteTruncated: "結果は不完全です：モデルが出力上限に達しました。選択範囲の後に挿入できますが、選択範囲を置き換えることはできません。",
      incompleteStopped: "生成を停止したため、結果は不完全です。選択範囲の後に挿入できますが、選択範囲を置き換えることはできません。",
      incompleteInterrupted: "結果は不完全です：生成が途中で中断されました。選択範囲の後に挿入できますが、選択範囲を置き換えることはできません。",
      progressPart: "{{parts}} 件中 {{part}} 件目を生成中…",
      incompleteParts: "結果は不完全です：{{parts}} 番目の部分を完了できなかったため、原文のままです。選択範囲の後に挿入できますが、選択範囲を置き換えることはできません。",
      openForNote: "ノートまたは選択したテキストに AI を使う",
      openForSelection: "選択したテキストに AI を使う",
      emptyNote: "先にノートの本文を入力してください。",
      selectionUpdated: "AI が選択範囲を更新しました。",
      actions: {
        summarize: "要約",
        "extract-key-points": "要点",
        "extract-todos": "タスクを抽出",
        "rewrite-proofread": "書き直しと校正",
        translate: "翻訳",
        "improve-writing": "推敲",
        "fix-spelling-grammar": "スペルと文法を直す",
        "make-shorter": "簡潔にする",
        "make-longer": "長くする",
        "simplify-language": "表現をやさしくする",
        "change-tone": "トーンを変える",
        "continue-writing": "続きを書く",
        custom: "カスタムプロンプト",
      },
      languages: {
        en: "英語",
        "zh-CN": "簡体字中国語",
        "zh-TW": "繁体字中国語",
        ja: "日本語",
        ko: "韓国語",
        es: "スペイン語",
        fr: "フランス語",
        de: "ドイツ語",
        pt: "ポルトガル語",
        pl: "ポーランド語",
      },
      tones: {
        professional: "フォーマル",
        friendly: "フレンドリー",
        casual: "カジュアル",
        direct: "率直",
      },
      chooseAction: "操作を選択",
      chooseTargetLanguage: "翻訳先の言語を選択",
      chooseTone: "トーンを選択",
      noteTitle: "AI ノート全体アシスタント",
      selectionTitle: "AI 選択範囲アシスタント",
      noteScopeHint: "テキストが選択されていないため、ノート全体を処理します。",
      selectionScopeHint: "選択したテキストだけを処理します。",
      action: "操作",
      targetLanguage: "対象言語",
      tone: "トーン",
      instruction: "AI に何をしてほしいか伝える",
      instructionPlaceholder: "例：簡潔なメールに書き直す。",
      draft: "AI の下書き",
      generating: "生成中…",
      draftPlaceholder: "生成された下書きがここに表示されます。",
      refineResult: "結果を調整",
      refinePlaceholder: "例：もっと簡潔に",
      refine: "調整",
      insertAfter: "選択範囲の後に挿入",
      replaceSelection: "選択範囲を置き換え",
      stop: "停止",
      regenerate: "再生成",
      generate: "生成",
    },
    codeBlock: {
      mermaidPreview: "Mermaid 図のプレビュー",
      copy: "コードをコピー",
      copied: "コピーしました",
      copyFailed: "コピーできませんでした",
      mermaidSource: "Mermaid ソース",
      codeSource: "コードのソース",
      mermaidEmpty: "下に Mermaid のソースを入力してください。",
      rendering: "図をレンダリング中…",
      renderFailed: "この図をレンダリングできません。構文を確認してください。",
    },
    diagram: {
      mindMap: "マインドマップ",
      architecture: "アーキテクチャ図",
      flowchart: "フローチャート",
    },
    image: {
      loadFailed: "画像を読み込めませんでした",
      uploading: "画像をアップロード中…",
      actions: "画像の操作",
    },
  },
  pl: {
    placeholder: "Zacznij pisać...",
    noteLink: {
      menu: "Połącz notatkę",
      empty: "Nie znaleziono notatek",
      close: "Zamknij",
      untitled: "Notatka bez tytułu",
      createNote: "Nowa notatka",
      createNotePlaceholder: "Nazwa nowej notatki",
      createNoteHint: "Enter, aby utworzyć i połączyć",
      createNoteCreating: "Tworzenie notatki…",
      createNoteFailed: "Nie udało się utworzyć notatki. Spróbuj ponownie.",
    },
    toolbar: "Pasek narzędzi edytora",
    actions: {
      undo: "Cofnij",
      redo: "Ponów",
      image: "Prześlij obraz",
      bold: "Pogrubienie",
      bulletList: "Lista punktowana",
      taskList: "Lista zadań",
      increaseListIndent: "Zwiększ poziom listy (Tab)",
      decreaseListIndent: "Zmniejsz poziom listy (Shift + Tab)",
      blockquote: "Cytat",
      horizontalRule: "Linia pozioma",
      heading1: "Nagłówek 1",
      heading2: "Nagłówek 2",
      heading3: "Nagłówek 3",
      orderedList: "Lista numerowana",
      codeBlock: "Blok kodu",
      table: "Tabela",
      details: "Sekcja rozwijana",
    },
    slash: {
      title: "Wstaw blok",
      empty: "Brak pasujących poleceń",
    },
    imageScale: "Rozmiar wyświetlania obrazu",
    imageSizes: {
      small: "Mały",
      medium: "Średni",
      large: "Duży",
      full: "Pełna szerokość",
    },
    attachmentPrefix: "Załącznik: ",
    close: "Zamknij",
    ai: {
      generationFailed: "Generowanie AI nie powiodło się.",
      promptMissing: "Wybrane polecenie już nie istnieje. Wybierz inne.",
      selectionExpired: "Notatka się zmieniła, więc zaznaczenie wygasło. Zaznacz tekst ponownie.",
      incompleteTruncated: "Wynik jest niepełny: model osiągnął limit odpowiedzi. Możesz wstawić go po zaznaczeniu, ale nie może zastąpić zaznaczenia.",
      incompleteStopped: "Generowanie zatrzymano, więc wynik jest niepełny. Możesz wstawić go po zaznaczeniu, ale nie może zastąpić zaznaczenia.",
      incompleteInterrupted: "Wynik jest niepełny: generowanie zostało przerwane. Możesz wstawić go po zaznaczeniu, ale nie może zastąpić zaznaczenia.",
      progressPart: "Przetwarzanie części {{part}} z {{parts}}…",
      incompleteParts: "Wynik jest niepełny: części {{parts}} nie udało się ukończyć i zawierają tekst oryginalny. Możesz wstawić go po zaznaczeniu, ale nie może zastąpić zaznaczenia.",
      openForNote: "Użyj AI na notatce lub zaznaczonym tekście",
      openForSelection: "Użyj AI na zaznaczonym tekście",
      emptyNote: "Najpierw dodaj treść notatki.",
      selectionUpdated: "AI zaktualizowało zaznaczenie.",
      actions: {
        summarize: "Podsumuj",
        "extract-key-points": "Najważniejsze punkty",
        "extract-todos": "Wyodrębnij zadania",
        "rewrite-proofread": "Przeredaguj i popraw",
        translate: "Przetłumacz",
        "improve-writing": "Dopracuj",
        "fix-spelling-grammar": "Popraw pisownię i gramatykę",
        "make-shorter": "Skróć",
        "make-longer": "Wydłuż",
        "simplify-language": "Uprość język",
        "change-tone": "Zmień ton",
        "continue-writing": "Pisz dalej",
        custom: "Własny prompt",
      },
      languages: {
        en: "Angielski",
        "zh-CN": "Chiński uproszczony",
        "zh-TW": "Chiński tradycyjny",
        ja: "Japoński",
        ko: "Koreański",
        es: "Hiszpański",
        fr: "Francuski",
        de: "Niemiecki",
        pt: "Portugalski",
        pl: "Polski",
      },
      tones: {
        professional: "Profesjonalny",
        friendly: "Przyjazny",
        casual: "Swobodny",
        direct: "Bezpośredni",
      },
      chooseAction: "Wybierz działanie",
      chooseTargetLanguage: "Wybierz język docelowy",
      chooseTone: "Wybierz ton",
      noteTitle: "Asystent AI całej notatki",
      selectionTitle: "Asystent AI zaznaczenia",
      noteScopeHint: "Nie zaznaczono tekstu, więc zostanie przetworzona cała notatka.",
      selectionScopeHint: "Zostanie przetworzony tylko zaznaczony tekst.",
      action: "Działanie",
      targetLanguage: "Język docelowy",
      tone: "Ton",
      instruction: "Powiedz AI, co ma zrobić",
      instructionPlaceholder: "Na przykład: przepisz to jako zwięzłego e-maila.",
      draft: "Szkic AI",
      generating: "Generowanie…",
      draftPlaceholder: "Wygenerowany szkic pojawi się tutaj.",
      refineResult: "Dopracuj wynik",
      refinePlaceholder: "Na przykład: bardziej zwięźle",
      refine: "Dopracuj",
      insertAfter: "Wstaw po zaznaczeniu",
      replaceSelection: "Zastąp zaznaczenie",
      stop: "Zatrzymaj",
      regenerate: "Generuj ponownie",
      generate: "Generuj",
    },
    codeBlock: {
      mermaidPreview: "Podgląd diagramu Mermaid",
      copy: "Kopiuj kod",
      copied: "Skopiowano",
      copyFailed: "Nie udało się skopiować",
      mermaidSource: "Źródło Mermaid",
      codeSource: "Kod źródłowy",
      mermaidEmpty: "Wpisz poniżej kod źródłowy Mermaid.",
      rendering: "Renderowanie diagramu…",
      renderFailed: "Nie można wyrenderować tego diagramu. Sprawdź składnię.",
    },
    diagram: {
      mindMap: "Mapa myśli",
      architecture: "Diagram architektury",
      flowchart: "Schemat blokowy",
    },
    image: {
      loadFailed: "Nie udało się wczytać obrazu",
      uploading: "Przesyłanie obrazu…",
      actions: "Działania na obrazie",
    },
  },
  ru: {
    placeholder: "Начните запись...",
    noteLink: {
      menu: "Связать заметку",
      empty: "Заметки не найдены",
      close: "Закрыть",
      untitled: "Заметка без названия",
      createNote: "Новая заметка",
      createNotePlaceholder: "Название новой заметки",
      createNoteHint: "Enter — создать и связать",
      createNoteCreating: "Создание заметки…",
      createNoteFailed: "Не удалось создать заметку. Попробуйте ещё раз.",
    },
    toolbar: "Панель редактора",
    actions: {
      undo: "Отменить",
      redo: "Повторить",
      image: "Загрузить изображение",
      bold: "Полужирный",
      bulletList: "Маркированный список",
      taskList: "Список задач",
      increaseListIndent: "Увеличить уровень списка (Tab)",
      decreaseListIndent: "Уменьшить уровень списка (Shift + Tab)",
      blockquote: "Цитата",
      horizontalRule: "Горизонтальная линия",
      heading1: "Заголовок 1",
      heading2: "Заголовок 2",
      heading3: "Заголовок 3",
      orderedList: "Нумерованный список",
      codeBlock: "Блок кода",
      table: "Таблица",
      details: "Сворачиваемый блок",
    },
    slash: {
      title: "Вставить блок",
      empty: "Нет подходящих команд",
    },
    imageScale: "Размер изображения",
    imageSizes: {
      small: "Маленький",
      medium: "Средний",
      large: "Большой",
      full: "На всю ширину",
    },
    attachmentPrefix: "Вложение: ",
    close: "Закрыть",
    ai: {
      generationFailed: "Не удалось сгенерировать ответ ИИ.",
      promptMissing: "Выбранный промпт больше не существует. Выберите другой.",
      selectionExpired: "Выделение сброшено, потому что заметка изменилась. Выделите текст снова.",
      incompleteTruncated: "Результат неполный: модель достигла лимита ответа. Его можно вставить после выделения, но нельзя заменить им выделенный текст.",
      incompleteStopped: "Генерация остановлена, поэтому результат неполный. Его можно вставить после выделения, но нельзя заменить им выделенный текст.",
      incompleteInterrupted: "Результат неполный: генерация прервалась. Его можно вставить после выделения, но нельзя заменить им выделенный текст.",
      progressPart: "Обработка части {{part}} из {{parts}}…",
      incompleteParts: "Результат неполный: части {{parts}} не удалось завершить, в них сохранён исходный текст. Его можно вставить после выделения, но нельзя заменить им выделенный текст.",
      openForNote: "Применить ИИ к заметке или выделенному тексту",
      openForSelection: "Применить ИИ к выделенному тексту",
      emptyNote: "Сначала добавьте текст заметки.",
      selectionUpdated: "ИИ обновил выделенный текст.",
      actions: {
        summarize: "Кратко",
        "extract-key-points": "Ключевые мысли",
        "extract-todos": "Выделить задачи",
        "rewrite-proofread": "Переписать и вычитать",
        translate: "Перевести",
        "improve-writing": "Улучшить стиль",
        "fix-spelling-grammar": "Исправить орфографию и грамматику",
        "make-shorter": "Сделать короче",
        "make-longer": "Сделать длиннее",
        "simplify-language": "Упростить язык",
        "change-tone": "Изменить тон",
        "continue-writing": "Продолжить текст",
        custom: "Свой промпт",
      },
      languages: {
        en: "Английский",
        "zh-CN": "Упрощённый китайский",
        "zh-TW": "Традиционный китайский",
        ja: "Японский",
        ko: "Корейский",
        es: "Испанский",
        fr: "Французский",
        de: "Немецкий",
        pt: "Португальский",
        pl: "Польский",
      },
      tones: {
        professional: "Деловой",
        friendly: "Дружелюбный",
        casual: "Неформальный",
        direct: "Прямой",
      },
      chooseAction: "Выберите действие",
      chooseTargetLanguage: "Выберите язык перевода",
      chooseTone: "Выберите тон",
      noteTitle: "ИИ-помощник для всей заметки",
      selectionTitle: "ИИ-помощник для выделения",
      noteScopeHint: "Текст не выделен — будет обработана вся заметка.",
      selectionScopeHint: "Будет обработан только выделенный текст.",
      action: "Действие",
      targetLanguage: "Язык перевода",
      tone: "Тон",
      instruction: "Опишите, что сделать ИИ",
      instructionPlaceholder: "Например: перепиши это как короткое письмо.",
      draft: "Черновик ИИ",
      generating: "Генерация…",
      draftPlaceholder: "Здесь появится сгенерированный черновик.",
      refineResult: "Доработать результат",
      refinePlaceholder: "Например: сделай короче",
      refine: "Доработать",
      insertAfter: "Вставить после",
      replaceSelection: "Заменить выделение",
      stop: "Остановить",
      regenerate: "Сгенерировать заново",
      generate: "Сгенерировать",
    },
    codeBlock: {
      mermaidPreview: "Предпросмотр диаграммы Mermaid",
      copy: "Копировать код",
      copied: "Скопировано",
      copyFailed: "Не удалось скопировать",
      mermaidSource: "Исходный код Mermaid",
      codeSource: "Исходный код",
      mermaidEmpty: "Введите исходный код Mermaid ниже.",
      rendering: "Отрисовка диаграммы…",
      renderFailed: "Не удалось отрисовать диаграмму. Проверьте синтаксис.",
    },
    diagram: {
      mindMap: "Интеллект-карта",
      architecture: "Архитектурная схема",
      flowchart: "Блок-схема",
    },
    image: {
      loadFailed: "Не удалось загрузить изображение",
      uploading: "Загрузка изображения…",
      actions: "Действия с изображением",
    },
  },
  es: {
    placeholder: "Empieza a escribir...",
    noteLink: {
      menu: "Vincular nota",
      empty: "No se encontraron notas",
      close: "Cerrar",
      untitled: "Nota sin título",
      createNote: "Nueva nota",
      createNotePlaceholder: "Nombre de la nueva nota",
      createNoteHint: "Pulsa Enter para crear y vincular",
      createNoteCreating: "Creando nota…",
      createNoteFailed: "No se pudo crear la nota. Inténtalo de nuevo.",
    },
    toolbar: "Barra de herramientas del editor",
    actions: {
      undo: "Deshacer",
      redo: "Rehacer",
      image: "Subir imagen",
      bold: "Negrita",
      bulletList: "Lista con viñetas",
      taskList: "Lista de tareas",
      increaseListIndent: "Aumentar sangría (Tab)",
      decreaseListIndent: "Disminuir sangría (Mayús + Tab)",
      blockquote: "Cita",
      horizontalRule: "Línea horizontal",
      heading1: "Título 1",
      heading2: "Título 2",
      heading3: "Título 3",
      orderedList: "Lista numerada",
      codeBlock: "Bloque de código",
      table: "Tabla",
      details: "Bloque desplegable",
    },
    slash: {
      title: "Insertar bloque",
      empty: "Sin comandos coincidentes",
    },
    imageScale: "Tamaño de la imagen",
    imageSizes: {
      small: "Pequeño",
      medium: "Mediano",
      large: "Grande",
      full: "Ancho completo",
    },
    attachmentPrefix: "Archivo adjunto: ",
    close: "Cerrar",
    ai: {
      generationFailed: "Error al generar con IA.",
      promptMissing: "El prompt seleccionado ya no existe. Elija otro.",
      selectionExpired: "El contenido de la nota cambió. La selección expiró; vuelva a seleccionar el texto.",
      incompleteTruncated: "Resultado incompleto: el modelo alcanzó su límite de salida. Puede insertarlo después, pero no reemplazar la selección.",
      incompleteStopped: "La generación se detuvo; el resultado está incompleto. Puede insertarlo después, pero no reemplazar la selección.",
      incompleteInterrupted: "Resultado incompleto: la generación se interrumpió a mitad. Puede insertarlo después, pero no reemplazar la selección.",
      progressPart: "Generando parte {{part}}/{{parts}}...",
      incompleteParts: "Resultado incompleto: la parte {{parts}} no se completó; se conservó el texto original. Puede insertarlo después, pero no reemplazar la selección.",
      openForNote: "Procesar la nota o la selección con IA",
      openForSelection: "Procesar la selección con IA",
      emptyNote: "Introduzca texto en la nota primero.",
      selectionUpdated: "La IA actualizó la selección.",
      actions: {
        summarize: "Resumir",
        "extract-key-points": "Extraer puntos clave",
        "extract-todos": "Extraer tareas",
        "rewrite-proofread": "Reescribir y corregir",
        translate: "Traducir",
        "improve-writing": "Mejorar redacción",
        "fix-spelling-grammar": "Corregir ortografía y gramática",
        "make-shorter": "Acortar",
        "make-longer": "Ampliar",
        "simplify-language": "Simplificar lenguaje",
        "change-tone": "Cambiar tono",
        "continue-writing": "Continuar escribiendo",
        custom: "Instrucción personalizada",
      },
      languages: {
        en: "Inglés",
        "zh-CN": "Chino simplificado",
        "zh-TW": "Chino tradicional",
        ja: "Japonés",
        ko: "Coreano",
        es: "Español",
        fr: "Francés",
        de: "Alemán",
        pt: "Portugués",
        pl: "Polaco",
      },
      tones: {
        professional: "Profesional",
        friendly: "Amigable",
        casual: "Informal",
        direct: "Directo",
      },
      chooseAction: "Elegir acción",
      chooseTargetLanguage: "Elegir idioma de destino",
      chooseTone: "Elegir tono",
      noteTitle: "Asistente de IA para toda la nota",
      selectionTitle: "Asistente de IA para la selección",
      noteScopeHint: "No hay texto seleccionado; se procesará toda la nota.",
      selectionScopeHint: "Solo se procesará el texto seleccionado.",
      action: "Acción",
      targetLanguage: "Idioma de destino",
      tone: "Tono",
      instruction: "Describa lo que debe hacer la IA",
      instructionPlaceholder: "Por ejemplo: reescribe esto como un correo breve.",
      draft: "Borrador de IA",
      generating: "Generando...",
      draftPlaceholder: "El borrador generado aparecerá aquí.",
      refineResult: "Ajustar resultado",
      refinePlaceholder: "Por ejemplo: hazlo más breve",
      refine: "Ajustar",
      insertAfter: "Insertar después de la selección",
      replaceSelection: "Reemplazar selección",
      stop: "Detener",
      regenerate: "Regenerar",
      generate: "Generar",
    },
    codeBlock: {
      mermaidPreview: "Vista previa del diagrama Mermaid",
      copy: "Copiar código",
      copied: "Copiado",
      copyFailed: "Error al copiar",
      mermaidSource: "Código fuente Mermaid",
      codeSource: "Código fuente",
      mermaidEmpty: "Introduzca código fuente Mermaid abajo.",
      rendering: "Renderizando diagrama...",
      renderFailed: "No se pudo renderizar el diagrama. Compruebe la sintaxis.",
    },
    diagram: {
      mindMap: "Mapa mental",
      architecture: "Diagrama de arquitectura",
      flowchart: "Diagrama de flujo",
    },
    image: {
      loadFailed: "No se pudo cargar la imagen",
      uploading: "Subiendo imagen...",
      actions: "Acciones de imagen",
    },
  },
  de: {
    placeholder: "Beginnen Sie mit dem Schreiben...",
    noteLink: {
      menu: "Notiz verlinken",
      empty: "Keine Notizen gefunden",
      close: "Schließen",
      untitled: "Unbenannte Notiz",
      createNote: "Neue Notiz",
      createNotePlaceholder: "Name der neuen Notiz",
      createNoteHint: "Enter zum Erstellen und Verlinken",
      createNoteCreating: "Notiz wird erstellt…",
      createNoteFailed: "Die Notiz konnte nicht erstellt werden. Versuche es erneut.",
    },
    toolbar: "Editor-Symbolleiste",
    actions: {
      undo: "Rückgängig",
      redo: "Wiederholen",
      image: "Bild hochladen",
      bold: "Fett",
      bulletList: "Aufzählung",
      taskList: "Aufgabenliste",
      increaseListIndent: "Einzug vergrößern (Tab)",
      decreaseListIndent: "Einzug verkleinern (Umschalt + Tab)",
      blockquote: "Zitat",
      horizontalRule: "Trennlinie",
      heading1: "Überschrift 1",
      heading2: "Überschrift 2",
      heading3: "Überschrift 3",
      orderedList: "Nummerierte Liste",
      codeBlock: "Codeblock",
      table: "Tabelle",
      details: "Aufklappbarer Block",
    },
    slash: {
      title: "Block einfügen",
      empty: "Keine passenden Befehle",
    },
    imageScale: "Bildgröße",
    imageSizes: {
      small: "Klein",
      medium: "Mittel",
      large: "Groß",
      full: "Volle Breite",
    },
    attachmentPrefix: "Anhang: ",
    close: "Schließen",
    ai: {
      generationFailed: "KI-Generierung fehlgeschlagen.",
      promptMissing: "Der ausgewählte Befehl existiert nicht mehr. Bitte wählen Sie erneut.",
      selectionExpired: "Notizinhalt geändert; Auswahl abgelaufen. Bitte Text erneut auswählen.",
      incompleteTruncated: "Ergebnis unvollständig: Modell hat Ausgabelimit erreicht. Kann danach eingefügt, aber nicht ersetzt werden.",
      incompleteStopped: "Generierung gestoppt; Ergebnis unvollständig. Kann danach eingefügt, aber nicht ersetzt werden.",
      incompleteInterrupted: "Ergebnis unvollständig: Generierung unterbrochen. Kann danach eingefügt, aber nicht ersetzt werden.",
      progressPart: "Generiere Teil {{part}}/{{parts}}...",
      incompleteParts: "Ergebnis unvollständig: Teil {{parts}} nicht abgeschlossen; Originaltext beibehalten. Kann danach eingefügt werden.",
      openForNote: "Notiz oder Auswahl mit KI bearbeiten",
      openForSelection: "Auswahl mit KI bearbeiten",
      emptyNote: "Bitte geben Sie zuerst Notizinhalt ein.",
      selectionUpdated: "KI hat die Auswahl aktualisiert.",
      actions: {
        summarize: "Zusammenfassen",
        "extract-key-points": "Kernpunkte extrahieren",
        "extract-todos": "Aufgaben extrahieren",
        "rewrite-proofread": "Umschreiben & Korrekturlesen",
        translate: "Übersetzen",
        "improve-writing": "Ausdruck verbessern",
        "fix-spelling-grammar": "Rechtschreibung & Grammatik korrigieren",
        "make-shorter": "Kürzen",
        "make-longer": "Erweitern",
        "simplify-language": "Sprache vereinfachen",
        "change-tone": "Tonfall ändern",
        "continue-writing": "Weiterschreiben",
        custom: "Benutzerdefinierte Anweisung",
      },
      languages: {
        en: "Englisch",
        "zh-CN": "Vereinfachtes Chinesisch",
        "zh-TW": "Traditionelles Chinesisch",
        ja: "Japanisch",
        ko: "Koreanisch",
        es: "Spanisch",
        fr: "Französisch",
        de: "Deutsch",
        pt: "Portugiesisch",
        pl: "Polnisch",
      },
      tones: {
        professional: "Professionell",
        friendly: "Freundlich",
        casual: "Locker",
        direct: "Direkt",
      },
      chooseAction: "Aktion auswählen",
      chooseTargetLanguage: "Zielsprache auswählen",
      chooseTone: "Tonfall auswählen",
      noteTitle: "KI-Assistent für gesamte Notiz",
      selectionTitle: "KI-Assistent für Auswahl",
      noteScopeHint: "Kein Text ausgewählt; gesamte Notiz wird verarbeitet.",
      selectionScopeHint: "Nur der ausgewählte Text wird verarbeitet.",
      action: "Aktion",
      targetLanguage: "Zielsprache",
      tone: "Tonfall",
      instruction: "Beschreiben Sie, was die KI tun soll",
      instructionPlaceholder: "Z. B.: Schreibe dies als kurze E-Mail um.",
      draft: "KI-Entwurf",
      generating: "Generiere...",
      draftPlaceholder: "Hier erscheint der generierte Entwurf.",
      refineResult: "Ergebnis verfeinern",
      refinePlaceholder: "Z. B.: Noch kürzer fassen",
      refine: "Verfeinern",
      insertAfter: "Nach Auswahl einfügen",
      replaceSelection: "Auswahl ersetzen",
      stop: "Stoppen",
      regenerate: "Neu generieren",
      generate: "Generieren",
    },
    codeBlock: {
      mermaidPreview: "Mermaid-Diagrammvorschau",
      copy: "Code kopieren",
      copied: "Kopiert",
      copyFailed: "Kopieren fehlgeschlagen",
      mermaidSource: "Mermaid-Quellcode",
      codeSource: "Quellcode",
      mermaidEmpty: "Geben Sie unten Mermaid-Quellcode ein.",
      rendering: "Diagramm wird gerendert...",
      renderFailed: "Diagramm konnte nicht gerendert werden. Bitte Syntax prüfen.",
    },
    diagram: {
      mindMap: "Mindmap",
      architecture: "Architekturdiagramm",
      flowchart: "Flussdiagramm",
    },
    image: {
      loadFailed: "Bild konnte nicht geladen werden",
      uploading: "Bild wird hochgeladen...",
      actions: "Bildaktionen",
    },
  },
  fr: {
    placeholder: "Commencez à écrire...",
    noteLink: {
      menu: "Lier une note",
      empty: "Aucune note trouvée",
      close: "Fermer",
      untitled: "Note sans titre",
      createNote: "Nouvelle note",
      createNotePlaceholder: "Nom de la nouvelle note",
      createNoteHint: "Entrée pour créer et lier",
      createNoteCreating: "Création de la note…",
      createNoteFailed: "Impossible de créer la note. Réessayez.",
    },
    toolbar: "Barre d'outils de l'éditeur",
    actions: {
      undo: "Annuler",
      redo: "Rétablir",
      image: "Téléverser une image",
      bold: "Gras",
      bulletList: "Liste à puces",
      taskList: "Liste de tâches",
      increaseListIndent: "Augmenter le retrait (Tab)",
      decreaseListIndent: "Diminuer le retrait (Maj + Tab)",
      blockquote: "Citation",
      horizontalRule: "Ligne horizontale",
      heading1: "Titre 1",
      heading2: "Titre 2",
      heading3: "Titre 3",
      orderedList: "Liste numérotée",
      codeBlock: "Bloc de code",
      table: "Tableau",
      details: "Bloc repliable",
    },
    slash: {
      title: "Insérer un bloc",
      empty: "Aucune commande correspondante",
    },
    imageScale: "Taille de l'image",
    imageSizes: {
      small: "Petite",
      medium: "Moyenne",
      large: "Grande",
      full: "Pleine largeur",
    },
    attachmentPrefix: "Pièce jointe : ",
    close: "Fermer",
    ai: {
      generationFailed: "La génération par l'IA a échoué.",
      promptMissing: "L'instruction sélectionnée n'existe plus. Veuillez en choisir une autre.",
      selectionExpired: "Le contenu de la note a changé ; la sélection a expiré. Veuillez sélectionner à nouveau le texte.",
      incompleteTruncated: "Résultat incomplet : le modèle a atteint sa limite d'affichage. Vous pouvez l'insérer après, mais pas remplacer la sélection.",
      incompleteStopped: "Génération arrêtée : le résultat est incomplet. Vous pouvez l'insérer après, mais pas remplacer la sélection.",
      incompleteInterrupted: "Résultat incomplet : la génération a été interrompue. Vous pouvez l'insérer après, mais pas remplacer la sélection.",
      progressPart: "Génération de la partie {{part}}/{{parts}} en cours...",
      incompleteParts: "Résultat incomplet : la partie {{parts}} n'a pas pu être terminée ; le texte original a été conservé. Vous pouvez l'insérer après.",
      openForNote: "Traiter la note ou la sélection avec l'IA",
      openForSelection: "Traiter la sélection avec l'IA",
      emptyNote: "Veuillez d'abord saisir du contenu dans la note.",
      selectionUpdated: "L'IA a mis à jour la sélection.",
      actions: {
        summarize: "Résumer",
        "extract-key-points": "Extraire les points clés",
        "extract-todos": "Extraire les tâches",
        "rewrite-proofread": "Réécrire et corriger",
        translate: "Traduire",
        "improve-writing": "Améliorer le style",
        "fix-spelling-grammar": "Corriger l'orthographe et la grammaire",
        "make-shorter": "Raccourcir",
        "make-longer": "Développer",
        "simplify-language": "Simplifier le langage",
        "change-tone": "Changer de ton",
        "continue-writing": "Poursuivre la rédaction",
        custom: "Instruction personnalisée",
      },
      languages: {
        en: "Anglais",
        "zh-CN": "Chinois simplifié",
        "zh-TW": "Chinois traditionnel",
        ja: "Japonais",
        ko: "Coréen",
        es: "Espagnol",
        fr: "Français",
        de: "Allemand",
        pt: "Portugais",
        pl: "Polonais",
      },
      tones: {
        professional: "Professionnel",
        friendly: "Amical",
        casual: "Décontracté",
        direct: "Direct",
      },
      chooseAction: "Choisir une action",
      chooseTargetLanguage: "Choisir la langue cible",
      chooseTone: "Choisir un ton",
      noteTitle: "Assistant IA pour toute la note",
      selectionTitle: "Assistant IA pour la sélection",
      noteScopeHint: "Aucun texte sélectionné ; toute la note sera traitée.",
      selectionScopeHint: "Seul le texte sélectionné sera traité.",
      action: "Action",
      targetLanguage: "Langue cible",
      tone: "Ton",
      instruction: "Décrivez ce que l'IA doit faire",
      instructionPlaceholder: "Ex. : Réécrire sous forme de courriel concis.",
      draft: "Brouillon IA",
      generating: "Génération en cours...",
      draftPlaceholder: "Le brouillon généré s'affichera ici.",
      refineResult: "Affiner le résultat",
      refinePlaceholder: "Ex. : Rendre encore plus concis",
      refine: "Affiner",
      insertAfter: "Insérer après la sélection",
      replaceSelection: "Remplacer la sélection",
      stop: "Arrêter",
      regenerate: "Régénérer",
      generate: "Générer",
    },
    codeBlock: {
      mermaidPreview: "Aperçu du diagramme Mermaid",
      copy: "Copier le code",
      copied: "Copié",
      copyFailed: "Échec de la copie",
      mermaidSource: "Code source Mermaid",
      codeSource: "Code source",
      mermaidEmpty: "Saisissez le code source Mermaid ci-dessous.",
      rendering: "Rendu du diagramme en cours...",
      renderFailed: "Impossible de générer le diagramme. Veuillez vérifier la syntaxe.",
    },
    diagram: {
      mindMap: "Carte heuristique",
      architecture: "Diagramme d'architecture",
      flowchart: "Organigramme",
    },
    image: {
      loadFailed: "Impossible de charger l'image",
      uploading: "Téléversement de l'image...",
      actions: "Actions sur l'image",
    },
  },
} as const;

export const getMobileEditorCopy = (locale: MobileEditorLocale) => MOBILE_EDITOR_COPY[locale];

export const getMobileEditorPlaceholder = (locale: MobileEditorLocale): string =>
  MOBILE_EDITOR_COPY[locale].placeholder;

export const getMobileEditorToolbarLabel = (locale: MobileEditorLocale): string =>
  MOBILE_EDITOR_COPY[locale].toolbar;

export const getMobileEditorToolbarActionLabel = (
  action: MobileEditorToolbarActionId,
  locale: MobileEditorLocale
): string => MOBILE_EDITOR_COPY[locale].actions[action];

export const getMobileEditorImageScaleLabel = (locale: MobileEditorLocale): string =>
  MOBILE_EDITOR_COPY[locale].imageScale;

export const getMobileEditorImageWidthPresetLabel = (
  preset: ImageWidthPresetId,
  locale: MobileEditorLocale
): string => MOBILE_EDITOR_COPY[locale].imageSizes[preset];

export type MobileSlashTrigger = {
  from: number;
  to: number;
  query: string;
};

export const getMobileSlashTrigger = (state: EditorState): MobileSlashTrigger | null => {
  const selection = state.selection;
  if (!(selection instanceof TextSelection) || !selection.empty) {
    return null;
  }
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.name === "codeBlock") {
    return null;
  }
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\ufffc");
  const match = /(?:^|[\s\u00a0])\/([^\s/]*)$/.exec(textBefore);
  if (!match) {
    return null;
  }
  const query = match[1] ?? "";
  return {
    from: $from.pos - (query.length + 1),
    to: $from.pos,
    query,
  };
};

export const getMobileSlashCommandItems = (locale: MobileEditorLocale) =>
  MOBILE_SLASH_COMMANDS.map((item) => ({
    ...item,
    label: getMobileEditorToolbarActionLabel(item.id, locale),
  }));

export const filterMobileSlashCommands = (query: string, locale: MobileEditorLocale) => {
  const normalized = query.trim().toLowerCase();
  const items = getMobileSlashCommandItems(locale);
  if (!normalized) {
    return items;
  }
  return items.filter(
    (item) =>
      item.label.toLowerCase().includes(normalized) ||
      item.id.toLowerCase().includes(normalized) ||
      item.aliases.some((alias) => alias.includes(normalized)),
  );
};

export const getMobileEditorToolbarActiveState = (editor: Editor | null | undefined): number => {
  if (!editor) return 0;
  return (
    (editor.isActive("bold") ? MOBILE_EDITOR_ACTIVE_FLAGS.bold : 0) |
    (editor.isActive("bulletList") ? MOBILE_EDITOR_ACTIVE_FLAGS.bulletList : 0) |
    (editor.isActive("taskList") ? MOBILE_EDITOR_ACTIVE_FLAGS.taskList : 0) |
    (editor.isActive("blockquote") ? MOBILE_EDITOR_ACTIVE_FLAGS.blockquote : 0) |
    (editor.isActive("heading", { level: 1 }) ? MOBILE_EDITOR_ACTIVE_FLAGS.heading1 : 0) |
    (editor.isActive("heading", { level: 2 }) ? MOBILE_EDITOR_ACTIVE_FLAGS.heading2 : 0) |
    (editor.isActive("heading", { level: 3 }) ? MOBILE_EDITOR_ACTIVE_FLAGS.heading3 : 0) |
    (editor.isActive("orderedList") ? MOBILE_EDITOR_ACTIVE_FLAGS.orderedList : 0) |
    (editor.isActive("codeBlock") ? MOBILE_EDITOR_ACTIVE_FLAGS.codeBlock : 0) |
    (editor.isActive("table") ? MOBILE_EDITOR_ACTIVE_FLAGS.table : 0) |
    (editor.isActive("details") ? MOBILE_EDITOR_ACTIVE_FLAGS.details : 0)
  );
};

export const executeMobileBlockAction = (
  editor: Editor | null | undefined,
  actionId: Exclude<MobileEditorToolbarActionId, "undo" | "redo" | "image">,
): boolean => {
  if (!editor) return false;
  const activeListItemType = editor.isActive("taskItem") ? "taskItem" : "listItem";
  switch (actionId) {
    case "bold":
      return editor.chain().focus().toggleBold().run();
    case "heading1":
      return editor.chain().focus().toggleHeading({ level: 1 }).run();
    case "heading2":
      return editor.chain().focus().toggleHeading({ level: 2 }).run();
    case "heading3":
      return editor.chain().focus().toggleHeading({ level: 3 }).run();
    case "bulletList":
      return editor.chain().focus().toggleBulletList().run();
    case "orderedList":
      return editor.chain().focus().toggleOrderedList().run();
    case "taskList":
      return editor.chain().focus().toggleTaskList().run();
    case "increaseListIndent":
      return editor.chain().focus().sinkListItem(activeListItemType).run();
    case "decreaseListIndent":
      return editor.chain().focus().liftListItem(activeListItemType).run();
    case "blockquote":
      return editor.chain().focus().toggleBlockquote().run();
    case "codeBlock":
      return editor.chain().focus().toggleCodeBlock().run();
    case "table":
      return editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    case "details":
      return editor.chain().focus().setDetails().run();
    case "horizontalRule":
      return editor.chain().focus().setHorizontalRule().run();
  }
};

/**
 * Opening a note, restoring a draft, or applying a template replaces the
 * document. That replacement must not become an undo step, or the first undo
 * would wipe the note back to the previous document.
 */
export const clearMobileEditorUndoHistory = (editor: Editor): void => {
  try {
    const state = editor.state;
    editor.view.updateState(EditorState.create({
      doc: state.doc,
      plugins: state.plugins,
      schema: state.schema,
      selection: state.selection,
    }));
    // updateState does not emit a transaction, so toolbar subscribers would
    // keep the pre-reset undo flag. A no-step transaction refreshes them
    // without recording a new history event or a save.
    editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false).setMeta("preventUpdate", true));
  } catch {
    try {
      const state = editor.state;
      editor.view.updateState(EditorState.create({
        doc: state.doc,
        plugins: state.plugins,
        schema: state.schema,
      }));
    } catch {
      // The view is not mounted yet. The next user edit still starts a new history.
    }
  }
};

export const getMobileEditorInputAttributes = (className: string): Record<string, string> => ({
  autocapitalize: "sentences",
  autocomplete: "on",
  autocorrect: "on",
  class: className,
  inputmode: "text",
  spellcheck: "true",
});

export type MobileViewerBodyFocusTarget = {
  pos: number;
  textOffset: number;
  viewportOffsetY?: number;
  scrollTop?: number;
};

export const VIEWER_INTERACTIVE_TARGET_SELECTOR = [
  "a",
  "button",
  "img",
  "input",
  "textarea",
  "select",
  "label",
  ".edgeever-image-node",
  ".edgeever-image-gallery",
  ".edgeever-mermaid",
  ".edgeever-x6-diagram",
  ".edgeever-x6-document",
  ".edgeever-ai-panel",
  ".edgeever-ai-selection-trigger",
  ".edgeever-ai-undo",
].join(", ");

export const VIEWER_TAP_MAX_MOVE_PX = 10;
export const VIEWER_TAP_MAX_DURATION_MS = 450;

export const isInteractiveViewerBodyTarget = (target: EventTarget | null): boolean => {
  if (!target || typeof (target as { closest?: unknown }).closest !== "function") {
    return false;
  }
  return Boolean((target as Element).closest(VIEWER_INTERACTIVE_TARGET_SELECTOR));
};

export const isViewerTapWithinThreshold = ({
  startX,
  startY,
  endX,
  endY,
  durationMs,
}: {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  durationMs: number;
}): boolean =>
  Math.hypot(endX - startX, endY - startY) <= VIEWER_TAP_MAX_MOVE_PX
  && durationMs >= 0
  && durationMs <= VIEWER_TAP_MAX_DURATION_MS;

export const snapEditorTextPosition = (doc: Editor["state"]["doc"], rawPos: number): number => {
  const startPos = Selection.atStart(doc).from;
  const endPos = Selection.atEnd(doc).to;
  const minPos = Math.min(startPos, endPos);
  const maxPos = Math.max(startPos, endPos);
  const finitePos = Number.isFinite(rawPos) ? rawPos : maxPos;
  const clamped = Math.min(Math.max(Math.round(finitePos), 0), doc.content.size);
  try {
    const near = Selection.near(doc.resolve(clamped));
    if (near instanceof TextSelection) {
      return Math.min(Math.max(near.from, minPos), maxPos);
    }
  } catch {
    // Fall back to bounded cursor range below when resolving near boundaries.
  }
  return Math.min(Math.max(clamped, minPos), maxPos);
};

export const findEditorPosForTextOffset = (
  doc: Editor["state"]["doc"],
  targetTextOffset: number,
): number => {
  const endPos = Selection.atEnd(doc).to;
  const normalizedTarget = Math.max(0, Math.round(targetTextOffset));
  if (normalizedTarget === 0) {
    return Selection.atStart(doc).from;
  }

  let consumed = 0;
  let blockIndex = 0;
  let resolvedPos: number | null = null;

  doc.descendants((node, pos) => {
    if (resolvedPos !== null) {
      return false;
    }
    if (node.isTextblock) {
      if (blockIndex > 0) {
        if (consumed >= normalizedTarget) {
          resolvedPos = snapEditorTextPosition(doc, pos + 1);
          return false;
        }
        consumed += 1;
      }
      blockIndex += 1;
      return true;
    }
    if (node.isText && node.text) {
      const nextConsumed = consumed + node.text.length;
      if (normalizedTarget <= nextConsumed) {
        resolvedPos = snapEditorTextPosition(doc, pos + (normalizedTarget - consumed));
        return false;
      }
      consumed = nextConsumed;
      return false;
    }
    return true;
  });

  return resolvedPos ?? endPos;
};

export const resolveViewerBodyCursorTarget = (
  editor: Editor,
  coords: {
    clientX: number;
    clientY: number;
    scrollContainer?: HTMLElement | null;
  },
): MobileViewerBodyFocusTarget => {
  const doc = editor.state.doc;
  const startPos = Selection.atStart(doc).from;
  const endPos = Selection.atEnd(doc).to;
  let rawPos: number | null = null;
  try {
    const hit = editor.view.posAtCoords({ left: coords.clientX, top: coords.clientY });
    if (hit && typeof hit.pos === "number") {
      rawPos = hit.pos;
    }
  } catch {
    // Fall through to viewport vertical boundary fallback.
  }
  if (rawPos === null) {
    try {
      const rect = editor.view.dom.getBoundingClientRect();
      rawPos = coords.clientY <= rect.top + 16 ? startPos : endPos;
    } catch {
      rawPos = endPos;
    }
  }
  const pos = snapEditorTextPosition(doc, rawPos);
  const textOffset = doc.textBetween(0, pos, "\n", "\n").length;
  let viewportOffsetY: number | undefined;
  let scrollTop: number | undefined;
  if (coords.scrollContainer) {
    const rect = coords.scrollContainer.getBoundingClientRect();
    viewportOffsetY = Math.max(0, Math.round(coords.clientY - rect.top));
    scrollTop = Math.max(0, Math.round(coords.scrollContainer.scrollTop));
  }
  return {
    pos,
    textOffset,
    ...(viewportOffsetY !== undefined ? { viewportOffsetY } : {}),
    ...(scrollTop !== undefined ? { scrollTop } : {}),
  };
};

export const resolveEditorFocusPosition = (
  editor: Editor,
  target: MobileViewerBodyFocusTarget,
): number => {
  const doc = editor.state.doc;
  const snapped = snapEditorTextPosition(doc, target.pos);
  if (typeof target.textOffset === "number" && Number.isFinite(target.textOffset)) {
    const currentOffset = doc.textBetween(0, snapped, "\n", "\n").length;
    if (Math.abs(currentOffset - target.textOffset) > 4) {
      return findEditorPosForTextOffset(doc, target.textOffset);
    }
  }
  return snapped;
};
