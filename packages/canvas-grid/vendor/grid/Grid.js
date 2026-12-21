import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/* eslint-disable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex */
import { uniqueId } from 'lodash';
import { useState, useRef, useMemo, useCallback, useImperativeHandle, forwardRef } from 'react';
import { LoadingIndicator, ErrorIndicator } from './components';
import { gridTheme, GRID_DEFAULT, DEFAULT_SCROLL_STATE, DEFAULT_MOUSE_STATE } from './configs';
import { useResizeObserver } from './hooks';
import { InfiniteScroller } from './InfiniteScroller';
import { InteractionLayer } from './InteractionLayer';
import { RegionType, RowControlType, DraggableType, SelectableType, LinearRowType, } from './interface';
import { CoordinateManager, SpriteManager, ImageManager } from './managers';
import { getCellRenderer } from './renderers';
import { TouchLayer } from './TouchLayer';
import { getMaxFreezeColumnCount, getRowControlExtraWidth, measuredCanvas } from './utils';
const { scrollBuffer, appendRowHeight, groupHeaderHeight, cellScrollBuffer, columnAppendBtnWidth, columnStatisticHeight, rowHeight: defaultRowHeight, columnWidth: defaultColumnWidth, columnHeadHeight: defaultColumnHeaderHeight, } = GRID_DEFAULT;
const GridBase = (props, forwardRef) => {
    const { columns, commentCountMap, groupCollection, collapsedGroupIds, draggable = DraggableType.All, selectable = SelectableType.All, columnStatistics, freezeColumnCount: _freezeColumnCount = 1, rowCount: originRowCount, rowHeight = defaultRowHeight, rowHeights, rowControls = [{ type: RowControlType.Checkbox }], rowControlPaddingX = 0, theme: customTheme, isTouchDevice, smoothScrollX = true, smoothScrollY = true, scrollBufferX = scrollBuffer, scrollBufferY = scrollBuffer, scrollBarVisible = true, rowIndexVisible = true, isMultiSelectionEnable = true, isRowClickSelectionEnabled = true, disableEnterMoveDown = false, style, customIcons, collaborators, searchCursor, searchHitIndex, highlightedRowIndex, groupPoints, columnHeaderHeight = defaultColumnHeaderHeight, getCellContent, onUndo, onRedo, onCopy, onPaste, onDelete, onRowAppend, onRowExpand, onRowOrdered, onCellEdited, onCellDblClick, onColumnAppend, onColumnResize, onColumnOrdered, onDragStart, onContextMenu, onSelectionChanged, onVisibleRegionChanged, onColumnFreeze, onColumnFreezeFailed, onColumnHeaderClick, onColumnHeaderDblClick, onColumnHeaderMenuClick, onColumnStatisticClick, onCollapsedGroupChanged, onGroupHeaderContextMenu, onItemHovered, onItemClick, onScrollChanged, onFillSelection, onRowControlClick, onRowRangeSelected, } = props;
    useImperativeHandle(forwardRef, () => ({
        resetState: () => interactionLayerRef.current?.resetState(),
        forceUpdate: () => setForceRenderFlag(uniqueId('grid_')),
        getActiveCell: () => activeCell,
        setSelection: (selection) => {
            interactionLayerRef.current?.setSelection(selection);
        },
        getRowOffset: (rowIndex) => {
            const { scrollTop } = scrollState;
            const realRowIndex = real2RowIndex(rowIndex);
            return coordInstance.getRowOffset(realRowIndex) - scrollTop;
        },
        scrollBy,
        scrollTo,
        scrollToItem,
        setActiveCell,
        getScrollState: () => scrollState,
        getCellIndicesAtPosition: (x, y) => {
            const { scrollLeft, scrollTop } = scrollState;
            const rowIndex = coordInstance.getRowStartIndex(scrollTop + y);
            const columnIndex = coordInstance.getColumnStartIndex(scrollLeft + x);
            const { type, realIndex } = getLinearRow(rowIndex);
            if (type !== LinearRowType.Row)
                return null;
            return [columnIndex, realIndex];
        },
        getContainer: () => containerRef.current,
        getFreezeColumnState: () => ({
            effectiveFreezeColumnCount,
            maxFreezeColumnCount,
        }),
        setCellLoading: (cells) => {
            setCellLoadings(cells);
        },
        setColumnLoadings: (columnLoadings) => {
            setColumnLoadings(columnLoadings);
        },
        setCellErrors: (cellErrors) => {
            setCellErrors(cellErrors);
        },
        getCellBounds: (cell) => {
            const [columnIndex, _rowIndex] = cell;
            const rowIndex = real2RowIndex(_rowIndex);
            const { scrollLeft, scrollTop } = scrollState;
            const columnOffsetX = coordInstance.getColumnRelativeOffset(columnIndex, scrollLeft);
            const columnWidth = coordInstance.getColumnWidth(columnIndex);
            if (columnOffsetX == null || columnWidth == null) {
                return null;
            }
            const rowOffsetY = coordInstance.getRowOffset(rowIndex);
            const rowHeight = coordInstance.getRowHeight(rowIndex);
            if (rowOffsetY == null || rowHeight == null) {
                return null;
            }
            return {
                x: columnOffsetX,
                y: rowOffsetY - scrollTop,
                width: columnWidth,
                height: rowHeight,
            };
        },
        isEditing: () => {
            return interactionLayerRef.current?.isEditing();
        },
    }));
    const hasAppendRow = onRowAppend != null;
    const hasAppendColumn = onColumnAppend != null;
    const rowControlCount = rowControls.length;
    const totalWidth = columns.reduce((prev, column) => prev + (column.width || defaultColumnWidth), hasAppendColumn ? scrollBufferX + columnAppendBtnWidth : scrollBufferX);
    const [forceRenderFlag, setForceRenderFlag] = useState(uniqueId('grid_'));
    const [mouseState, setMouseState] = useState(DEFAULT_MOUSE_STATE);
    const [scrollState, setScrollState] = useState(DEFAULT_SCROLL_STATE);
    // Plain state, not rAF state: leaving editing and moving the active cell must commit together,
    // otherwise the edited cell is painted for a frame in its expanded non-editing layout.
    const [activeCell, setActiveCell] = useState(null);
    const [cellLoadings, setCellLoadings] = useState([]);
    const [columnLoadings, setColumnLoadings] = useState([]);
    const [cellErrors, setCellErrors] = useState([]);
    const scrollerRef = useRef(null);
    const containerRef = useRef(null);
    const interactionLayerRef = useRef(null);
    const { ref, width, height } = useResizeObserver();
    const [activeColumnIndex, activeRowIndex] = activeCell ?? [];
    const hoverRegionType = mouseState.type;
    const hasColumnStatistics = columnStatistics != null;
    const containerHeight = hasColumnStatistics ? height - columnStatisticHeight : height;
    const columnCount = columns.length;
    const freezeColumnCount = Math.min(_freezeColumnCount, columnCount);
    const theme = useMemo(() => ({ ...gridTheme, ...customTheme }), [customTheme]);
    const { iconSizeMD } = theme;
    const columnInitSize = useMemo(() => {
        if (!rowIndexVisible && !rowControlCount)
            return 0;
        return (Math.max(rowControlCount, 2) * iconSizeMD +
            getRowControlExtraWidth(theme, rowControlPaddingX) * 2);
    }, [rowControlCount, rowIndexVisible, iconSizeMD, theme, rowControlPaddingX]);
    const maxFreezeColumnCount = useMemo(() => {
        if (width <= 0) {
            return freezeColumnCount;
        }
        return getMaxFreezeColumnCount({
            containerWidth: width,
            columnInitSize,
            columnCount,
            getColumnWidth: (index) => columns[index]?.width || defaultColumnWidth,
        });
    }, [freezeColumnCount, columnInitSize, columnCount, columns, width]);
    const effectiveFreezeColumnCount = Math.min(freezeColumnCount, maxFreezeColumnCount);
    const defaultRowsInfo = useMemo(() => {
        return {
            linearRows: [],
            real2LinearRowMap: null,
            pureRowCount: originRowCount,
            rowCount: hasAppendRow ? originRowCount + 1 : originRowCount,
            rowHeightMap: hasAppendRow ? { [originRowCount]: appendRowHeight } : undefined,
        };
    }, [hasAppendRow, originRowCount]);
    // eslint-disable-next-line sonarjs/cognitive-complexity
    const groupRowsInfo = useMemo(() => {
        if (!groupPoints?.length)
            return null;
        let rowIndex = 0;
        let totalIndex = 0;
        let currentValue = null;
        let collapsedDepth = Number.MAX_VALUE;
        const linearRows = [];
        const rowHeightMap = {};
        const real2LinearRowMap = {};
        groupPoints.forEach((point) => {
            const { type } = point;
            if (type === LinearRowType.Group) {
                const { id, value, depth, isCollapsed } = point;
                const isSubGroup = depth > collapsedDepth;
                if (isCollapsed) {
                    collapsedDepth = Math.min(collapsedDepth, depth);
                    if (isSubGroup)
                        return;
                }
                else if (!isSubGroup) {
                    collapsedDepth = Number.MAX_VALUE;
                }
                else {
                    return;
                }
                rowHeightMap[totalIndex] = groupHeaderHeight;
                linearRows.push({
                    id,
                    type: LinearRowType.Group,
                    depth,
                    value,
                    realIndex: rowIndex,
                    isCollapsed: Boolean(isCollapsed),
                });
                currentValue = value;
                totalIndex++;
            }
            if (type === LinearRowType.Row) {
                const count = point.count;
                for (let i = 0; i < count; i++) {
                    real2LinearRowMap[rowIndex + i] = totalIndex + i;
                    linearRows.push({
                        type: LinearRowType.Row,
                        displayIndex: i + 1,
                        realIndex: rowIndex + i,
                    });
                }
                rowIndex += count;
                totalIndex += count;
                if (hasAppendRow) {
                    rowHeightMap[totalIndex] = appendRowHeight;
                    linearRows.push({
                        type: LinearRowType.Append,
                        value: currentValue,
                        realIndex: rowIndex - 1,
                    });
                    totalIndex++;
                }
            }
        });
        return {
            linearRows,
            real2LinearRowMap,
            pureRowCount: rowIndex,
            rowCount: totalIndex,
            rowHeightMap,
        };
    }, [groupPoints, hasAppendRow]);
    const { rowCount, pureRowCount, rowHeightMap, linearRows, real2LinearRowMap } = useMemo(() => {
        const info = { ...defaultRowsInfo, ...groupRowsInfo };
        if (!rowHeights) return info;
        const rowHeightMap = { ...info.rowHeightMap };
        rowHeights.forEach((height, index) => {
            rowHeightMap[info.real2LinearRowMap?.[index] ?? index] = height;
        });
        return { ...info, rowHeightMap };
    }, [defaultRowsInfo, groupRowsInfo, rowHeights]);
    const getLinearRow = useCallback((index) => {
        if (!linearRows.length) {
            return (index >= pureRowCount
                ? {
                    type: LinearRowType.Append,
                    realIndex: index - 1,
                    value: null,
                }
                : {
                    type: LinearRowType.Row,
                    displayIndex: index + 1,
                    realIndex: index,
                });
        }
        return linearRows[index] ?? { realIndex: -2 };
    }, [linearRows, pureRowCount]);
    const real2RowIndex = useCallback((index) => {
        if (real2LinearRowMap == null)
            return index;
        return real2LinearRowMap[index];
    }, [real2LinearRowMap]);
    const columnWidthMap = useMemo(() => {
        return columns.reduce((acc, column, index) => ({
            ...acc,
            [index]: column.width || defaultColumnWidth,
        }), {});
    }, [columns]);
    const coordInstance = useMemo(() => {
        return new CoordinateManager({
            rowHeight,
            columnWidth: defaultColumnWidth,
            pureRowCount,
            rowCount,
            columnCount,
            freezeColumnCount: effectiveFreezeColumnCount,
            containerWidth: width,
            containerHeight,
            rowInitSize: columnHeaderHeight,
            columnInitSize,
            rowHeightMap,
            columnWidthMap,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rowHeight, pureRowCount, rowCount, rowHeightMap, columnHeaderHeight]);
    const totalHeight = coordInstance.totalHeight + scrollBufferY;
    useMemo(() => {
        coordInstance.refreshColumnDimensions({ columnInitSize, columnCount, columnWidthMap });
        setForceRenderFlag(uniqueId('grid_'));
    }, [coordInstance, columnInitSize, columnCount, columnWidthMap]);
    useMemo(() => {
        coordInstance.containerWidth = width;
        coordInstance.containerHeight = containerHeight;
        coordInstance.freezeColumnCount = effectiveFreezeColumnCount;
        setForceRenderFlag(uniqueId('grid_'));
    }, [coordInstance, width, containerHeight, effectiveFreezeColumnCount]);
    const activeCellBound = useMemo(() => {
        if (activeColumnIndex == null || activeRowIndex == null) {
            return null;
        }
        const cell = getCellContent([activeColumnIndex, activeRowIndex]);
        const cellRenderer = getCellRenderer(cell.type);
        const originWidth = coordInstance.getColumnWidth(activeColumnIndex);
        const originHeight = coordInstance.getRowHeight(real2RowIndex(activeRowIndex));
        if (cellRenderer?.measure && measuredCanvas?.ctx != null) {
            const { width, height, totalHeight } = cellRenderer.measure(cell, {
                theme,
                ctx: measuredCanvas.ctx,
                width: originWidth,
                height: originHeight,
            });
            return {
                rowIndex: activeRowIndex,
                columnIndex: activeColumnIndex,
                width,
                height,
                totalHeight,
                scrollTop: 0,
                scrollEnable: totalHeight > height,
            };
        }
        return {
            rowIndex: activeRowIndex,
            columnIndex: activeColumnIndex,
            width: originWidth,
            height: originHeight,
            totalHeight: originHeight,
            scrollTop: 0,
            scrollEnable: false,
        };
    }, [activeColumnIndex, activeRowIndex, coordInstance, theme, getCellContent, real2RowIndex]);
    // An active cell taller than its row scrolls its own content
    const scrollEnable = !(hoverRegionType === RegionType.ActiveCell && activeCellBound?.scrollEnable);
    const spriteManager = useMemo(() => new SpriteManager(customIcons, () => setForceRenderFlag(uniqueId('grid_'))), [customIcons]);
    const imageManager = useMemo(() => {
        const imgManager = new ImageManager();
        imgManager.setCallback(() => setForceRenderFlag(uniqueId('grid_')));
        return imgManager;
    }, []);
    const scrollTo = useCallback((sl, st) => {
        scrollerRef.current?.scrollTo(sl, st);
    }, []);
    const scrollBy = useCallback((deltaX, deltaY) => {
        scrollerRef.current?.scrollBy(deltaX, deltaY);
    }, []);
    const scrollToItem = useCallback((position) => {
        try {
            const { containerHeight, containerWidth, freezeRegionWidth, freezeColumnCount, rowInitSize, } = coordInstance;
            const { scrollTop, scrollLeft } = scrollState;
            const [columnIndex, _rowIndex] = position;
            const rowIndex = real2RowIndex(_rowIndex);
            const isFreezeColumn = columnIndex < freezeColumnCount;
            if (!isFreezeColumn) {
                const offsetX = coordInstance.getColumnOffset(columnIndex);
                const columnWidth = coordInstance.getColumnWidth(columnIndex);
                const deltaLeft = Math.min(offsetX - scrollLeft - freezeRegionWidth, 0);
                const deltaRight = Math.max(offsetX + columnWidth - scrollLeft - containerWidth, 0);
                const sl = scrollLeft + deltaLeft + deltaRight;
                if (sl !== scrollLeft) {
                    const scrollBuffer = deltaLeft < 0 ? -cellScrollBuffer : deltaRight > 0 ? cellScrollBuffer : 0;
                    scrollTo(sl + scrollBuffer);
                }
            }
            const rowHeight = coordInstance.getRowHeight(rowIndex);
            const offsetY = coordInstance.getRowOffset(rowIndex);
            const deltaTop = Math.min(offsetY - scrollTop - rowInitSize, 0);
            const deltaBottom = Math.max(offsetY + rowHeight - scrollTop - containerHeight, 0);
            const st = scrollTop + deltaTop + deltaBottom;
            if (st !== scrollTop) {
                scrollTo(undefined, st);
            }
        }
        catch (error) {
            console.error('scrollToItem error', error);
        }
    }, [coordInstance, scrollState, scrollTo, real2RowIndex]);
    const onMouseDown = (event) => {
        // React portals (calendar and time menus) must keep their own focus.
        if (!event.currentTarget.contains(event.target)) return;
        containerRef.current?.focus();
    };
    const { rowInitSize } = coordInstance;
    return (_jsxs("div", { dir: "ltr", className: "size-full", style: style, ref: ref, children: [_jsx("div", { "data-t-grid-container": true, ref: containerRef, tabIndex: 0, className: "relative outline-none", onMouseDown: onMouseDown, children: isTouchDevice ? (_jsx(TouchLayer, { width: width, height: height, theme: theme, columns: columns, commentCountMap: commentCountMap, mouseState: mouseState, scrollState: scrollState, rowControls: rowControls, rowControlPaddingX: rowControlPaddingX, collaborators: collaborators, searchCursor: searchCursor, searchHitIndex: searchHitIndex, highlightedRowIndex: highlightedRowIndex, imageManager: imageManager, spriteManager: spriteManager, coordInstance: coordInstance, columnStatistics: columnStatistics, collapsedGroupIds: collapsedGroupIds, columnHeaderHeight: columnHeaderHeight, forceRenderFlag: forceRenderFlag, rowIndexVisible: rowIndexVisible, groupCollection: groupCollection, getLinearRow: getLinearRow, real2RowIndex: real2RowIndex, getCellContent: getCellContent, setMouseState: setMouseState, setActiveCell: setActiveCell, onDelete: onDelete, onRowAppend: onRowAppend, onRowExpand: onRowExpand, onCellEdited: onCellEdited, onContextMenu: onContextMenu, onColumnAppend: onColumnAppend, onColumnHeaderClick: onColumnHeaderClick, onColumnStatisticClick: onColumnStatisticClick, onCollapsedGroupChanged: onCollapsedGroupChanged, onSelectionChanged: onSelectionChanged })) : (_jsx(InteractionLayer, { ref: interactionLayerRef, width: width, height: height, theme: theme, columns: columns, commentCountMap: commentCountMap, draggable: draggable, selectable: selectable, isRowClickSelectionEnabled: isRowClickSelectionEnabled, collaborators: collaborators, searchCursor: searchCursor, searchHitIndex: searchHitIndex, highlightedRowIndex: highlightedRowIndex, rowControls: rowControls, rowControlPaddingX: rowControlPaddingX, imageManager: imageManager, spriteManager: spriteManager, coordInstance: coordInstance, columnStatistics: columnStatistics, collapsedGroupIds: collapsedGroupIds, columnHeaderHeight: columnHeaderHeight, isMultiSelectionEnable: isMultiSelectionEnable, disableEnterMoveDown: disableEnterMoveDown, activeCell: activeCell, mouseState: mouseState, scrollState: scrollState, activeCellBound: activeCellBound, forceRenderFlag: forceRenderFlag, rowIndexVisible: rowIndexVisible, groupCollection: groupCollection, getLinearRow: getLinearRow, real2RowIndex: real2RowIndex, getCellContent: getCellContent, setMouseState: setMouseState, setActiveCell: setActiveCell, scrollToItem: scrollToItem, scrollBy: scrollBy, onUndo: onUndo, onRedo: onRedo, onCopy: onCopy, onPaste: onPaste, onDelete: onDelete, onDragStart: onDragStart, onRowAppend: onRowAppend, onRowExpand: onRowExpand, onRowOrdered: onRowOrdered, onCellEdited: onCellEdited, onCellDblClick: onCellDblClick, onContextMenu: onContextMenu, onColumnAppend: onColumnAppend, onColumnResize: onColumnResize, onColumnOrdered: onColumnOrdered, onColumnHeaderClick: onColumnHeaderClick, onColumnStatisticClick: onColumnStatisticClick, onColumnHeaderDblClick: onColumnHeaderDblClick, onColumnHeaderMenuClick: onColumnHeaderMenuClick, onCollapsedGroupChanged: onCollapsedGroupChanged, onGroupHeaderContextMenu: onGroupHeaderContextMenu, onSelectionChanged: onSelectionChanged, onColumnFreeze: onColumnFreeze, onColumnFreezeFailed: onColumnFreezeFailed, onItemHovered: onItemHovered, onItemClick: onItemClick, onFillSelection: onFillSelection, onRowControlClick: onRowControlClick, onRowRangeSelected: onRowRangeSelected })) }), _jsx(InfiniteScroller, { ref: scrollerRef, coordInstance: coordInstance, top: rowInitSize, left: columnInitSize, containerWidth: width, containerHeight: containerHeight, scrollWidth: totalWidth, scrollHeight: totalHeight, smoothScrollX: smoothScrollX, smoothScrollY: smoothScrollY, scrollBarVisible: scrollBarVisible, containerRef: containerRef, rootRef: ref, scrollState: scrollState, scrollEnable: scrollEnable, isHovered: hoverRegionType !== RegionType.None, getLinearRow: getLinearRow, setScrollState: setScrollState, onScrollChanged: onScrollChanged, onVisibleRegionChanged: onVisibleRegionChanged }), _jsx(LoadingIndicator, { cellLoadings: cellLoadings, columnLoadings: columnLoadings, coordInstance: coordInstance, theme: theme, scrollState: scrollState, real2RowIndex: real2RowIndex }), _jsx(ErrorIndicator, { cellErrors: cellErrors, coordInstance: coordInstance, scrollState: scrollState, real2RowIndex: real2RowIndex })] }));
};
export const Grid = forwardRef(GridBase);
