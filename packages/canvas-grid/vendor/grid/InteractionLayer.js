import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/* eslint-disable jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */
import { isEqual } from 'lodash';
import { useState, useRef, useEffect, useCallback, forwardRef, useImperativeHandle, useMemo, useLayoutEffect, } from 'react';
import { useMouse } from 'react-use';
import { CellScroller } from './CellScroller';
import { EditorContainer } from './components';
import { GRID_DEFAULT, DEFAULT_MOUSE_STATE, DEFAULT_DRAG_STATE, DEFAULT_COLUMN_RESIZE_STATE, } from './configs';
import { useSelection, useAutoScroll, useColumnResize, useColumnFreeze, useEventListener, } from './hooks';
import { useDrag } from './hooks/useDrag';
import { useVisibleRegion } from './hooks/useVisibleRegion';
import { RegionType, LinearRowType, DragRegionType, MouseButtonType, SelectionRegionType, DraggableType, SelectableType, } from './interface';
import { CellRegionType, CellType, getCellRenderer } from './renderers';
import { RenderLayer } from './RenderLayer';
import { BLANK_REGION_DATA, flatRanges, getRegionData, inRange } from './utils';
const { columnAppendBtnWidth, columnHeadHeight } = GRID_DEFAULT;
// Renderers may opt into hover-position tracking per cell, so only cells with
// clickable parts (e.g. text containing links) trigger repaints on mouse move
const needsHoverPositionFor = (renderer, cell) => {
    const { needsHoverPosition } = renderer;
    return typeof needsHoverPosition === 'function'
        ? needsHoverPosition(cell)
        : Boolean(needsHoverPosition);
};
export const InteractionLayerBase = (props, ref) => {
    const { theme, width, height, columns, commentCountMap, draggable, selectable, rowControls, rowControlPaddingX, mouseState, scrollState, imageManager, spriteManager, coordInstance, columnStatistics, forceRenderFlag, rowIndexVisible, disableEnterMoveDown, groupCollection, isMultiSelectionEnable, activeCellBound: _activeCellBound, columnHeaderHeight, collapsedGroupIds, collaborators, isRowClickSelectionEnabled, searchCursor, searchHitIndex, highlightedRowIndex, activeCell, getLinearRow, real2RowIndex, setActiveCell, setMouseState, scrollToItem, scrollBy, getCellContent, onUndo, onRedo, onCopy, onPaste, onDelete, onRowAppend, onRowExpand, onRowOrdered, onCellEdited, onCellDblClick, onSelectionChanged, onColumnFreeze, onColumnFreezeFailed, onColumnAppend, onColumnResize, onColumnOrdered, onContextMenu, onGroupHeaderContextMenu, onItemHovered, onItemClick, onColumnHeaderClick, onColumnHeaderDblClick, onColumnHeaderMenuClick, onColumnStatisticClick, onCollapsedGroupChanged, onFillSelection, onRowControlClick, onRowRangeSelected, onDragStart: _onDragStart, } = props;
    useImperativeHandle(ref, () => ({
        isEditing: () => isEditing,
        resetState,
        setSelection: (selection) => {
            const { type, ranges } = selection;
            switch (type) {
                case SelectionRegionType.Cells: {
                    const activeCell = ranges[0];
                    setActiveCell(activeCell);
                    scrollToItem(activeCell);
                    break;
                }
                case SelectionRegionType.Columns: {
                    const activeCell = [ranges[0][0], 0];
                    setActiveCell(activeCell);
                    scrollToItem(activeCell);
                    break;
                }
                default: {
                    setActiveCell(null);
                    break;
                }
            }
            setSelection(selection);
        },
    }));
    const stageRef = useRef(null);
    const containerRef = useRef(null);
    const editorContainerRef = useRef(null);
    const cellScrollerRef = useRef(null);
    const prevActiveCellRef = useRef(null);
    const hoveredRegionRef = useRef(BLANK_REGION_DATA);
    const previousHoveredRegionRef = useRef(BLANK_REGION_DATA);
    const isFillingRef = useRef(false);
    const fillSelectionRef = useRef(null);
    // react-use types the ref as non-nullable while React 19 useRef(null) yields RefObject<T | null>
    const mousePosition = useMouse(stageRef);
    const [cellScrollTop, setCellScrollTop] = useState(0);
    const [hoverCellPosition, setHoverCellPosition] = useState(null);
    const [cursor, setCursor] = useState('default');
    const [isEditing, setEditing] = useState(false);
    const { containerHeight, freezeColumnCount } = coordInstance;
    const { scrollTop, scrollLeft, isScrolling } = scrollState;
    const { type: regionType } = mouseState;
    const isRowAppendEnable = onRowAppend != null;
    const isColumnFreezable = onColumnFreeze != null;
    const isColumnResizable = onColumnResize != null;
    const isColumnAppendEnable = onColumnAppend != null;
    const isColumnHeaderMenuVisible = onColumnHeaderMenuClick != null;
    const visibleRegion = useVisibleRegion(coordInstance, scrollState, forceRenderFlag);
    const { columnResizeState, hoveredColumnResizeIndex, setHoveredColumnResizeIndex, setColumnResizeState, onColumnResizeStart, onColumnResizeChange, onColumnResizeEnd, } = useColumnResize(coordInstance, scrollState);
    const { selection, isSelecting, setSelection, onSelectionStart, onSelectionChange, onSelectionEnd, onSelectionClick, onSelectionContextMenu, } = useSelection({
        selectable,
        coordInstance,
        isMultiSelectionEnable,
        isRowClickSelectionEnabled,
        getLinearRow,
        setActiveCell,
        onSelectionChanged,
        onRowControlClick,
        onRowRangeSelected,
    });
    const { dragState, setDragState, onDragStart, onDragChange, onDragEnd } = useDrag(coordInstance, scrollState, selection, draggable, getLinearRow, real2RowIndex);
    const { columnFreezeState, onColumnFreezeStart, onColumnFreezeMove, onColumnFreezeEnd } = useColumnFreeze(coordInstance, scrollState);
    const { isDragging, type: dragType } = dragState;
    const { isFreezing } = columnFreezeState;
    const isResizing = columnResizeState.columnIndex > -1;
    const { isCellSelection, ranges: selectionRanges } = selection;
    const isInteracting = isSelecting || isDragging || isResizing || isFreezing;
    const [activeColumnIndex, activeRowIndex] = activeCell ?? [];
    // eslint-disable-next-line sonarjs/cognitive-complexity
    const getPosition = (point) => {
        const x = point?.x ?? mousePosition.elX;
        const y = point?.y ?? mousePosition.elY;
        const { freezeRegionWidth, totalWidth, rowInitSize, columnInitSize, columnCount } = coordInstance;
        const rowIndex = y < 0 ? -Infinity : y <= rowInitSize ? -1 : coordInstance.getRowStartIndex(scrollTop + y);
        const columnIndex = x < 0
            ? -Infinity
            : scrollLeft + x > totalWidth && scrollLeft + x < totalWidth + columnAppendBtnWidth
                ? -2
                : x <= freezeRegionWidth
                    ? x <= columnInitSize
                        ? -1
                        : coordInstance.getColumnStartIndex(x)
                    : coordInstance.getColumnStartIndex(scrollLeft + x);
        return { x, y, rowIndex, columnIndex: Math.min(columnIndex, columnCount - 1) };
    };
    const getHoverCellPosition = (mouseState) => {
        const { rowIndex, columnIndex, x, y } = mouseState;
        const { realIndex, type } = getLinearRow(rowIndex);
        const isCellRange = columnIndex > -1 && type === LinearRowType.Row;
        if (isCellRange) {
            const cell = getCellContent([columnIndex, realIndex]);
            const cellRenderer = getCellRenderer(cell.type);
            if (needsHoverPositionFor(cellRenderer, cell) ||
                (cellRenderer.needsHoverPositionWhenActive &&
                    activeCell &&
                    isEqual(activeCell, [columnIndex, realIndex]))) {
                const offsetX = coordInstance.getColumnOffset(columnIndex);
                return [
                    columnIndex < freezeColumnCount ? x - offsetX : x - offsetX + scrollLeft,
                    y - coordInstance.getRowOffset(rowIndex) + scrollTop,
                ];
            }
        }
        return null;
    };
    const { onAutoScroll, onAutoScrollStop } = useAutoScroll({
        coordInstance,
        scrollBy,
    });
    const activeCellBound = useMemo(() => {
        if (_activeCellBound == null)
            return null;
        return {
            ..._activeCellBound,
            scrollTop: _activeCellBound.scrollEnable ? cellScrollTop : 0,
        };
    }, [_activeCellBound, cellScrollTop]);
    const getMouseState = (point) => {
        const position = getPosition(point);
        const { x, y } = position;
        const { totalHeight, totalWidth } = coordInstance;
        const isOutOfBounds = scrollLeft + x > totalWidth + columnAppendBtnWidth ||
            (scrollTop + y > totalHeight && !inRange(y, containerHeight, height));
        const regionData = getRegionData({
            position,
            dragState,
            selection,
            isSelecting,
            columnResizeState,
            columnStatistics,
            coordInstance,
            scrollState,
            rowControls,
            rowControlPaddingX,
            isFreezing,
            isOutOfBounds,
            isColumnResizable,
            isColumnAppendEnable,
            isMultiSelectionEnable,
            isColumnHeaderMenuVisible,
            isColumnFreezable,
            activeCellBound,
            activeCell,
            columns,
            height,
            theme,
            getLinearRow,
            real2RowIndex,
            isFillEnabled: onFillSelection != null,
        });
        hoveredRegionRef.current = regionData;
        const { x: _x, y: _y, width: _w, height: _h, ...rest } = regionData;
        return {
            ...position,
            isOutOfBounds,
            ...rest,
        };
    };
    const setCursorStyle = (regionType) => {
        if (isScrolling)
            return;
        if (isFreezing)
            return setCursor('grab');
        if (isDragging)
            return setCursor('grabbing');
        switch (regionType) {
            case RegionType.AppendRow: {
                if (activeCell != null)
                    return;
                return setCursor('pointer');
            }
            case RegionType.AppendColumn:
            case RegionType.GroupStatistic:
            case RegionType.ColumnStatistic:
            case RegionType.ColumnHeaderMenu:
            case RegionType.ColumnDescription:
            case RegionType.ColumnPrimaryIcon:
            case RegionType.RowGroupControl:
            case RegionType.RowHeaderExpandHandler:
                return setCursor('pointer');
            case RegionType.ColumnFreezeHandler:
                return setCursor('grab');
            case RegionType.AllCheckbox:
            case RegionType.RowHeaderCheckbox: {
                if ([SelectableType.None, SelectableType.Column, SelectableType.Cell].includes(selectable)) {
                    return setCursor('not-allowed');
                }
                return setCursor('pointer');
            }
            case RegionType.RowHeaderDragHandler: {
                if (draggable === DraggableType.Column || draggable === DraggableType.None) {
                    return setCursor('not-allowed');
                }
                return setCursor('grabbing');
            }
            case RegionType.ColumnResizeHandler:
                return setCursor('ew-resize');
            case RegionType.FillHandler:
                return setCursor('crosshair');
            default:
                setCursor('default');
        }
    };
    // eslint-disable-next-line sonarjs/cognitive-complexity
    const onClick = (event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const mouseState = getMouseState({
            x: event.clientX - bounds.left,
            y: event.clientY - bounds.top,
        });
        onSelectionClick(event, mouseState);
        const { type, rowIndex: hoverRowIndex, columnIndex } = mouseState;
        const isCellRegion = type === RegionType.Cell || type === RegionType.ActiveCell;
        const wasCellRegion = regionType === RegionType.Cell || regionType === RegionType.ActiveCell;
        // A held click selects the cell before mouseup, so the click sees ActiveCell while the
        // last committed mouse region is still Cell. Rating and checkbox icons must apply anyway.
        const selectionCaughtUp = isCellRegion && wasCellRegion && regionType !== type;
        if (regionType !== type && !selectionCaughtUp)
            return;
        const { realIndex: rowIndex } = getLinearRow(hoverRowIndex);
        switch (type) {
            case RegionType.AppendRow: {
                if (activeCell != null) {
                    setSelection(selection.reset());
                    return setActiveCell(null);
                }
                const linearRow = getLinearRow(hoverRowIndex - 1);
                onRowAppend?.(linearRow.realIndex);
                return;
            }
            case RegionType.AppendColumn:
                return onColumnAppend?.();
            case RegionType.RowHeaderExpandHandler:
                return onRowExpand?.(rowIndex);
            case RegionType.ColumnIcon:
            case RegionType.ColumnHeader:
                return onColumnHeaderClick?.(columnIndex, {
                    x: coordInstance.getColumnRelativeOffset(columnIndex, scrollLeft),
                    y: 0,
                    width: coordInstance.getColumnWidth(columnIndex),
                    height: columnHeadHeight,
                });
            case RegionType.ColumnHeaderMenu:
                return onColumnHeaderMenuClick?.(columnIndex, {
                    x: coordInstance.getColumnRelativeOffset(columnIndex, scrollLeft),
                    y: 0,
                    width: coordInstance.getColumnWidth(columnIndex),
                    height: columnHeadHeight,
                });
            case RegionType.GroupStatistic:
            case RegionType.ColumnStatistic: {
                const { x, y, width, height } = hoveredRegionRef.current;
                return onColumnStatisticClick?.(columnIndex, {
                    x,
                    y,
                    width,
                    height,
                });
            }
            case RegionType.Cell:
            case RegionType.ActiveCell: {
                const cell = getCellContent([columnIndex, rowIndex]);
                const cellRenderer = getCellRenderer(cell.type);
                const onCellClick = cellRenderer.onClick;
                const isActive = isEqual(prevActiveCellRef.current, activeCell) &&
                    isEqual(activeCell, [columnIndex, rowIndex]);
                // A held press selects the cell before this click sees the committed region.
                // Rating, checkbox, and detected text URLs still have to apply on that press.
                const textHasLink = cell.type === CellType.Text && 'links' in cell && Boolean(cell.links?.length);
                if (selectionCaughtUp &&
                    cell.type !== CellType.Boolean &&
                    cell.type !== CellType.Rating &&
                    !textHasLink) {
                    return;
                }
                // The move that precedes a click may not have flushed hoverCellPosition yet.
                // Rating and checkbox icons still have to hit-test this click's coordinates.
                const clickCellPosition = getHoverCellPosition(mouseState) ?? hoverCellPosition;
                if (onCellClick && clickCellPosition) {
                    onCellClick(cell, {
                        width: coordInstance.getColumnWidth(columnIndex),
                        height: coordInstance.getRowHeight(hoverRowIndex),
                        theme,
                        hoverCellPosition: clickCellPosition,
                        activeCellBound,
                        isActive,
                    }, (cellRegion) => {
                        const { type, data } = cellRegion;
                        if (type === CellRegionType.Update) {
                            return onCellEdited?.([columnIndex, rowIndex], {
                                ...cell,
                                data,
                            });
                        }
                        if (type === CellRegionType.ToggleEditing) {
                            return setEditing(true);
                        }
                    });
                }
                return;
            }
            case RegionType.RowGroupControl: {
                const { rowIndex } = mouseState;
                const linearRow = getLinearRow(rowIndex);
                if (linearRow.type !== LinearRowType.Group)
                    return;
                const { id } = linearRow;
                if (collapsedGroupIds == null) {
                    return onCollapsedGroupChanged?.(new Set([id]));
                }
                if (collapsedGroupIds.has(id)) {
                    const newCollapsedGroupIds = new Set(collapsedGroupIds);
                    newCollapsedGroupIds.delete(id);
                    return onCollapsedGroupChanged?.(newCollapsedGroupIds);
                }
                return onCollapsedGroupChanged?.(new Set([...collapsedGroupIds, id]));
            }
        }
        const { type: clickRegionType, ...rest } = hoveredRegionRef.current;
        onItemClick?.(clickRegionType, rest, [columnIndex, rowIndex]);
    };
    const onDblClick = () => {
        const mouseState = getMouseState();
        const { type, rowIndex, columnIndex } = mouseState;
        const { realIndex } = getLinearRow(rowIndex);
        if ([RegionType.Cell, RegionType.ActiveCell].includes(type) &&
            isEqual(selectionRanges[0], [columnIndex, realIndex])) {
            const cell = getCellContent([columnIndex, realIndex]);
            if (cell.readonly)
                return onCellDblClick?.([columnIndex, realIndex]);
            editorContainerRef.current?.focus?.();
            return setEditing(true);
        }
        if ([RegionType.ColumnHeader, RegionType.ColumnIcon].includes(type) &&
            isEqual(selectionRanges[0], [columnIndex, columnIndex])) {
            return onColumnHeaderDblClick?.(columnIndex, {
                x: coordInstance.getColumnRelativeOffset(columnIndex, scrollLeft),
                y: 0,
                width: coordInstance.getColumnWidth(columnIndex),
                height: columnHeadHeight,
            });
        }
    };
    const onSmartClick = (event) => {
        const eventDetail = event.detail;
        if (eventDetail === 1) {
            onClick(event);
        }
        if (eventDetail === 2) {
            onDblClick();
        }
    };
    const getEventMouseState = (event) => {
        // useMouse updates on the next animation frame. Hit-test the current pointer,
        // including a single move onto a disabled row handle.
        const bounds = stageRef.current?.getBoundingClientRect();
        return getMouseState(bounds && {
            x: event.clientX - bounds.left,
            y: event.clientY - bounds.top,
        });
    };
    const onMouseDown = (event) => {
        event.preventDefault();
        if (event.button === MouseButtonType.Right)
            return;
        const mouseState = getEventMouseState(event);
        setMouseState(mouseState);
        const { rowIndex: hoverRowIndex, columnIndex, type } = mouseState;
        const { realIndex: rowIndex } = getLinearRow(hoverRowIndex);
        // Start fill-drag only when clicking the fill handler
        if (type === RegionType.FillHandler && onFillSelection) {
            isFillingRef.current = true;
            fillSelectionRef.current = selection;
            setEditing(false);
            editorContainerRef.current?.saveValue?.();
            return;
        }
        if (!(isCellSelection &&
            isEqual(selectionRanges[0], [columnIndex, rowIndex]) &&
            type === RegionType.Cell)) {
            setEditing(false);
            editorContainerRef.current?.saveValue?.();
        }
        onDragStart(mouseState, (type, ranges) => {
            if (type === DragRegionType.Columns) {
                _onDragStart?.(type, flatRanges(ranges));
            }
            if (type === DragRegionType.Rows) {
                const originRealIndexs = flatRanges(ranges).map(getLinearRow).filter(row => row.type === LinearRowType.Row).map(row => row.realIndex);
                _onDragStart?.(type, originRealIndexs);
            }
        });
        onColumnFreezeStart(mouseState);
        prevActiveCellRef.current = activeCell;
        onSelectionStart(event, mouseState);
        isColumnResizable && onColumnResizeStart(mouseState);
    };
    const onCellPosition = (mouseState) => {
        const { columnIndex, rowIndex, type } = mouseState;
        const { realIndex } = getLinearRow(rowIndex);
        const cell = getCellContent([columnIndex, realIndex]);
        const cellRenderer = getCellRenderer(cell.type);
        const { needsHover, needsHoverWhenActive, needsHoverPositionWhenActive } = cellRenderer;
        const needsHoverPosition = needsHoverPositionFor(cellRenderer, cell);
        const isActive = type === RegionType.ActiveCell;
        if ((needsHoverPosition || (needsHoverPositionWhenActive && isActive)) && hoverCellPosition) {
            const region = cellRenderer.checkRegion?.(cell, {
                width: coordInstance.getColumnWidth(columnIndex),
                height: coordInstance.getRowHeight(rowIndex),
                theme,
                isActive,
                activeCellBound,
                hoverCellPosition,
            }) ?? { type: CellRegionType.Blank };
            const { type } = region;
            if (type === CellRegionType.Hover) {
                const { x, y, width, height, ...extraData } = region.data;
                const offsetX = coordInstance.getColumnOffset(columnIndex);
                const offsetY = coordInstance.getRowOffset(rowIndex);
                onItemHovered?.(RegionType.CellValue, {
                    x: columnIndex < coordInstance.freezeColumnCount
                        ? x + offsetX
                        : x + offsetX - scrollLeft,
                    y: y + offsetY - scrollTop,
                    width,
                    height,
                }, [columnIndex, realIndex], extraData);
            }
            return type !== CellRegionType.Blank ? setCursor('pointer') : undefined;
        }
        if (needsHover || (needsHoverWhenActive && isActive)) {
            setCursor('pointer');
        }
    };
    const onMouseMove = (event) => {
        const mouseState = getEventMouseState(event);
        const hoverCellPosition = getHoverCellPosition(mouseState);
        setHoverCellPosition(() => hoverCellPosition);
        setMouseState(() => mouseState);
        setCursorStyle(mouseState.type);
        onCellPosition(mouseState);
        if (isFillingRef.current)
            onAutoScroll(mouseState);
        if (isSelecting)
            onAutoScroll(mouseState);
        if (isDragging)
            onAutoScroll(mouseState, dragType);
        if (!isFillingRef.current)
            onSelectionChange(mouseState);
        onColumnResizeChange(mouseState, (newWidth, columnIndex) => {
            onColumnResize?.(columns[columnIndex], newWidth, columnIndex);
        });
        onDragChange(mouseState);
        onColumnFreezeMove(mouseState);
        if (!isInteracting && !isEqual(hoveredRegionRef.current, previousHoveredRegionRef.current)) {
            const { type, ...rest } = hoveredRegionRef.current;
            const { columnIndex, rowIndex } = mouseState;
            onItemHovered?.(type, rest, [columnIndex, getLinearRow(rowIndex).realIndex]);
        }
        previousHoveredRegionRef.current = { ...hoveredRegionRef.current };
    };
    const onMouseUp = (event) => {
        const mouseState = getEventMouseState(event);
        setMouseState(mouseState);
        onAutoScrollStop();
        let didFill = false;
        if (isFillingRef.current) {
            const selectionSnapshot = fillSelectionRef.current;
            if (selectionSnapshot?.isCellSelection) {
                const [start, end] = selectionSnapshot.serialize();
                const minRow = Math.min(start[1], end[1]);
                const maxRow = Math.max(start[1], end[1]);
                const { realIndex: targetRealRow } = getLinearRow(mouseState.rowIndex);
                if (Number.isFinite(targetRealRow) && targetRealRow > maxRow) {
                    onFillSelection?.([start, end], targetRealRow);
                    const startCol = Math.min(start[0], end[0]);
                    const endCol = Math.max(start[0], end[0]);
                    const startRow = Math.min(start[1], end[1]);
                    const finalStart = [startCol, startRow];
                    const finalEnd = [endCol, targetRealRow];
                    setSelection(selection.set(SelectionRegionType.Cells, [finalStart, finalEnd]));
                    didFill = true;
                }
                else if (Number.isFinite(targetRealRow) && targetRealRow < minRow) {
                    onFillSelection?.([start, end], targetRealRow);
                    const startCol = Math.min(start[0], end[0]);
                    const endCol = Math.max(start[0], end[0]);
                    const finalStart = [startCol, targetRealRow];
                    const finalEnd = [endCol, maxRow];
                    setSelection(selection.set(SelectionRegionType.Cells, [finalStart, finalEnd]));
                    didFill = true;
                }
            }
            isFillingRef.current = false;
            fillSelectionRef.current = null;
        }
        onDragEnd(mouseState, (ranges, dropIndex) => {
            if (dragType === DragRegionType.Columns) {
                onColumnOrdered?.(flatRanges(ranges), dropIndex);
            }
            if (dragType === DragRegionType.Rows) {
                const before = getLinearRow(dropIndex - 1);
                const after = getLinearRow(dropIndex);
                const origins = flatRanges(ranges).map(getLinearRow)
                    .filter(row => row.type === LinearRowType.Row).map(row => row.realIndex);
                // The last slot of a group and the first of the next share a record offset.
                const hovered = getLinearRow(mouseState.rowIndex);
                if (hovered.type === LinearRowType.Group) {
                    if (!hovered.isCollapsed) onRowOrdered?.(origins, hovered.realIndex, hovered.realIndex);
                } else if (after.type === LinearRowType.Row) {
                    onRowOrdered?.(origins, after.realIndex, after.realIndex);
                } else if (before.type === LinearRowType.Row || before.type === LinearRowType.Append) {
                    onRowOrdered?.(origins, before.realIndex + 1, before.realIndex);
                }
            }
            if (!didFill) {
                setActiveCell(null);
                setSelection(selection.reset());
            }
            setCursor('default');
        });
        onColumnFreezeEnd((columnCount) => {
            onColumnFreeze?.(columnCount);
            setMouseState(DEFAULT_MOUSE_STATE);
        }, () => {
            onColumnFreezeFailed?.();
            setMouseState(DEFAULT_MOUSE_STATE);
        });
        onSelectionEnd();
        onColumnResizeEnd();
    };
    const onMouseLeave = () => {
        if (isInteracting)
            return;
        const { type, ...rest } = BLANK_REGION_DATA;
        onItemHovered?.(type, rest, [-Infinity, -Infinity]);
        setMouseState(DEFAULT_MOUSE_STATE);
        setHoveredColumnResizeIndex(-1);
    };
    const onContextMenuInner = (event) => {
        if (event.cancelable)
            event.preventDefault();
        const mouseState = getMouseState();
        const { type, x, y, rowIndex } = mouseState;
        if (type === RegionType.RowGroupHeader || type === RegionType.RowGroupControl) {
            const linearRow = getLinearRow(rowIndex);
            if (linearRow.type !== LinearRowType.Group)
                return;
            const { id: groupId } = linearRow;
            return onGroupHeaderContextMenu?.(groupId, { x, y });
        }
        if (onContextMenu) {
            onSelectionContextMenu(mouseState, (selection, position) => onContextMenu(selection, position));
        }
    };
    const onEditorContextMenu = () => {
        const { x, y } = getPosition();
        onContextMenu?.(selection, { x, y });
    };
    const resetState = () => {
        setActiveCell(null);
        setDragState(DEFAULT_DRAG_STATE);
        setMouseState(DEFAULT_MOUSE_STATE);
        setSelection(selection.reset());
        setHoveredColumnResizeIndex(-1);
        setColumnResizeState(DEFAULT_COLUMN_RESIZE_STATE);
    };
    useEventListener('mousemove', onMouseMove, isInteracting ? window : stageRef.current, true);
    useEventListener('mouseup', onMouseUp, isInteracting ? window : stageRef.current, true);
    const onClickAway = useCallback(() => {
        setEditing(false);
        editorContainerRef.current?.saveValue?.();
    }, [setEditing]);
    useEffect(() => {
        const handler = (event) => {
            const el = containerRef.current;
            if (!el)
                return;
            const target = event.target;
            if (el.contains(target))
                return;
            if (target?.closest('.click-outside-ignore'))
                return;
            onClickAway();
        };
        document.addEventListener('mousedown', handler);
        document.addEventListener('touchstart', handler);
        return () => {
            document.removeEventListener('mousedown', handler);
            document.removeEventListener('touchstart', handler);
        };
    }, [containerRef, onClickAway]);
    useLayoutEffect(() => {
        if (activeColumnIndex == null || activeRowIndex == null)
            return;
        cellScrollerRef.current?.reset();
    }, [activeColumnIndex, activeRowIndex]);
    return (_jsxs("div", { ref: containerRef, style: {
            width,
            height,
            cursor,
        }, className: "absolute", children: [_jsx("div", { ref: stageRef, "data-t-grid-stage": true, className: "size-full", onClick: onSmartClick, onMouseDown: onMouseDown, onMouseLeave: onMouseLeave, onContextMenu: onContextMenuInner, children: _jsx(RenderLayer, { theme: theme, width: width, height: height, columns: columns, commentCountMap: commentCountMap, columnStatistics: columnStatistics, coordInstance: coordInstance, rowControls: rowControls, rowControlPaddingX: rowControlPaddingX, imageManager: imageManager, spriteManager: spriteManager, visibleRegion: visibleRegion, collaborators: collaborators, searchCursor: searchCursor, searchHitIndex: searchHitIndex, highlightedRowIndex: highlightedRowIndex, activeCellBound: activeCellBound, activeCell: activeCell, mouseState: mouseState, scrollState: scrollState, dragState: dragState, selection: selection, groupCollection: groupCollection, forceRenderFlag: forceRenderFlag, rowIndexVisible: rowIndexVisible, columnResizeState: columnResizeState, columnFreezeState: columnFreezeState, columnHeaderHeight: columnHeaderHeight, hoverCellPosition: hoverCellPosition, hoveredColumnResizeIndex: hoveredColumnResizeIndex, isRowAppendEnable: isRowAppendEnable, isColumnFreezable: isColumnFreezable, isColumnResizable: isColumnResizable, isColumnAppendEnable: isColumnAppendEnable, isColumnHeaderMenuVisible: isColumnHeaderMenuVisible, isEditing: isEditing, isSelecting: isSelecting, isInteracting: isInteracting, isMultiSelectionEnable: isMultiSelectionEnable, getCellContent: getCellContent, real2RowIndex: real2RowIndex, getLinearRow: getLinearRow, isFilling: isFillingRef.current, isFillEnabled: onFillSelection != null }) }), activeCellBound?.scrollEnable && (_jsx(CellScroller, { ref: cellScrollerRef, style: {
                    top: coordInstance.getRowOffset(activeCellBound.rowIndex) + 4,
                    left: coordInstance.getColumnRelativeOffset(activeCellBound.columnIndex + 1, scrollLeft) -
                        10,
                }, containerRef: containerRef, activeCellBound: activeCellBound, setCellScrollTop: setCellScrollTop, scrollEnable: regionType === RegionType.ActiveCell })), _jsx(EditorContainer, { ref: editorContainerRef, theme: theme, isEditing: isEditing, selection: selection, activeCell: activeCell, scrollState: scrollState, coordInstance: coordInstance, activeCellBound: activeCellBound, disableEnterMoveDown: disableEnterMoveDown, onCopy: onCopy, onPaste: onPaste, onUndo: onUndo, onRedo: onRedo, onDelete: onDelete, onChange: onCellEdited, onRowExpand: onRowExpand, onContextMenu: onEditorContextMenu, setEditing: setEditing, setSelection: setSelection, setActiveCell: setActiveCell, getCellContent: getCellContent, real2RowIndex: real2RowIndex, scrollToItem: scrollToItem, scrollBy: scrollBy })] }));
};
export const InteractionLayer = forwardRef(InteractionLayerBase);
