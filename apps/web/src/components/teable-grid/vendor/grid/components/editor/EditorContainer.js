import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/* eslint-disable jsx-a11y/no-static-element-interactions */
import { getRandomString } from '@/components/teable-grid/shims/teable-core';
import { useUiDirection } from '@/components/teable-grid/shims/teable-ui-lib';
import { clamp } from 'lodash';
import { useEffect, useRef, useMemo, useImperativeHandle, forwardRef } from 'react';
import { useKeyboardSelection } from '../../hooks';
import { SelectionRegionType, } from '../../interface';
import { CellType } from '../../renderers/cell-renderer/interface';
import { isPrintableKey, shouldForwardPasteToGrid } from '../../utils';
import { BooleanEditor } from './BooleanEditor';
import { RatingEditor } from './RatingEditor';
import { SelectEditor } from './SelectEditor';
import { TextEditor } from './TextEditor';
const NO_EDITING_CELL_TYPES = new Set([CellType.Boolean, CellType.Rating]);
export const EditorContainerBase = (props, ref) => {
    const { theme, isEditing, coordInstance, scrollState, activeCell, selection, activeCellBound, scrollToItem, onUndo, onRedo, onCopy, onPaste, onChange, onDelete, onRowExpand, onContextMenu, setEditing, setActiveCell, setSelection, real2RowIndex, getCellContent, scrollBy, disableEnterMoveDown, } = props;
    const { scrollLeft, scrollTop, isScrolling } = scrollState;
    const { rowIndex, realRowIndex, columnIndex } = useMemo(() => {
        const [columnIndex, realRowIndex] = activeCell ?? [-1, -1];
        return {
            rowIndex: real2RowIndex(realRowIndex) ?? -1,
            realRowIndex,
            columnIndex,
        };
    }, [activeCell, real2RowIndex]);
    const cellContent = useMemo(() => {
        return getCellContent([columnIndex, realRowIndex]);
    }, [columnIndex, realRowIndex, getCellContent]);
    const { type: cellType, readonly, editorWidth } = cellContent;
    const enableReadonlyCustomEditor = Boolean(readonly && cellContent.readonlyCustomEditor);
    const editingEnable = Boolean((!readonly && isEditing && activeCell) || enableReadonlyCustomEditor);
    // editorWidth is a floor: an editor never ends up narrower than the cell it opens from
    const width = Math.max(editorWidth ?? 0, coordInstance.getColumnWidth(columnIndex));
    const height = activeCellBound?.height ?? coordInstance.getRowHeight(rowIndex);
    const editorRef = useRef(null);
    const defaultFocusRef = useRef(null);
    const editorId = useMemo(() => `editor-container-${getRandomString(8)}`, []);
    const initialSearchRef = useRef('');
    useImperativeHandle(ref, () => ({
        focus: () => editorRef.current?.focus?.(),
        saveValue: () => editorRef.current?.saveValue?.(),
    }));
    useEffect(() => {
        if (cellContent.type === CellType.Loading)
            return;
        if (!activeCell || isEditing)
            return;
        editorRef.current?.setValue?.(cellContent.data);
    }, [cellContent, activeCell, isEditing]);
    useEffect(() => {
        if (selection.type === SelectionRegionType.None)
            return;
        // Row header selection clears activeCell; keep its clipboard target available.
        if (activeCell && cellType === CellType.Loading)
            return;
        initialSearchRef.current = '';
        requestAnimationFrame(() => {
            // Don't steal focus from dialogs/modals/sheets — unless this grid itself lives inside it
            const dialog = document.activeElement?.closest('[role="dialog"]');
            if (dialog && !dialog.contains(defaultFocusRef.current))
                return;
            // Linked grids synchronize row selections without a user interaction.
            // Only hand off row-selection focus if this grid already owns it.
            const grid = defaultFocusRef.current?.closest('[data-t-grid-container]');
            if (!activeCell && !grid?.contains(document.activeElement))
                return;
            (editorRef.current || defaultFocusRef.current)?.focus?.();
        });
    }, [cellType, activeCell, selection, isEditing]);
    useKeyboardSelection({
        editorRef,
        isEditing,
        activeCell,
        selection,
        coordInstance,
        onUndo,
        onRedo,
        onDelete,
        onRowExpand,
        setEditing,
        setActiveCell,
        setSelection,
        scrollToItem,
        scrollBy,
        disableEnterMoveDown,
    });
    const editorStyle = useMemo(() => (editingEnable
        ? { pointerEvents: 'auto', minWidth: width, minHeight: height }
        : { pointerEvents: 'none', opacity: 0, width: 0, height: 0 }), [editingEnable, height, width]);
    const uiDir = useUiDirection();
    const rect = useMemo(() => {
        const { rowInitSize, columnInitSize, containerWidth, containerHeight } = coordInstance;
        const x = clamp(coordInstance.getColumnRelativeOffset(columnIndex, scrollLeft), columnInitSize, containerWidth - width);
        const y = clamp(coordInstance.getRowOffset(rowIndex) - scrollTop, rowInitSize, containerHeight - height);
        return {
            x,
            y,
            width,
            height,
            editorId,
        };
    }, [coordInstance, rowIndex, columnIndex, width, height, scrollLeft, scrollTop, editorId]);
    const EditorRenderer = useMemo(() => {
        if (readonly && !enableReadonlyCustomEditor)
            return null;
        const onChangeInner = (value) => {
            if (readonly)
                return;
            onChange?.([columnIndex, realRowIndex], {
                ...cellContent,
                data: value,
            });
        };
        const { customEditor } = cellContent;
        if (customEditor) {
            return customEditor({
                rect,
                theme,
                style: editorStyle,
                cell: cellContent,
                isEditing,
                isScrolling,
                setEditing,
                onChange: onChangeInner,
                initialSearch: initialSearchRef.current,
            }, editorRef);
        }
        switch (cellType) {
            case CellType.Text:
            case CellType.Link:
            case CellType.Number: {
                return (_jsx(TextEditor, { ref: editorRef, rect: rect, theme: theme, style: editorStyle, cell: cellContent, isEditing: isEditing, onChange: onChangeInner }));
            }
            case CellType.Boolean:
                return (_jsx(BooleanEditor, { ref: editorRef, rect: rect, theme: theme, cell: cellContent, onChange: onChangeInner }));
            case CellType.Rating:
                return (_jsx(RatingEditor, { ref: editorRef, rect: rect, theme: theme, cell: cellContent, onChange: onChangeInner }));
            case CellType.Select:
                return (_jsx(SelectEditor, { ref: editorRef, rect: rect, theme: theme, cell: cellContent, style: editorStyle, isEditing: isEditing, initialSearch: initialSearchRef.current, setEditing: setEditing, onChange: onChangeInner }));
            default:
                return null;
        }
    }, [
        readonly,
        enableReadonlyCustomEditor,
        cellContent,
        cellType,
        onChange,
        columnIndex,
        realRowIndex,
        rect,
        theme,
        editorStyle,
        isEditing,
        isScrolling,
        setEditing,
    ]);
    const onKeyDown = (event) => {
        if (!activeCell || isEditing)
            return;
        if (!isPrintableKey(event.nativeEvent))
            return;
        if (NO_EDITING_CELL_TYPES.has(cellType))
            return;
        const key = event.key;
        if (key && key.length === 1) {
            initialSearchRef.current = key;
        }
        else {
            initialSearchRef.current = '';
        }
        setEditing(true);
        editorRef.current?.setValue?.(null);
    };
    const onPasteInner = (e) => {
        if (selection.type === SelectionRegionType.None)
            return;
        if (!shouldForwardPasteToGrid({
            isEditing: Boolean(isEditing),
            eventTarget: e.target,
            hiddenFocusEl: defaultFocusRef.current,
        })) {
            return;
        }
        if (isEditing) {
            e.preventDefault();
            setEditing(false);
        }
        onPaste?.(selection, e);
    };
    const onCopyInner = (e) => {
        if (isEditing || selection.type === SelectionRegionType.None)
            return;
        onCopy?.(selection, e);
    };
    const onContextMenuInner = (e) => {
        if (!onContextMenu)
            return;
        // Portalled content (the expand dialog) bubbles through React but is not over the cell
        if (!e.currentTarget.contains(e.target))
            return;
        // An open editor keeps its native context menu. Otherwise whatever editor DOM
        // is under the pointer (readonly preview, expand button) sits over the active
        // cell, which the stage cannot see, so the right-click belongs to the grid.
        if (isEditing && !enableReadonlyCustomEditor)
            return;
        // Text selected inside the editor keeps the native menu so it can be copied
        const textSelection = window.getSelection();
        if (textSelection &&
            !textSelection.isCollapsed &&
            e.currentTarget.contains(textSelection.anchorNode)) {
            return;
        }
        e.preventDefault();
        onContextMenu();
    };
    return (_jsx("div", { id: editorId, className: "click-outside-ignore pointer-events-none absolute start-0 top-0 w-full", children: _jsxs("div", {
            // The grid pins itself to dir="ltr" so its column geometry and
            // `scrollLeft` stay put, but a cell editor is a panel like any other and
            // reads with the rest of the interface. Position stays physical — it is
            // measured off that same LTR frame — while everything drawn inside the
            // box follows the document again.
            dir: uiDir, className: "absolute z-10", style: {
                top: rect.y,
                left: rect.x,
                minWidth: width,
                minHeight: height,
            }, onKeyDown: onKeyDown, onPaste: onPasteInner, onCopy: onCopyInner, onContextMenu: onContextMenuInner, children: [EditorRenderer, _jsx("input", { className: "size-0 opacity-0", ref: defaultFocusRef })] }) }));
};
export const EditorContainer = forwardRef(EditorContainerBase);
