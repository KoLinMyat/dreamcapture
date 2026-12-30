export type MediaFile = { id: string; name: string; url: string };
export type Source = { id: string; name: string; thumbnail: string };

type Api = {
  platform(): Promise<string>;
  sources(): Promise<Source[]>;
  selectSource(id: string, systemAudio: boolean): Promise<void>;
  screenshot(sourceId: string | null): Promise<string>;
  copyImage(dataUrl: string): Promise<void>;
  savePng(dataUrl: string): Promise<MediaFile>;
  copyText(text: string): Promise<void>;
  saveSrt(text: string): Promise<MediaFile>;
  createFile(prefix: string, ext: 'mp4' | 'webm'): Promise<MediaFile>;
  writeFile(id: string, data: Uint8Array, position: number): Promise<void>;
  closeFile(id: string): Promise<void>;
  deleteFile(id: string): Promise<void>;
  openVideo(): Promise<MediaFile | null>;
  showFolder(): Promise<void>;
  minimize(): Promise<void>;
  restore(): Promise<void>;
  onShortcut(handler: (name: 'record' | 'screenshot') => void): () => void;
};

declare global {
  interface Window {
    dc: Api;
  }
}

export const dc = window.dc;
