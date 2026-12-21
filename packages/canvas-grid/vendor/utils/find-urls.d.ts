export interface IUrlMatch {
    start: number;
    end: number;
    url: string;
}
export declare const findUrls: (text: string) => IUrlMatch[];
