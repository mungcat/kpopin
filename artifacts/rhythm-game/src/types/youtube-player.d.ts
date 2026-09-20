/**
 * youtube-player@5 는 TS 타입을 제공하지 않습니다(flow만 존재).
 * 기존 코드가 `youtube-player/dist/types` 를 import 하고 있었으나 해당 .d.ts 가 없어
 * 프론트 typecheck가 실패했습니다. 실제로 사용하는 메서드만 선언해 해결합니다.
 */
declare module "youtube-player/dist/types" {
  export interface YouTubePlayer {
    playVideo(): void;
    pauseVideo(): void;
    stopVideo(): void;
    seekTo(seconds: number, allowSeekAhead?: boolean): void;
    getCurrentTime(): number;
    getDuration(): number;
    getPlayerState(): number;
    getVideoLoadedFraction(): number;
    getVolume(): number;
    setVolume(volume: number): void;
    mute(): void;
    unMute(): void;
    isMuted(): boolean;
    loadVideoById(videoId: string | { videoId: string; startSeconds?: number }): void;
    cueVideoById(videoId: string | { videoId: string; startSeconds?: number }): void;
    getIframe(): HTMLIFrameElement;
    destroy(): void;
    addEventListener(
      event: string,
      listener: (event: { target: YouTubePlayer; data: number }) => void,
    ): void;
    removeEventListener(
      event: string,
      listener: (event: { target: YouTubePlayer; data: number }) => void,
    ): void;
  }

  export interface YouTubePlayerEvent {
    target: YouTubePlayer;
    data: number;
  }
}
