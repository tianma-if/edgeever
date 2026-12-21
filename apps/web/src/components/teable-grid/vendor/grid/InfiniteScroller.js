import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { cn } from '@/components/teable-grid/shims/teable-ui-lib';
import { useMemo, useRef, useCallback, forwardRef, useImperativeHandle, useEffect } from 'react';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { Scroller } from 'scroller';
import { useIsTouchDevice } from '@/components/teable-grid/shims/teable-hooks';
import { getHorizontalRangeInfo, getVerticalRangeInfo, useEventListener } from './hooks';
import { getWheelDelta } from './utils';
import { getThumbDragRatio } from './utils/scrollbar';
import { cancelTimeout, requestTimeout } from './utils/utils';
const stageSelector = '[data-t-grid-stage]';
// The vertical bar's `scrollbar-min-thumb` floor; the horizontal bar has none
const VERTICAL_MIN_THUMB = 32;
const grabThumb = (el, vertical, touch) => {
    if (!el)
        return null;
    // Overlay scrollbars (iOS) take no room and have no thumb to grab
    const thickness = vertical ? el.offsetWidth - el.clientWidth : el.offsetHeight - el.clientHeight;
    if (thickness <= 0)
        return null;
    const rect = el.getBoundingClientRect();
    const pos = vertical ? 'clientY' : 'clientX';
    const scroll = vertical ? 'scrollTop' : 'scrollLeft';
    const metrics = vertical
        ? { track: el.clientHeight, content: el.scrollHeight, minThumb: VERTICAL_MIN_THUMB }
        : { track: el.clientWidth, content: el.scrollWidth, minThumb: 0 };
    const origin = el[scroll];
    const ratio = getThumbDragRatio({ ...metrics, offset: origin, thickness }, touch[pos] - (vertical ? rect.top : rect.left), vertical ? rect.right - touch.clientX : rect.bottom - touch.clientY);
    return ratio == null ? null : { el, pos, scroll, start: touch[pos], origin, ratio };
};
const InfiniteScrollerBase = (props, ref) => {
    const { coordInstance, containerWidth, containerHeight, scrollWidth, scrollHeight, left = 0, top = 0, containerRef, rootRef, smoothScrollX, smoothScrollY, scrollBarVisible, scrollEnable = true, isHovered, scrollState, getLinearRow, setScrollState, onScrollChanged, onVisibleRegionChanged, } = props;
    useImperativeHandle(ref, () => ({
        scrollTo: (sl, st) => {
            if (horizontalScrollRef.current && sl != null) {
                horizontalScrollRef.current.scrollLeft = sl;
            }
            if (verticalScrollRef.current && st != null) {
                const el = verticalScrollRef.current;
                const scrollableHeight = el.scrollHeight - el.clientHeight;
                let virtaulOffsetY = 0;
                if (scrollableHeight > 0 && scrollHeight > el.scrollHeight + 5) {
                    const prog = st / (scrollHeight - el.clientHeight);
                    const actualScrollTop = scrollableHeight * prog;
                    virtaulOffsetY = actualScrollTop - st;
                }
                verticalScrollRef.current.scrollTop = st + virtaulOffsetY;
            }
        },
        scrollBy: (deltaX, deltaY) => {
            horizontalScrollRef.current?.scrollBy(deltaX, 0);
            verticalScrollRef.current?.scrollBy(0, deltaY);
        },
    }));
    const isTouchDevice = useIsTouchDevice();
    const scrollerRef = useRef(null);
    const horizontalScrollRef = useRef(null);
    const verticalScrollRef = useRef(null);
    const resetScrollingTimeoutID = useRef(null);
    const offsetY = useRef(0);
    const lastScrollTop = useRef(0);
    const thumbDrag = useRef(null);
    // eslint-disable-next-line sonarjs/cognitive-complexity
    const onScroll = (e, direction) => {
        if (!verticalScrollRef.current || !horizontalScrollRef.current) {
            return;
        }
        const el = e.target;
        const { scrollTop: newScrollTop, scrollLeft } = el;
        const { rowInitSize, columnInitSize } = coordInstance;
        let scrollProps = {};
        if (direction === 'vertical') {
            const delta = lastScrollTop.current - newScrollTop;
            const scrollableHeight = el.scrollHeight - el.clientHeight;
            lastScrollTop.current = newScrollTop;
            if (scrollableHeight > 0 &&
                (Math.abs(delta) > 2000 || newScrollTop === 0 || newScrollTop === scrollableHeight) &&
                scrollHeight > el.scrollHeight + 5) {
                const prog = newScrollTop / scrollableHeight;
                const recomputed = (scrollHeight - el.clientHeight) * prog;
                offsetY.current = recomputed - newScrollTop;
            }
            const scrollTop = newScrollTop + offsetY.current;
            const rowIndex = coordInstance.getRowStartIndex(scrollTop);
            const rowOffset = coordInstance.getRowOffset(rowIndex);
            scrollProps = {
                scrollTop: !smoothScrollY ? rowOffset - rowInitSize : scrollTop,
            };
        }
        if (direction === 'horizontal') {
            const colIndex = coordInstance.getColumnStartIndex(scrollLeft);
            const colOffset = coordInstance.getColumnOffset(colIndex);
            scrollProps = {
                scrollLeft: !smoothScrollX ? colOffset - columnInitSize : scrollLeft,
            };
        }
        const { startRowIndex, stopRowIndex } = getVerticalRangeInfo(coordInstance, scrollProps.scrollTop ?? scrollState.scrollTop);
        const { startColumnIndex, stopColumnIndex } = getHorizontalRangeInfo(coordInstance, scrollProps.scrollLeft ?? scrollState.scrollLeft);
        const realStartRowIndex = getLinearRow(startRowIndex).realIndex;
        const realStopRowIndex = getLinearRow(stopRowIndex).realIndex;
        onVisibleRegionChanged?.({
            x: startColumnIndex,
            y: realStartRowIndex,
            width: stopColumnIndex - startColumnIndex,
            height: realStopRowIndex - realStartRowIndex,
        });
        onScrollChanged?.(scrollProps.scrollLeft ?? scrollState.scrollLeft, scrollProps.scrollTop ?? scrollState.scrollTop);
        setScrollState((prev) => {
            return {
                ...prev,
                ...scrollProps,
                isScrolling: true,
            };
        });
        resetScrollingDebounced();
    };
    const resetScrolling = useCallback(() => {
        setScrollState((prev) => ({ ...prev, isScrolling: false }));
        resetScrollingTimeoutID.current = null;
    }, [setScrollState]);
    const resetScrollingDebounced = useCallback(() => {
        if (resetScrollingTimeoutID.current !== null) {
            cancelTimeout(resetScrollingTimeoutID.current);
        }
        resetScrollingTimeoutID.current = requestTimeout(resetScrolling, 200);
    }, [resetScrolling]);
    const scrollHandler = useCallback((deltaX, deltaY) => {
        if (horizontalScrollRef.current) {
            horizontalScrollRef.current.scrollLeft = horizontalScrollRef.current.scrollLeft + deltaX;
        }
        if (verticalScrollRef.current) {
            const realDeltaY = deltaY;
            verticalScrollRef.current.scrollTop = verticalScrollRef.current.scrollTop + realDeltaY;
        }
    }, []);
    const mobileScrollHandler = useCallback((scrollLeft, scrollTop) => {
        if (horizontalScrollRef.current) {
            horizontalScrollRef.current.scrollLeft = scrollLeft;
        }
        if (verticalScrollRef.current) {
            verticalScrollRef.current.scrollTop = scrollTop;
        }
    }, []);
    const onWheel = useCallback((event) => {
        if (!scrollEnable)
            return;
        // An open editor covers the canvas and scrolls itself. Not hovered does not mean that,
        // though: a window without focus gets the wheel but no mouse moves, so ask the target.
        if (!isHovered && !event.target.closest(stageSelector))
            return;
        event.preventDefault();
        const [fixedDeltaX, fixedDeltaY] = getWheelDelta({
            event: event,
            pageHeight: coordInstance.containerHeight - coordInstance.rowInitSize - 1,
            lineHeight: coordInstance.rowHeight,
        });
        scrollHandler(fixedDeltaX, fixedDeltaY);
    }, [scrollEnable, isHovered, scrollHandler, coordInstance]);
    const syncScroller = useCallback(() => {
        if (horizontalScrollRef.current && verticalScrollRef.current) {
            scrollerRef.current?.scrollTo(horizontalScrollRef.current.scrollLeft, verticalScrollRef.current.scrollTop);
        }
    }, []);
    const onTouchStart = useCallback((e) => {
        if (scrollerRef.current) {
            // The scroller has not seen the grid move without a finger, as it does to a search match
            syncScroller();
            scrollerRef.current.doTouchStart(e.changedTouches, e.timeStamp);
        }
    }, [syncScroller]);
    const onTouchMove = useCallback((e) => {
        e.preventDefault();
        if (scrollerRef.current) {
            scrollerRef.current.doTouchMove(e.changedTouches, e.timeStamp);
        }
    }, []);
    const onTouchEnd = useCallback((e) => {
        if (scrollerRef.current) {
            syncScroller();
            scrollerRef.current.doTouchEnd(e.timeStamp);
        }
    }, [syncScroller]);
    // A finger rarely lands on an 8px scrollbar: on touch, a touch near a thumb drags it, ahead of
    // the canvas's own panning; anywhere else the grid's touch handling is untouched.
    const onThumbTouchStart = useCallback((e) => {
        if (!scrollBarVisible || e.touches.length !== 1)
            return;
        const touch = e.touches[0];
        const drag = grabThumb(verticalScrollRef.current, true, touch) ??
            grabThumb(horizontalScrollRef.current, false, touch);
        if (!drag)
            return;
        thumbDrag.current = drag;
        // Halts a fling still gliding: the canvas never sees this touch to stop it
        syncScroller();
        e.preventDefault();
        e.stopPropagation();
    }, [scrollBarVisible, syncScroller]);
    const onThumbTouchMove = useCallback((e) => {
        const drag = thumbDrag.current;
        if (!drag)
            return;
        e.preventDefault();
        e.stopPropagation();
        drag.el[drag.scroll] = drag.origin + (e.touches[0][drag.pos] - drag.start) * drag.ratio;
    }, []);
    // The canvas's own panning starts from where the thumb left the grid, not from before the drag
    const onThumbTouchEnd = useCallback((e) => {
        if (!thumbDrag.current)
            return;
        thumbDrag.current = null;
        e.stopPropagation();
        syncScroller();
    }, [syncScroller]);
    useEffect(() => {
        if (!isTouchDevice)
            return;
        const options = {
            scrollingX: true,
            scrollingY: true,
            animationDuration: 200,
        };
        scrollerRef.current = new Scroller(mobileScrollHandler, options);
    }, [mobileScrollHandler, isTouchDevice]);
    useEffect(() => {
        if (scrollerRef.current) {
            scrollTo({});
            // The size of the scrollbars below, not of the whole grid: with any other it stops short of
            // their end and pulls the grid back as soon as it is synced there
            scrollerRef.current.setDimensions(containerWidth - left, containerHeight - top, scrollWidth, scrollHeight);
        }
    }, [containerHeight, containerWidth, left, top, scrollWidth, scrollHeight]);
    const placeholderElements = useMemo(() => {
        let h = 0;
        let key = 0;
        const res = [];
        while (h < scrollHeight) {
            const curH = Math.min(5000000, scrollHeight - h);
            res.push(_jsx("div", { style: { width: 0, height: curH } }, key++));
            h += curH;
        }
        return res;
    }, [scrollHeight]);
    useEventListener('wheel', onWheel, containerRef.current, false);
    useEventListener('touchstart', onTouchStart, containerRef.current, false);
    useEventListener('touchmove', onTouchMove, containerRef.current, false);
    useEventListener('touchend', onTouchEnd, containerRef.current, false);
    const gridRoot = isTouchDevice ? rootRef.current : null;
    useEventListener('touchstart', onThumbTouchStart, gridRoot, false, true);
    useEventListener('touchmove', onThumbTouchMove, gridRoot, false, true);
    useEventListener('touchend', onThumbTouchEnd, gridRoot, false, true);
    useEventListener('touchcancel', onThumbTouchEnd, gridRoot, false, true);
    // The track margins keep each thumb half the grid card's 8px corner radius from its ends, so a
    // rounded corner never cuts it.
    return (_jsxs(_Fragment, { children: [_jsx("div", { ref: horizontalScrollRef, className: cn('scrollbar scrollbar-thumb-foreground/35 hover:scrollbar-thumb-foreground/50 scrollbar-thumb-rounded-md scrollbar-h-2 [&::-webkit-scrollbar-track]:mx-1 absolute bottom-[2px] start-0 h-2.5 cursor-pointer overflow-y-hidden overflow-x-scroll will-change-transform', !scrollBarVisible && 'opacity-0 pointer-events-none'), style: {
                    left,
                    width: containerWidth - left,
                }, onScroll: (e) => onScroll(e, 'horizontal'), children: _jsx("div", { className: "absolute", style: {
                        width: scrollWidth,
                        height: 1,
                    } }) }), _jsx("div", { ref: verticalScrollRef, className: cn('scrollbar scrollbar-thumb-foreground/35 hover:scrollbar-thumb-foreground/50 scrollbar-thumb-rounded-md scrollbar-w-2 scrollbar-min-thumb [&::-webkit-scrollbar-track]:my-1 absolute end-[2px] w-4 cursor-pointer overflow-x-hidden overflow-y-scroll will-change-transform', !scrollBarVisible && 'opacity-0 pointer-events-none'), style: {
                    top,
                    height: containerHeight - top,
                }, onScroll: (e) => onScroll(e, 'vertical'), children: _jsx("div", { className: "flex w-px shrink-0 flex-col", children: placeholderElements }) })] }));
};
export const InfiniteScroller = forwardRef(InfiniteScrollerBase);
