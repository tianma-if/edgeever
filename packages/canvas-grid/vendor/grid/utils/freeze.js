export const MIN_FREEZE_SCROLLABLE_WIDTH = 240;
export const getMaxFreezeColumnCount = ({ containerWidth, columnInitSize, columnCount, getColumnWidth, minScrollableWidth = MIN_FREEZE_SCROLLABLE_WIDTH, }) => {
    const maxFreezeWidth = containerWidth - minScrollableWidth;
    if (maxFreezeWidth <= columnInitSize) {
        return 0;
    }
    let freezeWidth = columnInitSize;
    for (let index = 0; index < columnCount; index++) {
        freezeWidth += getColumnWidth(index) ?? 0;
        if (freezeWidth > maxFreezeWidth) {
            return index;
        }
    }
    return columnCount;
};
export const canFreezeColumnCount = (freezeColumnCount, options) => {
    if (freezeColumnCount <= 0) {
        return true;
    }
    return freezeColumnCount <= getMaxFreezeColumnCount(options);
};
