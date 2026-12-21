/**
 * Decide whether a clipboard paste should go to the grid selection handler.
 *
 * Link/select pickers keep a hidden focus input so Ctrl/Cmd+V can still paste
 * cell values. Visible inputs (search boxes, text editors) keep native paste.
 */
export declare const shouldForwardPasteToGrid: ({ isEditing, eventTarget, hiddenFocusEl, }: {
    isEditing: boolean;
    eventTarget: EventTarget | null;
    hiddenFocusEl: HTMLElement | null;
}) => boolean;
