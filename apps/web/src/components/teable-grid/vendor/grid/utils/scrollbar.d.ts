interface IScrollbarMetrics {
    track: number;
    content: number;
    offset: number;
    thickness: number;
    minThumb: number;
}
export declare const THUMB_TOUCH_SLOP = 20;
export declare const getThumbDragRatio: ({ track, content, offset, thickness, minThumb }: IScrollbarMetrics, along: number, across: number) => number | null;
export {};
