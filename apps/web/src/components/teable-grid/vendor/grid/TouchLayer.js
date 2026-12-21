import { jsx as _jsx } from "react/jsx-runtime";
import { useRef } from 'react';
import ReactHammer from '@/components/teable-grid/shims/react-hammer';
import { DEFAULT_COLUMN_RESIZE_STATE, DEFAULT_DRAG_STATE, DEFAULT_FREEZE_COLUMN_STATE, DEFAULT_MOUSE_STATE, GRID_DEFAULT, } from './configs';
import { useSelection, useVisibleRegion } from './hooks';
import { LinearRowType, RegionType, SelectionRegionType } from './interface';
import { emptySelection } from './managers';
import { CellRegionType, getCellRenderer } from './renderers';
import { RenderLayer } from './RenderLayer';
import { getColumnStatisticData, inRange } from './utils';
const { columnAppendBtnWidth, columnHeadHeight } = GRID_DEFAULT;
export const TouchLayer = (props) => {
    const { width, height, theme, columns, columnStatistics, coordInstance, scrollState, collaborators, searchCursor, highlightedRowIndex, mouseState, rowControls, rowControlPaddingX, imageManager, spriteManager, forceRenderFlag, rowIndexVisible, groupCollection, collapsedGroupIds, columnHeaderHeight, getCellContent, getLinearRow, real2RowIndex, setActiveCell, setMouseState, onRowAppend, onRowExpand, onColumnAppend, onColumnHeaderClick, onSelectionChanged, onColumnStatisticClick, onCollapsedGroupChanged, } = props;
    const hasAppendRow = onRowAppend != null;
    const hasAppendColumn = onColumnAppend != null;
    const { scrollTop, scrollLeft } = scrollState;
    const { totalHeight, containerHeight, freezeRegionWidth, totalWidth, columnInitSize, rowCount, rowInitSize, } = coordInstance;
    const containerRef = useRef(null);
    const visibleRegion = useVisibleRegion(coordInstance, scrollState, forceRenderFlag);
    const { selection, setSelection } = useSelection({
        coordInstance,
        getLinearRow,
        setActiveCell,
        onSelectionChanged,
    });
    const getRangeByPosition = (x, y) => {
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
        return [columnIndex, rowIndex];
    };
    // Highlight the clicked area to enhance the user experience
    const onTapStyleEffect = (mouseState) => {
        setMouseState(mouseState);
        setTimeout(() => setMouseState(DEFAULT_MOUSE_STATE), 500);
    };
    // eslint-disable-next-line sonarjs/cognitive-complexity
    const onTap = (e) => {
        const pointerEvent = e.changedPointers[0];
        const x = pointerEvent?.offsetX ?? pointerEvent?.layerX;
        const y = pointerEvent?.offsetY ?? pointerEvent?.layerY;
        const [columnIndex, rowIndex] = getRangeByPosition(x, y);
        const posInfo = { x, y, rowIndex, columnIndex, isOutOfBounds: false };
        // Tap the column statistic
        const statisticBoundData = getColumnStatisticData({
            columnStatistics,
            scrollState,
            coordInstance,
            getLinearRow,
            position: { x, y, rowIndex, columnIndex },
            height,
        });
        if (statisticBoundData != null) {
            const { type, ...rest } = statisticBoundData;
            return onColumnStatisticClick?.(columnIndex, { ...rest });
        }
        // Tap the column header
        if (rowIndex === -1 && columnIndex > -1) {
            onTapStyleEffect({ ...posInfo, type: RegionType.ColumnHeader });
            return onColumnHeaderClick?.(columnIndex, {
                x: coordInstance.getColumnRelativeOffset(columnIndex, scrollLeft),
                y: 0,
                width: coordInstance.getColumnWidth(columnIndex),
                height: columnHeadHeight,
            });
        }
        // Tap the append column button
        if (hasAppendColumn && rowIndex >= -1 && columnIndex === -2) {
            onTapStyleEffect({ ...posInfo, type: RegionType.AppendColumn });
            return onColumnAppend?.();
        }
        // Tap the append row button
        if (hasAppendRow && rowIndex === rowCount - 1 && columnIndex >= -1) {
            onTapStyleEffect({ ...posInfo, type: RegionType.AppendRow });
            return onRowAppend?.();
        }
        // Tap the row
        if (rowIndex >= 0) {
            const linearRow = getLinearRow(rowIndex);
            if (linearRow.type === LinearRowType.Group && x < rowInitSize) {
                const { id } = linearRow;
                if (collapsedGroupIds == null)
                    return onCollapsedGroupChanged?.(new Set([id]));
                if (collapsedGroupIds.has(id)) {
                    const newCollapsedGroupIds = new Set(collapsedGroupIds);
                    newCollapsedGroupIds.delete(id);
                    return onCollapsedGroupChanged?.(newCollapsedGroupIds);
                }
                return onCollapsedGroupChanged?.(new Set([...collapsedGroupIds, id]));
            }
            if (scrollTop + y > totalHeight && !inRange(y, containerHeight, height)) {
                return;
            }
            let isPreview = false;
            // Tap the cell
            if (columnIndex >= 0) {
                const cell = getCellContent([columnIndex, rowIndex]);
                const cellRenderer = getCellRenderer(cell.type);
                const onCellClick = cellRenderer.onClick;
                if (onCellClick) {
                    const offsetX = coordInstance.getColumnOffset(columnIndex);
                    onCellClick(cell, {
                        width: coordInstance.getColumnWidth(columnIndex),
                        height: coordInstance.getRowHeight(rowIndex),
                        theme,
                        hoverCellPosition: [
                            columnIndex < coordInstance.freezeColumnCount
                                ? x - offsetX
                                : x - offsetX + scrollLeft,
                            y - coordInstance.getRowOffset(rowIndex) + scrollTop,
                        ],
                        activeCellBound: null,
                        isActive: false,
                    }, (cellRegion) => {
                        const { type } = cellRegion;
                        if (type === CellRegionType.Preview) {
                            isPreview = true;
                        }
                    });
                }
                if (isPreview)
                    return;
            }
            const range = [0, rowIndex];
            setActiveCell(range);
            setSelection(selection.set(SelectionRegionType.Cells, [range, range]));
            onTapStyleEffect({ ...posInfo, type: RegionType.Cell });
            onRowExpand?.(linearRow.realIndex);
        }
    };
    return (_jsx(ReactHammer, { onTap: onTap, children: _jsx("div", { ref: containerRef, style: { width, height }, children: _jsx(RenderLayer, { theme: theme, width: width, height: height, columns: columns, columnStatistics: columnStatistics, collaborators: collaborators, searchCursor: searchCursor, highlightedRowIndex: highlightedRowIndex, coordInstance: coordInstance, rowControls: rowControls, rowControlPaddingX: rowControlPaddingX, imageManager: imageManager, spriteManager: spriteManager, visibleRegion: visibleRegion, rowIndexVisible: rowIndexVisible, groupCollection: groupCollection, activeCell: null, activeCellBound: null, mouseState: mouseState, scrollState: scrollState, dragState: DEFAULT_DRAG_STATE, selection: emptySelection, isSelecting: false, forceRenderFlag: forceRenderFlag, columnHeaderHeight: columnHeaderHeight, columnFreezeState: DEFAULT_FREEZE_COLUMN_STATE, columnResizeState: DEFAULT_COLUMN_RESIZE_STATE, hoverCellPosition: null, hoveredColumnResizeIndex: -1, isRowAppendEnable: hasAppendRow, isColumnAppendEnable: hasAppendColumn, getCellContent: getCellContent, real2RowIndex: real2RowIndex, getLinearRow: getLinearRow }) }) }));
};
